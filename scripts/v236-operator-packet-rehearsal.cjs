'use strict';

// Exercises the ACTUAL emitted private operator packet (not a parallel
// hand-written rehearsal): the packet is built by buildPrivateOperatorPacket
// from observed container inspect data, then executed and recovered by the
// V236 identity-bound executor against a backend. The Docker backend creates
// only uniquely named disposable containers on a private network and refuses
// any argument that names, or resolves to, the live runtime. It never starts
// on a published port and never reaches production.

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { normalizeObservedProxy, normalizeObservedApi, buildPrivateOperatorPacket } = require('./v234-managed-workspace-snapshot.cjs');
const { createOperatorExecutor } = require('./v236-operator-packet-executor.cjs');
const { createPrivateOperatorAdapter, fileDigest } = require('./v236-operator-adapter.cjs');

const SCENARIOS = Object.freeze([
  'fail-before-first-stop',
  'after-stop-before-rename',
  'after-rename-disconnect-before-create',
  'ambiguous-create',
  'foreign-canonical-name',
  'ambiguous-start',
  'candidate-never-started',
  'candidate-health-failure',
  'api-only-failure',
  'completed-candidate-rollback',
]);

const OLD_ASSET = 'common.v225-aaaaaaaaaaaa.css';
const NEW_ASSET = 'common.v236-bbbbbbbbbbbb.css';
const HEX64 = /^[a-f0-9]{64}$/;
const BEFORE_GENERATION = 'b'.repeat(64);
const NEXT_GENERATION = 'c'.repeat(64);

function mkdir(dir, mode = 0o755) {
  fs.mkdirSync(dir, { recursive: true, mode });
  fs.chmodSync(dir, mode);
}

function writePage(dir, marker) {
  fs.writeFileSync(path.join(dir, 'index.html'), `<!doctype html><title>${marker}</title>`, { mode: 0o644 });
}

const SERVER_JS = [
  "const http=require('node:http'),fs=require('node:fs');",
  "const version=fs.readFileSync('/app/VERSION','utf8').trim();",
  "http.createServer((q,r)=>{if(q.url==='/admin/check'){r.statusCode=401;return r.end('no');}",
  "r.setHeader('content-type','application/json');r.end(JSON.stringify({version}));}).listen(3001,'0.0.0.0');",
  "http.createServer((q,r)=>r.end('ok')).listen(3002,'0.0.0.0');",
  // PID 1 ignores SIGTERM without a handler; docker stop would wait out its 10s grace period.
  "process.on('SIGTERM',()=>process.exit(0));",
].join('');

function nginxConf(apiAlias) {
  return `events { worker_connections 64; }
http {
  include /etc/nginx/mime.types;
  default_type text/plain;
  upstream config_api { server ${apiAlias}:3001; }
  server {
    listen 8080;
    location = /health.json { return 200 '{"status":"ok"}'; }
    location = / { root /usr/share/nginx/html/status; try_files /index.html =404; }
    location ^~ /status/ { alias /usr/share/nginx/html/status/; }
    location ^~ /devproxy/api/ { proxy_pass http://config_api; }
  }
}
`;
}

function writeApiRoot(dir, version) {
  mkdir(dir);
  fs.writeFileSync(path.join(dir, 'server.js'), SERVER_JS, { mode: 0o644 });
  fs.writeFileSync(path.join(dir, 'VERSION'), `${version}\n`, { mode: 0o644 });
  for (const rel of ['utils/proxyConfigAPI.js', 'utils/reports-read.cjs', 'utils/calliope-route-report-grounding.cjs', 'utils/rc2-local-calliope-evidence.cjs']) {
    mkdir(path.join(dir, path.dirname(rel)));
    fs.writeFileSync(path.join(dir, rel), `${version}:${rel}\n`, { mode: 0o644 });
  }
  fs.writeFileSync(path.join(dir, '.env'), '', { mode: 0o644 });
  for (const rel of ['apps', 'overrides', 'build/sites-enabled', '.artifacts']) mkdir(path.join(dir, rel));
}

