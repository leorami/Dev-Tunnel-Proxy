/* Offline DESIGN reference only, not served runtime. No network, secrets, filesystem or bridge calls.
 * Matches #375 engine status + asymmetric install/uninstall receipts. Caller supplies authorized transport.
 * Browser should bind operation confirmation to a snapshot of this state, not an optimistic status label.
 */
'use strict';
const bool=x=>typeof x==='boolean';
const pair=x=>x&&bool(x.installed)&&bool(x.running)&&!(x.running&&!x.installed)?{installed:x.installed,running:x.running}:null;
function decodeStatus(http,body){
  if(http===401||http===403)return {kind:'authorization-rejected'};
  if(http!==200||!body||body.ok!==true)return {kind:'unavailable'};
  const engine=pair(body.engine);
  // Top-level flags are aggregate of engine and bridge, not engine evidence.
  // Bridge's reported running flag is derived from definition presence, not a PID.
  return engine?{kind:'observed',engine}:{kind:'unavailable'};
}
function decodeReceipt(operation,http,body){
  if(http===401||http===403)return {kind:'authorization-rejected'};
  if(http!==200||!body||body.ok!==true)return {kind:'uncertain'};
  const engine=pair(operation==='uninstall'?body:body.engine);
  if(!engine)return {kind:'uncertain'};
  if(operation==='uninstall')return !engine.installed&&!engine.running?{kind:'removal-reported',engine}:{kind:'uncertain'};
  if(operation!=='install'&&operation!=='reinstall')return {kind:'uncertain'};
  return engine.installed?{kind:'installation-reported',engine}:{kind:'uncertain'};
}
function createController(){
  let epoch=0,phase='idle',bridge='unknown',auth='unknown',current=null,prior=null,receipt=null,review=null;
  function snapshot(){
    const action=phase==='observed'&&current?(current.installed?(current.running?'uninstall':'reinstall'):'install'):null;
    return {epoch,phase,bridge,auth,current:current&&{...current},prior:prior&&{...prior},receipt:receipt&&{...receipt,engine:receipt.engine&&{...receipt.engine}},action,canRead:!['reading','reviewing','writing'].includes(phase)};
  }
  function beginRead(){
    if(!snapshot().canRead)return null;
    prior=current||prior;current=null;phase='reading';bridge='unknown';auth='unknown';receipt=null;review=null;
    return ++epoch;
  }
  // Caller observes the existing health read before deciding whether an authorized status read is possible.
  function bridgeResult(id,{responded,hasPairing}){
    if(id!==epoch||phase!=='reading')return false;
    if(responded!==true){bridge='unavailable';phase='unavailable';return false;}
    bridge='responded';
    if(hasPairing!==true){auth='pairing-needed';phase='unavailable';return false;}
    auth='pending';return true;
  }
  function finishRead(id,http,body){
    if(id!==epoch||phase!=='reading'||bridge!=='responded'||auth!=='pending')return false;
    const result=decodeStatus(http,body);
    auth=result.kind==='authorization-rejected'?'rejected':http===200&&body?.ok===true?'authorized':'unverified';
    if(result.kind==='observed'){current=result.engine;prior=null;phase='observed';}
    else{current=null;phase='unavailable';}
    return true;
  }
  function beginReview(operation){
    if(operation!==snapshot().action||!operation)return null;
    phase='reviewing';review={id:++epoch,operation};return {...review};
  }
  function cancelReview(id){
    if(phase!=='reviewing'||review?.id!==id)return false;
    review=null;phase='observed';++epoch;return true;
  }
  function confirmReview(id){
    if(phase!=='reviewing'||review?.id!==id)return null;
    phase='writing';prior=current;current=null;
    // Exactly one returned intent, even with duplicate confirmation.
    return {id,operation:review.operation,endpoint:review.operation==='uninstall'?'service/uninstall':'service/install'};
  }
  function finishWrite(id,http,body){
    if(phase!=='writing'||review?.id!==id)return false;
    receipt=decodeReceipt(review.operation,http,body);
    if(receipt.kind==='authorization-rejected')auth='rejected';
    // Every attempted write requires an independent deliberate read before another operation.
    // A valid receipt is not ongoing process liveness or delivery.
    phase='reconcile';review=null;return true;
  }
  return {snapshot,beginRead,bridgeResult,finishRead,beginReview,cancelReview,confirmReview,finishWrite};
}
module.exports={decodeStatus,decodeReceipt,createController};
