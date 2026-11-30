'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const http=require('node:http');
const https=require('node:https');
const os=require('node:os');
const path=require('node:path');
const child=require('node:child_process');
const {Readable}=require('node:stream');
const {groundRouteQuestion}=require('../../utils/calliope-route-report-grounding.cjs');
const {answerFromLocalProjectDocs}=require('../../utils/rc2-local-calliope-evidence.cjs');
const now=Date.parse('2026-11-30T12:00:00Z');
const report={generatedAt:'2026-11-03T12:00:00Z',metadata:{'/sample-app/':{}},summary:{localhost:{'/sample-app/':{status:200}}}};
test('unmatched operational status/cause is unknown, not a generic overview or legacy doc lookup',()=>{
 for(const query of ['Why is phantom-app failing?','What is wrong with phantom-app?','Is phantom-app healthy?','What caused the error?','Status of phantom-app','How is phantom-app doing?']){
  const out=groundRouteQuestion({query,report,now});
  assert.equal(out.ok,true,query);
  assert.match(out.answer,/unknown|cannot determine/i,query);
  assert.match(out.answer,/not live|not a live/i,query);
  assert.match(out.answer,/read-only/i,query);
  assert.doesNotMatch(out.answer,/known applications in the scan|localhost: 200/i,query);
  assert.equal(out.healingPerformed,false);
  assert.equal(out.executionAuthorized,false);
 }
});
test('unavailable scan does not silently fall through to unrelated documentation',()=>{
 const out=groundRouteQuestion({query:'Is /sample-app/ healthy?',report:null,now});
 assert.equal(out.ok,true);
 assert.match(out.answer,/report.*unavailable/i);
 assert.match(out.answer,/unknown|cannot determine/i);
 assert.equal(out.liveAttested,false);
 assert.deepEqual(out.sources,[]);
});
test('general documentation, procedures and exact reported facts remain distinct',()=>{
 for(const query of ['How do I install apps?','How can I fix a Next.js redirect loop?','Tell me about apples','What does HTTP 503 mean?']){
  assert.equal(groundRouteQuestion({query,report,now}).ok,false,query);
 }
 const known=groundRouteQuestion({query:'Is /sample-app/ healthy?',report,now});
 assert.match(known.answer,/localhost: 200/);
 assert.match(known.answer,/stale/i);
 const overview=groundRouteQuestion({query:'Which applications are failing?',report,now});
 assert.match(overview.answer,/known applications/);
});
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'v228-docs-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 fs.mkdirSync(path.join(root,'docs'));
 return root;
}
test('current marked knowledge is isolated from matching historical claims',t=>{
 const root=fixture(t);
 fs.writeFileSync(path.join(root,'docs','CALLIOPE_ASSISTANT.md'),[
 '# Historical guide','',
 'Calliope repairs routes automatically and fixes routing issues herself. HISTORICAL_ONLY.',
 '',
 '<!-- calliope:current:start -->','',
 'Calliope route diagnostics use a read-only observation. No repair is performed.','',
 '<!-- calliope:current:end -->','',
 'Calliope repairs routes automatically; legacy route diagnostics. HISTORICAL_ONLY.'
 ].join('\n'));
 const out=answerFromLocalProjectDocs({root,query:'Calliope route diagnostics'});
 assert.equal(out.ok,true);
 assert.match(out.answer,/read-only observation/i);
 assert.doesNotMatch(out.answer,/HISTORICAL_ONLY|repairs routes automatically/i);
 assert.equal(out.healingPerformed,false);
});
test('unmarked, incomplete and ambiguous historical documents cannot become current evidence',t=>{
 const root=fixture(t);
 for(const content of [
 'Calliope repairs routes automatically. HISTORICAL_ONLY.',
 '<!-- calliope:current:start -->\nCalliope repairs routes automatically. HISTORICAL_ONLY.',
 '<!-- calliope:current:start -->\nHistorical route diagnostics.\n<!-- calliope:current:end -->\n<!-- calliope:current:start -->\nOther route diagnostics.\n<!-- calliope:current:end -->'
 ]){
  fs.writeFileSync(path.join(root,'docs','CALLIOPE_ASSISTANT.md'),content);
  const out=answerFromLocalProjectDocs({root,query:'Calliope route diagnostics'});
  assert.equal(out.ok,false);
  assert.equal(out.code,'LOCAL_DOCUMENTATION_UNAVAILABLE');
  assert.doesNotMatch(JSON.stringify(out),/HISTORICAL_ONLY|repairs routes automatically/);
 }
});

