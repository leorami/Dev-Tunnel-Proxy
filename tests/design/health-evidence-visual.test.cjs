/* Run: node --test tests/design/health-evidence-visual.test.cjs
 * Actual Health generation logic with an inert DOM and synthetic read receipts.
 * No real network or application data.
 */
'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../../status/health.html'),'utf8');
const start=source.indexOf('      let healthGeneration = 0;');
const end=source.indexOf('      try{ if (window.DTP && DTP.attachCalliope)',start);
assert(start>=0&&end>start,'actual Health renderer required');
const states=['pending','available','partial','unavailable'];
const cards=['health-observation-card','routes-report-card','status-snapshot-card'];
const labels=['Reading evidence','Evidence available','Evidence incomplete','Evidence unavailable'];
const fields=['observed-health','observed-at','report-available','scan-time','scan-freshness','scan-conflicts','targets','ngrok-url','status-report-time','status-source','status-json','routes-json','health-read-summary'];
function setup(read){
  const node=()=>({dataset:{},textContent:'',className:'',removeAttribute(key){delete this[key]}});
  const ids=Object.fromEntries([...cards,...fields].map(id=>[id,node()]));
  const main=node();
  const document={getElementById:id=>ids[id],querySelector:q=>q==='main'?main:null};
  const fetch=async url=>{const value=await read(url);return {ok:value!==undefined,status:value===undefined?503:200,json:async()=>value}};
  const refresh=new Function('document','fetch',source.slice(start,end)+'return refreshHealth;')(document,fetch);
  return {ids,main,refresh,lanes:()=>cards.map(id=>ids[id].dataset.evidenceState)};
}
const now=()=>new Date(Date.now()-120000).toISOString();
function fixture(options={}){
  const time=now();
  return {'/health.json':{status:options.proxy||'ok'},'/status.json':{ngrok:'https://studio.example.invalid',...(options.partial?{}:{generatedAt:time})},'/routes.json':{generatedAt:time,nginxConflicts:{totalConflicts:2},summary:{local:{},ngrok:{}}}};
}
test('all three headings have each exact visible-state label and decorative SVG',()=>{
  const headings=Array.from(source.matchAll(/<div class="evidence-heading">.*?<\/svg><\/span><div class="evidence-heading-copy"><h2 id="([^"]+)">[^<]+<\/h2>(.*?)<\/div><\/div>/g));
  assert.equal(headings.length,3);
  assert.deepEqual(headings.map(x=>x[1]),['health-observation-title','routes-report-title','status-snapshot-title']);
  for(const h of headings){
    assert.match(h[0],/aria-hidden="true"/);assert.match(h[0],/focusable="false"/);
    for(let i=0;i<states.length;i++)assert(h[2].includes('data-evidence-label="'+states[i]+'">'+labels[i]+'</span>'));
  }
  for(const state of states)assert(source.includes('[data-evidence-state="'+state+'"] [data-evidence-label="'+state+'"]'));
  assert.match(source,/\.evidence-state-label\{display:none;/);
  assert.match(source,/@media\(forced-colors:active\)\{body\[data-page="health"\] \.evidence-role-icon\{display:none\}/);
});
test('pending and partial evidence follow independent lanes',async()=>{
  const data=fixture({partial:true});const h=setup(url=>data[url]);const work=h.refresh();
  assert.deepEqual(h.lanes(),['pending','pending','pending']);await work;
  assert.deepEqual(h.lanes(),['available','available','partial']);
  assert.equal(h.ids['status-report-time'].textContent,'Unknown');assert.equal(h.main.dataset.healthState,'partial');
});
test('available evidence does not mean healthy proxy',async()=>{
  const data=fixture({proxy:'unavailable'});const h=setup(url=>data[url]);await h.refresh();
  assert.deepEqual(h.lanes(),['available','available','available']);assert.equal(h.main.dataset.healthState,'complete');
  assert.equal(h.ids['observed-health'].textContent,'Proxy not ok');assert.equal(h.ids['observed-health'].className,'value err');
  assert.match(h.ids['health-read-summary'].textContent,/not a health verdict/);
});
test('unavailable sources stay unavailable without false success',async()=>{
  const h=setup(()=>undefined);await h.refresh();
  assert.deepEqual(h.lanes(),['unavailable','unavailable','unavailable']);
  assert.equal(h.ids['observed-health'].textContent,'Unavailable');assert.equal(h.main.dataset.healthState,'unavailable');
});
test('late earlier generation cannot overwrite newer evidence',async()=>{
  const data=fixture();const waits=[];let old=true;
  const h=setup(url=>old?new Promise(resolve=>waits.push(resolve)):data[url]);
  const first=h.refresh();assert.equal(waits.length,3);old=false;await h.refresh();
  waits.forEach(resolve=>resolve(undefined));const result=await first;
  assert.equal(result.stale,true);assert.deepEqual(h.lanes(),['available','available','available']);
});
