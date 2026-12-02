'use strict';

// Prepares digest-bound static snapshots and rehearses a disposable proxy
// cutover. It never authorizes a production change, never writes the owner
// checkout, and never removes an unqualified retained runtime.

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { planManagedWorkspaceTransition } = require('./v234-managed-workspace-transition.cjs');

const DOCUMENTS = Object.freeze([
  ['status', 'index.html'],
  ['status', 'login.html'],
  ['status', 'status.html'],
  ['status', 'health.html'],
  ['status', 'reports.html'],
  ['dashboard', 'index.html'],
]);
const HASHED = /^(?:common|monitoring-settings)\.v[0-9]+-[0-9a-f]{12}\.(?:css|js)$/;
const PART = /^[A-Za-z0-9._-]+$/;
const LIVE_NAMES = new Set(['dev-proxy', 'dev-proxy-config-api', 'dev-ngrok']);

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function fingerprint(entries) {
  const lines = entries.map((entry) => `${entry.root}/${entry.dest}\t${entry.sha256}`).sort();
  return sha256(Buffer.from(`${lines.join('\n')}\n`));
}

function denied(message) {
  const error = new Error(message || 'SNAPSHOT_REFUSED');
  error.code = 'SNAPSHOT_REFUSED';
  throw error;
}

function overlaps(a, b) {
  return a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);
}

function assertCanonical(file) {
  if (typeof file !== 'string' || !path.posix.isAbsolute(file) || path.posix.normalize(file) !== file || file.endsWith('/')) denied('path refused');
  const stat = fs.lstatSync(file);
  if (stat.isSymbolicLink()) denied('symlink refused');
  const real = fs.realpathSync(file);
  if (real !== file) denied('path is not canonical');
  return stat;
}

function readRegular(file) {
  const stat = assertCanonical(file);
  if (!stat.isFile() || stat.nlink !== 1 || stat.size < 1 || stat.size > 16 * 1024 * 1024) denied('snapshot file refused');
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    return fs.readFileSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

function resolveStatic(ref) {
  if (typeof ref !== 'string' || ref.length > 512 || /[\x00-\x1f\\]/.test(ref) || ref.includes('..')) return null;
  const clean = ref.split('#')[0].split('?')[0];
  let root = null;
  let dest = null;
  if (clean.startsWith('/assets/')) {
    root = 'status';
    dest = `assets/${clean.slice('/assets/'.length)}`;
  } else if (clean.startsWith('/status/')) {
    root = 'status';
    dest = clean.slice('/status/'.length);
  } else if (clean.startsWith('/dashboard/')) {
    root = 'dashboard';
    dest = clean.slice('/dashboard/'.length);
  }
  if (!root || !dest || dest.endsWith('/') || !dest.split('/').every((part) => PART.test(part)) || !/\.[A-Za-z0-9]+$/.test(dest)) return null;
  return { root, dest };
}

function staticRefs(bytes) {
  const found = new Map();
  for (const match of bytes.toString('utf8').matchAll(/(?:href|src)\s*=\s*["']([^"']+)["']/g)) {
    const resolved = resolveStatic(match[1]);
    if (resolved) found.set(`${resolved.root}/${resolved.dest}`, resolved);
  }
  return [...found.values()];
}

function listHashed(dir) {
  assertCanonical(dir);
  const names = [];
  for (const name of fs.readdirSync(dir)) {
    if (!HASHED.test(name)) continue;
    const file = path.join(dir, name);
    const stat = fs.lstatSync(file);
    if (stat.isSymbolicLink() || !stat.isFile()) denied('hashed asset refused');
    names.push(name);
  }
  return names;
}

function entryFrom(dirs, item) {
  const bytes = readRegular(path.join(dirs[item.root], item.dest));
  return { root: item.root, dest: item.dest, bytes, sha256: sha256(bytes) };
}

function entryOverlay(primary, fallback, item) {
  const primaryFile = path.join(primary[item.root], item.dest);
  if (fs.existsSync(primaryFile)) return entryFrom(primary, item);
  if (fallback && fs.existsSync(path.join(fallback[item.root], item.dest))) return entryFrom(fallback, item);
  denied('referenced asset missing');
}

function loadSide(dirs, hashedBytes, fallbackDirs) {
  const documents = DOCUMENTS.map(([root, dest]) => entryFrom(dirs, { root, dest }));
  const files = new Map(documents.map((entry) => [`${entry.root}/${entry.dest}`, entry]));
  for (const doc of documents) {
    for (const ref of staticRefs(doc.bytes)) {
      const key = `${ref.root}/${ref.dest}`;
      if (files.has(key)) continue;
      files.set(key, entryOverlay(dirs, fallbackDirs, ref));
    }
  }
  const logoPrimary = path.join(dirs.dashboard, 'logo.svg');
  const logoFallback = fallbackDirs ? path.join(fallbackDirs.dashboard, 'logo.svg') : null;
  if (!files.has('dashboard/logo.svg') && (fs.existsSync(logoPrimary) || (logoFallback && fs.existsSync(logoFallback)))) {
    files.set('dashboard/logo.svg', entryOverlay(dirs, fallbackDirs, { root: 'dashboard', dest: 'logo.svg' }));
  }
  for (const [name, bytes] of hashedBytes) {
    const key = `status/${name}`;
    const sha = sha256(bytes);
    const existing = files.get(key);
    if (existing && existing.sha256 !== sha) denied('hashed asset conflict');
    if (!existing) files.set(key, { root: 'status', dest: name, bytes, sha256: sha });
  }
  return [...files.values()].sort((a, b) => `${a.root}/${a.dest}`.localeCompare(`${b.root}/${b.dest}`));
}

function hashedUnion(baselineDirs, candidateDirs) {
  const names = new Set([...listHashed(baselineDirs.status), ...listHashed(candidateDirs.status)]);
  const agreed = new Map();
  for (const name of names) {
    const fromBaseline = path.join(baselineDirs.status, name);
    const fromCandidate = path.join(candidateDirs.status, name);
    const baselineBytes = fs.existsSync(fromBaseline) ? readRegular(fromBaseline) : null;
    const candidateBytes = fs.existsSync(fromCandidate) ? readRegular(fromCandidate) : null;
    if (!baselineBytes && !candidateBytes) denied('hashed asset missing');
    if (baselineBytes && candidateBytes && !baselineBytes.equals(candidateBytes)) denied('hashed asset conflict');
    agreed.set(name, baselineBytes || candidateBytes);
  }
  return agreed;
}

function assertPlacement({ managedRoot, ownerCheckout, apiSource, volumes }) {
  const managedStat = assertCanonical(managedRoot);
  if (!managedStat.isDirectory() || (managedStat.mode & 0o777) !== 0o700) denied('managed root must be private mode 0700');
  if (typeof process.getuid === 'function' && managedStat.uid !== process.getuid()) denied('managed root owner refused');
  if (fs.readdirSync(managedRoot).length !== 0) denied('managed root must be empty');
  for (let dir = managedRoot; ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, '.git'))) denied('managed root is a git checkout');
    if (dir === path.dirname(dir)) break;
  }
  const blocked = [ownerCheckout, apiSource, ...volumes.map((volume) => volume.source)];
  for (const other of blocked) {
    if (typeof other !== 'string' || overlaps(managedRoot, other)) denied('managed root overlap');
  }
}

