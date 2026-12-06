'use strict';

// The only operator entry that hosted packet scenarios may use. It refuses a
// runner or verifier other than the bytes on disk, and it refuses any step
// that is not an exact member of the pinned packet.

const fs = require('node:fs');
const path = require('node:path');
const { createOperatorExecutor, refused } = require('./v236-operator-packet-executor.cjs');
const { verifyReleaseCustody } = require('./v236-release-custody.cjs');

const EXECUTOR_FILE = path.join(__dirname, 'v236-operator-packet-executor.cjs');

function fileDigest(file) {
  const crypto = require('node:crypto');
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

function sameClosure(packetRows, boundRows) {
  const key = (row) => `${row && row.path}\t${row && row.sha256}`;
  const left = (Array.isArray(packetRows) ? packetRows : []).map(key).sort();
  const right = (Array.isArray(boundRows) ? boundRows : []).map(key).sort();
  return left.length === 56 && left.length === right.length && left.every((value, index) => value === right[index]);
}

function packetSteps(packet) {
  return [
    ...(packet.preflight || []),
    ...(packet.forward || []),
    ...Object.values(packet.inverses || {}).flat(),
  ];
}

function createPrivateOperatorAdapter(options = {}) {
  if (!/^[a-f0-9]{40}$/.test(options.testedSource || '')) throw refused('tested source pin missing');
  const runnerDigest = fileDigest(EXECUTOR_FILE);
  const verifierDigest = fileDigest(__filename);
  if (options.runnerDigest !== runnerDigest) throw refused('runner digest mismatch');
  if (options.verifierDigest !== verifierDigest) throw refused('verifier digest mismatch');
  const packet = deepFreeze(structuredClone(options.packet));
  const unique = (steps, label) => {
    const ids = (steps || []).map((step) => step && step.id);
    if (ids.some((id) => typeof id !== 'string') || new Set(ids).size !== ids.length) throw refused(`duplicate step id in ${label}`);
  };
  unique(packet.preflight, 'preflight');
  unique(packet.forward, 'forward');
  for (const [name, steps] of Object.entries(packet.inverses || {})) unique(steps, name);
  if (options.testedSource !== packet.sourceCommit) throw refused('source binding mismatch');
  if (options.expectedManifestDigest !== packet.manifestDigest) throw refused('manifest binding mismatch');
  const synthetic = options.fixtureContract === 'synthetic-nonlive';
  // Real vs synthetic is structural: custody XOR synthetic fixture contract.
  // A caller-declared ownerRuntime flag is never authorization for real mode.
  if (options.ownerRuntime === true) {
    throw refused(synthetic
      ? 'synthetic fixture cannot install owner runtime'
      : 'owner mode is not caller-declared; verified custody is required');
  }
  if (synthetic) {
    if (options.custody) throw refused('synthetic fixture cannot carry owner custody');
  } else if (!options.custody) {
    throw refused('verified custody required');
  } else {
    const bound = verifyReleaseCustody({
      ...options.custody,
      testedSource: options.testedSource,
      expectedManifestDigest: options.expectedManifestDigest,
      runnerFile: EXECUTOR_FILE,
      verifierFile: __filename,
    });
    if (!bound.ok) throw refused(bound.reason || 'binding mismatch');
    if (bound.sourceCommit !== packet.sourceCommit || bound.sourceTree !== packet.sourceTree) throw refused('source binding mismatch');
    if (bound.manifestDigest !== packet.manifestDigest) throw refused('manifest binding mismatch');
    if (bound.runnerDigest !== runnerDigest) throw refused('runner digest mismatch');
    if (bound.verifierDigest !== verifierDigest) throw refused('verifier digest mismatch');
    if (!sameClosure(packet.loadedClosureRows, bound.rows)) throw refused('closure rows are not the canonical manifest');
  }
  const executor = createOperatorExecutor({ ...options, packet });
  const byId = new Map(packetSteps(packet).map((step) => [step.id, step]));
  const exact = (step) => {
    const pinned = step && byId.get(step.id);
    if (!pinned || JSON.stringify(pinned) !== JSON.stringify(step)) throw refused('step is not exact packet membership');
    return pinned;
  };
  const preflightPending = () => {
    const done = new Set(executor.journal.entries().filter((row) => row.kind === 'step-done' && row.outcome === 'ran').map((row) => row.stepId));
    return (packet.preflight || []).filter((step) => !done.has(step.id));
  };
  return Object.freeze({
    testedSource: options.testedSource,
    runnerDigest,
    verifierDigest,
    packetSha256: executor.packetSha256,
    journal: executor.journal,
    inspect: executor.inspect,
    byName: executor.byName,
    resolveIdentity: executor.resolveIdentity,
    selectRecovery: executor.selectRecovery,
    diagnoseAndRemove: executor.diagnoseAndRemove,
    runStep(step) {
      const [result] = executor.runSteps([exact(step)]);
      return result;
    },
    runSteps(steps, opts) {
      if (!Array.isArray(steps)) throw refused('steps missing');
      return executor.runSteps(steps.map(exact), opts);
    },
    runPreflight() {
      const pending = preflightPending();
      if (!pending.length) return [];
      return executor.runSteps(pending);
    },
    runForward(opts) { return executor.runSteps(packet.forward, opts); },
    recover(opts) { return executor.recover(opts); },
  });
}

module.exports = Object.freeze({ createPrivateOperatorAdapter, fileDigest, EXECUTOR_FILE });
