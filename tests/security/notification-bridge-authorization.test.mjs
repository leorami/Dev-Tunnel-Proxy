/** DEVPROXY-P0 RED: pure authorization contracts. NEVER invoke Messages or launchctl. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { authorizeBridgeRequest, resolveAllowedOrigins } = require('../../macos/notifications-bridge-auth.cjs');
const secret = 'very-long-local-notifications-token-' + 'x'.repeat(40);
const port=17888;
const allowed=resolveAllowedOrigins('https://trusted.example');
const auth=(method,path,headers={})=>authorizeBridgeRequest({method,url:path,headers},{
  token:secret,port,allowedOrigins:allowed,
});
const bearer={host:'127.0.0.1:17888',authorization:'Bearer '+secret};
test('all privilege-bearing local OS endpoints fail closed without an authenticated bearer',()=>{
 for(const method of ['GET','POST']){
  for(const path of ['/service/status','/service/install','/service/uninstall','/test']){
   const r=auth(method,path,{host:'127.0.0.1:17888'});
   assert.equal(r.allowed,false,method+' '+path);
   assert.equal(r.status,401);
  }
 }
});
test('a correct bearer cannot override an untrusted or missing localhost Host',()=>{
 for(const host of ['evil.test','127.0.0.1.evil.test:17888','127.0.0.1:4000','[::1]:17888',null]){
  const r=auth('POST','/service/install',{authorization:'Bearer '+secret,...host?{host}:{}});
  assert.equal(r.allowed,false,String(host));
  assert.equal(r.status,403);
 }
});
test('allowed origins are exact, not suffix/domain/reflection or wildcard matches',()=>{
 for(const origin of ['https://trusted.example.evil.tld','https://evil.test','null','file://','http://trusted.example','https://trusted.example:8443']){
  const r=auth('POST','/test',{...bearer,origin});
  assert.equal(r.allowed,false,origin);
  assert.equal(r.status,403);
  assert.equal(r.corsOrigin,null);
 }
 const r=auth('POST','/test',{...bearer,origin:'https://trusted.example'});
 assert.equal(r.allowed,true);
 assert.equal(r.corsOrigin,'https://trusted.example');
 assert.equal(auth('POST','/test',bearer).allowed,true,'valid authenticated nonbrowser operator allowed');
});
test('local UI origins are exact and preflight never grants authority',()=>{
 const origins=['http://localhost','http://127.0.0.1','http://localhost:8080','http://127.0.0.1:8080','https://localhost','https://127.0.0.1','https://localhost:8443','https://127.0.0.1:8443'];
 for(const origin of origins){
  const p=auth('OPTIONS','/service/install',{host:'127.0.0.1:17888',origin,'access-control-request-method':'POST','access-control-request-headers':'authorization,content-type'});
  assert.equal(p.allowed,true,origin);
  assert.equal(p.isPreflight,true);
  assert.equal(p.corsOrigin,origin);
  assert.equal(auth('POST','/service/install',{host:'127.0.0.1:17888',origin}).allowed,false,'preflight does not convey authentication');
 }
 for(const origin of ['https://evil.test','null']){
  const p=auth('OPTIONS','/service/install',{host:'127.0.0.1:17888',origin,'access-control-request-method':'POST','access-control-request-headers':'authorization,content-type'});
  assert.equal(p.allowed,false);
  assert.equal(p.corsOrigin,null);
 }
});
test('a token is bound to legitimate operations, not another protocol method',()=>{
 assert.equal(auth('POST','/service/install',{...bearer}).allowed,true);
 assert.equal(auth('GET','/service/install',{...bearer}).allowed,false);
 assert.equal(auth('POST','/service/status',{...bearer}).allowed,false);
 assert.equal(auth('POST','/test',{...bearer,origin:'https://trusted.example'}).allowed,true);
 assert.equal(auth('POST','/test',{...bearer,authorization:'Bearer wrong'}).allowed,false);
 assert.equal(auth('GET','/health',{host:'127.0.0.1:17888'}).allowed,true,'health excludes private details');
});
test('configuration must reject insecure public/http origins instead of allowing wildcard',()=>{
 assert.throws(()=>resolveAllowedOrigins('*'));
 assert.throws(()=>resolveAllowedOrigins('http://trusted.example'));
 assert.throws(()=>resolveAllowedOrigins('https://trusted.example/path'));
 assert.throws(()=>resolveAllowedOrigins('https://u:p@trusted.example'));
});
test('runtime provisions a user-only token file outside public artifact mounts',()=>{
 const server=readFileSync(new URL('../../macos/notifications-bridge.js',import.meta.url),'utf8');
 assert.match(server,/['"]Application Support['"]/);
 assert.match(server,/['"]notification-bridge\.token['"]/);
 assert.match(server,/mode:0o700/);
 assert.match(server,/fs\.openSync\(SECRET_PATH,'wx',0o600\)/);
 assert.doesNotMatch(server,/console\.log\([^\n]*BRIDGE_TOKEN/);
});

test('a message send rejects a non-JSON content type before Messages.app',()=>{
  const server=readFileSync(new URL('../../macos/notifications-bridge.js', import.meta.url),'utf8');
  const start=server.indexOf("req.url === '/test'");
  const send=server.indexOf('sendViaMessages(', start);
  assert.notEqual(start,-1);
  assert.notEqual(send,-1);
  const gate=server.slice(start, send);
  assert.match(gate,/content-type/i);
  assert.match(gate,/application\/json/);
  assert.match(gate,/415/);
});

test('status card distinguishes a stopped bridge from a bridge that is not yet paired',()=>{
  const ui=readFileSync(new URL('../../status/status.html', import.meta.url),'utf8');
  assert.match(ui,/Notifications bridge is not running/);
  assert.match(ui,/Notifications bridge is not yet paired/);
  const probe=ui.indexOf('async function probeBridgeHealth');
  assert.notEqual(probe,-1);
  const body=ui.slice(probe, probe+500);
  assert.match(body,/\/health/);
  assert.doesNotMatch(body,/Authorization/);
});

test('runtime/UI integration never directly expose unauthenticated macOS operations',()=>{
 const server=readFileSync(new URL('../../macos/notifications-bridge.js', import.meta.url),'utf8');
 const ui=readFileSync(new URL('../../status/status.html', import.meta.url),'utf8');
 assert.match(server,/authorizeBridgeRequest\(/);
 assert.doesNotMatch(server,/Access-Control-Allow-Origin'\s*:\s*'\*'/);
 assert.match(ui,/Authorization.*Bearer|authorization.*Bearer/);
 assert.match(ui,/sessionStorage/);
 assert.doesNotMatch(ui,/localStorage\.setItem\(['"]notifBridgeToken/);
});

/** Read the actual bridge helper without loading the server or touching launchd. */
const engineLabel = 'com.leorami.devtunnelproxy.notifications';
const launchRows = (...rows) => ['PID\tStatus\tLabel', ...rows, ''].join('\n');
const launchCases = [
  ['exact running engine', launchRows('123\t0\t'+engineLabel), true],
  ['loaded but stopped engine', launchRows('-\t1\t'+engineLabel), false],
  ['running bridge only', launchRows('124\t0\t'+engineLabel+'.bridge'), false],
  ['missing engine', launchRows(), false],
  ['malformed engine PID', launchRows('x\t0\t'+engineLabel), 'throws'],
  ['duplicate engine identity', launchRows('123\t0\t'+engineLabel,'124\t0\t'+engineLabel), 'throws'],
  ['unrecognized output', 'unexpected\n123\t0\t'+engineLabel, 'throws'],
  ['failed query', null, 'throws'],
];
for (const [name, output, expected] of launchCases) {
  test('launchd evidence: '+name, () => {
    const server = readFileSync(new URL('../../macos/notifications-bridge.js', import.meta.url), 'utf8');
    const start = server.indexOf('function isLaunchAgentRunning()');
    const end = server.indexOf('function getLaunchAgentStatus()', start);
    assert.ok(start >= 0 && end > start);
    const evaluate = new Function('LABEL', 'execSync', 'spawnSync',
      server.slice(start, end)+'\nreturn isLaunchAgentRunning();');
    const legacy = () => {
      if (output === null) throw Error('failed query');
      const matches = output.split('\n').filter(line => line.includes(engineLabel));
      if (!matches.length) throw Error('no match');
      return matches.join('\n');
    };
    const observe = (command, args, options) => {
      assert.equal(command, '/bin/launchctl');
      assert.deepEqual(args, ['list']);
      assert.equal(options.encoding, 'utf8');
      return {status: output === null ? 1 : 0, stdout: output || ''};
    };
    if (expected === 'throws') assert.throws(() => evaluate(engineLabel, legacy, observe), /LaunchAgent status unavailable/);
    else assert.equal(evaluate(engineLabel, legacy, observe), expected);
  });
}

