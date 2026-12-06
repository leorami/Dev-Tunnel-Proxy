'use strict';

// One hosted path: real staged closure, real entrypoint, and the same operator
// adapter. It does not bind canonical host ports and it does not touch an
// owner service.

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { normalizeObservedProxy, normalizeObservedApi, buildPrivateOperatorPacket, prepareApiRuntimeRoot } = require('./v234-managed-workspace-snapshot.cjs');
const { createPrivateOperatorAdapter, fileDigest, EXECUTOR_FILE } = require('./v236-operator-adapter.cjs');
const { verifyReleaseCustody } = require('./v236-release-custody.cjs');
const { MAC_BIND_RESIDUAL } = require('./v236-hardened-candidate-startup.cjs');

const OWNER_API_IMAGE = 'sha256:f44b069ce4b5d00cb4f7dff81821a4a6953e3790420040abf300139b1d317c6c';
const CLOSEST_NODE_IMAGE = 'node@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5';
const PROXY_IMAGE = 'nginx:1.26.3-alpine';
const ENTRYPOINT = 'docker-entrypoint.sh';
const COMMAND = [
  'sleep 1',
  'node scripts/rc2-create-api-spool.cjs',
  'node utils/notificationsAPI.js &',
  'node utils/proxyConfigAPI.js &',
  'echo $! > /tmp/v236-api.pid',
  'while true; do',
  '  if [ -f /tmp/v236-fail ]; then',
  '    kill "$(cat /tmp/v236-api.pid)" 2>/dev/null || true',
  '    exit 7',
  '  fi',
  '  sleep 0.2',
  'done',
].join('\n');

function hosted() {
  return process.env.GITHUB_ACTIONS === 'true' && process.env.RUNNER_ENVIRONMENT === 'github-hosted';
}

function sh(args, timeout = 60000) {
  return spawnSync('docker', args, { encoding: 'utf8', timeout });
}

function must(args, timeout) {
  const result = sh(args, timeout);
  if (result.status !== 0) throw new Error(`docker ${args.slice(0, 4).join(' ')} failed: ${(result.stderr || result.stdout || '').slice(-400)}`);
  return (result.stdout || '').trim();
}

function liveIds() {
  return ['dev-proxy', 'dev-proxy-config-api', 'dev-ngrok'].map((name) => {
    const result = sh(['inspect', '-f', '{{.Id}}', name], 15000);
    if (result.status === 0) return result.stdout.trim();
    if (/no such (object|container)/i.test(result.stderr || '')) return null;
    throw new Error(`live inspect of ${name} failed`);
  });
}

function imageOnPlatform(ref, { pull = false } = {}) {
  let inspect = sh(['image', 'inspect', ref], 20000);
  if (inspect.status !== 0 && pull) {
    const pulled = sh(['pull', ref], 180000);
    if (pulled.status !== 0) return { usable: false, detail: (pulled.stderr || '').slice(-200) };
    inspect = sh(['image', 'inspect', ref], 20000);
  }
  if (inspect.status !== 0) return { usable: false, detail: 'image not present' };
  const row = JSON.parse(inspect.stdout)[0];
  const arch = row.Architecture || '';
  return {
    usable: row.Os === 'linux' && (arch === 'amd64' || arch === process.arch),
    id: row.Id, os: row.Os, arch, detail: `${row.Os}/${arch}`,
  };
}

function mkdir(dir, mode) {
  fs.mkdirSync(dir, { recursive: true, mode });
  fs.chmodSync(dir, mode);
}

function nginxConf() {
  return `events { worker_connections 64; }
http {
  include /etc/nginx/mime.types;
  default_type text/plain;
  upstream config_api { server proxy-config-api:3001; }
  upstream notifications_api { server proxy-config-api:3002; }
  server {
    listen 8080;
    location = /health.json { return 200 '{"status":"ok"}'; }
    location = / { root /usr/share/nginx/html/status; try_files /index.html =404; }
    location ^~ /devproxy/api/notifications/ { proxy_pass http://notifications_api; }
    location ^~ /devproxy/api/ { proxy_pass http://config_api; }
  }
}
`;
}

