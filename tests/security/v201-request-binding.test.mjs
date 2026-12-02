import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, chmodSync, rmSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { createSignalEndpoint } from '../../utils/devproxy-v199-signal-endpoint.mjs';

const root=process.env.V192_LIBSIGNAL_PACKAGE_ROOT;
const expected=process.env.V192_EXPECTED_LIBSIGNAL_VERSION;
const key=randomBytes(32);
const session='ab'.repeat(32);
const health=()=>({ok:true,mode:'public'});

function dir(){
  const path=realpathSync(mkdtempSync(join(tmpdir(),'devproxy-v201-binding-')));
  chmodSync(path,0o700);
  return path;
}
function open(role,store,readPublicHealth,now){
  return createSignalEndpoint({
    role,storePath:store,sealingKey:key,packageRoot:root,expectedVersion:expected,readPublicHealth,now
  });
}
function sink(failTimes=0){
  const replies=[];
  return {
    replies,
    async enqueueReply(reply){
      if(failTimes>0){failTimes-=1;throw Error('REPLY_SINK_DOWN');}
      replies.push(reply);
      return {ok:true};
    }
  };
}

async function pair(readHealth=health){
  const home=dir();
  const trajectoryStore=join(home,'trajectory.store');
  const calliopeStore=join(home,'calliope.store');
  let clock=1_700_000_000_000;
  const now=()=>clock;
  const trajectory=await open('trajectory',trajectoryStore,undefined,now);
  const calliope=await open('calliope',calliopeStore,readHealth,now);
  trajectory.pinPeer(calliope.identityPublicHex());
  calliope.pinPeer(trajectory.identityPublicHex());
  await trajectory.acceptPeerBundle(await calliope.publicBundle());
  const fields={
    origin:'host',
    ownerSessionSha256:session,
    threadId:'thread-a',
    recipientSignalKeySha256:await calliope.identitySha256()
  };
  return {
    home,trajectoryStore,calliopeStore,trajectory,calliope,fields,
    clock(){return clock;},setClock(value){clock=value;}
  };
}

test('request nonce, session, recipient and thread bind the durable reply',async()=>{
  assert.equal(typeof root,'string');
  assert.match(expected,/^[0-9]+\.[0-9]+\.[0-9]+$/);
  const room=await pair();
  await assert.rejects(()=>room.trajectory.sendProxyStatus({}),/HOST_BINDING_REQUIRED/);
  await assert.rejects(()=>room.trajectory.sendProxyStatus({
    ownerSessionSha256:session,threadId:'thread-a',recipientSignalKeySha256:session
  }),/HOST_BINDING_REQUIRED/);
  await assert.rejects(()=>room.trajectory.sendProxyStatus({
    ...room.fields,recipientSignalKeySha256:'a'.repeat(64)
  }),/RECIPIENT_MISMATCH/);
  const sent=await room.trajectory.sendProxyStatus(room.fields);
  const down=sink(1);
  await assert.rejects(()=>room.calliope.receiveProxyStatus(sent.packet,down),/REPLY_SINK_DOWN/);
  assert.equal(down.replies.length,0);
  const againSink=sink();
  const again=await room.calliope.receiveProxyStatus(sent.packet,againSink);
  assert.equal(again.retry,true);
  assert.equal(again.ackAfterDurable,true);
  assert.equal(againSink.replies.length,1);
  const sealed=readFileSync(room.calliopeStore);
  const repeated=await room.calliope.receiveProxyStatus(sent.packet,againSink);
  assert.equal(repeated.retry,true);
  assert.deepEqual(repeated.reply,again.reply);
  assert.equal(againSink.replies.length,1);
  assert.deepEqual(readFileSync(room.calliopeStore),sealed);
  assert.equal(JSON.stringify(again.reply).includes('proxy.status'),false);
  const wrong={...room.fields,threadId:'thread-b',requestNonce:sent.nonce};
  await assert.rejects(()=>room.trajectory.readProxyStatus(again.reply,wrong),/STATUS_CROSS_THREAD/);
  const foreign={...room.fields,requestNonce:'e'.repeat(64)};
  await assert.rejects(()=>room.trajectory.readProxyStatus(again.reply,foreign),/STATUS_RESULT_UNBOUND|STATUS_CROSS_THREAD/);
  const rendered=await room.trajectory.readProxyStatus(again.reply,{...room.fields,requestNonce:sent.nonce});
  assert.equal(rendered.requestNonce,sent.nonce);
  assert.equal(rendered.threadId,'thread-a');
  assert.equal(rendered.ownerSessionSha256,session);
  await assert.rejects(()=>room.trajectory.readProxyStatus(again.reply,{
    ...room.fields,requestNonce:sent.nonce
  }),/STATUS_RESULT_UNBOUND/);
  rmSync(room.home,{recursive:true,force:true});
});

