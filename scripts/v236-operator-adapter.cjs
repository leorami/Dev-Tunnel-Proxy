'use strict';

// The only operator entry that hosted packet scenarios may use. It refuses a
// runner or verifier other than the bytes on disk, and it refuses any step
// that is not an exact member of the pinned packet.

const fs = require('node:fs');
const path = require('node:path');
const { createOperatorExecutor, refused } = require('./v236-operator-packet-executor.cjs');

const EXECUTOR_FILE = path.join(__dirname, 'v236-operator-packet-executor.cjs');

function fileDigest(file) {
  const crypto = require('node:crypto');
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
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
  const executor = createOperatorExecutor(options);
  const byId = new Map(packetSteps(options.packet).map((step) => [step.id, step]));
  const exact = (step) => {
    const pinned = step && byId.get(step.id);
    if (!pinned || JSON.stringify(pinned) !== JSON.stringify(step)) throw refused('step is not exact packet membership');
    return pinned;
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
    runStep(step) { return executor.runStep(exact(step)); },
    runSteps(steps, opts) {
      if (!Array.isArray(steps)) throw refused('steps missing');
      return executor.runSteps(steps.map(exact), opts);
    },
    runPreflight() { return executor.runSteps(options.packet.preflight); },
    runForward(opts) { return executor.runSteps(options.packet.forward, opts); },
    recover(opts) { return executor.recover(opts); },
  });
}

module.exports = Object.freeze({ createPrivateOperatorAdapter, fileDigest, EXECUTOR_FILE });