for (const [name, installed, running, expected] of [
  ['absent plist and absent process', false, false, false],
  ['installed but stopped', true, false, false],
  ['installed and running', true, true, true],
  ['running orphan with missing plist', false, true, 'throws'],
  ['unobservable engine with missing plist', false, 'throws', 'throws'],
]) {
  test('launchd evidence: '+name, () => {
    const server = readFileSync(new URL('../../macos/notifications-bridge.js', import.meta.url), 'utf8');
    const start = server.indexOf('function getLaunchAgentStatus()');
    const end = server.indexOf('function installLaunchAgent()', start);
    assert.ok(start >= 0 && end > start);
    const evaluate = new Function('isLaunchAgentInstalled','isLaunchAgentRunning','readLaunchAgentJob','fs','path','os','LABEL','PLIST_PATH','ROOT_DIR',
      server.slice(start, end)+'\nreturn getLaunchAgentStatus();');
    let reads = 0;
    const observe = () => {
      reads++;
      if (running === 'throws') throw Error('LaunchAgent status unavailable');
      return running;
    };
    const invoke = () => evaluate(() => installed, observe, () => { const running=observe(); return {loaded:running,running}; }, {existsSync:()=>false},
      {join:(...parts)=>parts.join('/')}, {homedir:()=>'/synthetic'}, engineLabel, '/synthetic/engine.plist', '/synthetic');
    if (expected === 'throws') assert.throws(invoke, /LaunchAgent status unavailable/);
    else assert.equal(invoke().engine.running, expected);
    assert.equal(reads, 1, 'a missing plist must not suppress the process observation');
  });
}

