'use strict';
/**
 * Red-first follow-up to V198 accepted source: reject forged or non-private
 * on-disk ACKs rather than following symlinks or ignoring mode violations.
 * All files are disposable CI/test-only synthetic ciphertext.
 */
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const crypto=require('node:crypto');
const {createPrivateSignalMailbox}=require('../../utils/calliope-private-signal-mailbox.cjs');
const {createPrivateSignalCiphertextAdmission}=require('../../utils/calliope-private-signal-admission.cjs');
const NOW=1800000000000;
function sandbox(){
 const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'devproxy-v199-fs-')));
 fs.chmodSync(root,0o700);
 const dir=path.join(root,'mailbox');
 fs.mkdirSync(dir,{mode:0o700});
 return {root,dir,close:()=>fs.rmSync(root,{recursive:true,force:true})};
}
function accepted(){
 const data={
  version:1,recipient:'calliope',
  messageId:crypto.randomBytes(32).toString('hex'),signalMessageType:3,
  ciphertextBase64url:crypto.randomBytes(96).toString('base64url'),
  createdAtMs:NOW-250,expiresAtMs:NOW+12000
 };
 const gate=createPrivateSignalCiphertextAdmission({
  now:()=>NOW,
  resolveAuthenticatedSender:()=>({
   sender:'trajectory',project:'demo-studio',recipient:'calliope',
   senderSignalKeySha256:'a'.repeat(64),
   recipientSignalKeySha256:'b'.repeat(64)
  }),
  isRecipientEnrolled:()=>true
 });
 const a=gate.admit(data,{});
 assert.equal(a.ok,true);
 return a;
}
function acknowledgedDirectory(s){
 const m=createPrivateSignalMailbox({directory:s.dir,now:()=>NOW});
 const p=accepted();
 assert.equal(m.enqueue(p).ok,true);
 assert.equal(m.ack({recipient:'calliope',messageId:p.messageId}).ok,true);
 const ack=path.join(s.dir,p.messageId+'.ack');
 assert.equal(fs.existsSync(ack),true);
 return {m,ack};
}
test('RED: a symlinked ACK cannot make a private mailbox list look healthy',()=>{
 const s=sandbox();
 try{
  const {m,ack}=acknowledgedDirectory(s);
  const text=fs.readFileSync(ack,'utf8');
  const forgedTarget=path.join(s.root,'synthetic-ack-outside-private-mailbox');
  fs.writeFileSync(forgedTarget,text,{mode:0o600});
  fs.unlinkSync(ack);
  fs.symlinkSync(forgedTarget,ack);
  const result=m.list('calliope');
  assert.equal(result.ok,false,'private mailbox must reject symlinked .ack');
 }finally{s.close()}
});
test('RED: ACK symlinks cannot authorize another ciphertext enqueue or read external files',()=>{
 const s=sandbox();
 try{
  const {m,ack}=acknowledgedDirectory(s);
  const external=path.join(s.root,'synthetic-external-ack');
  fs.writeFileSync(external,fs.readFileSync(ack),{mode:0o600});
  fs.unlinkSync(ack);fs.symlinkSync(external,ack);
  const result=m.enqueue(accepted());
  assert.equal(result.ok,false,'enqueue must fail closed when any ACK is symlinked');
 }finally{s.close()}
});
test('RED: group-readable ACKs are rejected consistently for list and enqueue',()=>{
 const s=sandbox();
 try{
  const {m,ack}=acknowledgedDirectory(s);
  fs.chmodSync(ack,0o644);
  const list=m.list('calliope');
  assert.equal(list.ok,false,'list must not accept an ACK with weak permissions');
  const enqueue=m.enqueue(accepted());
  assert.equal(enqueue.ok,false,'enqueue must not accept an ACK with weak permissions');
 }finally{s.close()}
});
test('GREEN control: privately owned regular 0600 ACKs survive restart without replay',()=>{
 const s=sandbox();
 try{
  const {m,ack}=acknowledgedDirectory(s);
  const st=fs.lstatSync(ack);
  assert.equal(st.isFile(),true);
  assert.equal(st.mode&0o777,0o600);
  assert.equal(m.list('calliope').ok,true);
  const restarted=createPrivateSignalMailbox({directory:s.dir,now:()=>NOW});
  assert.equal(restarted.list('calliope').ok,true);
 }finally{s.close()}
});

