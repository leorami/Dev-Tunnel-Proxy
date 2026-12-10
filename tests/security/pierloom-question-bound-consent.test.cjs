/* Exact Status handlers in an isolated DOM/transport adapter. No live model or network. */
'use strict';
async function run(source){
 const cut=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i+a.length);if(i<0||j<0)throw Error('missing source seam '+a);return source.slice(i,j)};
 const conflict=cut('      function showConflictManagement(','      async function resolveConflict(');
 const askBody=cut('        function calliopeAskBody(','        function calliopeAttribution(');
 const ask=cut('        async function onAsk(){','        async function onReindex(');
 const clear=cut('        function clearChat(){','        // Persisted chat history loader');
 const bindingStart=source.indexOf('        // Question-bound local-model choice.');
 const binding=bindingStart<0?'':cut('        // Question-bound local-model choice.','        // One request at a time;');
 const results=[];
 const assert=(condition,message='assertion failed')=>{if(!condition)throw Error(message)};
 const test=async(name,fn)=>{try{await fn();results.push({name,pass:true})}catch(e){results.push({name,pass:false,error:String(e)})}};
 function setup(){
  const timers=[],requests=[],nodes=new Map(),bubbles=[];
  function node(k){
   if(!nodes.has(k))nodes.set(k,{id:k,textContent:'',value:'',checked:false,disabled:false,hidden:k==='aiConflictReview',children:[],listeners:{},classList:{remove(){},add(){}},appendChild(c){this.children.push(c)},replaceChildren(){this.children=[]},focus(){doc.activeElement=this},addEventListener(name,fn){this.listeners[name]=fn},dispatchEvent(e){this.listeners[e.type]?.(e)}});
   return nodes.get(k);
  }
  const doc={getElementById:node,createElement:tag=>({tag,children:[],appendChild(c){this.children.push(c)}}),body:node('body'),activeElement:null};
  const win={DTP:{config:{apiPath:x=>x},showToast(){}}};
  const scope="let activeAskSeq=0,nextAskSeq=0,activeAskAbort=null,chatEpoch=0,hasUserMessage=false,chatEngaged=false,lastVerifiedRouteObservation=null;const queryEl=document.getElementById('aiQuery'),askBtn=document.getElementById('aiAskBtn'),sendBtn=document.getElementById('aiSendBtn'),chatEl=document.getElementById('aiChat');function isRepairIntentFollowUp(){return false}function calliopeAttribution(){return 'fixture'}";
  const f=new Function('document','window','fetch','appendBubble','appendThinking','setTimeout','AbortController','Event',scope+binding+'\n'+askBody+'\n'+ask+'\n'+clear+'\n'+conflict+'\nreturn {showConflictManagement,onAsk,clearChat};')(doc,win,async(url,opts)=>{requests.push({url,body:JSON.parse(opts.body)});return {ok:true,json:async()=>({ok:true,answer:'Fictional response'})}},(role,text)=>bubbles.push({role,text}),()=>({remove(){}}),fn=>timers.push(fn),class{constructor(){this.signal={aborted:false}}abort(){this.signal.aborted=true}},class{constructor(type){this.type=type}});
  node('aiAskBtn').click=()=>f.onAsk();
  f.showConflictManagement({nginxConflicts:{totalConflicts:1},nginxWarnings:['Route /sample/: NEW CONFLICT - apps/a.conf wins (first config) over apps/b.conf']});
  return {f,node,timers,requests,doc,type(text){node('aiQuery').value=text;node('aiQuery').dispatchEvent({type:'input'})},check(){node('aiLocalModelConsent').checked=true;node('aiLocalModelConsent').dispatchEvent({type:'change'})},open(){node('conflictFixBtn').onclick()},async drain(){for(const timer of timers.splice(0))await timer()}};
 }
 await test('historical review preserves prior unsent text and schedules no Ask',async()=>{const x=setup();x.type('Existing question');x.check();x.open();assert(x.node('aiQuery').value==='Existing question');assert(x.node('aiLocalModelConsent').checked);assert(!x.node('aiConflictReview').hidden);assert(x.timers.length===0);await x.drain();assert(x.requests.length===0)});
 await test('cancel preserves unchanged draft and original consent',async()=>{const x=setup();x.type('Existing question');x.check();x.open();x.node('aiConflictKeep').onclick();assert(x.node('aiConflictReview').hidden);assert(x.node('aiQuery').value==='Existing question'&&x.node('aiLocalModelConsent').checked);assert(x.doc.activeElement===x.node('aiQuery'));assert(x.requests.length===0)});
 await test('explicit replacement clears consent without submitting',async()=>{const x=setup();x.type('Existing question');x.check();x.open();x.node('aiConflictReplace').onclick();assert(x.node('aiQuery').value.includes('historical route conflict'));assert(!x.node('aiLocalModelConsent').checked);assert(x.node('aiConflictReview').hidden);assert(x.requests.length===0&&x.timers.length===0);await x.f.onAsk();assert(x.requests.length===1&&!Object.hasOwn(x.requests[0].body,'readOnlyModelConsent'))});
 await test('editing a checked question revokes consent',async()=>{const x=setup();x.type('Original');x.check();x.type('Changed');assert(!x.node('aiLocalModelConsent').checked);await x.f.onAsk();assert(!Object.hasOwn(x.requests[0].body,'readOnlyModelConsent'))});
 await test('programmatic replacement cannot inherit stale checked consent',async()=>{const x=setup();x.type('Original');x.check();x.node('aiQuery').value='Changed without input event';await x.f.onAsk();assert(!Object.hasOwn(x.requests[0].body,'readOnlyModelConsent'))});
 await test('Clear view revokes consent and closes suggestion review',async()=>{const x=setup();x.type('Original');x.check();x.open();x.f.clearChat();assert(!x.node('aiLocalModelConsent').checked&&x.node('aiQuery').value===''&&x.node('aiConflictReview').hidden)});
 await test('explicit unchanged checked Ask still requests model once',async()=>{const x=setup();x.type('Original');x.check();await x.f.onAsk();assert(x.requests.length===1&&x.requests[0].body.readOnlyModelConsent===true&&!x.node('aiLocalModelConsent').checked)});
 await test('explicit unchecked Ask retains existing documentation behavior',async()=>{const x=setup();x.type('Ordinary question');await x.f.onAsk();assert(x.requests.length===1&&!Object.hasOwn(x.requests[0].body,'readOnlyModelConsent'))});
 await test('opening then typing cannot cause delayed submission',async()=>{const x=setup();x.open();x.type('Different question');await x.drain();assert(x.requests.length===0)});
 return {results,passed:results.filter(x=>x.pass).length,failed:results.filter(x=>!x.pass).length,actualNetwork:0};
}
module.exports={run};
if(require.main===module){
 const fs=require('node:fs'),path=require('node:path'),test=require('node:test'),assert=require('node:assert/strict');
 const source=fs.readFileSync(path.join(__dirname,'../../status/status.html'),'utf8');
 test('Status question-bound consent and deliberate conflict review',async t=>{const r=await run(source);for(const x of r.results)await t.test(x.name,()=>assert.equal(x.pass,true,x.error));});
}