function readSnapshotPlan({
  baselineDirs, candidateDirs, managedRoot, ownerCheckout, apiSource, currentProxy,
  observedContainerId, manifestDigest,
} = {}) {
  if (!baselineDirs || !candidateDirs || !currentProxy) denied('snapshot inputs missing');
  for (const dirs of [baselineDirs, candidateDirs]) {
    assertCanonical(dirs.status);
    assertCanonical(dirs.dashboard);
  }
  assertPlacement({ managedRoot, ownerCheckout, apiSource, volumes: currentProxy.volumes });
  const union = hashedUnion(baselineDirs, candidateDirs);
  let baseline;
  let candidate;
  try {
    baseline = loadSide(baselineDirs, union);
    candidate = loadSide(candidateDirs, union, baselineDirs);
  } catch (error) {
    if (error && error.code === 'ENOENT') denied('referenced asset missing');
    throw error;
  }
  const beforeGeneration = fingerprint(baseline);
  const nextGeneration = fingerprint(candidate);
  if (beforeGeneration === nextGeneration) denied('generations are not distinct');
  const plan = planManagedWorkspaceTransition({
    observedContainerId, manifestDigest, ownerCheckout, managedRoot, beforeGeneration, nextGeneration, currentProxy,
  });
  for (const [spec, generation, label] of [[plan.candidate, nextGeneration, 'candidate'], [plan.inverse, beforeGeneration, 'inverse']]) {
    const status = spec.volumes.find((volume) => volume.target === '/usr/share/nginx/html/status');
    const dashboard = spec.volumes.find((volume) => volume.target === '/usr/share/nginx/html/dashboard');
    if (status.source !== path.posix.join(managedRoot, 'generations', generation, 'status')) denied(`${label} status mount drifted`);
    if (dashboard.source !== path.posix.join(managedRoot, 'generations', generation, 'dashboard')) denied(`${label} dashboard mount drifted`);
  }
  return {
    baseline, candidate, beforeGeneration, nextGeneration, plan,
    observationDigest: fingerprint(baseline.filter((entry) => {
      const fromBaseline = path.join(baselineDirs[entry.root], entry.dest);
      return fs.existsSync(fromBaseline);
    }).map((entry) => {
      const bytes = readRegular(path.join(baselineDirs[entry.root], entry.dest));
      return { root: entry.root, dest: entry.dest, sha256: sha256(bytes) };
    })),
    candidateDigest: fingerprint(candidate.filter((entry) => fs.existsSync(path.join(candidateDirs[entry.root], entry.dest))).map((entry) => {
      const bytes = readRegular(path.join(candidateDirs[entry.root], entry.dest));
      return { root: entry.root, dest: entry.dest, sha256: sha256(bytes) };
    })),
    hashedUnion: [...union.keys()].sort(),
    productionChangeAuthorized: false,
    liveAttested: false,
  };
}