function makeLayout(root, names) {
  const layout = { root };
  const side = (dir, marker, assets) => {
    mkdir(path.join(dir, 'status', 'assets'));
    mkdir(path.join(dir, 'dashboard'));
    writePage(path.join(dir, 'status'), marker);
    writePage(path.join(dir, 'dashboard'), `${marker}-dashboard`);
    fs.writeFileSync(path.join(dir, 'status', 'assets', 'logo.svg'), 'svg', { mode: 0o644 });
    for (const asset of assets) fs.writeFileSync(path.join(dir, 'status', asset), asset, { mode: 0o644 });
  };
  layout.checkout = path.join(root, 'checkout');
  side(layout.checkout, 'checkout-index', [OLD_ASSET]);
  layout.managed = path.join(root, 'managed');
  mkdir(layout.managed, 0o700);
  side(path.join(layout.managed, 'generations', BEFORE_GENERATION), 'checkout-index', [OLD_ASSET, NEW_ASSET]);
  side(path.join(layout.managed, 'generations', NEXT_GENERATION), 'candidate-index', [OLD_ASSET, NEW_ASSET]);
  layout.nginxConf = path.join(root, 'nginx.conf');
  fs.writeFileSync(layout.nginxConf, nginxConf('proxy-config-api'), { mode: 0o644 });
  layout.apiBaseline = path.join(root, 'api-baseline');
  layout.apiCandidate = path.join(root, 'api-candidate');
  writeApiRoot(layout.apiBaseline, 'baseline');
  writeApiRoot(layout.apiCandidate, 'candidate');
  layout.artifacts = path.join(root, 'shared-artifacts');
  mkdir(path.join(layout.artifacts, 'rc2-ipc'));
  fs.writeFileSync(path.join(layout.artifacts, 'rc2-activation.secret'), 'mountpoint\n', { mode: 0o644 });
  layout.apps = path.join(root, 'shared-apps');
  layout.overrides = path.join(root, 'shared-overrides');
  layout.sites = path.join(root, 'shared-sites');
  layout.ipc = path.join(root, 'shared-ipc');
  for (const dir of [layout.apps, layout.overrides, layout.sites, layout.ipc]) mkdir(dir);
  layout.secret = path.join(root, 'activation.secret');
  fs.writeFileSync(layout.secret, 'fixture\n', { mode: 0o644 });
  layout.env = path.join(root, 'api.env');
  fs.writeFileSync(layout.env, 'NODE_ENV=production\n', { mode: 0o644 });
  layout.private = path.join(root, 'private');
  mkdir(layout.private, 0o700);
  layout.names = names;
  return layout;
}

function apiMounts(layout, appRoot) {
  return [
    { source: appRoot, target: '/app', rw: false },
    { source: layout.env, target: '/app/.env', rw: false },
    { source: layout.apps, target: '/app/apps', rw: true },
    { source: layout.overrides, target: '/app/overrides', rw: true },
    { source: layout.sites, target: '/app/build/sites-enabled', rw: true },
    { source: layout.artifacts, target: '/app/.artifacts', rw: true },
    { source: layout.ipc, target: '/app/.artifacts/rc2-ipc', rw: true },
    { source: layout.secret, target: '/app/.artifacts/rc2-activation.secret', rw: false },
  ];
}

function proxyMounts(layout) {
  return [
    { source: path.join(layout.checkout, 'status'), target: '/usr/share/nginx/html/status', rw: false },
    { source: path.join(layout.checkout, 'dashboard'), target: '/usr/share/nginx/html/dashboard', rw: false },
    { source: layout.nginxConf, target: '/etc/nginx/nginx.conf', rw: false },
  ];
}

function sleepMs(ms) { spawnSync('sleep', [String(ms / 1000)]); }

function waitFor(fn, attempts = 40, delay = 250) {
  let last = null;
  for (let i = 0; i < attempts; i += 1) {
    last = fn();
    if (last && last.ok === true) return last;
    sleepMs(delay);
  }
  return last || { ok: false, detail: 'timed out' };
}

