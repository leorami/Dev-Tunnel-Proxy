'use strict';

// Hosted disposable proof of one hardened candidate. It does not start an
// owner-host service and it does not publish the canonical ports.

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { stagePackage } = require('./v224-release-package.cjs');
const { prepareApiRuntimeRoot, compareApiClosures } = require('./v234-managed-workspace-snapshot.cjs');
const { assessNestedBindTargets } = require('../utils/v226-readonly-bind-topology.cjs');

const OWNER_API_IMAGE = 'sha256:f44b069ce4b5d00cb4f7dff81821a4a6953e3790420040abf300139b1d317c6c';
const OWNER_PROXY_IMAGE = 'sha256:9b2ae98f11d8fee29d1f62e7eb08b0a3f2a43cae081b081fb48740154636f0b1';
const CLOSEST_NODE_IMAGE = 'node@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5';
const ENTRYPOINT = 'docker-entrypoint.sh';
const COMMAND = 'node scripts/rc2-create-api-spool.cjs; node utils/notificationsAPI.js & exec node utils/proxyConfigAPI.js';

const MAC_BIND_RESIDUAL = Object.freeze({
  proven: false,
  reason: 'This proof runs on hosted Linux. Docker Desktop on macOS publishes 127.0.0.1 through a different VM path, so a Linux result does not prove the owner host bind.',
  smallestPreflight: 'One disposable container, non-canonical name, user 504:20, read-only root, publish 127.0.0.1:<ephemeral>:3001 only, curl that ephemeral port from the Mac host, then remove the container. Do not bind 3001, 3002, 8080, or 443, and do not use the names dev-proxy or dev-proxy-config-api.',
});

function hosted() {
  return process.env.GITHUB_ACTIONS === 'true' && process.env.RUNNER_ENVIRONMENT === 'github-hosted';
}

function sh(args, timeout = 60000) {
  return spawnSync('docker', args, { encoding: 'utf8', timeout });
}

function must(args, timeout) {
  const result = sh(args, timeout);
  if (result.status !== 0) {
    throw new Error(`docker ${args.slice(0, 3).join(' ')} failed: ${(result.stderr || result.stdout || '').slice(-400)}`);
  }
  return (result.stdout || '').trim();
}

function liveIds() {
  return ['dev-proxy', 'dev-proxy-config-api', 'dev-ngrok'].map((name) => {
    const result = sh(['inspect', '-f', '{{.Id}}', name], 15000);
    if (result.error) throw new Error(`live inspect of ${name} did not complete`);
    if (result.status === 0) {
      const id = result.stdout.trim();
      if (!/^[a-f0-9]{64}$/.test(id)) throw new Error(`live inspect of ${name} was not a full id`);
      return id;
    }
    if (/no such (object|container)/i.test(result.stderr || '')) return null;
    throw new Error(`live inspect of ${name} failed`);
  });
}

function confirmedAbsent(id) {
  const gone = sh(['inspect', id], 15000);
  if (gone.error) throw new Error('removal inspect did not complete');
  return gone.status !== 0 && /no such (object|container)/i.test(gone.stderr || '');
}

function imageOnPlatform(ref, { pull = false } = {}) {
  let inspect = sh(['image', 'inspect', ref], 20000);
  if (inspect.status !== 0 && pull) {
    const pulled = sh(['pull', ref], 120000);
    if (pulled.status !== 0) return { accessible: false, detail: (pulled.stderr || pulled.stdout || 'pull failed').slice(-240) };
    inspect = sh(['image', 'inspect', ref], 20000);
  }
  if (inspect.status !== 0) return { accessible: false, detail: pull ? 'inspect failed after pull' : 'image is not present on this daemon' };
  const row = JSON.parse(inspect.stdout)[0];
  const arch = row.Architecture || '';
  const usable = row.Os === 'linux' && (arch === 'amd64' || arch === process.arch);
  return { accessible: true, usable, id: row.Id, os: row.Os, arch, detail: `${row.Os}/${arch}` };
}

