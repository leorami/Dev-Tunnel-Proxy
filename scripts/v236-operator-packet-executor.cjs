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
const { spawnSync } = require('node:child_process');
const { resolveCandidateOperatorStep } = require('./v234-managed-workspace-snapshot.cjs');
const { routingDecision } = require('./v225-managed-recreate.cjs');
const { strictCompareClosure, matchInspectedIdentity, FORBIDDEN_HOST_PORTS } = require('./v236-release-custody.cjs');

const FULL_ID = /^[a-f0-9]{64}$/;
const ZERO_TIME = '0001-01-01T00:00:00Z';
const MUTATING = new Set(['stop', 'rm', 'update', 'start', 'exec', 'inspect', 'rename', 'network']);
const RETRYABLE_PROBE = new Set(['ECONNREFUSED', 'ETIMEDOUT', 'TIMEOUT', 'ECONNRESET']);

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
  const publishedPorts = {};
  const portSource = (row.NetworkSettings && row.NetworkSettings.Ports) || (row.HostConfig && row.HostConfig.PortBindings) || {};
  for (const [name, hosts] of Object.entries(portSource)) {
    const host = Array.isArray(hosts) ? hosts[0] : null;
    if (!host) continue;
    publishedPorts[name] = { hostIp: host.HostIp || '', hostPort: Number(host.HostPort) };
  }
  return {
    id: row.Id,
    name: String(row.Name || '').replace(/^\//, ''),
    status: state.Status || '',
    running: state.Running === true,
    startedAt: state.StartedAt || '',
    finishedAt: state.FinishedAt || '',
    // Engine API puts RestartCount on the inspect object, not under State.
    // A missing counter is unknown. It is not a restart count of zero.
    restartCount: Number.isInteger(row.RestartCount) ? row.RestartCount : null,
    health: state.Health && typeof state.Health.Status === 'string' ? state.Health.Status : 'none',
    exitCode: Number.isInteger(state.ExitCode) ? state.ExitCode : null,
    oomKilled: state.OOMKilled === true,
    restart: (row.HostConfig && row.HostConfig.RestartPolicy && row.HostConfig.RestartPolicy.Name) || '',
    image: (row.Config && row.Config.Image) || '',
    imageId: /^sha256:[a-f0-9]{64}$/.test(row.Image || '') ? row.Image : null,
    user: (row.Config && row.Config.User) || '',
    readonlyRootfs: Boolean(row.HostConfig && row.HostConfig.ReadonlyRootfs),
    privileged: Boolean(row.HostConfig && row.HostConfig.Privileged),
    capDrop: (row.HostConfig && Array.isArray(row.HostConfig.CapDrop)) ? row.HostConfig.CapDrop.slice() : [],
    capAdd: (row.HostConfig && Array.isArray(row.HostConfig.CapAdd)) ? row.HostConfig.CapAdd.slice() : [],
    securityOpt: (row.HostConfig && Array.isArray(row.HostConfig.SecurityOpt)) ? row.HostConfig.SecurityOpt.slice() : [],
    // Docker does not promise a stable Mounts order between inspect calls.
    mounts: (row.Mounts || []).map((mount) => ({
      target: mount.Destination,
      source: mount.Source,
      rw: mount.RW !== false,
      type: mount.Type || 'bind',
      mode: mount.Mode || (mount.RW === false ? 'ro' : 'rw'),
    })).sort((x, y) => (x.target < y.target ? -1 : x.target > y.target ? 1 : 0)),
    publishedPorts,
    networks,
  };
}

function neverStarted(container) {
  return container.status === 'created' && !container.running && container.startedAt === ZERO_TIME && container.finishedAt === ZERO_TIME;
}

const ADMIN_PROBE = 'http://127.0.0.1:3001/admin/check';
const NOTES_PROBE = 'http://127.0.0.1:3002/devproxy/api/notifications/health';
const PUBLIC_PROBE = 'curl -fsS http://127.0.0.1:8080/health.json >/dev/null && curl -fsS http://127.0.0.1:8080/ >/dev/null && curl -fsS http://127.0.0.1:8080/devproxy/api/ai/health >/dev/null';

function approvedVerifyCommand(step) {
  const cmd = step.command;
  if (cmd[0] === 'curl' && cmd.includes(ADMIN_PROBE) && step.expectedStatus === 401) return true;
  if (cmd[0] === 'curl' && cmd.includes(NOTES_PROBE) && step.expectedStatus === 200) return true;
  if (cmd[0] === 'sh' && cmd[1] === '-ec' && cmd[2] === PUBLIC_PROBE && /public-and-api/.test(step.id)) return true;
  if (cmd[0] === 'docker' && cmd.includes('@candidate-id')) return true;
  return false;
}