function observe(backend, layout, names) {
  const { proxyRow, apiRow } = backend.prepare(layout, names);
  // The fixture cannot publish host ports; the observation records the same
  // loopback bindings the live API has so the real normalizer still applies.
  apiRow.HostConfig = { ...apiRow.HostConfig, PortBindings: {
    '3001/tcp': [{ HostIp: '127.0.0.1', HostPort: '3001' }],
    '3002/tcp': [{ HostIp: '127.0.0.1', HostPort: '3002' }],
  } };
  return {
    proxyRow, apiRow,
    observedProxy: normalizeObservedProxy(proxyRow, { canonicalName: names.proxy }),
    observedApi: normalizeObservedApi(apiRow, { canonicalName: names.api }),
  };
}

function buildPacket(layout, names, observed) {
  return buildPrivateOperatorPacket({
    observedProxy: observed.observedProxy,
    observedApi: observed.observedApi,
    manifestDigest: 'a'.repeat(64),
    sourceCommit: '1'.repeat(40),
    ready: { beforeGeneration: BEFORE_GENERATION, nextGeneration: NEXT_GENERATION, observationDigest: 'd'.repeat(64), candidateDigest: 'e'.repeat(64) },
    readySha256: 'f'.repeat(64),
    plan: { bindingDigest: '9'.repeat(64) },
    managedRoot: layout.managed,
    proxyCidFile: path.join(layout.private, 'proxy.cid'),
    proxyBaselineCidFile: path.join(layout.private, 'proxy-baseline.cid'),
    proxyPreimageName: `${names.proxy}-preimage`,
    apiRuntimeRoot: layout.apiCandidate,
    apiEnvFile: layout.env,
    apiCidFile: path.join(layout.private, 'api.cid'),
    apiPreimageName: `${names.api}-preimage`,
    canonicalProxyName: names.proxy,
    canonicalApiName: names.api,
    historicalRetainedApiIds: [],
    loadedProxyApiSha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(layout.apiBaseline, 'utils/proxyConfigAPI.js'))).digest('hex'),
    apiClosureComparison: { replacementRequired: true },
    loadedClosureRows: ['utils/proxyConfigAPI.js', 'utils/reports-read.cjs', 'utils/calliope-route-report-grounding.cjs', 'utils/rc2-local-calliope-evidence.cjs'].map((rel) => ({
      path: rel,
      sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(layout.apiCandidate, rel))).digest('hex'),
    })),
  });
}

const DESTRUCTIVE = new Set(['stop', 'start', 'rm', 'update', 'rename', 'network']);

function auditArgv(log, retainedIds) {
  for (const argv of log) {
    if (!DESTRUCTIVE.has(argv[0])) continue;
    if (argv[0] === 'rm') {
      assert.ok(!argv.includes('-f') && !argv.includes('--force'), 'forced removal');
      assert.ok(HEX64.test(argv[argv.length - 1]), `rm target ${argv.join(' ')}`);
      assert.ok(!retainedIds.includes(argv[argv.length - 1]), 'a retained original was removed');
    } else if (argv[0] === 'rename') {
      assert.ok(HEX64.test(argv[1]), `rename target ${argv.join(' ')}`);
    } else {
      assert.ok(HEX64.test(argv[argv.length - 1]), `${argv[0]} target ${argv.join(' ')}`);
    }
  }
}

function destructiveOnly(log) {
  return log.filter((argv) => DESTRUCTIVE.has(argv[0]));
}