async function proveIntegratedRelease({ repoRoot } = {}) {
  if (!hosted()) {
    const error = new Error('HOSTED_CI_REQUIRED');
    error.code = 'HOSTED_CI_REQUIRED';
    throw error;
  }
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'v236int-')));
  const tag = `v236int${process.pid}${crypto.randomBytes(3).toString('hex')}`;
  const names = { api: `${tag}-api`, proxy: `${tag}-proxy`, net: `${tag}-net`, fail: `${tag}-fail` };
  const owned = [];
  const before = liveIds();
  const report = {
    productionChangeAuthorized: false,
    liveAttested: false,
    externalIngressProven: false,
    ready: false,
    falseRecovery: false,
    macBindResidual: MAC_BIND_RESIDUAL,
    differences: ['fixture inserts sleep 1 before the real API entrypoint so the readiness probe has to wait'],
  };
  const runnerLog = [];
  const docker = (argv, meta = {}) => {
    runnerLog.push(argv.slice());
    for (const token of argv) {
      if (token === 'dev-proxy' || token === 'dev-proxy-config-api' || token === 'dev-ngrok') {
        throw new Error('live runtime argument refused');
      }
    }
    if (argv.some((arg, i) => (arg === '-p' || arg === '--publish') && /:(3001|3002|8080|443)(:|$)/.test(argv[i + 1] || '') && !argv[i + 1].includes('::'))) {
      throw new Error('canonical host port refused');
    }
    const slow = argv[0] === 'create' || argv[0] === 'start' || argv[0] === 'pull';
    const cap = slow ? 90000 : 15000;
    const requested = Number.isFinite(meta.timeoutMs) ? meta.timeoutMs : cap;
    const result = sh(argv, Math.min(Math.max(requested, 1), cap));
    return { status: result.status === null ? 124 : result.status, stdout: result.stdout || '', stderr: result.stderr || '' };
  };
  try {
    mkdir(root, 0o700);
    const stageDir = path.join(root, 'stage');
    mkdir(stageDir, 0o700);
    const custody = verifyReleaseCustody({ root: repoRoot, stageDir });
    if (!custody.ok) throw new Error(`custody refused: ${custody.reason}`);
    report.sourceCommit = custody.sourceCommit;
    report.sourceTree = custody.sourceTree;
    report.manifestDigest = custody.manifestDigest;
    const privateDir = path.join(root, 'private');
    mkdir(privateDir, 0o700);
    const appBaseline = path.join(root, 'api-baseline');
    const appCandidate = path.join(root, 'api-candidate');
    mkdir(appBaseline, 0o700);
    mkdir(appCandidate, 0o700);
    prepareApiRuntimeRoot({ stageApiSource: path.join(stageDir, 'api-source'), targetDir: appBaseline, manifest: JSON.parse(fs.readFileSync(path.join(stageDir, 'manifest.json'), 'utf8')) });
    prepareApiRuntimeRoot({ stageApiSource: path.join(stageDir, 'api-source'), targetDir: appCandidate, manifest: JSON.parse(fs.readFileSync(path.join(stageDir, 'manifest.json'), 'utf8')) });
    const writable = ['apps', 'overrides', 'sites', 'artifacts', 'ipc'].map((name) => path.join(root, name));
    for (const dir of writable) mkdir(dir, 0o770);
    mkdir(path.join(root, 'artifacts', 'rc2-ipc'), 0o770);
    mkdir(path.join(root, 'artifacts', 'reports'), 0o770);
    const secret = path.join(root, 'activation.secret');
    fs.writeFileSync(secret, 'fixture-activation-secret\n', { mode: 0o600 });
    fs.writeFileSync(path.join(root, 'artifacts', 'rc2-activation.secret'), 'mountpoint\n', { mode: 0o600 });
    const envFile = path.join(root, 'api.env');
    fs.writeFileSync(envFile, [
      'NODE_ENV=production',
      'DEVPROXY_DENY_INLINE_DOCKER=1',
      'DEVPROXY_ALLOW_INLINE_DOCKER=0',
      'DEVPROXY_ACTIVATION_SPOOL_DIR=/app/.artifacts/rc2-ipc/spool',
      'DEVPROXY_ACTIVATION_SECRET_FILE=/app/.artifacts/rc2-activation.secret',
      'DEVPROXY_TRUSTED_ORIGINS=https://fixture.invalid',
      `ADMIN_PASSWORD=${crypto.randomBytes(24).toString('hex')}`,
    ].join('\n') + '\n', { mode: 0o644 });
    const statusDir = path.join(root, 'status');
    const dashDir = path.join(root, 'dashboard');
    mkdir(statusDir, 0o755);
    mkdir(dashDir, 0o755);
    fs.writeFileSync(path.join(statusDir, 'index.html'), '<!doctype html><title>fixture</title>\n', { mode: 0o644 });
    fs.writeFileSync(path.join(dashDir, 'index.html'), '<!doctype html><title>dashboard</title>\n', { mode: 0o644 });
    const conf = path.join(root, 'nginx.conf');
    fs.writeFileSync(conf, nginxConf(), { mode: 0o644 });
    const managed = path.join(root, 'managed');
    mkdir(managed, 0o700);
    const baselinePage = Buffer.from('<!doctype html><title>baseline</title>\n');
    const candidatePage = Buffer.from('<!doctype html><title>candidate</title>\n');
    const treeDigest = (entries) => {
      const lines = entries.map(([rel, bytes]) => `${rel}\t${crypto.createHash('sha256').update(bytes).digest('hex')}`).sort();
      return crypto.createHash('sha256').update(`${lines.join('\n')}\n`).digest('hex');
    };
    const beforeGen = treeDigest([['status/index.html', baselinePage], ['dashboard/index.html', baselinePage]]);
    const nextGen = treeDigest([['status/index.html', candidatePage], ['dashboard/index.html', candidatePage]]);
    const observationDigest = treeDigest([['status/index.html', baselinePage]]);
    const candidateDigest = treeDigest([['status/index.html', candidatePage]]);
    for (const [gen, page] of [[beforeGen, baselinePage], [nextGen, candidatePage]]) {
      mkdir(path.join(managed, 'generations', gen, 'status'), 0o755);
      mkdir(path.join(managed, 'generations', gen, 'dashboard'), 0o755);
      fs.writeFileSync(path.join(managed, 'generations', gen, 'status', 'index.html'), page);
      fs.writeFileSync(path.join(managed, 'generations', gen, 'dashboard', 'index.html'), page);
    }
    fs.writeFileSync(path.join(statusDir, 'index.html'), baselinePage);
    const fixtureTrees = [appBaseline, appCandidate, path.join(root, 'artifacts'), path.join(root, 'apps'), path.join(root, 'overrides'), path.join(root, 'sites'), path.join(root, 'ipc'), statusDir, dashDir];
    const chown = spawnSync('sudo', ['chown', '-R', '504:20', ...fixtureTrees], { encoding: 'utf8' });
    if (chown.status !== 0) throw new Error(`chown failed: ${(chown.stderr || '').slice(-200)}`);
    // The nested-bind preflight runs as the CI user. 0700 owned by 504 hides the
    // targets from that user. a+rX keeps them traversable without making the
    // private journal readable. The material is synthetic.
    const readable = spawnSync('sudo', ['chmod', '-R', 'a+rX', ...fixtureTrees], { encoding: 'utf8' });
    if (readable.status !== 0) throw new Error(`chmod failed: ${(readable.stderr || '').slice(-200)}`);
    const ipcMode = spawnSync('sudo', ['chmod', '1770', path.join(root, 'ipc')], { encoding: 'utf8' });
    if (ipcMode.status !== 0) throw new Error(`spool mode failed: ${(ipcMode.stderr || '').slice(-200)}`);
    report.differences.push('Linux CI chowns the disposable tree to 504:20 and then adds a+rX so the nested-bind preflight can see it; the files are synthetic');

    const owner = imageOnPlatform(`node@${OWNER_API_IMAGE}`);
    const nodeImage = imageOnPlatform(CLOSEST_NODE_IMAGE, { pull: true });
    const proxyImage = imageOnPlatform(PROXY_IMAGE, { pull: true });
    if (!nodeImage.usable || !proxyImage.usable) throw new Error('pinned fixture image is not usable');
    if (!owner.usable) report.differences.push(`owner API image ${OWNER_API_IMAGE} is not usable on ${nodeImage.detail}; closest pinned node image is ${nodeImage.id}`);
    report.imageUsed = { ref: owner.usable ? `node@${OWNER_API_IMAGE}` : CLOSEST_NODE_IMAGE, id: owner.usable ? owner.id : nodeImage.id, platform: (owner.usable ? owner : nodeImage).detail };
    const apiImage = report.imageUsed.id;
    must(['network', 'create', names.net]);
    const mounts = [
      ['/app', appBaseline, true],
      ['/app/.env', envFile, true],
      ['/app/apps', path.join(root, 'apps'), false],
      ['/app/overrides', path.join(root, 'overrides'), false],
      ['/app/build/sites-enabled', path.join(root, 'sites'), false],
      ['/app/.artifacts', path.join(root, 'artifacts'), false],
      ['/app/.artifacts/rc2-ipc', path.join(root, 'ipc'), false],
      ['/app/.artifacts/rc2-activation.secret', secret, true],
    ];
    const mountArgs = mounts.flatMap(([target, source, readOnly]) => ['--mount', `type=bind,source=${source},target=${target}${readOnly ? ',readonly' : ''}`]);
    const apiId = must(['create', '--name', names.api, '--network', names.net, '--network-alias', 'proxy-config-api',
      '--user', '504:20', '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges:true',
      '--tmpfs', '/tmp:rw,nosuid,nodev,size=64m', '--restart', 'no', '--entrypoint', ENTRYPOINT, '-w', '/app',
      '--env-file', envFile, '-p', '127.0.0.1::3001', '-p', '127.0.0.1::3002', ...mountArgs, apiImage, 'sh', '-ec', COMMAND]);
    owned.push(apiId);
    must(['start', apiId]);
    const proxyId = must(['create', '--name', names.proxy, '--network', names.net, '--network-alias', 'proxy', '--restart', 'no',
      '--mount', `type=bind,source=${statusDir},target=/usr/share/nginx/html/status,readonly`,
      '--mount', `type=bind,source=${dashDir},target=/usr/share/nginx/html/dashboard,readonly`,
      '--mount', `type=bind,source=${conf},target=/etc/nginx/nginx.conf,readonly`,
      proxyImage.id]);
    owned.push(proxyId);
    must(['start', proxyId]);
    const apiRow = JSON.parse(must(['inspect', apiId]))[0];
    const proxyRow = JSON.parse(must(['inspect', proxyId]))[0];
    const observedApi = normalizeObservedApi({ ...apiRow, Mounts: (apiRow.Mounts || []).filter((mount) => mount.Type === 'bind') }, { canonicalName: names.api, portPolicy: 'fixture-ephemeral-loopback' });
    const observedProxy = normalizeObservedProxy(proxyRow, { canonicalName: names.proxy });
    const { normalizeRow } = require('./v236-operator-packet-executor.cjs');
    const normalized = normalizeRow(apiRow);
    const expectedRuntime = {
      imageId: normalized.imageId,
      user: normalized.user,
      readonlyRootfs: normalized.readonlyRootfs,
      capDrop: normalized.capDrop,
      securityOpt: normalized.securityOpt,
      restart: normalized.restart,
      mounts: normalized.mounts.map((mount) => (mount.target === '/app' ? { ...mount, source: appCandidate } : mount)),
    };
    const packet = buildPrivateOperatorPacket({
      observedProxy, observedApi,
      manifestDigest: custody.manifestDigest,
      sourceCommit: custody.sourceCommit,
      sourceTree: custody.sourceTree,
      ready: { beforeGeneration: beforeGen, nextGeneration: nextGen, observationDigest, candidateDigest },
      readySha256: crypto.createHash('sha256').update(JSON.stringify({ beforeGeneration: beforeGen, nextGeneration: nextGen, observationDigest, candidateDigest, manifestDigest: custody.manifestDigest })).digest('hex'),
      plan: { bindingDigest: crypto.createHash('sha256').update(JSON.stringify({ beforeGeneration: beforeGen, nextGeneration: nextGen, observedProxyId: proxyId, observedApiId: apiId, manifestDigest: custody.manifestDigest })).digest('hex') },
      managedRoot: managed,
      proxyCidFile: path.join(privateDir, 'proxy.cid'),
      proxyBaselineCidFile: path.join(privateDir, 'proxy-baseline.cid'),
      proxyPreimageName: `${names.proxy}-preimage`,
      apiRuntimeRoot: appCandidate,
      apiEnvFile: envFile,
      apiCidFile: path.join(privateDir, 'api.cid'),
      apiPreimageName: `${names.api}-preimage`,
      canonicalProxyName: names.proxy,
      canonicalApiName: names.api,
      historicalRetainedApiIds: [],
      loadedProxyApiSha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(appBaseline, 'utils/proxyConfigAPI.js'))).digest('hex'),
      apiClosureComparison: { replacementRequired: true },
      loadedClosureRows: custody.rows,
      portPolicy: 'fixture-ephemeral-loopback',
      expectedRuntime,
    });
    report.packetSha256 = packet.packetSha256;
    const adapter = createPrivateOperatorAdapter({
      packet, docker, journalFile: path.join(privateDir, 'stage.journal'),
      expectedPacketSha256: packet.packetSha256,
      testedSource: custody.sourceCommit,
      expectedManifestDigest: custody.manifestDigest,
      runnerDigest: fileDigest(EXECUTOR_FILE),
      verifierDigest: fileDigest(path.join(__dirname, 'v236-operator-adapter.cjs')),
      custody: { root: repoRoot, stageDir },
      hooks: { deadlineMs: 30000, intervalMs: 250, probeTimeoutMs: 2000, budgetMs: 90000 },
    });
    report.runnerDigest = adapter.runnerDigest;
    report.verifierDigest = adapter.verifierDigest;
    report.bindings = {
      beforeGeneration: beforeGen,
      nextGeneration: nextGen,
      observationDigest,
      candidateDigest,
      readySha256: packet.readySha256,
      bindingDigest: packet.planBindingDigest,
      placeholder: false,
    };
    adapter.runPreflight();
    const forward = [];
    for (const step of packet.forward) forward.push(adapter.runStep(step));
    report.phaseTrace = forward.map((row) => ({ id: row.id, outcome: row.outcome || null }));
    const byId = (id) => forward.find((row) => row.id === id);
    const admin = byId('api-verify-loopback-admin-check');
    const notes = byId('api-verify-loopback-notifications');
    const closure = byId('api-verify-loaded-closure');
    const route = byId('api-verify-proxy-route');
    report.closureRows = custody.rows.length;
    report.closureComparison = closure && closure.closureComparison ? closure.closureComparison : { ok: false, count: 0 };
    report.admin = { status: admin && admin.detail === 'http-401' ? 401 : null, attempts: admin ? admin.attempts : 0, elapsedMs: admin ? admin.elapsedMs : 0 };
    report.notifications = { status: notes && notes.detail === 'http-200' ? 200 : null, attempts: notes ? notes.attempts : 0, elapsedMs: notes ? notes.elapsedMs : 0 };
    report.delayedStartup = { elapsedMs: report.admin.elapsedMs };
    const journalText = fs.readFileSync(path.join(privateDir, 'stage.journal'), 'utf8');
    const proxyVerified = forward.find((row) => row.id === 'proxy-verify-public-and-api' && row.outcome === 'ran');
    if (report.admin.status !== 401 || report.notifications.status !== 200 || !report.closureComparison.ok || !proxyVerified) {
      report.blocker = `forward incomplete admin=${report.admin.status} notifications=${report.notifications.status} closure=${report.closureComparison.reason || report.closureComparison.ok} proxy=${Boolean(proxyVerified)}`;
      return report;
    }
    const candidateId = fs.readFileSync(path.join(privateDir, 'api.cid'), 'utf8').trim();
    const candidate = adapter.inspect(candidateId);
    report.imageId = candidate && candidate.imageId;
    report.failureTarget = 'packet-candidate';
    report.proxyRoute = { ok: Boolean(route && route.outcome === 'ran') && Boolean(forward.find((row) => row.id === 'proxy-verify-public-and-api' && row.outcome === 'ran')) };
    const failStarted = Date.now();
    must(['exec', candidateId, 'touch', '/tmp/v236-fail']);
    let failed = null;
    while (Date.now() - failStarted < 15000) {
      const row = JSON.parse(must(['inspect', candidateId]))[0];
      if (row.State.Running !== true && row.State.Status === 'exited') { failed = row; break; }
      spawnSync('sleep', ['0.2']);
    }
    if (!failed || failed.State.ExitCode !== 7 || failed.Id !== candidateId) throw new Error('packet candidate failure was not observed');
    const journalFile = path.join(privateDir, 'stage.journal');
    fs.chmodSync(journalFile, 0o400);
    const uncertain = adapter.diagnoseAndRemove(candidateId);
    fs.chmodSync(journalFile, 0o600);
    report.failureDiagnostic = uncertain.diagnostic;
    report.failureRemoved = uncertain.removed === true && adapter.inspect(candidateId) === null;
    report.journalUncertainty = {
      claimedRecovery: uncertain.claimedRecovery === true,
      uncertain: uncertain.journalUncertain === true,
      writeFailureObserved: uncertain.journalUncertain === true && uncertain.claimedRecovery === false,
    };
    const recovery = adapter.recover();
    report.selected = recovery.selected;
    const retained = adapter.inspect(apiId);
    report.retainedRestored = Boolean(retained && retained.running && retained.id === apiId && retained.name === names.api);
    report.candidateAbsent = adapter.inspect(candidateId) === null;
    const restoredRoute = recovery.selected === 'postExposureRollback' ? 'proxy-post-exposure-verify-public-and-api' : 'api-inverse-verify-public-and-api';
    // Production parity requires the restored managed baseline generation and
    // route, not merely a fixture page or a successful process exit code.
    const expectedBaselineStatus = path.join(managed, 'generations', beforeGen, 'status');
    const expectedBaselineDashboard = path.join(managed, 'generations', beforeGen, 'dashboard');
    const restoredProxy = adapter.byName(names.proxy);
    const mountSource = (target) => {
      const mounts = (restoredProxy && restoredProxy.mounts) || [];
      const found = mounts.find((mount) => mount.target === target);
      return found ? found.source : null;
    };
    const generationBytes = {
      status: fs.existsSync(path.join(expectedBaselineStatus, 'index.html'))
        ? fs.readFileSync(path.join(expectedBaselineStatus, 'index.html'))
        : null,
      dashboard: fs.existsSync(path.join(expectedBaselineDashboard, 'index.html'))
        ? fs.readFileSync(path.join(expectedBaselineDashboard, 'index.html'))
        : null,
    };
    report.managedWorkspace = {
      selected: recovery.selected,
      beforeGeneration: beforeGen,
      statusSource: mountSource('/usr/share/nginx/html/status'),
      dashboardSource: mountSource('/usr/share/nginx/html/dashboard'),
      baselineStatusBytes: generationBytes.status && crypto.createHash('sha256').update(generationBytes.status).digest('hex'),
      expectedBaselinePage: crypto.createHash('sha256').update(baselinePage).digest('hex'),
      ok: false,
    };
    if (recovery.selected === 'postExposureRollback') {
      report.managedWorkspace.ok = Boolean(restoredProxy && restoredProxy.running
        && report.managedWorkspace.statusSource === expectedBaselineStatus
        && report.managedWorkspace.dashboardSource === expectedBaselineDashboard
        && report.managedWorkspace.baselineStatusBytes === report.managedWorkspace.expectedBaselinePage
        && generationBytes.dashboard
        && crypto.createHash('sha256').update(generationBytes.dashboard).digest('hex') === report.managedWorkspace.expectedBaselinePage);
    } else {
      // api-only / pre-exposure paths keep the original fixture mounts; still
      // require the baseline generation bytes to remain intact on disk.
      report.managedWorkspace.ok = Boolean(
        report.managedWorkspace.baselineStatusBytes === report.managedWorkspace.expectedBaselinePage
        && generationBytes.dashboard
        && crypto.createHash('sha256').update(generationBytes.dashboard).digest('hex') === report.managedWorkspace.expectedBaselinePage,
      );
    }
    report.proxyRoute = {
      ok: report.proxyRoute.ok
        && recovery.results.some((row) => row.id === restoredRoute && row.outcome === 'ran')
        && report.managedWorkspace.ok === true,
    };
    report.falseRecovery = report.retainedRestored !== true || report.candidateAbsent !== true || report.journalUncertainty.writeFailureObserved !== true || report.managedWorkspace.ok !== true;
    const after = fs.readFileSync(journalFile, 'utf8');
    if (after !== journalText && report.journalUncertainty.uncertain !== true) report.falseRecovery = true;
    if (before.join() !== liveIds().join()) throw new Error('live runtime identity changed');
    report.ready = report.failureRemoved && report.retainedRestored && report.candidateAbsent && report.proxyRoute.ok && report.closureComparison.ok && report.closureComparison.count === 56 && report.admin.elapsedMs >= 500 && !report.falseRecovery;
    return report;
  } finally {
    for (const id of owned) sh(['rm', '-f', id], 20000);
    sh(['network', 'rm', names.net], 20000);
    const uid = typeof process.getuid === 'function' ? `${process.getuid()}:${process.getgid()}` : '1000:1000';
    spawnSync('sudo', ['chown', '-R', uid, root], { encoding: 'utf8' });
    fs.rmSync(root, { recursive: true, force: true });
  }
}

module.exports = Object.freeze({ proveIntegratedRelease, hosted, MAC_BIND_RESIDUAL });