function probeClass(result) {
  if (!result || typeof result !== 'object') return { retry: false, klass: 'unexpected' };
  if (Number.isInteger(result.status)) return { retry: false, klass: `http-${result.status}` };
  const code = String(result.code || result.errorCode || '');
  if (RETRYABLE_PROBE.has(code)) return { retry: true, klass: code };
  return { retry: false, klass: code || 'unexpected' };
}

// Bounded monotonic polling. Connection refusal and timeout are the only
// retryable results. An unexpected status, a drifted container, or the
// deadline stops the probe. Callers keep admin and notifications apart by
// passing the expected status for that one check.
function pollReadiness({
  probe, pin, expectedStatus, deadlineMs = 10000, intervalMs = 250, probeTimeoutMs = 1000,
  now = () => require('node:perf_hooks').performance.now(),
  sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms),
} = {}) {
  if (typeof probe !== 'function' || typeof pin !== 'function' || !Number.isInteger(expectedStatus)) throw refused('readiness probe is not pinned');
  if (![deadlineMs, intervalMs, probeTimeoutMs].every(n => Number.isFinite(n) && n > 0)) throw refused('readiness bounds must be finite and positive');
  const started = now();
  const deadline = started + deadlineMs;
  const initial = pin();
  if (!initial || !FULL_ID.test(initial.id || '') || initial.running !== true) {
    return { ok: false, klass: 'not-running', attempts: 0, elapsedMs: 0, state: initial || null };
  }
  if (!Number.isInteger(initial.restartCount)) {
    return { ok: false, klass: 'restart-unknown', attempts: 0, elapsedMs: 0, state: initial };
  }
  const sameState = state => state && state.id === initial.id && state.running === true &&
    state.restartCount === initial.restartCount && state.health === initial.health &&
    state.startedAt === initial.startedAt;
  let attempts = 0;
  let lastState = initial;
  const report = (ok, klass, state = lastState) => ({ ok, klass, attempts, elapsedMs: now() - started, state: state || null });
  // The attempt cap also bounds a broken injected clock/sleep pair.
  const maxAttempts = Math.ceil(deadlineMs / intervalMs);
  while (now() < deadline && attempts < maxAttempts) {
    lastState = pin();
    if (!sameState(lastState)) return report(false, 'state-drift');
    const remaining = deadline - now();
    if (remaining <= 0) break;
    attempts += 1;
    let result;
    try { result = probe({ timeoutMs: Math.min(probeTimeoutMs, remaining), attempt: attempts }); }
    catch (error) { result = { code: error && error.code ? error.code : 'unexpected' }; }
    lastState = pin();
    if (!sameState(lastState)) return report(false, 'state-drift');
    if (now() > deadline) return report(false, 'deadline');
    const classified = probeClass(result);
    if (result && result.status === expectedStatus) return report(true, classified.klass);
    if (!classified.retry) return report(false, classified.klass);
    if (now() + intervalMs >= deadline) break;
    sleep(intervalMs);
  }
  return report(false, 'deadline');
}

function redactDiagnostic(input) {
  const out = {};
  if (!input || typeof input !== 'object') return { klass: 'unexpected' };
  for (const key of ['klass', 'elapsedMs', 'running', 'status', 'restartCount', 'exitCode', 'id']) {
    if (Object.prototype.hasOwnProperty.call(input, key)) out[key] = input[key];
  }
  if (typeof input.logExcerpt === 'string') {
    out.logExcerpt = input.logExcerpt
      .replace(/([A-Za-z0-9_]*(?:SECRET|TOKEN|PASSWORD|KEY)[A-Za-z0-9_]*)=[^\s]+/gi, '$1=<redacted>')
      .slice(0, 500);
  }
  if (!out.klass) out.klass = 'inspect-only';
  return out;
}

// Public journal evidence is scalar and allowlisted. Log text, env, and secrets never qualify.
function publicDiagnostic(input) {
  const out = {};
  if (!input || typeof input !== 'object') return { klass: 'unexpected' };
  const klassOk = /^(unexpected|inspect-only|diagnostic-failed|not-running|state-drift|deadline|restart-unknown|exit|http-\d{3}|ECONNREFUSED|ETIMEDOUT|TIMEOUT|ECONNRESET)$/;
  const statusOk = /^(created|running|exited|dead|removing|paused|restarting)$/;
  if (typeof input.klass === 'string' && klassOk.test(input.klass)) out.klass = input.klass;
  if (typeof input.status === 'string' && statusOk.test(input.status)) out.status = input.status;
  if (typeof input.id === 'string' && /^[a-f0-9]{64}$/.test(input.id)) out.id = input.id;
  if (Number.isFinite(input.elapsedMs) && input.elapsedMs >= 0) out.elapsedMs = input.elapsedMs;
  if (Number.isInteger(input.restartCount) && input.restartCount >= 0) out.restartCount = input.restartCount;
  if (Number.isInteger(input.exitCode)) out.exitCode = input.exitCode;
  if (typeof input.running === 'boolean') out.running = input.running;
  if (!out.klass) out.klass = 'inspect-only';
  return out;
}