test('RED: malformed ACK contents cannot silently hide a retained message',()=>{
 const s=sandbox();
 try{
  const m=createPrivateSignalMailbox({directory:s.dir,now:()=>NOW});
  const p=accepted();
  assert.equal(m.enqueue(p).ok,true);
  fs.writeFileSync(path.join(s.dir,p.messageId+'.ack'),'incomplete-ack',{mode:0o600});
  assert.equal(m.list('calliope').ok,false);
  assert.equal(m.enqueue(p).ok,false);
 }finally{s.close();}
});
test('RED: mismatched ACK digest cannot suppress a retained message',()=>{
 const s=sandbox();
 try{
  const m=createPrivateSignalMailbox({directory:s.dir,now:()=>NOW});
  const p=accepted();
  assert.equal(m.enqueue(p).ok,true);
  fs.writeFileSync(path.join(s.dir,p.messageId+'.ack'),'V1\n'+'0'.repeat(64)+'\n',{mode:0o600});
  assert.equal(m.list('calliope').ok,false);
  assert.equal(m.enqueue(p).ok,false);
 }finally{s.close();}
});
test('RED: a durable ACK takes precedence over retained ciphertext after interrupted cleanup',()=>{
 const s=sandbox();
 try{
  const m=createPrivateSignalMailbox({directory:s.dir,now:()=>NOW});
  const p=accepted();
  const receipt=m.enqueue(p);
  assert.equal(receipt.ok,true);
  const msg=path.join(s.dir,p.messageId+'.msg');
  const bytes=fs.readFileSync(msg);
  assert.equal(m.ack({recipient:'calliope',messageId:p.messageId}).ok,true);
  fs.writeFileSync(msg,bytes,{mode:0o600});
  const reopened=createPrivateSignalMailbox({directory:s.dir,now:()=>NOW});
  assert.equal(reopened.list('calliope').ok,true);
  assert.equal(reopened.list('calliope').items.length,0);
  const duplicate=reopened.enqueue(p);
  assert.equal(duplicate.ok,false);
  assert.equal(duplicate.status,'PRIVATE_MAILBOX_DUPLICATE');
  assert.equal(fs.readFileSync(msg).equals(bytes),true);
 }finally{s.close();}
});
test('RED: corrupted ciphertext or record identity is not returned or acknowledged as durable',()=>{
 const s=sandbox();
 try{
  const m=createPrivateSignalMailbox({directory:s.dir,now:()=>NOW});
  const p=accepted();
  assert.equal(m.enqueue(p).ok,true);
  const msg=path.join(s.dir,p.messageId+'.msg');
  const raw=fs.readFileSync(msg,'utf8');
  const sep=raw.indexOf('\n')+1;
  const record=JSON.parse(raw.slice(sep));
  for(const changes of [
    {ciphertextBase64url:crypto.randomBytes(96).toString('base64url')},
    {byteLength:97},
    {messageId:'0'.repeat(64)},
    {recipient:'trajectory'}
  ]){
   fs.writeFileSync(msg,raw.slice(0,sep)+JSON.stringify({...record,...changes}),{mode:0o600});
   assert.equal(m.list('calliope').ok,false);
   assert.equal(m.enqueue(p).ok,false);
   assert.equal(m.ack({recipient:'calliope',messageId:p.messageId}).ok,false);
   assert.equal(fs.existsSync(path.join(s.dir,p.messageId+'.ack')),false);
  }
 }finally{s.close();}
});
test('RED: quota includes actual serialized incoming record bytes',()=>{
 const s=sandbox();
 try{
  const m=createPrivateSignalMailbox({directory:s.dir,now:()=>NOW,maxMessageBytes:256,maxTotalBytes:256});
  assert.equal(m.enqueue(accepted()).status,'PRIVATE_MAILBOX_FULL');
  assert.deepEqual(fs.readdirSync(s.dir),[]);
 }finally{s.close();}
});

