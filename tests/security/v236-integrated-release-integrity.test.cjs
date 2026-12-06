'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { createContext, disposeContext } = require('../../scripts/v236-operator-packet-rehearsal.cjs');
const { createSimBackend } = require('./fixtures/v236-sim-docker.cjs');
const { createPrivateOperatorAdapter, fileDigest, EXECUTOR_FILE } = require('../../scripts/v236-operator-adapter.cjs');

const FULL = 'a'.repeat(64);
const OTHER = 'b'.repeat(64);

function custodyApi() {
  try {
    return require('../../scripts/v236-release-custody.cjs');
  } catch (error) {
    assert.fail(`release custody is not implemented: ${error.message}`);
  }
}

function rows(pairs) {
  return pairs.map(([file, hash]) => ({ path: file, sha256: hash }));
}

function stdoutOf(pairs) {
  return pairs.map(([file, hash]) => `${file} ${hash}`).join('\n') + '\n';
}

test('strict closure comparison accepts an exact set in any order and rejects every other shape', () => {
  const { strictCompareClosure } = custodyApi();
  const expected = rows([['a.js', FULL], ['b.js', OTHER], ['c.js', 'c'.repeat(64)]]);
  const exact = [['a.js', FULL], ['b.js', OTHER], ['c.js', 'c'.repeat(64)]];
  const shuffled = [['c.js', 'c'.repeat(64)], ['a.js', FULL], ['b.js', OTHER]];
  assert.equal(strictCompareClosure(expected, stdoutOf(exact)).ok, true);
  assert.equal(strictCompareClosure(expected, stdoutOf(shuffled)).ok, true);
  assert.equal(strictCompareClosure(expected, stdoutOf(shuffled)).count, 3);
  assert.equal(strictCompareClosure(expected, stdoutOf(exact.slice(0, 2))).reason, 'missing');
  assert.equal(strictCompareClosure(expected, stdoutOf([...exact, ['d.js', FULL]])).reason, 'extra');
  assert.equal(strictCompareClosure(expected, stdoutOf([['a.js', FULL], ['a.js', FULL], ['b.js', OTHER], ['c.js', 'c'.repeat(64)]])).reason, 'duplicate');
  assert.equal(strictCompareClosure(expected, stdoutOf([['a.js', OTHER], ['a.js', FULL], ['b.js', OTHER], ['c.js', 'c'.repeat(64)]])).reason, 'conflict');
  assert.equal(strictCompareClosure(expected, stdoutOf([['a.js', OTHER], ['b.js', OTHER], ['c.js', 'c'.repeat(64)]])).reason, 'mismatch');
  assert.equal(strictCompareClosure(expected, 'a.js not-a-hash\n').reason, 'malformed');
  assert.equal(strictCompareClosure([{ path: 'a.js', sha256: 'nope' }], stdoutOf([['a.js', FULL]])).reason, 'malformed-expected');
  const many = Array.from({ length: 56 }, (_, i) => [`f${i}.js`, crypto.createHash('sha256').update(String(i)).digest('hex')]);
  const compared = strictCompareClosure(rows(many), stdoutOf(many.slice().reverse()));
  assert.equal(compared.ok, true);
  assert.equal(compared.count, 56);
});

test('release custody binds packet source and manifest to independent checkout and stage bytes', () => {
  const { verifyReleaseCustody } = custodyApi();
  const root = path.resolve(__dirname, '../..');
  const stage = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'v236-custody-'));
  fs.chmodSync(stage, 0o700);
  try {
    const bound = verifyReleaseCustody({ root, stageDir: stage });
    assert.equal(bound.ok, true);
    assert.match(bound.sourceCommit, /^[a-f0-9]{40}$/);
    assert.match(bound.sourceTree, /^[a-f0-9]{40}$/);
    assert.match(bound.manifestDigest, /^[a-f0-9]{64}$/);
    assert.equal(bound.closureRows, 48);
    assert.equal(bound.reviewedDocs, 8);
    assert.equal(bound.manifestDigest === bound.packetEcho, false);
    const wrong = verifyReleaseCustody({
      root, stageDir: stage, testedSource: 'b'.repeat(40), expectedManifestDigest: bound.manifestDigest,
    });
    assert.equal(wrong.ok, false);
    assert.match(wrong.reason, /source/);
    const wrongManifest = verifyReleaseCustody({
      root, stageDir: stage, testedSource: bound.sourceCommit, expectedManifestDigest: OTHER,
    });
    assert.equal(wrongManifest.ok, false);
    assert.match(wrongManifest.reason, /manifest/);
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
});