for (const [name, states, unloadOk, expected] of [
  ['unload rejected', ['loaded'], false, false],
  ['unload accepted but job remains', ['loaded','loaded'], true, false],
  ['post-unload read unavailable', ['loaded','unknown'], true, false],
  ['already unloaded', ['absent','absent','absent'], false, true],
  ['unload verified', ['loaded','absent','absent'], true, true],
  ['initial read unavailable', ['unknown'], true, false],
]) {
  test('maintenance evidence: '+name, () => {
    const server = readFileSync(new URL('../../macos/notifications-bridge.js', import.meta.url), 'utf8');
    const start = server.indexOf('function uninstallLaunchAgent()');
    const end = server.indexOf('const server = http.createServer', start);
    assert.ok(start >= 0 && end > start);
    const evaluate = new Function('fs','PLIST_PATH','execSync','readLaunchAgentJob','isLaunchAgentInstalled','spawnSync',
      server.slice(start,end)+'\nreturn uninstallLaunchAgent();');
    let exists = true, removed = 0, reads = 0, unloads = 0;
    const observe = () => {
      const state = states[reads++] ?? states.at(-1);
      if (state === 'unknown') throw Error('LaunchAgent status unavailable');
      return {loaded:state === 'loaded', running:false};
    };
    const unload = () => {
      unloads++;
      if (!unloadOk) throw Error('unload rejected');
    };
    const spawn = (command,args,options) => {
      assert.equal(command,'/bin/launchctl');
      assert.deepEqual(args,['unload','/synthetic/engine.plist']);
      assert.ok(options.timeout > 0);
      try { unload(); return {status:0}; } catch { return {status:1}; }
    };
    const fs = {existsSync:()=>exists, unlinkSync:()=>{removed++; exists=false;}};
    const invoke = () => evaluate(fs,'/synthetic/engine.plist',unload,observe,()=>exists,spawn);
    if (expected) assert.deepEqual(invoke(), {installed:false,running:false});
    else assert.throws(invoke);
    assert.equal(removed,expected ? 1 : 0,'preserve definition without positive absence evidence');
    assert.equal(unloads,states[0] === 'loaded' ? 1 : 0);
  });
}

