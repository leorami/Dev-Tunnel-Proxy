'use strict';

// Builds a non-running release manifest and, when asked, a private stage.
// It does not start Docker, write the active /app bind, or install into a
// git checkout. The V232 workspace installer is scripts/v231-workspace-install.cjs.
// The historical three-document helper remains scripts/v216-frontend-install.cjs
// and is not the current installer. Its temporary-directory guard is unchanged.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { isIP } = require('node:net');
const { spawnSync } = require('node:child_process');
const { assertIsolated } = require('./v216-frontend-install.cjs');
const { createProductionComposeCandidate } = require('../utils/rc2-production-compose-candidate.cjs');

const ENTRYPOINTS = Object.freeze([
  'scripts/rc2-create-api-spool.cjs',
  'utils/notificationsAPI.js',
  'utils/proxyConfigAPI.js',
]);
// Keep aligned with the fixed runtime reader's eight-document allowlist.
const REVIEWED_DOCS = Object.freeze([
  'README.md', 'docs/ARCHITECTURE.md', 'docs/API.md', 'docs/CALLIOPE_ASSISTANT.md',
  'docs/CONFIGURATION.md', 'docs/PRODUCTION_MODE.md', 'docs/USER_GUIDE.md',
  'docs/TROUBLESHOOTING_NEXTJS_BASEPATH.md',
]);
const ORDER = Object.freeze([
  'stage-static-assets',
  'stage-api-closure',
  'replace-existing-hardened-api',
  'verify-existing-api-through-canonical-proxy',
  'switch-workspace-documents',
]);
const INVERSE = Object.freeze([
  'restore-workspace-preimages',
  'restore-api-closure-preimage',
  'retain-previous-open-tab-assets',
  'retain-new-hashed-assets-for-open-tabs',
]);
const LEGACY_V216 = Object.freeze({
  id: 'legacy-v216-three-document',
  documents: ['health.html', 'reports.html', 'status.html'],
  installer: 'scripts/v216-frontend-install.cjs',
  advertisedAsCurrentInstaller: false,
});
const ASSET_REF = /\/status\/((?:common|monitoring-settings|notification-rules|visual-language)\.v[0-9]+-[0-9a-f]{12}\.(?:css|js))/g;
const VISUAL_FILE = /visuals\/[a-z0-9-]+\.v233-[0-9a-f]{12}\.png/g;

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function git(root, args) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  if (result.status !== 0) throw new Error('source identity unavailable');
  return result.stdout.trim();
}

// The recorded Git revision must describe the bytes, not just the checkout HEAD.
// A dirty tree, linked file or missing path cannot become a qualified package.
function trackedBytes(root, commit, rel) {
  const parts = rel.split('/');
  if (!/^[a-f0-9]{40}$/.test(commit) || parts.some(p => !p || p === '.' || p === '..' || !/^[A-Za-z0-9._-]+$/.test(p))) {
    throw new Error('source identity unavailable');
  }
  let file = root;
  const base = fs.lstatSync(file);
  if (!base.isDirectory() || base.isSymbolicLink()) throw new Error('source identity unavailable');
  for (const part of parts.slice(0,-1)) {
    file = path.join(file,part);
    const st = fs.lstatSync(file);
    if (!st.isDirectory() || st.isSymbolicLink()) throw new Error('source identity unavailable');
  }
  file = path.join(file,parts.at(-1));
  let st;
  try { st = fs.lstatSync(file); }
  catch { throw new Error('source identity unavailable'); }
  if (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1 || (st.mode & 0o022) !== 0 || st.size > 16*1024*1024) throw new Error('source identity unavailable');
  const object = spawnSync('git', ['cat-file','blob',commit+':'+rel], {cwd:root,maxBuffer:16*1024*1024});
  if (object.status !== 0 || !Buffer.isBuffer(object.stdout)) throw new Error('source identity unavailable');
  const bytes = fs.readFileSync(file,{flag:fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK});
  if (!bytes.equals(object.stdout)) throw new Error('source drift: '+rel);
  return bytes;
}