test('inspected runtime identity requires image, mounts, user, rootfs, caps and ports', () => {
  const { matchInspectedIdentity } = custodyApi();
  const mount = { source: '/private/app', target: '/app', type: 'bind', mode: 'ro', rw: false };
  const expected = {
    imageId: `sha256:${FULL}`,
    user: '504:20',
    readonlyRootfs: true,
    capDrop: ['ALL'],
    securityOpt: ['no-new-privileges:true'],
    restart: 'no',
    mounts: [mount],
    publishedPorts: { '3001/tcp': { hostIp: '127.0.0.1', hostPort: 42111 } },
  };
  const row = {
    imageId: expected.imageId, user: '504:20', readonlyRootfs: true,
    capDrop: ['ALL'], securityOpt: ['no-new-privileges:true'], restart: 'no',
    mounts: [mount],
    publishedPorts: { '3001/tcp': { hostIp: '127.0.0.1', hostPort: 42111 } },
  };
  assert.equal(matchInspectedIdentity(expected, row).ok, true);
  assert.equal(matchInspectedIdentity(expected, { ...row, mounts: [mount, { ...mount, target: '/extra' }] }).reason, 'extra-mount');
  assert.equal(matchInspectedIdentity(expected, { ...row, imageId: `sha256:${OTHER}` }).reason, 'image-id');
  assert.equal(matchInspectedIdentity(expected, { ...row, publishedPorts: { '3001/tcp': { hostIp: '127.0.0.1', hostPort: 3001 } } }).reason, 'canonical-port');
  assert.equal(matchInspectedIdentity(expected, { ...row, user: '0:0' }).reason, 'user');
});

test('adapter freezes packet membership and rejects a duplicate step id', () => {
  const ctx = createContext(createSimBackend(), 'unit');
  try {
    const step = ctx.packet.forward.find((item) => item.id === 'api-stop-immediate');
    const original = step.command.slice();
    step.command.splice(0, step.command.length, 'docker', 'rm', '-f', ctx.ids.api);
    assert.throws(() => ctx.adapter.runStep(ctx.packet.forward.find((item) => item.id === 'api-stop-immediate')), /OPERATOR_REFUSED.*(mutable|membership|frozen)/i);
    step.command.splice(0, step.command.length, ...original);
    const body = { ...ctx.packet };
    delete body.packetSha256;
    body.forward = body.forward.concat([{ ...step, command: original }]);
    const packetSha256 = crypto.createHash('sha256').update(`${JSON.stringify(body)}\n`).digest('hex');
    assert.throws(() => createPrivateOperatorAdapter({
      packet: { ...body, packetSha256 },
      docker: () => { throw new Error('duplicate id must be refused before a runner call'); },
      journalFile: path.join(ctx.layout.private, 'dup.journal'),
      expectedPacketSha256: packetSha256,
      testedSource: body.sourceCommit,
      expectedManifestDigest: body.manifestDigest,
      runnerDigest: fileDigest(EXECUTOR_FILE),
      verifierDigest: fileDigest(require.resolve('../../scripts/v236-operator-adapter.cjs')),
    }), /OPERATOR_REFUSED.*duplicate/i);
  } finally {
    disposeContext(ctx);
  }
});

test('a failed operation is not replayed and a journal failure is not called recovery', () => {
  const ctx = createContext(createSimBackend(), 'unit');
  try {
    ctx.forwardUntil('api-stop-immediate');
    ctx.faults.skip.push((argv) => argv[0] === 'stop');
    const step = ctx.packet.forward.find((item) => item.id === 'api-stop-immediate');
    assert.throws(() => ctx.adapter.runStep(step), /STEP_FAILED/);
    assert.throws(() => ctx.adapter.runStep(step), /cannot be rewritten as success/);
    const journal = path.join(ctx.layout.private, 'stage.journal');
    fs.chmodSync(journal, 0o400);
    assert.throws(() => ctx.adapter.recover());
    const text = fs.readFileSync(journal, 'utf8');
    assert.equal(text.includes('recovery-done'), false);
  } finally {
    disposeContext(ctx);
  }
});

test('unrelated stopped container is not an authorized failure-removal target', () => {
  const ctx = createContext(createSimBackend(), 'unit');
  try {
    const foreign = ctx.backend.createForeign('synthetic-unrelated-container');
    assert.equal(ctx.adapter.inspect(foreign).id, foreign);
    const before = ctx.log.length;
    assert.throws(() => ctx.adapter.diagnoseAndRemove(foreign), /OPERATOR_REFUSED/);
    assert.equal(ctx.log.slice(before).some(argv => argv[0] === 'rm'), false);
    assert.equal(ctx.adapter.inspect(foreign).id, foreign);
  } finally {
    disposeContext(ctx);
  }
});

