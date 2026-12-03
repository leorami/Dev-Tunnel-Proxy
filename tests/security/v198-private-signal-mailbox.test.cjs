'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const {spawn}=require('node:child_process');
const {createPrivateSignalCiphertextAdmission}=
  require('../../utils/calliope-private-signal-admission.cjs');
const {createPrivateSignalMailbox}=
  require('../../utils/calliope-private-signal-mailbox.cjs');

const NOW=1800000000000;
const SHA='a'.repeat(64);
const FLAGS=['ownerApprovalGranted','exportAuthorized','executionAuthorized',
 'healingPerformed','liveAttested','productionChangeAuthorized'];
function sandbox(){
 const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'devproxy-v198-mbox-')));
 fs.chmodSync(root,0o700);
 const dir=path.join(root,'mailbox');
 fs.mkdirSync(dir,{mode:0o700});
 return {root,dir,close(){fs.rmSync(root,{recursive:true,force:true});}};
}
function principal(){return {sender:'trajectory',project:'demo-studio',
  recipient:'calliope',senderSignalKeySha256:SHA,recipientSignalKeySha256:'c'.repeat(64)};}
function packet(messageId,bytes){
 const ciphertextBase64url=Buffer.from(bytes||crypto.randomBytes(88)).toString('base64url');
 return {version:1,recipient:'calliope',messageId,
  signalMessageType:3,ciphertextBase64url,createdAtMs:NOW-1000,expiresAtMs:NOW+9000};
}
function candidate(boxOpts,packetOpts){
 const gate=createPrivateSignalCiphertextAdmission({
  now:()=>NOW,resolveAuthenticatedSender:()=>principal(),isRecipientEnrolled:()=>true
 });
 const id=packetOpts&&packetOpts.messageId||crypto.randomBytes(32).toString('hex');
 const pkt=packet(id,packetOpts&&packetOpts.bytes);
 const admitted=gate.admit(pkt,{});
 assert.equal(admitted.ok,true);
 return {admitted,packet:pkt,mailbox:createPrivateSignalMailbox({
  directory:boxOpts.dir,now:()=>NOW,maxMessages:boxOpts.maxMessages||8,
  maxTotalBytes:boxOpts.maxTotalBytes||65536
 })};
}
function noAuthority(result){
 assert.equal(Object.isFrozen(result),true);
 for(const flag of FLAGS)assert.equal(result[flag],false,flag);
 for(const key of ['plaintext','privateKey','path','url','exportPath','hostCommand',
  'ownerSession','grantId','sourceFile','fileBytes']){
  assert.equal(Object.hasOwn(result,key),false,key);
 }
}

test('RED: existing 0700 mailbox required; missing, symlink, world-readable and .artifacts paths rejected',()=>{
 const s=sandbox();
 try{
  const mk=dir=>createPrivateSignalMailbox({directory:dir});
  assert.throws(()=>mk('/'),/INVALID_MAILBOX_DIRECTORY/);
  assert.throws(()=>mk('relative'),/INVALID_MAILBOX_DIRECTORY/);
  const missing=path.join(s.root,'nope');
  assert.throws(()=>mk(missing),/INVALID_MAILBOX_DIRECTORY/);
  const alias=path.join(s.root,'shortcut');fs.symlinkSync(s.dir,alias);
  assert.throws(()=>mk(alias),/INVALID_MAILBOX_DIRECTORY/);
  fs.chmodSync(s.dir,0o755);
  assert.throws(()=>mk(s.dir),/INVALID_MAILBOX_DIRECTORY/);
  fs.chmodSync(s.dir,0o700);
  const artifacts=path.join(s.root,'.artifacts','mailbox');
  fs.mkdirSync(path.dirname(artifacts),{mode:0o700,recursive:true});
  fs.mkdirSync(artifacts,{mode:0o700});
  assert.throws(()=>mk(artifacts),/INVALID_MAILBOX_DIRECTORY/);
 }finally{s.close();}
});