test('current-time freshness rejects a result after the host clock moves forward',async()=>{
  const room=await pair();
  const sent=await room.trajectory.sendProxyStatus(room.fields);
  const received=await room.calliope.receiveProxyStatus(sent.packet,sink());
  room.setClock(room.clock()+120001);
  await assert.rejects(()=>room.trajectory.readProxyStatus(received.reply,{
    ...room.fields,requestNonce:sent.nonce
  }),/STATUS_STALE/);
  rmSync(room.home,{recursive:true,force:true});
});

test('stale request is rejected and is not accepted after the clock moves back',async()=>{
  const room=await pair();
  const sent=await room.trajectory.sendProxyStatus(room.fields);
  const sentAt=room.clock();
  room.setClock(sentAt+60001);
  await assert.rejects(()=>room.calliope.receiveProxyStatus(sent.packet,sink()),/STATUS_STALE/);
  room.setClock(sentAt);
  await assert.rejects(()=>room.calliope.receiveProxyStatus(sent.packet,sink()),/STATUS_STALE/);
  rmSync(room.home,{recursive:true,force:true});
});


test('transient public health read failure preserves the exact accepted ciphertext and ratchet across retry and restart',async()=>{
  let healthReads=0;
  const readHealth=async()=>{
    healthReads++;
    if(healthReads<=2)throw Error('HEALTH_TEMPORARILY_UNAVAILABLE');
    return health();
  };
  const room=await pair(readHealth);
  try{
    const sent=await room.trajectory.sendProxyStatus(room.fields);
    const replySink=sink();
    await assert.rejects(()=>room.calliope.receiveProxyStatus(sent.packet,replySink),/HEALTH_TEMPORARILY_UNAVAILABLE/);
    assert.equal(replySink.replies.length,0);
    await assert.rejects(()=>room.calliope.receiveProxyStatus(sent.packet,replySink),/HEALTH_TEMPORARILY_UNAVAILABLE/);
    assert.equal(replySink.replies.length,0);
    const restarted=await open('calliope',room.calliopeStore,readHealth,()=>room.clock());
    const result=await restarted.receiveProxyStatus(sent.packet,replySink);
    assert.equal(result.ackAfterDurable,true);
    assert.equal(result.retry,true);
    assert.equal(healthReads,3);
    assert.equal(replySink.replies.length,1);
    const repeated=await restarted.receiveProxyStatus(sent.packet,replySink);
    assert.equal(repeated.retry,true);
    assert.deepEqual(repeated.reply,result.reply);
    assert.equal(healthReads,3);
    assert.equal(replySink.replies.length,1);
    const rendered=await room.trajectory.readProxyStatus(result.reply,{...room.fields,requestNonce:sent.nonce});
    assert.equal(rendered.requestNonce,sent.nonce);
    assert.equal(rendered.summary.mode,'public');
    assert.equal(rendered.executable,false);
    const next=await room.trajectory.sendProxyStatus(room.fields);
    const response=await restarted.receiveProxyStatus(next.packet,replySink);
    assert.equal((await room.trajectory.readProxyStatus(response.reply,{...room.fields,requestNonce:next.nonce})).requestNonce,next.nonce);
  }finally{rmSync(room.home,{recursive:true,force:true});}
});