test('mailbox descriptor reads are nonblocking even after entry validation',()=>{
 const s=sandbox();
 try{
  const m=createPrivateSignalMailbox({directory:s.dir,now:()=>NOW});
  const p=accepted();
  assert.equal(m.enqueue(p).ok,true);
  const other=accepted();
  assert.equal(m.enqueue(other).ok,true);
  assert.equal(m.ack({recipient:'calliope',messageId:other.messageId}).ok,true);
  const original=fs.openSync,observed=[];
  fs.openSync=function(file,flags,...args){
   if(typeof file==='string'&&file.startsWith(s.dir+path.sep)&&/\.(msg|ack)$/.test(file)&&
      (flags&(fs.constants.O_WRONLY|fs.constants.O_RDWR))===fs.constants.O_RDONLY){
    observed.push({kind:path.extname(file),flags});
   }
   return original.call(fs,file,flags,...args);
  };
  let result;
  try{result=m.list('calliope');}finally{fs.openSync=original;}
  assert.equal(result.ok,true);
  assert.deepEqual(result.items.map(x=>x.messageId),[p.messageId]);
  assert.deepEqual(new Set(observed.map(x=>x.kind)),new Set(['.ack','.msg']));
  for(const entry of observed){
   assert.notEqual(entry.flags&fs.constants.O_NONBLOCK,0,'FIFO replacement must not block descriptor open');
   assert.notEqual(entry.flags&fs.constants.O_NOFOLLOW,0);
  }
 }finally{s.close();}
});
test('mailbox record reads use a bounded descriptor read rather than reading to EOF',()=>{
 const s=sandbox();
 try{
  const m=createPrivateSignalMailbox({directory:s.dir,now:()=>NOW});
  const p=accepted(),other=accepted();
  assert.equal(m.enqueue(p).ok,true);
  assert.equal(m.enqueue(other).ok,true);
  assert.equal(m.ack({recipient:'calliope',messageId:other.messageId}).ok,true);
  const ids=[p.messageId+'.msg',other.messageId+'.ack'].map(name=>fs.statSync(path.join(s.dir,name)));
  const isRecord=fd=>{const st=fs.fstatSync(fd);return ids.some(x=>x.dev===st.dev&&x.ino===st.ino);};
  const originalWhole=fs.readFileSync,originalRead=fs.readSync,requests=[];
  fs.readFileSync=function(target,...args){
   if(typeof target==='number'&&isRecord(target))throw Error('UNBOUNDED_RECORD_READ');
   return originalWhole.call(fs,target,...args);
  };
  fs.readSync=function(fd,buffer,offset,length,position){
   if(isRecord(fd))requests.push({length,size:fs.fstatSync(fd).size});
   return originalRead.call(fs,fd,buffer,offset,length,position);
  };
  let result;
  try{result=m.list('calliope');}
  finally{fs.readFileSync=originalWhole;fs.readSync=originalRead;}
  assert.equal(result.ok,true);
  assert.deepEqual(result.items.map(x=>x.messageId),[p.messageId]);
  assert.ok(requests.length>=2);
  for(const request of requests){
   assert.ok(Number.isSafeInteger(request.length)&&request.length>0&&request.length<=request.size+1);
  }
 }finally{s.close();}
});

function withSyncFault(file,operation){
 const original=fs.fsyncSync;
 let attempts=0;
 fs.fsyncSync=function(fd){
  const current=fs.fstatSync(fd),target=fs.statSync(file,{throwIfNoEntry:false});
  if(target&&current.dev===target.dev&&current.ino===target.ino){
   attempts++;const err=Error('fixture fsync fault');err.code='EIO';throw err;
  }
  return original.call(fs,fd);
 };
 try{return {result:operation(),attempts};}
 finally{fs.fsyncSync=original;}
}
test('retry cannot report durable enqueue while the retained record still fails fsync',()=>{
 const s=sandbox();try{
  const p=accepted(),m=createPrivateSignalMailbox({directory:s.dir,now:()=>NOW});
  const msg=path.join(s.dir,p.messageId+'.msg');
  const first=withSyncFault(msg,()=>m.enqueue(p));
  assert.equal(first.result.ok,false);assert.equal(first.attempts,1);
  assert.ok(fs.existsSync(msg));
  const retry=withSyncFault(msg,()=>createPrivateSignalMailbox({directory:s.dir,now:()=>NOW}).enqueue(p));
  assert.equal(retry.result.ok,false);assert.ok(retry.attempts>0);
  assert.equal(m.enqueue(p).ok,true);
  assert.equal(m.list('calliope').items.length,1);
 }finally{s.close();}
});
test('retry cannot report durable enqueue while mailbox directory sync still fails',()=>{
 const s=sandbox();try{
  const p=accepted(),m=createPrivateSignalMailbox({directory:s.dir,now:()=>NOW});
  const first=withSyncFault(s.dir,()=>m.enqueue(p));
  assert.equal(first.result.ok,false);assert.equal(first.attempts,1);
  const retry=withSyncFault(s.dir,()=>m.enqueue(p));
  assert.equal(retry.result.ok,false);assert.ok(retry.attempts>0);
  assert.equal(m.enqueue(p).ok,true);
 }finally{s.close();}
});
test('a complete-looking ACK with failed sync cannot silently suppress a retained message',()=>{
 const s=sandbox();try{
  const p=accepted(),m=createPrivateSignalMailbox({directory:s.dir,now:()=>NOW});
  assert.equal(m.enqueue(p).ok,true);
  const ack=path.join(s.dir,p.messageId+'.ack');
  const first=withSyncFault(ack,()=>m.ack({recipient:'calliope',messageId:p.messageId}));
  assert.equal(first.result.ok,false);assert.equal(first.attempts,1);
  assert.ok(fs.existsSync(path.join(s.dir,p.messageId+'.msg')));
  const restarted=createPrivateSignalMailbox({directory:s.dir,now:()=>NOW});
  const read=withSyncFault(ack,()=>restarted.list('calliope'));
  assert.equal(read.result.ok,false);assert.ok(read.attempts>0);
  const recovered=restarted.list('calliope');
  assert.equal(recovered.ok,true);assert.equal(recovered.items.length,0);
 }finally{s.close();}
});

