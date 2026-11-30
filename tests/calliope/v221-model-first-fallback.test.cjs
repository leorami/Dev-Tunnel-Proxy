'use strict';
/**
 * V187 behavior, retargeted at the current secure Ask handler.
 * The historical installed-API overlay and two-line patch are not applied:
 * they target a preimage this tree does not load. Fake completion only.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createCalliopeAskRuntime} = require('../../utils/calliope-owner-session-runtime.cjs');
const {explainLocalCalliopeCapability} = require('../../utils/rc2-local-calliope-observe-explain.cjs');

const ROOT = path.resolve(__dirname, '../..');
const Q_REPAIR = 'How can you fix a Next.js redirect loop?';
const Q_HEAD = 'What does the fixed-host HTTP HEAD observation prove?';
const FLAGS = ['healingPerformed', 'executionAuthorized', 'productionChangeAuthorized', 'liveAttested', 'networkTransferAuthorized'];

function handlerOrder() {
  const text = fs.readFileSync(path.join(ROOT, 'utils/proxyConfigAPI.js'), 'utf8');
  const begin = text.indexOf("if(req.method==='POST'&&u.pathname===apiPath('ai/ask')&&inlineHostDockerUnavailable())");
  const end = text.indexOf("if (req.method==='POST' && u.pathname===apiPath('ai/audit') && inlineHostDockerUnavailable())", begin);
  const handler = text.slice(begin, end);
  return {
    model: handler.indexOf('calliopeAskRuntime().ask('),
    explain: handler.indexOf('explainLocalCalliopeCapability(request.query)'),
    docs: handler.indexOf('answerFromLocalProjectDocs('),
    consent: handler.includes("request.readOnlyModelConsent === true"),
    disabledByDefault: handler.includes("DEVPROXY_CALLIOPE_LOCAL_MODEL === '1'"),
  };
}

test('current secure Ask attempts the local model only after consent, ahead of explain and docs', () => {
  const order = handlerOrder();
  assert.equal(order.consent, true);
  assert.equal(order.disabledByDefault, true);
  assert.ok(order.model >= 0 && order.model < order.explain && order.explain < order.docs);
});

test('recognized repair and observation questions accept a verified fake local reply', async () => {
  for (const query of [Q_REPAIR, Q_HEAD]) {
    const explained = explainLocalCalliopeCapability(query);
    assert.equal(explained.ok, true, query);
    assert.equal(explained.usedAI, false);
    const runtime = createCalliopeAskRuntime({
      root: ROOT,
      complete: async () => JSON.stringify({
        answer: 'I can describe the redirect pattern from evidence, but I cannot repair or mutate anything.',
        evidenceIds: [],
        hypotheses: ['A rewrite may be incorrect.'],
        nextStep: 'Offer one authenticated read-only observation.',
      }),
    });
    const local = await runtime.ask({ownerSessionId: runtime.sessionKey('v221-disposable-token'), query});
    assert.equal(local.ok, true, query);
    assert.equal(local.usedAI, true, query);
    assert.equal(local.mode, 'local_model_readonly', query);
    for (const flag of FLAGS) assert.equal(local[flag], false, flag);
  }
});

test('when the local model is unavailable, deterministic explain still answers without heal authority', async () => {
  let calls = 0;
  const runtime = createCalliopeAskRuntime({
    root: ROOT,
    complete: async () => {
      calls += 1;
      throw new Error('offline');
    },
  });
  const local = await runtime.ask({ownerSessionId: runtime.sessionKey('v221-offline-token'), query: Q_REPAIR});
  assert.equal(calls, 1);
  assert.equal(local.usedAI, false);
  assert.equal(local.healingPerformed, false);
  assert.equal(local.liveAttested, false);
  const explained = explainLocalCalliopeCapability(Q_REPAIR);
  assert.equal(explained.ok, true);
  assert.equal(explained.usedAI, false);
  assert.equal(explained.healingPerformed, false);
  assert.equal(explained.productionChangeAuthorized, false);
  const order = handlerOrder();
  assert.ok(order.explain < order.docs);
});
