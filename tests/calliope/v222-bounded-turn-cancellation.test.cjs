'use strict';

// Injected transports only. No listening socket, Ollama, or owner data.
const test = require('node:test');
const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const {createLocalOllamaComplete, ENDPOINTS} = require('../../utils/calliope-local-model-complete.cjs');
const {createCalliopeOwnerSessionBrain} = require('../../utils/calliope-owner-session-brain.cjs');

const MESSAGES = Object.freeze([
  Object.freeze({role: 'system', content: 'policy'}),
  Object.freeze({role: 'user', content: '{}'}),
]);
const GOOD = JSON.stringify({
  answer: 'This is a read-only fixture answer.',
  evidenceIds: [],
  hypotheses: [],
  nextStep: 'Check the documented route.',
});

function ask(brain, id = 'fixture-A') {
  return brain.ask({authenticated: true, ownerSessionId: id, query: 'What is known about the route?'});
}

function hangingRequest() {
  const req = new EventEmitter();
  req.destroyed = false;
  req.destroy = () => {
    req.destroyed = true;
  };
  req.end = () => {};
  return req;
}

test('a socket timeout destroys the request and does not try the second endpoint', async () => {
  const hosts = [];
  const complete = createLocalOllamaComplete({
    requestImpl(options) {
      hosts.push(options.hostname);
      const req = hangingRequest();
      req.end = () => req.emit('timeout');
      return req;
    },
  });
  await assert.rejects(
    complete({messages: MESSAGES, deadlineAt: Date.now() + 20000}),
    (error) => error.code === 'ETIMEDOUT'
  );
  assert.deepEqual(hosts, [ENDPOINTS[0].hostname]);
});

test('revocation aborts the outstanding local request and does not recreate history', async () => {
  let signal;
  let destroyed = false;
  let calls = 0;
  let history;
  let started;
  const startedPromise = new Promise((resolve) => {
    started = resolve;
  });
  const transport = createLocalOllamaComplete({
    requestImpl() {
      const req = hangingRequest();
      req.destroy = () => {
        destroyed = true;
        req.destroyed = true;
      };
      started();
      return req;
    },
  });
  const brain = createCalliopeOwnerSessionBrain({
    getEvidence: async () => [],
    complete: (input) => {
      signal = input.signal;
      assert.equal(typeof input.deadlineAt, 'number');
      calls += 1;
      if (calls > 1) {
        history = JSON.parse(input.messages[1].content).history;
        return GOOD;
      }
      return transport(input);
    },
  });
  const pending = ask(brain);
  await startedPromise;
  brain.invalidate('fixture-A');
  const revoked = await pending;
  assert.equal(revoked.ok, false);
  assert.equal(revoked.code, 'CALLIOPE_SESSION_REVOKED');
  assert.equal(signal.aborted, true);
  assert.equal(destroyed, true);
  const again = await ask(brain);
  assert.equal(again.ok, true);
  assert.equal(calls, 2);
  assert.deepEqual(history, []);
});

test('the brain deadline aborts a turn that is still running', async (t) => {
  t.mock.timers.enable({apis: ['setTimeout']});
  let signal;
  const brain = createCalliopeOwnerSessionBrain({
    getEvidence: async () => [],
    complete: (input) => new Promise((resolve, reject) => {
      signal = input.signal;
      input.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), {code: 'ABORT_ERR'})));
      setTimeout(resolve, 60000, GOOD);
    }),
  });
  const pending = ask(brain);
  await Promise.resolve();
  t.mock.timers.tick(22000);
  const result = await pending;
  assert.equal(result.ok, false);
  assert.equal(result.code, 'LOCAL_MODEL_UNAVAILABLE');
  assert.equal(signal.aborted, true);
});

test('only a refused connection before any bytes are written may use the second fixed endpoint', async () => {
  const hosts = [];
  const complete = createLocalOllamaComplete({
    requestImpl(options, onResponse) {
      hosts.push(options.hostname);
      const req = hangingRequest();
      req.end = () => {
        if (options.hostname === '127.0.0.1') {
          const error = new Error('refused');
          error.code = 'ECONNREFUSED';
          req.emit('error', error);
          return;
        }
        const response = new EventEmitter();
        response.statusCode = 200;
        onResponse(response);
        queueMicrotask(() => {
          response.emit('data', Buffer.from(JSON.stringify({message: {content: GOOD}})));
          response.emit('end');
        });
      };
      return req;
    },
  });
  assert.equal(await complete({messages: MESSAGES}), GOOD);
  assert.deepEqual(hosts, ['127.0.0.1', 'host.docker.internal']);
});

test('a connection refusal after the request was written does not fail over', async () => {
  const hosts = [];
  const complete = createLocalOllamaComplete({
    requestImpl(options) {
      hosts.push(options.hostname);
      const req = hangingRequest();
      req.end = () => {
        const socket = new EventEmitter();
        socket.bytesWritten = 40;
        req.emit('socket', socket);
        socket.emit('connect');
        const error = new Error('refused after write');
        error.code = 'ECONNREFUSED';
        req.emit('error', error);
      };
      return req;
    },
  });
  await assert.rejects(complete({messages: MESSAGES}), (error) => error.code === 'ECONNREFUSED');
  assert.deepEqual(hosts, ['127.0.0.1']);
});

test('an explicit abort and a passed deadline do not open a second request', async () => {
  const seen = [];
  const complete = createLocalOllamaComplete({
    requestImpl(options) {
      seen.push(options.timeout);
      const req = hangingRequest();
      return req;
    },
  });
  const controller = new AbortController();
  const pending = complete({messages: MESSAGES, signal: controller.signal, deadlineAt: Date.now() + 40});
  assert.equal(seen.length, 1);
  assert.ok(seen[0] <= 40);
  controller.abort();
  await assert.rejects(pending, (error) => error.code === 'ABORT_ERR');
  assert.equal(seen.length, 1);
});

test('a second turn for the same session is busy while the first is outstanding', async () => {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const brain = createCalliopeOwnerSessionBrain({
    getEvidence: async () => [],
    complete: () => gate.then(() => GOOD),
  });
  const first = ask(brain);
  await new Promise((resolve) => setImmediate(resolve));
  const second = await ask(brain);
  assert.equal(second.code, 'CALLIOPE_BUSY');
  release();
  assert.equal((await first).ok, true);
});