function writeTree(dir, entries) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o755 });
  fs.chmodSync(dir, 0o755);
  for (const entry of entries) {
    const file = path.join(dir, entry.root, entry.dest);
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o755 });
    const fd = fs.openSync(file, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_NOFOLLOW, 0o644);
    try {
      fs.writeFileSync(fd, entry.bytes);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.chmodSync(file, 0o644);
  }
  const walk = (current) => {
    for (const name of fs.readdirSync(current)) {
      const child = path.join(current, name);
      const stat = fs.lstatSync(child);
      if (stat.isSymbolicLink()) denied('snapshot link refused');
      if (stat.isDirectory()) {
        fs.chmodSync(child, 0o755);
        walk(child);
      }
    }
  };
  walk(dir);
}

function prepareManagedSnapshots(options = {}) {
  const first = readSnapshotPlan(options);
  if (first.observationDigest !== options.expectedObservationDigest) denied('stale baseline observation');
  if (first.candidateDigest !== options.expectedCandidateDigest) denied('candidate package drift');
  const second = readSnapshotPlan(options);
  if (second.observationDigest !== first.observationDigest || second.candidateDigest !== first.candidateDigest) denied('snapshot drift');
  const root = path.join(options.managedRoot, 'generations');
  try {
    writeTree(path.join(root, first.beforeGeneration), first.baseline);
    writeTree(path.join(root, first.nextGeneration), first.candidate);
    const ready = {
      beforeGeneration: first.beforeGeneration,
      nextGeneration: first.nextGeneration,
      observationDigest: first.observationDigest,
      candidateDigest: first.candidateDigest,
      manifestDigest: options.manifestDigest,
      hashedUnion: first.hashedUnion,
      baseline: first.baseline.map(({ root: fileRoot, dest, sha256: digest }) => ({ root: fileRoot, dest, sha256: digest })),
      candidate: first.candidate.map(({ root: fileRoot, dest, sha256: digest }) => ({ root: fileRoot, dest, sha256: digest })),
      productionChangeAuthorized: false,
      liveAttested: false,
    };
    const readyFile = path.join(options.managedRoot, 'READY.json');
    fs.writeFileSync(readyFile, `${JSON.stringify(ready)}\n`, { mode: 0o600, flag: 'wx' });
    if (options.writePlan === true) writeCustodyPlan(options, first);
    return { ...ready, bindingDigest: first.plan.bindingDigest, plan: first.plan };
  } catch (error) {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(path.join(options.managedRoot, 'READY.json'), { force: true });
    throw error;
  }
}

function verifyManagedSnapshots(managedRoot, expectedReadySha256) {
  const rootStat = assertCanonical(managedRoot);
  if (!rootStat.isDirectory() || (rootStat.mode & 0o777) !== 0o700 ||
      rootStat.uid !== process.getuid()) denied('snapshot custody refused');
  const readyFile = path.join(managedRoot, 'READY.json');
  const bytes = readRegular(readyFile);
  if (expectedReadySha256 !== undefined && sha256(bytes) !== expectedReadySha256) denied('snapshot receipt drift');
  const ready = JSON.parse(bytes.toString('utf8'));
  const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
  if (!ready || ready.productionChangeAuthorized !== false || ready.liveAttested !== false ||
      ![ready.beforeGeneration,ready.nextGeneration,ready.manifestDigest,ready.observationDigest,ready.candidateDigest].every(digest) ||
      ready.beforeGeneration === ready.nextGeneration) denied('snapshot generation refused');
  if (!Array.isArray(ready.hashedUnion) || new Set(ready.hashedUnion).size !== ready.hashedUnion.length ||
      !ready.hashedUnion.every(name => typeof name === 'string' && HASHED.test(name))) denied('snapshot hashed inventory refused');
  const inventories = [];
  for (const [generation, rows] of [[ready.beforeGeneration, ready.baseline], [ready.nextGeneration, ready.candidate]]) {
    if (!Array.isArray(rows) || rows.length < DOCUMENTS.length || rows.length > 4096) denied('snapshot inventory refused');
    const entries = new Map();
    for (const row of rows) {
      if (!row || !['status','dashboard'].includes(row.root) || typeof row.dest !== 'string' ||
          row.dest.length > 512 || !row.dest.split('/').every(part => PART.test(part) && part !== '.' && part !== '..') ||
          !digest(row.sha256)) denied('snapshot inventory refused');
      const key = row.root + '/' + row.dest;
      if (entries.has(key)) denied('snapshot duplicate inventory');
      entries.set(key,row.sha256);
    }
    for (const [root,dest] of DOCUMENTS) {
      if (!entries.has(root+'/'+dest)) denied('snapshot document missing from inventory');
    }
    if (fingerprint(rows) !== generation) denied('snapshot generation drift');
    const generationDir = path.join(managedRoot, 'generations', generation);
    const actual = new Set();
    function walk(dir, prefix) {
      if (!assertCanonical(dir).isDirectory()) denied('snapshot directory refused');
      for (const name of fs.readdirSync(dir)) {
        const file = path.join(dir,name);
        const stat = assertCanonical(file);
        const key = prefix ? prefix+'/'+name : name;
        if (stat.isDirectory()) {
          if (!['status','dashboard'].includes(key) && !key.startsWith('status/') && !key.startsWith('dashboard/')) denied('snapshot unlisted directory');
          if (![...entries.keys()].some(item=>item.startsWith(key+'/'))) denied('snapshot unlisted directory');
          walk(file,key);
        } else {
          if (!entries.has(key)) denied('snapshot unlisted file');
          if (sha256(readRegular(file)) !== entries.get(key)) denied('snapshot byte drift');
          if ((stat.mode & 0o777) !== 0o644) denied('snapshot mode is not nginx-readable');
          actual.add(key);
        }
      }
    }
    walk(generationDir,'');
    if (actual.size !== entries.size) denied('snapshot byte drift: inventory missing file');
    const names = [...entries.keys()].filter(key => key.startsWith('status/') && HASHED.test(key.slice(7))).map(key=>key.slice(7)).sort();
    if (JSON.stringify(names) !== JSON.stringify([...ready.hashedUnion].sort())) denied('snapshot hashed inventory mismatch');
    inventories.push(entries);
  }
  for (const name of ready.hashedUnion) {
    if (inventories[0].get('status/'+name) !== inventories[1].get('status/'+name)) denied('snapshot hashed asset conflict');
  }
  return ready;
}