test('an accepted but unfinished health request cannot regain freshness after restart and clock rollback',async()=>{
  let healthReads=0;
  const room=await pair(async()=>{healthReads++;throw Error('HEALTH_TEMPORARILY_UNAVAILABLE');});
  try{
    const sent=await room.trajectory.sendProxyStatus(room.fields);
    const sentAt=room.clock();
    const replySink=sink();
    await assert.rejects(()=>room.calliope.receiveProxyStatus(sent.packet,replySink),/HEALTH_TEMPORARILY_UNAVAILABLE/);
    room.setClock(sentAt+60001);
    const reopened=await open('calliope',room.calliopeStore,health,()=>room.clock());
    await assert.rejects(()=>reopened.receiveProxyStatus(sent.packet,replySink),/STATUS_STALE/);
    room.setClock(sentAt);
    const restarted=await open('calliope',room.calliopeStore,health,()=>room.clock());
    await assert.rejects(()=>restarted.receiveProxyStatus(sent.packet,replySink),/STATUS_STALE/);
    assert.equal(healthReads,1);
    assert.equal(replySink.replies.length,0);
  }finally{rmSync(room.home,{recursive:true,force:true});}
});

test('concurrent same-ciphertext delivery cannot run the public health observation or reply sink twice',async()=>{
  let healthReads=0;
  let release;
  const held=new Promise(resolve=>{release=resolve;});
  const room=await pair(async()=>{healthReads++;await held;return health();});
  try{
    const sent=await room.trajectory.sendProxyStatus(room.fields);
    const replySink=sink();
    const first=room.calliope.receiveProxyStatus(sent.packet,replySink);
    const duplicate=room.calliope.receiveProxyStatus(sent.packet,replySink);
    release();
    const [a,b]=await Promise.all([first,duplicate]);
    assert.equal(a.ackAfterDurable,true);
    assert.equal(b.ackAfterDurable,true);
    assert.deepEqual(a.reply,b.reply);
    assert.equal(healthReads,1);
    assert.equal(replySink.replies.length,1);
  }finally{release();rmSync(room.home,{recursive:true,force:true});}
});


test('failed reply checkpoint cannot cause an in-memory uncommitted ciphertext to escape on retry',async()=>{
  let storePath;
  let failWrite=true;
  const room=await pair(async()=>{
    if(failWrite){
      failWrite=false;
      writeFileSync(storePath+'.lock','fixture lock',{flag:'wx',mode:0o600});
    }
    return health();
  });
  storePath=room.calliopeStore;
  try{
    const sent=await room.trajectory.sendProxyStatus(room.fields);
    const replySink=sink();
    await assert.rejects(()=>room.calliope.receiveProxyStatus(sent.packet,replySink),/SIGNAL_STORE_WRITE_LOCKED/);
    assert.equal(replySink.replies.length,0);
    unlinkSync(storePath+'.lock');
    await assert.rejects(()=>room.calliope.receiveProxyStatus(sent.packet,replySink),/ENDPOINT_STORE_REOPEN_REQUIRED/);
    assert.equal(replySink.replies.length,0);
    const reopened=await open('calliope',storePath,health,()=>room.clock());
    const result=await reopened.receiveProxyStatus(sent.packet,replySink);
    assert.equal(result.ackAfterDurable,true);
    assert.equal(replySink.replies.length,1);
    const rendered=await room.trajectory.readProxyStatus(result.reply,{...room.fields,requestNonce:sent.nonce});
    assert.equal(rendered.requestNonce,sent.nonce);
  }finally{rmSync(room.home,{recursive:true,force:true});}
});