function builtin(spec) {
  if (spec.startsWith('node:')) return true;
  return require('node:module').builtinModules.includes(spec);
}

function resolveLocal(fromFile, spec) {
  const base = path.resolve(path.dirname(fromFile), spec);
  const candidates = [base, `${base}.js`, `${base}.cjs`, `${base}.mjs`, `${base}.json`, path.join(base, 'index.js')];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  throw new Error(`missing dependency ${spec}`);
}

function closureFiles(root, commit = git(root,['rev-parse','HEAD'])) {
  const files = new Set();
  const pending = ENTRYPOINTS.map((rel) => path.join(root, rel));
  while (pending.length) {
    const file = pending.pop();
    const rel = path.relative(root, file);
    if (rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('dependency escaped the source root');
    if (files.has(rel)) continue;
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw new Error(`missing entry ${rel}`);
    files.add(rel);
    const specs = trackedBytes(root,commit,rel).toString('utf8').matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g);
    for (const match of specs) {
      const spec = match[1];
      if (builtin(spec)) continue;
      if (!spec.startsWith('.')) throw new Error(`unapproved dependency ${spec}`);
      pending.push(resolveLocal(file, spec));
    }
  }
  return [...files].sort();
}

function serviceIdentity() {
  const image = `example/node@sha256:${'a'.repeat(64)}`;
  const names = [
    'sourceRoot', 'ownerEnvFile', 'secretHostFile', 'spoolHostDir', 'appsDir', 'overridesDir',
    'sitesDir', 'artifactsDir', 'nginxConf', 'defaultConf', 'nginxEntrypoint', 'certsDir',
    'statusDir', 'dashboardDir',
  ];
  const paths = {};
  names.forEach((name, index) => { paths[name] = `/opt/v224-identity/${index}-${name}`; });
  paths.secretHostFile = '/opt/v224-secret/activation.secret';
  paths.spoolHostDir = '/opt/v224-spool/ipc';
  paths.ownerEnvFile = '/opt/v224-env/owner.env';
  const built = createProductionComposeCandidate({
    proxyImage: image, apiImage: image, apiUid: 504, apiGid: 20, paths,
  });
  const api = built.compose.services['proxy-config-api'];
  return Object.freeze({
    readOnly: api.read_only === true,
    capDrop: api.cap_drop.slice(),
    noNewPrivileges: api.security_opt.includes('no-new-privileges:true'),
    inlineDockerDenied: api.environment.DEVPROXY_DENY_INLINE_DOCKER === '1' && api.environment.DEVPROXY_ALLOW_INLINE_DOCKER === '0',
    ports: api.ports.slice(),
    appMountReadOnly: api.volumes.some((volume) => volume.target === '/app' && volume.read_only === true),
    separateSecretMount: api.volumes.some((volume) => volume.target === '/app/.artifacts/rc2-activation.secret'),
    identityBasis: 'synthetic-hardened-shape-only',
    productionChangeAuthorized: false,
    deployed: false,
    historicalRootCompose: 'not-a-launch-command',
  });
}

const WORKSPACE_SOURCES = Object.freeze([
  ['status/index.html', 'status', 'index.html'],
  ['status/login.html', 'status', 'login.html'],
  ['status/status.html', 'status', 'status.html'],
  ['status/health.html', 'status', 'health.html'],
  ['status/reports.html', 'status', 'reports.html'],
  ['dashboard/public/index.html', 'dashboard', 'index.html'],
]);

function collectAssetRefs(text, seen, found) {
  for (const match of text.matchAll(ASSET_REF)) {
    const rel = `status/${match[1]}`;
    if (seen.has(rel)) continue;
    seen.add(rel);
    found.push(rel);
  }
  for (const match of text.matchAll(VISUAL_FILE)) {
    const rel = `status/${match[0]}`;
    if (seen.has(rel)) continue;
    seen.add(rel);
    found.push(rel);
  }
}

