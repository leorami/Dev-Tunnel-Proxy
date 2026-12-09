/* DESIGN-only source reproduction; no actual model, network or user data.
 * node docs/design/fixtures/conflict-question-consent-repro.cjs status/status.html
 * Intentionally RED on the pinned legacy seam. Adapt extraction after implementation.
 */
'use strict';
async function run(html){
 const slice=(a,b)=>{const i=html.indexOf(a),j=html.indexOf(b,i);if(i<0||j<0)throw Error('Legacy seam changed');return html.slice(i,j);};
 const conflict=slice('      function showConflictManagement(','      async function resolveConflict(');
 const askBody=slice('        function calliopeAskBody(','        function calliopeAttribution(');
 const ask=slice('        async function onAsk(){','        async function onReindex(');
 const clear=slice('        function clearChat(){','        // Persisted chat history loader');
 const checks=[];
 function setup(){
  const timers=[],requests=[],nodes=new Map();
  function node(k){if(!nodes.has(k))nodes.set(k,{textContent:'',value:'',checked:false,disabled:false,children:[],classList:{remove(){},add(){}},appendChild(c){this.children.push(c)},replaceChildren(){this.children=[]},focus(){}});return nodes.get(k);}
  const doc={getElementById:node,createElement:tag=>({tag,children:[],appendChild(c){this.children.push(c)}}),body:node('body')};
  const win={DTP:{config:{apiPath:x=>x},showToast(){}}};
  const scope="let activeAskSeq=0,nextAskSeq=0,activeAskAbort=null,chatEpoch=0,hasUserMessage=false,chatEngaged=false,lastVerifiedRouteObservation=null;const queryEl=document.getElementById('aiQuery'),askBtn=document.getElementById('aiAskBtn'),sendBtn=document.getElementById('aiSendBtn'),chatEl=document.getElementById('aiChat');function isRepairIntentFollowUp(){return false}function calliopeAttribution(){return 'fixture'}";
  const f=new Function('document','window','fetch','appendBubble','appendThinking','setTimeout','AbortController',scope+askBody+'\n'+ask+'\n'+clear+'\n'+conflict+'\nreturn {showConflictManagement,onAsk,clearChat};')(doc,win,async(url,opts)=>{requests.push({url,body:JSON.parse(opts.body)});return {ok:true,json:async()=>({ok:true,answer:'Fictional response'})}},()=>{},()=>({remove(){}}),fn=>timers.push(fn),class{constructor(){this.signal={aborted:false}}abort(){this.signal.aborted=true}});
  node('aiAskBtn').click=()=>f.onAsk();
  f.showConflictManagement({nginxConflicts:{totalConflicts:1},nginxWarnings:['Route /sample/: NEW CONFLICT - apps/a.conf wins (first config) over apps/b.conf']});
  return {f,node,timers,requests};
 }
 const check=(name,pass,actual)=>checks.push({name,pass:!!pass,actual});
 let a=setup();a.node('aiQuery').value='Unsent fictional question';a.node('aiLocalModelConsent').checked=true;a.node('conflictFixBtn').onclick();
 check('Opening historical conflict assistance preserves existing draft',a.node('aiQuery').value==='Unsent fictional question',a.node('aiQuery').value);
 check('Opening historical assistance schedules no submission',a.timers.length===0,a.timers.length);
 for(const timer of a.timers)await timer();
 check('Prior question consent must not transfer to suggested question',!a.requests.some(r=>r.body.readOnlyModelConsent===true),a.requests);
 a=setup();a.node('conflictFixBtn').onclick();a.node('aiQuery').value='Different fictional question typed before timer';for(const timer of a.timers)await timer();
 check('Delayed helper must not submit text typed after opening',a.requests.length===0,a.requests);
 a=setup();a.node('aiQuery').value='Old draft';a.node('aiLocalModelConsent').checked=true;a.f.clearChat();
 check('Clear view revokes pending per-question consent',!a.node('aiLocalModelConsent').checked,a.node('aiLocalModelConsent').checked);
 a=setup();a.node('aiQuery').value='Explicitly submitted fictional question';await a.f.onAsk();
 check('Control: explicit unchecked Ask omits model consent',a.requests.length===1&&!Object.hasOwn(a.requests[0].body,'readOnlyModelConsent'),a.requests);
 a=setup();a.node('aiQuery').value='Explicitly submitted consented question';a.node('aiLocalModelConsent').checked=true;await a.f.onAsk();
 check('Control: explicit checked Ask requests read-only model and consumes checkbox',a.requests.length===1&&a.requests[0].body.readOnlyModelConsent===true&&!a.node('aiLocalModelConsent').checked,a.requests);
 return {checks,passed:checks.filter(x=>x.pass).length,failed:checks.filter(x=>!x.pass).length,actualNetwork:0};
}
module.exports={run};
if(require.main===module){const fs=require('node:fs');run(fs.readFileSync(process.argv[2]||'status/status.html','utf8')).then(r=>{console.log(JSON.stringify(r,null,2));process.exitCode=r.failed?1:0;}).catch(e=>{console.error(e);process.exitCode=2;});}
