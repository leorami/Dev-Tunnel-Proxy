'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { buildManifest, stagePackage, sha256, bindImmediatePreimage } = require('../../scripts/v224-release-package.cjs');

function installer() {
  return require('../../scripts/v231-workspace-install.cjs');
}

const ROOT = path.resolve(__dirname, '../..');
const REQUIRED = [
  'status/index.html',
  'status/login.html',
  'status/status.html',
  'status/health.html',
  'status/reports.html',
  'dashboard/public/index.html',
];

function privateDir(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  fs.chmodSync(dir, 0o700);
  return dir;
}

test('the workspace package lists distinct serving paths and every referenced immutable asset', () => {
  const manifest = buildManifest(ROOT);
  const paths = manifest.staticAssets.files.map((file) => file.path);
  for (const rel of REQUIRED) assert.equal(paths.includes(rel), true, rel);
  const html = REQUIRED.map((rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')).join('\n');
  const referenced = [...html.matchAll(/\/status\/(common\.v[0-9]+-[0-9a-f]{12}\.(?:css|js)|monitoring-settings\.v231-[0-9a-f]{12}\.js|notification-rules\.v232-[0-9a-f]{12}\.js|visual-language\.v23[345]-[0-9a-f]{12}\.js)/g)]
    .map((match) => `status/${match[1]}`);
  assert.ok(referenced.length >= 2);
  for (const rel of new Set(referenced)) assert.equal(paths.includes(rel), true, rel);
  const baseline = 'fcf7b88e6dc55fa79d9dfb50b7d9c154a20c9a8b';
  const hasBaseline = spawnSync('git', ['cat-file', '-e', `${baseline}^{commit}`], { cwd: ROOT }).status === 0;
  const changed = hasBaseline
    ? spawnSync('git', ['diff', '--name-only', baseline, 'HEAD', '--', 'status', 'dashboard/public'], { cwd: ROOT, encoding: 'utf8' })
    : spawnSync('git', ['ls-files', '--', 'status', 'dashboard/public'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(changed.status, 0);
  const product = hasBaseline
    ? /\.(html|css|js)$|^status\/visuals\/.+\.png$/
    : /^(?:status\/(?:index|login|status|health|reports)\.html|dashboard\/public\/index\.html|status\/(?:common|monitoring-settings|notification-rules)\.v[0-9]+-[0-9a-f]{12}\.(?:css|js)|status\/notification-rules\.js)$/;
  for (const rel of changed.stdout.split('\n').filter((name) => product.test(name))) {
    assert.equal(paths.includes(rel) || paths.includes(rel.replace(/^dashboard\/public\//, 'dashboard/')), true, rel);
  }
});

test('staging keeps status and dashboard index files apart and maps the inverse one to one', () => {
  const stage = privateDir('v231-stage-');
  try {
    const staged = stagePackage(ROOT, stage);
    const statusIndex = fs.readFileSync(path.join(stage, 'static', 'status', 'index.html'));
    const dashboardIndex = fs.readFileSync(path.join(stage, 'static', 'dashboard', 'index.html'));
    assert.notDeepEqual(statusIndex, dashboardIndex);
    assert.equal(sha256(statusIndex), staged.manifest.staticAssets.files.find((file) => file.path === 'status/index.html').sha256);
    assert.equal(sha256(dashboardIndex), staged.manifest.staticAssets.files.find((file) => file.path === 'dashboard/public/index.html').sha256);
    assert.deepEqual(staged.inverse.documents, [
      'status/index.html',
      'status/login.html',
      'status/status.html',
      'status/health.html',
      'status/reports.html',
      'dashboard/public/index.html',
    ]);
    assert.equal(staged.inverse.legacy.id, 'legacy-v216-three-document');
    assert.equal(staged.inverse.legacy.advertisedAsCurrentInstaller, false);
    assert.equal(staged.manifest.order.includes('switch-three-documents'), false);
    assert.equal(fs.existsSync(path.join(stage, 'static', 'health.html')), false);
    assert.equal(staged.inverse.generation, staged.manifest.workspace.generation);
    assert.equal(staged.inverse.workspace.length, staged.manifest.workspace.destinations.length);
    for (const row of staged.inverse.workspace) {
      assert.equal(row.root === 'status' || row.root === 'dashboard', true);
      assert.equal(row.dest.includes('..'), false);
      assert.equal(fs.existsSync(path.join(stage, 'static', row.root, row.dest)), true);
    }
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
});

test('the workspace installer refuses symlink, traversal, dirty bytes, and the wrong root', () => {
  const base = privateDir('v231-install-');
  try {
    const docroot = path.join(base, 'docroot');
    const custody = path.join(base, 'custody');
    fs.mkdirSync(path.join(docroot, 'status'), { recursive: true, mode: 0o700 });
    fs.mkdirSync(path.join(docroot, 'dashboard'), { mode: 0o700 });
    fs.mkdirSync(custody, { mode: 0o700 });
    fs.writeFileSync(path.join(docroot, 'status', 'health.html'), 'old-health');
    const good = { source: 'status/health.html', root: 'status', dest: 'health.html', bytes: Buffer.from('new-health'), sha256: sha256(Buffer.from('new-health')) };
    const installWorkspace = installer().installWorkspace;
    assert.throws(() => installWorkspace({
      docroot, custodyDir: custody, destinations: [{ ...good, dest: '../health.html' }],
    }), /traversal|destination/);
    assert.throws(() => installWorkspace({
      docroot, custodyDir: custody, destinations: [{ ...good, root: 'nginx' }],
    }), /root/);
    assert.throws(() => installWorkspace({
      docroot, custodyDir: custody, destinations: [{ ...good, sha256: 'a'.repeat(64) }],
    }), /drift|sha256|identity/);
    const linked = path.join(base, 'linked-root');
    fs.mkdirSync(path.join(base, 'real-root'), { mode: 0o700 });
    fs.symlinkSync(path.join(base, 'real-root'), linked);
    assert.throws(() => installWorkspace({
      docroot: linked, custodyDir: custody, destinations: [good],
    }), /symlink|temporary|isolated/);
    assert.equal(fs.readFileSync(path.join(docroot, 'status', 'health.html'), 'utf8'), 'old-health');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('a partial workspace install rolls back to the pre-transaction bytes', () => {
  const base = privateDir('v231-rollback-');
  try {
    const docroot = path.join(base, 'docroot');
    const custody = path.join(base, 'custody');
    fs.mkdirSync(path.join(docroot, 'status'), { recursive: true, mode: 0o700 });
    fs.mkdirSync(path.join(docroot, 'dashboard'), { mode: 0o700 });
    fs.mkdirSync(custody, { mode: 0o700 });
    fs.writeFileSync(path.join(docroot, 'status', 'health.html'), 'generation-before');
    fs.writeFileSync(path.join(docroot, 'status', 'common.v230-e280b8d9b825.js'), 'open-tab');
    const first = Buffer.from('generation-after');
    const second = Buffer.from('should-not-remain');
    const { installWorkspace, rollbackWorkspace } = installer();
    process.env.V231_CRASH_AT = 'after:0';
    try {
      assert.throws(() => installWorkspace({
        docroot,
        custodyDir: custody,
        destinations: [
          { source: 'status/health.html', root: 'status', dest: 'health.html', bytes: first, sha256: sha256(first) },
          { source: 'dashboard/public/index.html', root: 'dashboard', dest: 'index.html', bytes: second, sha256: sha256(second) },
        ],
      }), /crash|partial/);
    } finally {
      delete process.env.V231_CRASH_AT;
    }
    assert.equal(fs.readFileSync(path.join(docroot, 'status', 'health.html'), 'utf8'), 'generation-before');
    assert.equal(fs.existsSync(path.join(docroot, 'dashboard', 'index.html')), false);
    assert.equal(fs.readFileSync(path.join(docroot, 'status', 'common.v230-e280b8d9b825.js'), 'utf8'), 'open-tab');
    const custodyOk = path.join(base, 'custody-ok');
    fs.mkdirSync(custodyOk, { mode: 0o700 });
    installWorkspace({
      docroot,
      custodyDir: custodyOk,
      destinations: [
        { source: 'status/health.html', root: 'status', dest: 'health.html', bytes: first, sha256: sha256(first) },
      ],
    });
    assert.equal(fs.readFileSync(path.join(docroot, 'status', 'health.html'), 'utf8'), 'generation-after');
    rollbackWorkspace(docroot, custodyOk);
    assert.equal(fs.readFileSync(path.join(docroot, 'status', 'health.html'), 'utf8'), 'generation-before');
    assert.equal(fs.readFileSync(path.join(docroot, 'status', 'common.v230-e280b8d9b825.js'), 'utf8'), 'open-tab');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('workspace rollback binding refuses a historical stopped generation', () => {
  const current = { containerId: 'a'.repeat(64), imageId: `sha256:${'b'.repeat(64)}`, sourceSha256: 'c'.repeat(64), ipAddress: '172.18.0.6' };
  const stopped = 'd'.repeat(64);
  const matched = bindImmediatePreimage({
    manifestDigest: 'e'.repeat(64),
    observedCurrent: current,
    rollbackTarget: { ...current },
    historicalRetainedIds: [stopped],
  });
  assert.equal(matched.ok, true);
  assert.equal(matched.rollbackContainerId, current.containerId);
  assert.equal(matched.productionChangeAuthorized, false);
  const historical = bindImmediatePreimage({
    manifestDigest: 'e'.repeat(64),
    observedCurrent: current,
    rollbackTarget: { ...current, containerId: stopped },
    historicalRetainedIds: [],
  });
  assert.equal(historical.ok, false);
  assert.equal(historical.code, 'IMMEDIATE_PREIMAGE_MISMATCH');
});

function releaseFixture(t) {
  const base = privateDir('v232-release-');
  t.after(() => fs.rmSync(base,{recursive:true,force:true}));
  const docroot=path.join(base,'docroot'), custodyDir=path.join(base,'custody');
  fs.mkdirSync(path.join(docroot,'status'),{recursive:true,mode:0o700});
  fs.mkdirSync(path.join(docroot,'dashboard'),{mode:0o700});
  fs.mkdirSync(custodyDir,{mode:0o700});
  const old=path.join(docroot,'status','health.html');
  fs.writeFileSync(old,'original');
  const row=(root,dest,value)=>({root,dest,bytes:Buffer.from(value),sha256:sha256(Buffer.from(value))});
  return {base,docroot,custodyDir,old,row};
}

test('V232 rejects duplicate destination before any write', t=>{
  const {docroot,custodyDir,old,row}=releaseFixture(t);
  const {installWorkspace}=installer();
  assert.throws(()=>installWorkspace({docroot,custodyDir,destinations:[
    row('status','health.html','first'),row('status','health.html','second')
  ]}),/duplicate|destination/);
  assert.equal(fs.readFileSync(old,'utf8'),'original');
  assert.deepEqual(fs.readdirSync(custodyDir),[]);
});

test('V232 rollback refuses a replaced destination symlink without writing outside the fixture root', t=>{
  const {base,docroot,custodyDir,old,row}=releaseFixture(t);
  const {installWorkspace,rollbackWorkspace}=installer();
  installWorkspace({docroot,custodyDir,destinations:[row('status','health.html','new')]});
  const unrelated=path.join(base,'unrelated.txt');
  fs.writeFileSync(unrelated,'untouched');
  fs.unlinkSync(old);
  fs.symlinkSync(unrelated,old);
  assert.throws(()=>rollbackWorkspace(docroot,custodyDir),/symlink|identity|drift|destination/);
  assert.equal(fs.readFileSync(unrelated,'utf8'),'untouched');
});

test('V232 rollback refuses a newer destination instead of overwriting unrelated later work', t=>{
  const {docroot,custodyDir,old,row}=releaseFixture(t);
  const {installWorkspace,rollbackWorkspace}=installer();
  installWorkspace({docroot,custodyDir,destinations:[row('status','health.html','new')]});
  fs.writeFileSync(old,'newer owner work');
  assert.throws(()=>rollbackWorkspace(docroot,custodyDir),/drift|identity|changed|preimage/);
  assert.equal(fs.readFileSync(old,'utf8'),'newer owner work');
});

test('V232 rejects a hardlink destination before any write', (t) => {
  const { docroot, custodyDir, old, row } = releaseFixture(t);
  const { installWorkspace } = installer();
  fs.linkSync(old, path.join(docroot, 'status', 'health-alias.html'));
  assert.throws(() => installWorkspace({
    docroot, custodyDir, destinations: [row('status', 'health.html', 'new')],
  }), /hardlink/);
  assert.equal(fs.readFileSync(old, 'utf8'), 'original');
  assert.equal(fs.readFileSync(path.join(docroot, 'status', 'health-alias.html'), 'utf8'), 'original');
});

test('V232 rollback rejects a stale generation without writing', (t) => {
  const { docroot, custodyDir, old, row } = releaseFixture(t);
  const { installWorkspace, rollbackWorkspace } = installer();
  installWorkspace({ docroot, custodyDir, destinations: [row('status', 'health.html', 'new')] });
  const journal = path.join(custodyDir, 'journal.json');
  const parsed = JSON.parse(fs.readFileSync(journal, 'utf8'));
  parsed.generation = 'a'.repeat(64);
  fs.writeFileSync(journal, JSON.stringify(parsed));
  assert.throws(() => rollbackWorkspace(docroot, custodyDir), /stale|journal/);
  assert.equal(fs.readFileSync(old, 'utf8'), 'new');
});

test('V232 recovers a killed install of all six documents and keeps the new immutable asset', (t) => {
  const { base, docroot, custodyDir } = releaseFixture(t);
  const { sha256: hash } = require('../../scripts/v224-release-package.cjs');
  const names = [
    ['status', 'index.html'],
    ['status', 'login.html'],
    ['status', 'status.html'],
    ['status', 'health.html'],
    ['status', 'reports.html'],
    ['dashboard', 'index.html'],
  ];
  for (const [root, dest] of names) {
    fs.writeFileSync(path.join(docroot, root, dest), `original:${root}/${dest}`);
  }
  const assetBody = Buffer.from('synthetic asset');
  const asset = `monitoring-settings.v232-${hash(assetBody).slice(0, 12)}.js`;
  const destinations = [
    ...names.map(([root, dest]) => ({
      root,
      dest,
      sha256: hash(Buffer.from(`next:${root}/${dest}`)),
      bytesBase64: Buffer.from(`next:${root}/${dest}`).toString('base64'),
    })),
    { root: 'status', dest: asset, sha256: hash(assetBody), bytesBase64: assetBody.toString('base64') },
  ];
  const spec = path.join(base, 'spec.json');
  fs.writeFileSync(spec, JSON.stringify({ docroot, custodyDir, destinations }));
  const script = path.join(ROOT, 'scripts/v231-workspace-install.cjs');
  const killed = spawnSync(process.execPath, [script, 'install', spec], {
    env: { ...process.env, V231_KILL_AT: 'renamed:2' },
  });
  assert.equal(killed.status, null);
  assert.equal(killed.signal, 'SIGKILL');
  assert.equal(fs.readFileSync(path.join(docroot, 'status', 'index.html'), 'utf8'), 'next:status/index.html');
  const { recoverWorkspace } = installer();
  recoverWorkspace(docroot, custodyDir);
  for (const [root, dest] of names) {
    assert.equal(fs.readFileSync(path.join(docroot, root, dest), 'utf8'), `original:${root}/${dest}`);
  }
  assert.equal(fs.existsSync(path.join(docroot, 'status', asset)), false);

  const again = spawnSync(process.execPath, [script, 'install', spec], {
    env: { ...process.env, V231_KILL_AT: 'journaled:6' },
  });
  assert.equal(again.status, null);
  assert.equal(again.signal, 'SIGKILL');
  assert.deepEqual(fs.readFileSync(path.join(docroot, 'status', asset)), assetBody);
  recoverWorkspace(docroot, custodyDir);
  for (const [root, dest] of names) {
    assert.equal(fs.readFileSync(path.join(docroot, root, dest), 'utf8'), `original:${root}/${dest}`);
  }
  assert.deepEqual(fs.readFileSync(path.join(docroot, 'status', asset)), assetBody);
});

test('V232 inverse retains a newly introduced content-addressed asset for open tabs',t=>{
  const {docroot,custodyDir,old,row}=releaseFixture(t);
  const {installWorkspace,rollbackWorkspace}=installer();
  const bytes=Buffer.from('synthetic asset');
  const name='monitoring-settings.v232-'+sha256(bytes).slice(0,12)+'.js';
  installWorkspace({docroot,custodyDir,destinations:[
    row('status',name,bytes.toString()),row('status','health.html','new')
  ]});
  rollbackWorkspace(docroot,custodyDir);
  assert.equal(fs.readFileSync(old,'utf8'),'original');
  assert.deepEqual(fs.readFileSync(path.join(docroot,'status',name)),bytes);
});

for (const damage of ['corrupt', 'missing']) {
  test(`V233 refuses ${damage} early custody before restoring any destination`, (t) => {
    const { docroot, custodyDir, old, row } = releaseFixture(t);
    const { installWorkspace, rollbackWorkspace } = installer();
    const second = path.join(docroot, 'dashboard', 'index.html');
    const added = path.join(docroot, 'status', 'login.html');
    fs.writeFileSync(second, 'previous dashboard');
    installWorkspace({ docroot, custodyDir, destinations: [
      row('status', 'health.html', 'new health'),
      row('dashboard', 'index.html', 'new dashboard'),
      row('status', 'login.html', 'new login'),
    ] });
    const preimage = path.join(custodyDir, '0.preimage');
    if (damage === 'corrupt') fs.writeFileSync(preimage, 'corrupt health');
    else fs.unlinkSync(preimage);
    const journal = fs.readFileSync(path.join(custodyDir, 'journal.json'));
    assert.throws(() => rollbackWorkspace(docroot, custodyDir), /custody drift|ENOENT/);
    assert.equal(fs.readFileSync(old, 'utf8'), 'new health');
    assert.equal(fs.readFileSync(second, 'utf8'), 'new dashboard');
    assert.equal(fs.readFileSync(added, 'utf8'), 'new login');
    assert.deepEqual(fs.readFileSync(path.join(custodyDir, 'journal.json')), journal);
  });
}
