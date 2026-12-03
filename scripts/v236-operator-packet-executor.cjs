'use strict';

// Identity-bound executor for the private V235/V236 operator packet.
//
// It never ships a Docker runner of its own: the caller must inject one, so
// production execution stays refused (see executeProductionCutover). Every
// step is decided from a fresh Docker inspect, never from a remembered result.
// A candidate container is resolved only from a securely read private CID
// file, its full immutable ID, the retained original ID and the durable stage
// journal. The canonical container name is never a destructive target.

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { resolveCandidateOperatorStep } = require('./v234-managed-workspace-snapshot.cjs');
const { routingDecision } = require('./v225-managed-recreate.cjs');

const FULL_ID = /^[a-f0-9]{64}$/;
const ZERO_TIME = '0001-01-01T00:00:00Z';
const MUTATING = new Set(['stop', 'rm', 'update', 'start', 'exec', 'inspect']);

function refused(message) {
  const error = new Error(`OPERATOR_REFUSED: ${message}`);
  error.code = 'OPERATOR_REFUSED';
  return error;
}

function stepFailed(step, detail) {
  const error = new Error(`STEP_FAILED: ${step.id}: ${String(detail || '').slice(-300)}`);
  error.code = 'STEP_FAILED';
  error.stepId = step.id;
  return error;
}

