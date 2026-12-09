/* DESIGN reference only. No actual network, cache, files or model calls.
 * Decodes #382's actual GET and POST contract, NOT a future CAS protocol.
 * A matching POST receipt establishes acknowledgement, not durable/current state.
 */
'use strict';
const record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype;
const validStore=x=>record(x)&&record(x.routes)&&Object.values(x.routes).every(b=>record(b)&&(!Object.hasOwn(b,'notifications')||(Array.isArray(b.notifications)&&b.notifications.every(record))));
const clone=x=>JSON.parse(JSON.stringify(x));
function canonical(x){
 if(Array.isArray(x))return x.map(canonical);
 if(record(x))return Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])]));
 return x;
}
const equal=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
function readEvidence(status,stateHeader,body){
 if(status===401||status===403)return {kind:'authorization-rejected'};
 if(status!==200||!validStore(body))return {kind:'unavailable'};
 if(stateHeader==='absent'&&equal(body,{routes:{}}))return {kind:'observed',storeState:'absent',store:clone(body)};
 if(stateHeader==='present')return {kind:'observed',storeState:'present',store:clone(body)};
 // A legacy cache/response is not a trustworthy empty or current baseline.
 return {kind:'unverified'};
}
function writeEvidence(status,body,submitted){
 if(status===401||status===403||status===400)return {kind:'rejected'};
 if(status===200&&validStore(body)&&validStore(submitted)&&equal(body,submitted))return {kind:'acknowledged',store:clone(body)};
 return {kind:'uncertain'};
}
function createController(){
 let generation=0,phase='idle',current=null,prior=null,draft=null,submitted=null,receipt=null,readProblem=null;
 const copy=x=>x===null?null:clone(x);
 function snapshot(){return {generation,phase,current:copy(current),prior:copy(prior),draft:copy(draft),submitted:copy(submitted),receipt:copy(receipt),readProblem,canRead:!['reading','writing'].includes(phase),concurrentProtection:'not-supported'};}
 function beginRead(){
  if(!snapshot().canRead)return null;
  if(current)prior=current;
  current=null;readProblem=null;phase='reading';return ++generation;
 }
 function finishRead(id,status,header,body){
  if(id!==generation||phase!=='reading')return false;
  const evidence=readEvidence(status,header,body);
  if(evidence.kind==='observed'){current=evidence;prior=null;phase='observed';}
  else{readProblem=evidence.kind;phase='unavailable';}
  // Never silently rebase or erase draft, submitted snapshot or receipt.
  return true;
 }
 function setDraft(value){
  if(!validStore(value)||phase==='writing')return false;
  draft=clone(value);return true;
 }
 // This is only an observation of an existing explicit write, NOT permission
 // to issue one. Actual revision-bound server authorization remains absent.
 function observeExplicitSubmission(value){
  if(!current||phase!=='observed'||!draft||!validStore(value)||!equal(value,draft))return null;
  submitted=clone(value);receipt=null;prior=current;current=null;phase='writing';return ++generation;
 }
 function finishWrite(id,status,body){
  if(id!==generation||phase!=='writing')return false;
  receipt=writeEvidence(status,body,submitted);phase='reconcile';return true;
 }
 function reconciliation(){
  if(!current||!submitted||!receipt)return 'unverified';
  return equal(current.store,submitted)?'submitted-content-observed':'different-content-observed';
 }
 return {snapshot,beginRead,finishRead,setDraft,observeExplicitSubmission,finishWrite,reconciliation};
}
module.exports={validStore,readEvidence,writeEvidence,createController,equal};