function createOperatorExecutor({ packet, docker, journalFile, verify = null, expectedPacketSha256, hooks = {} } = {}) {
  if (typeof docker !== 'function') throw refused('production execution is not authorized: no runner injected');
  if (hooks.closureExpect) throw refused('closure callback override refused');
  const packetSha256 = verifyPacketDigest(packet, expectedPacketSha256);
  const freeze = (value) => {
    if (value && typeof value === 'object') {
      for (const child of Object.values(value)) freeze(child);
      Object.freeze(value);
    }
    return value;
  };
  packet = freeze(structuredClone(packet));
  const pinned = packet.executionModel && packet.executionModel.executor;
  const ownBytes = crypto.createHash('sha256').update(fs.readFileSync(__filename)).digest('hex');
  if (!pinned || pinned.sha256 !== ownBytes) throw refused('executor bytes differ from the executor pinned by the packet');
  const journal = new StageJournal(journalFile, packetSha256);

  const run = (argv, meta = {}) => {
    if (!Array.isArray(argv) || argv.some((arg) => typeof arg !== 'string')) throw refused('argv must be strings');
    const result = docker(argv.slice(), meta);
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
    if (identity.expectedImageId && container.imageId !== identity.expectedImageId) return 'image-id';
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
      const created = entries.some((row) => row.kind === 'created' && row.candidateId === record.id && row.createStepId === identity.createStepId);
      if (created) {
        const startId = String(identity.createStepId || '').replace('create', 'start');
        const started = entries.some((row) => row.kind === 'exposure' && row.candidateId === record.id)
          || entries.some((row) => row.kind === 'step-done' && row.stepId === startId && row.outcome === 'ran');
        // A durable start-begin without a result is not proof of no exposure.
        // The candidate is absent, but it may have listened before disappearing.
        const startAttempted = entries.some((row) => row.kind === 'step-begin' && row.stepId === startId);
        return { kind: 'removed', id: record.id, neverStarted: started !== true && !startAttempted, retained, canonical };
      }
      throw refused('CID record names a container that does not exist and was not removed by this journal');
    }
    if (candidate.id !== record.id) throw refused('CID record is not the full container ID');
    if (candidate.id === identity.retainedId) throw refused('CID record names the retained original');
    for (const row of entries) {
      if (row.kind === 'created' && row.candidateId === candidate.id && row.createStepId !== identity.createStepId) throw refused('container belongs to another identity');
    }
    const mismatch = specMismatch(identity, candidate);
    if (mismatch) throw refused(`candidate does not match the verified spec: ${mismatch}`);
    if (identity.expectedRuntime) {
      const runtime = matchInspectedIdentity(identity.expectedRuntime, candidate);
      if (!runtime.ok) throw refused(`candidate runtime identity refused: ${runtime.reason}`);
    }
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
    if (argv[0] === 'rename') {
      const object = argv[1];
      const destination = argv[2];
      if (!FULL_ID.test(object || '')) throw refused(`${step.id}: canonical or preimage name is not an operable target`);
      if (identity.retainedId && object !== identity.retainedId) throw refused(`${step.id}: foreign container id`);
      const pinned = new Set([identity.canonicalName, identity.retainedName].filter(Boolean));
      if (!pinned.has(destination)) throw refused(`${step.id}: rename destination is not the pinned name`);
      return;
    }
    if (argv[0] === 'network') {
      for (let i = 1; i < argv.length; i += 1) {
        if (argv[i] === '--alias') { i += 1; continue; }
        if (names.has(argv[i])) throw refused(`${step.id}: canonical or preimage name is not an operable target`);
      }
      return;
    }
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

  function compareLoadedClosure(step, stdout) {
    const expected = packet.loadedClosureRows;
    if (!Array.isArray(expected) || expected.length < 1) throw refused(`${step.id}: closure manifest missing`);
    const compared = strictCompareClosure(expected, stdout);
    if (!compared.ok) throw stepFailed(step, `closure ${compared.reason}`);
    return compared;
  }

  function resolveProbeSubject(step) {
    const created = packet.forward.find((item) => item.id === 'api-create-candidate');
    const identity = created && created.candidateIdentity;
    if (!identity || !FULL_ID.test(identity.retainedId || '')) throw refused(`${step.id}: api identity missing`);
    if (step.id.startsWith('api-inverse-')) return { role: 'retained', id: identity.retainedId };
    const record = readCidRecord(identity.cidfile);
    if (record.state !== 'id') throw refused(`${step.id}: candidate CID is not observed`);
    if (record.id === identity.retainedId) throw refused(`${step.id}: candidate CID is the retained original`);
    return { role: 'candidate', id: record.id };
  }

  function pinFromInspect(id) {
    const row = inspect(id);
    if (!row || row.id !== id) return null;
    return {
      id: row.id, running: row.running, restartCount: row.restartCount, health: row.health,
      startedAt: row.startedAt, status: row.status, exitCode: row.exitCode,
    };
  }

  function preflightStepRun(step) {
    const argv = dockerArgs(step);
    const verb = argv[0];
    if (verb !== 'inspect' && verb !== 'exec') throw refused(`${step.id}: preflight is not read-only`);
    if (argv.some((arg) => ['rm', 'stop', 'start', 'kill', '-f', '--force'].includes(arg))) throw refused(`${step.id}: preflight mutation refused`);
    const result = run(argv);
    if (result.status !== 0) throw stepFailed(step, result.stderr || result.stdout);
    if (verb === 'inspect' && step.expectedId) {
      let rows;
      try { rows = JSON.parse(result.stdout); } catch { throw stepFailed(step, 'inspect output is not JSON'); }
      if (!Array.isArray(rows) || !rows[0] || rows[0].Id !== step.expectedId) throw stepFailed(step, 'preflight id mismatch');
    }
    if (step.expectedSha256 && result.stdout.trim() !== step.expectedSha256) throw stepFailed(step, 'loaded hash mismatch');
    return { outcome: 'ran' };
  }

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
      let diagnostic;
      try {
        const raw = typeof hooks.diagnose === 'function' ? (hooks.diagnose(candidate) || {}) : {
          klass: 'inspect-only', running: candidate.running, status: candidate.status,
          restartCount: candidate.restartCount, exitCode: candidate.exitCode, id: candidate.id,
        };
        diagnostic = publicDiagnostic(raw);
      } catch {
        diagnostic = { klass: 'diagnostic-failed' };
      }
      try {
        journal.append({ kind: 'pre-removal-diagnostic', stepId: step.id, target: candidate.id, diagnostic });
      } catch {
        // The diagnostic is evidence. A failed evidence write must not skip removal.
      }
      exec(step, argv, identity);
      journal.append({ kind: 'removed', stepId: step.id, target: candidate.id, neverStarted: evidence.candidateNeverStarted });
      return { outcome: 'ran', candidateId: candidate.id };
    }
    if (verb === 'exec') {
      if (!candidate.running) throw refused(`${step.id}: candidate is not running`);
      const result = exec(step, argv, identity);
      if (step.id === 'api-verify-loaded-closure') {
        const closureComparison = compareLoadedClosure(step, result.stdout);
        return { outcome: 'ran', candidateId: candidate.id, stdout: result.stdout, closureComparison };
      }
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
    const verb = step.command[1];
    const argv = dockerArgs(step);
    assertNoNameTargets(step, argv, identity);
    const retained = requireRetained(identity);
    if (verb === 'stop') {
      if (!retained.running) return { outcome: 'skipped', reason: 'retained already stopped' };
      exec(step, argv, identity);
      return { outcome: 'ran' };
    }
    if (verb === 'start') {
      if (retained.running) return { outcome: 'skipped', reason: 'retained already running' };
      exec(step, argv, identity);
      return { outcome: 'ran' };
    }
    if (verb === 'rename') {
      const target = step.command[3];
      assertNoNameTargets(step, argv, identity);
      if (retained.name === target) return { outcome: 'skipped', reason: 'retained already has target name' };
      if (retained.name !== identity.canonicalName && retained.name !== identity.retainedName) throw refused(`${step.id}: retained has an unexpected name`);
      if (byName(target)) throw refused(`${step.id}: target name is held by another container`);
      exec(step, argv, identity);
      return { outcome: 'ran' };
    }
    if (verb === 'network') {
      const net = identity.network;
      const connected = Boolean(retained.networks[net]);
      if (step.command[2] === 'disconnect') {
        if (!connected) return { outcome: 'skipped', reason: 'retained already disconnected' };
        if (retained.running) throw refused(`${step.id}: retained is still running`);
        exec(step, argv, identity);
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
        exec(step, argv, identity);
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
    let reload = decision.reload === true;
    // The frozen packet compares the restored IP with the original IP. A forward
    // reload, or no recorded forward routing result, means the loaded upstream is
    // not known to already be the restored address.
    if (step.id === 'api-inverse-routing-reload-proxy-if-ip-changed') {
      const prior = journal.entries().filter((row) => row.kind === 'step-done' && row.stepId === 'api-routing-reload-proxy-if-ip-changed');
      if (prior.some((row) => row.reload === true) || prior.length === 0) reload = true;
    }
    exec(step, dockerArgs(step), {});
    if (!reload) return { outcome: 'ran', reload: false, beforeIp: step.beforeApiIp, afterIp };
    exec(step, step.conditionalFollowup.slice(1), {});
    return { outcome: 'ran', reload: true, beforeIp: step.beforeApiIp, afterIp };
  }

  function curlStatus(port, urlPath, timeoutMs) {
    if (!(timeoutMs > 0)) return { code: 'TIMEOUT' };
    const seconds = (timeoutMs / 1000).toFixed(3);
    const result = spawnSync('curl', ['-sS', '-o', '/dev/null', '-w', '%{http_code}', '--max-time', seconds, `http://127.0.0.1:${port}${urlPath}`], { encoding: 'utf8', timeout: timeoutMs });
    if (result.error) return { code: result.error.code || 'unexpected' };
    if (result.status !== 0) {
      const stderr = result.stderr || '';
      // Docker's published-port proxy accepts the host connection before the
      // process listens, then resets it. That is a transport failure, not an
      // HTTP status. Unexpected HTTP statuses still fail immediately.
      if (/timed out|timeout/i.test(stderr) || result.status === 28) return { code: 'TIMEOUT' };
      if (/Connection refused|Couldn't connect|Failed to connect/i.test(stderr)) return { code: 'ECONNREFUSED' };
      if (/Connection reset|Empty reply|Recv failure/i.test(stderr)) return { code: 'ECONNRESET' };
      return { code: 'unexpected' };
    }
    const status = Number(String(result.stdout || '').trim());
    return Number.isInteger(status) ? { status } : { code: 'unexpected' };
  }

  function publishedBinding(id, containerPort) {
    const row = inspect(id);
    if (!row) return null;
    const binding = row.publishedPorts && row.publishedPorts[`${containerPort}/tcp`];
    return binding ? { row, binding } : { row, binding: null };
  }

  function probeEphemeral(step) {
    let probe = step.probe;
    if (!probe || probe.policy !== 'fixture-ephemeral-loopback') throw refused(`${step.id}: ephemeral probe policy missing`);
    const expectedStatus = Number.isInteger(probe.expectedStatus) ? probe.expectedStatus : step.expectedStatus;
    if (!Number.isInteger(expectedStatus)) throw refused(`${step.id}: ephemeral probe status missing`);
    let port = null;
    let proxyPaths = null;
    let subject = null;
    if (probe.via === 'published-port') {
      subject = resolveProbeSubject(step);
      const found = publishedBinding(subject.id, probe.containerPort);
      if (!found || !found.binding || found.binding.hostIp !== '127.0.0.1') throw refused(`${step.id}: inspected loopback bind missing`);
      if (FORBIDDEN_HOST_PORTS.has(Number(found.binding.hostPort))) throw refused(`${step.id}: canonical host port refused`);
      port = Number(found.binding.hostPort);
    } else if (probe.via === 'proxy-exec') {
      const proxyStep = (packet.forward || []).find((item) => item.id === 'proxy-stop-retained');
      const retainedProxy = proxyStep && proxyStep.retainedIdentity && proxyStep.retainedIdentity.retainedId;
      proxyPaths = Array.isArray(probe.paths) ? probe.paths : [];
      const allowedPath = new Set(['/health.json', '/devproxy/api/notifications/health']);
      if (proxyPaths.length < 1 || proxyPaths.some((item) => !allowedPath.has(item))) throw refused(`${step.id}: proxy probe path refused`);
      if (probe.subject === 'proxy-candidate' || probe.subject === 'proxy-baseline') {
        const created = probe.subject === 'proxy-baseline'
          ? (packet.inverses && packet.inverses.postExposureRollback || []).find((item) => item.id === 'proxy-post-exposure-create-managed-baseline')
          : (packet.forward || []).find((item) => item.id === 'proxy-create-candidate');
        const identity = created && created.candidateIdentity;
        const record = identity ? readCidRecord(identity.cidfile) : { state: 'absent' };
        if (!identity || record.state !== 'id' || record.id === identity.retainedId) throw refused(`${step.id}: proxy identity refused`);
        probe = { ...probe, proxyId: record.id };
      } else if (!FULL_ID.test(probe.proxyId || '') || probe.proxyId !== retainedProxy) {
        throw refused(`${step.id}: proxy identity refused`);
      }
      const proxyRow = inspect(probe.proxyId);
      if (!proxyRow || proxyRow.id !== probe.proxyId || proxyRow.running !== true) throw refused(`${step.id}: proxy identity refused`);
      subject = { role: 'proxy', id: probe.proxyId };
    } else {
      throw refused(`${step.id}: ephemeral probe route refused`);
    }
    const remainingBudget = () => {
      if (!Number.isFinite(hooks.budgetMs)) return null;
      if (!Number.isFinite(hooks.budgetStarted)) hooks.budgetStarted = Date.now();
      return hooks.budgetMs - (Date.now() - hooks.budgetStarted);
    };
    const budgetLeft = remainingBudget();
    if (budgetLeft !== null && budgetLeft <= 0) throw stepFailed(step, 'deadline');
    const deadlineMs = budgetLeft === null ? hooks.deadlineMs : Math.min(hooks.deadlineMs || budgetLeft, budgetLeft);
    const result = pollReadiness({
      expectedStatus,
      probe: ({ timeoutMs }) => {
        if (probe.via === 'proxy-exec') {
          if (!(timeoutMs >= 1000)) return { code: 'TIMEOUT' };
          const seconds = Math.floor(timeoutMs / 1000);
          const script = proxyPaths.map((item) => `wget -qO- -T ${seconds} ${JSON.stringify(`http://127.0.0.1:8080${item}`)} >/dev/null`).join(' && ');
          const execResult = run(['exec', probe.proxyId, 'sh', '-ec', script], { timeoutMs });
          if (execResult.status === 0) return { status: expectedStatus };
          const stderr = execResult.stderr || '';
          if (/timed out|timeout/i.test(stderr)) return { code: 'TIMEOUT' };
          if (/connection refused|can't connect|bad address/i.test(stderr)) return { code: 'ECONNREFUSED' };
          return { code: 'unexpected' };
        }
        return curlStatus(port, probe.path, timeoutMs);
      },
      pin: () => {
        if (subject.role !== 'proxy') {
          const again = resolveProbeSubject(step);
          if (again.id !== subject.id || again.role !== subject.role) return { id: again.id, running: true, restartCount: -1, health: 'drift', startedAt: '' };
        }
        return pinFromInspect(subject.id);
      },
      deadlineMs,
      intervalMs: hooks.intervalMs,
      probeTimeoutMs: Math.min(hooks.probeTimeoutMs || deadlineMs || 1000, deadlineMs || hooks.probeTimeoutMs || 1000),
      now: hooks.now,
      sleep: hooks.sleep,
    });
    if (!result.ok) {
      const state = result.state || {};
      try {
        journal.append({
          kind: 'step-diagnostic', stepId: step.id, target: state.id || subject.id,
          diagnostic: publicDiagnostic({
            klass: result.klass, elapsedMs: result.elapsedMs, running: state.running, status: state.status,
            restartCount: state.restartCount, exitCode: state.exitCode, id: state.id || subject.id,
          }),
        });
      } catch { /* diagnostic evidence must not hide the failed probe */ }
      throw stepFailed(step, result.klass);
    }
    return {
      outcome: 'ran', detail: result.klass, subjectId: subject.id, role: subject.role,
      attempts: result.attempts, elapsedMs: result.elapsedMs, port,
    };
  }

  function verifyStepRun(step) {
    if (step.probe && step.probe.policy === 'fixture-ephemeral-loopback') return probeEphemeral(step);
    if (Number.isInteger(step.expectedStatus)) {
      if (typeof hooks.probeAttempt !== 'function') throw refused(`${step.id}: readiness probe is not pinned`);
      const subject = resolveProbeSubject(step);
      if (typeof hooks.pinState === 'function') {
        const caller = hooks.pinState(step);
        if (!caller || caller.id !== subject.id) throw refused(`${step.id}: caller-selected identity refused`);
      }
      const result = pollReadiness({
        expectedStatus: step.expectedStatus,
        probe: (info) => hooks.probeAttempt(step, info),
        pin: () => {
          const again = resolveProbeSubject(step);
          if (again.id !== subject.id || again.role !== subject.role) return { id: again.id, running: true, restartCount: -1, health: 'drift', startedAt: '' };
          return pinFromInspect(subject.id);
        },
        deadlineMs: hooks.deadlineMs,
        intervalMs: hooks.intervalMs,
        probeTimeoutMs: hooks.probeTimeoutMs,
        now: hooks.now,
        sleep: hooks.sleep,
      });
      if (!result.ok) {
        const state = result.state || {};
        try {
          journal.append({
            kind: 'step-diagnostic', stepId: step.id, target: state.id || subject.id,
            diagnostic: publicDiagnostic({
              klass: result.klass, elapsedMs: result.elapsedMs, running: state.running, status: state.status,
              restartCount: state.restartCount, exitCode: state.exitCode, id: state.id || subject.id,
            }),
          });
        } catch { /* a diagnostic write must not block the failure or the later recovery */ }
        throw stepFailed(step, result.klass);
      }
      return { outcome: 'ran', detail: result.klass, subjectId: subject.id, role: subject.role };
    }
    if (typeof verify !== 'function') throw refused(`${step.id}: no verifier injected`);
    const result = verify(step);
    if (!result || result.ok !== true) throw stepFailed(step, result && result.detail);
    return { outcome: 'ran', detail: result.detail || null };
  }

  function preflightComplete() {
    const done = new Set(journal.entries().filter((row) => row.kind === 'step-done' && (row.outcome === 'ran' || row.outcome === 'skipped')).map((row) => row.stepId));
    return (packet.preflight || []).every((item) => done.has(item.id));
  }

  function completedIds() {
    const done = new Set();
    for (const row of journal.entries()) {
      if (row.kind === 'step-done' && (row.outcome === 'ran' || row.outcome === 'skipped')) done.add(row.stepId);
    }
    return done;
  }

  function openBegin(stepId) {
    const entries = journal.entries();
    const begins = entries.filter((row) => row.kind === 'step-begin' && row.stepId === stepId).length;
    const closed = entries.filter((row) => (row.kind === 'step-done' || row.kind === 'step-failed') && row.stepId === stepId).length;
    return begins > closed;
  }

  function activeRecovery() {
    let selected = null;
    for (const row of journal.entries()) {
      if (row.kind === 'recovery-begin') selected = row.selected;
      if (row.kind === 'recovery-done') selected = null;
    }
    return selected;
  }

  function sequenceOf(step) {
    const recovery = activeRecovery();
    if (recovery && packet.inverses && Array.isArray(packet.inverses[recovery]) && packet.inverses[recovery].some((item) => item.id === step.id)) {
      return packet.inverses[recovery];
    }
    if ((packet.preflight || []).some((item) => item.id === step.id)) return packet.preflight;
    if ((packet.forward || []).some((item) => item.id === step.id)) return packet.forward;
    // Inverse ids outside an active recovery are not a live sequence. exactStep
    // may still recognize an exact already-completed inverse for a no-effect noop.
    return null;
  }

  let inFlightStep = null;

  function assertNext(step) {
    const sequence = sequenceOf(step);
    if (!sequence) return;
    if (openBegin(step.id) && inFlightStep !== step.id) throw refused('incomplete begin cannot be replayed');
    const next = sequence.find((item) => !completedIds().has(item.id));
    if (!next || next.id !== step.id) throw refused('exact next step required');
  }

  function exactStep(step) {
    if (!step || typeof step.id !== 'string' || !Array.isArray(step.command)) throw refused('malformed step');
    const sequence = sequenceOf(step);
    if (sequence) {
      const pinned = sequence.find((item) => item.id === step.id);
      if (!pinned || JSON.stringify(pinned) !== JSON.stringify(step)) throw refused('exact packet membership required');
      return pinned;
    }
    for (const steps of Object.values(packet.inverses || {})) {
      const pinned = steps.find((item) => item.id === step.id);
      if (!pinned) continue;
      if (JSON.stringify(pinned) !== JSON.stringify(step)) throw refused('exact packet membership required');
      // After recovery-end, only an exact already-completed inverse may proceed
      // so runSteps can noop with no effects. Never open a new recovery here.
      if (completedIds().has(step.id) && !activeRecovery()) return pinned;
      throw refused('exact next step required');
    }
    throw refused('exact packet membership required');
  }

  function runStep(step) {
    step = exactStep(step);
    if (inFlightStep !== step.id) throw refused('operation must use the journaled execution path');
    if (journal.entries().some((row) => row.kind === 'step-failed' && row.stepId === step.id)) {
      throw refused('journal failure cannot be rewritten as success');
    }
    if (journal.entries().some((row) => row.kind === 'step-uncertain' && row.stepId === step.id)) {
      throw refused('ambiguous operation cannot be replayed');
    }
    if (step.phase !== 'preflight' && !preflightComplete()) throw refused('preflight phase order refused');
    if (step.phase === 'preflight') return preflightStepRun(step);
    if (step.command.includes('@candidate-id')) return candidateStepRun(step);
    if (step.conditionalFollowup) return routingStepRun(step);
    if (step.phase === 'api-verify' || step.phase === 'proxy-verify') {
      // The ephemeral probe never runs the stored argv. It uses the inspected
      // published port or a wget inside the retained proxy, so the canonical
      // host-port curl string is not an approval to touch 3001/3002/8080.
      if (!(step.probe && step.probe.policy === 'fixture-ephemeral-loopback') && !approvedVerifyCommand(step)) {
        throw refused(`${step.id}: unapproved argv`);
      }
      return verifyStepRun(step);
    }
    if (step.command[0] !== 'docker') throw refused(`${step.id}: unapproved argv`);
    if (step.command[1] === 'create' && step.candidateIdentity) return createStepRun(step);
    if (step.retainedIdentity) return retainedStepRun(step);
    throw refused(`${step.id}: no safe execution rule`);
  }

  function runSteps(steps, { beforeStep = null } = {}) {
    const results = [];
    for (const supplied of steps) {
      const step = exactStep(supplied);
      const priorFailure = journal.entries().some((row) => row.kind === 'step-failed' && row.stepId === step.id);
      if (priorFailure) throw refused('journal failure cannot be rewritten as success');
      if (completedIds().has(step.id)) {
        results.push({ id: step.id, outcome: 'noop', reason: 'already-complete' });
        continue;
      }
      assertNext(step);
      if (beforeStep) beforeStep(step);
      if (openBegin(step.id)) throw refused('incomplete begin cannot be replayed');
      journal.append({ kind: 'step-begin', stepId: step.id, phase: step.phase });
      let outcome;
      inFlightStep = step.id;
      try {
        outcome = runStep(step);
      } catch (error) {
        inFlightStep = null;
        try {
          journal.append({ kind: 'step-failed', stepId: step.id, code: error.code || 'ERROR' });
        } catch {
          throw refused(`${step.id}: operation failed and the failure record was not written`);
        }
        throw error;
      }
      inFlightStep = null;
      try {
        journal.append({
          kind: 'step-done', stepId: step.id, outcome: outcome.outcome, reason: outcome.reason || null,
          reload: outcome.reload === true,
        });
      } catch {
        throw refused(`${step.id}: operation finished and the success record was not written`);
      }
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

  function diagnoseAndRemove(id) {
    if (!FULL_ID.test(id || '')) throw refused('failure id missing');
    const identities = [];
    const seen = new Set();
    for (const step of [...(packet.forward || []), ...Object.values(packet.inverses || {}).flat()]) {
      const identity = step.candidateIdentity;
      if (!identity || !identity.cidfile || seen.has(identity.cidfile)) continue;
      seen.add(identity.cidfile);
      identities.push(identity);
    }
    let matched = null;
    for (const identity of identities) {
      let record;
      try { record = readCidRecord(identity.cidfile); } catch { continue; }
      if (record.state !== 'id' || record.id !== id || id === identity.retainedId) continue;
      const entries = journal.entries();
      const created = entries.some((row) => row.kind === 'created' && row.candidateId === id && row.createStepId === identity.createStepId);
      const begun = entries.some((row) => row.kind === 'begin' && row.stepId === identity.createStepId);
      if (!created || !begun) continue;
      matched = identity;
      break;
    }
    if (!matched) throw refused('failure target is not the packet-created candidate');
    const row = inspect(id);
    if (!row || row.id !== id) throw refused('failure container is not inspectable');
    if (row.id === matched.retainedId) throw refused('retained identity is not a failure target');
    // Authorization is the packet-created full CID, durable create journal, and
    // observed exited state — never the container name. A packet candidate that
    // holds a canonical owner-shaped name remains removable by exact ID only.
    // Retained/foreign containers never match the CID+journal gate above.
    if (row.running || (row.status !== 'exited' && row.status !== 'dead')) throw refused('failure target is not an observed exited candidate');
    const started = Date.parse(row.startedAt || '');
    const finished = Date.parse(row.finishedAt || '');
    const elapsedMs = Number.isFinite(started) && Number.isFinite(finished) && finished >= started ? finished - started : 0;
    const diagnostic = publicDiagnostic({
      klass: 'exit', status: row.status, exitCode: row.exitCode, running: row.running,
      restartCount: row.restartCount, id: row.id, elapsedMs,
    });
    let journalUncertain = false;
    try {
      journal.append({ kind: 'pre-removal-diagnostic', stepId: 'failure-remove', target: id, diagnostic });
    } catch {
      journalUncertain = true;
    }
    const removed = run(['rm', id]);
    if (removed.status !== 0) throw refused('failure removal did not complete');
    if (inspect(id)) throw refused('failure removal was not confirmed absent');
    try {
      journal.append({ kind: 'removed', stepId: 'failure-remove', target: id, neverStarted: false });
    } catch {
      journalUncertain = true;
    }
    const recovered = !journalUncertain && journal.entries().some((entry) => entry.kind === 'recovery-done');
    return { diagnostic, removed: true, journalUncertain, claimedRecovery: recovered };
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

  return Object.freeze({ packetSha256, journal, inspect, byName, resolveIdentity, runStep: (step) => runSteps([step])[0], runSteps, selectRecovery, recover, diagnoseAndRemove });
}

module.exports = Object.freeze({
  createOperatorExecutor, verifyPacketDigest, readCidRecord, StageJournal, refused, ZERO_TIME, neverStarted, pollReadiness, redactDiagnostic, publicDiagnostic, normalizeRow,
});