// On the first migration the retained container still mounts the checkout.
// Once candidate bytes may have reached a browser, it cannot serve the
// new hashed assets without a checkout mutation. Use the verified union
// baseline instead, even if the original container remains available.
function selectWorkspaceInverse({retainedMountsManaged,candidateExposed,retainedAvailable,baselineVerified}={}) {
  if (![retainedMountsManaged,candidateExposed,retainedAvailable,baselineVerified].every(value=>typeof value==='boolean')) return 'refuse';
  if (retainedAvailable && (retainedMountsManaged || !candidateExposed)) return 'restore-retained-proxy';
  return baselineVerified ? 'recreate-managed-baseline' : 'refuse';
}

function writeCustodyPlan(options, built) {
  const plan = {
    productionChangeAuthorized: false,
    order: ['reobserve', 'verify-snapshots', 'verify-api', 'retain-proxy', 'start-candidate', 'verify-routes', 'inverse-or-restore'],
    note: 'Private custody only. Executing these commands is a separate owner decision.',
    beforeGeneration: built.beforeGeneration,
    nextGeneration: built.nextGeneration,
    candidateStatus: path.posix.join(options.managedRoot, 'generations', built.nextGeneration, 'status'),
    candidateDashboard: path.posix.join(options.managedRoot, 'generations', built.nextGeneration, 'dashboard'),
    inverseStatus: path.posix.join(options.managedRoot, 'generations', built.beforeGeneration, 'status'),
    inverseDashboard: path.posix.join(options.managedRoot, 'generations', built.beforeGeneration, 'dashboard'),
  };
  fs.writeFileSync(path.join(options.managedRoot, 'PLAN.json'), `${JSON.stringify(plan)}\n`, { mode: 0o600, flag: 'wx' });
}

function staticSwitchDecision({ apiVerified, snapshotsReady, observationFresh } = {}) {
  const ok = apiVerified === true && snapshotsReady === true && observationFresh === true;
  return Object.freeze({
    switchStatic: ok,
    productionChangeAuthorized: false,
    liveAttested: false,
    reason: ok ? 'FIXTURE_SWITCH_ONLY' : 'STATIC_SWITCH_REFUSED',
  });
}

function removalAllowed({ role, candidateVerified } = {}) {
  if (role === 'failed-candidate' || role === 'candidate-after-inverse' || role === 'fixture-owned-cleanup') return true;
  if (role === 'retained' && candidateVerified === true) return false;
  return false;
}

function executeProductionCutover() {
  throw new Error('production change is not authorized');
}

function normalizeObservedProxy(inspect) {
  const row = Array.isArray(inspect) ? inspect[0] : inspect;
  if (!row || (row.Name !== '/dev-proxy' && row.Name !== 'dev-proxy')) denied('canonical proxy identity refused');
  if (!/^[a-f0-9]{64}$/.test(row.Id)) denied('canonical proxy identity refused');
  const imageName = row.Config && row.Config.Image;
  const image = /^(?:[^\s@]+@)?sha256:[a-f0-9]{64}$/.test(imageName) ? imageName : null;
  if (!image || !Array.isArray(row.Mounts)) denied('canonical proxy identity refused');
  const volumes = row.Mounts.map((mount) => {
    if (!mount || mount.Type !== 'bind' || (mount.BindOptions && mount.BindOptions.CreateHostPath === true)) denied('mount refused');
    return {
      type: 'bind', source: mount.Source, target: mount.Destination,
      read_only: mount.RW === false, bind: { create_host_path: false },
    };
  });
  const networks = row.NetworkSettings && row.NetworkSettings.Networks ? Object.keys(row.NetworkSettings.Networks).sort() : [];
  const bindings = row.HostConfig && row.HostConfig.PortBindings ? row.HostConfig.PortBindings : {};
  const ports = Object.entries(bindings).flatMap(([containerPort, hosts]) => (hosts || []).map((host) => `${host.HostIp}:${host.HostPort}:${containerPort.replace('/tcp', '')}`)).sort();
  const currentProxy = {
    image,
    container_name: 'dev-proxy',
    ports,
    networks,
    restart: row.HostConfig && row.HostConfig.RestartPolicy ? row.HostConfig.RestartPolicy.Name : '',
    volumes,
    security: {
      privileged: row.HostConfig ? row.HostConfig.Privileged === true : true,
      readonlyRootfs: row.HostConfig ? row.HostConfig.ReadonlyRootfs === true : false,
      capDrop: row.HostConfig && Array.isArray(row.HostConfig.CapDrop) ? row.HostConfig.CapDrop.slice() : [],
      user: row.Config && row.Config.User ? row.Config.User : '',
    },
  };
  if (currentProxy.security.privileged) denied('privileged proxy refused');
  const serialized = JSON.stringify(currentProxy);
  if (row.Config && Array.isArray(row.Config.Env) && row.Config.Env.some((item) => serialized.includes(String(item)))) denied('secret rendered');
  return { containerId: row.Id, currentProxy, productionChangeAuthorized: false, liveAttested: false };
}

