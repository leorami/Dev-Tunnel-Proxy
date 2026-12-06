'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createContext, disposeContext } = require('../../scripts/v236-operator-packet-rehearsal.cjs');
const { createSimBackend } = require('./fixtures/v236-sim-docker.cjs');
const {
  createOperatorExecutor, pollReadiness, redactDiagnostic, publicDiagnostic, normalizeRow,
} = require('../../scripts/v236-operator-packet-executor.cjs');

const FULL = 'a'.repeat(64);
const OTHER = 'b'.repeat(64);

function clock() {
  let t = 0;
  return {
    now: () => t,
    sleep: (ms) => { t += ms; },
    advance: (ms) => { t += ms; },
  };
}

function pinOf(id, extra = {}) {
  return { id, running: true, restartCount: 0, health: 'none', ...extra };
}

test('readiness retries only connection refusal and timeout, then accepts the expected status', () => {
  const time = clock();
  const seen = [];
  let n = 0;
  const result = pollReadiness({
    expectedStatus: 401,
    deadlineMs: 10000,
    intervalMs: 250,
    probeTimeoutMs: 800,
    now: time.now,
    sleep: time.sleep,
    pin: () => pinOf(FULL),
    probe: ({ timeoutMs }) => {
      seen.push(timeoutMs);
      n += 1;
      if (n < 3) return { code: n === 1 ? 'ECONNREFUSED' : 'ETIMEDOUT' };
      return { status: 401 };
    },
  });
  assert.equal(result.ok, true);
  assert.equal(result.klass, 'http-401');
  assert.equal(result.attempts, 3);
  assert.deepEqual(seen, [800, 800, 800]);
  assert.ok(result.elapsedMs >= 500);
});

test('readiness does not mask a wrong status, a foreign id, a restart, or a deadline', () => {
  const wrong = pollReadiness({
    expectedStatus: 401,
    now: () => 0,
    sleep: () => { throw new Error('must not retry a wrong status'); },
    pin: () => pinOf(FULL),
    probe: () => ({ status: 500 }),
  });
  assert.equal(wrong.ok, false);
  assert.equal(wrong.klass, 'http-500');
  assert.equal(wrong.attempts, 1);

  const auth = pollReadiness({
    expectedStatus: 401,
    now: () => 0,
    sleep: () => { throw new Error('must not retry an auth regression'); },
    pin: () => pinOf(FULL),
    probe: () => ({ status: 200 }),
  });
  assert.equal(auth.ok, false);
  assert.equal(auth.klass, 'http-200');

  let drifted = false;
  const foreign = pollReadiness({
    expectedStatus: 401,
    now: () => 0,
    sleep: () => { drifted = true; },
    pin: () => pinOf(drifted ? OTHER : FULL),
    probe: () => ({ code: 'ECONNREFUSED' }),
  });
  assert.equal(foreign.ok, false);
  assert.equal(foreign.klass, 'state-drift');

  let restarted = false;
  const restart = pollReadiness({
    expectedStatus: 200,
    now: () => 0,
    sleep: () => { restarted = true; },
    pin: () => pinOf(FULL, { restartCount: restarted ? 1 : 0 }),
    probe: () => ({ code: 'TIMEOUT' }),
  });
  assert.equal(restart.ok, false);
  assert.equal(restart.klass, 'state-drift');

  const time = clock();
  const deadline = pollReadiness({
    expectedStatus: 401,
    deadlineMs: 1000,
    intervalMs: 250,
    now: time.now,
    sleep: time.sleep,
    pin: () => pinOf(FULL),
    probe: () => ({ code: 'ECONNREFUSED' }),
  });
  assert.equal(deadline.ok, false);
  assert.equal(deadline.klass, 'deadline');
  assert.ok(deadline.attempts >= 1);
  assert.ok(deadline.elapsedMs <= 1000);
});

