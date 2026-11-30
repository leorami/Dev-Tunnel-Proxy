'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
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