function nginxConf(broken) {
  if (broken) {
    return 'events { worker_connections 64; }\nhttp { server { listen 8080; location / { return 500; } } }\n';
  }
  return `events { worker_connections 64; }
http {
  include /etc/nginx/mime.types;
  default_type text/plain;
  server {
    listen 8080;
    absolute_redirect off;
    location = / { root /usr/share/nginx/html/status; try_files /index.html =404; }
    location = /login { root /usr/share/nginx/html/status; try_files /login.html =404; }
    location = /status { root /usr/share/nginx/html/status; try_files /status.html =404; }
    location = /health { root /usr/share/nginx/html/status; try_files /health.html =404; }
    location = /reports { root /usr/share/nginx/html/status; try_files /reports.html =404; }
    location = /dashboard/ { root /usr/share/nginx/html; try_files /dashboard/index.html =404; }
    location ^~ /status/ { alias /usr/share/nginx/html/status/; }
    location ^~ /assets/ { alias /usr/share/nginx/html/status/assets/; }
    location ^~ /dashboard/ { alias /usr/share/nginx/html/dashboard/; }
  }
}
`;
}

function fixtureDocker(tag, live, args) {
  for (const token of args) {
    if (LIVE_NAMES.has(token) || live.includes(token)) denied('live runtime argument refused');
  }
  if (args.includes('-p') || args.includes('--publish') || args.includes('-P')) denied('published port refused');
  const result = spawnSync('docker', args, { encoding: 'utf8', timeout: 30000 });
  if (result.status !== 0) denied(`fixture docker failed: ${(result.stderr || '').slice(-300)}`);
  return (result.stdout || '').trim();
}

function inspectId(name) {
  const result = spawnSync('docker', ['inspect', '-f', '{{.Id}}', name], { encoding: 'utf8', timeout: 10000 });
  if (result.status !== 0) return null;
  const id = (result.stdout || '').trim();
  return /^[a-f0-9]{64}$/.test(id) ? id : null;
}

function fetchUrl(name, urlPath) {
  let last = { ok: false, body: '' };
  for (let attempt = 0; attempt < 15; attempt += 1) {
    const result = spawnSync('docker', ['exec', name, 'wget', '-qO-', '-T', '3', `http://127.0.0.1:8080${urlPath}`], { encoding: 'utf8', timeout: 10000 });
    last = { ok: result.status === 0, body: result.stdout || '' };
    if (last.ok || /server returned error/.test(result.stderr || '')) return last;
    spawnSync('sleep', ['0.2']);
  }
  return last;
}

function runningCount(tag) {
  const result = spawnSync('docker', ['ps', '-q', '--filter', `name=${tag}`], { encoding: 'utf8', timeout: 10000 });
  return (result.stdout || '').split('\n').filter(Boolean).length;
}

function page(marker, asset) {
  return `<!doctype html><title>${marker}</title><link rel="stylesheet" href="${asset}"><img src="/status/assets/logo.svg">`;
}

function writePages(root, marker, asset) {
  fs.mkdirSync(path.join(root, 'status', 'assets'), { recursive: true, mode: 0o755 });
  fs.mkdirSync(path.join(root, 'dashboard'), { recursive: true, mode: 0o755 });
  const docs = {
    'status/index.html': page(`${marker}-index`, asset),
    'status/login.html': page(`${marker}-login`, asset),
    'status/status.html': page(`${marker}-status`, asset),
    'status/health.html': page(`${marker}-health`, asset),
    'status/reports.html': page(`${marker}-reports`, asset),
    'dashboard/index.html': page(`${marker}-dashboard`, asset),
  };
  for (const [rel, body] of Object.entries(docs)) fs.writeFileSync(path.join(root, rel), body);
  fs.writeFileSync(path.join(root, 'status', 'assets', 'logo.svg'), 'svg-logo');
}