test('forward mutation after preflight still requires exact next step', () => {
  const ctx = createContext(createSimBackend(), 'unit');
  try {
    ctx.adapter.runPreflight();
    const rename = ctx.packet.forward.find(step => step.id === 'api-rename-immediate');
    const before = ctx.log.length;
    assert.throws(() => ctx.adapter.runStep(rename), /OPERATOR_REFUSED/);
    assert.equal(ctx.log.slice(before).some(argv => argv[0] === 'rename'), false);
    assert.equal(ctx.adapter.inspect(ctx.ids.api).name, ctx.names.api);
  } finally {
    disposeContext(ctx);
  }
});

test('runtime identity rejects an unexpected published port', () => {
  const { matchInspectedIdentity } = custodyApi();
  const expected = {
    imageId: `sha256:${FULL}`, user: '504:20', readonlyRootfs: true,
    capDrop: ['ALL'], securityOpt: ['no-new-privileges:true'], restart: 'no',
    mounts: [], publishedPorts: { '3001/tcp': { hostIp: '127.0.0.1', hostPort: 42111 } },
  };
  assert.equal(matchInspectedIdentity(expected, {
    ...expected, publishedPorts: { ...expected.publishedPorts, '9999/tcp': { hostIp: '127.0.0.1', hostPort: 42112 } },
  }).ok, false);
});

test('runtime identity rejects missing hardening evidence', () => {
  const { matchInspectedIdentity } = custodyApi();
  assert.equal(matchInspectedIdentity({}, {}).ok, false);
});

test('runtime identity rejects privilege, added capabilities and network drift', () => {
  const { matchInspectedIdentity } = custodyApi();
  const expected = {
    imageId: `sha256:${FULL}`, user: '504:20', readonlyRootfs: true, privileged: false,
    capDrop: ['ALL'], capAdd: [], securityOpt: ['no-new-privileges:true'], restart: 'no',
    mounts: [], publishedPorts: { '3001/tcp': { hostIp: '127.0.0.1', hostPort: 42111 } },
    networks: { fixture: { aliases: ['proxy-config-api'] } },
  };
  assert.equal(matchInspectedIdentity(expected, { ...expected, privileged: true }).reason, 'privileged');
  assert.equal(matchInspectedIdentity(expected, { ...expected, capAdd: ['NET_ADMIN'] }).reason, 'cap-add');
  assert.equal(matchInspectedIdentity(expected, { ...expected, networks: { fixture: { aliases: ['proxy-config-api'] }, extra: { aliases: [] } } }).reason, 'network');
  assert.equal(matchInspectedIdentity({ ...expected, publishedPorts: { '3001/tcp': { hostIp: '127.0.0.1', hostPort: 3001 } }, fixtureEphemeral: true }, {
    ...expected, publishedPorts: { '3001/tcp': { hostIp: '127.0.0.1', hostPort: 3001 } }, fixtureEphemeral: true,
  }).reason, 'canonical-port');
});

test('real operator requires verified custody and the synthetic contract cannot install a runtime', () => {
  const ctx = createContext(createSimBackend(), 'unit');
  try {
    assert.throws(() => createPrivateOperatorAdapter({
      packet: ctx.packet,
      docker: () => { throw new Error('custody refusal must happen before a runner call'); },
      journalFile: path.join(ctx.layout.private, 'custody.journal'),
      expectedPacketSha256: ctx.packet.packetSha256,
      testedSource: ctx.packet.sourceCommit,
      expectedManifestDigest: ctx.packet.manifestDigest,
      runnerDigest: fileDigest(EXECUTOR_FILE),
      verifierDigest: fileDigest(require.resolve('../../scripts/v236-operator-adapter.cjs')),
    }), /OPERATOR_REFUSED.*custody/i);
    assert.throws(() => createPrivateOperatorAdapter({
      packet: ctx.packet,
      docker: () => { throw new Error('synthetic runtime refusal must happen before a runner call'); },
      journalFile: path.join(ctx.layout.private, 'synthetic.journal'),
      expectedPacketSha256: ctx.packet.packetSha256,
      testedSource: ctx.packet.sourceCommit,
      expectedManifestDigest: ctx.packet.manifestDigest,
      runnerDigest: fileDigest(EXECUTOR_FILE),
      verifierDigest: fileDigest(require.resolve('../../scripts/v236-operator-adapter.cjs')),
      fixtureContract: 'synthetic-nonlive',
      ownerRuntime: true,
    }), /OPERATOR_REFUSED.*(owner runtime|synthetic)/i);
  } finally {
    disposeContext(ctx);
  }
});

