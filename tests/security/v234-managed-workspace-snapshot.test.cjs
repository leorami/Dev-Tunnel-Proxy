'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  normalizeObservedProxy, readSnapshotPlan, prepareManagedSnapshots, verifyManagedSnapshots,
  staticSwitchDecision, removalAllowed, executeProductionCutover,
} = require('../../scripts/v234-managed-workspace-snapshot.cjs');

function realTemp() {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'v234-unit-')));
}

function page(marker, asset) {
  return `<!doctype html><title>${marker}</title><link rel="stylesheet" href="${asset}"><img src="/status/assets/logo.svg">`;
}

function writeDocs(root, marker, asset) {
  fs.mkdirSync(path.join(root, 'status', 'assets'), { recursive: true });
  fs.mkdirSync(path.join(root, 'dashboard'), { recursive: true });
  for (const [name, label] of [['index.html', 'index'], ['login.html', 'login'], ['status.html', 'status'], ['health.html', 'health'], ['reports.html', 'reports']]) {
    fs.writeFileSync(path.join(root, 'status', name), page(`${marker}-${label}`, asset));
  }
  fs.writeFileSync(path.join(root, 'dashboard', 'index.html'), page(`${marker}-dashboard`, asset));
  fs.writeFileSync(path.join(root, 'status', 'assets', 'logo.svg'), 'svg-logo');
}

function harness() {
  const root = realTemp();
  const owner = path.join(root, 'checkout');
  const managed = path.join(root, 'managed workspace');
  const api = path.join(root, 'api-source');
  const packaged = path.join(root, 'package');
  fs.mkdirSync(path.join(owner, 'status'), { recursive: true });
  fs.mkdirSync(path.join(owner, 'dashboard', 'public'), { recursive: true });
  fs.mkdirSync(api, { mode: 0o700 });
  fs.mkdirSync(managed, { recursive: true, mode: 0o700 });
  fs.chmodSync(managed, 0o700);
  writeDocs(path.join(root, 'base'), 'baseline', '/status/common.v225-aaaaaaaaaaaa.css');
  writeDocs(packaged, 'candidate', '/status/common.v230-bbbbbbbbbbbb.css');
  fs.cpSync(path.join(root, 'base', 'status'), path.join(owner, 'status'), { recursive: true });
  fs.cpSync(path.join(root, 'base', 'dashboard'), path.join(owner, 'dashboard', 'public'), { recursive: true });
  fs.writeFileSync(path.join(owner, 'status', 'common.v225-aaaaaaaaaaaa.css'), 'asset-old');
  fs.writeFileSync(path.join(packaged, 'status', 'common.v230-bbbbbbbbbbbb.css'), 'asset-new');
  fs.writeFileSync(path.join(owner, 'status', 'secret.env'), 'do-not-copy');
  fs.writeFileSync(path.join(owner, 'keep.txt'), 'unchanged');
  const nginxFile = path.join(root, 'nginx.conf');
  fs.writeFileSync(nginxFile, 'fixture');
  const bind = (source, target, readOnly = true) => ({ type: 'bind', source, target, read_only: readOnly, bind: { create_host_path: false } });
  const currentProxy = {
    image: `example/proxy@sha256:${'e'.repeat(64)}`,
    container_name: 'dev-proxy',
    ports: ['127.0.0.1:8080:80'],
    networks: ['devproxy'],
    restart: 'unless-stopped',
    volumes: [
      bind(path.join(owner, 'status'), '/usr/share/nginx/html/status'),
      bind(path.join(owner, 'dashboard', 'public'), '/usr/share/nginx/html/dashboard'),
      bind(nginxFile, '/etc/nginx/nginx.conf'),
    ],
  };
  const input = {
    baselineDirs: { status: path.join(owner, 'status'), dashboard: path.join(owner, 'dashboard', 'public') },
    candidateDirs: { status: path.join(packaged, 'status'), dashboard: path.join(packaged, 'dashboard') },
    managedRoot: managed,
    ownerCheckout: owner,
    apiSource: api,
    currentProxy,
    observedContainerId: 'a'.repeat(64),
    manifestDigest: 'b'.repeat(64),
  };
  return { root, owner, managed, input };
}