test('a health read that crosses the request deadline never produces a fresh-looking result',async()=>{
  let advance;
  const room=await pair(async()=>{advance();return health();});
  advance=()=>room.setClock(room.clock()+60001);
  try{
    const sent=await room.trajectory.sendProxyStatus(room.fields);
    const sinkForReply=sink();
    await assert.rejects(()=>room.calliope.receiveProxyStatus(sent.packet,sinkForReply),/STATUS_STALE/);
    assert.equal(sinkForReply.replies.length,0);
  }finally{rmSync(room.home,{recursive:true,force:true});}
});

test('a separately opened endpoint cannot overwrite a newer durable revocation',async()=>{
  const room=await pair();
  try{
    const other=await open('trajectory',room.trajectoryStore,undefined,()=>room.clock());
    other.revoke();
    const revokedBytes=readFileSync(room.trajectoryStore);
    await assert.rejects(()=>room.trajectory.sendProxyStatus(room.fields),/SIGNAL_STORE_GENERATION_CHANGED/);
    assert.deepEqual(readFileSync(room.trajectoryStore),revokedBytes);
    await assert.rejects(()=>room.trajectory.sendProxyStatus(room.fields),/ENDPOINT_STORE_REOPEN_REQUIRED/);
    const reopened=await open('trajectory',room.trajectoryStore,undefined,()=>room.clock());
    await assert.rejects(()=>reopened.sendProxyStatus(room.fields),/ENDPOINT_REVOKED/);
  }finally{rmSync(room.home,{recursive:true,force:true});}
});

test('a stale endpoint cannot return a cached durable reply after another instance revokes it',async()=>{
  const room=await pair();
  try{
    const sent=await room.trajectory.sendProxyStatus(room.fields);
    const replies=sink();
    await room.calliope.receiveProxyStatus(sent.packet,replies);
    const other=await open('calliope',room.calliopeStore,health,()=>room.clock());
    other.revoke();
    const revokedBytes=readFileSync(room.calliopeStore);
    await assert.rejects(()=>room.calliope.receiveProxyStatus(sent.packet,replies),/SIGNAL_STORE_GENERATION_CHANGED/);
    assert.equal(replies.replies.length,1);
    assert.deepEqual(readFileSync(room.calliopeStore),revokedBytes);
  }finally{rmSync(room.home,{recursive:true,force:true});}
});

test('revocation by another instance during an awaited observation prevents stale checkpoint and reply publication',async()=>{
  let release,entered;
  const wait=new Promise(resolve=>{release=resolve;});
  const reading=new Promise(resolve=>{entered=resolve;});
  const room=await pair(async()=>{entered();await wait;return health();});
  try{
    const sent=await room.trajectory.sendProxyStatus(room.fields);
    const replies=sink();
    const inFlight=room.calliope.receiveProxyStatus(sent.packet,replies);
    await reading;
    const other=await open('calliope',room.calliopeStore,health,()=>room.clock());
    other.revoke();
    const revokedBytes=readFileSync(room.calliopeStore);
    const rejection=assert.rejects(inFlight,/SIGNAL_STORE_GENERATION_CHANGED/);
    release();
    await rejection;
    assert.equal(replies.replies.length,0);
    assert.deepEqual(readFileSync(room.calliopeStore),revokedBytes);
  }finally{release();rmSync(room.home,{recursive:true,force:true});}
});

test('peer pinning and prekey generation cannot mutate a ratchet during a held request',async()=>{
  let release,entered;
  const held=new Promise(resolve=>{release=resolve;});
  const reading=new Promise(resolve=>{entered=resolve;});
  const room=await pair(async()=>{entered();await held;return health();});
  try{
    const sent=await room.trajectory.sendProxyStatus(room.fields);
    const replies=sink();
    const work=room.calliope.receiveProxyStatus(sent.packet,replies);
    await reading;
    try{
      const before=readFileSync(room.calliopeStore);
      assert.throws(()=>room.calliope.pinPeer(room.trajectory.identityPublicHex()),/ENDPOINT_BUSY/);
      await assert.rejects(()=>room.calliope.publicBundle(),/ENDPOINT_BUSY/);
      assert.deepEqual(readFileSync(room.calliopeStore),before);
    }finally{release();await work;}
    assert.equal(replies.replies.length,1);
    const next=await room.trajectory.sendProxyStatus(room.fields);
    const result=await room.calliope.receiveProxyStatus(next.packet,replies);
    assert.equal((await room.trajectory.readProxyStatus(result.reply,{...room.fields,requestNonce:next.nonce})).requestNonce,next.nonce);
  }finally{release();rmSync(room.home,{recursive:true,force:true});}
});

