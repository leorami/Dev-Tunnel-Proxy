'use strict';

// Plans the one V205-style stop/rename/recreate and the document inverse.
// It does not start Docker. The hosted nginx lane calls rehearseIsolated().

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const DOCUMENTS = Object.freeze(['status.html', 'health.html', 'reports.html']);

function routingDecision(before, after) {
  if (typeof before !== 'string' || typeof after !== 'string' || !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(before) || !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(after)) {
    return Object.freeze({ ok: false, code: 'ADDRESS_UNVERIFIED' });
  }
  if (before === after) return Object.freeze({ ok: true, action: 'keep-proxy', reload: false });
  return Object.freeze({ ok: true, action: 'unchanged-config-reload', reload: true, limit: 1 });
}

function journalOrder() {
  return Object.freeze({
    forward: Object.freeze(['stop-and-retain-api', 'recreate-canonical-api', 'verify-api', 'routing', 'switch-documents']),
    inverse: Object.freeze(['restore-documents', 'remove-failed-candidate', 'restore-retained-api', 'routing-restore']),
  });
}

function switchDocument(dir, name, nextBytes) {
  if (!DOCUMENTS.includes(name) || !Buffer.isBuffer(nextBytes) || nextBytes.length < 1) {
    throw new Error('document switch refused');
  }
  const target = path.join(dir, name);
  const current = fs.lstatSync(target);
  if (!current.isFile() || current.isSymbolicLink() || current.nlink !== 1) throw new Error('document is not a regular file');
  const preimage = fs.readFileSync(target);
  const temporary = path.join(dir, `.${name}.${process.pid}.next`);
  const fd = fs.openSync(temporary, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_NOFOLLOW, current.mode & 0o777);
  try {
    fs.writeFileSync(fd, nextBytes);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(temporary, target);
  fs.chmodSync(target, current.mode & 0o777);
  return Object.freeze({ name, preimage, mode: current.mode & 0o777 });
}

function restoreDocument(dir, record) {
  if (!record || !DOCUMENTS.includes(record.name) || !Buffer.isBuffer(record.preimage)) throw new Error('document restore refused');
  switchDocument(dir, record.name, record.preimage);
}

function hostedOnly() {
  if (process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted') {
    throw new Error('RELEASE_FIXTURE_REQUIRES_ISOLATED_HOSTED_CI');
  }
}

function docker(args, options = {}) {
  const result = spawnSync('docker', args, { encoding: 'utf8', timeout: options.timeout || 30000 });
  if (result.status !== 0) {
    throw new Error(`docker ${args[0]} failed: ${(result.stderr || '').slice(-400)}`);
  }
  return (result.stdout || '').trim();
}

function apiConf(body) {
  return `events { worker_connections 64; }\nhttp {\n  server {\n    listen 8080;\n    location / { ${body} }\n  }\n}\n`;
}

function proxyConf(apiName) {
  return `events { worker_connections 64; }\nhttp {\n  upstream api { server ${apiName}:8080; }\n  server {\n    listen 8080;\n    proxy_connect_timeout 2s;\n    proxy_read_timeout 2s;\n    location / { proxy_pass http://api; }\n  }\n}\n`;
}

function startNginx(name, network, ip, configFile) {
  docker(['run', '-d', '--name', name, '--network', network, '--ip', ip, '-v', `${configFile}:/etc/nginx/nginx.conf:ro`, 'nginx:1.26.3-alpine']);
}

function fetchProxy(proxy) {
  const result = spawnSync('docker', ['exec', proxy, 'wget', '-qO-', '-T', '3', 'http://127.0.0.1:8080/'], { encoding: 'utf8', timeout: 10000 });
  return { status: result.status, body: (result.stdout || '').trim() };
}

function address(name, network) {
  return docker(['inspect', '-f', `{{(index .NetworkSettings.Networks "${network}").IPAddress}}`, name]);
}

function rehearseIsolated() {
  hostedOnly();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'v225-rehearse-'));
  const network = `v225fx${process.pid}`;
  const api = `${network}-api`;
  const preimage = `${network}-preimage`;
  const failed = `${network}-failed`;
  const proxy = `${network}-proxy`;
  const historical = `${network}-historical`;
  const started = Date.now();
  try {
    docker(['network', 'create', '--subnet', '172.30.225.0/24', network]);
    fs.writeFileSync(path.join(root, 'api-a.conf'), apiConf("return 200 'gen-a';"));
    fs.writeFileSync(path.join(root, 'api-b.conf'), apiConf("return 200 'gen-b';"));
    fs.writeFileSync(path.join(root, 'proxy.conf'), proxyConf(api));
    startNginx(api, network, '172.30.225.10', path.join(root, 'api-a.conf'));
    startNginx(proxy, network, '172.30.225.2', path.join(root, 'proxy.conf'));
    startNginx(historical, network, '172.30.225.12', path.join(root, 'api-a.conf'));
    docker(['stop', historical]);
    const historicalId = docker(['inspect', '-f', '{{.Id}}', historical]);
    if (docker(['inspect', '-f', '{{.State.Status}}', historicalId]) !== 'exited') {
      throw new Error('historical generation was not left stopped');
    }
    const sourceBytes = fs.readFileSync(path.join(root, 'api-a.conf'));
    const sourceSha256 = crypto.createHash('sha256').update(sourceBytes).digest('hex');
    const immediateId = docker(['inspect', '-f', '{{.Id}}', api]);
    const imageId = docker(['inspect', '-f', '{{.Image}}', api]);
    const sourceMode = fs.statSync(path.join(root, 'api-a.conf')).mode & 0o777;
    const before = address(api, network);
    if (immediateId === historicalId) throw new Error('historical generation reused the running id');
    if (!waitFor(proxy, 'gen-a')) {
      const observed = fetchProxy(proxy);
      throw new Error(`forward listener did not serve the original (${observed.status} ${JSON.stringify(observed.body)}) ${diagnose(api)} ${diagnose(proxy)}`);
    }
    docker(['stop', api]);
    docker(['rename', api, preimage]);
    startNginx(api, network, '172.30.225.11', path.join(root, 'api-b.conf'));
    const after = address(api, network);
    const decision = routingDecision(before, after);
    if (!decision.reload || decision.limit !== 1) throw new Error('forced address change was not classified as one reload');
    const stale = fetchProxy(proxy);
    if (stale.body === 'gen-b') throw new Error('stale static upstream unexpectedly followed the new address');
    docker(['exec', proxy, 'nginx', '-t']);
    const proxyId = docker(['inspect', '-f', '{{.Id}}', proxy]);
    docker(['exec', proxy, 'nginx', '-s', 'reload']);
    if (docker(['inspect', '-f', '{{.Id}}', proxy]) !== proxyId) throw new Error('reload replaced the proxy');
    if (!waitFor(proxy, 'gen-b')) throw new Error('reload did not reach the replacement');
    const reloadMs = Date.now() - started;
    docker(['stop', api]);
    docker(['rename', api, failed]);
    const failedId = docker(['inspect', '-f', '{{.Id}}', failed]);
    docker(['rm', failedId]);
    const removed = spawnSync('docker', ['inspect', '-f', '{{.Id}}', failedId], { encoding: 'utf8', timeout: 10000 });
    if (removed.status === 0) throw new Error('failed candidate id was not removed');
    docker(['rename', preimage, api]);
    docker(['start', api]);
    const restoredId = docker(['inspect', '-f', '{{.Id}}', api]);
    if (restoredId !== immediateId) throw new Error('inverse started a different container');
    if (docker(['inspect', '-f', '{{.State.Status}}', api]) !== 'running') throw new Error('restored generation is not running');
    if (docker(['inspect', '-f', '{{.Id}} {{.State.Status}}', historicalId]) !== `${historicalId} exited`) {
      throw new Error('historical generation was disturbed');
    }
    if (crypto.createHash('sha256').update(fs.readFileSync(path.join(root, 'api-a.conf'))).digest('hex') !== sourceSha256) {
      throw new Error('restored source bytes changed');
    }
    if ((fs.statSync(path.join(root, 'api-a.conf')).mode & 0o777) !== sourceMode) throw new Error('restored source mode changed');
    const { bindImmediatePreimage } = require('./v224-release-package.cjs');
    const observed = { containerId: immediateId, imageId, sourceSha256, ipAddress: before };
    const manifestDigest = crypto.createHash('sha256').update(`v229-fixture\n${immediateId}\n${sourceSha256}`).digest('hex');
    const bound = bindImmediatePreimage({
      manifestDigest,
      observedCurrent: observed,
      rollbackTarget: { ...observed },
      historicalRetainedIds: [historicalId],
    });
    if (!bound.ok || bound.rollbackContainerId !== immediateId || bound.productionChangeAuthorized !== false || bound.liveAttested !== false) {
      throw new Error('immediate preimage was not bound');
    }
    const older = bindImmediatePreimage({
      manifestDigest,
      observedCurrent: observed,
      rollbackTarget: { ...observed, containerId: historicalId },
      historicalRetainedIds: [historicalId],
    });
    if (older.ok || older.productionChangeAuthorized !== false) throw new Error('historical generation was accepted as the inverse');
    const restored = address(api, network);
    const back = routingDecision(after, restored);
    if (!back.reload) throw new Error('inverse address change was not classified');
    docker(['exec', proxy, 'nginx', '-t']);
    docker(['exec', proxy, 'nginx', '-s', 'reload']);
    if (!waitFor(proxy, 'gen-a')) throw new Error('inverse did not restore the original listener');
    const docs = path.join(root, 'status');
    fs.mkdirSync(docs);
    fs.writeFileSync(path.join(docs, 'status.html'), 'old-status');
    const record = switchDocument(docs, 'status.html', Buffer.from('new-status'));
    if (fs.readFileSync(path.join(docs, 'status.html'), 'utf8') !== 'new-status') throw new Error('document switch failed');
    restoreDocument(docs, record);
    if (fs.readFileSync(path.join(docs, 'status.html'), 'utf8') !== 'old-status') throw new Error('document inverse failed');
    return Object.freeze({
      ok: true,
      sameAddress: false,
      staleDetected: stale.body !== 'gen-b',
      reloadCount: 2,
      proxyIdentityPreserved: true,
      documentInverse: true,
      immediateRollbackId: immediateId,
      historicalRetainedId: historicalId,
      candidateRemoved: true,
      previousGenerationRestored: true,
      immediatePreimageBound: true,
      elapsedMs: Date.now() - started,
      reloadMs,
    });
  } finally {
    for (const name of [api, preimage, failed, proxy, historical]) {
      spawnSync('docker', ['rm', '-f', name], { encoding: 'utf8', timeout: 20000 });
    }
    spawnSync('docker', ['network', 'rm', network], { encoding: 'utf8', timeout: 20000 });
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function diagnose(name) {
  const state = spawnSync('docker', ['inspect', '-f', '{{.State.Status}} {{.State.ExitCode}}', name], { encoding: 'utf8', timeout: 10000 });
  const logs = spawnSync('docker', ['logs', '--tail', '12', name], { encoding: 'utf8', timeout: 10000 });
  const text = `${logs.stdout || ''} ${logs.stderr || ''}`.replace(/\s+/g, ' ').slice(-240);
  return `${name} ${state.stdout || 'missing'} ${text}`;
}

function waitFor(proxy, expected) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (fetchProxy(proxy).body === expected) return true;
    spawnSync('sleep', ['0.3']);
  }
  return false;
}

module.exports = Object.freeze({
  DOCUMENTS, routingDecision, journalOrder, switchDocument, restoreDocument, rehearseIsolated,
});
