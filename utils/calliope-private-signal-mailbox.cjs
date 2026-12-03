'use strict';
/**
 * Owner-private opaque Signal ciphertext mailbox. SOURCE implementation
 * only: no live listener, no nginx route, no auto-created user tree.
 * Caller must pass an already existing 0700 directory outside .artifacts.
 * Duplicate messageId/payload cannot create a second delivery. Messages
 * remain until a recipient ack is fsynced; crash without ack is replayable.
 * This is not a V196 nonce ledger, ratchet store, or grant issuer.
 */
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const BRAND=new WeakSet();
const NAME=/^[a-z][a-z0-9-]{0,47}$/;
const SHA=/^[a-f0-9]{64}$/;
const B64=/^[A-Za-z0-9_-]+$/;
const MSG=/^[a-f0-9]{64}\.msg$/;
const ACK=/^[a-f0-9]{64}\.ack$/;
const LOCK='.mailbox-operation.lock';
const LOCK_WAIT_MS=500;
const DOMAIN='DEVPROXY-PRIVATE-SIGNAL-MAILBOX-V1\n';
const RECORD_LIMIT=96*1024; // 64 KiB ciphertext, base64url expansion and metadata.
const RECORD_FIELDS=['sender','recipient','project','messageId','signalMessageType',
 'ciphertextBase64url','byteLength','payloadSha256','storedAtMs','expiresAtMs'];
const FLAGS=Object.freeze({ownerApprovalGranted:false,exportAuthorized:false,
 executionAuthorized:false,healingPerformed:false,liveAttested:false,
 productionChangeAuthorized:false});
const DENY=Object.freeze({ok:false,status:'PRIVATE_MAILBOX_DENIED',...FLAGS});
const CANDIDATE=['ok','status','sender','recipient','project','messageId',
 'signalMessageType','ciphertextBase64url','byteLength','createdAtMs','expiresAtMs',
 'ownerApprovalGranted','exportAuthorized','executionAuthorized',
 'healingPerformed','liveAttested','productionChangeAuthorized'];