for (const [name, kind, expected] of [
  ['regular definition', 'file', true],
  ['missing definition', 'ENOENT', false],
  ['permission denied', 'EACCES', 'throws'],
  ['definition is directory', 'directory', 'throws'],
  ['definition is symbolic link', 'symlink', 'throws'],
]) {
  test('definition evidence: '+name, () => {
    const server = readFileSync(new URL('../../macos/notifications-bridge.js', import.meta.url), 'utf8');
    const start=server.indexOf('function isLaunchAgentInstalled()');
    const end=server.indexOf('function isLaunchAgentRunning()',start);
    assert.ok(start>=0 && end>start);
    const evaluate=new Function('fs','PLIST_PATH',server.slice(start,end)+'\nreturn isLaunchAgentInstalled();');
    const fs={
      existsSync:()=>kind!=='ENOENT' && kind!=='EACCES',
      lstatSync:()=>{
        if (kind==='ENOENT'||kind==='EACCES') throw Object.assign(Error(kind),{code:kind});
        return {isFile:()=>kind==='file'};
      }
    };
    const invoke=()=>evaluate(fs,'/synthetic/engine.plist');
    if(expected==='throws') assert.throws(invoke,/LaunchAgent definition unavailable/);
    else assert.equal(invoke(),expected);
  });
}
test('definition evidence: loaded but stopped orphan is not known absent', () => {
  const server=readFileSync(new URL('../../macos/notifications-bridge.js', import.meta.url),'utf8');
  const start=server.indexOf('function getLaunchAgentStatus()');
  const end=server.indexOf('function installLaunchAgent()',start);
  const evaluate=new Function('isLaunchAgentInstalled','isLaunchAgentRunning','readLaunchAgentJob','fs','path','os','LABEL','PLIST_PATH','ROOT_DIR',
    server.slice(start,end)+'\nreturn getLaunchAgentStatus();');
  assert.throws(()=>evaluate(()=>false,()=>false,()=>({loaded:true,running:false}),{existsSync:()=>false},
    {join:(...parts)=>parts.join('/')},{homedir:()=>'/synthetic'},engineLabel,'/synthetic/engine.plist','/synthetic'),
    /LaunchAgent status unavailable/);
});

/* Adapt existing synthetic filesystem fixtures to separate read descriptors
 * from staging descriptors. Native filesystem cases verify the actual flags. */
function withReadDescriptor(fs) {
  const fd = 99;
  let raw;
  return {
    ...fs,
    constants: require('node:fs').constants,
    openSync(p, flags, ...args) {
      if (typeof flags !== 'number') return fs.openSync(p, flags, ...args);
      raw = Buffer.from(fs.readFileSync(p));
      return fd;
    },
    fstatSync(n) {
      if (n === fd) return fs.lstatSync ? fs.lstatSync('/synthetic/store') : {isFile:()=>true};
      return fs.fstatSync(n);
    },
    readFileSync(n) { return n === fd ? raw : fs.readFileSync(n); },
    closeSync(n) { if (n !== fd) return fs.closeSync(n); },
  };
}

/* Store contract: actual API helpers only, no listener or host files. */
for (const [name, raw, expected] of [
  ['missing definition', 'ENOENT', 'absent'],
  ['valid empty', '{"routes":{}}', 'present'],
  ['denied read', 'EACCES', 'throws'],
  ['broken JSON', '{broken', 'throws'],
  ['array root', '[]', 'throws'],
  ['missing routes', '{}', 'throws'],
  ['array routes', '{"routes":[]}', 'throws'],
  ['null bucket', '{"routes":{"x":null}}', 'throws'],
  ['invalid rule collection', '{"routes":{"x":{"notifications":{}}}}', 'throws'],
  ['valid existing fields', '{"routes":{"x":{"route":"/x","source":"fixture","notifications":[{"id":"n1","enabled":false,"futureField":1}]}},"futureField":true}', 'present'],
]) {
  test('notification store read evidence: '+name, () => {
    const src=readFileSync(new URL('../../utils/notificationsAPI.js',import.meta.url),'utf8');
    const start=src.indexOf('function ensureDir(');
    const end=src.indexOf('function writeStore(',start);
    assert.ok(start>=0&&end>start);
    const read= new Function('fs','STORE_PATH','crypto',src.slice(start,end)+'\nreturn readStore();');
    const fs={readFileSync:()=>{
      if(raw==='ENOENT'||raw==='EACCES')throw Object.assign(Error('private path'),{code:raw});
      return raw;
    }};
    if(expected==='throws')assert.throws(()=>read(withReadDescriptor(fs),'/synthetic/store',require('node:crypto')),/Notification store unavailable/);
    else {
      const result=read(withReadDescriptor(fs),'/synthetic/store',require('node:crypto'));
      assert.equal(result.state,expected);
      assert.deepEqual(result.store,expected==='absent'?{routes:{}}:JSON.parse(raw));
    }
  });
}

