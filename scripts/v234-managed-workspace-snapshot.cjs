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
const { buildManifest, stagePackage, bindImmediatePreimage } = require('./v224-release-package.cjs');
const { assessNestedBindTargets } = require('../utils/v226-readonly-bind-topology.cjs');
const { routingDecision } = require('./v225-managed-recreate.cjs');

const DOCUMENTS = Object.freeze([
  ['status', 'index.html'],
  ['status', 'login.html'],
  ['status', 'status.html'],
  ['status', 'health.html'],
  ['status', 'reports.html'],
  ['dashboard', 'index.html'],
]);
const HASHED = /^(?:common|monitoring-settings|notification-rules)\.v[0-9]+-[0-9a-f]{12}\.(?:css|js)$/;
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
    const readyBytes = Buffer.from(`${JSON.stringify(ready)}\n`);
    fs.writeFileSync(readyFile, readyBytes, { mode: 0o600, flag: 'wx' });
    const readySha256 = sha256(readyBytes);
    let planWrite = null;
    if (options.writePlan === true) {
      planWrite = writeCustodyPlan(options, { ...first, readySha256 });
    }
    return {
      ...ready,
      readySha256,
      bindingDigest: first.plan.bindingDigest,
      plan: first.plan,
      ...(planWrite ? { planSha256: planWrite.planSha256, packetSha256: planWrite.packetSha256 || null } : {}),
    };
  } catch (error) {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(path.join(options.managedRoot, 'READY.json'), { force: true });
    fs.rmSync(path.join(options.managedRoot, 'PLAN.json'), { force: true });
    throw error;
  }
}

function verifyManagedSnapshots(managedRoot, expectedReadySha256, expectedBindings) {
  const rootStat = assertCanonical(managedRoot);
  if (!rootStat.isDirectory() || (rootStat.mode & 0o777) !== 0o700 ||
      rootStat.uid !== process.getuid()) denied('snapshot custody refused');
  const readyFile = path.join(managedRoot, 'READY.json');
  const bytes = readRegular(readyFile);
  const actualReadySha256 = sha256(bytes);
  if (expectedReadySha256 !== undefined && actualReadySha256 !== expectedReadySha256) denied('snapshot receipt drift');
  const ready = JSON.parse(bytes.toString('utf8'));
  const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
  if (!ready || ready.productionChangeAuthorized !== false || ready.liveAttested !== false ||
      ![ready.beforeGeneration,ready.nextGeneration,ready.manifestDigest,ready.observationDigest,ready.candidateDigest].every(digest) ||
      ready.beforeGeneration === ready.nextGeneration) denied('snapshot generation refused');
  if (expectedBindings !== undefined) {
    if (!expectedBindings || typeof expectedBindings !== 'object' || Array.isArray(expectedBindings)) denied('snapshot binding pin refused');
    if (!digest(expectedReadySha256)) denied('snapshot receipt pin required');
    for (const key of ['beforeGeneration', 'nextGeneration', 'manifestDigest', 'observationDigest', 'candidateDigest']) {
      if (expectedBindings[key] !== undefined && ready[key] !== expectedBindings[key]) denied(`snapshot ${key} pin mismatch`);
    }
    const planFile = path.join(managedRoot, 'PLAN.json');
    let planBytes;
    try {
      planBytes = readRegular(planFile);
    } catch {
      denied('snapshot custody plan missing');
    }
    const actualPlanSha256 = sha256(planBytes);
    if (expectedBindings.planSha256 !== undefined && actualPlanSha256 !== expectedBindings.planSha256) denied('snapshot plan drift');
    const plan = JSON.parse(planBytes.toString('utf8'));
    if (!plan || plan.productionChangeAuthorized !== false ||
        plan.beforeGeneration !== ready.beforeGeneration || plan.nextGeneration !== ready.nextGeneration) denied('snapshot plan refused');
    if (plan.readySha256 !== undefined && plan.readySha256 !== actualReadySha256) denied('snapshot plan ready binding mismatch');
    if (plan.manifestDigest !== undefined && plan.manifestDigest !== ready.manifestDigest) denied('snapshot plan manifest binding mismatch');
    if (expectedBindings.bindingDigest !== undefined && plan.bindingDigest !== expectedBindings.bindingDigest) denied('snapshot plan bindingDigest mismatch');
    if (expectedBindings.packetSha256 !== undefined && plan.packetSha256 !== expectedBindings.packetSha256) denied('snapshot packet sha256 mismatch');
  }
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

function shellQuote(arg) {
  const s = String(arg);
  return /^[A-Za-z0-9._/:=@+-]+$/.test(s) ? s : `'${s.replace(/'/g, "'\\''")}'`;
}

function cmdEntry(id, phase, argv, extras = {}) {
  return { id, phase, command: argv.slice(), shell: argv.map(shellQuote).join(' '), ...extras };
}

// No Docker side effects. Resolve only an independently observed candidate.
function resolveCandidateOperatorStep(step,evidence) {
  const identity=step && step.candidateIdentity;
  const validId=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
  if (!identity || !evidence || !validId(identity.retainedId) ||
      !validId(evidence.candidateId) || evidence.candidateId===identity.retainedId ||
      evidence.retainedId!==identity.retainedId || evidence.retainedPresent!==true ||
      evidence.canonicalId!==evidence.candidateId || evidence.journalConfirmed!==true ||
      (step.requiresUnstarted && evidence.candidateNeverStarted!==true) ||
      !Array.isArray(step.command) || step.command.filter(arg=>arg==='@candidate-id').length!==1)
    denied('candidate identity refused');
  return step.command.map(arg=>arg==='@candidate-id'?evidence.candidateId:arg);
}
function candidateStep(id,phase,argv,identity,extras={}) {
  return cmdEntry(id,phase,argv,{...extras,candidateIdentity:identity,shell:null,
    requires:'Resolve verified CID, canonical and retained identity and journal; never operate on canonical name. Skip only a proven uncreated candidate.'});
}
function mountExpectations(spec,overrides={}) {
  return (spec.volumes||[]).map(v=>({target:v.target,
    source:Object.hasOwn(overrides,v.target)?overrides[v.target]:v.source,readOnly:v.read_only===true}));
}
function sortPlainObject(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};
  const out = {};
  for (const key of Object.keys(obj).sort()) out[key] = obj[key];
  return out;
}

function assertNoEnvSecrets(row, serialized) {
  const SAFE_NONSECRET_KEYS = new Set([
    'PATH', 'NODE_ENV', 'NODE_VERSION', 'YARN_VERSION',
    'NGINX_VERSION', 'PKG_RELEASE', 'NJS_VERSION', 'NJS_RELEASE',
    'DEVPROXY_DENY_INLINE_DOCKER', 'DEVPROXY_ALLOW_INLINE_DOCKER',
    'DEVPROXY_ACTIVATION_SPOOL_DIR', 'DEVPROXY_ACTIVATION_SECRET_FILE',
  ]);
  const envItems = row && row.Config && Array.isArray(row.Config.Env) ? row.Config.Env : [];
  for (const item of envItems) {
    const raw = String(item);
    const eq = raw.indexOf('=');
    const key = eq === -1 ? raw : raw.slice(0, eq);
    const val = eq === -1 ? '' : raw.slice(eq + 1);
    if (serialized.includes(raw)) denied('secret rendered');
    if (val && !SAFE_NONSECRET_KEYS.has(key) && val.length >= 4 && serialized.includes(val)) denied('secret rendered');
  }
}

function extractNetworkDetails(row) {
  const netMap = row.NetworkSettings && row.NetworkSettings.Networks ? row.NetworkSettings.Networks : {};
  const networks = Object.keys(netMap).sort();
  const networkSettings = {};
  for (const net of networks) {
    const entry = netMap[net] || {};
    networkSettings[net] = {
      ipAddress: typeof entry.IPAddress === 'string' ? entry.IPAddress : '',
      aliases: Array.isArray(entry.Aliases) ? entry.Aliases.slice() : [],
      ipamConfig: entry.IPAMConfig || null,
    };
  }
  return { networks, networkSettings };
}

function normalizeObservedProxy(inspect, { canonicalName = 'dev-proxy' } = {}) {
  const row = Array.isArray(inspect) ? inspect[0] : inspect;
  if (!row || (row.Name !== `/${canonicalName}` && row.Name !== canonicalName)) denied('canonical proxy identity refused');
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
  const { networks, networkSettings } = extractNetworkDetails(row);
  const bindings = row.HostConfig && row.HostConfig.PortBindings ? row.HostConfig.PortBindings : {};
  const ports = Object.entries(bindings).flatMap(([containerPort, hosts]) => (hosts || []).map((host) => `${host.HostIp}:${host.HostPort}:${containerPort.replace('/tcp', '')}`)).sort();
  const currentProxy = {
    image,
    container_name: canonicalName,
    entrypoint: row.Config && Array.isArray(row.Config.Entrypoint) ? row.Config.Entrypoint.slice() : [],
    cmd: row.Config && Array.isArray(row.Config.Cmd) ? row.Config.Cmd.slice() : [],
    workingDir: row.Config && typeof row.Config.WorkingDir === 'string' ? row.Config.WorkingDir : '',
    exposedPorts: row.Config && row.Config.ExposedPorts && typeof row.Config.ExposedPorts === 'object' ? Object.keys(row.Config.ExposedPorts).sort() : [],
    labels: row.Config && row.Config.Labels && typeof row.Config.Labels === 'object' ? sortPlainObject(row.Config.Labels) : {},
    ports,
    networks,
    networkMode: row.HostConfig && typeof row.HostConfig.NetworkMode === 'string' ? row.HostConfig.NetworkMode : '',
    networkSettings,
    restart: row.HostConfig && row.HostConfig.RestartPolicy ? row.HostConfig.RestartPolicy.Name : '',
    restartMaximumRetryCount: row.HostConfig && row.HostConfig.RestartPolicy && Number.isInteger(row.HostConfig.RestartPolicy.MaximumRetryCount) ? row.HostConfig.RestartPolicy.MaximumRetryCount : 0,
    ipcMode: row.HostConfig && typeof row.HostConfig.IpcMode === 'string' ? row.HostConfig.IpcMode : '',
    cgroupnsMode: row.HostConfig && typeof row.HostConfig.CgroupnsMode === 'string' ? row.HostConfig.CgroupnsMode : '',
    logConfig: row.HostConfig && row.HostConfig.LogConfig && typeof row.HostConfig.LogConfig === 'object' ? { type: String(row.HostConfig.LogConfig.Type || ''), config: sortPlainObject(row.HostConfig.LogConfig.Config || {}) } : null,
    extraHosts: row.HostConfig && Array.isArray(row.HostConfig.ExtraHosts) ? row.HostConfig.ExtraHosts.slice() : [],
    dns: row.HostConfig && Array.isArray(row.HostConfig.Dns) ? row.HostConfig.Dns.slice() : [],
    tmpfs: row.HostConfig && row.HostConfig.Tmpfs && typeof row.HostConfig.Tmpfs === 'object' ? sortPlainObject(row.HostConfig.Tmpfs) : {},
    envKeys: (row.Config && Array.isArray(row.Config.Env) ? row.Config.Env : []).map((item) => String(item).split('=')[0]).filter(Boolean).sort(),
    volumes,
    security: {
      privileged: row.HostConfig ? row.HostConfig.Privileged === true : true,
      readonlyRootfs: row.HostConfig ? row.HostConfig.ReadonlyRootfs === true : false,
      capAdd: row.HostConfig && Array.isArray(row.HostConfig.CapAdd) ? row.HostConfig.CapAdd.slice() : [],
      capDrop: row.HostConfig && Array.isArray(row.HostConfig.CapDrop) ? row.HostConfig.CapDrop.slice() : [],
      securityOpt: row.HostConfig && Array.isArray(row.HostConfig.SecurityOpt) ? row.HostConfig.SecurityOpt.slice() : [],
      user: row.Config && row.Config.User ? row.Config.User : '',
    },
  };
  if (currentProxy.security.privileged) denied('privileged proxy refused');
  assertNoEnvSecrets(row, JSON.stringify(currentProxy));
  return { containerId: row.Id, currentProxy, productionChangeAuthorized: false, liveAttested: false };
}

