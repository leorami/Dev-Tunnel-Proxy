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

test('V235 normalizes all non-workspace proxy and hardened api runtime settings and drops secrets', () => {
  const { normalizeObservedApi } = require('../../scripts/v234-managed-workspace-snapshot.cjs');
  const source = '/fixture/owner-checkout';
  const proxyInspect = {
    Id: 'a'.repeat(64),
    Name: '/dev-proxy',
    Image: `sha256:${'e'.repeat(64)}`,
    Config: {
      Image: `rc1cutoverdisp-proxy@sha256:${'e'.repeat(64)}`,
      User: '',
      Entrypoint: ['/docker-entrypoint.sh'],
      Cmd: ['sh', '/entrypoint.sh'],
      WorkingDir: '',
      ExposedPorts: { '443/tcp': {}, '80/tcp': {} },
      Labels: { 'com.docker.compose.project': 'rc1cutoverdisp', 'com.docker.compose.service': 'proxy', maintainer: 'NGINX' },
      Env: ['ADMIN_PASSWORD=super-secret-proxy-value', 'NGINX_VERSION=1.25.5'],
    },
    HostConfig: {
      Privileged: false,
      ReadonlyRootfs: false,
      CapAdd: null,
      CapDrop: null,
      SecurityOpt: null,
      IpcMode: 'private',
      CgroupnsMode: 'private',
      NetworkMode: 'devproxy',
      LogConfig: { Type: 'json-file', Config: {} },
      RestartPolicy: { Name: 'unless-stopped', MaximumRetryCount: 0 },
      PortBindings: { '80/tcp': [{ HostIp: '127.0.0.1', HostPort: '8080' }], '443/tcp': [{ HostIp: '127.0.0.1', HostPort: '443' }] },
    },
    NetworkSettings: { Networks: { devproxy: { IPAddress: '172.18.0.2', Aliases: ['dev-proxy', 'proxy'], IPAMConfig: null } } },
    Mounts: [
      { Type: 'bind', Source: '/fixture/overlay/nginx.production.conf', Destination: '/etc/nginx/nginx.conf', RW: false },
      { Type: 'bind', Source: `${source}/.artifacts`, Destination: '/usr/share/nginx/html/.artifacts', RW: true },
      { Type: 'bind', Source: `${source}/dashboard/public`, Destination: '/usr/share/nginx/html/dashboard', RW: false },
      { Type: 'bind', Source: `${source}/status`, Destination: '/usr/share/nginx/html/status', RW: false },
    ],
  };
  const proxyNorm = normalizeObservedProxy(proxyInspect);
  assert.deepEqual(proxyNorm.currentProxy.entrypoint, ['/docker-entrypoint.sh']);
  assert.deepEqual(proxyNorm.currentProxy.cmd, ['sh', '/entrypoint.sh']);
  assert.deepEqual(proxyNorm.currentProxy.exposedPorts, ['443/tcp', '80/tcp']);
  assert.equal(proxyNorm.currentProxy.networkSettings.devproxy.ipAddress, '172.18.0.2');
  assert.deepEqual(proxyNorm.currentProxy.networkSettings.devproxy.aliases, ['dev-proxy', 'proxy']);
  assert.equal(proxyNorm.currentProxy.labels['com.docker.compose.service'], 'proxy');
  assert.equal(JSON.stringify(proxyNorm).includes('super-secret-proxy-value'), false);

  const apiInspect = {
    Id: 'b'.repeat(64),
    Name: '/dev-proxy-config-api',
    Image: `sha256:${'f'.repeat(64)}`,
    Config: {
      Image: `sha256:${'f'.repeat(64)}`,
      User: '504:20',
      Entrypoint: ['docker-entrypoint.sh'],
      Cmd: ['sh', '-ec', 'node scripts/rc2-create-api-spool.cjs; node utils/notificationsAPI.js & exec node utils/proxyConfigAPI.js'],
      WorkingDir: '/app',
      ExposedPorts: { '3001/tcp': {}, '3002/tcp': {} },
      Labels: {},
      Env: [
        'NODE_ENV=production',
        'DEVPROXY_TRUSTED_ORIGINS=https://private-origin.invalid',
        'ADMIN_PASSWORD=super-secret-api-value',
      ],
    },
    HostConfig: {
      Privileged: false,
      ReadonlyRootfs: true,
      CapAdd: null,
      CapDrop: ['ALL'],
      SecurityOpt: ['no-new-privileges:true'],
      IpcMode: 'private',
      CgroupnsMode: 'private',
      NetworkMode: 'devproxy',
      LogConfig: { Type: 'local', Config: {} },
      Tmpfs: { '/tmp': 'rw,nosuid,nodev,size=64m' },
      RestartPolicy: { Name: 'unless-stopped', MaximumRetryCount: 0 },
      PortBindings: {
        '3001/tcp': [{ HostIp: '127.0.0.1', HostPort: '3001' }],
        '3002/tcp': [{ HostIp: '127.0.0.1', HostPort: '3002' }],
      },
    },
    NetworkSettings: { Networks: { devproxy: { IPAddress: '172.18.0.6', Aliases: ['proxy-config-api'], IPAMConfig: null } } },
    Mounts: [
      { Type: 'bind', Source: '/fixture/api-app', Destination: '/app', RW: false },
      { Type: 'bind', Source: `${source}/.artifacts`, Destination: '/app/.artifacts', RW: true },
      { Type: 'bind', Source: `${source}/.env`, Destination: '/app/.env', RW: false },
      { Type: 'bind', Source: `${source}/apps`, Destination: '/app/apps', RW: true },
      { Type: 'bind', Source: `${source}/overrides`, Destination: '/app/overrides', RW: true },
      { Type: 'bind', Source: '/fixture/activation.secret', Destination: '/app/.artifacts/rc2-activation.secret', RW: false },
      { Type: 'bind', Source: '/fixture/host-share', Destination: '/app/.artifacts/rc2-ipc', RW: true },
      { Type: 'bind', Source: `${source}/build/sites-enabled`, Destination: '/app/build/sites-enabled', RW: true },
    ],
  };
  const apiNorm = normalizeObservedApi(apiInspect);
  assert.equal(apiNorm.productionChangeAuthorized, false);
  assert.equal(apiNorm.currentApi.user, '504:20');
  assert.equal(apiNorm.currentApi.security.readonlyRootfs, true);
  assert.deepEqual(apiNorm.currentApi.networkSettings.devproxy.aliases, ['proxy-config-api']);
  assert.equal(JSON.stringify(apiNorm).includes('super-secret-api-value'), false);
  assert.equal(JSON.stringify(apiNorm).includes('private-origin.invalid'), false);
  const badRoot = structuredClone(apiInspect);
  badRoot.Config.User = '0:0';
  assert.throws(() => normalizeObservedApi(badRoot), /nonroot/);
  const badPort = structuredClone(apiInspect);
  badPort.HostConfig.PortBindings['3001/tcp'][0].HostIp = '0.0.0.0';
  assert.throws(() => normalizeObservedApi(badPort), /loopback/);
});