function createContext(backend, scenario, options = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'v236fx-')));
  const tag = `v236fx${process.pid}${crypto.randomBytes(3).toString('hex')}`;
  const names = { tag, proxy: `${tag}-dev-proxy`, api: `${tag}-dev-proxy-config-api`, net: `${tag}-net` };
  const layout = makeLayout(root, names);
  const observed = observe(backend, layout, names);
  const packet = buildPacket(layout, names, observed);
  const log = [];
  const faults = { ambiguous: [], skip: [], failVerify: new Set() };
  const runner = (argv) => {
    log.push(argv.slice());
    const skip = faults.skip.findIndex((predicate) => predicate(argv));
    if (skip >= 0) { faults.skip.splice(skip, 1); return { status: 1, stdout: '', stderr: 'injected failure before effect' }; }
    const result = backend.docker(argv);
    const ambiguous = faults.ambiguous.findIndex((predicate) => predicate(argv));
    if (ambiguous >= 0) { faults.ambiguous.splice(ambiguous, 1); return { status: 124, stdout: '', stderr: 'timeout; effect unknown' }; }
    return result;
  };
  const verify = (step) => {
    if (Number.isInteger(step.expectedStatus)) return { ok: false, detail: 'http status is not a permissive callback' };
    if (faults.failVerify.has(step.id)) { faults.failVerify.delete(step.id); return { ok: false, detail: 'injected verification failure' }; }
    return waitFor(() => {
      const probe = backend.probe();
      if (/public-and-api/.test(step.id)) return { ok: Boolean(probe.proxy && probe.proxy.health && probe.proxy.apiVersion), detail: 'public' };
      return { ok: false, detail: `no verifier for ${step.id}` };
    });
  };
  const probeAttempt = (step) => {
    if (faults.failVerify.has(step.id)) { faults.failVerify.delete(step.id); return { status: 500 }; }
    const probe = backend.probe();
    if (/notifications/.test(step.id)) return Number.isInteger(probe.notifications) ? { status: probe.notifications } : { code: 'ECONNREFUSED' };
    if (/admin-check/.test(step.id)) return Number.isInteger(probe.apiLoopback) ? { status: probe.apiLoopback } : { code: 'ECONNREFUSED' };
    return { code: 'unexpected' };
  };
  const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: path.resolve(__dirname, '..'), encoding: 'utf8' });
  if (head.status !== 0 || !/^[a-f0-9]{40}$/.test((head.stdout || '').trim())) throw new Error('tested source pin unavailable');
  const hooks = { probeAttempt, ...(options.hooks || {}) };
  const journalFile = path.join(layout.private, 'stage.journal');
  const executor = createOperatorExecutor({ packet, docker: runner, journalFile, verify, expectedPacketSha256: packet.packetSha256, hooks });
  const adapter = createPrivateOperatorAdapter({
    packet, docker: runner, journalFile, verify, expectedPacketSha256: packet.packetSha256, hooks,
    testedSource: packet.sourceCommit,
    expectedManifestDigest: packet.manifestDigest,
    runnerDigest: fileDigest(path.join(__dirname, 'v236-operator-packet-executor.cjs')),
    verifierDigest: fileDigest(path.join(__dirname, 'v236-operator-adapter.cjs')),
    fixtureContract: 'synthetic-nonlive',
  });
  const ids = { proxy: observed.observedProxy.containerId, api: observed.observedApi.containerId };
  const snapshot = { proxy: executor.inspect(ids.proxy), api: executor.inspect(ids.api) };
  const ctx = { scenario, root, names, layout, observed, packet, executor, adapter, runner, log, faults, backend, ids, snapshot };
  ctx.forwardUntil = (stepId) => {
    adapter.runPreflight();
    const sentinel = new Error('stop-before');
    try {
      adapter.runForward({ beforeStep: (step) => { if (step.id === stepId) throw sentinel; } });
    } catch (error) {
      if (error !== sentinel) throw error;
      return;
    }
    throw new Error(`step ${stepId} not reached`);
  };
  return ctx;
}

function disposeContext(ctx) {
  try { ctx.backend.cleanup(); } catch { /* best effort */ }
  fs.rmSync(ctx.root, { recursive: true, force: true });
}

function expectRefusal(ctx, pattern) {
  const before = destructiveOnly(ctx.log).length;
  let error = null;
  try { ctx.executor.recover(); } catch (e) { error = e; }
  assert.ok(error && error.code === 'OPERATOR_REFUSED', 'recovery must refuse');
  assert.match(error.message, pattern);
  assert.equal(destructiveOnly(ctx.log).length, before, 'refusal must not run any destructive command');
  assert.ok(!ctx.executor.journal.entries().some((row) => row.kind === 'recovery-done'));
  return error;
}