function referencedAssets(root, commit) {
  const found = [];
  const seen = new Set();
  for (const [source] of WORKSPACE_SOURCES) {
    collectAssetRefs(trackedBytes(root, commit, source).toString('utf8'), seen, found);
  }
  for (const rel of found.filter((item) => item.includes('/visual-language.'))) {
    collectAssetRefs(trackedBytes(root, commit, rel).toString('utf8'), seen, found);
  }
  return found.sort();
}

function retainedOpenTabAssets(root) {
  return git(root, ['ls-files', '--', 'status']).split('\n').filter((rel) => (
    /^status\/(?:common|monitoring-settings|notification-rules|visual-language)\.v[0-9]+-[0-9a-f]{12}\.(?:css|js)$/.test(rel)
    || /^status\/visuals\/[a-z0-9-]+\.v233-[0-9a-f]{12}\.png$/.test(rel)
  )).sort();
}

function workspaceDestinations(root, commit) {
  const documents = WORKSPACE_SOURCES.map(([source, rootName, dest]) => ({
    path: source,
    root: rootName,
    dest,
    sha256: sha256(trackedBytes(root, commit, source)),
    immutable: false,
  }));
  const referenced = new Set(referencedAssets(root, commit));
  const assets = [...referenced, ...retainedOpenTabAssets(root).filter((source) => !referenced.has(source))]
    .sort()
    .map((source) => ({
      path: source,
      root: 'status',
      dest: source.slice('status/'.length),
      sha256: sha256(trackedBytes(root, commit, source)),
      immutable: true,
      referenced: referenced.has(source),
    }));
  const extra = ['status/monitoring-settings.js', 'status/notification-rules.js'].flatMap((component) => (
    git(root, ['ls-files', '--', component]) === component
      ? [{
        path: component,
        root: 'status',
        dest: component.slice('status/'.length),
        sha256: sha256(trackedBytes(root, commit, component)),
        immutable: false,
      }]
      : []
  ));
  return [...documents, ...assets, ...extra];
}

function staticAssets(root, commit) {
  const destinations = workspaceDestinations(root, commit);
  const css = destinations.find((file) => file.referenced && /^common\.v[0-9]+-[0-9a-f]{12}\.css$/.test(file.dest));
  const js = destinations.find((file) => file.referenced && /^common\.v[0-9]+-[0-9a-f]{12}\.js$/.test(file.dest));
  if (!css || !js) throw new Error('referenced shared assets missing');
  return { cssName: css.dest, jsName: js.dest, files: destinations };
}

function buildManifest(root) {
  const commit = git(root, ['rev-parse', 'HEAD']);
  const files = closureFiles(root,commit).map((rel) => ({
    path: rel,
    sha256: sha256(trackedBytes(root,commit,rel)),
  }));
  const reviewedDocs = REVIEWED_DOCS.map(rel => ({path:rel,sha256:sha256(trackedBytes(root,commit,rel))}));
  const identity = serviceIdentity();
  const assets = staticAssets(root,commit);
  const transitionPath = 'scripts/v234-managed-workspace-transition.cjs';
  const snapshotPath = 'scripts/v234-managed-workspace-snapshot.cjs';
  const transitionTool = {path: transitionPath, sha256: sha256(trackedBytes(root,commit,transitionPath))};
  const snapshotTool = {path: snapshotPath, sha256: sha256(trackedBytes(root,commit,snapshotPath))};
  const manifest = {
    code: 'V225_RELEASE_PACKAGE',
    running: false,
    activationAuthorized: false,
    sourceCommit: commit,
    sourceTree: git(root, ['rev-parse', commit+'^{tree}']),
    entrypoints: ENTRYPOINTS.slice(),
    closure: files,
    reviewedDocs,
    staticAssets: assets,
    workspace: {
      destinations: assets.files,
      documentIdentities: WORKSPACE_SOURCES.map(([source]) => source),
      roots: ['status', 'dashboard'],
      generation: sha256(Buffer.from(JSON.stringify(assets.files.map((file) => [file.path, file.sha256])))),
      sourceCommit: commit,
      transitionTool,
      snapshotTool,
      liveInverseVerified: false,
    },
    service: identity,
    installer: 'scripts/v231-workspace-install.cjs',
    installerGuard: 'temporary-directory-and-not-a-git-checkout',
    legacy: LEGACY_V216,
    order: ORDER.slice(),
    inverse: INVERSE.slice(),
    preimage: { documents: null, apiClosure: null, observed: false },
    rollbackBaseline: 'observed-immediate-preimage-required',
  };
  const serialized = JSON.stringify(manifest);
  if (/\/Users\/|\/opt\/v224-|PRIVATE_|BEGIN [A-Z ]*PRIVATE/.test(serialized)) {
    throw new Error('public manifest contains a private path');
  }
  manifest.digest = sha256(Buffer.from(JSON.stringify({ ...manifest, digest: undefined })));
  return manifest;
}

