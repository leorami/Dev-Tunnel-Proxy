'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { SCENARIOS, runScenario } = require('../../scripts/v236-operator-packet-rehearsal.cjs');
const { createSimBackend } = require('./fixtures/v236-sim-docker.cjs');

for (const scenario of SCENARIOS) {
  test(`V236 emitted packet executor (modelled Docker): ${scenario}`, () => {
    const report = runScenario(scenario, createSimBackend);
    assert.equal(report.productionChangeAuthorized, false);
    assert.equal(report.liveAttested, false);
  });
}

const { createContext, disposeContext } = require('../../scripts/v236-operator-packet-rehearsal.cjs');
const { createOperatorExecutor } = require('../../scripts/v236-operator-packet-executor.cjs');

function withContext(fn) {
  const ctx = createContext(createSimBackend(), 'unit');
  try { return fn(ctx); } finally { disposeContext(ctx); }
}

function allSteps(packet) {
  return [...packet.preflight, ...packet.forward, ...Object.values(packet.inverses).flat()];
}

test('V236 emitted packet has no executable shell for unresolved identities and never targets a canonical name', () => {
  withContext((ctx) => {
    const { packet, names, ids } = ctx;
    const protectedNames = [names.proxy, names.api, `${names.proxy}-preimage`, `${names.api}-preimage`];
    for (const step of allSteps(packet)) {
      assert.ok(!step.command.some((arg) => arg.includes('$(') || arg.includes('`')), `${step.id} contains shell substitution`);
      if (step.command.includes('@candidate-id')) {
        assert.equal(step.shell, null, `${step.id} must not print an executable shell`);
        assert.ok(step.candidateIdentity && HEX64(step.candidateIdentity.retainedId), step.id);
      }
      if (['stop', 'rm', 'update', 'start', 'rename', 'network', 'inspect'].includes(step.command[1])) {
        const targets = step.command.slice(2).filter((arg) => protectedNames.includes(arg));
        const isRenameTarget = step.command[1] === 'rename' && protectedNames.includes(step.command[3]);
        assert.ok(targets.length === 0 || isRenameTarget, `${step.id} targets a name`);
      }
    }
    // API-only recovery may inspect or reload the unchanged proxy but never mutate it.
    for (const step of packet.inverses.apiOnlyRecovery) {
      if (step.command.includes(ids.proxy)) assert.equal(step.command[1], 'exec', step.id);
    }
    const post = packet.inverses.postExposureRollback.map((step) => step.id);
    assert.ok(!post.includes('proxy-pre-exposure-start-retained'));
    assert.ok(!packet.inverses.postExposureRollback.some((step) => step.command.includes(ids.proxy)
      && ['start', 'rename', 'network'].includes(step.command[1])), 'no retained checkout proxy fallback after exposure');
    const baselineStart = packet.inverses.postExposureRollback.find((step) => step.id === 'proxy-post-exposure-start-managed-baseline');
    assert.deepEqual(baselineStart.command, ['docker', 'start', '@candidate-id']);
    assert.equal(baselineStart.candidateIdentity.role, 'baseline');
    assert.ok(post.indexOf('proxy-post-exposure-inspect-managed-baseline') < post.indexOf('proxy-post-exposure-start-managed-baseline'));
    assert.ok(post.indexOf('api-inverse-start-retained') < post.indexOf('proxy-post-exposure-create-managed-baseline'));
    assert.ok(packet.inverses.apiOnlyRecovery.some((step) => step.id === 'api-inverse-routing-reload-proxy-if-ip-changed' && step.conditionalFollowup));
    assert.ok(packet.forward.find((step) => step.id === 'proxy-disconnect-network').command.includes(ids.proxy));
  });
});

function HEX64(value) { return /^[a-f0-9]{64}$/.test(value); }