function assertOriginalsPreserved(ctx, { proxyRestored }) {
  const { executor, ids, names, snapshot } = ctx;
  const proxy = executor.inspect(ids.proxy);
  const api = executor.inspect(ids.api);
  assert.ok(proxy && api, 'retained originals must still exist');
  assert.equal(proxy.id, ids.proxy);
  assert.equal(api.id, ids.api);
  const originalAliases = (snapshot.proxy.networks[names.net] || {}).aliases || [];
  const originalApiAliases = (snapshot.api.networks[names.net] || {}).aliases || [];
  assert.equal(api.name, names.api);
  assert.equal(api.running, true);
  for (const alias of originalApiAliases) assert.ok(api.networks[names.net].aliases.includes(alias), `api alias ${alias}`);
  if (proxyRestored) {
    assert.equal(proxy.name, names.proxy);
    assert.equal(proxy.running, true);
    for (const alias of originalAliases) assert.ok(proxy.networks[names.net].aliases.includes(alias), `proxy alias ${alias}`);
  } else {
    assert.equal(proxy.name, `${names.proxy}-preimage`);
    assert.equal(proxy.running, false);
    assert.equal(proxy.startedAt, snapshot.proxy.startedAt, 'retained proxy must not have been restarted');
  }
  auditArgv(ctx.log, [ids.proxy, ids.api]);
}

function assertRouting(ctx, { index, apiVersion, assets = false }) {
  const probe = waitFor(() => {
    const value = ctx.backend.probe();
    const good = value.proxy && value.proxy.indexMarker === index && value.proxy.apiVersion === apiVersion
      && (!assets || (value.proxy.oldAsset && value.proxy.newAsset));
    return { ok: Boolean(good), detail: JSON.stringify(value), value };
  });
  assert.equal(probe.ok, true, `routing ${probe.detail}`);
  return probe.value;
}

function candidateGone(ctx, id) {
  return ctx.executor.inspect(id) === null;
}

