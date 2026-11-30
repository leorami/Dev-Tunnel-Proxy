'use strict';
// Public synthetic fixtures only. No owner data, provider, listener, or external request.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {groundRouteQuestion,readRouteReport}=require('../../utils/calliope-route-report-grounding.cjs');
const {buildGroundedReadOnlyMessages}=require('../../utils/calliope-grounded-local-turn.cjs');
const NOW=Date.parse('2026-01-02T12:00:00Z');
function report(){return {
 generatedAt:'2026-01-02T11:59:00Z',
 metadata:{'/sample-app/':{sourceFile:'/private/fixture.conf',upstream:'PRIVATE_UPSTREAM'},'/sample-app-extra/':{},'/other/':{},'/sample-app/api/':{}},
 summary:{localhost:{'/sample-app/':{status:503,body:'PRIVATE_BODY'},'/other/':{status:200},'/sample-app/api/':{status:200}},ngrok:{'/sample-app/':{status:503},'/sample-app-extra/':{status:404}},'private-target':{'/sample-app/':{status:200}}},
 ngrok:'https://private.invalid',secret:'PRIVATE_SECRET'
};}
test('known app is grounded in the same historical report shape as the Status card',()=>{
 const out=groundRouteQuestion({query:'How is sample-app doing?',report:report(),now:NOW});
 assert.equal(out.ok,true);assert.equal(out.usedAI,false);
 assert.match(out.answer,/sample-app/);assert.match(out.answer,/localhost: 503/);assert.match(out.answer,/ngrok: 503/);
 assert.match(out.answer,/2026-01-02T11:59:00/);assert.match(out.answer,/not live/i);
 assert.match(out.answer,/cause.*not established/i);assert.doesNotMatch(out.answer,/sample-app-extra/);
 assert.equal(out.healingPerformed,false);assert.equal(out.liveAttested,false);
 assert.equal(out.networkTransferAuthorized,false);
 const context=buildGroundedReadOnlyMessages({query:'How is sample-app doing?',evidence:out.evidence});
 assert.equal(context.ok,true);
 assert.doesNotMatch(JSON.stringify(out),/PRIVATE_|private\.invalid|private-target|\/private\/fixture/);
});
test('explicit child route uses its own readings, not the parent or prefix neighbor',()=>{
 const out=groundRouteQuestion({query:'Status of /sample-app/api/?',report:report(),now:NOW});
 assert.equal(out.ok,true);assert.match(out.answer,/localhost: 200/);assert.doesNotMatch(out.answer,/503/);
});
test('stale and future-dated reports cannot masquerade as live observations',()=>{
 let r=report();r.generatedAt='2025-12-01T00:00:00Z';
 const old=groundRouteQuestion({query:'Is sample-app up?',report:r,now:NOW});
 assert.match(old.answer,/stale/i);assert.equal(old.liveAttested,false);
 r.generatedAt='2027-01-01T00:00:00Z';
 const future=groundRouteQuestion({query:'Is sample-app up?',report:r,now:NOW});
 assert.match(future.answer,/time.*unknown/i);assert.doesNotMatch(future.answer,/503/);
});
test('known route without usable status is not a claim of health or an unknown app',()=>{
 const r=report();r.summary={localhost:{'/sample-app/':{status:'503'}},ngrok:{'/sample-app/':{status:999}}};
 const out=groundRouteQuestion({query:'Is /sample-app/ healthy?',report:r,now:NOW});
 assert.equal(out.ok,true);assert.match(out.answer,/no usable/i);assert.doesNotMatch(out.answer,/503|999/);
});
test('overview distinguishes reported server errors, HTTP 4xx and unmeasured targets',()=>{
 const out=groundRouteQuestion({query:'Which routes are reporting errors?',report:report(),now:NOW});
 assert.equal(out.ok,true);assert.match(out.answer,/5xx/);assert.match(out.answer,/4xx/);
 assert.match(out.answer,/2/);assert.match(out.answer,/not live/i);assert.equal(out.liveAttested,false);
});
test('unknown question, malformed report, and overlong input fail closed',()=>{
 assert.equal(groundRouteQuestion({query:'Tell me about apples',report:report(),now:NOW}).ok,false);
 assert.equal(groundRouteQuestion({query:'sample-app',report:{summary:{}},now:NOW}).ok,false);
 assert.equal(groundRouteQuestion({query:'x'.repeat(513),report:report(),now:NOW}).ok,false);
});
test('fixed report reader rejects symlink and hardlink; never rewrites source',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'calliope-route-fixture-'));
 try{
  const reportDir=path.join(dir,'.artifacts','reports');fs.mkdirSync(reportDir,{recursive:true});
  const file=path.join(reportDir,'scan-apps-latest.json'),body=JSON.stringify(report());
  fs.writeFileSync(path.join(dir,'routes.json'),JSON.stringify({metadata:{},summary:{}}),{mode:0o600});
  fs.writeFileSync(file,body,{mode:0o600});
  const selected=readRouteReport({root:dir});assert.equal(selected.ok,true);assert.deepEqual(selected.report,report());
  assert.equal(fs.readFileSync(file,'utf8'),body);
  const other=path.join(dir,'other.json');fs.linkSync(file,other);
  assert.equal(readRouteReport({root:dir}).ok,false);fs.unlinkSync(file);fs.symlinkSync(other,file);
  assert.equal(readRouteReport({root:dir}).ok,false);
  fs.unlinkSync(file);fs.unlinkSync(other);fs.rmdirSync(reportDir);fs.symlinkSync(dir,reportDir);
  assert.equal(readRouteReport({root:dir}).ok,false);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('application overview uses the same identity projection as Status and separates technical failures',()=>{
 const r={generatedAt:'2026-01-02T11:59:00Z',metadata:{
  '/alpha/':{sourceFile:'apps/alpha.conf'},'/beta/':{sourceFile:'apps/beta.conf'},
  '/alpha/mcp':{sourceFile:'apps/alpha.conf'},'/.well-known/oauth-authorization-server/alpha':{sourceFile:'apps/alpha.conf'}
 },summary:{localhost:{'/alpha/':{status:503},'/beta/':{status:200},'/alpha/mcp':{status:404},'/.well-known/oauth-authorization-server/alpha':{status:404}}}};
 const out=groundRouteQuestion({query:'Which applications are failing?',report:r,now:NOW});
 assert.equal(out.ok,true);assert.match(out.answer,/2 known applications/);
 assert.match(out.answer,/1 reported application 5xx/);assert.match(out.answer,/2 technical 4xx/);
 assert.match(out.answer,/not live/i);
 const detail=groundRouteQuestion({query:'What about /.well-known/oauth-authorization-server/alpha?',report:r,now:NOW});
 assert.equal(detail.ok,true);assert.match(detail.answer,/localhost: 404/);
});

test('explicit absent route is distinguished from unavailable readings and unrelated documentation',()=>{
 const out=groundRouteQuestion({query:'Is /absent-app/ healthy?',report:report(),now:NOW});
 assert.equal(out.ok,true);assert.equal(out.mode,'local_route_report');
 assert.match(out.answer,/not present in (?:the |this )?route report/i);
 assert.match(out.answer,/not proof/i);assert.match(out.answer,/not live/i);
 assert.equal(out.liveAttested,false);assert.doesNotMatch(out.answer,/503|404/);
});
test('a mixed explicit question does not silently drop the route absent from the scan',()=>{
 const out=groundRouteQuestion({query:'Compare /sample-app/ and /absent-app/',report:report(),now:NOW});
 assert.equal(out.ok,true);assert.match(out.answer,/localhost: 503/);
 assert.match(out.answer,/absent-app/);assert.match(out.answer,/not present in (?:the |this )?route report/i);
 assert.equal(out.liveAttested,false);
});

test('a producer transport error is not an unmeasured reading and its text stays internal',()=>{
 const r=report();
 r.summary={'local-proxy':{'/sample-app/':{error:'connect ECONNREFUSED 10.9.8.7 secret'}}};
 const out=groundRouteQuestion({query:'How is sample-app doing?',report:r,now:NOW});
 assert.equal(out.ok,true);
 assert.match(out.answer,/local-proxy: transport error/);
 assert.doesNotMatch(JSON.stringify(out),/ECONNREFUSED|10\.9\.8\.7|secret/);
 assert.equal(out.executionAuthorized,false);
});

test('a readable application name does not collide with a longer name or the word status',()=>{
 const named=groundRouteQuestion({query:'How is sample app doing?',report:report(),now:NOW});
 assert.equal(named.ok,true);
 assert.match(named.answer,/\/sample-app\//);
 assert.doesNotMatch(named.answer,/sample-app-extra/);
 const r=report();
 r.metadata['/status/']={sourceFile:'apps/status.conf'};
 r.summary.localhost['/status/']={status:500};
 const overview=groundRouteQuestion({query:'What is the status of my applications?',report:r,now:NOW});
 assert.equal(overview.ok,true);
 assert.match(overview.answer,/known applications/);
 assert.doesNotMatch(overview.answer,/\/status\/ is in the route report/);
});

test('a cause question stays uncertain and points at the existing read-only Diagnose',()=>{
 const out=groundRouteQuestion({query:'Why is sample-app failing?',report:report(),now:NOW});
 assert.equal(out.ok,true);
 assert.match(out.answer,/cause is unknown|not established/i);
 assert.match(out.answer,/Diagnose/);
 assert.match(out.answer,/\/sample-app\//);
 assert.doesNotMatch(out.answer,/root cause is|because the upstream/i);
 assert.equal(out.healingPerformed,false);
 assert.equal(out.scanStale,false);
 assert.equal(out.scanGeneratedAt,'2026-01-02T11:59:00.000Z');
});

test('transport failures remain distinct in both operational overviews',()=>{
 const r={generatedAt:'2026-01-02T11:59:00Z',metadata:{'/alpha/':{sourceFile:'a.conf'},'/alpha/mcp':{sourceFile:'a.conf'},'/beta/':{},'/gamma/':{}},summary:{
  'local-proxy':{'/alpha/':{status:200},'/alpha/mcp':{error:'PRIVATE_AUXILIARY'},'/beta/':{error:'PRIVATE_APP'}},
  ngrok:{'/alpha/':{error:'PRIVATE_TUNNEL'},'/beta/':{status:503}}
 }};
 const apps=groundRouteQuestion({query:'Which applications are failing?',report:r,now:NOW});
 assert.equal(apps.ok,true);
 assert.match(apps.answer,/2 applications with reported transport errors/);
 assert.match(apps.answer,/1 technical transport error/);
 assert.match(apps.answer,/1 without usable readings/);
 assert.doesNotMatch(JSON.stringify(apps),/PRIVATE_/);
 const routes=groundRouteQuestion({query:'Which routes are reporting errors?',report:r,now:NOW});
 assert.match(routes.answer,/3 reported transport errors/);
 assert.match(routes.answer,/3 unmeasured target\/route pairs/);
 assert.doesNotMatch(JSON.stringify(routes),/PRIVATE_/);
});
test('partial application projection cannot be presented as a complete inventory',()=>{
 const metadata={};
 for(let i=0;i<513;i++)metadata['/fixture-'+String(i).padStart(4,'0')+'/']={};
 const r={generatedAt:'2026-01-02T11:59:00Z',metadata,summary:{'local-proxy':{}}};
 const out=groundRouteQuestion({query:'What is the status of my applications?',report:r,now:NOW});
 assert.equal(out.ok,true);
 assert.match(out.answer,/partial/i);
 assert.match(out.answer,/1 additional route/i);
 assert.doesNotMatch(out.answer,/512 known applications in the scan/);
});
test('a local success plus a tunnel transport failure is not a clean or down application',()=>{
 const r={generatedAt:'2026-01-02T11:59:00Z',metadata:{'/alpha/':{sourceFile:'apps/alpha.conf'}},summary:{
  'local-proxy':{'/alpha/':{status:200}},
  ngrok:{'/alpha/':{error:'connect ECONNREFUSED 10.9.8.7 secret'}}
 }};
 const named=groundRouteQuestion({query:'How is alpha doing?',report:r,now:NOW});
 assert.equal(named.ok,true);
 assert.match(named.answer,/local-proxy: 200/);
 assert.match(named.answer,/ngrok: transport error/);
 assert.match(named.answer,/2026-01-02T11:59:00/);
 assert.match(named.answer,/Diagnose/);
 assert.doesNotMatch(named.answer,/application is down|Reported reachable/i);
 assert.doesNotMatch(JSON.stringify(named),/ECONNREFUSED|10\.9\.8\.7|secret/);
 const overview=groundRouteQuestion({query:'Which applications are failing?',report:r,now:NOW});
 assert.match(overview.answer,/transport error/i);
 assert.doesNotMatch(overview.answer,/1 reported application 5xx/);
});

test('a named route beyond the processing window must not be called absent',()=>{
 const metadata={};
 for(let i=0;i<4097;i++)metadata['/fixture-'+String(i).padStart(4,'0')+'/']={};
 const r={generatedAt:'2026-01-02T11:59:00Z',metadata,summary:{'local-proxy':{'/fixture-4096/':{status:503}}}};
 const out=groundRouteQuestion({query:'Status of /fixture-4096/?',report:r,now:NOW});
 assert.equal(out.ok,true);
 assert.match(out.answer,/local-proxy: 503/);
 assert.doesNotMatch(out.answer,/not present/);
});

test('ordinary inventory questions name applications from the same Status projection without model consent',()=>{
 const r={generatedAt:'2026-01-02T11:59:00Z',metadata:{
  '/alpha-web/':{sourceFile:'apps/alpha.conf',upstream:'PRIVATE_UPSTREAM'},
  '/beta-docs/':{sourceFile:'apps/beta.conf'},
  '/alpha-web/mcp':{sourceFile:'apps/alpha.conf'},
  '/.well-known/oauth-authorization-server/alpha-web':{sourceFile:'apps/alpha.conf'}
 },summary:{'local-proxy':{'/alpha-web/':{status:200}}}};
 for(const query of ['List my applications','What apps do you know about?','Which applications are in the report?']){
  const out=groundRouteQuestion({query,report:r,now:NOW});
  assert.equal(out.ok,true,query);
  assert.equal(out.mode,'local_route_report');
  assert.equal(out.usedAI,false);
  assert.match(out.answer,/alpha web/i);
  assert.match(out.answer,/beta docs/i);
  assert.match(out.answer,/2 known applications/);
  assert.match(out.answer,/not live/i);
  assert.doesNotMatch(JSON.stringify(out),/PRIVATE_|apps\/alpha|oauth-authorization-server/);
  assert.equal(out.healingPerformed,false);
 }
 assert.equal(groundRouteQuestion({query:'How do I install apps?',report:r,now:NOW}).ok,false);
});