function exact(input,fields){
 try{
  if(!input||typeof input!=='object'||Array.isArray(input)||
     Object.getPrototypeOf(input)!==Object.prototype||
     Reflect.ownKeys(input).length!==fields.length)return null;
  const out=Object.create(null);
  for(const name of fields){
   const d=Object.getOwnPropertyDescriptor(input,name);
   if(!d||!Object.hasOwn(d,'value'))return null;
   out[name]=d.value;
  }
  return out;
 }catch{return null;}
}
function deny(status){
 return Object.freeze({ok:false,status,...FLAGS});
}
function validateDirectory(directory){
 if(typeof directory!=='string'||directory.length<2||directory.length>2048||
    !path.isAbsolute(directory)||path.normalize(directory)!==directory||
    directory==='/'||directory.endsWith(path.sep)||
    /[\x00-\x1f\x7f]/.test(directory)||
    directory.includes(`${path.sep}.artifacts${path.sep}`)||
    directory.endsWith(`${path.sep}.artifacts`))
  throw Error('INVALID_MAILBOX_DIRECTORY');
 try{
  const stat=fs.lstatSync(directory);
  if(!stat.isDirectory()||stat.isSymbolicLink()||
     (stat.mode&0o777)!==0o700||
     (typeof process.getuid==='function'&&stat.uid!==process.getuid())||
     fs.realpathSync(directory)!==directory)throw Error('INVALID_MAILBOX_DIRECTORY');
  return {dev:stat.dev,ino:stat.ino};
 }catch{throw Error('INVALID_MAILBOX_DIRECTORY');}
}
function listSafe(directory,expected,ownedLock){
 const current=validateDirectory(directory);
 if(current.dev!==expected.dev||current.ino!==expected.ino)
  throw Error('INVALID_MAILBOX_DIRECTORY');
 const names=fs.readdirSync(directory);
 if(!ownedLock||!names.includes(LOCK))throw Error('MAILBOX_LOCK_LOST');
 const lockStat=fs.lstatSync(path.join(directory,LOCK));
 if(!lockStat.isFile()||lockStat.nlink!==1||(lockStat.mode&0o777)!==0o600||
    lockStat.dev!==ownedLock.dev||lockStat.ino!==ownedLock.ino||lockStat.uid!==ownedLock.uid)
  throw Error('MAILBOX_LOCK_LOST');
 const records=names.filter(name=>name!==LOCK);
 for(const name of records){
  if(!MSG.test(name)&&!ACK.test(name))
   throw Error('UNSAFE_MAILBOX_ENTRY');
  // ACKs are security records: symlinks and group-readable files are
  // untrusted even when their filename looks legitimate.
  const st=fs.lstatSync(path.join(directory,name));
  if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||
     (st.mode&0o777)!==0o600||
     (typeof process.getuid==='function'&&st.uid!==process.getuid()))
   throw Error('UNSAFE_MAILBOX_ENTRY');
 }
 return records;
}
function payloadDigest(bytes){
 return crypto.createHash('sha256').update(bytes).digest('hex');
}
// Never read a private record to EOF without a bound. A nonblocking open
// also prevents a FIFO swapped in after listSafe from blocking the API.
function readBoundedRecord(fd,st){
 const buffer=Buffer.alloc(st.size+1);
 let offset=0;
 while(offset<buffer.length){
  const count=fs.readSync(fd,buffer,offset,buffer.length-offset,offset);
  if(count===0)break;
  offset+=count;
 }
 const after=fs.fstatSync(fd);
 if(offset!==st.size||after.size!==st.size||after.dev!==st.dev||
    after.ino!==st.ino||!after.isFile()||after.nlink!==1||
    after.mode!==st.mode||after.uid!==st.uid||after.gid!==st.gid||
    after.mtimeMs!==st.mtimeMs||after.ctimeMs!==st.ctimeMs)
  throw Error('UNSAFE_MAILBOX_ENTRY');
 return buffer.subarray(0,offset);
}
function readMsg(directory,name,durableDirectoryIdentity,requiresDurability=()=>true){
 const target=path.join(directory,name);
 let fd;
 try{
  fd=fs.openSync(target,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
  const st=fs.fstatSync(fd);
  if(!st.isFile()||st.nlink!==1||(st.mode&0o777)!==0o600||
     (typeof process.getuid==='function'&&st.uid!==process.getuid()))
   throw Error('UNSAFE_MAILBOX_ENTRY');
  if(st.size<1||st.size>RECORD_LIMIT)throw Error('UNSAFE_MAILBOX_ENTRY');
  const raw=readBoundedRecord(fd,st);
  if(raw.length!==st.size||!raw.toString('utf8').startsWith(DOMAIN))
   throw Error('UNSAFE_MAILBOX_ENTRY');
  const parsed=exact(JSON.parse(raw.slice(Buffer.byteLength(DOMAIN)).toString('utf8')),RECORD_FIELDS);
  if(!parsed||typeof parsed.sender!=='string'||!NAME.test(parsed.sender)||
     typeof parsed.recipient!=='string'||!NAME.test(parsed.recipient)||parsed.sender===parsed.recipient||
     typeof parsed.project!=='string'||!NAME.test(parsed.project)||
     parsed.messageId!==name.slice(0,64)||![2,3].includes(parsed.signalMessageType)||
     typeof parsed.ciphertextBase64url!=='string'||!B64.test(parsed.ciphertextBase64url)||
     !Number.isSafeInteger(parsed.byteLength)||parsed.byteLength<32||parsed.byteLength>65536||
     typeof parsed.payloadSha256!=='string'||!SHA.test(parsed.payloadSha256)||
     !Number.isSafeInteger(parsed.storedAtMs)||parsed.storedAtMs<=0||
     !Number.isSafeInteger(parsed.expiresAtMs)||parsed.expiresAtMs<=parsed.storedAtMs||
     parsed.expiresAtMs-parsed.storedAtMs>60000)throw Error('UNSAFE_MAILBOX_ENTRY');
  const ciphertext=Buffer.from(parsed.ciphertextBase64url,'base64url');
  if(ciphertext.length!==parsed.byteLength||ciphertext.toString('base64url')!==parsed.ciphertextBase64url||
     payloadDigest(ciphertext)!==parsed.payloadSha256)throw Error('UNSAFE_MAILBOX_ENTRY');
  // A complete record may survive an unsuccessful prior fsync. Do not
  // return a retry custody receipt until the same checked descriptor and
  // its containing directory have been synchronized successfully.
  if(durableDirectoryIdentity&&requiresDurability(parsed)){
   fs.fsyncSync(fd);fsyncDir(directory,durableDirectoryIdentity);
  }
  return parsed;
 }finally{if(fd!==undefined)fs.closeSync(fd);}
}
function readAckDigest(directory,name,expected){
 const target=path.join(directory,name);
 let fd;
 try{
  fd=fs.openSync(target,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
  // O_NOFOLLOW + fstat also close the listSafe -> read race.
  const st=fs.fstatSync(fd);
  if(!st.isFile()||st.nlink!==1||(st.mode&0o777)!==0o600||
     (typeof process.getuid==='function'&&st.uid!==process.getuid()))
   throw Error('UNSAFE_MAILBOX_ENTRY');
  if(st.size!==68)throw Error('UNSAFE_MAILBOX_ENTRY');
  const raw=readBoundedRecord(fd,st).toString('utf8');
  const m=/^V1\n([a-f0-9]{64})\n$/.exec(raw);
  if(!m)throw Error('UNSAFE_MAILBOX_ENTRY');
  // A visible tombstone is not proof of durable acknowledgement after an
  // interrupted write. Re-establish durability before suppressing a record.
  fs.fsyncSync(fd);fsyncDir(directory,expected);
  return m[1];
 }finally{if(fd!==undefined)fs.closeSync(fd);}
}
function fsyncDir(directory,expected){
 const rootFd=fs.openSync(directory,fs.constants.O_RDONLY|fs.constants.O_DIRECTORY|fs.constants.O_NOFOLLOW);
 try{
  const st=fs.fstatSync(rootFd);
  if(!st.isDirectory()||!expected||st.dev!==expected.dev||st.ino!==expected.ino||
     (st.mode&0o777)!==0o700||(typeof process.getuid==='function'&&st.uid!==process.getuid()))
   throw Error('INVALID_MAILBOX_DIRECTORY');
  fs.fsyncSync(rootFd);
 }finally{fs.closeSync(rootFd);}
}
function writeExclusive(directory,filename,body,mode,expected){
 const target=path.join(directory,filename);
 let fd;
 try{
  fd=fs.openSync(target,fs.constants.O_CREAT|fs.constants.O_EXCL|
    fs.constants.O_WRONLY|fs.constants.O_NOFOLLOW,mode);
  const st=fs.fstatSync(fd);
  if(!st.isFile()||st.nlink!==1||(st.mode&0o777)!==mode||
     (typeof process.getuid==='function'&&st.uid!==process.getuid()))
   throw Error('UNSAFE_MAILBOX_ENTRY');
  fs.writeFileSync(fd,body);
  fs.fsyncSync(fd);
 }finally{if(fd!==undefined)fs.closeSync(fd);}
 fsyncDir(directory,expected);
}
function createPrivateSignalMailbox({
 directory,now=Date.now,maxMessages=64,maxMessageBytes=32768,
 maxTotalBytes=262144,maxRetainedMessages=1024
}={}){
 if(typeof now!=='function'||
    !Number.isSafeInteger(maxMessages)||maxMessages<1||maxMessages>256||
    !Number.isSafeInteger(maxRetainedMessages)||maxRetainedMessages<maxMessages||maxRetainedMessages>4096||
    !Number.isSafeInteger(maxMessageBytes)||maxMessageBytes<256||
    maxMessageBytes>65536||
    !Number.isSafeInteger(maxTotalBytes)||maxTotalBytes<maxMessageBytes||
    maxTotalBytes>1048576)throw Error('INVALID_MAILBOX_CAPACITY');
 const expected=validateDirectory(directory);
 // Serialize cooperating readers and writers across processes. The lock is
 // transient coordination, not a durable delivery or replay record. A process
 // crash can leave it behind; never auto-delete a lock by age or PID.
 let ownedLock=null;
 function withOperation(operation){
  if(ownedLock)return DENY;
  const lockPath=path.join(directory,LOCK);
  const deadline=process.hrtime.bigint()+BigInt(LOCK_WAIT_MS)*1000000n;
  let fd,identity;
  try{
   while(true){
    const current=validateDirectory(directory);
    if(current.dev!==expected.dev||current.ino!==expected.ino)return DENY;
    try{
     fd=fs.openSync(lockPath,fs.constants.O_CREAT|fs.constants.O_EXCL|
      fs.constants.O_WRONLY|fs.constants.O_NOFOLLOW,0o600);
     break;
    }catch(err){
     if(err.code!=='EEXIST')return DENY;
     const existing=fs.lstatSync(lockPath,{throwIfNoEntry:false});
     if(existing&&(!existing.isFile()||existing.nlink!==1||(existing.mode&0o777)!==0o600||
        (typeof process.getuid==='function'&&existing.uid!==process.getuid())))return DENY;
     if(process.hrtime.bigint()>=deadline)return deny('PRIVATE_MAILBOX_BUSY');
     Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,5);
    }
   }
   identity=fs.fstatSync(fd);
   if(!identity.isFile()||identity.nlink!==1||(identity.mode&0o777)!==0o600||
      (typeof process.getuid==='function'&&identity.uid!==process.getuid()))return DENY;
   ownedLock=identity;
   let result;
   try{result=operation();}catch{result=DENY;}
   // Never release a lock that is no longer the same private inode.
   const current=validateDirectory(directory);
   const st=fs.lstatSync(lockPath);
   if(current.dev!==expected.dev||current.ino!==expected.ino||
      !st.isFile()||st.dev!==identity.dev||st.ino!==identity.ino||
      st.nlink!==1||st.uid!==identity.uid||(st.mode&0o777)!==0o600)return DENY;
   fs.unlinkSync(lockPath);
   return result;
  }catch{return DENY;}
  finally{
   ownedLock=null;
   if(fd!==undefined)fs.closeSync(fd);
  }
 }
 function acknowledgments(names){
  return new Map(names.filter(name=>ACK.test(name)).map(name=>[name.slice(0,64),readAckDigest(directory,name,expected)]));
 }
 function occupied(names){
  let bytes=0,messages=0;
  const payloads=new Set();
  const acks=acknowledgments(names);
  const identities=new Set(acks.keys());
  for(const name of names){
   if(MSG.test(name)){
    messages+=1;
    const st=fs.lstatSync(path.join(directory,name));
    if(st.isSymbolicLink()||!st.isFile())throw Error('UNSAFE_MAILBOX_ENTRY');
    bytes+=st.size;
    const rec=readMsg(directory,name);
    identities.add(rec.messageId);
    if(acks.has(rec.messageId)&&acks.get(rec.messageId)!==rec.payloadSha256)
     throw Error('UNSAFE_MAILBOX_ENTRY');
    payloads.add(rec.payloadSha256);
   }else if(ACK.test(name)){
    payloads.add(acks.get(name.slice(0,64)));
   }
  }
  return {bytes,messages,payloads,retainedMessages:identities.size};
 }
 function enqueue(input){
  const p=exact(input,CANDIDATE);
  if(!p||p.ok!==true||p.status!=='PRIVATE_DELIVERY_CANDIDATE_ONLY'||
     typeof p.sender!=='string'||!NAME.test(p.sender)||
     typeof p.recipient!=='string'||!NAME.test(p.recipient)||
     p.sender===p.recipient||
     typeof p.project!=='string'||!NAME.test(p.project)||
     typeof p.messageId!=='string'||!SHA.test(p.messageId)||
     ![2,3].includes(p.signalMessageType)||
     typeof p.ciphertextBase64url!=='string'||!B64.test(p.ciphertextBase64url)||
     !Number.isSafeInteger(p.byteLength)||p.byteLength<32||
     p.byteLength>maxMessageBytes||
     !Number.isSafeInteger(p.createdAtMs)||p.createdAtMs<=0||
     !Number.isSafeInteger(p.expiresAtMs)||p.expiresAtMs<=p.createdAtMs||
     p.expiresAtMs-p.createdAtMs>60000)return DENY;
  for(const flag of Object.keys(FLAGS)){
   if(p[flag]!==false)return DENY;
  }
  let bytes;
  try{bytes=Buffer.from(p.ciphertextBase64url,'base64url');}catch{return DENY;}
  if(bytes.length!==p.byteLength||
     bytes.toString('base64url')!==p.ciphertextBase64url)return DENY;
  const digest=payloadDigest(bytes);
  let at;
  try{at=now();}catch{return DENY;}
  if(!Number.isSafeInteger(at)||at<=0||at>Number.MAX_SAFE_INTEGER-60000||
     p.createdAtMs>at||p.expiresAtMs<=at)return DENY;
  function durableReceipt(rec){
   // An idempotent retry must not promise a new lease or revive a retained
   // record whose original admission lifetime has elapsed.
   if(at<rec.storedAtMs||at>=rec.expiresAtMs)return deny('PRIVATE_MAILBOX_EXPIRED');
   return Object.freeze({
    ok:true,status:'PRIVATE_MAILBOX_ENQUEUED',
    sender:rec.sender,role:rec.sender,recipient:rec.recipient,project:rec.project,
    messageId:rec.messageId,ciphertextDigest:rec.payloadSha256,
    byteLength:rec.byteLength,...FLAGS
   });
  }
  try{
   const names=listSafe(directory,expected,ownedLock);
   const msgName=p.messageId+'.msg';
   const ackName=p.messageId+'.ack';
   // The durable acknowledgment wins over retained ciphertext after interrupted
   // cleanup. Validate the tombstone and any surviving record before deciding.
   if(names.includes(ackName)){
    const digest=readAckDigest(directory,ackName,expected);
    if(names.includes(msgName)&&readMsg(directory,msgName).payloadSha256!==digest)return DENY;
    return deny('PRIVATE_MAILBOX_DUPLICATE');
   }
   if(names.includes(msgName)){
    const rec=readMsg(directory,msgName,expected);
    if(rec.sender===p.sender&&rec.recipient===p.recipient&&rec.project===p.project&&
       rec.messageId===p.messageId&&rec.signalMessageType===p.signalMessageType&&
       rec.payloadSha256===digest)
     return durableReceipt(rec);
    return deny('PRIVATE_MAILBOX_DUPLICATE_MISMATCH');
   }
   const used=occupied(names);
   if(used.payloads.has(digest))
    return deny('PRIVATE_MAILBOX_DUPLICATE');
   // Reserve one retained identity at admission, not at acknowledgment.
   // The active ciphertext quota and lifetime replay custody quota are
   // independent; no automatic expiry or deletion of replay evidence.
   // The enclosing operation lock serializes inventory and record creation.
   if(used.retainedMessages>=maxRetainedMessages||used.messages>=maxMessages)
    return deny('PRIVATE_MAILBOX_FULL');
   const record={
    sender:p.sender,recipient:p.recipient,project:p.project,
    messageId:p.messageId,signalMessageType:p.signalMessageType,
    ciphertextBase64url:p.ciphertextBase64url,byteLength:p.byteLength,
    payloadSha256:digest,storedAtMs:at,expiresAtMs:p.expiresAtMs
   };
   const serialized=DOMAIN+JSON.stringify(record);
   if(used.bytes+Buffer.byteLength(serialized)>maxTotalBytes)return deny('PRIVATE_MAILBOX_FULL');
   writeExclusive(directory,msgName,serialized,0o600,expected);
   return durableReceipt(record);
  }catch(err){
   if(err&&err.code==='EEXIST'){
    try{
     const names=listSafe(directory,expected,ownedLock);
     if(names.includes(p.messageId+'.ack')){
      const digest=readAckDigest(directory,p.messageId+'.ack',expected);
      if(names.includes(p.messageId+'.msg')&&readMsg(directory,p.messageId+'.msg').payloadSha256!==digest)return DENY;
      return deny('PRIVATE_MAILBOX_DUPLICATE');
     }
     const rec=readMsg(directory,p.messageId+'.msg',expected);
     if(rec.sender===p.sender&&rec.recipient===p.recipient&&rec.project===p.project&&
        rec.messageId===p.messageId&&rec.signalMessageType===p.signalMessageType&&
        rec.payloadSha256===digest)
      return durableReceipt(rec);
     return deny('PRIVATE_MAILBOX_DUPLICATE_MISMATCH');
    }catch{return deny('PRIVATE_MAILBOX_DUPLICATE');}
   }
   return DENY;
  }
 }
 function list(recipient){
  if(typeof recipient!=='string'||!NAME.test(recipient))return DENY;
  let at;
  try{at=now();}catch{return DENY;}
  if(!Number.isSafeInteger(at)||at<=0)return DENY;
  try{
   const names=listSafe(directory,expected,ownedLock);
   const acked=acknowledgments(names);
   const items=[];
   for(const name of names){
    if(!MSG.test(name))continue;
    const id=name.slice(0,64);
    // A failed enqueue can leave complete but not yet durable ciphertext.
    // Only expose eligible recipient records after synchronizing that same
    // checked descriptor and its directory; never reread or renew the lease.
    const rec=readMsg(directory,name,expected,record=>
     !acked.has(id)&&record.recipient===recipient&&
     at>=record.storedAtMs&&at<record.expiresAtMs);
    if(acked.has(id)){
     if(acked.get(id)!==rec.payloadSha256)return DENY;
     continue;
    }
    if(rec.recipient!==recipient)continue;
    if(!Number.isSafeInteger(rec.storedAtMs)||
       !Number.isSafeInteger(rec.expiresAtMs)||
       rec.expiresAtMs<=rec.storedAtMs||
       rec.expiresAtMs-rec.storedAtMs>60000)return DENY;
    if(at<rec.storedAtMs||rec.expiresAtMs<=at)continue;
    items.push(Object.freeze({
     messageId:rec.messageId,sender:rec.sender,project:rec.project,
     signalMessageType:rec.signalMessageType,
     ciphertextBase64url:rec.ciphertextBase64url,
     byteLength:rec.byteLength,storedAtMs:rec.storedAtMs
    }));
   }
   items.sort((a,b)=>a.storedAtMs-b.storedAtMs||a.messageId.localeCompare(b.messageId));
   return Object.freeze({
    ok:true,status:'PRIVATE_MAILBOX_LIST',recipient,items:Object.freeze(items),
    ...FLAGS
   });
  }catch{return DENY;}
 }
 function ack({recipient,messageId}={}){
  if(typeof recipient!=='string'||!NAME.test(recipient)||
     typeof messageId!=='string'||!SHA.test(messageId))return DENY;
  try{
   const names=listSafe(directory,expected,ownedLock);
   const msgName=messageId+'.msg';
   const ackName=messageId+'.ack';
   if(names.includes(ackName)){
    const digest=readAckDigest(directory,ackName,expected);
    if(names.includes(msgName)&&readMsg(directory,msgName).payloadSha256!==digest)return DENY;
    return deny('PRIVATE_MAILBOX_DUPLICATE');
   }
   if(!names.includes(msgName))return deny('PRIVATE_MAILBOX_MISSING');
   const rec=readMsg(directory,msgName);
   if(rec.recipient!==recipient||rec.messageId!==messageId)return DENY;
   if(typeof rec.payloadSha256!=='string'||!SHA.test(rec.payloadSha256))
    return DENY;
   writeExclusive(directory,ackName,'V1\n'+rec.payloadSha256+'\n',0o600,expected);
   try{fs.unlinkSync(path.join(directory,msgName));}catch{/* ack is the commit */}
   fsyncDir(directory,expected);
   return Object.freeze({
    ok:true,status:'PRIVATE_MAILBOX_ACKED',messageId,recipient,...FLAGS
   });
  }catch(err){
   if(err&&err.code==='EEXIST')return deny('PRIVATE_MAILBOX_DUPLICATE');
   return DENY;
  }
 }
 const instance=Object.freeze({
  enqueue:input=>withOperation(()=>enqueue(input)),
  list:recipient=>withOperation(()=>list(recipient)),
  ack:input=>withOperation(()=>ack(input))
 });
 BRAND.add(instance);
 return instance;
}
function isPrivateSignalMailbox(value){
 return !!value&&typeof value==='object'&&BRAND.has(value);
}
module.exports=Object.freeze({createPrivateSignalMailbox,isPrivateSignalMailbox});