test('concurrent sender requests preserve each independent ratchet message and binding across restart',async()=>{
  const room=await pair();
  try{
    const fields=Array.from({length:6},(_,i)=>({...room.fields,threadId:'concurrent-'+i}));
    const sent=await Promise.all(fields.map(value=>room.trajectory.sendProxyStatus(value)));
    assert.equal(new Set(sent.map(x=>x.nonce)).size,fields.length);
    assert.equal(new Set(sent.map(x=>x.packet.ciphertext)).size,fields.length);
    const restarted=await open('trajectory',room.trajectoryStore,undefined,()=>room.clock());
    const replies=sink();
    const responses=await Promise.all(sent.map(x=>room.calliope.receiveProxyStatus(x.packet,replies)));
    const rendered=await Promise.all(responses.map((x,i)=>restarted.readProxyStatus(x.reply,{...fields[i],requestNonce:sent[i].nonce})));
    assert.deepEqual(rendered.map(x=>x.threadId),fields.map(x=>x.threadId));
    assert.deepEqual(rendered.map(x=>x.requestNonce),sent.map(x=>x.nonce));
    assert.equal(replies.replies.length,fields.length);
  }finally{rmSync(room.home,{recursive:true,force:true});}
});

test('simultaneous reads of the same reply consume a pending request only once',async()=>{
  const room=await pair();
  try{
    const sent=await room.trajectory.sendProxyStatus(room.fields);
    const received=await room.calliope.receiveProxyStatus(sent.packet,sink());
    const view={...room.fields,requestNonce:sent.nonce};
    const results=await Promise.allSettled([room.trajectory.readProxyStatus(received.reply,view),room.trajectory.readProxyStatus(received.reply,view)]);
    assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
    const denied=results.find(x=>x.status==='rejected');
    assert.match(denied.reason.message,/STATUS_RESULT_UNBOUND/);
    const reopened=await open('trajectory',room.trajectoryStore,undefined,()=>room.clock());
    await assert.rejects(()=>reopened.readProxyStatus(received.reply,view),/STATUS_RESULT_UNBOUND/);
  }finally{rmSync(room.home,{recursive:true,force:true});}
});

test('queued host bindings do not become authorized by converting arrays into plain objects',async()=>{
  const room=await pair();
  try{
    const invalid=Object.assign([],room.fields);
    await assert.rejects(()=>room.trajectory.sendProxyStatus(invalid),/HOST_BINDING_REQUIRED/);
    const sent=await room.trajectory.sendProxyStatus(room.fields);
    const result=await room.calliope.receiveProxyStatus(sent.packet,sink());
    const view=Object.assign([],{...room.fields,requestNonce:sent.nonce});
    await assert.rejects(()=>room.trajectory.readProxyStatus(result.reply,view),/HOST_BINDING_REQUIRED/);
    assert.equal((await room.trajectory.readProxyStatus(result.reply,{...room.fields,requestNonce:sent.nonce})).requestNonce,sent.nonce);
  }finally{rmSync(room.home,{recursive:true,force:true});}
});
test('queued send snapshots host intent at invocation rather than reading a later edited thread',async()=>{
  const room=await pair();
  try{
    const fields={...room.fields};
    const work=room.trajectory.sendProxyStatus(fields);
    fields.threadId='later-edited-thread';
    const sent=await work;
    const result=await room.calliope.receiveProxyStatus(sent.packet,sink());
    assert.equal((await room.trajectory.readProxyStatus(result.reply,{...room.fields,requestNonce:sent.nonce})).threadId,room.fields.threadId);
  }finally{rmSync(room.home,{recursive:true,force:true});}
});

