'use strict';
/**
 * Independent V124 RED-first contract: reproduce real chat messages returning
 * after "Clear view", and false "I've stopped" claims from an idle Cancel.
 * Purely local Node VM simulation of the exact checked-in status-page handlers.
 * No owner app, bridge, Docker, private route, source mutation or network.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '../../status/status.html'), 'utf8');
function sourceBetween(begin, end) {
  const start = html.indexOf(begin);
  assert.notEqual(start, -1, 'source handler missing: ' + begin);
  const stop = html.indexOf(end, start + begin.length);
  assert.ok(stop > start, 'source terminator missing: ' + end);
  return html.slice(start, stop);
}

test('history response arriving after Clear view must not resurrect old bubbles', async () => {
  const handlers = sourceBetween('function clearChat(){', '// Wire the drawer Self');
  const displayed = [];
  const chatEl = {replaceChildren: () => displayed.splice(0)};
  const queryEl = {value: '', focus() {}};
  const askBtn = {disabled: false, textContent: 'Ask'};
  const badge = {classList: {add() {}, remove() {}}};
  const label = {textContent: 'Local-only'};
  const document = {getElementById: id => id === 'aiHealingStatus' ? badge : label};
  const window = {DTP: {config: {apiPath: v => '/api/' + v}}};
  let resume;
  const fetch = () => new Promise(resolve => {resume = resolve;});
  const create = new Function('fetch', 'window', 'appendBubble', 'chatEl', 'queryEl', 'askBtn', 'document',
    'let nextAskSeq=0,activeAskSeq=0,activeAskAbort=null,chatEpoch=0;\n' +
    handlers + '\nreturn {loadChatHistory,clearChat};');
  const view = create(fetch, window, (role, message) => displayed.push({role,message}),
    chatEl, queryEl, askBtn, document);
  const pending = view.loadChatHistory();
  view.clearChat();
  resume({ok:true,json:async () => ({messages:[{role:'assistant',content:'stale restored bubble'}]})});
  await pending;
  assert.deepEqual(displayed, [], 'A late persisted-history fetch reappeared after the user cleared the view');
});

test('idle status chip cannot claim it stopped work merely because cancel endpoint answered HTTP 200', async () => {
  const cancelSectionStart = html.includes('// The secure status chip is informational, not a Cancel control.')
    ? '// The secure status chip is informational, not a Cancel control.'
    : '// Allow user to stop current work by clicking the status chip';
  const handlerSource = sourceBetween(cancelSectionStart, '// Wire global diagnose button');
  const displayed = [];
  let clickHandler = null;
  const statusChip = {addEventListener: (event, fn) => {
    if (event === 'click') clickHandler = fn;
  }};
  const document = {getElementById: () => statusChip};
  const window = {DTP: {config: {apiPath: v => '/api/' + v}}};
  const fetch = async () => ({ok: true,status:200,json:async () => ({ok:true,message:'Cancellation requested'})});
  const attach = new Function('document', 'window', 'fetch', 'appendBubble',
    'let activeAskSeq=0,selfCheckInFlight=false,diagnosisInFlight=false;\n' + handlerSource);
  attach(document, window, fetch, (role, message) => displayed.push({role, message}));
  if (clickHandler) await clickHandler();
  assert.equal(displayed.some(row => /(?:I've stopped|stopped and|pause now)/i.test(row.message)), false,
    'Cancel endpoint acknowledgement is not proof that any local Ask, Self-Check or Diagnose was stopped');
});


test('a different route must not be dropped while another route is being observed', async () => {
  const handlerSource = sourceBetween('// Only session-gated fixed-host HEAD observations, never audit-and-heal.', '// Expose for inline handlers');
  const calls = [];
  let resolveFirst;
  const first = new Promise(resolve => {resolveFirst=resolve;});
  const good = {ok:true,status:200,json:async()=>({
    ok:true,code:'LOCAL_HTTP_OK',summary:{status:200}
  })};
  const fetch = (url,opts) => {
    const route = JSON.parse(opts.body).url;
    calls.push(route);
    return route === '/oauth' ? first : Promise.resolve(good);
  };
  const badge = {classList:{add(){},remove(){}}};
  const document = {getElementById:id=>id==='aiHealingStatus'?badge:{textContent:''}};
  const window = {DTP:{config:{apiPath:p=>'/api/'+p}}};
  // V153 Diagnose retains a typed observation via helpers declared earlier in initAiAssistant.
  const make = new Function('fetch','window','document','appendBubble','appendThinking','ensureAiOpen',
    'let chatEpoch=0,chatEngaged=false,lastVerifiedRouteObservation=null;\n' +
    'function calliopeIsAllowlistedRoute(route){return typeof route==="string"&&route.charAt(0)==="/"&&route.length>1;}\n' +
    'function parseVerifiedAuditObservation(result){\n' +
    '  if(!result||result.healingPerformed===true||result.routeModified===true)return null;\n' +
    '  if(result.code!=="LOCAL_HTTP_OK"&&result.code!=="LOCAL_HTTP_NOT_GREEN")return null;\n' +
    '  const s=result.summary; if(!s||!Number.isInteger(s.status))return null;\n' +
    '  const route=typeof s.route==="string"?s.route:null;\n' +
    '  if(!calliopeIsAllowlistedRoute(route||"/oauth"))return null;\n' +
    '  return {route:route||"/observed",status:s.status,code:result.code,mode:"LOCAL_HTTP_HEAD_ONLY",redirectFollowed:false,healingPerformed:false,browserAudited:false,at:Date.now()};\n' +
    '}\n' +
    'function retainVerifiedObservation(_prev,next){return next||null;}\n' +
    handlerSource + '\nreturn runCalliopeHealth;');
  const diagnose=make(fetch,window,document,()=>{},()=>({remove(){}}),()=>{});
  const one=diagnose('/oauth');
  const repeated=diagnose('/oauth'); // repeated same route must coalesce
  const two=diagnose('/tigerslam'); // distinct route must not disappear
  const observed=calls.slice();
  resolveFirst(good);
  await Promise.all([one,repeated,two]);
  assert.deepEqual(observed,['/oauth','/tigerslam'],
    'Global diagnosisInFlight silently discarded a distinct second route');
});

test('initial history fetch cannot append old bubbles after a new user interaction', async () => {
  const handlers=sourceBetween('function clearChat(){','// Wire the drawer Self');
  const displayed=[];
  let resume;
  const fetch=()=>new Promise(resolve=>{resume=resolve;});
  const window={DTP:{config:{apiPath:k=>'/api/'+k}}};
  const chatEl={replaceChildren:()=>displayed.splice(0)};
  const queryEl={value:'',focus(){}};
  const askBtn={disabled:false,textContent:'Ask'};
  const badge={classList:{remove(){},add(){}}};
  const document={getElementById:k=>k==='aiHealingStatus'?badge:{textContent:''}};
  const create=new Function('fetch','window','appendBubble','chatEl','queryEl','askBtn','document',
    'let nextAskSeq=0,activeAskSeq=0,activeAskAbort=null,chatEpoch=0,chatEngaged=false;\n'+handlers+
    '\nreturn {loadChatHistory,onUser:()=>{chatEngaged=true;}};');
  const view=create(fetch,window,(role,message)=>displayed.push({role,message}),
    chatEl,queryEl,askBtn,document);
  const history=view.loadChatHistory();
  view.onUser(); // user starts typing/asking before the old history response
  resume({ok:true,json:async()=>({messages:[{role:'assistant',content:'late history'}]})});
  await history;
  assert.deepEqual(displayed,[],
    'A late initial history response appended an unrelated old bubble after a new user interaction');
});


// Actual Status handler and parser, with deferred responses. No live network.
function diagnosisContextFixture() {
  const parser = sourceBetween('const CALLIOPE_BLOCKED_TOP =', 'function calliopeReplyForRepairFollowUp(');
  const handler = sourceBetween('// Only session-gated fixed-host HEAD observations, never audit-and-heal.', '// Expose for inline handlers');
  const pending = [], messages = [];
  const label = {textContent:'Local-only'};
  const document = {getElementById:id=>id==='aiHealingStatusLabel'?label:null};
  const window = {DTP:{config:{apiPath:p=>'/api/'+p}}};
  const fetch = (url, opts)=>new Promise(resolve=>pending.push({url,route:JSON.parse(opts.body).url,resolve}));
  const make = new Function('fetch','window','document','appendBubble','appendThinking','ensureAiOpen',
    'let chatEpoch=0,chatEngaged=false,lastVerifiedRouteObservation=null;\n'+parser+handler+
    '\nreturn {diagnose:runCalliopeHealth, clear:()=>{chatEpoch++;lastVerifiedRouteObservation=null;}, observation:()=>lastVerifiedRouteObservation};');
  const view = make(fetch,window,document,(_role,content)=>messages.push(content),()=>({remove(){}}),()=>{});
  function finish(index, route, status, code=status>=200&&status<300?'LOCAL_HTTP_OK':'LOCAL_HTTP_NOT_GREEN') {
    pending[index].resolve({ok:true,status:200,json:async()=>({code,routeModified:false,summary:{
      route,status,mode:'LOCAL_HTTP_HEAD_ONLY',redirectFollowed:false,healingPerformed:false,browserAudited:false
    }})});
  }
  return {...view,pending,messages,label,finish};
}

test('latest selected route owns context and badge when older observation finishes last', async()=>{
  const f=diagnosisContextFixture();
  const a=f.diagnose('/alpha/'), b=f.diagnose('/beta/');
  f.finish(1,'/beta/',503); await b;
  f.finish(0,'/alpha/',200); await a;
  assert.equal(f.observation()?.route,'/beta/');
  assert.equal(f.label.textContent,'Needs attention');
});

test('mismatched audit route cannot supply selected route evidence', async()=>{
  const f=diagnosisContextFixture(), p=f.diagnose('/gamma/');
  f.finish(0,'/other/',200); await p;
  assert.equal(f.observation(),null);
  assert.match(f.messages[0],/unverified|unavailable/i);
  assert.doesNotMatch(f.messages[0],/returned 200/);
});

test('cleared epoch cannot erase newer observation when stale request settles', async()=>{
  const f=diagnosisContextFixture(), old=f.diagnose('/delta/');
  f.clear();
  const fresh=f.diagnose('/epsilon/');
  f.finish(1,'/epsilon/',503); await fresh;
  f.finish(0,'/delta/',200); await old;
  assert.equal(f.observation()?.route,'/epsilon/');
  assert.equal(f.messages.length,1);
});

test('contradictory not-green code and 2xx status are unavailable evidence', async()=>{
  const f=diagnosisContextFixture(), p=f.diagnose('/gamma/');
  f.finish(0,'/gamma/',200,'LOCAL_HTTP_NOT_GREEN'); await p;
  assert.equal(f.observation(),null);
  assert.match(f.messages[0],/unverified|unavailable/i);
});

test('manual Diagnose explicitly distinguishes missing and transport evidence', ()=>{
  const handler=sourceBetween('function openDiagnoseModal(routeKey, targets, routes){','// Recommend modal');
  function run(summary) {
    const elements=[];
    function node(){return {children:[],classList:{contains:()=>false},appendChild(c){this.children.push(c);},append(...c){this.children.push(...c);},querySelector(s){return elements.find(e=>e.id===s.slice(1));},addEventListener(){}};}
    const document={body:node(),createElement(){const n=node();elements.push(n);return n;},createTextNode:text=>({textContent:text})};
    new Function('document','window',handler+'\nreturn openDiagnoseModal;')(document,{addEventListener(){}})('/gamma/',['local','tunnel'],{summary});
    return elements.find(e=>e.id==='issues').children[0].children.map(e=>e.textContent).join('\n');
  }
  assert.match(run({}),/missing|unmeasured|unavailable/i);
  const partial=run({local:{'/gamma/':{status:200}}});
  assert.match(partial,/tunnel.*(?:missing|unmeasured|unavailable)/i);
  assert.doesNotMatch(partial,/No obvious issues detected/);
  const transport=run({local:{'/gamma/':{status:0}},tunnel:{'/gamma/':{status:503}}});
  assert.match(transport,/local.*(?:transport|unavailable)/i);
  assert.match(transport,/tunnel: HTTP 503/);
  assert.doesNotMatch(transport,/HTTP 0/);
});


test('reselecting an already pending route coalesces and transfers context to that choice', async()=>{
  const f=diagnosisContextFixture();
  const a=f.diagnose('/alpha/'), b=f.diagnose('/beta/');
  await f.diagnose('/alpha/');
  assert.equal(f.pending.length,2);
  f.finish(1,'/beta/',503); await b;
  assert.equal(f.observation(),null);
  assert.equal(f.label.textContent,'Checking');
  f.finish(0,'/alpha/',200); await a;
  assert.equal(f.observation()?.route,'/alpha/');
  assert.equal(f.messages.length,1);
});

test('same route explicitly requested after Clear has independent view identity', async()=>{
  const f=diagnosisContextFixture(), old=f.diagnose('/alpha/');
  f.clear();
  const fresh=f.diagnose('/alpha/');
  assert.equal(f.pending.length,2);
  f.finish(0,'/alpha/',200); await old;
  assert.equal(f.observation(),null);
  assert.equal(f.label.textContent,'Checking');
  f.finish(1,'/alpha/',503); await fresh;
  assert.equal(f.observation()?.status,503);
  assert.equal(f.messages.length,1);
});

test('late failed response cannot displace latest successful evidence', async()=>{
  const f=diagnosisContextFixture(), old=f.diagnose('/alpha/'), fresh=f.diagnose('/beta/');
  f.finish(1,'/beta/',200); await fresh;
  f.pending[0].resolve({ok:false,status:503,json:async()=>null}); await old;
  assert.equal(f.observation()?.route,'/beta/');
  assert.equal(f.label.textContent,'Local-only');
  assert.equal(f.messages.length,1);
});

test('blocked route is not sent to the audit endpoint', async()=>{
  const f=diagnosisContextFixture();
  await f.diagnose('/admin/secret');
  assert.equal(f.pending.length,0);
  assert.equal(f.observation(),null);
  assert.match(f.messages[0],/supported application route/);
});