test('an incomplete begin is not replayed and a journal write failure is not called recovery', () => {
  const opened = createContext(createSimBackend(), 'unit');
  try {
    opened.adapter.runPreflight();
    const next = opened.packet.forward[0];
    opened.adapter.journal.append({ kind: 'step-begin', stepId: next.id, phase: next.phase });
    const before = opened.log.length;
    assert.throws(() => opened.adapter.runStep(next), /OPERATOR_REFUSED/);
    assert.equal(opened.log.slice(before).some((argv) => argv[0] === 'stop'), false);
  } finally {
    disposeContext(opened);
  }
  const ctx = createContext(createSimBackend(), 'unit');
  try {
    ctx.forwardUntil('api-start-candidate');
    const candidateId = fs.readFileSync(path.join(ctx.layout.private, 'api.cid'), 'utf8').trim();
    const container = ctx.backend.sim.containers.get(candidateId);
    container.running = false;
    container.status = 'exited';
    container.exitCode = 7;
    container.finishedAt = container.startedAt;
    const journal = path.join(ctx.layout.private, 'stage.journal');
    fs.chmodSync(journal, 0o400);
    const uncertain = ctx.adapter.diagnoseAndRemove(candidateId);
    assert.equal(uncertain.journalUncertain, true);
    assert.equal(uncertain.claimedRecovery, false);
    assert.equal(uncertain.removed, true);
    fs.chmodSync(journal, 0o600);
  } finally {
    disposeContext(ctx);
  }
});

test('absent proxy after an uncertain start never selects the pre-exposure inverse', () => {
  for (const closeBegin of [false, true]) {
    const ctx = createContext(createSimBackend(), 'unit');
    try {
      ctx.forwardUntil('proxy-start-candidate');
      const id = fs.readFileSync(path.join(ctx.layout.private, 'proxy.cid'), 'utf8').trim();
      const step = ctx.packet.forward.find(item => item.id === 'proxy-start-candidate');
      ctx.adapter.journal.append({ kind: 'step-begin', stepId: step.id, phase: step.phase });
      if (closeBegin) ctx.adapter.journal.append({ kind: 'step-failed', stepId: step.id, code: 'STEP_FAILED' });
      // Simulate observed absence after the attempted start, without a durable
      // exposure or removal receipt. No real Docker calls are involved.
      ctx.backend.sim.containers.delete(id);
      assert.equal(ctx.adapter.inspect(id), null);
      assert.equal(ctx.adapter.selectRecovery(), 'postExposureRollback');
    } finally {
      disposeContext(ctx);
    }
  }
});

test('raw executor runStep enforces packet membership and sequence order', () => {
  const ctx = createContext(createSimBackend(), 'unit');
  try {
    ctx.adapter.runPreflight();
    const rename = ctx.packet.forward.find((step) => step.id === 'api-rename-immediate');
    const before = ctx.log.length;
    assert.throws(() => ctx.executor.runStep(rename), /OPERATOR_REFUSED.*(membership|next step|exact)/i);
    assert.equal(ctx.log.slice(before).some((argv) => argv[0] === 'rename'), false);
    assert.throws(
      () => ctx.executor.runStep({ id: 'not-a-packet-step', phase: 'preflight', command: ['docker', 'inspect', ctx.ids.api] }),
      /OPERATOR_REFUSED.*(membership|exact)/i,
    );
  } finally {
    disposeContext(ctx);
  }
});

test('caller-declared ownerRuntime is never real-mode authorization', () => {
  const ctx = createContext(createSimBackend(), 'unit');
  try {
    assert.throws(() => createPrivateOperatorAdapter({
      packet: ctx.packet,
      docker: () => { throw new Error('ownerRuntime must be refused before a runner call'); },
      journalFile: path.join(ctx.layout.private, 'owner-flag.journal'),
      expectedPacketSha256: ctx.packet.packetSha256,
      testedSource: ctx.packet.sourceCommit,
      expectedManifestDigest: ctx.packet.manifestDigest,
      runnerDigest: fileDigest(EXECUTOR_FILE),
      verifierDigest: fileDigest(require.resolve('../../scripts/v236-operator-adapter.cjs')),
      ownerRuntime: true,
    }), /OPERATOR_REFUSED.*(owner mode|owner runtime|custody)/i);
  } finally {
    disposeContext(ctx);
  }
});