function normalizeObservedApi(inspect, { canonicalName = 'dev-proxy-config-api', portPolicy = 'canonical-loopback' } = {}) {
  const row = Array.isArray(inspect) ? inspect[0] : inspect;
  if (!row || (row.Name !== `/${canonicalName}` && row.Name !== canonicalName)) denied('canonical api identity refused');
  if (!/^[a-f0-9]{64}$/.test(row.Id)) denied('canonical api identity refused');
  const imageName = row.Config && row.Config.Image;
  const image = /^(?:[^\s@]+@)?sha256:[a-f0-9]{64}$/.test(imageName) ? imageName : null;
  if (!image || !Array.isArray(row.Mounts)) denied('canonical api identity refused');
  const user = row.Config && typeof row.Config.User === 'string' ? row.Config.User : '';
  if (!/^[1-9][0-9]*:[1-9][0-9]*$/.test(user)) denied('api nonroot user required');
  const hc = row.HostConfig || {};
  if (hc.Privileged === true || hc.ReadonlyRootfs !== true) denied('api readonly rootfs required');
  if (!Array.isArray(hc.CapDrop) || !hc.CapDrop.includes('ALL')) denied('api cap-drop ALL required');
  if (!Array.isArray(hc.SecurityOpt) || !hc.SecurityOpt.includes('no-new-privileges:true')) denied('api no-new-privileges required');
  const volumes = row.Mounts.map((mount) => {
    if (!mount || mount.Type !== 'bind' || (mount.BindOptions && mount.BindOptions.CreateHostPath === true)) denied('api mount refused');
    return {
      type: 'bind', source: mount.Source, target: mount.Destination,
      read_only: mount.RW === false, bind: { create_host_path: false },
    };
  });
  const appMount = volumes.find((v) => v.target === '/app');
  if (!appMount || appMount.read_only !== true) denied('api /app readonly mount required');
  const bindings = hc.PortBindings || {};
  const ports = Object.entries(bindings).flatMap(([containerPort, hosts]) => (hosts || []).map((host) => {
    if (host.HostIp !== '127.0.0.1') denied('api port must bind loopback only');
    return `${host.HostIp}:${host.HostPort}:${containerPort.replace('/tcp', '')}`;
  })).sort();
  let publishedPorts = ports;
  if (portPolicy === 'canonical-loopback') {
    if (!ports.includes('127.0.0.1:3001:3001') || !ports.includes('127.0.0.1:3002:3002')) denied('api loopback ports required');
  } else if (portPolicy === 'fixture-ephemeral-loopback') {
    const forbidden = new Set(['3001', '3002', '8080', '443']);
    const byContainer = new Map();
    for (const spec of ports) {
      const [ip, host, container] = spec.split(':');
      if (ip !== '127.0.0.1' || forbidden.has(host)) denied('fixture ephemeral port refused');
      byContainer.set(container, spec);
    }
    if (!byContainer.has('3001') || !byContainer.has('3002')) denied('fixture container ports required');
    publishedPorts = ['127.0.0.1::3001', '127.0.0.1::3002'];
  } else denied('port policy refused');
  const { networks, networkSettings } = extractNetworkDetails(row);
  const currentApi = {
    image,
    container_name: canonicalName,
    user,
    entrypoint: row.Config && Array.isArray(row.Config.Entrypoint) ? row.Config.Entrypoint.slice() : [],
    cmd: row.Config && Array.isArray(row.Config.Cmd) ? row.Config.Cmd.slice() : [],
    workingDir: row.Config && typeof row.Config.WorkingDir === 'string' ? row.Config.WorkingDir : '',
    exposedPorts: row.Config && row.Config.ExposedPorts && typeof row.Config.ExposedPorts === 'object' ? Object.keys(row.Config.ExposedPorts).sort() : [],
    labels: row.Config && row.Config.Labels && typeof row.Config.Labels === 'object' ? sortPlainObject(row.Config.Labels) : {},
    ports: publishedPorts,
    observedPorts: ports,
    portPolicy,
    networks,
    networkMode: typeof hc.NetworkMode === 'string' ? hc.NetworkMode : '',
    networkSettings,
    restart: hc.RestartPolicy ? hc.RestartPolicy.Name : '',
    restartMaximumRetryCount: hc.RestartPolicy && Number.isInteger(hc.RestartPolicy.MaximumRetryCount) ? hc.RestartPolicy.MaximumRetryCount : 0,
    ipcMode: typeof hc.IpcMode === 'string' ? hc.IpcMode : '',
    cgroupnsMode: typeof hc.CgroupnsMode === 'string' ? hc.CgroupnsMode : '',
    logConfig: hc.LogConfig && typeof hc.LogConfig === 'object' ? { type: String(hc.LogConfig.Type || ''), config: sortPlainObject(hc.LogConfig.Config || {}) } : null,
    tmpfs: hc.Tmpfs && typeof hc.Tmpfs === 'object' ? sortPlainObject(hc.Tmpfs) : {},
    extraHosts: Array.isArray(hc.ExtraHosts) ? hc.ExtraHosts.slice() : [],
    dns: Array.isArray(hc.Dns) ? hc.Dns.slice() : [],
    envKeys: (row.Config && Array.isArray(row.Config.Env) ? row.Config.Env : []).map((item) => String(item).split('=')[0]).filter(Boolean).sort(),
    volumes,
    security: {
      privileged: false,
      readonlyRootfs: true,
      capAdd: Array.isArray(hc.CapAdd) ? hc.CapAdd.slice() : [],
      capDrop: hc.CapDrop.slice(),
      securityOpt: hc.SecurityOpt.slice(),
      user,
    },
  };
  assertNoEnvSecrets(row, JSON.stringify(currentApi));
  return { containerId: row.Id, currentApi, productionChangeAuthorized: false, liveAttested: false };
}

function compareApiClosures({ manifest, runningApiRoot } = {}) {
  if (!manifest || !Array.isArray(manifest.closure) || !Array.isArray(manifest.reviewedDocs)) denied('manifest closure invalid');
  assertCanonical(runningApiRoot);
  const compareSet = (rows) => {
    const differing = [];
    const missing = [];
    let matching = 0;
    for (const entry of rows) {
      if (!entry || typeof entry.path !== 'string' || !/^[a-f0-9]{64}$/.test(entry.sha256)) denied('manifest entry invalid');
      const parts = entry.path.split('/');
      if (parts.some((p) => !p || p === '.' || p === '..' || !PART.test(p))) denied('manifest path refused');
      const candidate = path.join(runningApiRoot, ...parts);
      if (!fs.existsSync(candidate)) {
        missing.push({ path: entry.path, packagedSha256: entry.sha256 });
        continue;
      }
      const runningSha256 = sha256(readRegular(candidate));
      if (runningSha256 === entry.sha256) matching += 1;
      else differing.push({ path: entry.path, runningSha256, packagedSha256: entry.sha256 });
    }
    return { matching, differing, missing };
  };
  const closureCmp = compareSet(manifest.closure);
  const docsCmp = compareSet(manifest.reviewedDocs);
  const replacementRequired = closureCmp.differing.length > 0 || closureCmp.missing.length > 0 || docsCmp.differing.length > 0 || docsCmp.missing.length > 0;
  return {
    closureTotal: manifest.closure.length,
    matchingClosureCount: closureCmp.matching,
    differingClosureFiles: closureCmp.differing,
    missingClosureFiles: closureCmp.missing,
    reviewedDocsTotal: manifest.reviewedDocs.length,
    matchingReviewedDocsCount: docsCmp.matching,
    differingReviewedDocs: docsCmp.differing,
    missingReviewedDocs: docsCmp.missing,
    replacementRequired,
    productionChangeAuthorized: false,
    liveAttested: false,
  };
}

