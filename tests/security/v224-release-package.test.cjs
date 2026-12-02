'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  sha256, closureFiles, buildManifest, stagePackage, assertStageTarget, assertIsolated, bindImmediatePreimage,
} = require('../../scripts/v224-release-package.cjs');

const ROOT = path.resolve(__dirname, '../..');

test('the release closure covers the API entrypoints and the route grounder', () => {
  const files = closureFiles(ROOT);
  for (const name of ['utils/proxyConfigAPI.js', 'utils/notificationsAPI.js', 'scripts/rc2-create-api-spool.cjs', 'utils/calliope-route-report-grounding.cjs', 'utils/status-application-projection.cjs']) {
    assert.equal(files.includes(name), true, name);
  }
  const manifest = buildManifest(ROOT);
  assert.equal(manifest.running, false);
  assert.equal(manifest.activationAuthorized, false);
  assert.equal(manifest.service.readOnly, true);
  assert.deepEqual(manifest.service.capDrop, ['ALL']);
  assert.equal(manifest.service.noNewPrivileges, true);
  assert.equal(manifest.service.inlineDockerDenied, true);
  assert.equal(manifest.service.appMountReadOnly, true);
  assert.equal(manifest.service.historicalRootCompose, 'not-a-launch-command');
  assert.deepEqual(manifest.service.ports, ['127.0.0.1:3001:3001', '127.0.0.1:3002:3002']);
  assert.equal(manifest.rollbackBaseline, 'observed-immediate-preimage-required');
  assert.match(manifest.staticAssets.jsName, /^common\.v230-[0-9a-f]{12}\.js$/);
  assert.notEqual(manifest.staticAssets.jsName, 'common.v224-cbf04e5980fd.js');
  assert.equal(manifest.staticAssets.files.some((file) => file.path === `status/${manifest.staticAssets.jsName}`), true);
  assert.equal(manifest.preimage.observed, false);
  const serialized = JSON.stringify(manifest);
  assert.doesNotMatch(serialized, /\/Users\/|\/opt\/v224-|PRIVATE_|docker\.sock/);
  for (const file of manifest.closure) {
    assert.equal(file.sha256, sha256(fs.readFileSync(path.join(ROOT, file.path))));
  }
});

test('staging refuses a git checkout and the active bind, and writes a private inverse', () => {
  assert.throws(() => assertStageTarget(ROOT, ROOT), /git checkout/);
  assert.throws(() => assertIsolated(path.join(ROOT, 'status')), /temporary directory|git checkout/);
  const blocked = fs.mkdtempSync(path.join(os.tmpdir(), 'v224-active-'));
  const active = path.join(blocked, 'stage', 'product');
  fs.mkdirSync(active, { recursive: true });
  assert.throws(() => assertStageTarget(active, ROOT), /active bind/);
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'v224-stage-'));
  try {
    const staged = stagePackage(ROOT, stage);
    assert.equal(fs.existsSync(path.join(stage, 'api-source', 'utils', 'calliope-route-report-grounding.cjs')), true);
    assert.equal(fs.existsSync(path.join(stage, 'static', 'status', staged.manifest.staticAssets.jsName)), true);
    assert.equal(fs.existsSync(path.join(stage, 'static', staged.manifest.staticAssets.jsName)), false);
    assert.deepEqual(staged.inverse.order[0], 'restore-workspace-preimages');
    assert.equal(staged.manifest.legacy.id, 'legacy-v216-three-document');
    assert.equal(staged.manifest.legacy.advertisedAsCurrentInstaller, false);
    assert.equal(staged.manifest.installer, 'scripts/v231-workspace-install.cjs');
    const written = JSON.parse(fs.readFileSync(path.join(stage, 'manifest.json'), 'utf8'));
    assert.equal(written.digest, staged.manifest.digest);
    const changed = path.join(stage, 'api-source', 'utils', 'status-application-projection.cjs');
    fs.appendFileSync(changed, '\n');
    assert.notEqual(sha256(fs.readFileSync(changed)), written.closure.find((file) => file.path === 'utils/status-application-projection.cjs').sha256);
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
    fs.rmSync(blocked, { recursive: true, force: true });
  }
});

