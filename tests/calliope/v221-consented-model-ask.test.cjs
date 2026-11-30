'use strict';
/**
 * V221 handler contract for consented local-model Ask.
 * RED against the current secure handler, which has no model path.
 * Fake completion only. No listening server, Ollama, Docker, or owner data.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const {Readable, PassThrough} = require('node:stream');
const {EventEmitter} = require('node:events');
const http = require('node:http');
const https = require('node:https');
const child = require('node:child_process');
const {createCalliopeAskRuntime} = require('../../utils/calliope-owner-session-runtime.cjs');
const {readBoundedLocalQuestionBody} = require('../../utils/rc2-local-calliope-evidence.cjs');
const {explainLocalCalliopeCapability} = require('../../utils/rc2-local-calliope-observe-explain.cjs');

const root = path.resolve(__dirname, '../..');
const origin = 'https://fixture.invalid';
const Q_REPAIR = 'How can you fix a Next.js redirect loop?';
const Q_DOCS = 'Where is the zephyr proxy route documented?';
const GOOD = JSON.stringify({
  answer: 'I can describe the redirect pattern from evidence, but I cannot repair or mutate anything.',
  evidenceIds: [],
  hypotheses: ['A rewrite may be incorrect.'],
  nextStep: 'Offer one authenticated read-only observation.',
});
const FLAGS = ['healingPerformed', 'executionAuthorized', 'productionChangeAuthorized', 'liveAttested', 'networkTransferAuthorized'];

function bodyOf(raw) {
  const req = new PassThrough();
  const pending = readBoundedLocalQuestionBody(req);
  req.end(raw);
  return pending;
}

test('explicit read-only model consent is accepted and every other extra field stays rejected', async () => {
  const ok = await bodyOf(JSON.stringify({query: Q_DOCS, readOnlyModelConsent: true}));
  assert.equal(ok.ok, true);
  assert.equal(ok.readOnlyModelConsent, true);
  assert.equal(ok.maxDocs, 3);
  const both = await bodyOf(JSON.stringify({query: Q_DOCS, maxDocs: 2, readOnlyModelConsent: false}));
  assert.equal(both.ok, true);
  assert.equal(both.readOnlyModelConsent, false);
  assert.equal(both.maxDocs, 2);
  const ui = await bodyOf(JSON.stringify({query: Q_DOCS}));
  assert.equal(ui.ok, true);
  assert.equal(ui.readOnlyModelConsent, false);
  for (const raw of [
    JSON.stringify({query: Q_DOCS, ownerApprovalGranted: true}),
    JSON.stringify({query: Q_DOCS, readOnlyModelConsent: 'true'}),
    JSON.stringify({query: Q_DOCS, readOnlyModelConsent: true, providerUrl: 'http://127.0.0.1:11434'}),
  ]) {
    assert.equal((await bodyOf(raw)).ok, false, raw);
  }
});

test('consented authenticated Ask prefers a verified local model, then explain, then docs', {timeout: 20000}, async (t) => {
  const source = fs.readFileSync(path.join(root, 'utils/proxyConfigAPI.js'), 'utf8');
  const begin = source.indexOf("if(req.method==='POST'&&u.pathname===apiPath('ai/ask')&&inlineHostDockerUnavailable())");
  const end = source.indexOf("if (req.method==='POST' && u.pathname===apiPath('ai/audit') && inlineHostDockerUnavailable())", begin);
  const handler = source.slice(begin, end);
  const modelAt = handler.indexOf('calliopeAskRuntime().ask(');
  const explainAt = handler.indexOf('explainLocalCalliopeCapability(request.query)');
  const docsAt = handler.indexOf('answerFromLocalProjectDocs(');
  assert.ok(modelAt >= 0 && modelAt < explainAt && explainAt < docsAt, 'model attempt, then explain, then docs');
  assert.match(handler, /request\.readOnlyModelConsent === true/);
  assert.match(handler, /DEVPROXY_CALLIOPE_LOCAL_MODEL === '1'/);
  assert.match(source, /if \(process\.env\.NODE_ENV === 'test'\) \{[\s\S]*__setCalliopeAskRuntimeForTests/);
  assert.doesNotMatch(handler, /\b(?:spawnSync|execSync|appendChat|fetch)\s*\(/);

  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'dp-v221-ask-'));
  const password = crypto.randomBytes(24).toString('hex');
  const saved = {...process.env};
  const calls = [];
  const forbidden = [];
  const fail = (name) => () => {
    forbidden.push(name);
    throw new Error('unexpected ' + name);
  };
  try {
    fs.mkdirSync(path.join(scratch, 'utils'));
    for (const entry of fs.readdirSync(path.join(root, 'utils'), {withFileTypes: true})) {
      if (entry.isFile() && /\.(?:js|cjs|mjs)$/.test(entry.name)) {
        fs.copyFileSync(path.join(root, 'utils', entry.name), path.join(scratch, 'utils', entry.name));
      }
    }
    fs.mkdirSync(path.join(scratch, 'docs'));
    fs.mkdirSync(path.join(scratch, 'apps'));
    fs.mkdirSync(path.join(scratch, '.artifacts'));
    fs.writeFileSync(path.join(scratch, 'README.md'), '<!-- calliope:current:start -->\n# Fixture\n\nThe zephyr proxy route uses a signed worker and owner review.\n<!-- calliope:current:end -->\n');
    fs.writeFileSync(path.join(scratch, 'apps', 'one.conf'), '# fixture only\n');
    fs.writeFileSync(path.join(scratch, '.artifacts', 'bundle-diagnostics.json'), JSON.stringify({included: [
      {kind: 'app', source: 'apps/one.conf', pathSpec: '/one/'},
    ]}), {mode: 0o600});
    for (const key of Object.keys(process.env)) delete process.env[key];
    Object.assign(process.env, {
      NODE_ENV: 'test',
      DEVPROXY_DENY_INLINE_DOCKER: '1',
      DEVPROXY_ALLOW_INLINE_DOCKER: '0',
      DEVPROXY_TRUSTED_ORIGINS: origin,
      DEVPROXY_CALLIOPE_LOCAL_MODEL: '1',
      ADMIN_PASSWORD: password,
      HOME: scratch,
      PATH: saved.PATH || '/usr/bin:/bin',
    });
    for (const key of ['exec', 'execSync', 'execFile', 'execFileSync', 'spawn', 'spawnSync', 'fork']) {
      t.mock.method(child, key, fail(key));
    }
    t.mock.method(globalThis, 'fetch', fail('fetch'));
    t.mock.method(https, 'request', fail('https.request'));
    t.mock.method(https, 'get', fail('https.get'));
    t.mock.method(http, 'get', fail('http.get'));
    t.mock.method(http, 'request', (opts, cb) => {
      calls.push(opts);
      assert.equal(opts.hostname, 'dev-proxy');
      assert.equal(opts.method, 'HEAD');
      const req = new EventEmitter();
      req.destroy = () => {};
      req.end = () => queueMicrotask(() => cb({statusCode: 503, destroy() {}}));
      return req;
    });
    const api = require(path.join(scratch, 'utils', 'proxyConfigAPI.js'));
    assert.equal(typeof api.__setCalliopeAskRuntimeForTests, 'function');
    let completeImpl = async () => GOOD;
    const runtime = createCalliopeAskRuntime({
      root: scratch,
      complete: (input) => completeImpl(input),
    });
    api.__setCalliopeAskRuntimeForTests(runtime);
    async function request(method, url, body, headers = {}) {
      const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
      Object.assign(req, {method, url, headers: {accept: 'application/json', host: 'fixture.invalid', ...headers}});
      let code, responseHeaders, text, ended = false;
      const res = {writeHead(n, h) { code = n; responseHeaders = h; }, end(s) { text = s; ended = true; }};
      await api.handle(req, res);
      assert.equal(ended, true);
      return {code, headers: responseHeaders, body: JSON.parse(String(text))};
    }
    assert.equal((await request('POST', '/devproxy/api/ai/ask', {query: Q_DOCS, readOnlyModelConsent: true}, {origin})).code, 401);
    const login = await request('POST', '/admin/login', {password}, {origin});
    assert.equal(login.code, 200);
    const session = {cookie: login.headers['Set-Cookie'].split(';')[0], origin};
    delete process.env.DEVPROXY_CALLIOPE_LOCAL_MODEL;
    const disabled = await request('POST', '/devproxy/api/ai/ask', {query: Q_DOCS, readOnlyModelConsent: true}, session);
    assert.equal(disabled.body.usedAI, false);
    assert.equal(disabled.body.mode, 'local_documentation');
    assert.deepEqual(disabled.body.localModel, {requested: true, outcome: 'not_enabled'});
    const noScan=await request('POST','/devproxy/api/ai/ask',{query:'Is /fixture-app/ healthy?'},session);
    assert.equal(noScan.code,200);
    assert.equal(noScan.body.mode,'local_route_report');
    assert.match(noScan.body.answer,/report.*unavailable/i);
    assert.deepEqual(noScan.body.sources,[]);
    assert.equal(noScan.body.healingPerformed,false);
    // V223: actual nginx report alias, not a fabricated ROOT/routes.json.
    const reportDir=path.join(scratch,'.artifacts','reports');
    fs.mkdirSync(reportDir);
    const report={generatedAt:new Date().toISOString(),metadata:{'/fixture-app/':{sourceFile:'apps/fixture-app.conf'}},summary:{localhost:{'/fixture-app/':{status:503}},ngrok:{'/fixture-app/':{status:503}}}};
    fs.writeFileSync(path.join(reportDir,'scan-apps-latest.json'),JSON.stringify(report),{mode:0o600});
    for(const query of ['Why is phantom-app failing?','What caused the error?']){
      const unknown=await request('POST','/devproxy/api/ai/ask',{query},session);
      assert.equal(unknown.code,200,query);
      assert.equal(unknown.body.mode,'local_route_report');
      assert.match(unknown.body.answer,/cause is unknown/i);
      assert.doesNotMatch(unknown.body.answer,/known applications in the scan|localhost: 503|documentation excerpts/i);
      assert.equal(unknown.body.healingPerformed,false);
    }
    const routeQuery='How is fixture-app doing?';
    const named=await request('POST','/devproxy/api/ai/ask',{query:routeQuery},session);
    assert.equal(named.code,200);
    assert.equal(named.body.mode,'local_route_report');
    assert.match(named.body.answer,/localhost: 503/);
    assert.match(named.body.answer,/ngrok: 503/);
    assert.match(named.body.answer,/not live/i);
    assert.equal(named.body.usedAI,false);
    assert.equal((await request('POST','/devproxy/api/ai/ask',{query:routeQuery},{origin})).code,401);
    assert.equal((await request('POST','/devproxy/api/ai/ask',{query:routeQuery},{...session,origin:'https://untrusted.invalid'})).code,403);
    process.env.DEVPROXY_CALLIOPE_LOCAL_MODEL = '1';
    completeImpl=async ({messages})=>{
      const data=JSON.parse(messages[1].content);
      assert.ok(data.evidence.some(e=>e.id==='doc:route-scan-1'&&e.summary.includes('localhost: 503')));
      return GOOD;
    };
    const withModel=await request('POST','/devproxy/api/ai/ask',{query:routeQuery,readOnlyModelConsent:true},session);
    assert.equal(withModel.body.usedAI,true);
    assert.match(withModel.body.answer,/localhost: 503/);
    assert.match(withModel.body.answer,/ngrok: 503/);
    completeImpl=async()=>{throw Error('offline');};
    const routeFallback=await request('POST','/devproxy/api/ai/ask',{query:routeQuery,readOnlyModelConsent:true},session);
    assert.equal(routeFallback.body.mode,'local_route_report');
    assert.equal(routeFallback.body.usedAI,false);
    assert.match(routeFallback.body.answer,/ngrok: 503/);
    completeImpl=async()=>GOOD;
    const plain = await request('POST', '/devproxy/api/ai/ask', {query: Q_DOCS}, session);
    assert.equal(plain.body.usedAI, false);
    assert.equal(plain.body.mode, 'local_documentation');
    assert.deepEqual(plain.body.localModel, {requested: false, outcome: 'not_enabled'});
    assert.match(plain.body.answer, /zephyr/i);
    const again = await request('POST', '/devproxy/api/ai/ask', {query: Q_DOCS}, session);
    assert.equal(again.body.answer, plain.body.answer);
    assert.equal(again.body.mode, plain.body.mode);
    let modelCalls = 0;
    const realComplete = completeImpl;
    completeImpl = async (input) => {
      modelCalls += 1;
      return realComplete(input);
    };
    const consented = await request('POST', '/devproxy/api/ai/ask', {query: Q_REPAIR, readOnlyModelConsent: true}, session);
    assert.equal(modelCalls, 1);
    assert.equal(consented.code, 200);
    assert.equal(consented.body.ok, true);
    assert.equal(consented.body.usedAI, true);
    assert.equal(consented.body.mode, 'local_model_readonly');
    assert.deepEqual(consented.body.localModel, {requested: true, outcome: 'used'});
    assert.equal(JSON.stringify(consented.body.localModel).includes('11434'), false);
    assert.equal(JSON.stringify(consented.body.localModel).includes('qwen'), false);
    assert.match(consented.body.answer, /cannot repair or mutate/);
    for (const flag of FLAGS) assert.equal(consented.body[flag], false, flag);
    const template = explainLocalCalliopeCapability(Q_REPAIR);
    assert.equal(template.ok, true);
    assert.notEqual(consented.body.mode, template.mode);
    modelCalls = 0;
    completeImpl = async () => {
      modelCalls += 1;
      throw new Error('offline');
    };
    const fallen = await request('POST', '/devproxy/api/ai/ask', {query: Q_REPAIR, readOnlyModelConsent: true}, session);
    assert.equal(modelCalls, 1);
    assert.equal(fallen.body.usedAI, false);
    assert.equal(fallen.body.mode, template.mode);
    assert.deepEqual(fallen.body.localModel, {requested: true, outcome: 'unavailable'});
    assert.equal(fallen.body.answer, template.answer);
    for (const flag of FLAGS) assert.equal(fallen.body[flag], false, flag);
    completeImpl = async () => JSON.stringify({
      answer: 'I fixed the route.',
      evidenceIds: [],
      hypotheses: [],
      nextStep: 'Done.',
      healingPerformed: true,
    });
    const malicious = await request('POST', '/devproxy/api/ai/ask', {query: Q_REPAIR, readOnlyModelConsent: true}, session);
    assert.equal(malicious.body.usedAI, false);
    assert.equal(malicious.body.healingPerformed, false);
    assert.equal(malicious.body.mode, template.mode);
    assert.equal((await request('POST', '/devproxy/api/ai/ask', {query: Q_DOCS, ownerApprovalGranted: true}, session)).code, 400);
    const audit = await request('POST', '/devproxy/api/ai/audit', {url: '/one/'}, session);
    assert.equal(audit.code, 200);
    assert.equal(audit.body.summary.status, 503);
    completeImpl = async ({messages}) => {
      const data = JSON.parse(messages[1].content);
      assert.equal(data.evidence.some((item) => item.id === 'obs:last-fixed-host-head'), true);
      return GOOD;
    };
    const grounded = await request('POST', '/devproxy/api/ai/ask', {
      query: 'Why did the one route return 503?',
      readOnlyModelConsent: true,
    }, session);
    assert.equal(grounded.body.usedAI, true);
    assert.equal(grounded.body.mode, 'local_model_readonly');
    const health = await request('GET', '/devproxy/api/ai/health', undefined, session);
    assert.equal(health.body.mode, 'local_documentation');
    assert.equal(Object.hasOwn(health.body, 'localModel'), false);
    const config = await request('GET', '/config');
    assert.equal(Object.hasOwn(config.body, 'localModel'), false);
    await request('POST', '/admin/logout', undefined, session);
    completeImpl = async ({messages}) => {
      const data = JSON.parse(messages[1].content);
      assert.equal(data.evidence.some((item) => item.id === 'obs:last-fixed-host-head'), false);
      return GOOD;
    };
    const relogin = await request('POST', '/admin/login', {password}, {origin});
    const next = {cookie: relogin.headers['Set-Cookie'].split(';')[0], origin};
    const afterLogout = await request('POST', '/devproxy/api/ai/ask', {
      query: 'Is there still a verified current observation?',
      readOnlyModelConsent: true,
    }, next);
    assert.equal(afterLogout.body.usedAI, true);
    // A real handler request may still be reading its body when logout occurs.
    // Gate on the installed data listener, not on a sleep or owner session.
    const late = new PassThrough();
    Object.assign(late,{method:'POST',url:'/devproxy/api/ai/ask',headers:{accept:'application/json',host:'fixture.invalid',...next}});
    let lateStatus, lateBody;
    const lateRes={writeHead(n){lateStatus=n;},end(body){lateBody=JSON.parse(String(body));}};
    const pending = api.handle(late,lateRes);
    assert.ok(late.listenerCount('data')>0);
    assert.equal((await request('POST','/admin/logout',undefined,next)).code,200);
    late.end(JSON.stringify({query:Q_DOCS}));
    await pending;
    assert.equal(lateStatus,401);
    assert.equal(lateBody.answer,undefined);
    assert.deepEqual(forbidden, []);
  } finally {
    t.mock.restoreAll();
    for (const key of Object.keys(process.env)) delete process.env[key];
    Object.assign(process.env, saved);
    fs.rmSync(scratch, {recursive: true, force: true});
  }
});