test('a published prekey bundle survives repeat reads and restart without replacing its key material',async()=>{
  const home=dir();
  try{
    const store=join(home,'calliope.store');
    const first=await open('calliope',store,health,()=>1700000000000);
    const bundle=await first.publicBundle();
    const sealed=readFileSync(store);
    assert.deepEqual(await first.publicBundle(),bundle);
    assert.deepEqual(readFileSync(store),sealed);
    const restarted=await open('calliope',store,health,()=>1700000000000);
    assert.deepEqual(await restarted.publicBundle(),bundle);
    assert.deepEqual(readFileSync(store),sealed);
  }finally{rmSync(home,{recursive:true,force:true});}
});
test('the pilot refuses silent prekey rotation after a published generation is consumed',async()=>{
  const room=await pair();
  try{
    const sent=await room.trajectory.sendProxyStatus(room.fields);
    await room.calliope.receiveProxyStatus(sent.packet,sink());
    const before=readFileSync(room.calliopeStore);
    await assert.rejects(()=>room.calliope.publicBundle(),/PREKEY_GENERATION_REQUIRES_ROTATION/);
    assert.deepEqual(readFileSync(room.calliopeStore),before);
    const reopened=await open('calliope',room.calliopeStore,health,()=>room.clock());
    await assert.rejects(()=>reopened.publicBundle(),/PREKEY_GENERATION_REQUIRES_ROTATION/);
    assert.deepEqual(readFileSync(room.calliopeStore),before);
    const next=await room.trajectory.sendProxyStatus(room.fields);
    const response=await reopened.receiveProxyStatus(next.packet,sink());
    assert.equal((await room.trajectory.readProxyStatus(response.reply,{...room.fields,requestNonce:next.nonce})).requestNonce,next.nonce);
  }finally{rmSync(room.home,{recursive:true,force:true});}
});
test('an established sender never reinitializes its ratchet from a repeated or changed peer bundle',async()=>{
  const home=dir();
  try{
    const now=()=>1700000000000;
    const trajectoryStore=join(home,'trajectory.store');
    const calliopeStore=join(home,'calliope.store');
    const trajectory=await open('trajectory',trajectoryStore,undefined,now);
    const calliope=await open('calliope',calliopeStore,health,now);
    trajectory.pinPeer(calliope.identityPublicHex());
    calliope.pinPeer(trajectory.identityPublicHex());
    const bundle=await calliope.publicBundle();
    await trajectory.acceptPeerBundle(bundle);
    const before=readFileSync(trajectoryStore);
    await trajectory.acceptPeerBundle({...bundle});
    assert.deepEqual(readFileSync(trajectoryStore),before);
    const reopened=await open('trajectory',trajectoryStore,undefined,now);
    await reopened.acceptPeerBundle(bundle);
    assert.deepEqual(readFileSync(trajectoryStore),before);
    await assert.rejects(()=>reopened.acceptPeerBundle({...bundle,preId:bundle.preId+1}),/PEER_BUNDLE_ROTATION_REQUIRED/);
    assert.deepEqual(readFileSync(trajectoryStore),before);
    const fields={origin:'host',ownerSessionSha256:session,threadId:'bundle-retry',recipientSignalKeySha256:await calliope.identitySha256()};
    const sent=await reopened.sendProxyStatus(fields);
    const response=await calliope.receiveProxyStatus(sent.packet,sink());
    assert.equal((await reopened.readProxyStatus(response.reply,{...fields,requestNonce:sent.nonce})).requestNonce,sent.nonce);
  }finally{rmSync(home,{recursive:true,force:true});}
});