test('admin 401 and notifications 200 stay distinct checks, including on the retained inverse', () => {
  const calls = [];
  const pinned = [];
  const time = clock();
  let attempt = 0;
  const ctx = createContext(createSimBackend(), 'unit', {
    hooks: {
      now: time.now,
      sleep: time.sleep,
      probeAttempt: (step) => {
        calls.push(step.id);
        attempt += 1;
        if (step.id.endsWith('admin-check') && attempt < 3) return { code: 'ECONNREFUSED' };
        if (step.id.endsWith('notifications') && attempt < 5) return { code: 'ECONNREFUSED' };
        return { status: step.expectedStatus };
      },
      pinState: (step) => {
        const candidate = fs.readFileSync(path.join(ctx.layout.private, 'api.cid'), 'utf8').trim();
        const id = step.id.startsWith('api-inverse-') ? ctx.ids.api : candidate;
        pinned.push(id);
        return pinOf(id);
      },
    },
  });
  try {
    const lie = createOperatorExecutor({
      packet: ctx.packet,
      docker: ctx.runner,
      journalFile: path.join(ctx.layout.private, 'lie.journal'),
      expectedPacketSha256: ctx.packet.packetSha256,
      hooks: {
        now: time.now,
        sleep: time.sleep,
        probeAttempt: () => ({ status: 401 }),
        pinState: () => pinOf(ctx.ids.api),
      },
    });
    lie.runSteps(ctx.packet.preflight);
    ctx.forwardUntil('api-verify-loopback-admin-check');
    const candidateId = fs.readFileSync(path.join(ctx.layout.private, 'api.cid'), 'utf8').trim();
    assert.notEqual(candidateId, ctx.ids.api);
    const admin = ctx.packet.forward.find((step) => step.id === 'api-verify-loopback-admin-check');
    const notes = ctx.packet.forward.find((step) => step.id === 'api-verify-loopback-notifications');
    assert.equal(admin.expectedStatus, 401);
    assert.equal(notes.expectedStatus, 200);
    const adminResult = ctx.adapter.runStep(admin);
    assert.equal(adminResult.outcome, 'ran');
    assert.equal(adminResult.subjectId, candidateId);
    assert.equal(adminResult.role, 'candidate');
    attempt = 0;
    const notesResult = ctx.adapter.runStep(notes);
    assert.equal(notesResult.outcome, 'ran');
    assert.equal(notesResult.subjectId, candidateId);
    assert.ok(calls.includes(admin.id) && calls.includes(notes.id));
    assert.ok(pinned.every((id) => id === candidateId));
    // A separate executor without the forward journal cannot replay the verify
    // step: sequence membership/order refuses before any identity callback.
    assert.throws(() => lie.runStep(admin), /caller-selected identity refused|exact next step required|membership/i);
    attempt = 0;
    const recovery = ctx.adapter.recover();
    const inverse = recovery.results.find((row) => row.id === 'api-inverse-verify-loopback-admin-check');
    assert.equal(inverse.outcome, 'ran');
    assert.equal(inverse.subjectId, ctx.ids.api);
    assert.equal(inverse.role, 'retained');
    assert.equal(inverse.expectedStatus, undefined);
    const inverseStep = ctx.packet.inverses.apiOnlyRecovery.find((step) => step.id === 'api-inverse-verify-loopback-admin-check');
    assert.equal(inverseStep.expectedStatus, 401);
  } finally {
    disposeContext(ctx);
  }
});