test('V234 normalizes the observed proxy and drops environment values', () => {
  const source = '/fixture/owner-checkout';
  const inspect = {
    Id: 'a'.repeat(64),
    Name: '/dev-proxy',
    Image: `sha256:${'e'.repeat(64)}`,
    Config: { Image: `rc1cutoverdisp-proxy@sha256:${'e'.repeat(64)}`, User: '', Env: ['ADMIN_PASSWORD=super-secret-value'] },
    HostConfig: {
      Privileged: false,
      ReadonlyRootfs: false,
      CapDrop: null,
      RestartPolicy: { Name: 'unless-stopped' },
      PortBindings: { '80/tcp': [{ HostIp: '127.0.0.1', HostPort: '8080' }], '443/tcp': [{ HostIp: '127.0.0.1', HostPort: '443' }] },
    },
    NetworkSettings: { Networks: { devproxy: { IPAddress: '172.18.0.2', Aliases: ['dev-proxy', 'proxy'] } } },
    Mounts: [
      { Type: 'bind', Source: '/fixture/Application Support/overlay/nginx.conf', Destination: '/etc/nginx/nginx.conf', RW: false },
      { Type: 'bind', Source: `${source}/.artifacts`, Destination: '/usr/share/nginx/html/.artifacts', RW: true },
      { Type: 'bind', Source: `${source}/dashboard/public`, Destination: '/usr/share/nginx/html/dashboard', RW: false },
      { Type: 'bind', Source: `${source}/status`, Destination: '/usr/share/nginx/html/status', RW: false },
    ],
  };
  const normalized = normalizeObservedProxy(inspect);
  assert.equal(normalized.productionChangeAuthorized, false);
  assert.equal(JSON.stringify(normalized).includes('super-secret-value'), false);
  assert.equal(normalized.currentProxy.volumes[3].bind.create_host_path, false);
  assert.equal(normalized.currentProxy.security.privileged, false);
});

