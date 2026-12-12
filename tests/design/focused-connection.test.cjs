/* Run: node --test tests/design/focused-connection.test.cjs */
'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../../dashboard/public/index.html'),'utf8');
const slice=(a,b)=>{const start=source.indexOf(a),end=source.indexOf(b,start);assert(start>=0&&end>start);return source.slice(start,end)};
const required=slice('<div class="modal-grid route-required-grid">','<details class="route-advanced"');
const options=slice('<details class="route-advanced"','<section class="draft-path-evidence"');
const consent=slice('<section class="route-authorization input-group"','<div class="modal-footer">');
test('required details remain visible before optional settings',()=>{
 for(const id of ['routeName','routeBase','routeUpstream'])assert(required.includes('id="'+id+'"'));
 assert(!/<details\b/.test(required));
 assert.match(options,/<details class="route-advanced" id="routeAdvanced">/);
 assert.match(options,/<summary>Optional presets and routing settings<\/summary>/);
 for(const id of ['routePreset','btnApplyPreset','routeRedirect','routeWebsockets','routePrefixHeader'])assert(options.includes('id="'+id+'"'));
 for(const id of ['routeRedirect','routeWebsockets','routePrefixHeader'])assert.match(options,new RegExp('id="'+id+'" checked'));
 assert(!options.includes('id="routeInstall"'));
});
test('preset replacement consequence is explicitly associated with its button',()=>{
 assert.match(options,/<button id="btnApplyPreset" type="button" aria-describedby="routePresetWarning">/);
 assert.match(options,/id="routePresetWarning">Applying a preset replaces the current draft name, path, service address and routing options/);
});
test('installation authorization remains visible and initially disabled after review evidence',()=>{
 assert(source.indexOf('<section class="route-authorization input-group"')>source.indexOf('<details id="routePreviewEvidence"'));
 assert.match(consent,/aria-labelledby="routeAuthorizationTitle"/);
 assert.match(consent,/A successful connection review is required/);
 assert.match(consent,/type="checkbox" id="routeInstall" disabled aria-describedby="routeReviewMessage"/);
 assert.match(consent,/may expose it through the existing tunnel/);
 assert(!/<details\b/.test(consent));
 for(const id of ['routeName','routeBase','routeUpstream','routePreset','btnApplyPreset','routeRedirect','routeWebsockets','routePrefixHeader','routeInstall'])assert.equal(source.split('id="'+id+'"').length,2);
});
test('native disclosure and accessible controls retain responsive and forced-colors support',()=>{
 assert.match(source,/@media\(max-width:600px\)\{#routeModal \.route-required-grid,#routeModal \.route-advanced-body\{grid-template-columns:minmax\(0,1fr\)\}\}/);
 assert.match(source,/@media\(forced-colors:active\)\{#routeModal \.route-advanced,#routeModal \.route-authorization\{border-color:CanvasText\}\}/);
 assert.match(source,/querySelectorAll\('button, input, select, textarea, a\[href\], summary,/);
 assert.match(source,/!el.disabled && el.getClientRects\(\).length > 0/);
});