test('GREEN: admitted ciphertext enqueues once; duplicate messageId and payload cannot deliver twice',()=>{
 const s=sandbox();
 try{
  const bytes=crypto.randomBytes(96);
  const first=candidate({dir:s.dir},{bytes,messageId:'b'.repeat(64)});
  const queued=first.mailbox.enqueue(first.admitted);
  assert.equal(queued.ok,true);
  assert.equal(queued.status,'PRIVATE_MAILBOX_ENQUEUED');
  assert.equal(queued.role,'trajectory');
  assert.equal(queued.recipient,'calliope');
  assert.equal(queued.messageId,'b'.repeat(64));
  assert.match(queued.ciphertextDigest,/^[a-f0-9]{64}$/);
  assert.equal(Object.hasOwn(queued,'ciphertextBase64url'),false);
  noAuthority(queued);
  const again=first.mailbox.enqueue(first.admitted);
  assert.equal(again.ok,true);
  assert.equal(again.status,'PRIVATE_MAILBOX_ENQUEUED');
  assert.equal(again.messageId,queued.messageId);
  assert.equal(again.recipient,queued.recipient);
  assert.equal(again.role,queued.role);
  assert.equal(again.ciphertextDigest,queued.ciphertextDigest);
  const names=fs.readdirSync(s.dir).filter(n=>n.endsWith('.msg'));
  assert.equal(names.length,1);
  const otherId=candidate({dir:s.dir},{bytes,messageId:'d'.repeat(64)});
  const dupPayload=first.mailbox.enqueue(otherId.admitted);
  assert.equal(dupPayload.ok,false);
  assert.equal(dupPayload.status,'PRIVATE_MAILBOX_DUPLICATE');
  const clash=candidate({dir:s.dir},{bytes:crypto.randomBytes(96),messageId:'b'.repeat(64)});
  const mismatched=first.mailbox.enqueue(clash.admitted);
  assert.equal(mismatched.ok,false);
  assert.equal(mismatched.status,'PRIVATE_MAILBOX_DUPLICATE_MISMATCH');
 }finally{s.close();}
});

test('GREEN: only the bound recipient lists ciphertext; ack is durable across reconstruction',()=>{
 const s=sandbox();
 try{
  const c=candidate({dir:s.dir},{});
  assert.equal(c.mailbox.enqueue(c.admitted).ok,true);
  const stranger=c.mailbox.list('trajectory');
  assert.equal(stranger.ok,true);
  assert.equal(stranger.items.length,0);
  const open=c.mailbox.list('calliope');
  assert.equal(open.ok,true);
  assert.equal(open.items.length,1);
  assert.equal(open.items[0].messageId,c.admitted.messageId);
  assert.equal(open.items[0].ciphertextBase64url,c.admitted.ciphertextBase64url);
  noAuthority(open);
  const firstAck=c.mailbox.ack({recipient:'calliope',messageId:c.admitted.messageId});
  assert.equal(firstAck.ok,true);
  assert.equal(firstAck.status,'PRIVATE_MAILBOX_ACKED');
  const restarted=createPrivateSignalMailbox({directory:s.dir,now:()=>NOW});
  assert.equal(restarted.list('calliope').items.length,0);
  const secondAck=restarted.ack({recipient:'calliope',messageId:c.admitted.messageId});
  assert.equal(secondAck.ok,false);
  assert.equal(secondAck.status,'PRIVATE_MAILBOX_DUPLICATE');
 }finally{s.close();}
});

test('RED: expired ciphertext is not delivered but is not silently deleted before ack',()=>{
 const s=sandbox();
 try{
  const c=candidate({dir:s.dir},{});
  assert.equal(c.mailbox.enqueue(c.admitted).ok,true);
  const later=createPrivateSignalMailbox({directory:s.dir,now:()=>NOW+120000});
  const listed=later.list('calliope');
  assert.equal(listed.ok,true);
  assert.equal(listed.items.length,0);
  const files=fs.readdirSync(s.dir);
  assert.equal(files.some(name=>name.endsWith('.msg')),true);
  const acked=later.ack({recipient:'calliope',messageId:c.admitted.messageId});
  assert.equal(acked.ok,true);
 }finally{s.close();}
});

test('RED: quota exhaustion and unexpected filenames fail closed',()=>{
 const s=sandbox();
 try{
  const small=createPrivateSignalMailbox({directory:s.dir,now:()=>NOW,maxMessages:1});
  const a=candidate({dir:s.dir},{});
  assert.equal(small.enqueue(a.admitted).ok,true);
  const b=candidate({dir:s.dir},{});
  const full=small.enqueue(b.admitted);
  assert.equal(full.ok,false);
  assert.equal(full.status,'PRIVATE_MAILBOX_FULL');
  fs.writeFileSync(path.join(s.dir,'not-a-message'),'x');
  const poisoned=createPrivateSignalMailbox({directory:s.dir,now:()=>NOW});
  const listed=poisoned.list('calliope');
  assert.equal(listed.ok,false);
 }finally{s.close();}
});