test('pinned rename destination is allowed and every other name target is refused', () => {
  const crypto = require('node:crypto');
  const digestOf = (body) => crypto.createHash('sha256').update(`${JSON.stringify(body)}\n`).digest('hex');
  const destructive = (log) => log.filter((argv) => ['stop', 'start', 'rm', 'rename', 'update', 'network'].includes(argv[0]));

  const cases = [
    { command: (ctx) => ['docker', 'rename', ctx.names.api, ctx.names.api], pattern: /not an operable target/ },
    { command: (ctx) => ['docker', 'rename', ctx.ids.api, 'somewhere-else'], pattern: /not the pinned name/ },
    { command: (ctx) => ['docker', 'rename', 'c'.repeat(64), ctx.names.api], pattern: /foreign/ },
    { command: (ctx) => ['docker', 'rm', '-f', ctx.ids.api], pattern: /forced removal/ },
    { command: (ctx) => ['docker', 'stop', ctx.names.api], pattern: /not an operable target/ },
    { command: () => ['sh', '-c', 'rm -rf /'], pattern: /not a docker step|unapproved/i },
  ];

  const ctx = createContext(createSimBackend(), 'unit');
  try {
    ctx.forwardUntil('api-start-candidate');
    const rename = ctx.packet.inverses.apiOnlyRecovery.find((step) => step.id === 'api-inverse-rename-retained');
    assert.equal(rename.command[1], 'rename');
    assert.equal(rename.command[2], ctx.ids.api);
    assert.equal(rename.command[3], ctx.names.api);
    const stop = Object.assign(new Error('stop-at-rename'), { code: 'STOP_AT_RENAME' });
    assert.throws(
      () => ctx.executor.recover({ beforeStep: (step) => { if (step.id === rename.id) throw stop; } }),
      (error) => error === stop || error.code === 'STOP_AT_RENAME',
    );
    // Caller mutation of the same step id is refused by exact packet membership
    // before any lower-level rename/removal rule runs.
    for (const item of cases) {
      const before = destructive(ctx.log).length;
      assert.throws(
        () => ctx.executor.runStep({ ...rename, command: item.command(ctx) }),
        (error) => error.code === 'OPERATOR_REFUSED' && /exact packet membership/i.test(error.message),
      );
      assert.equal(destructive(ctx.log).length, before);
    }
  } finally {
    disposeContext(ctx);
  }

  // Lower-level operable-target / pinned-name / forced-removal guards still need
  // coverage: bake each argv into an isolated valid pinned packet so membership
  // passes and the retained-step rules refuse with zero destructive effects.
  for (const item of cases) {
    const isolated = createContext(createSimBackend(), 'unit');
    try {
      const { packetSha256: _ignored, ...body } = structuredClone(isolated.packet);
      const steps = body.inverses.apiOnlyRecovery;
      const index = steps.findIndex((step) => step.id === 'api-inverse-rename-retained');
      assert.ok(index >= 0);
      steps[index] = { ...steps[index], command: item.command(isolated) };
      const digest = digestOf(body);
      const pinned = { ...body, packetSha256: digest };
      const journalFile = path.join(isolated.layout.private, `pinned-${digest.slice(0, 12)}.journal`);
      const executor = createOperatorExecutor({
        packet: pinned,
        docker: isolated.runner,
        journalFile,
        expectedPacketSha256: digest,
      });
      const rename = pinned.inverses.apiOnlyRecovery[index];
      const haltForward = Object.assign(new Error('stop-before-start'), { code: 'STOP_BEFORE_START' });
      executor.runSteps(pinned.preflight);
      assert.throws(
        () => executor.runSteps(pinned.forward, {
          beforeStep: (step) => { if (step.id === 'api-start-candidate') throw haltForward; },
        }),
        (error) => error === haltForward || error.code === 'STOP_BEFORE_START',
      );
      const halt = Object.assign(new Error('stop-at-rename'), { code: 'STOP_AT_RENAME' });
      assert.throws(
        () => executor.recover({ beforeStep: (step) => { if (step.id === rename.id) throw halt; } }),
        (error) => error === halt || error.code === 'STOP_AT_RENAME',
      );
      const before = destructive(isolated.log).length;
      assert.throws(
        () => executor.runStep(rename),
        (error) => error.code === 'OPERATOR_REFUSED' && item.pattern.test(error.message),
      );
      assert.equal(destructive(isolated.log).length, before);
    } finally {
      disposeContext(isolated);
    }
  }
});

test('pre-removal diagnostics are redacted and cannot block recovery', () => {
  const hooks = {
    diagnose() { throw new Error('ADMIN_TOKEN=supersecret must not leak'); },
  };
  const ctx = createContext(createSimBackend(), 'unit', { hooks });
  try {
    ctx.forwardUntil('api-start-candidate');
    assert.doesNotThrow(() => ctx.executor.recover());
    const leaked = ctx.executor.journal.entries().some((row) => JSON.stringify(row).includes('supersecret'));
    assert.equal(leaked, false);
    const row = ctx.executor.journal.entries().find((entry) => entry.kind === 'pre-removal-diagnostic');
    assert.ok(row, 'diagnostic row recorded');
    assert.equal(row.diagnostic.klass, 'diagnostic-failed');

    const redacted = redactDiagnostic({
      klass: 'http-500', elapsedMs: 12, running: false, status: 'exited', restartCount: 1, exitCode: 1,
      id: ctx.ids.api, logExcerpt: 'boot ADMIN_TOKEN=supersecret\nok', password: 'nope', env: { A: 'B' },
    });
    assert.equal(redacted.logExcerpt.includes('supersecret'), false);
    assert.equal(redacted.password, undefined);
    assert.equal(redacted.env, undefined);
    assert.equal(redacted.klass, 'http-500');
  } finally {
    disposeContext(ctx);
  }
});