for (const [name, prior, candidate, expected] of [
  ['invalid root rejected', '{"routes":{}}', [], false],
  ['missing routes rejected', '{"routes":{}}', {}, false],
  ['invalid route bucket rejected', '{"routes":{}}', {routes:{x:null}}, false],
  ['corrupt prior retained', '{broken', {routes:{}}, false],
  ['denied prior retained', 'EACCES', {routes:{}}, false],
  ['valid existing store replacement', '{"routes":{}}', {routes:{x:{notifications:[{id:'n1',futureField:1}]}},futureField:true}, true],
  ['missing prior may be initialized', 'ENOENT', {routes:{}}, true],
]) {
  test('notification store write evidence: '+name, () => {
    const src=readFileSync(new URL('../../utils/notificationsAPI.js',import.meta.url),'utf8');
    const start=src.indexOf('function ensureDir('), end=src.indexOf('function sendJson(',start);
    assert.ok(start>=0&&end>start);
    const evaluate=new Function('fs','STORE_PATH','path','crypto',src.slice(start,end)+'\nreturn writeStore;');
    let writes=0, directories=0, reads=0, stored=null;
    const stat={isFile:()=>true,mode:0o100600,uid:501,gid:20};
    const fs={
      readFileSync:()=>{reads++;if(prior==='ENOENT'||prior==='EACCES')throw Object.assign(Error('private path'),{code:prior});return prior;},
      lstatSync:()=>{if(prior==='ENOENT')throw Object.assign(Error('missing'),{code:'ENOENT'});return stat;},
      fstatSync:()=>stat,mkdirSync:()=>{directories++;},
      openSync:()=>7, fchmodSync:()=>{}, fchownSync:()=>{},
      writeFileSync:(_p,raw)=>{writes++;stored=JSON.parse(raw);},
      fsyncSync:()=>{},closeSync:()=>{},renameSync:()=>{},unlinkSync:()=>{}
    };
    const write=evaluate(withReadDescriptor(fs),'/synthetic/store',{dirname:()=>'/synthetic',join:(...p)=>p.join('/'),basename:()=> 'store'},
      {...require('node:crypto'),randomBytes:()=>({toString:()=> 'synthetic_nonce'})});
    if(expected){
      assert.deepEqual(write(candidate),candidate);
      assert.deepEqual(stored,candidate);
      assert.equal(writes,1);
      assert.equal(reads,1);
    }else{
      assert.throws(()=>write(candidate),/Invalid notification store|Notification store unavailable/);
      assert.equal(writes,0);
      assert.equal(directories,0);
    }
  });
}