test('RED: extra candidate fields, caller filenames and symlink traversal cannot enqueue',()=>{
 const s=sandbox();
 try{
  const c=candidate({dir:s.dir},{});
  const extra={...c.admitted,path:'/Users/owner/.ssh/id_ed25519'};
  assert.equal(c.mailbox.enqueue(extra).ok,false);
  const proto=Object.assign(Object.create({ownerApproved:true}),c.admitted);
  assert.equal(c.mailbox.enqueue(proto).ok,false);
  const link=path.join(s.dir,'e'.repeat(64)+'.msg');
  fs.symlinkSync('/tmp',link);
  const listed=c.mailbox.list('calliope');
  assert.equal(listed.ok,false);
 }finally{s.close();}
});

test('RED: concurrent O_EXCL enqueue of one messageId admits exactly one',async()=>{
 const s=sandbox();
 try{
  const c=candidate({dir:s.dir},{});
  const payload=JSON.stringify(c.admitted);
  const childSource=`const m=require(process.argv[1]);const box=m.createPrivateSignalMailbox({directory:process.argv[2],now:()=>1800000000000,maxMessages:8});const got=box.enqueue(JSON.parse(process.argv[3]));process.stdout.write(got.ok?'1':'0');`;
  function child(){
   return new Promise((resolve,reject)=>{
    const proc=spawn(process.execPath,['-e',childSource,
      require.resolve('../../utils/calliope-private-signal-mailbox.cjs'),s.dir,payload],
      {stdio:['ignore','pipe','pipe']});
    let output='',err='';
    proc.stdout.on('data',v=>output+=v.toString());
    proc.stderr.on('data',v=>err+=v.toString());
    proc.on('exit',code=>code===0?resolve(output):reject(Error('child failed '+code+':'+err.slice(0,450))));
   });
  }
  const outcomes=await Promise.all(Array.from({length:6},()=>child()));
  assert.equal(outcomes.filter(x=>x==='1').length,6);
  assert.equal(fs.readdirSync(s.dir).filter(n=>n.endsWith('.msg')).length,1);
 }finally{s.close();}
});

