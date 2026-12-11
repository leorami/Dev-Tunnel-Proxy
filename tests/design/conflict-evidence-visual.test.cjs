/* Run: node --test tests/design/conflict-evidence-visual.test.cjs
 * Exercises the actual Status renderer with an inert, network-free DOM.
 */
'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../../status/status.html'),'utf8');
const start=source.indexOf('      function showConflictManagement(routes)');
const end=source.indexOf('      async function resolveConflict',start);
assert(start>=0&&end>start,'actual renderer and parser required');
class Element {
  constructor(tag='div'){
    this.tagName=tag;this.children=[];this.className='';this._text='';
    this.classList={
      add:x=>{if(!this.className.split(' ').includes(x))this.className+=' '+x},
      remove:x=>{this.className=this.className.split(' ').filter(y=>y!==x).join(' ')},
      contains:x=>this.className.split(' ').includes(x)
    };
  }
  set textContent(x){this._text=String(x);this.children=[]}
  get textContent(){return this._text+this.children.map(x=>x.textContent).join('')}
  appendChild(x){this.children.push(x);return x}
}
function setup(){
  const ids=Object.fromEntries(['conflictCard','conflicts','conflictSummary','conflictAckBtn','conflictFixBtn','aiDrawer','aiQuery','aiAskBtn'].map(x=>[x,new Element()]));
  let toast='',asked=0;
  ids.aiAskBtn.click=()=>asked++;
  const doc={getElementById:id=>ids[id],createElement:tag=>new Element(tag),body:new Element()};
  const render=new Function('document','window','setTimeout',source.slice(start,end)+'return showConflictManagement;')(doc,{DTP:{showToast:x=>toast=x}},fn=>fn());
  const find=(e,cls)=>[...(e.classList.contains(cls)?[e]:[]),...e.children.flatMap(x=>find(x,cls))];
  return {ids,render,rows:()=>find(ids.conflicts,'conflict-evidence-config'),toast:()=>toast,asked:()=>asked};
}
const warning='Route /studio/: NEW CONFLICT - apps/studio.conf wins (first config) over overrides/studio.conf';
const sample={nginxConflicts:{totalConflicts:1},nginxWarnings:[warning]};
test('exact reported path and selection, no inferred health',()=>{
  const h=setup();h.render(sample);const rows=h.rows();
  assert.equal(rows.length,2);assert(rows[0].classList.contains('is-reported-selection'));assert(!rows[1].classList.contains('is-reported-selection'));
  assert.equal(rows[0].textContent,'Reported selectionapps/studio.conf');assert.equal(rows[1].textContent,'Other reported configurationoverrides/studio.conf');
  assert.match(h.ids.conflicts.textContent,/Reported path: \/studio\//);assert.match(h.ids.conflicts.textContent,/not live routing authority/);
});
test('repeat render does not duplicate evidence',()=>{const h=setup();h.render(sample);h.render(sample);assert.equal(h.rows().length,2)});
test('partial and unknown counts remain explicit',()=>{const h=setup();h.render({nginxWarnings:[warning,'invalid']});assert.match(h.ids.conflictSummary.textContent,/count unavailable/);assert.match(h.ids.conflictSummary.textContent,/Some details unavailable/);assert.equal(h.rows().length,2)});
test('duplicate route ambiguity is not visualized',()=>{const h=setup();h.render({nginxConflicts:{totalConflicts:2},nginxWarnings:[warning,warning]});assert.equal(h.rows().length,0);assert.match(h.ids.conflictSummary.textContent,/Some details unavailable/)});
test('malformed filename is rejected',()=>{const h=setup();h.render({nginxWarnings:['Route /studio/: NEW CONFLICT - <img>.conf wins (first config) over other.conf']});assert.equal(h.rows().length,0)});
test('existing dismissal and fixed assistance request preserved',()=>{const h=setup();h.render(sample);h.ids.conflictAckBtn.onclick();assert(h.ids.conflictCard.classList.contains('hidden'));assert.match(h.toast(),/dismissed/);h.ids.conflictFixBtn.onclick();assert.equal(h.asked(),1);assert.match(h.ids.aiQuery.value,/without making any changes/)});
test('empty report hides card',()=>{const h=setup();h.render({nginxWarnings:[]});assert(h.ids.conflictCard.classList.contains('hidden'))});
test('visual associations retain text roles and forced-color fallback',()=>{assert.match(source,/\.conflict-evidence-role/);assert.match(source,/@media \(forced-colors:active\)\{#conflicts \.conflict-evidence-path::before/);assert.match(source,/border-inline-start:3px solid CanvasText/)});