test('V236 executor refuses without a runner, on packet tamper, wrong pin or wrong recovery kind', () => {
  withContext((ctx) => {
    const journalFile = path.join(ctx.layout.private, 'other.journal');
    assert.throws(() => createOperatorExecutor({ packet: ctx.packet, journalFile }), /production execution is not authorized/);
    const tampered = { ...ctx.packet, forward: ctx.packet.forward.slice(1) };
    assert.throws(() => createOperatorExecutor({ packet: tampered, docker: ctx.runner, journalFile }), /packet bytes differ/);
    assert.throws(() => createOperatorExecutor({ packet: ctx.packet, docker: ctx.runner, journalFile, expectedPacketSha256: 'f'.repeat(64) }), /independently pinned/);
    ctx.forwardUntil('api-stop-immediate');
    assert.throws(() => ctx.executor.recover({ kind: 'postExposureRollback' }), /requires apiOnlyRecovery/);
  });
});

test('V236 executor refuses an unknown retained ID, a retained-ID or foreign CID record, an unsafe CID path and a broken journal', () => {
  const refuseAfter = (setup, pattern) => withContext((ctx) => {
    ctx.forwardUntil('proxy-create-candidate');
    setup(ctx);
    const before = ctx.log.filter((argv) => ['stop', 'start', 'rm', 'rename', 'update', 'network'].includes(argv[0])).length;
    assert.throws(() => ctx.executor.recover(), (error) => error.code === 'OPERATOR_REFUSED' && pattern.test(error.message));
    assert.equal(ctx.log.filter((argv) => ['stop', 'start', 'rm', 'rename', 'update', 'network'].includes(argv[0])).length, before);
  });
  const cid = (ctx) => path.join(ctx.layout.private, 'proxy.cid');
  refuseAfter((ctx) => ctx.backend.sim.containers.delete(ctx.ids.proxy), /retained ID is missing/);
  refuseAfter((ctx) => fs.writeFileSync(cid(ctx), ctx.ids.proxy, { mode: 0o600 }), /names the retained original/);
  refuseAfter((ctx) => fs.writeFileSync(cid(ctx), ctx.backend.createForeign(`${ctx.names.tag}-other`), { mode: 0o600 }), /verified spec|journal/);
  refuseAfter((ctx) => fs.writeFileSync(cid(ctx), 'not-an-id', { mode: 0o600 }), /full container ID/);
  refuseAfter((ctx) => fs.symlinkSync(path.join(ctx.layout.private, 'elsewhere'), cid(ctx)), /private regular file/);
  refuseAfter((ctx) => { fs.writeFileSync(cid(ctx), '', { mode: 0o600 }); fs.chmodSync(ctx.layout.private, 0o755); }, /not private/);
  refuseAfter((ctx) => {
    const file = path.join(ctx.layout.private, 'stage.journal');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('"step-done"', '"step-gone"'));
  }, /journal/);
});

test('V236 executor refuses forced removal and an unverified candidate removal while running', () => {
  withContext((ctx) => {
    ctx.forwardUntil('proxy-start-candidate');
    const identity = ctx.packet.forward.find((step) => step.id === 'proxy-create-candidate').candidateIdentity;
    // Non-members are refused before any removal rule runs.
    assert.throws(() => ctx.executor.runStep({ id: 'x', phase: 'proxy-pre-exposure', command: ['docker', 'rm', '-f', '@candidate-id'], candidateIdentity: identity }), /forced removal refused|exact packet membership/);
    ctx.executor.runStep(ctx.packet.forward.find((step) => step.id === 'proxy-start-candidate'));
    const removal = ctx.packet.inverses.postExposureRollback.find((step) => step.id === 'proxy-post-exposure-remove-candidate');
    // Inverse steps outside an active recovery are refused by sequence custody.
    assert.throws(() => ctx.executor.runStep(removal), /still running|exact next step/);
    const unstartedOnly = ctx.packet.inverses.preExposureRecovery.find((step) => step.id === 'proxy-pre-exposure-cleanup-unstarted');
    assert.throws(() => ctx.executor.runStep(unstartedOnly), /candidate identity refused|exact next step/);
  });
});