test('RED: mailbox helper never imports process/network spawn and does not use the V196 ledger path',()=>{
 const file=require.resolve('../../utils/calliope-private-signal-mailbox.cjs');
 const source=fs.readFileSync(file,'utf8');
 assert.doesNotMatch(source,/require\(['"](?:node:)?(?:http|https|net|tls|child_process|worker_threads)['"]\)/);
 assert.doesNotMatch(source,/calliope-durable-replay-ledger|signalDecrypt|process\.env|spawn\s*\(/);
 assert.match(source,/O_EXCL/);
 assert.match(source,/fsyncSync/);
});

test('admission expiry survives the mailbox boundary without extending the sender lifetime',()=>{
 const s=sandbox();
 try{
  const c=candidate({dir:s.dir},{});
  let clock=NOW+500;
  const m=createPrivateSignalMailbox({directory:s.dir,now:()=>clock});
  assert.equal(m.enqueue(c.admitted).ok,true);
  clock=c.packet.expiresAtMs-1;
  assert.equal(m.list('calliope').items.length,1);
  clock=c.packet.expiresAtMs;
  assert.equal(m.list('calliope').items.length,0);
  assert.equal(fs.existsSync(path.join(s.dir,c.admitted.messageId+'.msg')),true);
 }finally{s.close();}
});
test('expired admission cannot gain a fresh lease merely by waiting before enqueue',()=>{
 const s=sandbox();
 try{
  const c=candidate({dir:s.dir},{});
  const m=createPrivateSignalMailbox({directory:s.dir,now:()=>c.packet.expiresAtMs});
  assert.equal(m.enqueue(c.admitted).ok,false);
  assert.deepEqual(fs.readdirSync(s.dir),[]);
 }finally{s.close();}
});
test('clock before observed storage cannot expose a future mailbox record',()=>{
 const s=sandbox();
 try{
  const c=candidate({dir:s.dir},{});
  const m=createPrivateSignalMailbox({directory:s.dir,now:()=>NOW+500});
  assert.equal(m.enqueue(c.admitted).ok,true);
  const earlier=createPrivateSignalMailbox({directory:s.dir,now:()=>NOW});
  const result=earlier.list('calliope');
  assert.equal(result.ok,true);
  assert.equal(result.items.length,0);
  assert.equal(fs.existsSync(path.join(s.dir,c.admitted.messageId+'.msg')),true);
 }finally{s.close();}
});
test('a fresh admission of expired retained ciphertext cannot produce a new positive enqueue receipt',()=>{
 const s=sandbox();
 try{
  const c=candidate({dir:s.dir},{});
  let clock=NOW;
  const m=createPrivateSignalMailbox({directory:s.dir,now:()=>clock});
  assert.equal(m.enqueue(c.admitted).ok,true);
  clock=c.packet.expiresAtMs+1;
  const gate=createPrivateSignalCiphertextAdmission({
   now:()=>clock,resolveAuthenticatedSender:()=>principal(),isRecipientEnrolled:()=>true
  });
  const renewed=gate.admit({...c.packet,createdAtMs:clock-1,expiresAtMs:clock+9000},{});
  assert.equal(renewed.ok,true);
  const result=m.enqueue(renewed);
  assert.equal(result.ok,false);
  assert.equal(result.status,'PRIVATE_MAILBOX_EXPIRED');
  assert.equal(m.list('calliope').items.length,0);
 }finally{s.close();}
});

test('distinct cross-process enqueues cannot both consume the last mailbox slot',()=>{
 const s=sandbox();try{
  const first=candidate({dir:s.dir,maxMessages:1},{});
  const second=candidate({dir:s.dir,maxMessages:1},{});
  const original=fs.openSync;
  const {spawnSync}=require('node:child_process');
  let childResult;
  fs.openSync=function(file,flags,...args){
   if(file===path.join(s.dir,first.admitted.messageId+'.msg') &&
      (flags&fs.constants.O_EXCL)!==0 && !childResult){
    // First process has already read quota and replay inventory. Run a
    // genuinely independent process before the first record is created.
    const source=`const m=require(process.argv[1]);const box=m.createPrivateSignalMailbox({directory:process.argv[2],now:()=>1800000000000,maxMessages:1});process.stdout.write(JSON.stringify(box.enqueue(JSON.parse(process.argv[3]))));`;
    const result=spawnSync(process.execPath,['-e',source,
     require.resolve('../../utils/calliope-private-signal-mailbox.cjs'),s.dir,JSON.stringify(second.admitted)],
     {encoding:'utf8',timeout:10000});
    assert.equal(result.status,0,result.stderr);
    childResult=JSON.parse(result.stdout);
   }
   return original.call(fs,file,flags,...args);
  };
  let firstResult;
  try{firstResult=first.mailbox.enqueue(first.admitted);}finally{fs.openSync=original;}
  assert.ok(childResult,'fixture must reach the interprocess admission boundary');
  assert.equal(firstResult.ok,true);
  assert.equal(childResult.ok,false,'distinct writer must not overbook the same last slot');
  assert.deepEqual(first.mailbox.list('calliope').items.map(x=>x.messageId),[first.admitted.messageId]);
  assert.equal(first.mailbox.ack({recipient:'calliope',messageId:first.admitted.messageId}).ok,true);
  assert.equal(second.mailbox.enqueue(second.admitted).ok,true,'retry after release must recover');
 }finally{s.close();}
});

test('an existing private operation lock denies competing custody without deleting the lock or record',()=>{
 const s=sandbox();try{
  const c=candidate({dir:s.dir},{});
  assert.equal(c.mailbox.enqueue(c.admitted).ok,true);
  const lock=path.join(s.dir,'.mailbox-operation.lock');
  fs.writeFileSync(lock,'retained-owner-lock',{mode:0o600});
  assert.equal(c.mailbox.list('calliope').status,'PRIVATE_MAILBOX_BUSY');
  assert.equal(c.mailbox.ack({recipient:'calliope',messageId:c.admitted.messageId}).status,'PRIVATE_MAILBOX_BUSY');
  assert.equal(fs.readFileSync(lock,'utf8'),'retained-owner-lock');
  assert.ok(fs.existsSync(path.join(s.dir,c.admitted.messageId+'.msg')));
  fs.unlinkSync(lock); // fixture operator explicitly removes the known lock
  assert.equal(c.mailbox.list('calliope').items.length,1);
  assert.equal(c.mailbox.ack({recipient:'calliope',messageId:c.admitted.messageId}).ok,true);
 }finally{s.close();}
});

test('invalid acknowledgement does not poison subsequent mailbox custody',()=>{
 const s=sandbox();try{
  const c=candidate({dir:s.dir},{});
  assert.equal(c.mailbox.ack(null).ok,false);
  assert.equal(c.mailbox.enqueue(c.admitted).ok,true);
  assert.equal(c.mailbox.list('calliope').items.length,1);
  assert.equal(c.mailbox.ack({recipient:'calliope',messageId:c.admitted.messageId}).ok,true);
  assert.equal(fs.existsSync(path.join(s.dir,'.mailbox-operation.lock')),false);
 }finally{s.close();}
});
