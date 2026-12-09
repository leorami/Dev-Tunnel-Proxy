/* Design reference for #385's conditional single-process store writer.
 * One existing rule's enabled field is a deliberately narrow demonstrator.
 * No actual transport, storage, authorization or notification delivery.
 */
'use strict';
const rec=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype;
const valid=x=>rec(x)&&rec(x.routes)&&Object.values(x.routes).every(b=>rec(b)&&(!Object.hasOwn(b,'notifications')||(Array.isArray(b.notifications)&&b.notifications.every(rec))));
const copy=x=>JSON.parse(JSON.stringify(x));
function canon(x){return Array.isArray(x)?x.map(canon):rec(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canon(x[k])])):x;}
const equal=(a,b)=>JSON.stringify(canon(a))===JSON.stringify(canon(b));
const revisionOK=(state,tag)=>state==='absent'?tag==='"pierloom-absent"':state==='present'&&typeof tag==='string'&&/^"pierloom-[a-f0-9]{64}"$/.test(tag);
function readEvidence(status,state,tag,body){
 if(status===401||status===403)return {kind:'rejected'};
 if(status!==200||!valid(body))return {kind:'unavailable'};
 if(!revisionOK(state,tag)||(state==='absent'&&!equal(body,{routes:{}})))return {kind:'unverified'};
 return {kind:'observed',state,revision:tag,store:copy(body)};
}
function receiptEvidence(status,state,tag,body,submitted){
 if(status===412)return {kind:'conflict'};
 if([400,401,403].includes(status))return {kind:'rejected'};
 if(status===200&&state==='present'&&revisionOK(state,tag)&&valid(body)&&equal(body,submitted))return {kind:'acknowledged',revision:tag,store:copy(body)};
 return {kind:'uncertain'};
}
function findRule(store,route,id){
 if(!valid(store)||!Object.hasOwn(store.routes,route))return null;
 const matches=(store.routes[route].notifications||[]).filter(n=>n.id===id);
 return matches.length===1&&typeof matches[0].enabled==='boolean'?matches[0]:null;
}
function createController(route,id){
 let gen=0,phase='idle',current=null,prior=null,draft=null,review=null,submitted=null,receipt=null,problem=null;
 const busy=()=>['reading','reviewing','writing'].includes(phase);
 function snapshot(){
  return copy({gen,phase,current,prior,draft,submitted,receipt,problem,canRead:!busy(),canPrepare:!busy()&&!!current&&!!findRule(current.store,route,id),canReview:phase==='draft'&&!!draft&&!!current&&draft.revision===current.revision});
 }
 function beginRead(){
  if(busy())return null;
  if(current)prior=current;
  current=null;review=null;problem=null;phase='reading';return ++gen;
 }
 function finishRead(token,status,state,tag,body){
  if(token!==gen||phase!=='reading')return false;
  const r=readEvidence(status,state,tag,body);
  if(r.kind==='observed'){current=r;prior=null;phase='observed';}
  else{problem=r.kind;phase='unavailable';}
  return true;
 }
 // Explicitly prepare from the latest observed snapshot, never rebase automatically.
 function prepare(enabled){
  if(!snapshot().canPrepare||typeof enabled!=='boolean')return false;
  const old=findRule(current.store,route,id);
  if(old.enabled===enabled)return false;
  const store=copy(current.store);findRule(store,route,id).enabled=enabled;
  draft={revision:current.revision,from:old.enabled,to:enabled,store};
  review=null;phase='draft';++gen;return true;
 }
 function beginReview(){
  if(!snapshot().canReview)return null;
  phase='reviewing';review={token:++gen,revision:draft.revision,from:draft.from,to:draft.to,store:copy(draft.store)};
  return copy(review);
 }
 function cancelReview(token){
  if(phase!=='reviewing'||review?.token!==token)return false;
  review=null;phase='draft';++gen;return true;
 }
 function confirm(token){
  if(phase!=='reviewing'||review?.token!==token||current?.revision!==review.revision)return null;
  submitted=copy(review);receipt=null;prior=current;current=null;review=null;phase='writing';
  return {token,headers:{'If-Match':submitted.revision,'Content-Type':'application/json'},body:copy(submitted.store)};
 }
 function finishWrite(token,status,state,tag,body){
  if(token!==gen||phase!=='writing'||submitted?.token!==token)return false;
  receipt=receiptEvidence(status,state,tag,body,submitted.store);phase='reconcile';return true;
 }
 function comparison(){
  if(!current||!submitted||!receipt)return 'unverified';
  return equal(current.store,submitted.store)?'submitted-content-observed':'different-content-observed';
 }
 return {snapshot,beginRead,finishRead,prepare,beginReview,cancelReview,confirm,finishWrite,comparison};
}
module.exports={readEvidence,receiptEvidence,createController,findRule,equal};
