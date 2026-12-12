/* Run: node --test tests/design/connection-checklist.test.cjs */
'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../../dashboard/public/index.html'),'utf8');
const start=source.indexOf('      // Derive completeness from existing draft values;');
const end=source.indexOf('      function syncRouteIllustration()',start);
assert(start>=0&&end>start);
function setup(){
 let focused=null;
 const ids=Object.fromEntries(['routeName','routeBase','routeUpstream','routeChecklist','routeChecklistStatus','routeChecklistNext','routeChecklistName','routeChecklistPath','routeChecklistUpstream'].map(id=>{
   const entry={textContent:''};
   return [id,{value:'',textContent:'',dataset:{},disabled:false,entry,querySelector(selector){assert.equal(selector,'.connection-checklist-entry');return entry},focus(){focused=id}}];
 }));
 const api=new Function('routeField','let routeModalOpen=true,routeInstalling=false;\n'+source.slice(start,end)+'return {syncRouteChecklist,focusMissingRouteField,lock(){routeInstalling=true},close(){routeModalOpen=false}}')(id=>ids[id]);
 return {...api,ids,focused:()=>focused,edit(id,value){ids[id].value=value;api.syncRouteChecklist()},status:()=>ids.routeChecklistStatus.textContent};
}
test('empty draft reports missing required values in order',()=>{
 const h=setup();h.syncRouteChecklist();
 assert.equal(h.status(),'0 of 3 entered. Next: application name.');
 assert.equal(h.ids.routeChecklistName.dataset.entry,'needed');
 assert.equal(h.ids.routeChecklistName.entry.textContent,'Needed');
 assert(!h.ids.routeChecklistNext.disabled);
 h.focusMissingRouteField();assert.equal(h.focused(),'routeName');
 h.edit('routeName','studio');h.focusMissingRouteField();assert.equal(h.focused(),'routeBase');
 h.edit('routeBase','/studio/');h.focusMissingRouteField();assert.equal(h.focused(),'routeUpstream');
});
test('derived presence follows manual or programmatic field updates without validating',()=>{
 const h=setup();h.ids.routeName.value='studio';h.ids.routeBase.value='/studio/';h.syncRouteChecklist();
 assert.equal(h.status(),'2 of 3 entered. Next: service address.');
 assert.equal(h.ids.routeChecklistName.dataset.entry,'entered');
 assert.equal(h.ids.routeChecklistName.entry.textContent,'Entered');
 h.edit('routeUpstream','<not a URL>');
 assert.equal(h.status(),'3 of 3 entered. Review the connection before installation.');
 assert(h.ids.routeChecklistNext.disabled);
 h.edit('routeBase','  ');
 assert.equal(h.status(),'2 of 3 entered. Next: application path.');
 assert.equal(h.ids.routeChecklistPath.entry.textContent,'Needed');
});
test('all entered is not a review or installation decision',()=>{
 const h=setup();h.ids.routeName.value='studio';h.ids.routeBase.value='/studio/';h.ids.routeUpstream.value='http://studio:5173';
 h.syncRouteChecklist();h.focusMissingRouteField();assert.equal(h.focused(),null);
 assert(h.ids.routeChecklistNext.disabled);
 const html=source.slice(source.indexOf('<section class="connection-checklist"'),source.indexOf('<div class="modal-grid route-required-grid">',source.indexOf('<section class="connection-checklist"')));
 assert.match(html,/Entered means a value is present, not validated or reviewed/);
 assert.match(html,/role="status" aria-live="polite"/);
 assert.match(html,/aria-hidden="true"/);
 assert.match(html,/focusable="false"/);
 assert.match(html,/id="routeChecklistNext" type="button"/);
 assert(!/routeInstall|btnPreviewRoute|btnCreateRoute/.test(html));
});
test('installation and closed dialog cannot trigger missing field focus',()=>{
 const locked=setup();locked.lock();locked.syncRouteChecklist();locked.focusMissingRouteField();
 assert(locked.ids.routeChecklistNext.disabled);assert.equal(locked.focused(),null);
 const closed=setup();closed.close();closed.focusMissingRouteField();assert.equal(closed.focused(),null);
});
test('existing review lifecycle refreshes checklist; no parallel review authority',()=>{
 const sync=source.slice(source.indexOf('      function syncRouteIllustration()'),source.indexOf('      function clearRoutePreviewEvidence()'));
 assert.match(sync,/syncDraftPathEvidence\(\);\s+syncRouteChecklist\(\);/);
 assert.match(sync,/syncRouteIllustration\(\);/);
 assert.match(sync,/!routeInstalling && !routeInstallUncertain && exactRouteReview\(\)/);
 assert.match(source,/routeField\('routeChecklistNext'\)\.addEventListener\('click', focusMissingRouteField\)/);
 assert(!/fetch\(|post\(|routeInstall|reviewedRouteDraft/.test(source.slice(start,end).replaceAll('routeInstalling','')));
});
