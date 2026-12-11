/* Design acceptance against the actual #394 editor and reviewed snapshots.
 * No transport, actual notification writes, or network.
 */
'use strict';
function run(source,renderer){
 const m={exports:{}};
 new Function('globalThis','module',source)({},m);
 const {createEditor}=m.exports;
 const {notificationReviewChange:derive,notificationReviewRows:rows}=new Function(renderer+'\nreturn {notificationReviewChange,notificationReviewRows};')();
 const results=[],assert=(ok,msg='assertion failed')=>{if(!ok)throw Error(msg)};
 const test=(name,fn)=>{try{fn();results.push({name,pass:true})}catch(e){results.push({name,pass:false,error:String(e)})}};
 const copy=v=>JSON.parse(JSON.stringify(v)), rev=c=>'"pierloom-'+c.repeat(64)+'"';
 const base={id:'sample',enabled:true,conditions:{proxyExternallyAccessible:false,containerState:'stopped'},action:{type:'text',recipients:['one@example.invalid','two@example.invalid']},message:{subject:'Fictional route',body:'First line\nSecond line'},unknown:'keep'};
 const initial={routes:{studio:{notifications:[base]},workshop:{notifications:[{id:'other',enabled:true}]}}};
 function setup(store=initial){
  const e=createEditor(),id=e.beginRead();assert(e.finishRead(id,200,'present',rev('a'),store));return e;
 }
 function prepare(e,rule,origin='edit',previous=base){
  assert(e.prepare({routeKey:'studio',route:'/studio/',source:'studio.conf',origin,rule,previous}));
  const opened=e.beginReview();assert(opened);return opened;
 }
 test('actual edit baseline and exact reviewed snapshot agree',()=>{const e=setup(),next={...base,enabled:false},o=prepare(e,next);const c=derive(o,e.snapshot().current);assert(c.previous.enabled===true&&c.rule.enabled===false);assert(rows(c).filter(r=>r.changed).map(r=>r.label).join()==='Enabled');const request=e.confirm(o.token);assert(request.headers['If-Match']===o.revision&&request.body.routes.studio.notifications[0].enabled===false&&request.body.routes.workshop.notifications[0].id==='other')});
 test('stale caller previous metadata cannot falsify displayed baseline',()=>{const e=setup(),o=prepare(e,{...base,enabled:false},'edit',{...base,enabled:false,message:{subject:'Wrong prior'}});const c=derive(o,e.snapshot().current);assert(c.previous.enabled===true&&c.previous.message.subject==='Fictional route')});
 test('wrong revision cannot produce a review',()=>{const e=setup(),o=prepare(e,{...base,enabled:false});assert(derive(o,{...e.snapshot().current,revision:rev('b')})===null)});
 test('missing and duplicate identity fail closed',()=>{const e=setup(),o=prepare(e,{...base,enabled:false}),current=e.snapshot().current;current.store.routes.studio.notifications=[];assert(derive(o,current)===null);current.store.routes.studio.notifications=[base,base];assert(derive(o,current)===null)});
 test('mismatched reviewed rule and store fail closed',()=>{const e=setup(),o=prepare(e,{...base,enabled:false});o.change.rule.enabled=true;assert(derive(o,e.snapshot().current)===null)});
 test('new rule has no invented previous observation',()=>{const e=setup(),o=prepare(e,{...base,id:'new'},'create',null),c=derive(o,e.snapshot().current);assert(c.previous===null&&rows(c).every(r=>r.changed))});
 test('review copy cannot mutate actual submitted snapshot',()=>{const e=setup(),o=prepare(e,{...base,enabled:false}),c=derive(o,e.snapshot().current);c.rule.message.body='changed after review';const request=e.confirm(o.token);assert(request.body.routes.studio.notifications[0].message.body===base.message.body)});
 test('recipient and multiline message changes retain exact values',()=>{const e=setup(),next=copy(base);next.action.recipients=['two@example.invalid'];next.message.body='Third line\nFourth line';const o=prepare(e,next),r=rows(derive(o,e.snapshot().current));assert(r.find(x=>x.label==='Recipients').before==='one@example.invalid\ntwo@example.invalid');assert(r.find(x=>x.label==='Message').after===next.message.body);assert(r.filter(x=>x.changed).length===2)});
 test('missing null and empty values are not fabricated defaults',()=>{const e=setup(),next=copy(base);delete next.conditions.proxyExternallyAccessible;next.message.subject=null;next.message.body='';const o=prepare(e,next),r=rows(derive(o,e.snapshot().current));assert(r.find(x=>x.label==='Proxy externally accessible').after==='Not recorded');assert(r.find(x=>x.label==='Subject').after==='Null (stored)');assert(r.find(x=>x.label==='Message').after==='(empty)')});
 test('recycle preserves named identity and distinguishes lifecycle',()=>{const e=setup(),o=prepare(e,{...base,recycledAt:'2026-12-09T00:00:00Z'});const r=rows(derive(o,e.snapshot().current));assert(r.find(x=>x.label==='Lifecycle').after==='Recycled');assert(r.filter(x=>x.changed).length===1)});
 return {results,passed:results.filter(x=>x.pass).length,failed:results.filter(x=>!x.pass).length,actualNetwork:0};
}
module.exports={run};
if(require.main===module){const fs=require('node:fs'),path=require('node:path');const result=run(fs.readFileSync(process.argv[2]||'status/notification-rules.js','utf8'),fs.readFileSync(path.join(__dirname,'notification-review-evidence.js'),'utf8'));console.log(JSON.stringify(result,null,2));process.exitCode=result.failed?1:0;}