test('readiness cannot accept a response after its monotonic deadline', () => {
  const time = clock();
  const result = pollReadiness({
    expectedStatus: 401, deadlineMs: 100, probeTimeoutMs: 800,
    now: time.now, sleep: time.sleep, pin: () => pinOf(FULL),
    probe: ({ timeoutMs }) => {
      time.advance(101);
      return { status: 401 };
    },
  });
  assert.equal(result.ok, false);
  assert.equal(result.klass, 'deadline');
});

test('readiness cannot accept success when identity changes during the probe', () => {
  const time = clock();
  let drifted = false;
  const result = pollReadiness({
    expectedStatus: 401, now: time.now, sleep: time.sleep,
    pin: () => pinOf(drifted ? OTHER : FULL),
    probe: () => { drifted = true; return { status: 401 }; },
  });
  assert.equal(result.ok, false);
  assert.equal(result.klass, 'state-drift');
});

test('api-only inverse reloads when forward routing already reloaded a stale upstream', () => {
  const ctx = createContext(createSimBackend(), 'unit');
  try {
    ctx.forwardUntil('proxy-stop-retained');
    const forward = ctx.adapter.journal.entries().find((row) => row.kind === 'step-done' && row.stepId === 'api-routing-reload-proxy-if-ip-changed');
    assert.equal(forward.reload, true);
    const recovery = ctx.adapter.recover();
    assert.equal(recovery.selected, 'apiOnlyRecovery');
    const inverse = recovery.results.find((row) => row.id === 'api-inverse-routing-reload-proxy-if-ip-changed');
    assert.equal(inverse.outcome, 'ran');
    assert.equal(inverse.reload, true);
  } finally {
    disposeContext(ctx);
  }
});

test('adapter rejects a caller-built step and a digest that is not the file on disk', () => {
  const ctx = createContext(createSimBackend(), 'unit');
  try {
    const step = ctx.packet.forward.find((item) => item.id === 'api-stop-immediate');
    assert.throws(() => ctx.adapter.runStep({ ...step, command: ['docker', 'rm', '-f', ctx.ids.api] }), /exact packet membership/);
    assert.throws(() => ctx.adapter.runStep({ id: 'not-a-step', command: ['docker', 'inspect', ctx.ids.api] }), /exact packet membership/);
    const { createPrivateOperatorAdapter } = require('../../scripts/v236-operator-adapter.cjs');
    assert.throws(() => createPrivateOperatorAdapter({
      packet: ctx.packet, docker: ctx.runner, journalFile: path.join(ctx.layout.private, 'bad.journal'),
      expectedPacketSha256: ctx.packet.packetSha256, testedSource: 'a'.repeat(40),
      runnerDigest: 'b'.repeat(64), verifierDigest: 'c'.repeat(64),
    }), /runner digest mismatch/);
  } finally {
    disposeContext(ctx);
  }
});

test('readiness bounds each individual probe by remaining monotonic time', () => {
  const time = clock();
  const seen = [];
  const result = pollReadiness({
    expectedStatus: 401, deadlineMs: 400, intervalMs: 250, probeTimeoutMs: 800,
    now: time.now, sleep: time.sleep, pin: () => pinOf(FULL),
    probe: ({ timeoutMs }) => {
      seen.push(timeoutMs);
      return { code: 'ECONNREFUSED' };
    },
  });
  assert.equal(result.ok, false);
  assert.deepEqual(seen, [400, 150]);
});

test('restart count comes from the inspect object and a missing count is not zero', () => {
  const imageId = `sha256:${'ab'.repeat(32)}`;
  const base = {
    Id: FULL, Name: '/candidate', Image: imageId,
    State: {
      Status: 'running', Running: true, StartedAt: 't', FinishedAt: '0001-01-01T00:00:00Z',
      RestartCount: 4, ExitCode: 0, OOMKilled: false, Health: { Status: 'none' },
    },
    Config: { Image: 'node:24' },
    HostConfig: { RestartPolicy: { Name: 'no' } },
    Mounts: [],
    NetworkSettings: { Networks: {} },
  };
  const counted = normalizeRow({ ...base, RestartCount: 1 });
  assert.equal(counted.restartCount, 1);
  assert.equal(counted.imageId, imageId);
  assert.equal(normalizeRow(base).restartCount, null);
  const unknown = pollReadiness({
    expectedStatus: 401, pin: () => pinOf(FULL, { restartCount: null }),
    probe: () => { throw new Error('probe must not run without a restart count'); },
  });
  assert.equal(unknown.ok, false);
  assert.equal(unknown.klass, 'restart-unknown');
  assert.equal(unknown.attempts, 0);
});