test('V235 pinned READY SHA-256 and manifest/plan bindings fail closed on any drift, and packet binds executable commands', () => {
  const {
    normalizeObservedApi, compareApiClosures, prepareApiRuntimeRoot, buildPrivateOperatorPacket,
  } = require('../../scripts/v234-managed-workspace-snapshot.cjs');
  const { sha256 } = require('../../scripts/v224-release-package.cjs');
  const { root, owner, managed, input } = harness();
  try {
    const described = readSnapshotPlan(input);
    const stageApi = path.join(root, 'stage-api');
    const runtimeApi = path.join(root, 'runtime-api');
    const staleApi = path.join(root, 'stale-api');
    fs.mkdirSync(stageApi, { mode: 0o700 });
    fs.mkdirSync(runtimeApi, { mode: 0o700 });
    fs.mkdirSync(staleApi, { mode: 0o700 });
    fs.mkdirSync(path.join(stageApi, 'utils'), { recursive: true });
    fs.mkdirSync(path.join(stageApi, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(stageApi, 'utils', 'proxyConfigAPI.js'), 'new-api');
    fs.writeFileSync(path.join(stageApi, 'utils', 'reports-read.cjs'), 'reports-read');
    fs.writeFileSync(path.join(stageApi, 'README.md'), 'new-readme');
    const manifest = {
      digest: 'b'.repeat(64),
      closure: [
        { path: 'utils/proxyConfigAPI.js', sha256: sha256(Buffer.from('new-api')) },
        { path: 'utils/reports-read.cjs', sha256: sha256(Buffer.from('reports-read')) },
      ],
      reviewedDocs: [{ path: 'README.md', sha256: sha256(Buffer.from('new-readme')) }],
    };
    prepareApiRuntimeRoot({ stageApiSource: stageApi, targetDir: runtimeApi, manifest });
    assert.equal(compareApiClosures({ manifest, runningApiRoot: runtimeApi }).replacementRequired, false);

    fs.mkdirSync(path.join(staleApi, 'utils'), { recursive: true });
    fs.writeFileSync(path.join(staleApi, 'utils', 'proxyConfigAPI.js'), 'old-api');
    fs.writeFileSync(path.join(staleApi, 'README.md'), 'old-readme');
    const cmp = compareApiClosures({ manifest, runningApiRoot: staleApi });
    assert.equal(cmp.replacementRequired, true);
    assert.deepEqual(cmp.missingClosureFiles.map((f) => f.path), ['utils/reports-read.cjs']);
    assert.deepEqual(cmp.differingClosureFiles.map((f) => f.path), ['utils/proxyConfigAPI.js']);

    const sharedArtifacts = path.join(root, 'shared-artifacts');
    const sharedApps = path.join(root, 'shared-apps');
    const sharedOverrides = path.join(root, 'shared-overrides');
    const sharedSites = path.join(root, 'shared-sites');
    const sharedIpc = path.join(root, 'shared-ipc');
    const sharedSecret = path.join(root, 'activation.secret');
    const sharedEnv = path.join(root, 'owner.env');
    for (const d of [sharedArtifacts, sharedApps, sharedOverrides, sharedSites, sharedIpc]) fs.mkdirSync(d, { mode: 0o755 });
    fs.mkdirSync(path.join(sharedArtifacts, 'rc2-ipc'), { mode: 0o755 });
    fs.writeFileSync(path.join(sharedArtifacts, 'rc2-activation.secret'), 'mountpoint', { mode: 0o600 });
    fs.writeFileSync(sharedSecret, 'secret', { mode: 0o600 });
    fs.writeFileSync(sharedEnv, 'ADMIN_PASSWORD=test-fixture-secret\n', { mode: 0o600 });

    const proxyInspect = {
      Id: 'a'.repeat(64),
      Name: '/dev-proxy',
      Config: {
        Image: `rc1cutoverdisp-proxy@sha256:${'e'.repeat(64)}`,
        User: '',
        Entrypoint: ['/docker-entrypoint.sh'],
        Cmd: ['sh', '/entrypoint.sh'],
        Labels: { 'com.docker.compose.service': 'proxy' },
        Env: [],
      },
      HostConfig: {
        Privileged: false,
        ReadonlyRootfs: false,
        RestartPolicy: { Name: 'unless-stopped' },
        PortBindings: { '80/tcp': [{ HostIp: '127.0.0.1', HostPort: '8080' }] },
      },
      NetworkSettings: { Networks: { devproxy: { IPAddress: '172.18.0.2', Aliases: ['dev-proxy', 'proxy'], IPAMConfig: null } } },
      Mounts: [
        { Type: 'bind', Source: path.join(owner, 'status'), Destination: '/usr/share/nginx/html/status', RW: false },
        { Type: 'bind', Source: path.join(owner, 'dashboard', 'public'), Destination: '/usr/share/nginx/html/dashboard', RW: false },
        { Type: 'bind', Source: path.join(root, 'nginx.conf'), Destination: '/etc/nginx/nginx.conf', RW: false },
      ],
    };
    const apiInspect = {
      Id: 'c'.repeat(64),
      Name: '/dev-proxy-config-api',
      Config: {
        Image: `sha256:${'d'.repeat(64)}`,
        User: '504:20',
        Entrypoint: ['docker-entrypoint.sh'],
        Cmd: ['sh', '-ec', 'node scripts/rc2-create-api-spool.cjs; node utils/notificationsAPI.js & exec node utils/proxyConfigAPI.js'],
        WorkingDir: '/app',
        Env: ['ADMIN_PASSWORD=fixture-hidden'],
      },
      HostConfig: {
        Privileged: false,
        ReadonlyRootfs: true,
        CapDrop: ['ALL'],
        SecurityOpt: ['no-new-privileges:true'],
        Tmpfs: { '/tmp': 'rw,nosuid,nodev,size=64m' },
        RestartPolicy: { Name: 'unless-stopped' },
        PortBindings: { '3001/tcp': [{ HostIp: '127.0.0.1', HostPort: '3001' }], '3002/tcp': [{ HostIp: '127.0.0.1', HostPort: '3002' }] },
      },
      NetworkSettings: { Networks: { devproxy: { IPAddress: '172.18.0.6', Aliases: ['proxy-config-api'], IPAMConfig: null } } },
      Mounts: [
        { Type: 'bind', Source: staleApi, Destination: '/app', RW: false },
        { Type: 'bind', Source: sharedArtifacts, Destination: '/app/.artifacts', RW: true },
        { Type: 'bind', Source: sharedEnv, Destination: '/app/.env', RW: false },
        { Type: 'bind', Source: sharedApps, Destination: '/app/apps', RW: true },
        { Type: 'bind', Source: sharedOverrides, Destination: '/app/overrides', RW: true },
        { Type: 'bind', Source: sharedSecret, Destination: '/app/.artifacts/rc2-activation.secret', RW: false },
        { Type: 'bind', Source: sharedIpc, Destination: '/app/.artifacts/rc2-ipc', RW: true },
        { Type: 'bind', Source: sharedSites, Destination: '/app/build/sites-enabled', RW: true },
      ],
    };
    const obsProxy = normalizeObservedProxy(proxyInspect);
    const obsApi = normalizeObservedApi(apiInspect);
    const planInput = { ...input, currentProxy: obsProxy.currentProxy };
    const planDesc = readSnapshotPlan(planInput);
    const prepared = prepareManagedSnapshots({
      ...planInput,
      expectedObservationDigest: planDesc.observationDigest,
      expectedCandidateDigest: planDesc.candidateDigest,
      writePlan: true,
      operatorPacketInput: {
        observedProxy: obsProxy,
        observedApi: obsApi,
        sourceCommit: '1'.repeat(40),
        proxyCidFile: path.join(managed, 'proxy.cid'),
        proxyPreimageName: 'dev-proxy-v235-preimage-test',
        apiRuntimeRoot: runtimeApi,
        apiEnvFile: sharedEnv,
        apiCidFile: path.join(managed, 'api.cid'),
        apiPreimageName: 'dev-proxy-config-api-v235-preimage-test',
        historicalRetainedApiIds: ['2'.repeat(64)],
        loadedProxyApiSha256: sha256(Buffer.from('old-api')),
        apiClosureComparison: cmp,
      },
    });
    assert.match(prepared.packetSha256, /^[a-f0-9]{64}$/);
    const verified = verifyManagedSnapshots(managed, prepared.readySha256, {
      beforeGeneration: planDesc.beforeGeneration,
      nextGeneration: planDesc.nextGeneration,
      manifestDigest: 'b'.repeat(64),
      observationDigest: planDesc.observationDigest,
      candidateDigest: planDesc.candidateDigest,
      planSha256: prepared.planSha256,
      bindingDigest: prepared.bindingDigest,
      packetSha256: prepared.packetSha256,
    });
    assert.equal(verified.beforeGeneration, planDesc.beforeGeneration);

    const planJson = JSON.parse(fs.readFileSync(path.join(managed, 'PLAN.json'), 'utf8'));
    assert.equal(planJson.packet.productionChangeAuthorized, false);
    assert.equal(planJson.packet.liveAttested, false);
    assert.equal(planJson.packet.apiReplacementRequired, true);
    assert.ok(planJson.packet.forward.some((step) => step.id === 'api-create-candidate' && step.command.includes('--read-only')));
    assert.ok(planJson.packet.forward.some((step) => step.id === 'proxy-start-candidate' && step.exposureBoundary === 'EXPOSED_FROM_FIRST_START'));
    assert.ok(planJson.packet.inverses.postExposureRollback.some((step) => step.id === 'proxy-post-exposure-create-managed-baseline' && step.shell.includes(planDesc.beforeGeneration)));
    assert.ok(planJson.packet.inverses.preExposureRecovery.some((step) => step.id === 'proxy-pre-exposure-start-retained' && step.command.includes(obsProxy.containerId)));
    assert.ok(planJson.packet.inverses.postExposureRollback.some((step) => step.id === 'api-inverse-start-retained' && step.command.includes(obsApi.containerId)));
    // Every destructive candidate operation is bound to a separately observed
    // candidate ID, never to a canonical name that may still hold the preimage.
    const steps = [...planJson.packet.forward, ...planJson.packet.inverses.preExposureRecovery,
      ...planJson.packet.inverses.postExposureRollback];
    for (const step of steps.filter(s => /(?:candidate|unstarted|inspect-before-start|disable-restart)/.test(s.id) && ['rm','stop','update','start','inspect'].includes(s.command[1]))) {
      assert.ok(step.candidateIdentity, step.id);
      assert.ok(!step.command.includes('dev-proxy') && !step.command.includes('dev-proxy-config-api'), step.id);
      assert.ok(!step.command.some(arg=>arg.includes('$(cat')), step.id);
    }
    assert.ok(planJson.packet.inverses.apiOnlyRecovery, 'API failure before proxy migration needs its own inverse');
    assert.ok(planJson.packet.inverses.apiOnlyRecovery.every(step=>!step.id.startsWith('proxy-')));
    const postIds = planJson.packet.inverses.postExposureRollback.map((s) => s.id);
    assert.ok(postIds.indexOf('api-inverse-start-retained') < postIds.indexOf('proxy-post-exposure-start-managed-baseline'));
    const preIds = planJson.packet.inverses.preExposureRecovery.map((s) => s.id);
    assert.ok(preIds.indexOf('api-inverse-start-retained') < preIds.indexOf('proxy-pre-exposure-start-retained'));
    assert.equal(JSON.stringify(planJson).includes('fixture-hidden'), false);
    assert.throws(() => executeProductionCutover(), /production change is not authorized/);

    assert.throws(() => verifyManagedSnapshots(managed, '0'.repeat(64), { planSha256: prepared.planSha256 }), /receipt drift/);
    assert.throws(() => verifyManagedSnapshots(managed, prepared.readySha256, { manifestDigest: '0'.repeat(64) }), /manifestDigest pin mismatch/);
    assert.throws(() => verifyManagedSnapshots(managed, prepared.readySha256, { planSha256: '0'.repeat(64) }), /plan drift/);
    assert.throws(() => verifyManagedSnapshots(managed, prepared.readySha256, { packetSha256: '0'.repeat(64) }), /packet sha256 mismatch/);
    fs.rmSync(path.join(managed, 'PLAN.json'));
    assert.throws(() => verifyManagedSnapshots(managed, prepared.readySha256, { bindingDigest: prepared.bindingDigest }), /plan missing/);

    // Also verify buildPrivateOperatorPacket directly refuses historical API container as immediate inverse.
    assert.throws(() => buildPrivateOperatorPacket({
      observedProxy: obsProxy,
      observedApi: { ...obsApi, containerId: '2'.repeat(64) },
      manifestDigest: 'b'.repeat(64),
      ready: {
        beforeGeneration: planDesc.beforeGeneration,
        nextGeneration: planDesc.nextGeneration,
        observationDigest: planDesc.observationDigest,
        candidateDigest: planDesc.candidateDigest,
      },
      readySha256: prepared.readySha256,
      plan: prepared.plan,
      managedRoot: managed,
      proxyCidFile: path.join(managed, 'proxy.cid'),
      apiRuntimeRoot: runtimeApi,
      apiEnvFile: sharedEnv,
      apiCidFile: path.join(managed, 'api.cid'),
      historicalRetainedApiIds: ['2'.repeat(64)],
      loadedProxyApiSha256: sha256(Buffer.from('old-api')),
      apiClosureComparison: cmp,
    }), /api immediate preimage binding refused/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('V236 candidate recovery refuses preimage, foreign name, ambiguous journal and missing candidate',()=>{
 const {resolveCandidateOperatorStep}=require('../../scripts/v234-managed-workspace-snapshot.cjs');
 const original='a'.repeat(64), candidate='b'.repeat(64), foreign='c'.repeat(64);
 const step={command:['docker','rm','-f','@candidate-id'],candidateIdentity:{
   retainedId:original,canonicalName:'dev-proxy',cidfile:'/fixture/proxy.cid'}};
 const evidence={candidateId:candidate,canonicalId:candidate,retainedId:original,
   retainedPresent:true,journalConfirmed:true};
 assert.deepEqual(resolveCandidateOperatorStep(step,evidence),['docker','rm','-f',candidate]);
 assert.throws(()=>resolveCandidateOperatorStep({...step,requiresUnstarted:true},evidence),/candidate identity refused/);
 assert.deepEqual(resolveCandidateOperatorStep({...step,requiresUnstarted:true},{...evidence,candidateNeverStarted:true}),['docker','rm','-f',candidate]);
 for(const mismatch of [
   {candidateId:original,canonicalId:original},
   {canonicalId:foreign},
   {candidateId:null,canonicalId:original},
   {retainedPresent:false},
   {journalConfirmed:false},
   {retainedId:foreign},
 ]) assert.throws(()=>resolveCandidateOperatorStep(step,{...evidence,...mismatch}),/candidate identity refused/);
});
