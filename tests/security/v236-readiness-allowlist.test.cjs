'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createContext, disposeContext } = require('../../scripts/v236-operator-packet-rehearsal.cjs');
const { createSimBackend } = require('./fixtures/v236-sim-docker.cjs');
const {
  createOperatorExecutor, pollReadiness, redactDiagnostic,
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
  const ctx = createContext(createSimBackend(), 'unit');
  try {
    ctx.forwardUntil('api-verify-loopback-admin-check');
    const admin = ctx.packet.forward.find((step) => step.id === 'api-verify-loopback-admin-check');
    const notes = ctx.packet.forward.find((step) => step.id === 'api-verify-loopback-notifications');
    assert.equal(admin.expectedStatus, 401);
    assert.equal(notes.expectedStatus, 200);
    const calls = [];
    const time = clock();
    let attempt = 0;
    const executor = createOperatorExecutor({
      packet: ctx.packet,
      docker: ctx.runner,
      journalFile: `${ctx.layout.private}/readiness.journal`,
      expectedPacketSha256: ctx.packet.packetSha256,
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
        pinState: () => pinOf(ctx.ids.api),
      },
    });
    assert.equal(executor.runStep(admin).outcome, 'ran');
    attempt = 0;
    assert.equal(executor.runStep(notes).outcome, 'ran');
    assert.ok(calls.includes(admin.id) && calls.includes(notes.id));
    const inverse = ctx.packet.inverses.apiOnlyRecovery.find((step) => step.id === 'api-inverse-verify-loopback-admin-check');
    attempt = 0;
    assert.equal(executor.runStep(inverse).outcome, 'ran');
    assert.equal(inverse.expectedStatus, 401);
  } finally {
    disposeContext(ctx);
  }
});

test('pinned rename destination is allowed and every other name target is refused', () => {
  const ctx = createContext(createSimBackend(), 'unit');
  try {
    ctx.forwardUntil('api-start-candidate');
    ctx.executor.recover();
    const rename = ctx.packet.inverses.apiOnlyRecovery.find((step) => step.id === 'api-inverse-rename-retained');
    assert.equal(rename.command[1], 'rename');
    assert.equal(rename.command[2], ctx.ids.api);
    assert.equal(rename.command[3], ctx.names.api);
    const identity = rename.retainedIdentity;
    const refuse = (command, pattern) => {
      const before = ctx.log.filter((argv) => ['stop', 'start', 'rm', 'rename', 'update', 'network'].includes(argv[0])).length;
      assert.throws(() => ctx.executor.runStep({ ...rename, command }), (error) => error.code === 'OPERATOR_REFUSED' && pattern.test(error.message));
      const after = ctx.log.filter((argv) => ['stop', 'start', 'rm', 'rename', 'update', 'network'].includes(argv[0])).length;
      assert.equal(after, before);
    };
    refuse(['docker', 'rename', ctx.names.api, ctx.names.api], /not an operable target/);
    refuse(['docker', 'rename', ctx.ids.api, 'somewhere-else'], /not the pinned name/);
    refuse(['docker', 'rename', 'c'.repeat(64), ctx.names.api], /foreign/);
    refuse(['docker', 'rm', '-f', ctx.ids.api], /forced removal/);
    refuse(['docker', 'stop', ctx.names.api], /not an operable target/);
    refuse(['sh', '-c', 'rm -rf /'], /not a docker step|unapproved/);
  } finally {
    disposeContext(ctx);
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