function runScenario(name, backendFactory) {
  assert.ok(SCENARIOS.includes(name), `unknown scenario ${name}`);
  const started = Date.now();
  const backend = backendFactory();
  let ctx = null;
  try {
    ctx = createContext(backend, name);
    const { packet, ids, faults } = ctx;
    const executor = ctx.adapter;
    executor.runPreflight();
    const report = { scenario: name, packetSha256: packet.packetSha256, productionChangeAuthorized: false, liveAttested: false };
    const mark = () => ctx.log.length;
    const outcomeOf = (result, id) => (result.results.find((row) => row.id === id) || {}).outcome;
    let recovery;

    if (name === 'fail-before-first-stop') {
      ctx.forwardUntil('api-stop-immediate');
      const before = mark();
      recovery = executor.recover();
      assert.equal(recovery.selected, 'apiOnlyRecovery');
      assert.equal(destructiveOnly(ctx.log.slice(before)).length, 0, 'nothing may be mutated');
      assert.deepEqual(executor.inspect(ids.proxy), ctx.snapshot.proxy);
      assert.deepEqual(executor.inspect(ids.api), ctx.snapshot.api);
      assertRouting(ctx, { index: 'checkout-index', apiVersion: 'baseline' });
    } else if (name === 'after-stop-before-rename') {
      ctx.forwardUntil('proxy-rename-retained');
      recovery = executor.recover();
      assert.equal(recovery.selected, 'preExposureRecovery');
      assert.equal(outcomeOf(recovery, 'proxy-pre-exposure-cleanup-unstarted'), 'skipped');
      assert.equal(outcomeOf(recovery, 'proxy-pre-exposure-rename-retained'), 'skipped');
      assert.equal(outcomeOf(recovery, 'proxy-pre-exposure-start-retained'), 'ran');
      assertOriginalsPreserved(ctx, { proxyRestored: true });
      assertRouting(ctx, { index: 'checkout-index', apiVersion: 'baseline' });
    } else if (name === 'after-rename-disconnect-before-create') {
      ctx.forwardUntil('proxy-create-candidate');
      const stopped = executor.inspect(ids.proxy);
      assert.equal(stopped.name, `${ctx.names.proxy}-preimage`);
      assert.equal(stopped.networks[ctx.names.net], undefined);
      recovery = executor.recover();
      assert.equal(recovery.selected, 'preExposureRecovery');
      assert.equal(outcomeOf(recovery, 'proxy-pre-exposure-cleanup-unstarted'), 'skipped');
      assert.equal(outcomeOf(recovery, 'proxy-pre-exposure-reconnect-retained'), 'ran');
      assert.equal(outcomeOf(recovery, 'proxy-pre-exposure-rename-retained'), 'ran');
      assertOriginalsPreserved(ctx, { proxyRestored: true });
      assertRouting(ctx, { index: 'checkout-index', apiVersion: 'baseline' });
    } else if (name === 'ambiguous-create' || name === 'foreign-canonical-name') {
      ctx.forwardUntil('proxy-create-candidate');
      const strayId = backend.createForeign(ctx.names.proxy);
      if (name === 'ambiguous-create') fs.writeFileSync(path.join(ctx.layout.private, 'proxy.cid'), '', { mode: 0o600, flag: 'wx' });
      const retained = executor.inspect(ids.proxy);
      expectRefusal(ctx, name === 'ambiguous-create' ? /ambiguous create/ : /foreign canonical/);
      const stray = executor.inspect(strayId);
      assert.ok(stray && stray.id === strayId && stray.name === ctx.names.proxy, 'the foreign container must be untouched');
      assert.deepEqual(executor.inspect(ids.proxy), retained);
      report.refused = true;
    } else if (name === 'ambiguous-start') {
      ctx.forwardUntil('proxy-start-candidate');
      faults.ambiguous.push((argv) => argv[0] === 'start');
      assert.throws(() => executor.runSteps(packet.forward.filter((step) => step.id === 'proxy-start-candidate')), /STEP_FAILED/);
      assert.ok(executor.journal.entries().some((row) => row.kind === 'exposure'), 'exposure must be journaled before start');
      recovery = executor.recover();
      assert.equal(recovery.selected, 'postExposureRollback');
      report.exposed = true;
    } else if (name === 'candidate-never-started') {
      ctx.forwardUntil('proxy-start-candidate');
      const candidateId = fs.readFileSync(path.join(ctx.layout.private, 'proxy.cid'), 'utf8').trim();
      faults.skip.push((argv) => argv[0] === 'start');
      assert.throws(() => executor.runSteps(packet.forward.filter((step) => step.id === 'proxy-start-candidate')), /STEP_FAILED/);
      recovery = executor.recover();
      assert.equal(recovery.selected, 'preExposureRecovery');
      assert.equal(outcomeOf(recovery, 'proxy-pre-exposure-cleanup-unstarted'), 'ran');
      assert.ok(candidateGone(ctx, candidateId), 'the proven-unstarted candidate is removed by ID');
      assert.ok(ctx.log.some((argv) => argv[0] === 'rm' && argv[argv.length - 1] === candidateId));
      assertOriginalsPreserved(ctx, { proxyRestored: true });
      assertRouting(ctx, { index: 'checkout-index', apiVersion: 'baseline' });
    } else if (name === 'candidate-health-failure' || name === 'completed-candidate-rollback') {
      if (name === 'candidate-health-failure') {
        faults.failVerify.add('proxy-verify-public-and-api');
        assert.throws(() => executor.runSteps(packet.forward), /STEP_FAILED/);
      } else {
        executor.runSteps(packet.forward);
        assertRouting(ctx, { index: 'candidate-index', apiVersion: 'candidate' });
      }
      report.exposed = true;
      recovery = executor.recover();
      assert.equal(recovery.selected, 'postExposureRollback');
    } else if (name === 'api-only-failure') {
      faults.failVerify.add('api-verify-loopback-admin-check');
      assert.throws(() => executor.runSteps(packet.forward), /STEP_FAILED/);
      const failed = executor.journal.entries();
      const diag = failed.find((row) => row.kind === 'step-diagnostic' && row.stepId === 'api-verify-loopback-admin-check');
      assert.ok(diag, 'failure diagnostic recorded at the failed step');
      assert.equal(diag.diagnostic.klass, 'http-500');
      assert.equal(Object.hasOwn(diag.diagnostic, 'logExcerpt'), false);
      assert.equal(failed.some((row) => row.kind === 'recovery-done'), false, 'a failed step is not recovery');
      assert.throws(() => executor.runStep(packet.forward.find((step) => step.id === 'api-verify-loopback-admin-check')), /cannot be rewritten as success/);
      const before = mark();
      recovery = executor.recover();
      assert.equal(recovery.selected, 'apiOnlyRecovery');
      assert.deepEqual(executor.inspect(ids.proxy), ctx.snapshot.proxy, 'proxy identity and start time unchanged');
      for (const argv of ctx.log.slice(before)) {
        if (argv.includes(ids.proxy)) assert.ok(['exec', 'container'].includes(argv[0]), `proxy touched by ${argv.join(' ')}`);
      }
      const reload = recovery.results.find((row) => row.id === 'api-inverse-routing-reload-proxy-if-ip-changed');
      assert.equal(reload.outcome, 'ran');
      assert.equal(reload.reload, true, 'uncertain loaded upstream must be reloaded');
      report.reloaded = reload.reload;
      assertOriginalsPreserved(ctx, { proxyRestored: true });
      assertRouting(ctx, { index: 'checkout-index', apiVersion: 'baseline' });
    }

    if (['ambiguous-start', 'candidate-health-failure', 'completed-candidate-rollback'].includes(name)) {
      const candidateCid = fs.readFileSync(path.join(ctx.layout.private, 'proxy.cid'), 'utf8').trim();
      const baselineCid = fs.readFileSync(path.join(ctx.layout.private, 'proxy-baseline.cid'), 'utf8').trim();
      assert.ok(candidateGone(ctx, candidateCid), 'exposed candidate removed by ID');
      assert.notEqual(baselineCid, candidateCid);
      assert.notEqual(baselineCid, ids.proxy);
      const baseline = executor.inspect(baselineCid);
      assert.equal(baseline.name, ctx.names.proxy);
      assert.equal(baseline.running, true);
      assert.ok(!recovery.results.some((row) => row.id === 'proxy-pre-exposure-start-retained'), 'no retained checkout proxy fallback after exposure');
      assertOriginalsPreserved(ctx, { proxyRestored: false });
      assertRouting(ctx, { index: 'checkout-index', apiVersion: 'baseline', assets: true });
      report.baselineProxyId = baselineCid;
      report.candidateProxyId = candidateCid;
    }
    if (recovery) report.selected = recovery.selected;
    report.retainedProxyId = ids.proxy;
    report.retainedApiId = ids.api;
    report.elapsedMs = Date.now() - started;
    return report;
  } finally {
    try { backend.cleanup(); } catch { /* best effort */ }
    if (ctx) fs.rmSync(ctx.root, { recursive: true, force: true });
  }
}