test('V234 prepares distinct snapshot generations and refuses drift, conflict, overlap and production execution', () => {
  const { root, owner, managed, input } = harness();
  try {
    fs.rmSync(path.join(input.candidateDirs.status, 'assets', 'logo.svg'));
    const described = readSnapshotPlan(input);
    assert.notEqual(described.beforeGeneration, described.nextGeneration);
    assert.equal(described.productionChangeAuthorized, false);
    assert.equal(described.plan.liveAttested, false);
    assert.ok(described.hashedUnion.includes('common.v225-aaaaaaaaaaaa.css'));
    assert.ok(described.hashedUnion.includes('common.v230-bbbbbbbbbbbb.css'));
    const prepared = prepareManagedSnapshots({
      ...input,
      expectedObservationDigest: described.observationDigest,
      expectedCandidateDigest: described.candidateDigest,
      writePlan: true,
    });
    const ready = verifyManagedSnapshots(managed);
    assert.equal(ready.beforeGeneration, prepared.beforeGeneration);
    assert.equal(fs.existsSync(path.join(managed, 'generations', ready.beforeGeneration, 'status', 'secret.env')), false);
    assert.equal(fs.existsSync(path.join(managed, 'generations', ready.nextGeneration, 'status', 'common.v225-aaaaaaaaaaaa.css')), true);
    assert.equal(fs.existsSync(path.join(managed, 'generations', ready.beforeGeneration, 'status', 'common.v230-bbbbbbbbbbbb.css')), true);
    assert.equal(fs.readFileSync(path.join(owner, 'keep.txt'), 'utf8'), 'unchanged');
    assert.equal(fs.readFileSync(path.join(managed, 'PLAN.json'), 'utf8').includes('productionChangeAuthorized'), true);
    assert.equal(staticSwitchDecision({ apiVerified: false, snapshotsReady: true, observationFresh: true }).switchStatic, false);
    assert.equal(removalAllowed({ role: 'retained', candidateVerified: false }), false);
    assert.throws(() => executeProductionCutover(), /production change is not authorized/);
    const other = path.join(root, 'other-managed');
    fs.mkdirSync(other, { mode: 0o700 });
    fs.writeFileSync(path.join(owner, 'status', 'index.html'), 'changed-after-observation');
    assert.throws(() => prepareManagedSnapshots({
      ...input,
      managedRoot: other,
      expectedObservationDigest: described.observationDigest,
      expectedCandidateDigest: described.candidateDigest,
    }), /stale baseline observation/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('V234 refuses conflicting hashed names, symlinks and a managed root inside the checkout', () => {
  const { root, input } = harness();
  try {
    fs.writeFileSync(path.join(input.candidateDirs.status, 'common.v225-aaaaaaaaaaaa.css'), 'different-bytes');
    assert.throws(() => readSnapshotPlan(input), /hashed asset conflict/);
    fs.rmSync(path.join(input.candidateDirs.status, 'common.v225-aaaaaaaaaaaa.css'));
    const link = path.join(input.baselineDirs.status, 'assets', 'logo.svg');
    fs.rmSync(link);
    fs.symlinkSync('/tmp', link);
    assert.throws(() => readSnapshotPlan(input), /symlink refused|SNAPSHOT_REFUSED/);
    fs.unlinkSync(link);
    fs.writeFileSync(link, 'svg-logo');
    const nested = path.join(input.ownerCheckout, 'nested-managed');
    fs.mkdirSync(nested, { mode: 0o700 });
    assert.throws(() => readSnapshotPlan({ ...input, managedRoot: nested }), /managed root overlap|git checkout|SNAPSHOT_REFUSED/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('V235 snapshot verification rejects omitted inventory, changed generation, and unlisted files',()=>{
  for(const damage of ['empty','omitted','generation','extra','hashed-bytes']){
    const {root,managed,input}=harness();
    try{
      const described=readSnapshotPlan(input);
      const ready=prepareManagedSnapshots({...input,expectedObservationDigest:described.observationDigest,expectedCandidateDigest:described.candidateDigest});
      const file=path.join(managed,'READY.json');
      const data=JSON.parse(fs.readFileSync(file,'utf8'));
      const candidate=path.join(managed,'generations',ready.nextGeneration);
      if(damage==='empty'){data.baseline=[];data.candidate=[];data.hashedUnion=[];}
      if(damage==='omitted')data.candidate=data.candidate.filter(r=>r.dest!=='health.html');
      if(damage==='generation'){
        const altered='f'.repeat(64);
        fs.renameSync(candidate,path.join(managed,'generations',altered));
        data.nextGeneration=altered;
      }
      if(damage==='extra')fs.writeFileSync(path.join(candidate,'status','unlisted.env'),'synthetic unlisted');
      if(damage==='hashed-bytes'){
        const asset='common.v230-bbbbbbbbbbbb.css';
        data.candidate=data.candidate.filter(r=>r.dest!==asset);
        fs.writeFileSync(path.join(candidate,'status',asset),'wrong asset');
      }
      fs.writeFileSync(file,JSON.stringify(data));
      assert.throws(()=>verifyManagedSnapshots(managed),/snapshot|generation|inventory|hashed/i,damage);
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  }
});

test('V235 first migration fallback uses managed baseline once candidate assets have been exposed',()=>{
  const {selectWorkspaceInverse}=require('../../scripts/v234-managed-workspace-snapshot.cjs');
  const base={retainedMountsManaged:false,candidateExposed:false,retainedAvailable:true,baselineVerified:true};
  assert.equal(selectWorkspaceInverse(base),'restore-retained-proxy');
  assert.equal(selectWorkspaceInverse({...base,candidateExposed:true}),'recreate-managed-baseline');
  assert.equal(selectWorkspaceInverse({...base,retainedAvailable:false}),'recreate-managed-baseline');
  assert.equal(selectWorkspaceInverse({...base,candidateExposed:true,baselineVerified:false}),'refuse');
  assert.equal(selectWorkspaceInverse({...base,retainedMountsManaged:true,candidateExposed:true}),'restore-retained-proxy');
});
