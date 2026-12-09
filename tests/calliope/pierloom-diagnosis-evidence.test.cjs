'use strict';
// Actual Status handlers with deferred synthetic transport, no app or network.
const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../../status/status.html'),'utf8');
function section(start,end){const a=html.indexOf(start),b=html.indexOf(end,a+start.length);assert.ok(a>=0&&b>a,start);return html.slice(a,b);}
function fixture(){
 const calls=[],bubbles=[],label={textContent:''};
 const document={getElementById:id=>id==='aiHealingStatus'?{classList:{add(){},remove(){}}}:id==='aiHealingStatusLabel'?label:null};
 const window={DTP:{config:{apiPath:p=>'/api/'+p}}};
 const fetch=(url,opts)=>new Promise(resolve=>calls.push({url,opts,resolve,route:JSON.parse(opts.body).url}));
 const view=new Function('fetch','window','document','appendBubble','appendThinking','ensureAiOpen',
 'let chatEpoch=0,chatEngaged=false;\n'+section('let lastVerifiedRouteObservation = null;','function calliopeReplyForRepairFollowUp(')+
 section('// Only session-gated fixed-host HEAD observations, never audit-and-heal.','// Expose for inline handlers')+
 '\nreturn {diagnose:runCalliopeHealth,parse:parseVerifiedAuditObservation,observation:()=>lastVerifiedRouteObservation,clear:()=>{chatEpoch++;lastVerifiedRouteObservation=null;}};')
 (fetch,window,document,(_role,reply)=>bubbles.push(reply),()=>({remove(){}}),()=>{});
 function finish(i,status,route=calls[i].route,code=status>=200&&status<300?'LOCAL_HTTP_OK':'LOCAL_HTTP_NOT_GREEN'){
 calls[i].resolve({ok:true,status:200,json:async()=>({code,summary:{route,status,mode:'LOCAL_HTTP_HEAD_ONLY',redirectFollowed:false,healingPerformed:false}})});}
 return {...view,calls,bubbles,label,finish};
}
test('late A cannot replace selected B observation, label or reply',async()=>{
 const f=fixture(),a=f.diagnose('/alpha/'),b=f.diagnose('/beta/');
 f.finish(1,503);await b;f.finish(0,200);await a;
 assert.equal(f.observation().route,'/beta/');assert.equal(f.label.textContent,'Needs attention');
 assert.equal(f.bubbles.length,1);assert.match(f.bubbles[0],/\/beta\//);
});
test('returned route must match request; contradictory HTTP code and status are rejected',async()=>{
 const f=fixture(),a=f.diagnose('/alpha/');f.finish(0,200,'/other/');await a;
 assert.equal(f.observation(),null);assert.match(f.bubbles[0],/unavailable|unverified/i);
 const b=f.diagnose('/beta/');f.finish(1,200,'/beta/','LOCAL_HTTP_NOT_GREEN');await b;
 assert.equal(f.observation(),null);
 for(const [code,status] of [['LOCAL_HTTP_OK',503],['LOCAL_HTTP_NOT_GREEN',204]])assert.equal(f.parse({code,summary:{mode:'LOCAL_HTTP_HEAD_ONLY',route:'/beta/',status}}),null);
});
test('Clear view fences old completions and permits a fresh same-route read',async()=>{
 const f=fixture(),old=f.diagnose('/alpha/');f.clear();const fresh=f.diagnose('/alpha/');
 const count=f.calls.length;if(count===2){f.finish(1,503);await fresh;}
 f.finish(0,200);await old;await fresh;
 assert.equal(count,2);assert.equal(f.observation().status,503);assert.equal(f.bubbles.length,1);assert.equal(f.label.textContent,'Needs attention');
});
test('same selected route coalesces but another route is not suppressed',async()=>{
 const f=fixture(),a=f.diagnose('/alpha/'),dup=f.diagnose('/alpha/'),b=f.diagnose('/beta/');
 assert.equal(f.calls.length,2);assert.equal(f.calls[0].url,'/api/ai/audit');assert.equal(f.calls[0].opts.method,'POST');assert.equal(f.calls[0].opts.credentials,'include');
 f.finish(0,200);await a;f.finish(1,503);await Promise.all([dup,b]);assert.equal(f.observation().route,'/beta/');
});
test('blocked route never reaches transport',async()=>{
 const f=fixture(),p=f.diagnose('/admin/secret'),count=f.calls.length;
 if(count)f.finish(0,200);await p;assert.equal(count,0);assert.equal(f.observation(),null);
});
function manual(targets,routes){
 const nodes=[];
 function element(tag){const n={tag,children:[],classList:{contains:()=>false},textContent:'',appendChild(c){this.children.push(c);},append(...c){this.children.push(...c);},querySelector(s){return nodes.find(x=>x.id===s.slice(1));},addEventListener(){}};nodes.push(n);return n;}
 const document={body:element('body'),createElement:element,createTextNode:textContent=>({textContent})};
 const open=new Function('document','window','navigator',section('function openDiagnoseModal(','// Recommend modal')+'\nreturn openDiagnoseModal;')(document,{addEventListener(){}},{clipboard:{writeText(){}}});
 open('/alpha/',targets,routes);return nodes.filter(n=>n.tag==='li').map(n=>n.textContent).join('\n');
}
test('manual Diagnose distinguishes absent and partial recorded evidence',()=>{
 const absent=manual([],{}),partial=manual(['local','remote'],{summary:{local:{'/alpha/':{status:200}}}});
 assert.match(absent,/no.*(?:recorded|available|observed)|unavailable/i);assert.match(partial,/remote.*(?:missing|not observed|unavailable|no recorded)/i);
 assert.doesNotMatch(absent,/No obvious issues detected/i);assert.doesNotMatch(partial,/No obvious issues detected/i);
});
test('manual Diagnose distinguishes transport sentinel from recorded HTTP warning',()=>{
 const text=manual(['local','remote'],{summary:{local:{'/alpha/':{status:0}},remote:{'/alpha/':{status:503}}}});
 assert.match(text,/local.*(?:transport|no HTTP|unavailable)/i);assert.doesNotMatch(text,/HTTP 0\b/);assert.match(text,/remote.*HTTP 503/);
});
