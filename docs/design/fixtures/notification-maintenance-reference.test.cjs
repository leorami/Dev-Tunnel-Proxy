/* Design-only acceptance fixtures; no host, network or service calls. */
'use strict';
const {decodeStatus,decodeReceipt,createController}=require('./notification-maintenance-reference.cjs');
function run(){
  const tests=[];
  const eq=(a,b)=>{if(JSON.stringify(a)!==JSON.stringify(b))throw Error(JSON.stringify({actual:a,expected:b}));};
  function test(name,fn){try{fn();tests.push({name,pass:true});}catch(e){tests.push({name,pass:false,error:String(e)});}}
  const engine=(installed,running)=>({ok:true,installed:false,running:false,engine:{installed,running},bridge:{installed:false,running:false}});
  const observed=(c,installed,running)=>{const id=c.beginRead();eq(c.bridgeResult(id,{responded:true,hasPairing:true}),true);eq(c.finishRead(id,200,engine(installed,running)),true);};
  const write=(c,op)=>{const r=c.beginReview(op);if(!r)throw Error('Review missing');const w=c.confirmReview(r.id);if(!w)throw Error('Write missing');return w;};
  test('aggregate false cannot erase positive engine PID evidence',()=>eq(decodeStatus(200,engine(true,true)),{kind:'observed',engine:{installed:true,running:true}}));
  test('definition present, no running PID is not absent',()=>eq(decodeStatus(200,engine(true,false)).engine,{installed:true,running:false}));
  test('absent definition and process observed',()=>eq(decodeStatus(200,engine(false,false)).engine,{installed:false,running:false}));
  test('incoherent engine rejected',()=>eq(decodeStatus(200,engine(false,true)).kind,'unavailable'));
  test('truthy string fields rejected',()=>eq(decodeStatus(200,engine('true',false)).kind,'unavailable'));
  test('aggregate-only response rejected',()=>eq(decodeStatus(200,{ok:true,installed:true,running:true}).kind,'unavailable'));
  test('failed status is unavailable, not false',()=>eq(decodeStatus(500,{ok:false,error:'LaunchAgent status unavailable'}).kind,'unavailable'));
  test('explicit authorization rejection distinct',()=>{for(const code of [401,403])eq(decodeStatus(code,{}).kind,'authorization-rejected');});
  test('install receipt nested engine with no running PID is installation only',()=>eq(decodeReceipt('install',200,{...engine(true,false),message:'LaunchAgent installed and started'}),{kind:'installation-reported',engine:{installed:true,running:false}}));
  test('uninstall receipt flat booleans',()=>eq(decodeReceipt('uninstall',200,{ok:true,installed:false,running:false}),{kind:'removal-reported',engine:{installed:false,running:false}}));
  test('uninstall rejects nested-only status',()=>eq(decodeReceipt('uninstall',200,{ok:true,engine:{installed:false,running:false}}).kind,'uncertain'));
  test('install rejects flat receipt',()=>eq(decodeReceipt('install',200,{ok:true,installed:true,running:true}).kind,'uncertain'));
  test('uninstall rejects remaining definition',()=>eq(decodeReceipt('uninstall',200,{ok:true,installed:true,running:false}).kind,'uncertain'));
  test('non-200 and malformed receipts uncertain',()=>{for(const [http,body] of [[0,null],[500,{ok:false,error:'LaunchAgent unload not confirmed; definition retained'}],[500,{ok:false,error:'LaunchAgent removal not confirmed'}],[200,{}]])eq(decodeReceipt('uninstall',http,body).kind,'uncertain');});
  test('401/403 receipts are explicit rejection, still reconcile',()=>eq(decodeReceipt('install',403,{}).kind,'authorization-rejected'));
  test('unreachable bridge has unknown engine and no action',()=>{const c=createController(),id=c.beginRead();eq(c.bridgeResult(id,{responded:false,hasPairing:true}),false);eq(c.snapshot().current,null);eq(c.snapshot().action,null);});
  test('pairing missing is not an authorization attempt',()=>{const c=createController(),id=c.beginRead();eq(c.bridgeResult(id,{responded:true,hasPairing:false}),false);eq(c.snapshot().auth,'pairing-needed');eq(c.finishRead(id,200,engine(true,true)),false);});
  test('existing pairing with failed status is not labelled unpaired',()=>{const c=createController(),id=c.beginRead();c.bridgeResult(id,{responded:true,hasPairing:true});c.finishRead(id,500,{});eq(c.snapshot().auth,'unverified');eq(c.snapshot().action,null);});
  test('only one review and one confirmation intent',()=>{const c=createController();observed(c,true,false);const r=c.beginReview('reinstall');eq(c.beginReview('reinstall'),null);eq(c.beginRead(),null);eq(c.confirmReview(r.id).endpoint,'service/install');eq(c.confirmReview(r.id),null);eq(c.beginRead(),null);});
  test('cancel review preserves current observation and invalidates confirmation',()=>{const c=createController();observed(c,false,false);const r=c.beginReview('install');eq(c.cancelReview(r.id),true);eq(c.snapshot().action,'install');eq(c.confirmReview(r.id),null);});
  test('unknown outcome retains prior evidence and blocks blind retry',()=>{const c=createController();observed(c,true,true);const w=write(c,'uninstall');c.finishWrite(w.id,500,{ok:false});eq(c.snapshot().phase,'reconcile');eq(c.snapshot().prior,{installed:true,running:true});eq(c.snapshot().current,null);eq(c.beginReview('uninstall'),null);});
  test('valid removal receipt remains distinct from new status observation',()=>{const c=createController();observed(c,true,true);const w=write(c,'uninstall');c.finishWrite(w.id,200,{ok:true,installed:false,running:false});eq(c.snapshot().receipt.kind,'removal-reported');eq(c.snapshot().current,null);eq(c.snapshot().action,null);observed(c,false,false);eq(c.snapshot().action,'install');eq(c.snapshot().receipt,null);});
  test('installation receipt without PID does not assert running',()=>{const c=createController();observed(c,false,false);const w=write(c,'install');c.finishWrite(w.id,200,engine(true,false));eq(c.snapshot().receipt.engine.running,false);eq(c.snapshot().action,null);});
  test('post-receipt status failure retains prior observation not receipt as current',()=>{const c=createController();observed(c,true,true);const w=write(c,'uninstall');c.finishWrite(w.id,500,{});const id=c.beginRead();c.bridgeResult(id,{responded:true,hasPairing:true});c.finishRead(id,500,{});eq(c.snapshot().current,null);eq(c.snapshot().prior,{installed:true,running:true});eq(c.snapshot().action,null);});
  test('stale read and write cannot change newer observation',()=>{const c=createController();observed(c,true,true);const w=write(c,'uninstall');c.finishWrite(w.id,500,{});observed(c,false,false);eq(c.finishWrite(w.id,200,{ok:true,installed:false,running:false}),false);eq(c.finishRead(w.id,200,engine(true,true)),false);eq(c.snapshot().action,'install');});
  test('rejected write blocks action and reports authorization rejection',()=>{const c=createController();observed(c,false,false);const w=write(c,'install');c.finishWrite(w.id,403,{});eq(c.snapshot().auth,'rejected');eq(c.snapshot().action,null);});
  test('failed reread preserves actual operation receipt separately from prior state',()=>{const c=createController();observed(c,true,true);const w=write(c,'uninstall');c.finishWrite(w.id,200,{ok:true,installed:false,running:false});const id=c.beginRead();eq(c.snapshot().receipt.kind,'removal-reported');c.bridgeResult(id,{responded:false,hasPairing:true});eq(c.snapshot().receipt.kind,'removal-reported');eq(c.snapshot().current,null);eq(c.snapshot().prior,{installed:true,running:true});eq(c.snapshot().action,null);});
  return {tests,passed:tests.filter(t=>t.pass).length,failed:tests.filter(t=>!t.pass).length,networkRequests:0};
}
module.exports={run};
if(require.main===module){const r=run();console.log(JSON.stringify(r,null,2));process.exitCode=r.failed?1:0;}