test('public diagnostics keep only classified scalars', () => {
  const row = publicDiagnostic({
    klass: 'note with a secret', status: 'password=hunter2', id: 'not-an-id',
    elapsedMs: 12, restartCount: 1.5, exitCode: 7, running: false, logExcerpt: 'ADMIN_PASSWORD=nope',
  });
  assert.equal(row.klass, 'inspect-only');
  assert.equal(row.status, undefined);
  assert.equal(row.id, undefined);
  assert.equal(row.restartCount, undefined);
  assert.equal(row.logExcerpt, undefined);
  assert.equal(JSON.stringify(row).includes('hunter2'), false);
  const kept = publicDiagnostic({ klass: 'http-500', status: 'exited', id: FULL, restartCount: 0, exitCode: 1, elapsedMs: 4, running: false });
  assert.equal(kept.klass, 'http-500');
  assert.equal(kept.status, 'exited');
  assert.equal(kept.id, FULL);
  assert.equal(kept.restartCount, 0);
});

test('integrated operator rejects a source mismatch before any runner call', () => {
  const ctx = createContext(createSimBackend(), 'unit');
  try {
    const { createPrivateOperatorAdapter, fileDigest, EXECUTOR_FILE } = require('../../scripts/v236-operator-adapter.cjs');
    const adapterFile = require.resolve('../../scripts/v236-operator-adapter.cjs');
    const runner = () => { assert.fail('source refusal must occur before runner call'); };
    const wrongSource = ctx.packet.sourceCommit === 'a'.repeat(40) ? 'b'.repeat(40) : 'a'.repeat(40);
    assert.notEqual(wrongSource, ctx.packet.sourceCommit);
    assert.throws(() => createPrivateOperatorAdapter({
      packet: ctx.packet, docker: runner,
      expectedPacketSha256: ctx.packet.packetSha256,
      testedSource: wrongSource,
      expectedManifestDigest: ctx.packet.manifestDigest,
      runnerDigest: fileDigest(EXECUTOR_FILE), verifierDigest: fileDigest(adapterFile),
      journalFile: path.join(ctx.layout.private, 'wrong-source.journal'),
    }), /OPERATOR_REFUSED.*source/i);
  } finally {
    disposeContext(ctx);
  }
});

test('integrated operator rejects a manifest mismatch before any runner call', () => {
  const ctx = createContext(createSimBackend(), 'unit');
  try {
    const { createPrivateOperatorAdapter, fileDigest, EXECUTOR_FILE } = require('../../scripts/v236-operator-adapter.cjs');
    const adapterFile = require.resolve('../../scripts/v236-operator-adapter.cjs');
    const runner = () => { assert.fail('manifest refusal must occur before runner call'); };
    const wrongManifest = ctx.packet.manifestDigest === FULL ? OTHER : FULL;
    assert.notEqual(wrongManifest, ctx.packet.manifestDigest);
    assert.throws(() => createPrivateOperatorAdapter({
      packet: ctx.packet, docker: runner,
      expectedPacketSha256: ctx.packet.packetSha256,
      testedSource: ctx.packet.sourceCommit,
      expectedManifestDigest: wrongManifest,
      runnerDigest: fileDigest(EXECUTOR_FILE), verifierDigest: fileDigest(adapterFile),
      journalFile: path.join(ctx.layout.private, 'wrong-manifest.journal'),
    }), /OPERATOR_REFUSED.*manifest/i);
  } finally {
    disposeContext(ctx);
  }
});

test('integrated operator refuses forward mutation before successful preflight', () => {
  const ctx = createContext(createSimBackend(), 'unit');
  try {
    const step = ctx.packet.forward.find((item) => item.id === 'api-stop-immediate');
    assert.ok(step);
    const before = ctx.log.length;
    assert.throws(() => ctx.adapter.runStep(step), /OPERATOR_REFUSED.*(?:preflight|phase|order)/i);
    assert.equal(ctx.log.slice(before).some((argv) => ['stop', 'start', 'rm', 'rename', 'update', 'network'].includes(argv[0])), false);
  } finally {
    disposeContext(ctx);
  }
});
