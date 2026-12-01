'use strict';
/* V200 RED-first: enrolled Signal identity fingerprints must be reciprocal. */
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {createTransportIdentity}=require('../../utils/devproxy-v199-device-proof.cjs');
const {openEnrollmentRegistry}=require('../../utils/devproxy-v199-enrollment-registry.cjs');
const {createPrivateSignalMailbox}=require('../../utils/calliope-private-signal-mailbox.cjs');
const {createLivePrivateSignalService}=require('../../utils/devproxy-v199-live-signal-service.cjs');
function sandbox(){
 const parent=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'devproxy-v200-peers-')));
 fs.chmodSync(parent,0o700);
 const enrollment=path.join(parent,'enrollment'),mailbox=path.join(parent,'mailbox');
 fs.mkdirSync(enrollment,{mode:0o700});
 fs.mkdirSync(mailbox,{mode:0o700});
 fs.mkdirSync(path.join(enrollment,'proof-nonces'),{mode:0o700});
 return {parent,enrollment,mailbox,close(){fs.rmSync(parent,{recursive:true,force:true});}};
}
test('RED: independent peer enrollment cannot accept asymmetric Signal fingerprints',()=>{
 const s=sandbox();
 try{
  const r=openEnrollmentRegistry(s.enrollment);
  const a=createTransportIdentity(),b=createTransportIdentity();
  const tra='ab'.repeat(32),cal='cd'.repeat(32);
  r.enroll({version:1,role:'trajectory',deviceId:a.deviceId,revoked:false,
   transportPublicKeySpki:a.transportPublicKeySpki,signalIdentitySha256:tra,peerSignalIdentitySha256:cal});
  r.enroll({version:1,role:'calliope',deviceId:b.deviceId,revoked:false,
   transportPublicKeySpki:b.transportPublicKeySpki,signalIdentitySha256:cal,
   peerSignalIdentitySha256:'ef'.repeat(32)});
  const svc=createLivePrivateSignalService({enrollmentDir:s.enrollment,
   mailbox:createPrivateSignalMailbox({directory:s.mailbox})});
  assert.equal(svc.isRecipientEnrolled({recipient:'calliope'}),false,
   'a peer must refuse one-sided/mismatched identity pins');
 }finally{s.close();}
});
test('GREEN control: reciprocal Signal fingerprints and distinct Ed25519 transport identities are enrolled',()=>{
 const s=sandbox();
 try{
  const r=openEnrollmentRegistry(s.enrollment);
  const a=createTransportIdentity(),b=createTransportIdentity();
  const tra='ab'.repeat(32),cal='cd'.repeat(32);
  r.enroll({version:1,role:'trajectory',deviceId:a.deviceId,revoked:false,
   transportPublicKeySpki:a.transportPublicKeySpki,signalIdentitySha256:tra,peerSignalIdentitySha256:cal});
  r.enroll({version:1,role:'calliope',deviceId:b.deviceId,revoked:false,
   transportPublicKeySpki:b.transportPublicKeySpki,signalIdentitySha256:cal,peerSignalIdentitySha256:tra});
  const svc=createLivePrivateSignalService({enrollmentDir:s.enrollment,
   mailbox:createPrivateSignalMailbox({directory:s.mailbox})});
  assert.equal(svc.isRecipientEnrolled({recipient:'calliope'}),true);
 }finally{s.close();}
});

function pairedFixture(s){
 const r=openEnrollmentRegistry(s.enrollment),a=createTransportIdentity(),b=createTransportIdentity();
 const tra='ab'.repeat(32),cal='cd'.repeat(32);
 const row=(role,id,signal,peer)=>({version:1,role,deviceId:id.deviceId,revoked:false,
   transportPublicKeySpki:id.transportPublicKeySpki,signalIdentitySha256:signal,peerSignalIdentitySha256:peer});
 r.enroll(row('trajectory',a,tra,cal));r.enroll(row('calliope',b,cal,tra));
 const svc=createLivePrivateSignalService({enrollmentDir:s.enrollment,mailbox:createPrivateSignalMailbox({directory:s.mailbox})});
 return {r,a,b,tra,cal,row,svc};
}
function authenticate(svc,identity){
 const {signDeviceProof}=require('../../utils/devproxy-v199-device-proof.cjs');
 const crypto=require('node:crypto'),time=String(Date.now()),nonce=crypto.randomBytes(32).toString('hex');
 const pathname='/devproxy/api/signal/private/inbox',body=Buffer.alloc(0);
 const sig=signDeviceProof({privateKeyPkcs8:identity.transportPrivateKeyPkcs8,method:'GET',pathname,body,time,nonce,deviceId:identity.deviceId});
 return svc.authenticateRequest({method:'GET',url:pathname,headers:{
  'x-devproxy-device-id':identity.deviceId,'x-devproxy-device-time':time,'x-devproxy-device-nonce':nonce,'x-devproxy-device-sig':sig}},body);
}
test('structural role and device ID alone cannot substitute for a live authenticated proof',()=>{
 const s=sandbox();try{
  const {svc,a}=pairedFixture(s);
  const forged=Object.freeze({role:'trajectory',deviceId:a.deviceId});
  assert.equal(svc.resolveAuthenticatedSender(forged),null);
  assert.equal(svc.authenticatedRecipient(forged),null);
  const proof=authenticate(svc,a);
  assert.ok(proof);
  assert.equal(svc.resolveAuthenticatedSender(proof).sender,'trajectory');
  assert.equal(svc.authenticatedRecipient(proof),'trajectory');
 }finally{s.close();}
});
test('authenticated proof cannot cross changed reciprocal enrollment even when transport identity is reused',()=>{
 const s=sandbox();try{
  const {r,svc,a,b,row,tra,cal}=pairedFixture(s);
  const proof=authenticate(svc,a);assert.ok(proof);
  assert.equal(svc.authenticatedRecipient(proof),'trajectory');
  r.revoke(a.deviceId);r.revoke(b.deviceId);
  const next='ef'.repeat(32);
  r.enroll(row('trajectory',a,next,cal));r.enroll(row('calliope',b,cal,next));
  assert.equal(svc.resolveAuthenticatedSender(proof),null);
  assert.equal(svc.authenticatedRecipient(proof),null);
  const fresh=authenticate(svc,a);assert.ok(fresh);
  assert.equal(svc.resolveAuthenticatedSender(fresh).senderSignalKeySha256,next);
 }finally{s.close();}
});
test('pair authorization reads one coherent registry snapshot instead of assembling identities from separate reads',()=>{
 const s=sandbox();try{
  const {svc}=pairedFixture(s);
  const file=path.join(s.enrollment,'enrollment.json'),identity=fs.statSync(file);
  const original=fs.openSync;
  let reads=0;
  fs.openSync=function(target,...args){
   if(target===file)reads++;
   return original.call(fs,target,...args);
  };
  try{assert.equal(svc.isRecipientEnrolled({recipient:'calliope'}),true);}
  finally{fs.openSync=original;}
  assert.equal(reads,1,'one checked registry read for both reciprocal roles');
 }finally{s.close();}
});