test('manifest is non-authorizing and switches the API before its dependent documents', () => {
  const manifest = buildManifest(ROOT);
  assert.equal(manifest.service.productionChangeAuthorized, false);
  assert.equal(manifest.service.deployed, false);
  assert.equal(manifest.service.identityBasis, 'synthetic-hardened-shape-only');
  assert.ok(manifest.order.indexOf('replace-existing-hardened-api') < manifest.order.indexOf('switch-workspace-documents'));
  assert.ok(manifest.order.includes('verify-existing-api-through-canonical-proxy'));
  assert.ok(manifest.order.indexOf('verify-existing-api-through-canonical-proxy') < manifest.order.indexOf('switch-workspace-documents'));
  assert.equal(manifest.order.includes('switch-three-documents'), false);
  assert.equal(manifest.legacy.advertisedAsCurrentInstaller, false);
  assert.equal(manifest.preimage.observed, false);
});

test('staging cannot follow a symlink, write to a different checkout, or reuse nonempty custody', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'v224-custody-'));
  try {
    const actual = path.join(base, 'actual');
    fs.mkdirSync(actual, { mode: 0o700 });
    const alias = path.join(base, 'alias');
    fs.symlinkSync(actual, alias, 'dir');
    assert.throws(() => assertStageTarget(alias, ROOT), /symlink/);
    const checkout = path.join(base, 'other-checkout');
    fs.mkdirSync(checkout, { mode: 0o700 });
    fs.writeFileSync(path.join(checkout, '.git'), 'gitdir: fixture');
    const subdir = path.join(checkout, 'child');
    fs.mkdirSync(subdir, { mode: 0o700 });
    assert.throws(() => assertStageTarget(subdir, ROOT), /git checkout/);
    const existing = path.join(base, 'existing');
    fs.mkdirSync(existing, { mode: 0o700 });
    const outside = path.join(base, 'outside');
    fs.mkdirSync(outside, { mode: 0o700 });
    fs.symlinkSync(outside, path.join(existing, 'api-source'), 'dir');
    assert.throws(() => stagePackage(ROOT, existing), /empty|symlink/);
    assert.deepEqual(fs.readdirSync(outside), []);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('a stage with nonprivate permissions is rejected before writing', () => {
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'v224-public-'));
  try {
    fs.chmodSync(stage, 0o755);
    assert.throws(() => stagePackage(ROOT, stage), /private|0700/);
    assert.deepEqual(fs.readdirSync(stage), []);
  } finally { fs.rmSync(stage, { recursive: true, force: true }); }
});

const CURRENT_DOCS = [
  'README.md', 'docs/ARCHITECTURE.md', 'docs/API.md', 'docs/CALLIOPE_ASSISTANT.md',
  'docs/CONFIGURATION.md', 'docs/PRODUCTION_MODE.md', 'docs/USER_GUIDE.md',
  'docs/TROUBLESHOOTING_NEXTJS_BASEPATH.md',
];

test('V229: all eight actual reviewed Ask documents are source-bound and privately staged, not an unbound manual overlay', () => {
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'v229-docs-'));
  try {
    const { manifest } = stagePackage(ROOT, stage);
    assert.deepEqual(manifest.reviewedDocs.map(x => x.path), CURRENT_DOCS);
    for (const row of manifest.reviewedDocs) {
      const staged = fs.readFileSync(path.join(stage, 'api-source', row.path));
      assert.deepEqual(staged, fs.readFileSync(path.join(ROOT, row.path)));
      assert.equal(sha256(staged), row.sha256);
      assert.equal(fs.statSync(path.join(stage, 'api-source', row.path)).mode & 0o777, 0o600);
    }
    assert.equal(manifest.preimage.observed, false);
    assert.equal(manifest.activationAuthorized, false);
  } finally { fs.rmSync(stage, { recursive: true, force: true }); }
});