test('packet-created candidate holding an owner-shaped name is removable by full CID only', () => {
  const ctx = createContext(createSimBackend(), 'unit');
  try {
    ctx.forwardUntil('api-verify-loopback-admin-check');
    const candidateId = fs.readFileSync(path.join(ctx.layout.private, 'api.cid'), 'utf8').trim();
    const container = ctx.backend.sim.containers.get(candidateId);
    assert.ok(container);
    // Simulate an owner-shaped identity on the packet-created candidate only.
    // Removal must still authorize by full CID + journal + exited state.
    container.name = 'dev-proxy-config-api';
    container.running = false;
    container.status = 'exited';
    container.exitCode = 7;
    container.finishedAt = container.startedAt || new Date().toISOString();
    const foreign = ctx.backend.createForeign('dev-proxy');
    const beforeForeign = ctx.adapter.inspect(foreign);
    const result = ctx.adapter.diagnoseAndRemove(candidateId);
    assert.equal(result.removed, true);
    assert.equal(ctx.adapter.inspect(candidateId), null);
    assert.equal(ctx.adapter.inspect(foreign).id, foreign);
    assert.equal(beforeForeign.id, foreign);
    assert.throws(() => ctx.adapter.diagnoseAndRemove(foreign), /OPERATOR_REFUSED/);
  } finally {
    disposeContext(ctx);
  }
});

test('raw execution rejects a changed next-step payload before mutation and journals exact execution only once', () => {
  const ctx = createContext(createSimBackend(), 'unit');
  try {
    ctx.forwardUntil('api-stop-immediate');
    const stop = ctx.packet.forward.find(step => step.id === 'api-stop-immediate');
    const rename = ctx.packet.forward.find(step => step.id === 'api-rename-immediate');
    const before = ctx.log.length;
    assert.throws(() => ctx.executor.runStep({ ...stop, command: rename.command }), /OPERATOR_REFUSED.*membership/i);
    assert.equal(ctx.log.slice(before).some(argv => argv[0] === 'rename'), false);
    assert.equal(ctx.executor.inspect(ctx.ids.api).name, ctx.names.api);
    const result = ctx.executor.runStep(stop);
    assert.equal(result.outcome, 'ran');
    assert.equal(ctx.executor.journal.entries().filter(row => row.kind === 'step-done' && row.stepId === stop.id).length, 1);
    const after = ctx.log.length;
    assert.equal(ctx.executor.runStep(stop).outcome, 'noop');
    assert.equal(ctx.log.slice(after).some(argv => argv[0] === 'stop'), false);
    assert.equal(ctx.executor.journal.entries().filter(row => row.kind === 'step-done' && row.stepId === stop.id).length, 1);
  } finally {
    disposeContext(ctx);
  }
});

test('completed inverse after recovery-end noops exact identity and refuses mutation without a new recovery', () => {
  const ctx = createContext(createSimBackend(), 'unit');
  try {
    ctx.forwardUntil('api-start-candidate');
    const recovery = ctx.executor.recover();
    assert.equal(recovery.selected, 'apiOnlyRecovery');
    const last = recovery.results[recovery.results.length - 1];
    const step = ctx.packet.inverses.apiOnlyRecovery.find((item) => item.id === last.id);
    assert.ok(step);
    const begins = ctx.executor.journal.entries().filter((row) => row.kind === 'recovery-begin').length;
    const dones = ctx.executor.journal.entries().filter((row) => row.kind === 'step-done' && row.stepId === step.id).length;
    const before = ctx.log.length;
    assert.equal(ctx.executor.runStep(step).outcome, 'noop');
    assert.equal(ctx.log.slice(before).length, 0);
    assert.equal(ctx.executor.journal.entries().filter((row) => row.kind === 'recovery-begin').length, begins);
    assert.equal(ctx.executor.journal.entries().filter((row) => row.kind === 'step-done' && row.stepId === step.id).length, dones);
    assert.throws(
      () => ctx.executor.runStep({ ...step, command: ['docker', 'rm', '-f', ctx.ids.api] }),
      /OPERATOR_REFUSED.*membership/i,
    );
    assert.equal(ctx.log.slice(before).some((argv) => argv[0] === 'rm'), false);
  } finally {
    disposeContext(ctx);
  }
});