function prepareApiRuntimeRoot({ stageApiSource, targetDir, manifest } = {}) {
  assertCanonical(stageApiSource);
  const targetStat = assertCanonical(targetDir);
  if (!targetStat.isDirectory() || (targetStat.mode & 0o777) !== 0o700) denied('api runtime target must be mode 0700');
  if (fs.readdirSync(targetDir).length !== 0) denied('api runtime target must be empty');
  if (!manifest || !Array.isArray(manifest.closure) || !Array.isArray(manifest.reviewedDocs)) denied('manifest required');
  let fileCount = 0;
  for (const entry of [...manifest.closure, ...manifest.reviewedDocs]) {
    const src = path.join(stageApiSource, entry.path);
    const bytes = readRegular(src);
    if (sha256(bytes) !== entry.sha256) denied(`staged api drift: ${entry.path}`);
    const dst = path.join(targetDir, entry.path);
    fs.mkdirSync(path.dirname(dst), { recursive: true, mode: 0o755 });
    fs.chmodSync(path.dirname(dst), 0o755);
    const fd = fs.openSync(dst, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_NOFOLLOW, 0o644);
    try {
      fs.writeFileSync(fd, bytes);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.chmodSync(dst, 0o644);
    fileCount += 1;
  }
  for (const relDir of ['.artifacts', '.artifacts/rc2-ipc', 'apps', 'overrides', 'build', 'build/sites-enabled']) {
    const d = path.join(targetDir, relDir);
    fs.mkdirSync(d, { recursive: true, mode: 0o755 });
    fs.chmodSync(d, 0o755);
  }
  for (const relFile of ['.env', '.artifacts/rc2-activation.secret']) {
    const targetFile = path.join(targetDir, relFile);
    const fFd = fs.openSync(targetFile, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_NOFOLLOW, 0o600);
    fs.closeSync(fFd);
    fs.chmodSync(targetFile, 0o600);
  }
  return { targetDir, fileCount, verifiedManifestDigest: manifest.digest || null, productionChangeAuthorized: false, liveAttested: false };
}

function buildContainerCreateArgs({ name, cidfile, spec, volumeOverrides = {}, envFile = null, preserveLabels = true, includeTmpfs = true }) {
  const args = ['create', '--name', name];
  if (cidfile) args.push('--cidfile', cidfile);
  const net = spec.networks && spec.networks[0];
  if (net) {
    args.push('--network', net);
    const netMeta = spec.networkSettings && spec.networkSettings[net];
    if (netMeta && Array.isArray(netMeta.aliases)) {
      for (const alias of netMeta.aliases) {
        if (alias && alias !== name) args.push('--network-alias', alias);
      }
    }
  }
  if (spec.security && spec.security.user) args.push('--user', spec.security.user);
  if (spec.security && spec.security.readonlyRootfs) args.push('--read-only');
  for (const cap of (spec.security && spec.security.capDrop) || []) args.push('--cap-drop', cap);
  for (const cap of (spec.security && spec.security.capAdd) || []) args.push('--cap-add', cap);
  for (const opt of (spec.security && spec.security.securityOpt) || []) args.push('--security-opt', opt);
  if (spec.ipcMode) args.push('--ipc', spec.ipcMode);
  if (spec.cgroupnsMode) args.push('--cgroupns', spec.cgroupnsMode);
  if (spec.restart) args.push('--restart', spec.restartMaximumRetryCount ? `${spec.restart}:${spec.restartMaximumRetryCount}` : spec.restart);
  if (spec.logConfig && spec.logConfig.type) args.push('--log-driver', spec.logConfig.type);
  if (includeTmpfs && spec.tmpfs) {
    for (const [target, opts] of Object.entries(spec.tmpfs)) args.push('--tmpfs', opts ? `${target}:${opts}` : target);
  }
  for (const port of spec.ports || []) args.push('-p', port);
  if (preserveLabels && spec.labels) {
    for (const [k, v] of Object.entries(spec.labels)) {
      if (k !== 'maintainer') args.push('--label', `${k}=${v}`);
    }
  }
  if (Array.isArray(spec.entrypoint) && spec.entrypoint.length > 0) args.push('--entrypoint', spec.entrypoint[0]);
  if (spec.workingDir) args.push('-w', spec.workingDir);
  if (envFile) args.push('--env-file', envFile);
  for (const v of spec.volumes || []) {
    const src = Object.hasOwn(volumeOverrides, v.target) ? volumeOverrides[v.target] : v.source;
    args.push('--mount', `type=bind,source=${src},target=${v.target}${v.read_only ? ',readonly' : ''}`);
  }
  args.push(spec.image, ...(Array.isArray(spec.entrypoint) ? spec.entrypoint.slice(1) : []), ...(spec.cmd || []));
  return args;
}

function closureProbeScript(rows) {
  const files = Array.isArray(rows) && rows.length
    ? rows.map((row) => row.path)
    : ['utils/proxyConfigAPI.js', 'utils/reports-read.cjs', 'utils/calliope-route-report-grounding.cjs', 'utils/rc2-local-calliope-evidence.cjs'];
  return `const fs=require("fs"),c=require("crypto");for(const f of ${JSON.stringify(files)})console.log(f,c.createHash("sha256").update(fs.readFileSync("/app/"+f)).digest("hex"));`;
}

function fixtureProxyProbe(subject, proxyId, paths) {
  const probe = {
    policy: 'fixture-ephemeral-loopback',
    via: 'proxy-exec',
    subject,
    paths,
    expectedStatus: 200,
  };
  if (proxyId) probe.proxyId = proxyId;
  return { expectedStatus: 200, probe };
}

function probeExtras(portPolicy, probe) {
  if (portPolicy !== 'fixture-ephemeral-loopback') return { expectedStatus: probe.expectedStatus };
  return {
    expectedStatus: probe.expectedStatus,
    probe: {
      policy: 'fixture-ephemeral-loopback', via: 'published-port',
      containerPort: probe.containerPort, path: probe.path, expectedStatus: probe.expectedStatus,
    },
  };
}

function executorIdentity() {
  const rel = 'scripts/v236-operator-packet-executor.cjs';
  return { path: rel, sha256: sha256(fs.readFileSync(path.join(__dirname, 'v236-operator-packet-executor.cjs'))) };
}

function buildPrivateOperatorPacket({
  observedProxy,
  observedApi = null,
  manifestDigest,
  sourceCommit = null,
  sourceTree = null,
  ready,
  readySha256,
  plan,
  managedRoot,
  proxyCidFile,
  proxyPreimageName,
  apiRuntimeRoot = null,
  apiEnvFile = null,
  apiCidFile = null,
  apiPreimageName = null,
  proxyBaselineCidFile = null,
  canonicalProxyName = 'dev-proxy',
  canonicalApiName = 'dev-proxy-config-api',
  historicalRetainedApiIds = [],
  loadedProxyApiSha256 = null,
  apiClosureComparison = null,
  loadedClosureRows = null,
  portPolicy = 'canonical-loopback',
  expectedRuntime = null,
} = {}) {
  if (!observedProxy || !observedProxy.currentProxy || !/^[a-f0-9]{64}$/.test(observedProxy.containerId)) denied('observed proxy required');
  if (!/^[a-f0-9]{64}$/.test(manifestDigest) || !/^[a-f0-9]{64}$/.test(readySha256)) denied('digest pin required');
  if (!ready || !plan || !managedRoot) denied('snapshot plan required');
  const proxySpec = observedProxy.currentProxy;
  const proxyNet = proxySpec.networks[0] || 'devproxy';
  const candidateStatus = path.posix.join(managedRoot, 'generations', ready.nextGeneration, 'status');
  const candidateDashboard = path.posix.join(managedRoot, 'generations', ready.nextGeneration, 'dashboard');
  const baselineStatus = path.posix.join(managedRoot, 'generations', ready.beforeGeneration, 'status');
  const baselineDashboard = path.posix.join(managedRoot, 'generations', ready.beforeGeneration, 'dashboard');
  const preimageStamp = proxyPreimageName || `dev-proxy-v235-preimage-${ready.nextGeneration.slice(0, 12)}`;
  const apiPreimage = apiPreimageName || `dev-proxy-config-api-v235-preimage-${ready.nextGeneration.slice(0, 12)}`;

  if (typeof proxyCidFile !== 'string' || !path.posix.isAbsolute(proxyCidFile)) denied('private proxy CID file required');
  const baselineCidFile = proxyBaselineCidFile || path.posix.join(path.posix.dirname(proxyCidFile), 'proxy-baseline.cid');
  if (!path.posix.isAbsolute(baselineCidFile) || baselineCidFile === proxyCidFile) denied('private baseline CID file required');
  const candidateMounts = mountExpectations(proxySpec, {
    '/usr/share/nginx/html/status': candidateStatus,
    '/usr/share/nginx/html/dashboard': candidateDashboard,
  });
  const baselineMounts = mountExpectations(proxySpec, {
    '/usr/share/nginx/html/status': baselineStatus,
    '/usr/share/nginx/html/dashboard': baselineDashboard,
  });
  const proxyIdentity = {
    role: 'candidate', kind: 'proxy', retainedId: observedProxy.containerId, retainedName: preimageStamp,
    canonicalName: canonicalProxyName, cidfile: proxyCidFile, createStepId: 'proxy-create-candidate',
    expectedImage: proxySpec.image, expectedMounts: candidateMounts, network: proxyNet,
  };
  const baselineIdentity = {
    ...proxyIdentity, role: 'baseline', cidfile: baselineCidFile,
    createStepId: 'proxy-post-exposure-create-managed-baseline', expectedMounts: baselineMounts,
  };
  const preflight = [
    cmdEntry('inspect-live-proxy', 'preflight', ['docker', 'inspect', observedProxy.containerId], {
      expectedId: observedProxy.containerId,
      expectedImage: proxySpec.image,
      expectedNetwork: proxyNet,
    }),
  ];
  const forward = [];
  const postExposureRollback = [];
  const preExposureRecovery = [];
  const apiOnlyRecovery = [];
  const disclosedDifferences = [
    {
      field: 'networkSettings.ipAddress',
      observed: {
        proxyIp: proxySpec.networkSettings?.[proxyNet]?.ipAddress || '',
        proxyIpamConfig: proxySpec.networkSettings?.[proxyNet]?.ipamConfig ?? null,
        apiIp: observedApi?.currentApi?.networkSettings?.[proxyNet]?.ipAddress || '',
        apiIpamConfig: observedApi?.currentApi?.networkSettings?.[proxyNet]?.ipamConfig ?? null,
      },
      disclosure: 'Both live containers have IPAMConfig=null (Docker dynamic bridge IP on devproxy). Replacement containers receive bridge-assigned IPs and preserve DNS aliases; dev-ngrok resolves dev-proxy by DNS, and proxy recreation after API cutover resolves the replacement API DNS name cleanly (with nginx -t && nginx -s reload if API IP changes while proxy is running).',
    },
    {
      field: 'labels.compose',
      observed: proxySpec.labels || {},
      disclosure: 'Replacement dev-proxy is created via explicit docker create (not legacy root docker-compose), preserving non-maintainer labels while avoiding unsafe Compose mounts.',
    },
  ];

  const apiNeeded = Boolean(apiClosureComparison && apiClosureComparison.replacementRequired);
  if (apiNeeded) {
    if (!observedApi || !observedApi.currentApi || !/^[a-f0-9]{64}$/.test(observedApi.containerId)) denied('observed api required');
    if (!apiRuntimeRoot || !apiEnvFile || !apiCidFile) denied('private api stage paths required');
    const apiSpec = observedApi.currentApi;
    const apiNet = apiSpec.networks[0] || proxyNet;
    const apiIdentity = {
      role: 'candidate', kind: 'api', retainedId: observedApi.containerId, retainedName: apiPreimage,
      canonicalName: canonicalApiName, cidfile: apiCidFile, createStepId: 'api-create-candidate',
      expectedImage: apiSpec.image, expectedMounts: mountExpectations(apiSpec, { '/app': apiRuntimeRoot }), network: apiNet,
      ...(expectedRuntime ? { expectedRuntime } : {}),
    };
    const beforeApiIp = apiSpec.networkSettings?.[apiNet]?.ipAddress || '';
    const immediateCheck = bindImmediatePreimage({
      manifestDigest,
      observedCurrent: {
        containerId: observedApi.containerId,
        imageId: apiSpec.image,
        sourceSha256: loadedProxyApiSha256 || '0'.repeat(64),
        ipAddress: apiSpec.networkSettings?.[apiNet]?.ipAddress || '127.0.0.1',
      },
      rollbackTarget: {
        containerId: observedApi.containerId,
        imageId: apiSpec.image,
        sourceSha256: loadedProxyApiSha256 || '0'.repeat(64),
        ipAddress: apiSpec.networkSettings?.[apiNet]?.ipAddress || '127.0.0.1',
      },
      historicalRetainedIds: historicalRetainedApiIds,
    });
    if (!immediateCheck.ok) denied('api immediate preimage binding refused');
    const intendedApiMounts = apiSpec.volumes.map((v) => ({
      Type: 'bind',
      Destination: v.target,
      RW: !v.read_only,
      Source: v.target === '/app' ? apiRuntimeRoot : v.source,
    }));
    const bindAssessment = assessNestedBindTargets(intendedApiMounts);
    if (!bindAssessment.ok) denied(`api nested bind assessment failed: ${bindAssessment.code} ${JSON.stringify(bindAssessment.issues)}`);
    preflight.push(
      cmdEntry('inspect-live-api', 'preflight', ['docker', 'inspect', observedApi.containerId], {
        expectedId: observedApi.containerId,
        expectedImage: apiSpec.image,
        expectedIpAddress: apiSpec.networkSettings?.[apiNet]?.ipAddress || '',
        historicalRefusedIds: historicalRetainedApiIds,
        immediatePreimageBindingDigest: immediateCheck.bindingDigest,
        nestedBindCode: bindAssessment.code,
      }),
      cmdEntry('verify-loaded-api-sha256', 'preflight', ['docker', 'exec', observedApi.containerId, 'node', '-e', 'const fs=require("fs"),c=require("crypto");process.stdout.write(c.createHash("sha256").update(fs.readFileSync("/app/utils/proxyConfigAPI.js")).digest("hex"))'], {
        expectedSha256: loadedProxyApiSha256,
      }),
    );
    const apiCreateArgs = buildContainerCreateArgs({
      name: canonicalApiName,
      cidfile: apiCidFile,
      spec: apiSpec,
      volumeOverrides: { '/app': apiRuntimeRoot },
      envFile: apiEnvFile,
      preserveLabels: true,
      includeTmpfs: true,
    });
    forward.push(
      cmdEntry('api-stop-immediate', 'api-forward', ['docker', 'stop', observedApi.containerId], { retainedIdentity: apiIdentity }),
      cmdEntry('api-rename-immediate', 'api-forward', ['docker', 'rename', observedApi.containerId, apiPreimage], { retainedIdentity: apiIdentity }),
      cmdEntry('api-disconnect-network', 'api-forward', ['docker', 'network', 'disconnect', apiNet, observedApi.containerId], { retainedIdentity: apiIdentity }),
      cmdEntry('api-create-candidate', 'api-forward', ['docker', ...apiCreateArgs], { cidfile: apiCidFile, candidateIdentity: apiIdentity }),
      candidateStep('api-inspect-before-start', 'api-forward', ['docker', 'inspect', '@candidate-id'], apiIdentity),
      candidateStep('api-start-candidate', 'api-forward', ['docker', 'start', '@candidate-id'], apiIdentity),
      cmdEntry('api-verify-loopback-admin-check', 'api-verify', ['curl', '-sS', '-o', '/dev/null', '-w', '%{http_code}', 'http://127.0.0.1:3001/admin/check'], probeExtras(portPolicy, { containerPort: 3001, path: '/admin/check', expectedStatus: 401 })),
      cmdEntry('api-verify-loopback-notifications', 'api-verify', ['curl', '-sS', '-o', '/dev/null', '-w', '%{http_code}', 'http://127.0.0.1:3002/devproxy/api/notifications/health'], probeExtras(portPolicy, { containerPort: 3002, path: '/devproxy/api/notifications/health', expectedStatus: 200 })),
      candidateStep('api-verify-loaded-closure', 'api-verify', ['docker', 'exec', '-u', apiSpec.user, '@candidate-id', 'node', '-e', closureProbeScript(loadedClosureRows)], apiIdentity),
      cmdEntry('api-routing-reload-proxy-if-ip-changed', 'api-verify', ['docker', 'exec', observedProxy.containerId, 'nginx', '-t'], {
        conditionalFollowup: ['docker', 'exec', observedProxy.containerId, 'nginx', '-s', 'reload'],
        condition: 'Only if replacement API IP differs from beforeApiIp (routingDecision).',
        beforeApiIp, ipSubject: 'candidate', candidateIdentity: apiIdentity,
      }),
    );
    if (portPolicy === 'fixture-ephemeral-loopback') {
      forward.push(cmdEntry('api-verify-proxy-route', 'api-verify', ['docker', 'exec', observedProxy.containerId, 'wget', '-qO-', '-T', '3', 'http://127.0.0.1:8080/devproxy/api/notifications/health'], {
        expectedStatus: 200,
        probe: {
          policy: 'fixture-ephemeral-loopback', via: 'proxy-exec', proxyId: observedProxy.containerId,
          paths: ['/devproxy/api/notifications/health'], expectedStatus: 200,
        },
      }));
    }
    const apiAliases = (apiSpec.networkSettings?.[apiNet]?.aliases || []).flatMap((alias) => ['--alias', alias]);
    const apiRollbackSteps = [
      candidateStep('api-inverse-disable-restart', 'api-inverse', ['docker', 'update', '--restart', 'no', '@candidate-id'], apiIdentity),
      candidateStep('api-inverse-stop-candidate', 'api-inverse', ['docker', 'stop', '@candidate-id'], apiIdentity),
      candidateStep('api-inverse-remove-candidate', 'api-inverse', ['docker', 'rm', '@candidate-id'], apiIdentity),
      cmdEntry('api-inverse-reconnect-retained', 'api-inverse', ['docker', 'network', 'connect', ...apiAliases, apiNet, observedApi.containerId], { retainedIdentity: apiIdentity, requires: 'Observe retained ID: skip if the exact connection is already restored; refuse if it is running but disconnected' }),
      cmdEntry('api-inverse-rename-retained', 'api-inverse', ['docker', 'rename', observedApi.containerId, canonicalApiName], { retainedIdentity: apiIdentity, requires: 'Observe retained ID name; canonical name must be free; skip only if already the exact retained ID' }),
      cmdEntry('api-inverse-start-retained', 'api-inverse', ['docker', 'start', observedApi.containerId], { retainedIdentity: apiIdentity }),
      cmdEntry('api-inverse-verify-loopback-admin-check', 'api-verify', ['curl', '-sS', '-o', '/dev/null', '-w', '%{http_code}', 'http://127.0.0.1:3001/admin/check'], probeExtras(portPolicy, { containerPort: 3001, path: '/admin/check', expectedStatus: 401 })),
    ];
    apiOnlyRecovery.push(
      ...apiRollbackSteps,
      cmdEntry('api-inverse-routing-reload-proxy-if-ip-changed', 'api-verify', ['docker', 'exec', observedProxy.containerId, 'nginx', '-t'], {
        conditionalFollowup: ['docker', 'exec', observedProxy.containerId, 'nginx', '-s', 'reload'],
        condition: 'Only if the restored retained API IP differs from beforeApiIp (routingDecision).',
        beforeApiIp, ipSubject: 'retained', retainedIdentity: apiIdentity,
      }),
      cmdEntry('api-inverse-verify-public-and-api', 'api-verify', ['sh', '-ec', 'curl -fsS http://127.0.0.1:8080/health.json >/dev/null && curl -fsS http://127.0.0.1:8080/ >/dev/null && curl -fsS http://127.0.0.1:8080/devproxy/api/ai/health >/dev/null'], portPolicy === 'fixture-ephemeral-loopback' ? {
        expectedStatus: 200,
        probe: {
          policy: 'fixture-ephemeral-loopback', via: 'proxy-exec', proxyId: observedProxy.containerId,
          paths: ['/health.json', '/devproxy/api/notifications/health'], expectedStatus: 200,
        },
      } : {}),
    );
    postExposureRollback.push(...apiRollbackSteps);
    preExposureRecovery.push(...apiRollbackSteps);
  }

  const proxyCandidateCreateArgs = buildContainerCreateArgs({
    name: canonicalProxyName,
    cidfile: proxyCidFile,
    spec: proxySpec,
    volumeOverrides: {
      '/usr/share/nginx/html/status': candidateStatus,
      '/usr/share/nginx/html/dashboard': candidateDashboard,
    },
    preserveLabels: true,
    includeTmpfs: false,
  });
  const proxyBaselineCreateArgs = buildContainerCreateArgs({
    name: canonicalProxyName,
    cidfile: baselineCidFile,
    spec: proxySpec,
    volumeOverrides: {
      '/usr/share/nginx/html/status': baselineStatus,
      '/usr/share/nginx/html/dashboard': baselineDashboard,
    },
    preserveLabels: true,
    includeTmpfs: false,
  });
  const proxyAliases = (proxySpec.networkSettings?.[proxyNet]?.aliases || []).flatMap((alias) => ['--alias', alias]);
  const publicRouteCheck = ['sh', '-ec', 'curl -fsS http://127.0.0.1:8080/health.json >/dev/null && curl -fsS http://127.0.0.1:8080/ >/dev/null && curl -fsS http://127.0.0.1:8080/devproxy/api/ai/health >/dev/null'];

  forward.push(
    cmdEntry('proxy-stop-retained', 'proxy-forward', ['docker', 'stop', observedProxy.containerId], { exposureBoundary: 'pre-exposure', retainedIdentity: proxyIdentity }),
    cmdEntry('proxy-rename-retained', 'proxy-forward', ['docker', 'rename', observedProxy.containerId, preimageStamp], { exposureBoundary: 'pre-exposure', retainedIdentity: proxyIdentity }),
    cmdEntry('proxy-disconnect-network', 'proxy-forward', ['docker', 'network', 'disconnect', proxyNet, observedProxy.containerId], { exposureBoundary: 'pre-exposure', retainedIdentity: proxyIdentity }),
    cmdEntry('proxy-create-candidate', 'proxy-forward', ['docker', ...proxyCandidateCreateArgs], { cidfile: proxyCidFile, exposureBoundary: 'pre-exposure', candidateIdentity: proxyIdentity }),
    candidateStep('proxy-inspect-before-start', 'proxy-forward', ['docker', 'inspect', '@candidate-id'], proxyIdentity, { exposureBoundary: 'pre-exposure' }),
    candidateStep('proxy-start-candidate', 'proxy-forward', ['docker', 'start', '@candidate-id'], proxyIdentity, {
      exposureBoundary: 'EXPOSED_FROM_FIRST_START',
      note: 'Once candidate starts listening, treat candidate as exposed even if subsequent health/route checks fail.',
    }),
    cmdEntry('proxy-verify-public-and-api', 'proxy-verify', publicRouteCheck, portPolicy === 'fixture-ephemeral-loopback'
      ? fixtureProxyProbe('proxy-candidate', null, ['/health.json', '/devproxy/api/notifications/health'])
      : {}),
  );

  // Pre-exposure recovery is ONLY valid when the candidate proxy is proven never started.
  // Restore retained API first so nginx resolves config_api_upstream cleanly at startup.
  preExposureRecovery.unshift(
    candidateStep('proxy-pre-exposure-cleanup-unstarted', 'proxy-pre-exposure', ['docker', 'rm', '@candidate-id'], proxyIdentity, { requiresUnstarted: true }),
  );
  preExposureRecovery.push(
    cmdEntry('proxy-pre-exposure-reconnect-retained', 'proxy-pre-exposure', ['docker', 'network', 'connect', ...proxyAliases, proxyNet, observedProxy.containerId], { retainedIdentity: proxyIdentity, requires: 'Observe retained ID: skip if the exact connection is already restored; refuse if it is running but disconnected' }),
    cmdEntry('proxy-pre-exposure-rename-retained', 'proxy-pre-exposure', ['docker', 'rename', observedProxy.containerId, canonicalProxyName], { retainedIdentity: proxyIdentity, requires: 'Observe retained ID name; canonical name must be free; skip only if already the exact retained ID' }),
    cmdEntry('proxy-pre-exposure-start-retained', 'proxy-pre-exposure', ['docker', 'start', observedProxy.containerId], { retainedIdentity: proxyIdentity }),
    cmdEntry('proxy-pre-exposure-verify-public-and-api', 'proxy-verify', publicRouteCheck, portPolicy === 'fixture-ephemeral-loopback'
      ? fixtureProxyProbe('retained', observedProxy.containerId, ['/health.json', '/devproxy/api/notifications/health'])
      : {}),
  );

  // Post-exposure rollback (mandatory once candidate proxy started): disable restart, stop and remove
  // the candidate by verified ID, restore the retained API first so nginx resolves
  // config_api_upstream at startup, then create, identity-verify and start the managed baseline.
  postExposureRollback.unshift(
    candidateStep('proxy-post-exposure-disable-restart', 'proxy-post-exposure', ['docker', 'update', '--restart', 'no', '@candidate-id'], proxyIdentity),
    candidateStep('proxy-post-exposure-stop-candidate', 'proxy-post-exposure', ['docker', 'stop', '@candidate-id'], proxyIdentity),
    candidateStep('proxy-post-exposure-remove-candidate', 'proxy-post-exposure', ['docker', 'rm', '@candidate-id'], proxyIdentity),
  );
  postExposureRollback.push(
    cmdEntry('proxy-post-exposure-create-managed-baseline', 'proxy-post-exposure', ['docker', ...proxyBaselineCreateArgs], { cidfile: baselineCidFile, candidateIdentity: baselineIdentity }),
    candidateStep('proxy-post-exposure-inspect-managed-baseline', 'proxy-post-exposure', ['docker', 'inspect', '@candidate-id'], baselineIdentity),
    candidateStep('proxy-post-exposure-start-managed-baseline', 'proxy-post-exposure', ['docker', 'start', '@candidate-id'], baselineIdentity),
    cmdEntry('proxy-post-exposure-verify-public-and-api', 'proxy-verify', publicRouteCheck, portPolicy === 'fixture-ephemeral-loopback'
      ? fixtureProxyProbe('proxy-baseline', null, ['/health.json', '/devproxy/api/notifications/health'])
      : {}),
  );

  const packetBody = {
    version: 'v236-private-operator-packet-v1',
    productionChangeAuthorized: false,
    liveAttested: false,
    sourceCommit,
    ...(sourceTree ? { sourceTree } : {}),
    ...(Array.isArray(loadedClosureRows) && loadedClosureRows.length ? { loadedClosureRows } : {}),
    manifestDigest,
    readySha256,
    planBindingDigest: plan.bindingDigest,
    observationDigest: ready.observationDigest,
    candidateDigest: ready.candidateDigest,
    beforeGeneration: ready.beforeGeneration,
    nextGeneration: ready.nextGeneration,
    observedProxyId: observedProxy.containerId,
    observedApiId: observedApi ? observedApi.containerId : null,
    apiReplacementRequired: apiNeeded,
    apiClosureComparison: apiClosureComparison || null,
    executionModel: {
      executor: executorIdentity(),
      candidatePlaceholder: '@candidate-id',
      rule: 'No step is executable as printed unless it has no placeholder and no candidateIdentity. A candidateIdentity step is resolved only by the V236 identity-bound executor from fresh Docker inspect, a securely read private CID file, immutable full retained ID and the durable stage journal. The canonical name is never a destructive target.',
      canonicalProxyName,
      canonicalApiName,
      proxyBaselineCidFile: baselineCidFile,
    },
    exposurePolicy: {
      rule: 'candidateExposed=true from first successful docker start of candidate proxy, including post-start health check failure.',
      preExposureInverse: 'restore-retained-proxy',
      postExposureInverse: 'recreate-managed-baseline',
    },
    stopConditions: [
      'Stop if live dev-proxy or dev-proxy-config-api ID, image digest, mount topology, or loaded proxyConfigAPI.js SHA-256 differs from preflight.',
      'Stop if verifyManagedSnapshots(managedRoot, readySha256, expectedBindings) fails.',
      'Stop if assessNestedBindTargets fails for candidate /app mounts.',
      'Before proxy mutation, execute only apiOnlyRecovery on API failure. Never target the unchanged proxy for cleanup. Restore API routing and verify both services.',
      'If proxy mutation began and candidate proxy demonstrably never started, execute preExposureRecovery (restore retained checkout proxy ID + apiImmediateInverse).',
      'Once candidate proxy starts listening, treat as exposed: on any verification failure or rollback, execute postExposureRollback (recreate dev-proxy from verified managed union baseline + apiImmediateInverse).',
      'After the candidate proxy may have started, never restore the retained checkout proxy: restore the verified managed baseline and the retained API only.',
      'Refuse (do nothing destructive) on a foreign canonical name, an ambiguous or empty create/start CID record, a missing retained ID, or unknown exposure.',
      'Stop immediately if any owner checkout file checksum changes.',
    ],
    disclosedDifferences,
    preflight,
    forward,
    inverses: {
      apiOnlyRecovery,
      preExposureRecovery,
      postExposureRollback,
    },
  };
  const packetSha256 = sha256(Buffer.from(`${JSON.stringify(packetBody)}\n`));
  const packet = { ...packetBody, packetSha256 };
  assertNoEnvSecrets({ Config: { Env: [] } }, JSON.stringify(packet));
  return packet;
}

function writeCustodyPlan(options, built) {
  let packet = null;
  if (options.operatorPacketInput) {
    packet = buildPrivateOperatorPacket({
      ...options.operatorPacketInput,
      manifestDigest: options.manifestDigest,
      ready: {
        beforeGeneration: built.beforeGeneration,
        nextGeneration: built.nextGeneration,
        observationDigest: built.observationDigest,
        candidateDigest: built.candidateDigest,
      },
      readySha256: built.readySha256,
      plan: built.plan,
      managedRoot: options.managedRoot,
    });
  }
  const plan = {
    productionChangeAuthorized: false,
    order: ['reobserve', 'verify-snapshots', 'verify-api', 'retain-proxy', 'start-candidate', 'verify-routes', 'inverse-or-restore'],
    note: 'Private custody only. Executing these commands is a separate owner decision.',
    manifestDigest: options.manifestDigest,
    readySha256: built.readySha256 || null,
    bindingDigest: built.plan ? built.plan.bindingDigest : null,
    beforeGeneration: built.beforeGeneration,
    nextGeneration: built.nextGeneration,
    candidateStatus: path.posix.join(options.managedRoot, 'generations', built.nextGeneration, 'status'),
    candidateDashboard: path.posix.join(options.managedRoot, 'generations', built.nextGeneration, 'dashboard'),
    inverseStatus: path.posix.join(options.managedRoot, 'generations', built.beforeGeneration, 'status'),
    inverseDashboard: path.posix.join(options.managedRoot, 'generations', built.beforeGeneration, 'dashboard'),
    ...(packet ? { packetSha256: packet.packetSha256, packet } : {}),
  };
  const planBytes = Buffer.from(`${JSON.stringify(plan)}\n`);
  fs.writeFileSync(path.join(options.managedRoot, 'PLAN.json'), planBytes, { mode: 0o600, flag: 'wx' });
  return { planSha256: sha256(planBytes), packetSha256: packet ? packet.packetSha256 : null };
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

function nginxConf(broken) {
  if (broken === 'exposed-assets') {
    return `events { worker_connections 64; }
http {
  include /etc/nginx/mime.types;
  default_type text/plain;
  server {
    listen 8080;
    location = / { return 500; }
    location ^~ /status/ { alias /usr/share/nginx/html/status/; }
  }
}
`;
  }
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
    const prepared = prepareManagedSnapshots({
      baselineDirs, candidateDirs, managedRoot: managed, ownerCheckout: owner, apiSource: api, currentProxy,
      observedContainerId: 'a'.repeat(64), manifestDigest: 'b'.repeat(64),
      expectedObservationDigest: described.observationDigest, expectedCandidateDigest: described.candidateDigest,
      writePlan: true,
    });
    const ready = verifyManagedSnapshots(managed, prepared.readySha256, {
      beforeGeneration: described.beforeGeneration,
      nextGeneration: described.nextGeneration,
      manifestDigest: 'b'.repeat(64),
      observationDigest: described.observationDigest,
      candidateDigest: described.candidateDigest,
      planSha256: prepared.planSha256,
      bindingDigest: prepared.bindingDigest,
    });
    if (fs.existsSync(path.join(managed, 'generations', ready.beforeGeneration, 'status', 'secret.env'))) denied('unlisted file was copied');
    if (scenario === 'missing-snapshot') {
      fs.rmSync(path.join(managed, 'generations', ready.nextGeneration, 'status', 'index.html'));
      let refused = false;
      try { verifyManagedSnapshots(managed, prepared.readySha256); } catch (error) { refused = /snapshot byte drift|ENOENT|snapshot file refused/.test(error.message); }
      if (!refused) denied('missing snapshot was accepted');
      report.missingRefused = true;
      report.dockerUsed = false;
      return report;
    }
    if (scenario === 'corrupt-snapshot') {
      const target = path.join(managed, 'generations', ready.nextGeneration, 'status', 'index.html');
      fs.writeFileSync(target, Buffer.from('corrupt'));
      let refused = false;
      try { verifyManagedSnapshots(managed, prepared.readySha256); } catch (error) { refused = /snapshot byte drift/.test(error.message); }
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
    const firstMigration = scenario === 'first-migration' || scenario === 'first-migration-pre-exposure' || scenario === 'first-migration-exposed-health-fail';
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
      if (scenario === 'gap-recover' || scenario === 'first-migration-pre-exposure') {
        if (scenario === 'first-migration-pre-exposure') {
          if (selectWorkspaceInverse({ retainedMountsManaged: false, candidateExposed: false, retainedAvailable: true, baselineVerified: true }) !== 'restore-retained-proxy') {
            denied('pre-exposure first migration inverse selection failed');
          }
          report.inverseSelected = 'restore-retained-proxy';
        }
        fixtureDocker(tag, live, ['network', 'connect', '--ip', ip, network, names.retained]);
        fixtureDocker(tag, live, ['rename', names.retained, names.proxy]);
        fixtureDocker(tag, live, ['start', names.proxy]);
        if (inspectId(names.proxy) !== retainedId) denied('gap recovery changed the proxy id');
        expectDocs('baseline');
        if (runningCount(tag) !== 1) denied('more than one fixture instance after pre-exposure recovery');
        if (scenario === 'first-migration-pre-exposure') {
          report.ownerCheckoutUnchanged = !fs.existsSync(path.join(baselineDirs.status, 'common.v230-bbbbbbbbbbbb.css')) &&
            fs.readFileSync(path.join(baselineDirs.status, 'index.html'), 'utf8').includes('baseline-index');
          if (!report.ownerCheckoutUnchanged) denied('owner checkout changed during pre-exposure recovery');
        }
        report.gapRecovered = true;
        report.retainedProxyId = retainedId;
        report.restoredProxyId = inspectId(names.proxy);
        return report;
      }
      const exposedHealthFail = scenario === 'first-migration-exposed-health-fail';
      const broken = exposedHealthFail ? 'exposed-assets' : scenario === 'health-fail';
      const confB = path.join(root, 'nginx-b.conf');
      fs.writeFileSync(confB, nginxConf(broken));
      start(ready.nextGeneration, confB);
      const candidateId = inspectId(names.proxy);
      if (candidateId === retainedId) denied('candidate reused the retained id');
      const healthy = fetchUrl(names.proxy, '/').ok && fetchUrl(names.proxy, '/').body.includes('candidate-index');
      if (exposedHealthFail) {
        if (healthy) denied('exposed-health-fail candidate unexpectedly passed root health check');
        const exposedAsset = fetchUrl(names.proxy, '/status/common.v230-bbbbbbbbbbbb.css');
        if (!exposedAsset.ok || exposedAsset.body !== 'asset-new') denied('exposed-health-fail candidate was not reachable on asset endpoint');
        report.candidateExposedOnStart = true;
        if (selectWorkspaceInverse({ retainedMountsManaged: false, candidateExposed: true, retainedAvailable: true, baselineVerified: true }) !== 'recreate-managed-baseline') {
          denied('exposed-health-fail first migration inverse selection failed');
        }
        report.inverseSelected = 'recreate-managed-baseline';
        if (!removalAllowed({ role: 'failed-candidate' })) denied('failed candidate could not be removed');
        fixtureDocker(tag, live, ['rm', '-f', names.proxy]);
        start(ready.beforeGeneration, confA);
        const recreated = inspectId(names.proxy);
        if (recreated === retainedId || recreated === candidateId) denied('exposed-health-fail inverse reused an old id');
        expectDocs('baseline');
        report.rollbackAssetUnionVerified = fetchUrl(names.proxy, '/status/common.v225-aaaaaaaaaaaa.css').body === 'asset-old' &&
          fetchUrl(names.proxy, '/status/common.v230-bbbbbbbbbbbb.css').body === 'asset-new';
        report.ownerCheckoutUnchanged = !fs.existsSync(path.join(baselineDirs.status, 'common.v230-bbbbbbbbbbbb.css')) &&
          fs.readFileSync(path.join(baselineDirs.status, 'index.html'), 'utf8').includes('baseline-index');
        if (!report.rollbackAssetUnionVerified || !report.ownerCheckoutUnchanged) denied('exposed-health-fail inverse failed');
        if (runningCount(tag) !== 1) denied('more than one fixture instance after exposed-health-fail inverse');
        report.recreatedFromSpec = true;
        report.recreatedProxyId = recreated;
        report.retainedProxyId = retainedId;
        report.candidateProxyId = candidateId;
        return report;
      }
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

function rehearseCandidateApiAndProxyIntegration({ image, apiImage, repoRoot } = {}) {
  const started = Date.now();
  const rootRepo = path.resolve(repoRoot || path.join(__dirname, '..'));
  const tag = `v235api${process.pid}${crypto.randomBytes(3).toString('hex')}`;
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `${tag}-`)));
  const names = {
    proxy: `${tag}-proxy`,
    api: `${tag}-api`,
    apiRetained: `${tag}-api-retained`,
    apiHistorical: `${tag}-api-historical`,
    client: `${tag}-client`,
  };
  const network = `${tag}-net`;
  const octet = 16 + (crypto.randomBytes(1)[0] % 200);
  const subnet = `172.30.${octet}.0/24`;
  const proxyIp = `172.30.${octet}.10`;
  const baselineApiIp = `172.30.${octet}.20`;
  const candidateApiIp = `172.30.${octet}.21`;
  const historicalApiIp = `172.30.${octet}.22`;
  const live = [inspectId('dev-proxy'), inspectId('dev-proxy-config-api')].filter(Boolean);
  const fixtureProxyImage = image || process.env.DEVPROXY_V234_FIXTURE_IMAGE || 'nginx:1.26.3-alpine';
  const fixtureApiImage = apiImage || process.env.DEVPROXY_V235_API_IMAGE || 'node@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5';
  let createdNetwork = false;
  const uid = typeof process.getuid === 'function' ? process.getuid() : 1000;
  const gid = typeof process.getgid === 'function' ? process.getgid() : 1000;
  const apiUser = `${uid}:${gid}`;

  const clientHttp = ({ host, port, method = 'GET', urlPath, headers = {}, body = null }) => {
    const script = `
      const http = require('node:http');
      const payload = ${JSON.stringify({ host, port, method, urlPath, headers, body })};
      const req = http.request({
        hostname: payload.host,
        port: payload.port,
        path: payload.urlPath,
        method: payload.method,
        headers: payload.headers,
        timeout: 8000,
      }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          process.stdout.write(JSON.stringify({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          }));
        });
      });
      req.on('error', (err) => {
        process.stdout.write(JSON.stringify({ error: err.message }));
      });
      req.on('timeout', () => req.destroy(new Error('timeout')));
      if (payload.body !== null) req.write(payload.body);
      req.end();
    `;
    const r = spawnSync('docker', ['exec', names.client, 'node', '-e', script], { encoding: 'utf8', timeout: 15000 });
    if (r.status !== 0) denied(`client http failed: ${(r.stderr || r.stdout || '').slice(-300)}`);
    return JSON.parse(r.stdout);
  };

  const waitHttp = (opts, acceptFn) => {
    let last = null;
    for (let i = 0; i < 40; i += 1) {
      last = clientHttp(opts);
      if (!last.error && acceptFn(last)) return last;
      spawnSync('sleep', ['0.25']);
    }
    denied(`timed out waiting for ${opts.host}:${opts.port}${opts.urlPath} (${JSON.stringify(last)})`);
  };

  try {
    const pkgStage = path.join(root, 'pkg-stage');
    fs.mkdirSync(pkgStage, { mode: 0o700 });
    fs.chmodSync(pkgStage, 0o700);
    const { manifest } = stagePackage(rootRepo, pkgStage);
    const candidateApiRoot = path.join(root, 'candidate-api-app');
    fs.mkdirSync(candidateApiRoot, { mode: 0o700 });
    fs.chmodSync(candidateApiRoot, 0o700);
    prepareApiRuntimeRoot({ stageApiSource: path.join(pkgStage, 'api-source'), targetDir: candidateApiRoot, manifest });

    // Construct baseline V226-shaped API runtime lacking utils/reports-read.cjs and /api/reports/read.
    const baselineApiRoot = path.join(root, 'baseline-api-app');
    fs.cpSync(candidateApiRoot, baselineApiRoot, { recursive: true });
    fs.rmSync(path.join(baselineApiRoot, 'utils', 'reports-read.cjs'));
    const apiPathJs = path.join(baselineApiRoot, 'utils', 'proxyConfigAPI.js');
    const apiSource = fs.readFileSync(apiPathJs, 'utf8');
    const withoutRequire = apiSource.replace("const { readReport } = require('./reports-read.cjs');", '// V226 baseline: no reports-read');
    const withoutRoute = withoutRequire.replace(
      "if (req.method === 'GET' && u.pathname === apiPath('reports/read')){",
      "if (false && req.method === 'GET' && u.pathname === apiPath('reports/read')){",
    );
    if (withoutRoute === apiSource) denied('could not construct baseline api fixture');
    fs.writeFileSync(apiPathJs, withoutRoute, { mode: 0o644 });
    fs.chmodSync(baselineApiRoot, 0o700);
    fs.chmodSync(path.join(baselineApiRoot, '.env'), 0o600);

    const baselineClosureCmp = compareApiClosures({ manifest, runningApiRoot: baselineApiRoot });
    const candidateClosureCmp = compareApiClosures({ manifest, runningApiRoot: candidateApiRoot });
    if (!baselineClosureCmp.replacementRequired) denied('baseline api unexpectedly matched packaged closure');
    if (!baselineClosureCmp.missingClosureFiles.some((f) => f.path === 'utils/reports-read.cjs')) denied('baseline comparison missed reports-read.cjs');
    if (candidateClosureCmp.replacementRequired) denied('candidate api did not match packaged closure');

    // Prepare workspace static baseline (with old hashed asset) and candidate (from staged package).
    const checkout = path.join(root, 'checkout');
    const managed = path.join(root, 'managed');
    fs.mkdirSync(path.join(checkout, 'status', 'assets'), { recursive: true });
    fs.mkdirSync(path.join(checkout, 'dashboard', 'public'), { recursive: true });
    fs.mkdirSync(managed, { mode: 0o700 });
    fs.chmodSync(managed, 0o700);
    writePages(path.join(root, 'base-pages'), 'baseline', '/status/common.v225-aaaaaaaaaaaa.css');
    fs.cpSync(path.join(root, 'base-pages', 'status'), path.join(checkout, 'status'), { recursive: true });
    fs.cpSync(path.join(root, 'base-pages', 'dashboard'), path.join(checkout, 'dashboard', 'public'), { recursive: true });
    for (const rel of ['assets', 'vendor', 'config.js', 'global.css']) {
      const src = path.join(rootRepo, 'status', rel);
      if (fs.existsSync(src)) fs.cpSync(src, path.join(checkout, 'status', rel), { recursive: true });
    }
    if (fs.existsSync(path.join(rootRepo, 'dashboard', 'public', 'logo.svg'))) {
      fs.copyFileSync(path.join(rootRepo, 'dashboard', 'public', 'logo.svg'), path.join(checkout, 'dashboard', 'public', 'logo.svg'));
    }
    fs.writeFileSync(path.join(checkout, 'status', 'common.v225-aaaaaaaaaaaa.css'), 'asset-old');

    const candidateStaticDirs = {
      status: path.join(pkgStage, 'static', 'status'),
      dashboard: path.join(pkgStage, 'static', 'dashboard'),
    };
    const baselineStaticDirs = {
      status: path.join(checkout, 'status'),
      dashboard: path.join(checkout, 'dashboard', 'public'),
    };

    // Prepare shared data dirs & nested mounts for hardened API.
    const artifactsDir = path.join(root, 'shared-artifacts');
    const appsDir = path.join(root, 'shared-apps');
    const overridesDir = path.join(root, 'shared-overrides');
    const sitesDir = path.join(root, 'shared-sites');
    const ipcDir = path.join(root, 'private-ipc');
    const secretFile = path.join(root, 'activation.secret');
    const envFile = path.join(root, 'api.env');
    const synthPassword = crypto.randomBytes(24).toString('hex');
    const trustedOrigin = 'https://fixture.invalid';
    for (const d of [artifactsDir, path.join(artifactsDir, 'reports'), path.join(artifactsDir, 'rc2-ipc'), appsDir, overridesDir, sitesDir]) {
      fs.mkdirSync(d, { recursive: true, mode: 0o755 });
      fs.chmodSync(d, 0o755);
    }
    fs.writeFileSync(path.join(artifactsDir, 'rc2-activation.secret'), 'mountpoint\n', { mode: 0o600 });
    fs.mkdirSync(ipcDir, { mode: 0o1770 });
    fs.chmodSync(ipcDir, 0o1770);
    fs.writeFileSync(secretFile, 'fixture-activation-secret\n', { mode: 0o600 });
    fs.writeFileSync(path.join(artifactsDir, 'reports', 'health-latest.json'), JSON.stringify({ status: 'ok', generatedAt: '2026-12-02T00:00:00Z' }), { mode: 0o644 });
    fs.writeFileSync(path.join(artifactsDir, 'reports', 'health-fixture.json'), JSON.stringify({ status: 'ok', generatedAt: '2026-12-02T00:00:00Z', target: 'fixture.invalid' }), { mode: 0o644 });
    fs.writeFileSync(path.join(appsDir, 'fixture.conf'), '# fixture app\n', { mode: 0o644 });
    fs.writeFileSync(envFile, [
      'NODE_ENV=production',
      'DEVPROXY_DENY_INLINE_DOCKER=1',
      'DEVPROXY_ALLOW_INLINE_DOCKER=0',
      'DEVPROXY_ACTIVATION_SPOOL_DIR=/app/.artifacts/rc2-ipc/spool',
      'DEVPROXY_ACTIVATION_SECRET_FILE=/app/.artifacts/rc2-activation.secret',
      `DEVPROXY_TRUSTED_ORIGINS=${trustedOrigin}`,
      `ADMIN_PASSWORD=${synthPassword}`,
    ].join('\n') + '\n', { mode: 0o600 });

    const apiMountsFor = (appRoot) => ([
      { Type: 'bind', Destination: '/app', RW: false, Source: appRoot },
      { Type: 'bind', Destination: '/app/.env', RW: false, Source: envFile },
      { Type: 'bind', Destination: '/app/apps', RW: true, Source: appsDir },
      { Type: 'bind', Destination: '/app/overrides', RW: true, Source: overridesDir },
      { Type: 'bind', Destination: '/app/build/sites-enabled', RW: true, Source: sitesDir },
      { Type: 'bind', Destination: '/app/.artifacts', RW: true, Source: artifactsDir },
      { Type: 'bind', Destination: '/app/.artifacts/rc2-ipc', RW: true, Source: ipcDir },
      { Type: 'bind', Destination: '/app/.artifacts/rc2-activation.secret', RW: false, Source: secretFile },
    ]);

    const incompleteMounts = apiMountsFor(path.join(pkgStage, 'api-source'));
    if (assessNestedBindTargets(incompleteMounts).ok) denied('incomplete api mountpoints were accepted');
    const candidateAssess = assessNestedBindTargets(apiMountsFor(candidateApiRoot));
    const baselineAssess = assessNestedBindTargets(apiMountsFor(baselineApiRoot));
    if (!candidateAssess.ok || !baselineAssess.ok || candidateAssess.secretBytesRead !== false) {
      denied(`nested bind target preflight failed: ${candidateAssess.code}/${baselineAssess.code}`);
    }

    const proxyConfFile = path.join(root, 'nginx-api-integration.conf');
    fs.writeFileSync(proxyConfFile, `events { worker_connections 64; }
http {
  include /etc/nginx/mime.types;
  default_type text/plain;
  upstream config_api_upstream { server ${names.api}:3001; }
  upstream notifications_api_upstream { server ${names.api}:3002; }
  server {
    listen 8080;
    absolute_redirect off;
    proxy_connect_timeout 2s;
    proxy_read_timeout 5s;
    location = /admin/login {
      proxy_http_version 1.1;
      proxy_set_header Host $host;
      proxy_set_header Cookie $http_cookie;
      proxy_pass http://config_api_upstream/admin/login;
    }
    location = /admin/check {
      proxy_http_version 1.1;
      proxy_set_header Host $host;
      proxy_set_header Cookie $http_cookie;
      proxy_pass http://config_api_upstream/admin/check;
      proxy_pass_request_body off;
      proxy_set_header Content-Length "";
    }
    location = /devproxy/api/ai/health {
      proxy_http_version 1.1;
      proxy_pass http://config_api_upstream/devproxy/api/ai/health;
    }
    location ^~ /devproxy/api/notifications {
      auth_request /admin/check;
      proxy_http_version 1.1;
      proxy_pass http://notifications_api_upstream;
    }
    location ^~ /devproxy/api/ {
      auth_request /admin/check;
      proxy_http_version 1.1;
      proxy_set_header Host $host;
      proxy_set_header Cookie $http_cookie;
      proxy_pass http://config_api_upstream;
    }
    location = /health.json {
      default_type application/json;
      if (!-f /usr/share/nginx/html/.artifacts/reports/health-latest.json) {
        return 503 '{"status":"unavailable"}';
      }
      return 200 '{"status":"ok"}';
    }
    location = / { root /usr/share/nginx/html/status; try_files /index.html =404; }
    location = /login { root /usr/share/nginx/html/status; try_files /login.html =404; }
    location = /status { auth_request /admin/check; root /usr/share/nginx/html/status; try_files /status.html =404; }
    location = /health { auth_request /admin/check; root /usr/share/nginx/html/status; try_files /health.html =404; }
    location = /reports { auth_request /admin/check; root /usr/share/nginx/html/status; try_files /reports.html =404; }
    location = /dashboard/ { auth_request /admin/check; root /usr/share/nginx/html; try_files /dashboard/index.html =404; }
    location ^~ /status/ { alias /usr/share/nginx/html/status/; }
    location ^~ /assets/ { alias /usr/share/nginx/html/status/assets/; }
    location ^~ /dashboard/ { alias /usr/share/nginx/html/dashboard/; }
  }
}
`);

    const bind = (source, target, readOnly = true) => ({ type: 'bind', source, target, read_only: readOnly, bind: { create_host_path: false } });
    const dummyCurrentProxy = {
      image: 'example/proxy@sha256:' + 'e'.repeat(64),
      container_name: 'dev-proxy',
      ports: [`${proxyIp}:8080:80`],
      networks: [network],
      restart: 'unless-stopped',
      volumes: [
        bind(baselineStaticDirs.status, '/usr/share/nginx/html/status'),
        bind(baselineStaticDirs.dashboard, '/usr/share/nginx/html/dashboard'),
        bind(proxyConfFile, '/etc/nginx/nginx.conf'),
        bind(artifactsDir, '/usr/share/nginx/html/.artifacts', false),
      ],
    };

    const described = readSnapshotPlan({
      baselineDirs: baselineStaticDirs,
      candidateDirs: candidateStaticDirs,
      managedRoot: managed,
      ownerCheckout: checkout,
      apiSource: candidateApiRoot,
      currentProxy: dummyCurrentProxy,
      observedContainerId: 'a'.repeat(64),
      manifestDigest: manifest.digest,
    });
    const prepared = prepareManagedSnapshots({
      baselineDirs: baselineStaticDirs,
      candidateDirs: candidateStaticDirs,
      managedRoot: managed,
      ownerCheckout: checkout,
      apiSource: candidateApiRoot,
      currentProxy: dummyCurrentProxy,
      observedContainerId: 'a'.repeat(64),
      manifestDigest: manifest.digest,
      expectedObservationDigest: described.observationDigest,
      expectedCandidateDigest: described.candidateDigest,
      writePlan: true,
    });
    const ready = verifyManagedSnapshots(managed, prepared.readySha256, {
      beforeGeneration: described.beforeGeneration,
      nextGeneration: described.nextGeneration,
      manifestDigest: manifest.digest,
      observationDigest: described.observationDigest,
      candidateDigest: described.candidateDigest,
      planSha256: prepared.planSha256,
      bindingDigest: prepared.bindingDigest,
    });

    fixtureDocker(tag, live, ['network', 'create', '--subnet', subnet, network]);
    createdNetwork = true;
    fixtureDocker(tag, live, ['run', '-d', '--name', names.client, '--network', network, '--entrypoint', 'sleep', fixtureApiImage, '180']);

    const createHardenedApi = (name, ipAddr, appRoot) => {
      const args = [
        'create', '--name', name, '--network', network, '--ip', ipAddr,
        '--user', apiUser,
        '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges:true',
        '--ipc', 'private', '--cgroupns', 'private',
        '--tmpfs', '/tmp:rw,nosuid,nodev,size=64m',
        '--entrypoint', 'docker-entrypoint.sh', '-w', '/app',
        '--env-file', envFile,
      ];
      for (const m of apiMountsFor(appRoot)) {
        args.push('--mount', `type=bind,source=${m.Source},target=${m.Destination}${m.RW ? '' : ',readonly'}`);
      }
      args.push(fixtureApiImage, 'sh', '-ec', 'node scripts/rc2-create-api-spool.cjs; node utils/notificationsAPI.js & exec node utils/proxyConfigAPI.js');
      const createdId = fixtureDocker(tag, live, args);
      if (!/^[a-f0-9]{64}$/.test(createdId)) denied('created api id invalid');
      return createdId;
    };

    const startProxy = (statusDir, dashboardDir) => {
      return fixtureDocker(tag, live, [
        'run', '-d', '--name', names.proxy, '--network', network, '--ip', proxyIp,
        '--mount', `type=bind,source=${proxyConfFile},target=/etc/nginx/nginx.conf,readonly`,
        '--mount', `type=bind,source=${statusDir},target=/usr/share/nginx/html/status,readonly`,
        '--mount', `type=bind,source=${dashboardDir},target=/usr/share/nginx/html/dashboard,readonly`,
        '--mount', `type=bind,source=${artifactsDir},target=/usr/share/nginx/html/.artifacts`,
        fixtureProxyImage,
      ]);
    };

    // Start historical stopped container (must be refused as immediate inverse) + baseline API + baseline proxy.
    const historicalApiId = createHardenedApi(names.apiHistorical, historicalApiIp, baselineApiRoot);
    const immediateApiId = createHardenedApi(names.api, baselineApiIp, baselineApiRoot);
    fixtureDocker(tag, live, ['start', immediateApiId]);
    waitHttp({ host: baselineApiIp, port: 3001, urlPath: '/admin/check' }, (r) => r.status === 401);
    waitHttp({ host: baselineApiIp, port: 3002, urlPath: '/devproxy/api/notifications/health' }, (r) => r.status === 200);

    startProxy(baselineStaticDirs.status, baselineStaticDirs.dashboard);
    const initialProxyId = inspectId(names.proxy);

    const loginRes = waitHttp({
      host: proxyIp,
      port: 8080,
      method: 'POST',
      urlPath: '/admin/login',
      headers: { Origin: trustedOrigin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: synthPassword }),
    }, (r) => r.status === 200);
    const cookie = String((loginRes.headers['set-cookie'] || [])[0] || '').split(';')[0];
    if (!cookie.startsWith('admin_session=')) denied('login cookie missing');

    // 1. Prove baseline API lacks /devproxy/api/reports/read (404).
    const baselineReport = clientHttp({
      host: proxyIp,
      port: 8080,
      urlPath: '/devproxy/api/reports/read?name=health-fixture.json',
      headers: { Cookie: cookie },
    });
    if (baselineReport.status !== 404) denied(`baseline API unexpectedly answered reports/read with ${baselineReport.status}`);

    // 2. Retain baseline API by ID and create/start hardened candidate API on a new IP.
    fixtureDocker(tag, live, ['stop', names.api]);
    fixtureDocker(tag, live, ['rename', names.api, names.apiRetained]);
    fixtureDocker(tag, live, ['network', 'disconnect', network, names.apiRetained]);

    const candidateApiId = createHardenedApi(names.api, candidateApiIp, candidateApiRoot);
    const beforeStartInspect = JSON.parse(fixtureDocker(tag, live, ['inspect', candidateApiId]))[0];
    if (beforeStartInspect.State.Running !== false || beforeStartInspect.HostConfig.ReadonlyRootfs !== true) {
      denied('candidate api pre-start inspection failed');
    }
    fixtureDocker(tag, live, ['start', candidateApiId]);
    waitHttp({ host: candidateApiIp, port: 3001, urlPath: '/admin/check' }, (r) => r.status === 401);
    waitHttp({ host: candidateApiIp, port: 3002, urlPath: '/devproxy/api/notifications/health' }, (r) => r.status === 200);

    // Verify readonly rootfs /app enforcement and private spool ownership inside running hardened container.
    const roProbe = spawnSync('docker', ['exec', names.api, 'sh', '-c', 'touch /app/forbidden 2>/dev/null'], { encoding: 'utf8', timeout: 10000 });
    if (roProbe.status === 0 || fs.existsSync(path.join(candidateApiRoot, 'forbidden'))) denied('hardened /app was writable');
    const spoolStat = fs.lstatSync(path.join(ipcDir, 'spool'));
    if (!spoolStat.isDirectory() || (spoolStat.mode & 0o777) !== 0o700) denied('spool directory mode was not 0700');

    // 3. Stale DNS on proxy due to API IP change -> single nginx reload reaches candidate API.
    const routeDecision = routingDecision(baselineApiIp, candidateApiIp);
    if (!routeDecision.ok || !routeDecision.reload) denied('address change was not classified as reload');
    const staleResp = clientHttp({ host: proxyIp, port: 8080, urlPath: '/devproxy/api/ai/health' });
    if (staleResp.status === 200) denied('proxy did not see stale upstream before reload');
    fixtureDocker(tag, live, ['exec', names.proxy, 'nginx', '-t']);
    fixtureDocker(tag, live, ['exec', names.proxy, 'nginx', '-s', 'reload']);
    if (inspectId(names.proxy) !== initialProxyId) denied('nginx reload replaced proxy id');

    // 4. Switch proxy to candidate managed generation and test full integrated candidate workspace + API.
    fixtureDocker(tag, live, ['rm', '-f', names.proxy]);
    startProxy(
      path.join(managed, 'generations', ready.nextGeneration, 'status'),
      path.join(managed, 'generations', ready.nextGeneration, 'dashboard'),
    );
    const candidateProxyId = inspectId(names.proxy);
    const healthJson = waitHttp({ host: proxyIp, port: 8080, urlPath: '/health.json' }, (r) => r.status === 200);
    if (!healthJson.body.includes('"ok"')) denied('health.json unexpected');
    const aiHealth = clientHttp({ host: proxyIp, port: 8080, urlPath: '/devproxy/api/ai/health' });
    if (aiHealth.status !== 200) denied('ai/health failed after candidate cutover');
    const crossOrigin = clientHttp({
      host: proxyIp,
      port: 8080,
      method: 'POST',
      urlPath: '/devproxy/api/ai/ask',
      headers: { Origin: 'https://untrusted.invalid', Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'architecture' }),
    });
    if (crossOrigin.status !== 403) denied(`cross-origin ask was ${crossOrigin.status}`);

    const reportsHtml = clientHttp({ host: proxyIp, port: 8080, urlPath: '/reports', headers: { Cookie: cookie } });
    if (reportsHtml.status !== 200 || !reportsHtml.body.includes("reports/read")) denied('candidate reports.html missing reports/read integration');
    const reportsRead = clientHttp({
      host: proxyIp,
      port: 8080,
      urlPath: '/devproxy/api/reports/read?name=health-fixture.json',
      headers: { Cookie: cookie },
    });
    const parsedReportRead = reportsRead.status === 200 ? JSON.parse(reportsRead.body) : null;
    if (!parsedReportRead || parsedReportRead.ok !== true || !parsedReportRead.text.includes('fixture.invalid') || reportsRead.body.includes(root)) {
      denied(`candidate reports/read failed: ${reportsRead.status} ${reportsRead.body}`);
    }
    const askResp = clientHttp({
      host: proxyIp,
      port: 8080,
      method: 'POST',
      urlPath: '/devproxy/api/ai/ask',
      headers: { Origin: trustedOrigin, Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'Architecture and proxy routes' }),
    });
    const parsedAsk = askResp.status === 200 ? JSON.parse(askResp.body) : null;
    if (!parsedAsk || parsedAsk.usedAI !== false || parsedAsk.healingPerformed !== false || parsedAsk.mode !== 'local_documentation') {
      denied(`candidate ask failed: ${askResp.status} ${askResp.body}`);
    }
    const notifResp = clientHttp({ host: proxyIp, port: 8080, urlPath: '/devproxy/api/notifications', headers: { Cookie: cookie } });
    if (notifResp.status !== 200) denied(`notifications failed: ${notifResp.status}`);

    // Verify both hashed assets (baseline old + candidate new) are served from candidate generation.
    const oldAsset = clientHttp({ host: proxyIp, port: 8080, urlPath: '/status/common.v225-aaaaaaaaaaaa.css' });
    const newAsset = clientHttp({ host: proxyIp, port: 8080, urlPath: `/status/${manifest.staticAssets.cssName}` });
    if (oldAsset.status !== 200 || newAsset.status !== 200) denied('candidate generation missing old or new hashed asset');

    // 5. Immediate API inverse (refusing historical stopped container) + managed-union baseline proxy inverse.
    const historicalDenied = bindImmediatePreimage({
      manifestDigest: manifest.digest,
      observedCurrent: { containerId: immediateApiId, imageId: `sha256:${'a'.repeat(64)}`, sourceSha256: 'b'.repeat(64), ipAddress: baselineApiIp },
      rollbackTarget: { containerId: historicalApiId, imageId: `sha256:${'a'.repeat(64)}`, sourceSha256: 'b'.repeat(64), ipAddress: baselineApiIp },
      historicalRetainedIds: [historicalApiId],
    });
    if (historicalDenied.ok) denied('historical api was accepted as immediate inverse');

    fixtureDocker(tag, live, ['rm', '-f', candidateApiId]);
    fixtureDocker(tag, live, ['network', 'connect', '--ip', baselineApiIp, network, names.apiRetained]);
    fixtureDocker(tag, live, ['rename', names.apiRetained, names.api]);
    fixtureDocker(tag, live, ['start', immediateApiId]);
    if (inspectId(names.api) !== immediateApiId) denied('api inverse did not restore immediate retained id');
    waitHttp({ host: baselineApiIp, port: 3001, urlPath: '/admin/check' }, (r) => r.status === 401);
    if (fixtureDocker(tag, live, ['inspect', '-f', '{{.State.Status}}', historicalApiId]) !== 'created') {
      denied('historical api container state changed');
    }

    fixtureDocker(tag, live, ['rm', '-f', names.proxy]);
    startProxy(
      path.join(managed, 'generations', ready.beforeGeneration, 'status'),
      path.join(managed, 'generations', ready.beforeGeneration, 'dashboard'),
    );
    const restoredProxyId = inspectId(names.proxy);
    const rollbackReport = waitHttp({
      host: proxyIp,
      port: 8080,
      urlPath: '/devproxy/api/reports/read?name=health-fixture.json',
      headers: { Cookie: cookie },
    }, (r) => r.status === 404);
    const rollbackOldAsset = clientHttp({ host: proxyIp, port: 8080, urlPath: '/status/common.v225-aaaaaaaaaaaa.css' });
    const rollbackNewAsset = clientHttp({ host: proxyIp, port: 8080, urlPath: `/status/${manifest.staticAssets.cssName}` });
    if (rollbackReport.status !== 404 || rollbackOldAsset.status !== 200 || rollbackNewAsset.status !== 200) {
      denied('inverse rollback state verification failed');
    }

    return {
      ok: true,
      productionChangeAuthorized: false,
      liveAttested: false,
      apiReplacementNecessary: true,
      baselineReportsReadStatus: baselineReport.status,
      candidateReportsReadStatus: reportsRead.status,
      candidateAskMode: parsedAsk.mode,
      candidateNotificationsStatus: notifResp.status,
      crossOriginStatus: crossOrigin.status,
      staleUpstreamDetected: staleResp.status !== 200,
      nestedBindAssessment: candidateAssess.code,
      readonlyAppEnforced: roProbe.status !== 0,
      immediateApiId,
      candidateApiId,
      historicalApiId,
      candidateProxyId,
      restoredProxyId,
      rollbackReportsReadStatus: rollbackReport.status,
      rollbackAssetUnionVerified: true,
      elapsedMs: Date.now() - started,
    };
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
  DOCUMENTS, normalizeObservedProxy, normalizeObservedApi, compareApiClosures, prepareApiRuntimeRoot,
  buildPrivateOperatorPacket, readSnapshotPlan, prepareManagedSnapshots, verifyManagedSnapshots,
  staticSwitchDecision, removalAllowed, executeProductionCutover, rehearseDisposableCutover,
  rehearseCandidateApiAndProxyIntegration, selectWorkspaceInverse, resolveCandidateOperatorStep,
});