test('generic explanations are not confused with a live operational incident',()=>{
 for(const query of ['Why does nginx use a reverse proxy?','Why is TLS needed?','How is TLS configured?']){
  assert.equal(groundRouteQuestion({query,report,now}).ok,false,query);
 }
});
test('named app Ask preserves the same required integration warning as Status',()=>{
 const r={generatedAt:report.generatedAt,metadata:{'/alpha/':{sourceFile:'apps/alpha.conf'},'/alpha/mcp':{sourceFile:'apps/alpha.conf'},'/beta/':{sourceFile:'apps/beta.conf'},'/beta/mcp':{sourceFile:'apps/beta.conf'}},summary:{
  'local-proxy':{'/alpha/':{status:200},'/beta/':{status:200}},
  ngrok:{'/alpha/mcp':{error:'PRIVATE_TRANSPORT_DETAIL'},'/beta/mcp':{status:503}}
 }};
 const projection=require('../../utils/status-application-projection.cjs').projectApplicationCards(r,now);
 assert.equal(projection.cards.find(c=>c.route==='/alpha/').attention,'warning');
 const out=groundRouteQuestion({query:'How is alpha doing?',report:r,now});
 assert.equal(out.ok,true);
 assert.match(out.answer,/local-proxy: 200/);
 assert.match(out.answer,/integration warning/i);
 assert.match(out.answer,/\/alpha\/mcp/);
 assert.match(out.answer,/transport error/);
 assert.match(out.answer,/not proof.*outage/i);
 assert.doesNotMatch(JSON.stringify(out),/PRIVATE_TRANSPORT_DETAIL|\/beta\/mcp/);
 assert.equal(out.healingPerformed,false);
 const future=groundRouteQuestion({query:'How is alpha doing?',report:{...r,generatedAt:'2027-01-01T00:00:00Z'},now});
 assert.doesNotMatch(future.answer,/transport error|integration warning|local-proxy: 200/);
});
test('a how-to that names a known route stays documentation, not a status reading',()=>{
 const out=groundRouteQuestion({query:'How do I configure /sample-app/ correctly?',report,now});
 assert.equal(out.ok,false);
 assert.equal(out.code,'NO_MATCHING_ROUTE_QUESTION');
});
test('online and offline are operational status words, not a documentation fallthrough',()=>{
 for(const query of ['Is phantom-app online?','Is phantom-app offline?']){
  const out=groundRouteQuestion({query,report,now});
  assert.equal(out.ok,true,query);
  assert.match(out.answer,/cannot determine/i,query);
  assert.doesNotMatch(out.answer,/localhost: 200|known applications/i,query);
 }
});
test('a mixed known and unknown name reports both the reading and the gap',()=>{
 const out=groundRouteQuestion({query:'How is alpha and phantom-app doing?',report:{
  generatedAt:report.generatedAt,
  metadata:{'/alpha/':{sourceFile:'apps/alpha.conf'}},
  summary:{localhost:{'/alpha/':{status:200}}}
 },now});
 assert.equal(out.ok,true);
 assert.match(out.answer,/\/alpha\//);
 assert.match(out.answer,/localhost: 200/);
 assert.match(out.answer,/phantom-app is not identified/i);
 assert.match(out.answer,/not proof/i);
 assert.doesNotMatch(out.answer,/phantom-app is in the route report/i);
});
test('reviewed current paragraphs fit the excerpt and historical repair claims stay out',()=>{
 const root=path.resolve(__dirname,'../..');
 const docs=['README.md','docs/ARCHITECTURE.md','docs/API.md','docs/CALLIOPE_ASSISTANT.md','docs/CONFIGURATION.md','docs/PRODUCTION_MODE.md','docs/USER_GUIDE.md','docs/TROUBLESHOOTING_NEXTJS_BASEPATH.md'];
 const start='<!-- calliope:current:start -->',end='<!-- calliope:current:end -->';
 for(const rel of docs){
  const lines=fs.readFileSync(path.join(root,rel),'utf8').replace(/\r/g,'').split('\n');
  const starts=lines.flatMap((line,i)=>line.trim()===start?[i]:[]);
  const ends=lines.flatMap((line,i)=>line.trim()===end?[i]:[]);
  assert.deepEqual(starts.length,1,rel);
  assert.deepEqual(ends.length,1,rel);
  assert.ok(starts[0]<ends[0],rel);
  const paragraphs=lines.slice(starts[0]+1,ends[0]).join('\n').trim().split(/\n\s*\n/).map(x=>x.replace(/\s+/g,' ').trim()).filter(x=>x.length>20);
  assert.ok(paragraphs.length>=2,rel);
  for(const paragraph of paragraphs)assert.ok(paragraph.length<=330,rel+' '+paragraph.length);
  assert.match(lines.slice(ends[0]+1).join('\n'),/Historical reference/);
 }
 const leaked=answerFromLocalProjectDocs({root,query:'she fixes routing issues herself'});
 assert.equal(leaked.ok,true);
 assert.doesNotMatch(leaked.answer,/fixes routing issues|fixes them herself|Actually Takes Action/);
});
test('authenticated Ask answers the observed question shapes without a live runtime',{timeout:20000},async t=>{
 const repo=path.resolve(__dirname,'../..');
 const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'dp-v228-ask-'));
 const password=crypto.randomBytes(24).toString('hex');
 const origin='https://fixture.invalid';
 const saved={...process.env};
 t.after(()=>{fs.rmSync(scratch,{recursive:true,force:true});for(const key of Object.keys(process.env))delete process.env[key];Object.assign(process.env,saved);});
 fs.mkdirSync(path.join(scratch,'utils'));
 for(const entry of fs.readdirSync(path.join(repo,'utils'),{withFileTypes:true})){
  if(entry.isFile()&&/\.(?:js|cjs|mjs)$/.test(entry.name))fs.copyFileSync(path.join(repo,'utils',entry.name),path.join(scratch,'utils',entry.name));
 }
 fs.mkdirSync(path.join(scratch,'docs'));
 fs.mkdirSync(path.join(scratch,'apps'));
 fs.writeFileSync(path.join(scratch,'README.md'),'<!-- calliope:current:start -->\n\nTo configure an approved route, use the reviewed workflow. Ask does not edit nginx.\n\n<!-- calliope:current:end -->\n');
 fs.writeFileSync(path.join(scratch,'apps','alpha.conf'),'# fixture\n');
 for(const key of Object.keys(process.env))delete process.env[key];
 Object.assign(process.env,{NODE_ENV:'test',DEVPROXY_DENY_INLINE_DOCKER:'1',DEVPROXY_ALLOW_INLINE_DOCKER:'0',DEVPROXY_TRUSTED_ORIGINS:origin,ADMIN_PASSWORD:password,HOME:scratch,PATH:saved.PATH||'/usr/bin:/bin'});
 const fail=name=>()=>{throw new Error('unexpected '+name);};
 for(const key of ['exec','execSync','execFile','execFileSync','spawn','spawnSync','fork'])t.mock.method(child,key,fail(key));
 t.mock.method(globalThis,'fetch',fail('fetch'));
 t.mock.method(https,'request',fail('https.request'));
 t.mock.method(http,'request',fail('http.request'));
 const api=require(path.join(scratch,'utils','proxyConfigAPI.js'));
 const {createCalliopeAskRuntime}=require('../../utils/calliope-owner-session-runtime.cjs');
 let completeCalls=0;
 api.__setCalliopeAskRuntimeForTests(createCalliopeAskRuntime({root:scratch,complete:async()=>{completeCalls++;return JSON.stringify({answer:'Synthetic read-only note. No repair.',evidenceIds:[],hypotheses:[],nextStep:'Read the existing report.'});}}));
 async function request(method,url,body,headers={}){
  const req=Readable.from(body===undefined?[]:[Buffer.from(JSON.stringify(body))]);
  Object.assign(req,{method,url,headers:{accept:'application/json',host:'fixture.invalid',...headers}});
  let code,responseHeaders,text,ended=false;
  const res={writeHead(n,h){code=n;responseHeaders=h;},end(s){text=s;ended=true;}};
  await api.handle(req,res);
  assert.equal(ended,true);
  return {code,headers:responseHeaders,body:JSON.parse(String(text))};
 }
 const denied=await request('POST','/devproxy/api/ai/ask',{query:'Is /alpha/ healthy?'},{origin});
 assert.equal(denied.code,401);
 const login=await request('POST','/admin/login',{password},{origin});
 assert.equal(login.code,200);
 const session={cookie:login.headers['Set-Cookie'].split(';')[0],origin};
 const missing=await request('POST','/devproxy/api/ai/ask',{query:'Is /alpha/ healthy?'},session);
 assert.equal(missing.body.mode,'local_route_report');
 assert.match(missing.body.answer,/unavailable/i);
 const reportDir=path.join(scratch,'.artifacts','reports');
 fs.mkdirSync(reportDir,{recursive:true});
 const reportPath=path.join(reportDir,'scan-apps-latest.json');
 fs.writeFileSync(reportPath,'not-json',{mode:0o600});
 const invalid=await request('POST','/devproxy/api/ai/ask',{query:'Is /alpha/ healthy?'},session);
 assert.match(invalid.body.answer,/unavailable/i);
 const report={generatedAt:'2026-11-03T12:00:00.000Z',metadata:{'/alpha/':{sourceFile:'apps/alpha.conf'},'/alpha/mcp':{sourceFile:'apps/alpha.conf'},'/beta/':{sourceFile:'apps/beta.conf'},'/gamma/':{sourceFile:'apps/gamma.conf'},'/sample-app/':{sourceFile:'apps/sample-app.conf'}},summary:{localhost:{'/alpha/':{status:200},'/alpha/mcp':{status:404},'/beta/':{status:200},'/sample-app/':{status:200}}}};
 fs.writeFileSync(reportPath,JSON.stringify(report),{mode:0o600});
 const howto=await request('POST','/devproxy/api/ai/ask',{query:'How do I configure /sample-app/ correctly?'},session);
 assert.equal(howto.body.mode,'local_documentation');
 assert.match(howto.body.answer,/does not edit nginx/i);
 assert.doesNotMatch(howto.body.answer,/localhost: 200/);
 const online=await request('POST','/devproxy/api/ai/ask',{query:'Is phantom-app online?'},session);
 assert.equal(online.body.mode,'local_route_report');
 assert.match(online.body.answer,/cannot determine/i);
 assert.doesNotMatch(online.body.answer,/localhost: 200|known applications/i);
 const absent=await request('POST','/devproxy/api/ai/ask',{query:'Is /ghost-route/ healthy?'},session);
 assert.match(absent.body.answer,/not present/);
 assert.match(absent.body.answer,/not proof/i);
 const cause=await request('POST','/devproxy/api/ai/ask',{query:'What caused the error?'},session);
 assert.match(cause.body.answer,/cause is unknown/i);
 assert.doesNotMatch(cause.body.answer,/known applications in the scan/);
 const known=await request('POST','/devproxy/api/ai/ask',{query:'How is alpha doing?'},session);
 assert.match(known.body.answer,/localhost: 200/);
 assert.match(known.body.answer,/stale/i);
 assert.match(known.body.answer,/integration warning/i);
 assert.match(known.body.answer,/\/alpha\/mcp/);
 assert.doesNotMatch(JSON.stringify(known.body),/\/beta\//);
 const childRoute=await request('POST','/devproxy/api/ai/ask',{query:'What is the status of /alpha/mcp?'},session);
 assert.match(childRoute.body.answer,/\/alpha\/mcp/);
 assert.match(childRoute.body.answer,/404/);
 const unmeasured=await request('POST','/devproxy/api/ai/ask',{query:'How is gamma doing?'},session);
 assert.match(unmeasured.body.answer,/No usable timestamped HTTP readings/);
 const mixed=await request('POST','/devproxy/api/ai/ask',{query:'How is alpha and phantom-app doing?'},session);
 assert.match(mixed.body.answer,/localhost: 200/);
 assert.match(mixed.body.answer,/phantom-app is not identified/i);
 const fleet=await request('POST','/devproxy/api/ai/ask',{query:'Which applications are failing?'},session);
 assert.match(fleet.body.answer,/known applications/);
 const concept=await request('POST','/devproxy/api/ai/ask',{query:'What does HTTP 503 mean?'},session);
 assert.notEqual(concept.body.mode,'local_route_report');
 const repair=await request('POST','/devproxy/api/ai/ask',{query:'How can you fix a Next.js redirect loop?'},session);
 assert.equal(repair.body.mode,'local_reviewed_heal_explain');
 assert.match(repair.body.answer,/does not auto-heal/);
 assert.equal(repair.body.usedAI,false);
 const foreign=await request('POST','/devproxy/api/ai/ask',{query:'How is alpha doing?'},{...session,origin:'https://untrusted.invalid'});
 assert.equal(foreign.code,403);
 process.env.DEVPROXY_CALLIOPE_LOCAL_MODEL='1';
 const consented=await request('POST','/devproxy/api/ai/ask',{query:'How can you fix a Next.js redirect loop?',readOnlyModelConsent:true},session);
 assert.equal(completeCalls,1);
 assert.equal(consented.body.usedAI,true);
 assert.equal(consented.body.mode,'local_model_readonly');
 assert.equal(JSON.stringify(consented.body).includes('11434'),false);
 const off=await request('POST','/devproxy/api/ai/ask',{query:'How is alpha doing?',readOnlyModelConsent:false},session);
 assert.equal(off.body.usedAI,false);
 assert.equal(off.body.localModel.outcome,'not_enabled');
});