function sha256(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

function verifyPacketDigest(packet, expectedSha256) {
  if (!packet || typeof packet !== 'object' || !FULL_ID.test(packet.packetSha256 || '')) throw refused('packet digest missing');
  const { packetSha256, ...body } = packet;
  const recomputed = sha256(`${JSON.stringify(body)}\n`);
  if (recomputed !== packetSha256) throw refused('packet bytes differ from packet digest');
  if (expectedSha256 !== undefined && expectedSha256 !== packetSha256) throw refused('packet digest is not the independently pinned digest');
  return packetSha256;
}

// Durable, append-only, hash-chained stage journal in a private (0600) file.
class StageJournal {
  constructor(file, packetSha256) {
    if (typeof file !== 'string' || !path.isAbsolute(file)) throw refused('journal path must be absolute');
    this.file = file;
    this.packetSha256 = packetSha256;
    const dir = fs.lstatSync(path.dirname(file));
    if (!dir.isDirectory() || dir.isSymbolicLink() || (dir.mode & 0o077) !== 0) throw refused('journal directory must be private');
    if (!fs.existsSync(file)) fs.closeSync(fs.openSync(file, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL, 0o600));
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || (stat.mode & 0o077) !== 0) throw refused('journal file must be private');
    this.entries();
  }

  entries() {
    const text = fs.readFileSync(this.file, 'utf8');
    const out = [];
    let prev = '0'.repeat(64);
    for (const line of text.split('\n').filter(Boolean)) {
      let row;
      try { row = JSON.parse(line); } catch { throw refused('journal is corrupt'); }
      const { hash, ...rest } = row;
      if (row.prev !== prev || row.packetSha256 !== this.packetSha256 || sha256(JSON.stringify(rest)) !== hash) throw refused('journal chain is broken');
      prev = hash;
      out.push(row);
    }
    return out;
  }

  append(entry) {
    const existing = this.entries();
    const prev = existing.length ? existing[existing.length - 1].hash : '0'.repeat(64);
    const rest = { seq: existing.length + 1, prev, packetSha256: this.packetSha256, ...entry };
    const row = { ...rest, hash: sha256(JSON.stringify(rest)) };
    const fd = fs.openSync(this.file, fs.constants.O_WRONLY | fs.constants.O_APPEND | fs.constants.O_NOFOLLOW);
    try {
      fs.writeSync(fd, `${JSON.stringify(row)}\n`);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    return row;
  }
}

function readCidRecord(file) {
  let stat;
  try { stat = fs.lstatSync(file); } catch (error) {
    if (error && error.code === 'ENOENT') return { state: 'absent' };
    throw refused('CID record is unreadable');
  }
  const uid = typeof process.getuid === 'function' ? process.getuid() : stat.uid;
  const dir = fs.lstatSync(path.dirname(file));
  if (!dir.isDirectory() || dir.isSymbolicLink() || dir.uid !== uid || (dir.mode & 0o077) !== 0) throw refused('CID directory is not private');
  if (stat.isSymbolicLink() || !stat.isFile() || stat.uid !== uid || (stat.mode & 0o022) !== 0 || stat.size > 128) throw refused('CID record is not a private regular file');
  if (stat.size === 0) return { state: 'empty' };
  const value = fs.readFileSync(file, 'utf8').trim();
  if (!FULL_ID.test(value)) throw refused('CID record is not a full container ID');
  return { state: 'id', id: value };
}

function normalizeRow(row) {
  const state = row.State || {};
  const networks = {};
  for (const [name, entry] of Object.entries((row.NetworkSettings && row.NetworkSettings.Networks) || {})) {
    networks[name] = { ip: entry.IPAddress || '', aliases: Array.isArray(entry.Aliases) ? entry.Aliases.slice() : [] };
  }
  return {
    id: row.Id,
    name: String(row.Name || '').replace(/^\//, ''),
    status: state.Status || '',
    running: state.Running === true,
    startedAt: state.StartedAt || '',
    finishedAt: state.FinishedAt || '',
    restart: (row.HostConfig && row.HostConfig.RestartPolicy && row.HostConfig.RestartPolicy.Name) || '',
    image: (row.Config && row.Config.Image) || '',
    // Docker does not promise a stable Mounts order between inspect calls.
    mounts: (row.Mounts || []).map((mount) => ({ target: mount.Destination, source: mount.Source, rw: mount.RW !== false })).sort((x, y) => (x.target < y.target ? -1 : x.target > y.target ? 1 : 0)),
    networks,
  };
}

function neverStarted(container) {
  return container.status === 'created' && !container.running && container.startedAt === ZERO_TIME && container.finishedAt === ZERO_TIME;
}

function createOperatorExecutor({ packet, docker, journalFile, verify = null, expectedPacketSha256 } = {}) {
  if (typeof docker !== 'function') throw refused('production execution is not authorized: no runner injected');
  const packetSha256 = verifyPacketDigest(packet, expectedPacketSha256);
  const pinned = packet.executionModel && packet.executionModel.executor;
  const ownBytes = crypto.createHash('sha256').update(fs.readFileSync(__filename)).digest('hex');
  if (!pinned || pinned.sha256 !== ownBytes) throw refused('executor bytes differ from the executor pinned by the packet');
  const journal = new StageJournal(journalFile, packetSha256);

  const run = (argv) => {
    if (!Array.isArray(argv) || argv.some((arg) => typeof arg !== 'string')) throw refused('argv must be strings');
    const result = docker(argv.slice());
    return { status: result.status, stdout: result.stdout || '', stderr: result.stderr || '' };
  };

  const inspect = (ref) => {
    const result = run(['container', 'inspect', ref]);
    if (result.status !== 0) {
      if (/no such (object|container)/i.test(result.stderr)) return null;
      throw refused('inspect failed; state unknown');
    }
    let rows;
    try { rows = JSON.parse(result.stdout); } catch { throw refused('inspect output is not JSON'); }
    if (!Array.isArray(rows) || rows.length !== 1 || !FULL_ID.test(rows[0].Id || '')) throw refused('inspect output is ambiguous');
    return normalizeRow(rows[0]);
  };

  const byName = (name) => {
    const found = inspect(name);
    return found && found.name === name ? found : null;
  };

  const requireRetained = (identity) => {
    if (!identity || !FULL_ID.test(identity.retainedId || '')) throw refused('retained identity missing');
    const retained = inspect(identity.retainedId);
    if (!retained || retained.id !== identity.retainedId) throw refused('retained ID is missing');
    return retained;
  };

  const specMismatch = (identity, container) => {
    if (container.image !== identity.expectedImage) return 'image';
    for (const mount of identity.expectedMounts || []) {
      const found = container.mounts.find((item) => item.target === mount.target && item.source === mount.source && item.rw === !mount.readOnly);
      if (!found) return `mount ${mount.target}`;
    }
    return null;
  };

  // Resolve one candidate/baseline identity from observed truth only.
  function resolveIdentity(identity, guardStep) {
    if (!identity || !FULL_ID.test(identity.retainedId || '') || typeof identity.cidfile !== 'string' || typeof identity.canonicalName !== 'string') throw refused('candidate identity missing');
    const retained = requireRetained(identity);
    const canonical = byName(identity.canonicalName);
    const record = readCidRecord(identity.cidfile);
    const entries = journal.entries();
    if (record.state === 'empty') throw refused('ambiguous create result: empty CID record');
    if (record.state === 'absent') {
      if (canonical && canonical.id !== identity.retainedId) throw refused('foreign canonical name holder');
      return { kind: 'uncreated', retained, canonical };
    }
    const candidate = inspect(record.id);
    if (!candidate) {
      const removal = entries.find((row) => row.kind === 'removed' && row.target === record.id);
      if (removal) return { kind: 'removed', id: record.id, neverStarted: removal.neverStarted === true, retained, canonical };
      throw refused('CID record names a container that does not exist and was not removed by this journal');
    }
    if (candidate.id !== record.id) throw refused('CID record is not the full container ID');
    if (candidate.id === identity.retainedId) throw refused('CID record names the retained original');
    for (const row of entries) {
      if (row.kind === 'created' && row.candidateId === candidate.id && row.createStepId !== identity.createStepId) throw refused('container belongs to another identity');
    }
    const mismatch = specMismatch(identity, candidate);
    if (mismatch) throw refused(`candidate does not match the verified spec: ${mismatch}`);
    if (candidate.name !== identity.canonicalName) throw refused('candidate does not hold the canonical name');
    const journalConfirmed = entries.some((row) => row.kind === 'begin' && row.stepId === identity.createStepId);
    if (!journalConfirmed) throw refused('CID record has no matching journal entry');
    const evidence = {
      candidateId: candidate.id,
      canonicalId: canonical ? canonical.id : null,
      retainedId: retained.id,
      retainedPresent: true,
      journalConfirmed,
      candidateNeverStarted: neverStarted(candidate),
    };
    return { kind: 'present', candidate, retained, canonical, evidence };
  }

  function assertNoNameTargets(step, argv, identity) {
    if (!MUTATING.has(argv[0])) return;
    const names = new Set([identity.canonicalName, identity.retainedName].filter(Boolean));
    if (argv[0] === 'rm' && argv.some((arg) => arg === '-f' || arg === '--force')) throw refused('forced removal refused');
    for (const arg of argv.slice(1)) {
      if (names.has(arg)) throw refused(`${step.id}: canonical or preimage name is not an operable target`);
    }
  }

  const exec = (step, argv, identity) => {
    assertNoNameTargets(step, argv, identity || {});
    const result = run(argv);
    if (result.status !== 0) throw stepFailed(step, result.stderr || result.stdout);
    return result;
  };

  const dockerArgs = (step) => {
    if (!Array.isArray(step.command) || step.command[0] !== 'docker') throw refused(`${step.id}: not a docker step`);
    return step.command.slice(1);
  };

  function candidateStepRun(step) {
    const identity = step.candidateIdentity;
    const verb = step.command[1];
    const resolved = resolveIdentity(identity, step);
    if (resolved.kind !== 'present') {
      if (['stop', 'update', 'rm'].includes(verb)) return { outcome: 'skipped', reason: `candidate ${resolved.kind}` };
      throw refused(`${step.id}: candidate does not exist`);
    }
    const { candidate, evidence } = resolved;
    let argv;
    try { argv = resolveCandidateOperatorStep(step, evidence); } catch (error) { throw refused(`${step.id}: ${error.message}`); }
    argv = argv.slice(1);
    if (verb === 'inspect') {
      if (/before-start$/.test(step.id) && !evidence.candidateNeverStarted) throw refused(`${step.id}: candidate is not an unstarted container`);
      const result = exec(step, argv, identity);
      return { outcome: 'ran', candidateId: candidate.id, stdout: result.stdout };
    }
    if (verb === 'start') {
      if (!evidence.candidateNeverStarted) throw refused(`${step.id}: candidate already started or state unknown`);
      if (step.exposureBoundary === 'EXPOSED_FROM_FIRST_START') journal.append({ kind: 'exposure', stepId: step.id, candidateId: candidate.id });
      exec(step, argv, identity);
      return { outcome: 'ran', candidateId: candidate.id };
    }
    if (verb === 'update') {
      if (candidate.restart === 'no') return { outcome: 'skipped', reason: 'restart already disabled', candidateId: candidate.id };
      exec(step, argv, identity);
      return { outcome: 'ran', candidateId: candidate.id };
    }
    if (verb === 'stop') {
      if (!candidate.running) return { outcome: 'skipped', reason: 'candidate already stopped', candidateId: candidate.id };
      exec(step, argv, identity);
      return { outcome: 'ran', candidateId: candidate.id };
    }
    if (verb === 'rm') {
      if (candidate.running) throw refused(`${step.id}: candidate is still running; stop it first`);
      exec(step, argv, identity);
      journal.append({ kind: 'removed', stepId: step.id, target: candidate.id, neverStarted: evidence.candidateNeverStarted });
      return { outcome: 'ran', candidateId: candidate.id };
    }
    if (verb === 'exec') {
      if (!candidate.running) throw refused(`${step.id}: candidate is not running`);
      const result = exec(step, argv, identity);
      return { outcome: 'ran', candidateId: candidate.id, stdout: result.stdout };
    }
    throw refused(`${step.id}: unsupported candidate verb`);
  }

  function createStepRun(step) {
    const identity = step.candidateIdentity;
    const resolved = resolveIdentity(identity, step);
    if (resolved.kind === 'present') {
      // Resume only a journal-confirmed candidate that matched the verified spec.
      return { outcome: 'skipped', reason: 'already created and verified', candidateId: resolved.candidate.id };
    }
    if (resolved.kind === 'removed') throw refused(`${step.id}: CID record already used`);
    if (resolved.canonical) throw refused(`${step.id}: canonical name is not free`);
    journal.append({ kind: 'begin', stepId: step.id });
    const result = run(dockerArgs(step));
    if (result.status !== 0) throw stepFailed(step, result.stderr || result.stdout);
    const after = resolveIdentity(identity, step);
    if (after.kind !== 'present') throw refused(`${step.id}: created container was not verified`);
    if (!neverStarted(after.candidate)) throw refused(`${step.id}: created container is not unstarted`);
    journal.append({ kind: 'created', stepId: step.id, createStepId: identity.createStepId, candidateId: after.candidate.id });
    return { outcome: 'ran', candidateId: after.candidate.id };
  }

  function retainedStepRun(step) {
    const identity = step.retainedIdentity;
    const retained = requireRetained(identity);
    const verb = step.command[1];
    const argv = dockerArgs(step);
    if (verb === 'stop') {
      if (!retained.running) return { outcome: 'skipped', reason: 'retained already stopped' };
      exec(step, argv, {});
      return { outcome: 'ran' };
    }
    if (verb === 'start') {
      if (retained.running) return { outcome: 'skipped', reason: 'retained already running' };
      exec(step, argv, {});
      return { outcome: 'ran' };
    }
    if (verb === 'rename') {
      const target = step.command[3];
      if (retained.name === target) return { outcome: 'skipped', reason: 'retained already has target name' };
      if (retained.name !== identity.canonicalName && retained.name !== identity.retainedName) throw refused(`${step.id}: retained has an unexpected name`);
      if (byName(target)) throw refused(`${step.id}: target name is held by another container`);
      exec(step, argv, {});
      return { outcome: 'ran' };
    }
    if (verb === 'network') {
      const net = identity.network;
      const connected = Boolean(retained.networks[net]);
      if (step.command[2] === 'disconnect') {
        if (!connected) return { outcome: 'skipped', reason: 'retained already disconnected' };
        if (retained.running) throw refused(`${step.id}: retained is still running`);
        exec(step, argv, {});
        return { outcome: 'ran' };
      }
      if (step.command[2] === 'connect') {
        if (connected) {
          const wanted = [];
          for (let i = 0; i < step.command.length; i += 1) if (step.command[i] === '--alias') wanted.push(step.command[i + 1]);
          const have = new Set(retained.networks[net].aliases);
          if (!wanted.every((alias) => have.has(alias))) throw refused(`${step.id}: retained is connected without its original aliases`);
          return { outcome: 'skipped', reason: 'retained already connected with aliases' };
        }
        if (retained.running) throw refused(`${step.id}: retained is running but disconnected`);
        exec(step, argv, {});
        return { outcome: 'ran' };
      }
    }
    throw refused(`${step.id}: unsupported retained verb`);
  }

  function routingStepRun(step) {
    const identity = step.candidateIdentity || step.retainedIdentity;
    const proxyId = step.command[2];
    const proxy = inspect(proxyId);
    if (!proxy || proxy.id !== proxyId || !proxy.running) throw refused(`${step.id}: proxy is not the running original`);
    let subject;
    if (step.ipSubject === 'candidate') {
      const resolved = resolveIdentity(identity, step);
      if (resolved.kind !== 'present' || !resolved.candidate.running) throw refused(`${step.id}: candidate API is not running`);
      subject = resolved.candidate;
    } else {
      subject = requireRetained(identity);
      if (!subject.running) throw refused(`${step.id}: restored API is not running`);
    }
    const afterIp = subject.networks[identity.network] ? subject.networks[identity.network].ip : '';
    const decision = routingDecision(step.beforeApiIp, afterIp);
    if (!decision.ok) throw refused(`${step.id}: API address is unverified`);
    exec(step, dockerArgs(step), {});
    if (!decision.reload) return { outcome: 'ran', reload: false, beforeIp: step.beforeApiIp, afterIp };
    exec(step, step.conditionalFollowup.slice(1), {});
    return { outcome: 'ran', reload: true, beforeIp: step.beforeApiIp, afterIp };
  }

  function verifyStepRun(step) {
    if (typeof verify !== 'function') throw refused(`${step.id}: no verifier injected`);
    const result = verify(step);
    if (!result || result.ok !== true) throw stepFailed(step, result && result.detail);
    return { outcome: 'ran', detail: result.detail || null };
  }

  function runStep(step) {
    if (!step || typeof step.id !== 'string' || !Array.isArray(step.command)) throw refused('malformed step');
    if (step.command.includes('@candidate-id')) return candidateStepRun(step);
    if (step.conditionalFollowup) return routingStepRun(step);
    if (step.phase === 'api-verify' || step.phase === 'proxy-verify') return verifyStepRun(step);
    if (step.command[1] === 'create' && step.candidateIdentity) return createStepRun(step);
    if (step.retainedIdentity) return retainedStepRun(step);
    throw refused(`${step.id}: no safe execution rule`);
  }

  function runSteps(steps, { beforeStep = null } = {}) {
    const results = [];
    for (const step of steps) {
      if (beforeStep) beforeStep(step);
      journal.append({ kind: 'step-begin', stepId: step.id, phase: step.phase });
      let outcome;
      try {
        outcome = runStep(step);
      } catch (error) {
        journal.append({ kind: 'step-failed', stepId: step.id, code: error.code || 'ERROR' });
        throw error;
      }
      journal.append({ kind: 'step-done', stepId: step.id, outcome: outcome.outcome, reason: outcome.reason || null });
      results.push({ id: step.id, ...outcome });
    }
    return results;
  }

  function proxyIdentity() {
    const created = packet.forward.find((step) => step.id === 'proxy-create-candidate');
    if (!created || !created.candidateIdentity) throw refused('packet has no proxy identity');
    return created.candidateIdentity;
  }

  // Decide which inverse applies from observed state, never from operator claim.
  function selectRecovery() {
    const identity = proxyIdentity();
    const resolved = resolveIdentity(identity, null);
    const entries = journal.entries();
    if (resolved.kind === 'present') {
      return neverStarted(resolved.candidate) ? 'preExposureRecovery' : 'postExposureRollback';
    }
    if (resolved.kind === 'removed') return resolved.neverStarted ? 'preExposureRecovery' : 'postExposureRollback';
    if (entries.some((row) => row.kind === 'step-begin' && /^proxy-post-exposure-/.test(row.stepId))) return 'postExposureRollback';
    const retained = resolved.retained;
    if (retained.running && retained.name === identity.canonicalName && retained.networks[identity.network]) return 'apiOnlyRecovery';
    return 'preExposureRecovery';
  }

  function recover({ kind = null, beforeStep = null } = {}) {
    const selected = selectRecovery();
    if (kind && kind !== selected) throw refused(`requested ${kind} but observed state requires ${selected}`);
    const steps = packet.inverses && packet.inverses[selected];
    if (!Array.isArray(steps)) throw refused('packet has no such inverse');
    journal.append({ kind: 'recovery-begin', selected });
    const results = runSteps(steps, { beforeStep });
    journal.append({ kind: 'recovery-done', selected });
    return { selected, results };
  }

  return Object.freeze({ packetSha256, journal, inspect, byName, resolveIdentity, runStep, runSteps, selectRecovery, recover });
}

module.exports = Object.freeze({
  createOperatorExecutor, verifyPacketDigest, readCidRecord, StageJournal, refused, ZERO_TIME, neverStarted,
});