function rehearseDisposableCutover({ scenario = 'roundtrip', image } = {}) {
  const started = Date.now();
  const tag = `v234fx${process.pid}${crypto.randomBytes(3).toString('hex')}`;
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `${tag}-`)));
  const names = { proxy: `${tag}-proxy`, retained: `${tag}-retained`, candidate: `${tag}-candidate` };
  const network = `${tag}-net`;
  const octet = 16 + (crypto.randomBytes(1)[0] % 200);
  const subnet = `172.31.${octet}.0/24`;
  const ip = `172.31.${octet}.10`;
  const live = [inspectId('dev-proxy'), inspectId('dev-proxy-config-api')].filter(Boolean);
  const fixtureImage = image || process.env.DEVPROXY_V234_FIXTURE_IMAGE || 'nginx:1.26.3-alpine';
  let createdNetwork = false;
  const report = { scenario, productionChangeAuthorized: false, liveAttested: false };
  try {
    const owner = path.join(root, 'checkout');
    const managed = path.join(root, 'managed');
    const api = path.join(root, 'api');
    const packaged = path.join(root, 'package');
    fs.mkdirSync(path.join(owner, 'status'), { recursive: true });
    fs.mkdirSync(path.join(owner, 'dashboard', 'public'), { recursive: true });
    fs.mkdirSync(api, { mode: 0o700 });
    fs.mkdirSync(managed, { mode: 0o700 });
    fs.chmodSync(managed, 0o700);
    writePages(path.join(owner, 'baseline-layout'), 'baseline', '/status/common.v225-aaaaaaaaaaaa.css');
    writePages(packaged, 'candidate', '/status/common.v230-bbbbbbbbbbbb.css');
    fs.mkdirSync(path.join(owner, 'status', 'assets'), { recursive: true });
    fs.cpSync(path.join(owner, 'baseline-layout', 'status'), path.join(owner, 'status'), { recursive: true });
    fs.cpSync(path.join(owner, 'baseline-layout', 'dashboard'), path.join(owner, 'dashboard', 'public'), { recursive: true });
    fs.writeFileSync(path.join(owner, 'status', 'common.v225-aaaaaaaaaaaa.css'), 'asset-old');
    fs.writeFileSync(path.join(packaged, 'status', 'common.v230-bbbbbbbbbbbb.css'), 'asset-new');
    fs.writeFileSync(path.join(owner, 'status', 'secret.env'), 'do-not-copy');
    fs.writeFileSync(path.join(owner, 'status', 'status.html.backup.broken'), 'do-not-copy');
    const nginxFile = path.join(root, 'nginx.conf');
    fs.writeFileSync(nginxFile, nginxConf(false));
    const bind = (source, target, readOnly = true) => ({ type: 'bind', source, target, read_only: readOnly, bind: { create_host_path: false } });
    const currentProxy = {
      image: 'example/proxy@sha256:' + 'e'.repeat(64),
      container_name: 'dev-proxy',
      ports: [`${ip}:8080:80`],
      networks: [network],
      restart: 'unless-stopped',
      volumes: [
        bind(path.join(owner, 'status'), '/usr/share/nginx/html/status'),
        bind(path.join(owner, 'dashboard', 'public'), '/usr/share/nginx/html/dashboard'),
        bind(nginxFile, '/etc/nginx/nginx.conf'),
      ],
    };
    const baselineDirs = { status: path.join(owner, 'status'), dashboard: path.join(owner, 'dashboard', 'public') };
    const candidateDirs = { status: path.join(packaged, 'status'), dashboard: path.join(packaged, 'dashboard') };
    const described = readSnapshotPlan({
      baselineDirs, candidateDirs, managedRoot: managed, ownerCheckout: owner, apiSource: api, currentProxy,
      observedContainerId: 'a'.repeat(64), manifestDigest: 'b'.repeat(64),
    });
    if (scenario === 'stale-observation') {
      fs.writeFileSync(path.join(owner, 'status', 'index.html'), `${fs.readFileSync(path.join(owner, 'status', 'index.html'), 'utf8')}<!--drift-->`);
      try {
        prepareManagedSnapshots({
          baselineDirs, candidateDirs, managedRoot: managed, ownerCheckout: owner, apiSource: api, currentProxy,
          observedContainerId: 'a'.repeat(64), manifestDigest: 'b'.repeat(64),
          expectedObservationDigest: described.observationDigest, expectedCandidateDigest: described.candidateDigest,
        });
        denied('stale observation was accepted');
      } catch (error) {
        if (!/stale baseline observation/.test(error.message)) throw error;
      }
      report.staleRefused = true;
      report.dockerUsed = false;
      return report;
    }
    prepareManagedSnapshots({
      baselineDirs, candidateDirs, managedRoot: managed, ownerCheckout: owner, apiSource: api, currentProxy,
      observedContainerId: 'a'.repeat(64), manifestDigest: 'b'.repeat(64),
      expectedObservationDigest: described.observationDigest, expectedCandidateDigest: described.candidateDigest,
    });
    const ready = verifyManagedSnapshots(managed);
    if (fs.existsSync(path.join(managed, 'generations', ready.beforeGeneration, 'status', 'secret.env'))) denied('unlisted file was copied');
    if (scenario === 'missing-snapshot') {
      fs.rmSync(path.join(managed, 'generations', ready.nextGeneration, 'status', 'index.html'));
      let refused = false;
      try { verifyManagedSnapshots(managed); } catch (error) { refused = /snapshot byte drift|ENOENT|snapshot file refused/.test(error.message); }
      if (!refused) denied('missing snapshot was accepted');
      report.missingRefused = true;
      report.dockerUsed = false;
      return report;
    }
    if (scenario === 'corrupt-snapshot') {
      const target = path.join(managed, 'generations', ready.nextGeneration, 'status', 'index.html');
      fs.writeFileSync(target, Buffer.from('corrupt'));
      let refused = false;
      try { verifyManagedSnapshots(managed); } catch (error) { refused = /snapshot byte drift/.test(error.message); }
      if (!refused) denied('corrupt snapshot was accepted');
      report.corruptRefused = true;
      report.dockerUsed = false;
      return report;
    }
    const decision = staticSwitchDecision({
      apiVerified: scenario !== 'api-unverified', snapshotsReady: true, observationFresh: true,
    });
    if (!decision.switchStatic) {
      if (scenario !== 'api-unverified') denied('static switch refused without an API failure');
      report.staticSwitchBlocked = true;
      report.dockerUsed = false;
      return report;
    }
    fixtureDocker(tag, live, ['network', 'create', '--subnet', subnet, network]);
    createdNetwork = true;
    const confA = path.join(root, 'nginx-a.conf');
    fs.writeFileSync(confA, nginxConf(false));
    const mounts = (generation, conf) => ([
      '--mount', `type=bind,source=${conf},target=/etc/nginx/nginx.conf,readonly`,
      '--mount', `type=bind,source=${path.join(managed, 'generations', generation, 'status')},target=/usr/share/nginx/html/status,readonly`,
      '--mount', `type=bind,source=${path.join(managed, 'generations', generation, 'dashboard')},target=/usr/share/nginx/html/dashboard,readonly`,
    ]);
    const start = (generation, conf) => fixtureDocker(tag, live, ['run', '-d', '--name', names.proxy, '--network', network, '--ip', ip, ...mounts(generation, conf), fixtureImage]);
    const firstMigration = scenario === 'first-migration';
    if (firstMigration) {
      fixtureDocker(tag, live, ['run','-d','--name',names.proxy,'--network',network,'--ip',ip,
        '--mount',`type=bind,source=${confA},target=/etc/nginx/nginx.conf,readonly`,
        '--mount',`type=bind,source=${baselineDirs.status},target=/usr/share/nginx/html/status,readonly`,
        '--mount',`type=bind,source=${baselineDirs.dashboard},target=/usr/share/nginx/html/dashboard,readonly`,fixtureImage]);
      const observedMounts = JSON.parse(fixtureDocker(tag,live,['inspect','-f','{{json .Mounts}}',names.proxy]));
      report.originalCheckoutMounts = observedMounts.some(m=>m.Source===baselineDirs.status&&m.Destination==='/usr/share/nginx/html/status') &&
        observedMounts.some(m=>m.Source===baselineDirs.dashboard&&m.Destination==='/usr/share/nginx/html/dashboard');
      report.originalLackedNewAsset = !fetchUrl(names.proxy,'/status/common.v230-bbbbbbbbbbbb.css').ok;
      if (!report.originalCheckoutMounts || !report.originalLackedNewAsset) denied('first migration fixture identity mismatch');
    } else start(ready.beforeGeneration, confA);
    const retainedId = inspectId(names.proxy);
    const expectDocs = (marker) => {
      const paths = [['/', 'index'], ['/login', 'login'], ['/status', 'status'], ['/health', 'health'], ['/reports', 'reports'], ['/dashboard/', 'dashboard']];
      for (const [urlPath, name] of paths) {
        const response = fetchUrl(names.proxy, urlPath);
        if (!response.ok || !response.body.includes(`${marker}-${name}`)) denied(`document ${name} was not ${marker}`);
      }
    };
    expectDocs('baseline');
    if (runningCount(tag) !== 1) denied('more than one fixture instance');
    report.unqualifiedRemovalRefused = removalAllowed({ role: 'retained', candidateVerified: false }) === false;
    if (report.unqualifiedRemovalRefused !== true) denied('unqualified runtime was removable');
    if (scenario === 'gap-recover' || scenario === 'health-fail' || scenario === 'roundtrip' || scenario === 'recreate-from-spec' || firstMigration) {
      fixtureDocker(tag, live, ['stop', names.proxy]);
      fixtureDocker(tag, live, ['rename', names.proxy, names.retained]);
      fixtureDocker(tag, live, ['network', 'disconnect', network, names.retained]);
      if (scenario === 'gap-recover') {
        fixtureDocker(tag, live, ['network', 'connect', '--ip', ip, network, names.retained]);
        fixtureDocker(tag, live, ['rename', names.retained, names.proxy]);
        fixtureDocker(tag, live, ['start', names.proxy]);
        if (inspectId(names.proxy) !== retainedId) denied('gap recovery changed the proxy id');
        expectDocs('baseline');
        report.gapRecovered = true;
        report.retainedProxyId = retainedId;
        return report;
      }
      const broken = scenario === 'health-fail';
      const confB = path.join(root, 'nginx-b.conf');
      fs.writeFileSync(confB, nginxConf(broken));
      start(ready.nextGeneration, confB);
      const candidateId = inspectId(names.proxy);
      if (candidateId === retainedId) denied('candidate reused the retained id');
      const healthy = fetchUrl(names.proxy, '/').ok && fetchUrl(names.proxy, '/').body.includes('candidate-index');
      if (broken) {
        if (healthy) denied('broken candidate passed route verification');
        if (!removalAllowed({ role: 'failed-candidate' })) denied('failed candidate could not be removed');
        fixtureDocker(tag, live, ['rm', '-f', names.proxy]);
        fixtureDocker(tag, live, ['network', 'connect', '--ip', ip, network, names.retained]);
        fixtureDocker(tag, live, ['rename', names.retained, names.proxy]);
        fixtureDocker(tag, live, ['start', names.proxy]);
        if (inspectId(names.proxy) !== retainedId) denied('failed candidate recovery changed the proxy id');
        expectDocs('baseline');
        report.failedCandidateRecovered = true;
        report.retainedProxyId = retainedId;
        return report;
      }
      expectDocs('candidate');
      const oldAsset = fetchUrl(names.proxy, '/status/common.v225-aaaaaaaaaaaa.css');
      const newAsset = fetchUrl(names.proxy, '/status/common.v230-bbbbbbbbbbbb.css');
      if (oldAsset.body !== 'asset-old' || newAsset.body !== 'asset-new') denied('open-tab assets missing on the candidate');
      if (runningCount(tag) !== 1) denied('candidate was not the only instance');
      if (scenario === 'recreate-from-spec' || firstMigration) {
        if (firstMigration && selectWorkspaceInverse({retainedMountsManaged:false,candidateExposed:true,retainedAvailable:true,baselineVerified:true})!=='recreate-managed-baseline') denied('first migration inverse selection failed');
        if (!removalAllowed({ role: 'candidate-after-inverse' })) denied('verified candidate could not be replaced');
        fixtureDocker(tag, live, ['rm', '-f', names.proxy]);
        start(ready.beforeGeneration, confA);
        const recreated = inspectId(names.proxy);
        if (recreated === retainedId || recreated === candidateId) denied('spec inverse reused an old id');
        expectDocs('baseline');
        if (fetchUrl(names.proxy, '/status/common.v230-bbbbbbbbbbbb.css').body !== 'asset-new') denied('recreated inverse lost the new asset');
        if (firstMigration) {
          report.rollbackAssetUnionVerified = fetchUrl(names.proxy,'/status/common.v225-aaaaaaaaaaaa.css').body === 'asset-old' &&
            fetchUrl(names.proxy,'/status/common.v230-bbbbbbbbbbbb.css').body === 'asset-new';
          report.ownerCheckoutUnchanged = !fs.existsSync(path.join(baselineDirs.status,'common.v230-bbbbbbbbbbbb.css')) &&
            fs.readFileSync(path.join(baselineDirs.status,'index.html'),'utf8').includes('baseline-index');
          if (!report.rollbackAssetUnionVerified || !report.ownerCheckoutUnchanged) denied('first migration inverse failed');
        }
        report.recreatedFromSpec = true;
        report.recreatedProxyId = recreated;
        report.retainedProxyId = retainedId;
        return report;
      }
      fixtureDocker(tag, live, ['rm', '-f', names.proxy]);
      fixtureDocker(tag, live, ['network', 'connect', '--ip', ip, network, names.retained]);
      fixtureDocker(tag, live, ['rename', names.retained, names.proxy]);
      fixtureDocker(tag, live, ['start', names.proxy]);
      if (inspectId(names.proxy) !== retainedId) denied('inverse did not restore the retained proxy id');
      expectDocs('baseline');
      if (fetchUrl(names.proxy, '/status/common.v230-bbbbbbbbbbbb.css').body !== 'asset-new') denied('rollback lost the new hashed asset');
      if (fetchUrl(names.proxy, '/status/common.v225-aaaaaaaaaaaa.css').body !== 'asset-old') denied('rollback lost the old hashed asset');
      const ports = fixtureDocker(tag, live, ['inspect', '-f', '{{json .HostConfig.PortBindings}}', names.proxy]);
      if (ports !== '{}' && ports !== 'null') denied('fixture published a host port');
      report.roundTrip = true;
      report.retainedProxyId = retainedId;
      report.candidateProxyId = candidateId;
      report.elapsedMs = Date.now() - started;
      return report;
    }
    denied('unknown scenario');
  } finally {
    for (const name of Object.values(names)) {
      if (name.startsWith(tag)) spawnSync('docker', ['rm', '-f', name], { encoding: 'utf8', timeout: 20000 });
    }
    if (createdNetwork) spawnSync('docker', ['network', 'rm', network], { encoding: 'utf8', timeout: 20000 });
    const after = [inspectId('dev-proxy'), inspectId('dev-proxy-config-api')].filter(Boolean);
    fs.rmSync(root, { recursive: true, force: true });
    if (live.join() !== after.join()) denied('live runtime identity changed');
  }
}

module.exports = Object.freeze({
  DOCUMENTS, normalizeObservedProxy, readSnapshotPlan, prepareManagedSnapshots, verifyManagedSnapshots,
  staticSwitchDecision, removalAllowed, executeProductionCutover, rehearseDisposableCutover, selectWorkspaceInverse,
});