/* Atomic replacement acceptance. Stub filesystem, no actual host operations. */
for (const [name, failAt, expected] of [
  ['complete replacement', null, true],
  ['stage write failed', 'write', false],
  ['stage flush failed', 'fsync', false],
  ['rename failed', 'rename', false],
  ['unavailable definition', 'symlink', false],
]) {
  test('notification atomic replacement: '+name, () => {
    const src=readFileSync(new URL('../../utils/notificationsAPI.js',import.meta.url),'utf8');
    const start=src.indexOf('function ensureDir('),end=src.indexOf('function sendJson(',start);
    const evaluate=new Function('fs','STORE_PATH','path','crypto',src.slice(start,end)+'\nreturn writeStore;');
    const original='{"routes":{}}';
    const next={routes:{x:{notifications:[{id:'n1'}]}}};
    let current=original,stage=null,renames=0,opened=false,closed=false,flushed=false;
    const stat={isFile:()=>failAt!=='symlink',mode:0o100640,uid:501,gid:20};
    const fs={
      readFileSync:()=>current,lstatSync:()=>stat,fstatSync:()=>stat,mkdirSync:()=>{},
      openSync:(p,flags,mode)=>{assert.ok(p!=='/synthetic/store');assert.equal(flags,'wx');assert.equal(mode,0o600);opened=true;return 7;},
      fchmodSync:()=>{},fchownSync:()=>{},
      writeFileSync:(p,raw)=>{if(failAt==='write')throw Error('write');if(p===7)stage=raw;else current=raw;},
      fsyncSync:()=>{if(failAt==='fsync')throw Error('fsync');flushed=true;},
      closeSync:()=>{closed=true;},
      renameSync:()=>{if(failAt==='rename')throw Error('rename');assert.ok(closed&&flushed);renames++;current=stage;stage=null;},
      unlinkSync:()=>{stage=null;}
    };
    const path={dirname:()=>'/synthetic',join:(...p)=>p.join('/'),basename:()=> 'store'};
    const crypto={...require('node:crypto'),randomBytes:()=>({toString:()=> 'synthetic_nonce'})};
    const write=evaluate(withReadDescriptor(fs),'/synthetic/store',path,crypto);
    if(expected){assert.deepEqual(write(next),next);assert.deepEqual(JSON.parse(current),next);assert.equal(renames,1);}
    else{assert.throws(()=>write(next));assert.equal(current,original);assert.equal(renames,0);}
    if(failAt!=='symlink'){assert.ok(opened);assert.ok(closed);}
    assert.equal(stage,null);
  });
}

test('conditional notification writes compare the reviewed revision inside the synchronous writer', () => {
  const src=readFileSync(new URL('../../utils/notificationsAPI.js',import.meta.url),'utf8');
  const start=src.indexOf('function ensureDir('),end=src.indexOf('function sendJson(',start);
  const evaluate=new Function('fs','STORE_PATH','path','crypto',src.slice(start,end)+'\nreturn {readStore,writeStore};');
  let current=null,stage=null,renames=0,opens=0;
  const stat={isFile:()=>true,mode:0o100600,uid:501,gid:20};
  const fs={
    readFileSync:()=>{if(current===null)throw Object.assign(Error('missing'),{code:'ENOENT'});return current;},
    lstatSync:()=>{if(current===null)throw Object.assign(Error('missing'),{code:'ENOENT'});return stat;},
    mkdirSync:()=>{},openSync:()=>{opens++;return 7;},fstatSync:()=>stat,fchmodSync:()=>{},fchownSync:()=>{},
    writeFileSync:(fd,raw)=>{stage=raw;},fsyncSync:()=>{},closeSync:()=>{},unlinkSync:()=>{stage=null;},
    renameSync:()=>{renames++;current=stage;stage=null;}
  };
  const path={dirname:()=>'/synthetic',join:(...p)=>p.join('/'),basename:()=> 'store'};
  const c=require('node:crypto');
  const api=evaluate(withReadDescriptor(fs),'/synthetic/store',path,c);
  const absent=api.readStore().revision;
  assert.match(absent,/^"pierloom-absent"$/);
  api.writeStore({routes:{}},absent);
  const first=api.readStore().revision;
  assert.match(first,/^"pierloom-[a-f0-9]{64}"$/);
  assert.notEqual(first,absent);
  const a={routes:{a:{notifications:[]}}}, b={routes:{b:{notifications:[]}}};
  api.writeStore(a,first);
  const after=api.readStore().revision;
  assert.notEqual(after,first);
  assert.throws(()=>api.writeStore(b,first),e=>e.status===412);
  assert.throws(()=>api.writeStore(b,'*'),e=>e.status===400);
  assert.throws(()=>api.writeStore(b,''),e=>e.status===400);
  assert.equal(opens,2);
  assert.equal(renames,2);
  assert.deepEqual(api.readStore().store,a);
  assert.equal(api.readStore().revision,after);
  api.writeStore(b,after);
  assert.deepEqual(api.readStore().store,b);
});