test('V229: dirty source bytes cannot be described as the Git source commit', t => {
  const actual = fs.readFileSync;
  t.mock.method(fs, 'readFileSync', (file, ...args) => {
    const result = actual(file, ...args);
    if (typeof file === 'string' && file === path.join(ROOT, 'docs/API.md')) {
      return Buffer.isBuffer(result) ? Buffer.concat([result, Buffer.from('\nfixture drift')]) : result + '\nfixture drift';
    }
    return result;
  });
  assert.throws(() => buildManifest(ROOT), /source drift|source identity|reviewed doc/i);
});

test('V229: rollback must restore the immediately observed running API, never an older retained generation', () => {
  const current = { containerId: 'a'.repeat(64), imageId: 'sha256:'+'b'.repeat(64), sourceSha256: 'c'.repeat(64), ipAddress: '172.18.0.6' };
  const older = { ...current, containerId: 'd'.repeat(64), sourceSha256: 'e'.repeat(64) };
  const digest = 'f'.repeat(64);
  const args = { manifestDigest:digest, observedCurrent:current, rollbackTarget:{...current}, historicalRetainedIds:[older.containerId] };
  const ok = bindImmediatePreimage(args);
  assert.equal(ok.ok, true);
  assert.equal(ok.rollbackContainerId, current.containerId);
  assert.equal(ok.productionChangeAuthorized, false);
  assert.equal(bindImmediatePreimage({...args,rollbackTarget:older}).ok,false);
  assert.equal(bindImmediatePreimage({...args,rollbackTarget:{...current,sourceSha256:'0'.repeat(64)}}).ok,false);
  assert.equal(bindImmediatePreimage({...args,rollbackTarget:{...current,ipAddress:'172.18.0.7'}}).ok,false);
  assert.equal(bindImmediatePreimage({...args,rollbackTarget:{...current,imageId:'sha256:'+'0'.repeat(64)}}).ok,false);
  assert.equal(bindImmediatePreimage({...args,manifestDigest:'invalid'}).ok,false);
  assert.equal(bindImmediatePreimage({...args,historicalRetainedIds:[current.containerId]}).ok,false);
  assert.equal(bindImmediatePreimage({...args,observedCurrent:null}).ok,false);
});

function rejectStat(rel, mutate) {
  const actual = fs.lstatSync;
  const target = path.join(ROOT, rel);
  const mocked = test.mock.method(fs, 'lstatSync', (file, ...args) => {
    const st = actual(file, ...args);
    if (file !== target) return st;
    return new Proxy(st, {
      get(obj, prop, receiver) {
        const replaced = mutate(obj, prop);
        if (replaced !== undefined) return replaced;
        const value = Reflect.get(obj, prop, receiver);
        return typeof value === 'function' ? value.bind(obj) : value;
      },
    });
  });
  try {
    assert.throws(() => buildManifest(ROOT), /source identity unavailable/);
  } finally {
    mocked.mock.restore();
  }
}

test('V229: missing, linked, hard-linked or group-writable reviewed bytes are not a package', () => {
  const actual = fs.lstatSync;
  const missing = path.join(ROOT, 'docs/API.md');
  const mocked = test.mock.method(fs, 'lstatSync', (file, ...args) => {
    if (file === missing) {
      const error = new Error('missing');
      error.code = 'ENOENT';
      throw error;
    }
    return actual(file, ...args);
  });
  try {
    assert.throws(() => buildManifest(ROOT), /source identity unavailable/);
  } finally {
    mocked.mock.restore();
  }
  rejectStat('docs/API.md', (_st, prop) => (prop === 'isSymbolicLink' ? () => true : undefined));
  rejectStat('docs/USER_GUIDE.md', (_st, prop) => (prop === 'nlink' ? 2 : undefined));
  rejectStat('status/health.html', (st, prop) => (prop === 'mode' ? (st.mode | 0o022) : undefined));
  rejectStat('utils/proxyConfigAPI.js', (_st, prop) => (prop === 'nlink' ? 2 : undefined));
});