for (const fault of ['record','directory']) {
 test(`recipient cannot receive a retained ciphertext while ${fault} durability fails`,()=>{
  const s=sandbox();try{
   const p=accepted(),m=createPrivateSignalMailbox({directory:s.dir,now:()=>NOW});
   const msg=path.join(s.dir,p.messageId+'.msg');
   const target=fault==='record'?msg:s.dir;
   const first=withSyncFault(target,()=>m.enqueue(p));
   assert.equal(first.result.ok,false);
   assert.ok(first.attempts>0);
   assert.ok(fs.existsSync(msg));
   const restarted=createPrivateSignalMailbox({directory:s.dir,now:()=>NOW});
   const read=withSyncFault(target,()=>restarted.list('calliope'));
   assert.equal(read.result.ok,false);
   assert.ok(read.attempts>0);
   assert.equal(fs.existsSync(path.join(s.dir,p.messageId+'.ack')),false);
   const recovered=restarted.list('calliope');
   assert.equal(recovered.ok,true);
   assert.deepEqual(recovered.items.map(x=>x.messageId),[p.messageId]);
   assert.equal(restarted.ack({recipient:'calliope',messageId:p.messageId}).ok,true);
   assert.deepEqual(restarted.list('calliope').items,[]);
  }finally{s.close();}
 });
}

test('draining a small mailbox does not exhaust its active-message limit; bounded replay custody remains independent',()=>{
 const s=sandbox();try{
  const open=()=>createPrivateSignalMailbox({directory:s.dir,now:()=>NOW,maxMessages:1,maxRetainedMessages:4});
  const first=accepted(),second=accepted(),third=accepted(),fourth=accepted(),fifth=accepted();
  let m=open();
  assert.equal(m.enqueue(first).ok,true);
  assert.equal(m.enqueue(second).status,'PRIVATE_MAILBOX_FULL','one outstanding ciphertext only');
  assert.equal(m.ack({recipient:'calliope',messageId:first.messageId}).ok,true);
  for(const p of [second,third,fourth]){
   m=open();
   assert.equal(m.enqueue(p).ok,true,'durably drained queue must retain independent replay capacity');
   assert.equal(m.list('calliope').items.length,1);
   assert.equal(m.ack({recipient:'calliope',messageId:p.messageId}).ok,true);
  }
  m=open();
  assert.equal(m.enqueue(first).status,'PRIVATE_MAILBOX_DUPLICATE');
  assert.equal(m.enqueue({...fifth,ciphertextBase64url:first.ciphertextBase64url}).status,'PRIVATE_MAILBOX_DUPLICATE');
  assert.equal(m.enqueue(fifth).status,'PRIVATE_MAILBOX_FULL','explicit retained identity ceiling');
  assert.deepEqual(m.list('calliope').items,[]);
  assert.equal(fs.readdirSync(s.dir).filter(x=>x.endsWith('.ack')).length,4);
 }finally{s.close();}
});

test('retained identity budget reserves acknowledgement capacity for every admitted message',()=>{
 const s=sandbox();try{
  const open=()=>createPrivateSignalMailbox({directory:s.dir,now:()=>NOW,maxMessages:2,maxRetainedMessages:3});
  const [a,b,c,d]=Array.from({length:4},accepted);
  let m=open();
  assert.equal(m.enqueue(a).ok,true);
  assert.equal(m.ack({recipient:'calliope',messageId:a.messageId}).ok,true);
  assert.equal(m.enqueue(b).ok,true);
  assert.equal(m.enqueue(c).ok,true);
  assert.equal(m.enqueue(d).status,'PRIVATE_MAILBOX_FULL');
  m=open();
  assert.equal(m.ack({recipient:'calliope',messageId:b.messageId}).ok,true);
  assert.equal(m.ack({recipient:'calliope',messageId:c.messageId}).ok,true);
  assert.equal(m.enqueue(d).status,'PRIVATE_MAILBOX_FULL');
  assert.equal(fs.readdirSync(s.dir).length,3);
  for(const invalid of [0,1,4097,1.5])assert.throws(()=>createPrivateSignalMailbox({
   directory:s.dir,maxMessages:2,maxRetainedMessages:invalid
  }),/INVALID_MAILBOX_CAPACITY/);
 }finally{s.close();}
});
