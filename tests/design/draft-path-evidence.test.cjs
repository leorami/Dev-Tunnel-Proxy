/* Run: node --test tests/design/draft-path-evidence.test.cjs */
'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../../dashboard/public/index.html'),'utf8');
function block(a,b){const start=source.indexOf(a),end=source.indexOf(b,start);assert(start>=0&&end>start);return source.slice(start,end)}
const logic=block('      // Advisory comparison of the existing saved report.','      function syncRouteIllustration()');
const load=block('      async function loadRoutes()','      // Route creator');
const when='2025-12-10T15:20:00Z';
const saved={generatedAt:when,metadata:{'/studio/':{},'/docs':{},'~ /wildcard':{}}};
function setup(read=async()=>({ok:true,json:async()=>saved})){
 const ids=Object.fromEntries(['routeBase','routeDraftPathEvidence','routeDraftPathStatus','routeDraftPathTime'].map(id=>[id,{value:'',textContent:'',dataset:{},hidden:false}]));
 const select={options:[{}],remove(){this.options.pop()},appendChild(el){this.options.push(el)}};
 const document={getElementById:id=>id==='auditRoute'?select:ids[id],createElement:()=>({appendChild(){}})};
 let calls=0;
 const fetch=async(...args)=>{calls++;assert.equal(args[0],'/routes.json');return read(...args)};
 const api=new Function('routeField','document','fetch','console',logic+load+'return {literalDraftPath, syncDraftPathEvidence, loadRoutes, begin(){return ++draftPathReadGeneration}, setDraftPathReport};')(id=>ids[id],document,fetch,{log(){},error(){}});
 return {...api,ids,calls:()=>calls,edit(v){ids.routeBase.value=v;api.syncDraftPathEvidence()},state:()=>ids.routeDraftPathEvidence.dataset.pathState,time:()=>ids.routeDraftPathTime.textContent,message:()=>ids.routeDraftPathStatus.textContent};
}
test('existing successful inventory read provides historical exact path evidence',async()=>{
 const h=setup();h.edit('/studio');assert.equal(h.state(),'unknown');await h.loadRoutes();
 assert.equal(h.calls(),1);assert.equal(h.state(),'listed');assert.equal(h.time(),'Report time (UTC): '+when);
 h.edit('/studio/');assert.equal(h.state(),'listed');h.edit('/studio/extra/');assert.equal(h.state(),'unlisted');assert.match(h.message(),/No exact match in saved report/);
 h.edit('/Studio/');assert.equal(h.state(),'unlisted');assert.equal(h.calls(),1);
});
test('failed or non-success HTTP read never establishes absence of a match',async()=>{
 for(const reader of [async()=>{throw Error('offline')},async()=>({ok:false,json:async()=>saved}),async()=>({ok:true,json:async()=>({metadata:saved.metadata})})]){
  const h=setup(reader);h.edit('/studio/');await h.loadRoutes();assert.equal(h.state(),'unknown');assert.equal(h.time(),'');assert(h.ids.routeDraftPathTime.hidden);
 }
});
test('unusable timestamps and metadata are not presented as valid evidence',()=>{
 const h=setup();h.edit('/studio/');
 for(const data of [null,{generatedAt:'2025-02-30T15:20:00Z',metadata:saved.metadata},{generatedAt:'2999-01-01T00:00:00Z',metadata:saved.metadata},{generatedAt:when,metadata:[]},{generatedAt:when,metadata:Object.fromEntries(Array.from({length:10001},(_,i)=>['/p'+i,{}]))}]){
  h.setDraftPathReport(data,h.begin());assert.equal(h.state(),'unknown');assert.equal(h.time(),'');
 }
});
test('older read cannot replace a newer snapshot or clear it',()=>{
 const h=setup();h.edit('/studio/');const old=h.begin(),fresh=h.begin();h.setDraftPathReport(saved,fresh);h.setDraftPathReport(null,old);assert.equal(h.state(),'listed');
 h.setDraftPathReport(null,h.begin());assert.equal(h.state(),'unknown');h.setDraftPathReport(saved,old);assert.equal(h.state(),'unknown');
});
test('literal path checks exclude unsafe or ambiguous patterns',()=>{
 const h=setup();h.setDraftPathReport(saved,h.begin());
 for(const v of ['/../','/./','/studio//','/studio?x=1','/studio#fragment','<img>','studio','/','/'+ 'x'.repeat(257)]){
  h.edit(v);assert.equal(h.state(),'unknown');assert(h.ids.routeDraftPathTime.hidden);
 }
 h.edit('');assert.equal(h.state(),'empty');h.edit(' /docs/ ');assert.equal(h.state(),'listed');
});
test('display has explicit caveat, decorative icon and accessible live status',()=>{
 const html=block('<section class="draft-path-evidence"','<section class="pri-view"');
 assert.match(html,/other conflicts may exist/);assert.match(html,/Verify current configuration before installing/);
 assert.match(html,/role="status" aria-live="polite"/);assert.match(html,/aria-hidden="true"/);assert.match(html,/focusable="false"/);
 assert(!/<button\b|<a\b|<input\b/.test(html));assert.match(source,/@media\(forced-colors:active\)\{#routeModal \.draft-path-icon\{display:none\}/);
});