function createDockerBackend({ image, apiImage } = {}) {
  const proxyImageRef = image || process.env.DEVPROXY_V234_FIXTURE_IMAGE || 'nginx:1.26.3-alpine';
  const apiImageRef = apiImage || process.env.DEVPROXY_V235_API_IMAGE || 'node@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5';
  const sh = (args, timeout = 60000) => spawnSync('docker', args, { encoding: 'utf8', timeout });
  const must = (args) => {
    const r = sh(args);
    if (r.status !== 0) throw new Error(`fixture docker failed: ${args.slice(0, 3).join(' ')}: ${(r.stderr || '').slice(-300)}`);
    return (r.stdout || '').trim();
  };
  const liveIds = ['dev-proxy', 'dev-proxy-config-api', 'dev-ngrok'].map((n) => {
    const r = sh(['inspect', '-f', '{{.Id}}', n]);
    return r.status === 0 ? r.stdout.trim() : null;
  }).filter(Boolean);
  const LIVE_NAMES = new Set(['dev-proxy', 'dev-proxy-config-api', 'dev-ngrok']);
  let state = null;
  const imageId = (ref) => {
    let r = sh(['image', 'inspect', '-f', '{{.Id}}', ref]);
    if (r.status !== 0) { must(['pull', ref]); r = sh(['image', 'inspect', '-f', '{{.Id}}', ref]); }
    return r.stdout.trim();
  };
  const exec = (name, args) => sh(['exec', name, ...args], 20000);
  const backend = {
    prepare(layout, names) {
      state = { names, layout, owned: new Set() };
      must(['network', 'create', names.net]);
      state.network = names.net;
      const proxyImageId = imageId(proxyImageRef);
      const apiImageId = imageId(apiImageRef);
      const uid = typeof process.getuid === 'function' ? process.getuid() : 1000;
      const gid = typeof process.getgid === 'function' ? process.getgid() : 1000;
      const mountArgs = (mounts) => mounts.flatMap((m) => ['--mount', `type=bind,source=${m.source},target=${m.target}${m.rw ? '' : ',readonly'}`]);
      const apiId = must(['create', '--name', names.api, '--network', names.net, '--network-alias', 'proxy-config-api',
        '--user', `${uid}:${gid}`, '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges:true',
        '--tmpfs', '/tmp:rw,nosuid,nodev,size=64m', '--restart', 'unless-stopped', ...mountArgs(apiMounts(layout, layout.apiBaseline)),
        apiImageId, 'node', '/app/server.js']);
      must(['start', apiId]);
      const proxyId = must(['create', '--name', names.proxy, '--network', names.net, '--network-alias', 'proxy', '--restart', 'unless-stopped',
        ...mountArgs(proxyMounts(layout)), proxyImageId]);
      must(['start', proxyId]);
      const rows = (id) => JSON.parse(must(['inspect', id]))[0];
      return { proxyRow: rows(proxyId), apiRow: rows(apiId) };
    },
    docker(argv) {
      for (const token of argv) {
        if (LIVE_NAMES.has(token) || liveIds.includes(token)) throw new Error('live runtime argument refused');
      }
      const cleaned = [];
      for (let i = 0; i < argv.length; i += 1) {
        if (argv[0] === 'create' && (argv[i] === '-p' || argv[i] === '--publish')) { i += 1; continue; }
        cleaned.push(argv[i]);
      }
      const result = sh(cleaned, 60000);
      return { status: result.status === null ? 124 : result.status, stdout: (result.stdout || '').trim(), stderr: result.stderr || '' };
    },
    createForeign(name) {
      return must(['create', '--name', name, imageId(proxyImageRef)]);
    },
    probe() {
      const { names } = state;
      const running = (n) => sh(['inspect', '-f', '{{.State.Running}}', n]).stdout.trim() === 'true';
      const out = { apiLoopback: null, proxy: null };
      if (running(names.api)) {
        const statusOf = (url) => {
          const r = exec(names.api, ['node', '-e', `require('http').get(${JSON.stringify(url)},(r)=>{process.stdout.write(String(r.statusCode));process.exit(0)}).on('error',()=>process.exit(2))`]);
          return r.status === 0 ? Number(r.stdout) : null;
        };
        out.apiLoopback = statusOf('http://127.0.0.1:3001/admin/check');
        out.notifications = statusOf('http://127.0.0.1:3002/devproxy/api/notifications/health');
      }
      if (running(names.proxy)) {
        const get = (p) => exec(names.proxy, ['wget', '-qO-', '-T', '3', `http://127.0.0.1:8080${p}`]);
        const health = get('/health.json');
        const index = get('/');
        const apiHealth = get('/devproxy/api/ai/health');
        let apiVersion = null;
        if (apiHealth.status === 0) { try { apiVersion = JSON.parse(apiHealth.stdout).version || null; } catch { apiVersion = null; } }
        out.proxy = {
          health: health.status === 0,
          indexMarker: index.status === 0 ? (/<title>([^<]+)</.exec(index.stdout) || [])[1] || null : null,
          apiVersion,
          oldAsset: get(`/status/${OLD_ASSET}`).status === 0,
          newAsset: get(`/status/${NEW_ASSET}`).status === 0,
        };
      }
      return out;
    },
    liveIdentities() { return liveIds.slice(); },
    cleanup() {
      if (!state) return;
      const listed = sh(['ps', '-aq', '--filter', `name=${state.names.tag}`]);
      for (const id of (listed.stdout || '').split('\n').filter(Boolean)) sh(['rm', '-f', id]);
      sh(['network', 'rm', state.names.net]);
      const after = ['dev-proxy', 'dev-proxy-config-api', 'dev-ngrok'].map((n) => {
        const r = sh(['inspect', '-f', '{{.Id}}', n]);
        return r.status === 0 ? r.stdout.trim() : null;
      }).filter(Boolean);
      assert.deepEqual(after, liveIds, 'live runtime identity changed');
    },
  };
  return backend;
}

module.exports = Object.freeze({ SCENARIOS, runScenario, createContext, disposeContext, createDockerBackend, makeLayout, apiMounts, proxyMounts, OLD_ASSET, NEW_ASSET });