function mkdir(dir, mode) {
  fs.mkdirSync(dir, { recursive: true, mode });
  fs.chmodSync(dir, mode);
}

function httpStatus(port, urlPath, timeoutMs) {
  const http = require('node:http');
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: urlPath, timeout: timeoutMs }, (res) => {
      res.resume();
      resolve({ status: res.statusCode, code: null });
    });
    req.on('timeout', () => req.destroy(new Error('TIMEOUT')));
    req.on('error', (error) => resolve({ status: null, code: error.code || 'unexpected' }));
  });
}

const RETRYABLE_PROBE = new Set(['ECONNREFUSED', 'ETIMEDOUT', 'TIMEOUT', 'ECONNRESET']);

async function poll(port, urlPath, expectedStatus, budgetMs) {
  const now = () => require('node:perf_hooks').performance.now();
  const started = now();
  const deadline = started + budgetMs;
  while (now() < deadline) {
    const remaining = deadline - now();
    if (remaining <= 0) break;
    const last = await httpStatus(port, urlPath, Math.min(800, remaining));
    const elapsedMs = now() - started;
    if (now() > deadline) return { status: null, code: 'deadline', elapsedMs, timedOut: true };
    if (last.status === expectedStatus) return { ...last, elapsedMs };
    if (!RETRYABLE_PROBE.has(last.code || '')) return { ...last, elapsedMs };
    if (now() + 200 >= deadline) break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return { status: null, code: 'deadline', elapsedMs: now() - started, timedOut: true };
}

async function proveHardenedCandidateStartup({ repoRoot } = {}) {
  if (!hosted()) {
    const error = new Error('HOSTED_CI_REQUIRED');
    error.code = 'HOSTED_CI_REQUIRED';
    throw error;
  }
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'v236start-')));
  const envDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'v236env-')));
  const tag = `v236proof${process.pid}${crypto.randomBytes(3).toString('hex')}`;
  const names = { api: `${tag}-api`, fail: `${tag}-fail` };
  const owned = [];
  const before = liveIds();
  const report = {
    productionChangeAuthorized: false,
    liveAttested: false,
    ready: false,
    macBindResidual: MAC_BIND_RESIDUAL,
    entrypoint: ENTRYPOINT,
    command: COMMAND,
    user: '504:20',
    differences: [],
  };
  try {
    const daemonArch = sh(['info', '-f', '{{.Architecture}}'], 15000);
    report.daemonArch = daemonArch.status === 0 ? daemonArch.stdout.trim() : 'unknown';
    const ownerApi = imageOnPlatform(`node@${OWNER_API_IMAGE}`);
    const ownerProxy = imageOnPlatform(OWNER_PROXY_IMAGE);
    if (!ownerApi.accessible && report.daemonArch !== 'arm64') {
      ownerApi.detail = `not pulled: pinned owner API image is linux/arm64 and this daemon is ${report.daemonArch}`;
    }
    report.ownerApiImage = { requested: OWNER_API_IMAGE, accessible: ownerApi.accessible, usable: ownerApi.usable === true, platform: ownerApi.detail || null };
    report.ownerProxyImage = { requested: OWNER_PROXY_IMAGE, accessible: ownerProxy.accessible, usable: ownerProxy.usable === true, platform: ownerProxy.detail || null };
    let imageRef = CLOSEST_NODE_IMAGE;
    if (ownerApi.accessible && ownerApi.usable) imageRef = `node@${OWNER_API_IMAGE}`;
    else report.differences.push('owner API image is not usable on this platform; closest supported equivalent is the pinned multi-arch node index sha256:116b800c3754');
    if (!ownerProxy.usable) report.differences.push('owner proxy image digest was not usable here; this proof publishes the candidate API directly and does not start a proxy');
    const used = imageOnPlatform(imageRef, { pull: true });
    if (!used.usable) throw new Error(`closest node image is not usable: ${used.detail || 'unavailable'}`);
    report.imageUsed = { ref: imageRef, id: used.id, platform: used.detail };

    const pkgStage = path.join(root, 'pkg');
    mkdir(pkgStage, 0o700);
    const { manifest } = stagePackage(repoRoot, pkgStage);
    if (manifest.closure.length !== 48 || manifest.reviewedDocs.length !== 8) {
      throw new Error(`closure shape ${manifest.closure.length}+${manifest.reviewedDocs.length}`);
    }
    const appRoot = path.join(root, 'app');
    mkdir(appRoot, 0o700);
    prepareApiRuntimeRoot({ stageApiSource: path.join(pkgStage, 'api-source'), targetDir: appRoot, manifest });
    const comparison = compareApiClosures({ manifest, runningApiRoot: appRoot });
    if (comparison.replacementRequired) throw new Error('staged closure does not match the manifest');
    report.closureFiles = manifest.closure.length;
    report.reviewedDocs = manifest.reviewedDocs.length;

    const writable = {
      apps: path.join(root, 'apps'),
      overrides: path.join(root, 'overrides'),
      sites: path.join(root, 'sites'),
      artifacts: path.join(root, 'artifacts'),
      ipc: path.join(root, 'ipc'),
    };
    for (const dir of Object.values(writable)) mkdir(dir, 0o770);
    mkdir(path.join(writable.artifacts, 'rc2-ipc'), 0o770);
    mkdir(path.join(writable.artifacts, 'reports'), 0o770);
    fs.writeFileSync(path.join(writable.artifacts, 'rc2-activation.secret'), 'mountpoint\n', { mode: 0o600 });
    const envFile = path.join(envDir, 'api.env');
    const secretFile = path.join(root, 'activation.secret');
    fs.writeFileSync(envFile, [
      'NODE_ENV=production',
      'DEVPROXY_DENY_INLINE_DOCKER=1',
      'DEVPROXY_ALLOW_INLINE_DOCKER=0',
      'DEVPROXY_ACTIVATION_SPOOL_DIR=/app/.artifacts/rc2-ipc/spool',
      'DEVPROXY_ACTIVATION_SECRET_FILE=/app/.artifacts/rc2-activation.secret',
      'DEVPROXY_TRUSTED_ORIGINS=https://fixture.invalid',
      `ADMIN_PASSWORD=${crypto.randomBytes(24).toString('hex')}`,
    ].join('\n') + '\n', { mode: 0o644 });
    fs.writeFileSync(secretFile, 'fixture-activation-secret\n', { mode: 0o600 });
    const mounts = [
      { Type: 'bind', Destination: '/app', Source: appRoot, RW: false },
      { Type: 'bind', Destination: '/app/.env', Source: envFile, RW: false },
      { Type: 'bind', Destination: '/app/apps', Source: writable.apps, RW: true },
      { Type: 'bind', Destination: '/app/overrides', Source: writable.overrides, RW: true },
      { Type: 'bind', Destination: '/app/build/sites-enabled', Source: writable.sites, RW: true },
      { Type: 'bind', Destination: '/app/.artifacts', Source: writable.artifacts, RW: true },
      { Type: 'bind', Destination: '/app/.artifacts/rc2-ipc', Source: writable.ipc, RW: true },
      { Type: 'bind', Destination: '/app/.artifacts/rc2-activation.secret', Source: secretFile, RW: false },
    ];
    const nested = assessNestedBindTargets(mounts);
    if (!nested.ok) throw new Error(`nested bind preflight ${nested.code} ${JSON.stringify(nested.issues)}`);
    report.nestedBind = nested.code;
    const chown = spawnSync('sudo', ['chown', '-R', '504:20', root], { encoding: 'utf8' });
    if (chown.status !== 0) throw new Error(`could not grant the fixture tree to 504:20: ${(chown.stderr || '').slice(-200)}`);
    const ipcMode = spawnSync('sudo', ['chmod', '1770', writable.ipc], { encoding: 'utf8' });
    if (ipcMode.status !== 0) throw new Error(`could not set the spool parent mode: ${(ipcMode.stderr || '').slice(-200)}`);
    report.differences.push('Linux CI chowns the disposable tree to 504:20 because the runner uid is not the Mac owner uid');
    report.differences.push('the synthetic env file is mode 0644 so the docker client can read it; it is not an owner secret');
    const mountArgs = mounts.flatMap((m) => ['--mount', `type=bind,source=${m.Source},target=${m.Destination}${m.RW ? '' : ',readonly'}`]);
    const createArgs = [
      'create', '--name', names.api,
      '--user', '504:20', '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges:true',
      '--ipc', 'private', '--cgroupns', 'private', '--tmpfs', '/tmp:rw,nosuid,nodev,size=64m',
      '--entrypoint', ENTRYPOINT, '-w', '/app', '--env-file', envFile,
      '-p', '127.0.0.1::3001', '-p', '127.0.0.1::3002',
      ...mountArgs, imageRef, 'sh', '-ec', COMMAND,
    ];
    const created = must(createArgs, 60000);
    owned.push(created);
    const startedAt = Date.now();
    must(['start', created]);
    const inspected = JSON.parse(must(['inspect', created]));
    const row = inspected[0];
    const ports = row.NetworkSettings.Ports || {};
    const binding = (key) => (ports[key] && ports[key][0]) || {};
    const adminBind = binding('3001/tcp');
    const notesBind = binding('3002/tcp');
    if (adminBind.HostIp !== '127.0.0.1' || notesBind.HostIp !== '127.0.0.1') throw new Error('publish was not loopback');
    if (row.Config.User !== '504:20' || row.HostConfig.ReadonlyRootfs !== true) throw new Error('hardening flags were not applied');
    const capDrop = row.HostConfig.CapDrop || [];
    const sec = row.HostConfig.SecurityOpt || [];
    if (!capDrop.includes('ALL') || !sec.some((item) => item.includes('no-new-privileges'))) throw new Error('capability drop missing');
    if (row.Image !== used.id) throw new Error('running image id is not the image that was pulled');
    const observedMounts = row.Mounts || [];
    for (const wanted of mounts) {
      const found = observedMounts.find((item) => item.Destination === wanted.Destination);
      if (!found || (found.RW !== false) !== wanted.RW) throw new Error(`mount ${wanted.Destination} was not the requested bind`);
    }
    const extra = observedMounts.find((item) => item.Destination !== '/tmp' && !mounts.some((wanted) => wanted.Destination === item.Destination));
    if (extra) throw new Error(`unexpected mount ${extra.Destination}`);
    if (!Number.isInteger(row.RestartCount)) throw new Error('restart count was not reported');
    report.published = { admin: Number(adminBind.HostPort), notifications: Number(notesBind.HostPort) };
    report.containerUser = row.Config.User;
    report.readonlyRootfs = true;
    report.imageId = row.Image;
    report.restartCount = row.RestartCount;

    const admin = await poll(report.published.admin, '/admin/check', 401, 20000);
    const notes = await poll(report.published.notifications, '/devproxy/api/notifications/health', 200, 10000);
    report.admin = { status: admin.status, elapsedMs: admin.elapsedMs, code: admin.code };
    report.notifications = { status: notes.status, elapsedMs: notes.elapsedMs, code: notes.code };
    report.startupElapsedMs = Date.now() - startedAt;
    if (admin.status !== 401 || notes.status !== 200) {
      const again = JSON.parse(must(['inspect', created]))[0];
      const state = again.State;
      report.ready = false;
      report.blocker = `candidate did not become ready admin=${admin.status ?? admin.code} notifications=${notes.status ?? notes.code} container=${state.Status} exit=${state.ExitCode} oom=${state.OOMKilled === true} restart=${Number.isInteger(again.RestartCount) ? again.RestartCount : 'unknown'}`;
      return report;
    }
    const hashScript = `
      const fs=require('fs'),c=require('crypto'),p=require('path');
      const rows=${JSON.stringify([...manifest.closure, ...manifest.reviewedDocs].map((entry) => entry.path))};
      for (const rel of rows) {
        const file=p.join('/app', rel);
        process.stdout.write(rel+' '+c.createHash('sha256').update(fs.readFileSync(file)).digest('hex')+'\\n');
      }
    `;
    const hashed = must(['exec', '-u', '504:20', created, 'node', '-e', hashScript], 30000);
    const got = Object.fromEntries(hashed.split('\n').filter(Boolean).map((line) => line.split(' ')));
    const mismatch = [...manifest.closure, ...manifest.reviewedDocs].filter((entry) => got[entry.path] !== entry.sha256);
    if (mismatch.length) throw new Error(`loaded closure mismatch ${mismatch[0].path}`);
    report.loadedClosureMatch = true;
    report.ready = true;

    const failId = must([
      'create', '--name', names.fail, '--user', '504:20', '--read-only', '--cap-drop', 'ALL',
      '--security-opt', 'no-new-privileges:true', '--entrypoint', ENTRYPOINT, imageRef,
      'node', '-e', 'setTimeout(() => process.exit(7), 400)',
    ]);
    owned.push(failId);
    must(['start', failId]);
    const failStarted = Date.now();
    let failed = null;
    let failedRestart = null;
    while (Date.now() - failStarted < 10000) {
      const inspectedFail = JSON.parse(must(['inspect', failId]))[0];
      const state = inspectedFail.State;
      if (state.Running !== true && state.Status === 'exited') {
        failed = state;
        failedRestart = Number.isInteger(inspectedFail.RestartCount) ? inspectedFail.RestartCount : null;
        break;
      }
      spawnSync('sleep', ['0.2']);
    }
    if (!failed || failed.ExitCode !== 7 || failedRestart === null) throw new Error('startup failure diagnostic was not observed');
    report.failureDiagnostic = {
      klass: 'exit', status: failed.Status, exitCode: failed.ExitCode, running: false,
      restartCount: failedRestart, elapsedMs: Date.now() - failStarted,
    };
    must(['rm', failId]);
    owned.splice(owned.indexOf(failId), 1);
    if (!confirmedAbsent(failId)) throw new Error('failed candidate was not confirmed absent');
    report.failureRemoved = true;

    const stoppedRow = JSON.parse(must(['inspect', created]))[0];
    const stopped = stoppedRow.State;
    report.candidateBeforeRollback = {
      status: stopped.Status, running: stopped.Running === true,
      restartCount: Number.isInteger(stoppedRow.RestartCount) ? stoppedRow.RestartCount : null,
      exitCode: Number.isInteger(stopped.ExitCode) ? stopped.ExitCode : null,
    };
    must(['stop', created], 30000);
    must(['rm', created]);
    owned.splice(owned.indexOf(created), 1);
    report.rollbackRemoved = confirmedAbsent(created);
    const after = liveIds();
    if (before.join() !== after.join()) throw new Error('live runtime identity changed');
    return report;
  } finally {
    for (const id of owned) sh(['rm', '-f', id], 20000);
    const uid = typeof process.getuid === 'function' ? `${process.getuid()}:${process.getgid()}` : '1000:1000';
    spawnSync('sudo', ['chown', '-R', uid, root], { encoding: 'utf8' });
    try {
      fs.rmSync(root, { recursive: true, force: true });
    } catch {
      spawnSync('sudo', ['rm', '-rf', '--', root], { encoding: 'utf8' });
    }
    fs.rmSync(envDir, { recursive: true, force: true });
  }
}

module.exports = Object.freeze({
  proveHardenedCandidateStartup, MAC_BIND_RESIDUAL, OWNER_API_IMAGE, OWNER_PROXY_IMAGE, hosted,
});