test('notification store HTTP receipts and conditional writes on a disposable native filesystem', async () => {
  const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
  const {EventEmitter}=require('node:events');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pierloom-rule-receipt-'));
  try {
    const target=path.join(dir,'store.json');
    const src=readFileSync(new URL('../../utils/notificationsAPI.js',import.meta.url),'utf8');
    const start=src.indexOf('function ensureDir('),end=src.indexOf('server.listen(',start);
    assert.ok(start>=0&&end>start);
    const handler=new Function('http','fs','path','crypto','STORE_PATH',src.slice(start,end)+'\nreturn server;')(
      {createServer:fn=>fn},fs,path,crypto,target);
    async function request(method,body,revision) {
      const req=Object.assign(new EventEmitter(),{method,url:'/devproxy/api/notifications',headers:revision===undefined?{}:{'if-match':revision}});
      let status,headers,result;
      const done=handler(req,{writeHead:(s,h)=>{status=s;headers=h;},end:raw=>{result=JSON.parse(raw);}});
      if(method==='POST'){req.emit('data',JSON.stringify(body));req.emit('end');}
      await done;
      return {status,headers,result};
    }
    const missing=await request('GET');
    assert.equal(missing.status,200);
    assert.equal(missing.headers['X-Pierloom-Store-State'],'absent');
    assert.equal(missing.headers.ETag,'"pierloom-absent"');
    assert.equal(fs.existsSync(target),false);
    const initial=await request('POST',{routes:{}},missing.headers.ETag);
    assert.equal(initial.status,200);
    assert.equal(initial.headers['X-Pierloom-Store-State'],'present');
    assert.equal(initial.headers.ETag,'"pierloom-'+crypto.createHash('sha256').update(fs.readFileSync(target)).digest('hex')+'"');
    fs.chmodSync(target,0o640);
    const tabA=await request('GET'),tabB=await request('GET');
    assert.equal(tabA.headers.ETag,tabB.headers.ETag);
    const a={routes:{a:{notifications:[{id:'n1',futureField:'retained'}]}},extension:true};
    const b={routes:{b:{notifications:[]}}};
    const saved=await request('POST',a,tabA.headers.ETag);
    assert.equal(saved.status,200);
    assert.notEqual(saved.headers.ETag,tabA.headers.ETag);
    const stale=await request('POST',b,tabB.headers.ETag);
    assert.equal(stale.status,412);
    assert.equal((await request('POST',b,'*')).status,400);
    assert.deepEqual((await request('GET')).result,a);
    assert.equal(fs.statSync(target).mode&0o777,0o640);
    assert.deepEqual(fs.readdirSync(dir),['store.json']);
    const retry=await request('POST',b,saved.headers.ETag);
    assert.equal(retry.status,200);
    assert.deepEqual((await request('GET')).result,b);
    // Existing client compatibility is deliberate until the Status UI is migrated.
    assert.equal((await request('POST',a)).status,200);
    assert.deepEqual((await request('GET')).result,a);
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
});


/* Native byte-stream contract; no listener, host store or owner data. */
test('notification request bytes preserve UTF-8 and enforce the wire budget', async () => {
  const {EventEmitter} = require('node:events');
  const src = readFileSync(new URL('../../utils/notificationsAPI.js', import.meta.url), 'utf8');
  const start = src.indexOf('function readBody(req)');
  const end = src.indexOf('const server = http.createServer', start);
  assert.ok(start >= 0 && end > start);
  const readBody = new Function(src.slice(start, end) + '\nreturn readBody;')();
  async function feed(chunks) {
    const req = new EventEmitter();
    req.destroy = () => {};
    const result = readBody(req);
    for (const chunk of chunks) req.emit('data', chunk);
    req.emit('end');
    return result;
  }
  const original = JSON.stringify({routes:{a:{notifications:[{text:'caf\u00e9 \ud83c\udf0a'}]}}});
  const bytes = Buffer.from(original);
  assert.equal(await feed(Array.from(bytes, b => Buffer.from([b]))), original);
  await assert.rejects(feed([Buffer.from('\u00e9'.repeat(1_000_001))]), e => e.status === 413);
  await assert.rejects(feed([Buffer.from([0xc3]), Buffer.from([0x28])]), e => e.status === 400);
  await assert.rejects(feed([Buffer.from([0xc3])]), e => e.status === 400);
  const exact = '\u00e9'.repeat(1_000_000);
  assert.equal(await feed([Buffer.from(exact)]), exact);
});
