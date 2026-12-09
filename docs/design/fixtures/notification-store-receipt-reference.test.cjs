/* Design-only tests for actual #382 response shapes and reference state. */
'use strict';
const {readEvidence,writeEvidence,createController,equal}=require('./notification-store-receipt-reference.cjs');
function run(){
 const tests=[];
 const eq=(a,b)=>{if(JSON.stringify(a)!==JSON.stringify(b))throw Error(JSON.stringify({actual:a,expected:b}));};
 function test(name,fn){try{fn();tests.push({name,pass:true});}catch(e){tests.push({name,pass:false,error:String(e)});}}
 const empty={routes:{}},a={routes:{studio:{notifications:[{id:'a',enabled:true,unknown:'preserve'}]},workshop:{notifications:[]}},extra:'keep'},b={...a,routes:{...a.routes,studio:{notifications:[{id:'a',enabled:false,unknown:'preserve'}]}}};
 const read=(c,body=a,header='present',status=200)=>{const id=c.beginRead();eq(c.finishRead(id,status,header,body),true);};
 const submission=c=>{read(c);eq(c.setDraft(b),true);return c.observeExplicitSubmission(b);};
 test('absent store explicitly observed',()=>eq(readEvidence(200,'absent',empty),{kind:'observed',storeState:'absent',store:empty}));
 test('present empty is not absent',()=>eq(readEvidence(200,'present',empty).storeState,'present'));
 test('legacy empty cannot be verified',()=>eq(readEvidence(200,null,empty).kind,'unverified'));
 test('unknown header cannot be verified',()=>eq(readEvidence(200,'unknown',a).kind,'unverified'));
 test('absent header inconsistent with nonempty store rejected',()=>eq(readEvidence(200,'absent',a).kind,'unverified'));
 test('nested invalid store unavailable',()=>{for(const value of [[],{}, {routes:[]},{routes:{a:null}},{routes:{a:{notifications:[null]}}}])eq(readEvidence(200,'present',value).kind,'unavailable');});
 test('unknown prior failure is not empty',()=>eq(readEvidence(500,null,empty).kind,'unavailable'));
 test('explicit authorization denial distinct',()=>eq(readEvidence(403,'present',a).kind,'authorization-rejected'));
 test('matching legacy POST object is acknowledged only',()=>eq(writeEvidence(200,b,b),{kind:'acknowledged',store:b}));
 test('unknown compatible fields must survive receipt',()=>eq(writeEvidence(200,{routes:b.routes},b).kind,'uncertain'));
 test('key order is not a change; array order is',()=>{eq(equal({b:1,a:2},{a:2,b:1}),true);eq(equal([1,2],[2,1]),false);});
 test('mismatched valid receipt not success',()=>eq(writeEvidence(200,a,b).kind,'uncertain'));
 test('success envelope alone not receipt',()=>eq(writeEvidence(200,{ok:true},b).kind,'uncertain'));
 test('lost or failed response uncertain',()=>{for(const status of [0,500,502])eq(writeEvidence(status,null,b).kind,'uncertain');});
 test('400/401/403 explicit rejection',()=>{for(const status of [400,401,403])eq(writeEvidence(status,null,b).kind,'rejected');});
 test('cold failure blocks observation of submission',()=>{const c=createController();read(c,empty,null,500);c.setDraft(b);eq(c.observeExplicitSubmission(b),null);eq(c.snapshot().current,null);});
 test('unverified legacy read does not become write baseline',()=>{const c=createController();read(c,empty,null);c.setDraft(b);eq(c.observeExplicitSubmission(b),null);});
 test('draft is a deep copy and cannot modify observed store',()=>{const c=createController();read(c);const d=JSON.parse(JSON.stringify(a));c.setDraft(d);d.routes.studio.notifications[0].enabled=false;eq(c.snapshot().draft,a);eq(c.snapshot().current.store,a);});
 test('one submission observation and no read during write',()=>{const c=createController(),id=submission(c);eq(c.observeExplicitSubmission(b),null);eq(c.beginRead(),null);eq(c.finishWrite(id,200,b),true);});
 test('acknowledgement not current evidence or concurrent protection',()=>{const c=createController(),id=submission(c);c.finishWrite(id,200,b);eq(c.snapshot().current,null);eq(c.snapshot().receipt.kind,'acknowledged');eq(c.snapshot().concurrentProtection,'not-supported');eq(c.reconciliation(),'unverified');});
 test('failed read retains prior draft and receipt separately',()=>{const c=createController(),id=submission(c);c.finishWrite(id,0,null);read(c,empty,null,500);eq(c.snapshot().prior.store,a);eq(c.snapshot().draft,b);eq(c.snapshot().submitted,b);eq(c.snapshot().receipt.kind,'uncertain');eq(c.snapshot().current,null);});
 test('matching subsequent observation is not a proof of transaction history',()=>{const c=createController(),id=submission(c);c.finishWrite(id,0,null);read(c,b);eq(c.reconciliation(),'submitted-content-observed');eq(c.snapshot().receipt.kind,'uncertain');});
 test('different subsequent observation not automatic rollback or rebase',()=>{const c=createController(),id=submission(c);c.finishWrite(id,200,b);read(c,a);eq(c.reconciliation(),'different-content-observed');eq(c.snapshot().draft,b);eq(c.snapshot().receipt.kind,'acknowledged');});
 test('edit after receipt cannot replace submitted snapshot',()=>{const c=createController(),id=submission(c);c.finishWrite(id,200,b);c.setDraft(a);eq(c.snapshot().submitted,b);eq(c.snapshot().draft,a);});
 test('late write completion cannot overwrite new read',()=>{const c=createController(),id=submission(c);c.finishWrite(id,200,b);read(c,a);eq(c.finishWrite(id,200,b),false);eq(c.snapshot().current.store,a);});
 return {tests,passed:tests.filter(t=>t.pass).length,failed:tests.filter(t=>!t.pass).length,actualNetwork:0};
}
module.exports={run};
if(require.main===module){const r=run();console.log(JSON.stringify(r,null,2));process.exitCode=r.failed?1:0;}