test('V229: changed static or code bytes cannot be described as the Git blob', t => {
  const actual = fs.readFileSync;
  for (const rel of ['status/health.html', 'utils/proxyConfigAPI.js']) {
    t.mock.method(fs, 'readFileSync', (file, ...args) => {
      const result = actual(file, ...args);
      if (typeof file === 'string' && file === path.join(ROOT, rel)) {
        return Buffer.isBuffer(result) ? Buffer.concat([result, Buffer.from('\nfixture drift')]) : result + '\nfixture drift';
      }
      return result;
    });
    assert.throws(() => buildManifest(ROOT), /source drift|source identity/i);
    t.mock.restoreAll();
  }
});

test('V229: staging leaves the original tree bytes and mode unchanged and discloses no private path', () => {
  const watched = ['docs/API.md', 'status/health.html', 'utils/proxyConfigAPI.js'];
  const before = watched.map((rel) => {
    const file = path.join(ROOT, rel);
    return { rel, sha256: sha256(fs.readFileSync(file)), mode: fs.statSync(file).mode };
  });
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'v229-unchanged-'));
  try {
    const { manifest, inverse } = stagePackage(ROOT, stage);
    const raw = JSON.stringify({ manifest, inverse });
    assert.doesNotMatch(raw, /\/Users\/|\/opt\/v224-|PRIVATE_|BEGIN [A-Z ]*PRIVATE|docker\.sock/);
    for (const row of before) {
      const file = path.join(ROOT, row.rel);
      assert.equal(sha256(fs.readFileSync(file)), row.sha256);
      assert.equal(fs.statSync(file).mode, row.mode);
    }
  } finally { fs.rmSync(stage, { recursive: true, force: true }); }
});

test('V229: the stopped older generation is not an acceptable immediate rollback target', () => {
  const current = {
    containerId: '5e8c6f5e8de46aec12d0296b075ef693dc16a6c89f9607ce841d353fe469fba0',
    imageId: 'sha256:f44b069ce4b5d00cb4f7dff81821a4a6953e3790420040abf300139b1d317c6c',
    sourceSha256: 'b0c96e03a8bd8f037a9f723d5ea60b25907f5a56ba97a594f82951d0af00c5b4',
    ipAddress: '172.18.0.6',
  };
  const older = '5029fb45374218a62b57e00006b67cf1667ec746c909590bb776d7fe32f2e46d';
  const denied = bindImmediatePreimage({
    manifestDigest: 'a'.repeat(64),
    observedCurrent: current,
    rollbackTarget: { ...current, containerId: older },
    historicalRetainedIds: [older],
  });
  assert.equal(denied.ok, false);
  assert.equal(denied.code, 'IMMEDIATE_PREIMAGE_MISMATCH');
  assert.equal(denied.productionChangeAuthorized, false);
  assert.equal(denied.liveAttested, false);
  const accepted = bindImmediatePreimage({
    manifestDigest: 'a'.repeat(64),
    observedCurrent: current,
    rollbackTarget: { ...current },
    historicalRetainedIds: [older],
  });
  assert.equal(accepted.ok, true);
  assert.equal(accepted.rollbackContainerId, current.containerId);
  assert.equal(accepted.productionChangeAuthorized, false);
  assert.equal(accepted.liveAttested, false);
});

function mountTransitionFixture() {
  const bind=(source,target)=>({type:'bind',source,target,read_only:true,bind:{create_host_path:false}});
  return {
    observedContainerId:'a'.repeat(64),
    manifestDigest:'b'.repeat(64),
    ownerCheckout:'/fixture/owner-checkout',
    managedRoot:'/fixture/managed-workspace',
    beforeGeneration:'c'.repeat(64),
    nextGeneration:'d'.repeat(64),
    currentProxy:{
      image:'example/proxy@sha256:'+'e'.repeat(64),
      container_name:'dev-proxy',ports:['8080:80','443:443'],
      networks:['devproxy'],restart:'unless-stopped',
      volumes:[
        bind('/fixture/owner-checkout/status','/usr/share/nginx/html/status'),
        bind('/fixture/owner-checkout/dashboard/public','/usr/share/nginx/html/dashboard'),
        bind('/fixture/config/nginx.conf','/etc/nginx/nginx.conf'),
        {type:'bind',source:'/fixture/artifacts',target:'/usr/share/nginx/html/.artifacts',read_only:false,bind:{create_host_path:false}}
      ]
    }
  };
}

