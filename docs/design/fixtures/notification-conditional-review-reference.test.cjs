/* Executable design acceptance for the conditional review reference. */
'use strict';
const {readEvidence,receiptEvidence,createController,findRule,equal}=require('./notification-conditional-review-reference.cjs');
function run(){
 const results=[];
 const assert=(condition,message='Assertion failed')=>{if(!condition)throw Error(message)};
 const eq=(a,b)=>assert(equal(a,b),JSON.stringify({actual:a,expected:b}));
 const test=(name,fn)=>{try{fn();results.push({name,pass:true})}catch(e){results.push({name,pass:false,error:String(e)})}};
 const rev=n=>'"pierloom-'+n.repeat(64)+'"';
 const A={routes:{studio:{notifications:[{id:'rule',enabled:true,message:{body:'Sample only'},extra:'keep'}]},workshop:{notifications:[]}},unknown:'keep'};
 const B=JSON.parse(JSON.stringify(A));B.routes.workshop.notifications.push({id:'other',enabled:true});
 const C=JSON.parse(JSON.stringify(B));C.routes.studio.notifications[0].enabled=false;
 const read=(c,body=A,tag=rev('a'),status=200,state='present')=>{const t=c.beginRead();assert(t!==null);assert(c.finishRead(t,status,state,tag,body))};
 const ready=()=>{const c=createController('studio','rule');read(c);assert(c.prepare(false));return c};
 const send=c=>{const r=c.beginReview();assert(r);const w=c.confirm(r.token);assert(w);return w};
 test('valid present revision is retained exactly',()=>eq(readEvidence(200,'present',rev('a'),A).revision,rev('a')));
 test('absent revision and empty store is valid',()=>eq(readEvidence(200,'absent','"pierloom-absent"',{routes:{}}).kind,'observed'));
 test('legacy response lacks conditional authority',()=>eq(readEvidence(200,'present',null,A).kind,'unverified'));
 test('weak, wildcard and mismatched revisions rejected',()=>{for(const tag of ['*','W/'+rev('a'),'"pierloom-absent"','bad'])eq(readEvidence(200,'present',tag,A).kind,'unverified')});
 test('absent nonempty is unverified',()=>eq(readEvidence(200,'absent','"pierloom-absent"',A).kind,'unverified'));
 test('invalid shape unavailable',()=>eq(readEvidence(200,'present',rev('a'),{routes:{studio:{notifications:[null]}}}).kind,'unavailable'));
 test('auth denial is distinct',()=>eq(readEvidence(403,null,null,null).kind,'rejected'));
 test('unknown revision blocks preparation',()=>{const c=createController('studio','rule');read(c,A,null);assert(!c.prepare(false));assert(!c.beginReview())});
 test('no implicit new rule from missing or duplicate identity',()=>{const c=createController('studio','rule');read(c,{routes:{}},'"pierloom-absent"',200,'absent');assert(!c.prepare(false));const d=JSON.parse(JSON.stringify(A));d.routes.studio.notifications.push(d.routes.studio.notifications[0]);read(c,d);assert(!c.prepare(false))});
 test('no-op field does not become a write',()=>{const c=createController('studio','rule');read(c);assert(!c.prepare(true))});
 test('draft changes exactly one field and preserves unknown fields',()=>{const c=ready(),d=c.snapshot().draft.store,x=JSON.parse(JSON.stringify(A));x.routes.studio.notifications[0].enabled=false;eq(d,x);eq(c.snapshot().current.store,A)});
 test('review cancel invalidates token without changing draft',()=>{const c=ready(),r=c.beginReview();assert(c.cancelReview(r.token));assert(!c.confirm(r.token));assert(c.snapshot().canReview)});
 test('exact If-Match and immutable body; one intent',()=>{const c=ready(),w=send(c);eq(w.headers['If-Match'],rev('a'));eq(findRule(w.body,'studio','rule').enabled,false);w.body.routes.studio.notifications[0].enabled=true;eq(findRule(c.snapshot().submitted.store,'studio','rule').enabled,false);assert(!c.confirm(w.token));assert(c.beginRead()===null)});
 test('412 retains draft; no retry without read and renewed review',()=>{const c=ready(),w=send(c);assert(c.finishWrite(w.token,412,null,null,null));eq(c.snapshot().receipt.kind,'conflict');assert(!c.prepare(false));assert(!c.beginReview());read(c,B,rev('b'));assert(!c.beginReview());assert(c.prepare(false));const x=send(c);eq(x.headers['If-Match'],rev('b'));eq(x.body,C)});
 test('changed target already matches draft: no duplicate write',()=>{const c=ready(),w=send(c);c.finishWrite(w.token,412,null,null,null);read(c,C,rev('c'));assert(!c.prepare(false));assert(!c.beginReview())});
 test('removed target cannot silently recreate',()=>{const c=ready(),w=send(c);c.finishWrite(w.token,412,null,null,null);read(c,{routes:{}},rev('b'));assert(!c.prepare(false))});
 test('200 without revision or matching body is uncertain',()=>{eq(receiptEvidence(200,'present',null,C,C).kind,'uncertain');eq(receiptEvidence(200,'present',rev('c'),B,C).kind,'uncertain')});
 test('exact matching receipt acknowledges, not current',()=>{const c=ready(),w=send(c);c.finishWrite(w.token,200,'present',rev('b'),w.body);eq(c.snapshot().receipt.kind,'acknowledged');assert(!c.snapshot().current);eq(c.comparison(),'unverified');read(c,w.body,rev('b'));eq(c.comparison(),'submitted-content-observed')});
 test('lost response and failed read retain receipt and draft',()=>{const c=ready(),w=send(c);c.finishWrite(w.token,0,null,null,null);read(c,null,null,500);eq(c.snapshot().receipt.kind,'uncertain');eq(c.snapshot().draft.store,w.body);assert(c.snapshot().prior);assert(!c.snapshot().canPrepare)});
 test('late write cannot overwrite later read',()=>{const c=ready(),w=send(c);c.finishWrite(w.token,412,null,null,null);read(c,B,rev('b'));assert(!c.finishWrite(w.token,200,'present',rev('c'),w.body));eq(c.snapshot().current.store,B)});
 test('rejected write differs from conflict and uncertain',()=>{for(const s of [400,401,403])eq(receiptEvidence(s,null,null,null,C).kind,'rejected')});
 test('observed different content after acknowledged receipt not rollback',()=>{const c=ready(),w=send(c);c.finishWrite(w.token,200,'present',rev('b'),w.body);read(c,B,rev('c'));eq(c.comparison(),'different-content-observed');eq(c.snapshot().receipt.kind,'acknowledged')});
 return {results,passed:results.filter(x=>x.pass).length,failed:results.filter(x=>!x.pass).length,actualNetwork:0};
}
module.exports={run};
if(require.main===module){const r=run();console.log(JSON.stringify(r,null,2));process.exitCode=r.failed?1:0;}
