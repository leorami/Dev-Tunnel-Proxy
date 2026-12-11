/* Run: node --test tests/design/report-comparison-visual.test.cjs */
'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../../status/reports.html'),'utf8');
const start=source.indexOf('      function kindOf(name)');
const end=source.indexOf('      function readableReportName(',start);
assert(start>=0&&end>start);
class Element{
  constructor(tag){this.tag=tag;this.children=[];this.attrs={};this.className='';this._text=''}
  set textContent(v){this._text=String(v);this.children=[]}
  get textContent(){return this._text+this.children.map(c=>c.textContent).join('')}
  appendChild(c){this.children.push(c);return c}
  replaceChildren(){this.children=[];this._text=''}
  setAttribute(k,v){this.attrs[k]=String(v)}
}
function setup(){
  const root=new Element('div'),panel=new Element('section');
  panel.querySelector=()=>root;
  const document={getElementById:()=>panel,createElement:t=>new Element(t),createElementNS:(n,t)=>new Element(t)};
  const api=new Function('document',source.slice(start,end)+'return {compareClient,paintComparison};')(document);
  const find=(el,cls)=>[...(el.className===cls?[el]:[]),...el.children.flatMap(c=>find(c,cls))];
  return {...api,panel,root,find:cls=>find(root,cls)};
}
function report(target,time,status='ok',kind='health'){
  return {name:kind+'-sample.json',observedAt:time,text:JSON.stringify({target,generatedAt:time,status})};
}
const a='2026-12-10T12:00:00Z',b='2026-12-10T13:00:00Z';
const names=['health-a.json','health-b.json'];
test('same target and different clock are separate context facts',()=>{
  const h=setup(),r=h.compareClient(report('local',a),report('local',b,'warn'));h.paintComparison(r,names);
  assert.deepEqual(h.find('comparison-context-value').map(x=>x.textContent),['Same','Different']);
  assert.deepEqual(h.find('comparison-status').map(x=>x.attrs['data-reported-status']),['ok','warn']);
  assert.match(h.root.textContent,/do not establish a live health change/);
});
test('different target and same clock are separate context facts',()=>{
  const h=setup();h.paintComparison(h.compareClient(report('local',a),report('shared',a,'error')),names);
  assert.deepEqual(h.find('comparison-context-value').map(x=>x.textContent),['Different','Same']);
  assert.equal(h.find('comparison-status')[1].attrs['data-reported-status'],'error');
});
test('incompatible or invalid receipts cannot acquire visual context',()=>{
  const h=setup();h.paintComparison(h.compareClient(report('local',a),report('local',b,'ok','scan-apps')),names);
  assert.equal(h.panel.attrs['data-report-comparison'],'unavailable');assert.equal(h.find('comparison-context').length,0);
  const bad=report('local',b);bad.observedAt=a;
  h.paintComparison(h.compareClient(report('local',a),bad),names);assert.equal(h.find('comparison-context').length,0);
});
test('scan reports do not gain a status badge',()=>{
  const h=setup();h.paintComparison(h.compareClient(report('local',a,'ok','scan-apps'),report('local',b,'ok','scan-apps')),['scan-apps-a.json','scan-apps-b.json']);
  assert.equal(h.find('comparison-status').length,0);assert.equal(h.find('comparison-context-value').length,2);
});
test('exact literal labels preserved and decorative icons excluded from accessibility',()=>{
  const h=setup(),target='<img src=x onerror=alert(1)>';
  h.paintComparison(h.compareClient(report(target,a),report(target,b)),['<literal>',names[1]]);
  assert(h.root.textContent.includes(target));assert(h.root.textContent.includes('<literal>'));
  assert.equal(h.find('comparison-context-icon').length,4);
  assert(h.find('comparison-context-icon').every(x=>x.attrs['aria-hidden']==='true'&&x.children[0].attrs.focusable==='false'));
});
test('repaint and deselection remove stale evidence',()=>{
  const h=setup(),r=h.compareClient(report('local',a),report('local',a));h.paintComparison(r,names);h.paintComparison(r,names);
  assert.equal(h.find('comparison-context').length,1);assert.deepEqual(h.find('comparison-context-value').map(x=>x.textContent),['Same','Same']);
  h.paintComparison(null,[]);assert.equal(h.find('comparison-context').length,0);assert.equal(h.find('comparison-status').length,0);
});
test('missing flags do not become same and unrecognized status is not colored',()=>{
  const h=setup();h.paintComparison({available:true,pairs:[],status:{left:'unknown',right:'unknown'}},names);
  assert.deepEqual(h.find('comparison-context-value').map(x=>x.textContent),['Unknown','Unknown']);
  assert(h.find('comparison-status').every(x=>!x.attrs['data-reported-status']));
});