test('V234 derives paired candidate and inverse mounts from one observed proxy spec without altering owner checkout',()=>{
  const {planManagedWorkspaceTransition}=require('../../scripts/v234-managed-workspace-transition.cjs');
  const args=mountTransitionFixture(),original=JSON.stringify(args);
  const result=planManagedWorkspaceTransition(args);
  assert.equal(result.productionChangeAuthorized,false);
  assert.equal(result.liveAttested,false);
  assert.equal(result.observedContainerId,args.observedContainerId);
  assert.equal(result.manifestDigest,args.manifestDigest);
  for(const [spec,generation] of [[result.candidate,args.nextGeneration],[result.inverse,args.beforeGeneration]]){
    const expected=structuredClone(args.currentProxy);
    expected.volumes[0].source=path.join(args.managedRoot,'generations',generation,'status');
    expected.volumes[1].source=path.join(args.managedRoot,'generations',generation,'dashboard');
    assert.deepEqual(spec,expected);
  }
  assert.equal(JSON.stringify(args),original);
  assert.notDeepEqual(result.candidate.volumes,result.inverse.volumes);
});

test('V234 rejects ambiguous, writable, overlapping or owner-checkout mount transitions',()=>{
  const {planManagedWorkspaceTransition}=require('../../scripts/v234-managed-workspace-transition.cjs');
  const mutations=[
    a=>{a.managedRoot=a.ownerCheckout+'/managed';},
    a=>{a.managedRoot='/fixture';},
    a=>{a.managedRoot='/fixture/artifacts/managed';},
    a=>{a.managedRoot='/fixture/managed/../escape';},
    a=>{a.beforeGeneration=a.nextGeneration;},
    a=>{a.currentProxy.volumes[0].read_only=false;},
    a=>{a.currentProxy.volumes[0].bind.create_host_path=true;},
    a=>{a.currentProxy.volumes.splice(1,1);},
    a=>{a.currentProxy.volumes.push({...a.currentProxy.volumes[0]});},
    a=>{a.currentProxy.volumes.push({type:'bind',source:'/fixture/other',target:'/usr/share/nginx/html/status/assets',read_only:true});},
    a=>{a.currentProxy.image='example/proxy:latest';},
    a=>{a.currentProxy.container_name='other-proxy';}
  ];
  for(const mutate of mutations){
    const a=mountTransitionFixture();mutate(a);
    assert.throws(()=>planManagedWorkspaceTransition(a),/WORKSPACE_TRANSITION_DENIED/);
  }
});

test('V234 package includes the exact source-bound mount planner, never advertises fixture installer as live inverse',()=>{
  const stage=fs.mkdtempSync(path.join(os.tmpdir(),'v234-stage-'));
  try {
    const {manifest,inverse}=stagePackage(ROOT,stage);
    const tool=manifest.workspace.transitionTool;
    assert.equal(tool.path,'scripts/v234-managed-workspace-transition.cjs');
    assert.equal(tool.sha256,sha256(fs.readFileSync(path.join(ROOT,tool.path))));
    assert.deepEqual(fs.readFileSync(path.join(stage,'release-tools',tool.path)),fs.readFileSync(path.join(ROOT,tool.path)));
    assert.equal(inverse.workspaceTransitionTool.sha256,tool.sha256);
    const snapshotTool=manifest.workspace.snapshotTool;
    assert.equal(snapshotTool.path,'scripts/v234-managed-workspace-snapshot.cjs');
    assert.equal(snapshotTool.sha256,sha256(fs.readFileSync(path.join(ROOT,snapshotTool.path))));
    assert.deepEqual(fs.readFileSync(path.join(stage,'release-tools',snapshotTool.path)),fs.readFileSync(path.join(ROOT,snapshotTool.path)));
    assert.equal(inverse.workspaceSnapshotTool.sha256,snapshotTool.sha256);
    assert.equal(manifest.workspace.liveInverseVerified,false);
    assert.equal(manifest.installerGuard,'temporary-directory-and-not-a-git-checkout');
    assert.equal(manifest.activationAuthorized,false);
  } finally {fs.rmSync(stage,{recursive:true,force:true});}
});
