/* Run: node --test tests/design/route-draft-illustration.test.cjs */
'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../../dashboard/public/index.html'),'utf8');
function block(a,b){const start=source.indexOf(a),end=source.indexOf(b,start);assert(start>=0&&end>start);return source.slice(start,end)}
const collect=block('      function collectRoutePayload(','      function showRouteResult(');
const review=block('      // Route creator — review is a UI intent boundary','      function uncertainRouteMessage()');
function setup(){
 const ids=Object.fromEntries(['routeName','routeBase','routeUpstream','routeRedirect','routeWebsockets','routePrefixHeader','routeDraft-path','routeDraft-upstream','routeDraft-proxy','routeInstall','btnCreateRoute','btnPreviewRoute','routeReviewMessage','routePreviewText','routePreviewEvidence'].map(id=>[id,{value:'',textContent:'',checked:false,disabled:false,hidden:false,open:false}]));
 ids.routeName.value='studio';ids.routeBase.value=' /studio/ ';ids.routeUpstream.value=' http://studio:5173 ';
 let cleared=0;
 const api=new Function('document','setRouteDownload',collect+review+'return {syncRouteReview,invalidateRouteReview,collectRoutePayload,review(){reviewedRouteDraft=JSON.stringify(collectRoutePayload(false))},uncertain(){routeInstallUncertain=true},installing(){routeInstalling=true}}')({getElementById:id=>ids[id]},()=>cleared++);
 return {ids,...api,cleared:()=>cleared};
}
test('illustration reflects trimmed draft without granting consent',()=>{const h=setup();h.syncRouteReview();assert.equal(h.ids['routeDraft-path'].textContent,'/studio/');assert.equal(h.ids['routeDraft-upstream'].textContent,'http://studio:5173');assert(h.ids.routeInstall.disabled);assert(h.ids.btnCreateRoute.disabled)});
test('empty values are explicit; user strings stay literal',()=>{const h=setup();h.ids.routeBase.value=' ';h.ids.routeUpstream.value='<img src=x onerror=alert(1)>';h.syncRouteReview();assert.equal(h.ids['routeDraft-path'].textContent,'Not entered');assert.equal(h.ids['routeDraft-upstream'].textContent,'<img src=x onerror=alert(1)>')});
test('review enables only exact unchanged draft and explicit consent',()=>{const h=setup();h.review();h.syncRouteReview();assert(!h.ids.routeInstall.disabled);assert(h.ids.btnCreateRoute.disabled);h.ids.routeInstall.checked=true;h.syncRouteReview();assert(!h.ids.btnCreateRoute.disabled);h.ids.routeBase.value='/new/';h.invalidateRouteReview('Changed');assert(h.ids.btnCreateRoute.disabled);assert(!h.ids.routeInstall.checked);assert.equal(h.ids['routeDraft-path'].textContent,'/new/');assert.equal(h.cleared(),1);assert(h.ids.routePreviewEvidence.hidden)});
test('installing and uncertain states stay locked',()=>{for(const lock of ['installing','uncertain']){const h=setup();h.review();h.ids.routeInstall.checked=true;h[lock]();h.syncRouteReview();assert(h.ids.routeInstall.disabled);assert(h.ids.btnCreateRoute.disabled);assert(!h.ids.routeInstall.checked)}});
test('static diagram is labelled as draft with decorative SVGs only',()=>{const html=block('<section class="pri-view"','<p id="routeReviewMessage"');assert.match(html,/Draft only/);assert.match(html,/not a reachability check/);assert.match(html,/may be exposed/);assert.equal((html.match(/focusable="false"/g)||[]).length,3);assert.equal((html.match(/aria-hidden="true"/g)||[]).length,5);assert(!/<a\b|<button\b|<input\b/.test(html))});