function assertStageTarget(target, root) {
  const original = fs.lstatSync(target);
  if (original.isSymbolicLink()) throw new Error('stage target symlink');
  const resolved = fs.realpathSync(target);
  const source = fs.realpathSync(root);
  if (resolved === source || resolved.startsWith(source + path.sep)) {
    throw new Error('stage target must not be a git checkout');
  }
  // A different worktree is no safer than the source checkout.
  for (let dir = resolved; ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, '.git'))) throw new Error('stage target must not be a git checkout');
    if (dir === path.dirname(dir)) break;
  }
  if (resolved.includes(`${path.sep}stage${path.sep}product`)) throw new Error('stage target is the active bind');
  const stat = fs.lstatSync(resolved);
  if (!stat.isDirectory() || stat.isSymbolicLink() || stat.dev !== original.dev || stat.ino !== original.ino) throw new Error('stage target must be a real directory');
  if ((stat.mode & 0o777) !== 0o700 || (typeof process.getuid === 'function' && stat.uid !== process.getuid())) {
    throw new Error('stage target must be private, owner mode 0700');
  }
  if (fs.readdirSync(resolved).length !== 0) throw new Error('stage target must be empty');
  return resolved;
}

function stagePackage(root, target) {
  const dest = assertStageTarget(target, root);
  const manifest = buildManifest(root);
  fs.mkdirSync(path.join(dest, 'api-source'), { mode: 0o700 });
  fs.mkdirSync(path.join(dest, 'static'), { mode: 0o700 });
  for (const tool of [manifest.workspace.transitionTool, manifest.workspace.snapshotTool]) {
    const toolOut = path.join(dest, 'release-tools', tool.path);
    fs.mkdirSync(path.dirname(toolOut), { recursive: true, mode: 0o700 });
    const toolBytes = trackedBytes(root,manifest.sourceCommit,tool.path);
    if (sha256(toolBytes) !== tool.sha256) throw new Error('drift:'+tool.path);
    fs.writeFileSync(toolOut, toolBytes, { mode: 0o600, flag: 'wx' });
  }
  for (const file of [...manifest.closure,...manifest.reviewedDocs]) {
    const out = path.join(dest, 'api-source', file.path);
    fs.mkdirSync(path.dirname(out), { recursive: true, mode: 0o700 });
    const bytes = trackedBytes(root,manifest.sourceCommit,file.path);
    if (sha256(bytes) !== file.sha256) throw new Error(`drift:${file.path}`);
    fs.writeFileSync(out, bytes, { mode: 0o600, flag: 'wx' });
  }
  for (const file of manifest.workspace.destinations) {
    const bytes = trackedBytes(root,manifest.sourceCommit,file.path);
    if (sha256(bytes) !== file.sha256) throw new Error(`drift:${file.path}`);
    const out = path.join(dest, 'static', file.root, file.dest);
    fs.mkdirSync(path.dirname(out), { recursive: true, mode: 0o700 });
    fs.writeFileSync(out, bytes, { mode: 0o600, flag: 'wx' });
  }
  const inverse = {
    order: INVERSE.slice(),
    documents: manifest.workspace.documentIdentities.slice(),
    legacy: LEGACY_V216,
    generation: manifest.workspace.generation,
    sourceCommit: manifest.sourceCommit,
    workspace: manifest.workspace.destinations.map((file) => ({
      source: file.path, root: file.root, dest: file.dest, sha256: file.sha256, immutable: file.immutable === true,
    })),
    assetsRetainedForOpenTabs: manifest.workspace.destinations.filter((file) => file.immutable).map((file) => file.dest),
    retainPreviousOpenTabAssets: true,
    workspaceTransitionTool: manifest.workspace.transitionTool,
    workspaceSnapshotTool: manifest.workspace.snapshotTool,
    apiClosure: manifest.closure.map((file) => file.path),
    reviewedDocs: manifest.reviewedDocs.map(file=>file.path),
    preimageObserved:false,
    rollbackBaseline:manifest.rollbackBaseline,
  };
  fs.writeFileSync(path.join(dest, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
  fs.writeFileSync(path.join(dest, 'inverse.json'), `${JSON.stringify(inverse, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
  return { manifest, inverse, dest };
}

// Pure comparison of separately observed private metadata. Never inspects Docker,
// proves a live attestation, issues permission, or makes an inverse executable.
function bindImmediatePreimage({manifestDigest,observedCurrent,rollbackTarget,historicalRetainedIds=[]}={}) {
  const hash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
  const valid = row => row && typeof row === 'object' && !Array.isArray(row) &&
    hash(row.containerId) && typeof row.imageId === 'string' && /^sha256:[a-f0-9]{64}$/.test(row.imageId) &&
    hash(row.sourceSha256) && typeof row.ipAddress === 'string' && isIP(row.ipAddress) === 4;
  const deny = Object.freeze({ok:false,code:'IMMEDIATE_PREIMAGE_MISMATCH',productionChangeAuthorized:false,liveAttested:false});
  if (!hash(manifestDigest) || !valid(observedCurrent) || !valid(rollbackTarget) ||
      !Array.isArray(historicalRetainedIds) || historicalRetainedIds.length > 32 ||
      !historicalRetainedIds.every(hash) || historicalRetainedIds.includes(observedCurrent.containerId) ||
      !['containerId','imageId','sourceSha256','ipAddress'].every(key=>observedCurrent[key]===rollbackTarget[key])) return deny;
  const binding = {manifestDigest,containerId:observedCurrent.containerId,imageId:observedCurrent.imageId,
    sourceSha256:observedCurrent.sourceSha256,ipAddress:observedCurrent.ipAddress};
  return Object.freeze({ok:true,code:'IMMEDIATE_PREIMAGE_METADATA_MATCH',rollbackContainerId:binding.containerId,
    bindingDigest:sha256(Buffer.from(JSON.stringify(binding))),productionChangeAuthorized:false,liveAttested:false});
}

function main(argv) {
  const root = path.resolve(__dirname, '..');
  if (argv[0] === '--stage') {
    if (!argv[1]) throw new Error('stage directory required');
    stagePackage(root, argv[1]);
    return;
  }
  if (argv.length) throw new Error('usage: [--stage directory]');
  process.stdout.write(`${JSON.stringify(buildManifest(root), null, 2)}\n`);
}

module.exports = {
  ENTRYPOINTS, ORDER, INVERSE, sha256, closureFiles, buildManifest, stagePackage, assertStageTarget, assertIsolated, bindImmediatePreimage,
};

if (require.main === module) {
  try { main(process.argv.slice(2)); }
  catch (error) {
    console.error(error && error.message ? error.message : error);
    process.exitCode = 1;
  }
}
