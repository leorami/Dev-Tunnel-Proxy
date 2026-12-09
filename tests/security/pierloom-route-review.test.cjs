'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '../../dashboard/public/index.html'), 'utf8');
const region = html.slice(html.indexOf('// Route creator'), html.indexOf('// Check Route —'));
function fixture() {
  const fields = new Map(), calls = [], pending = [], shared = [];
  const doc = {listeners:{}, addEventListener(type,fn){this.listeners[type]=fn;}};
  const header = {tagName:'HEADER',inert:false}, content = {tagName:'DIV',inert:true};
  const get = id => {
    if (!fields.has(id)) fields.set(id, {
      value: '', checked: id === 'routeInstall' && /<input[^>]*id="routeInstall"[^>]*\bchecked\b/.test(html),
      disabled: new RegExp('<(?:input|button)[^>]*id="' + id + '"[^>]*\\bdisabled\\b').test(html),
      textContent: '', listeners: {}, classList: {add(){}, remove(){}},
      focus(){doc.activeElement=this;}, isConnected:true, getClientRects(){return [1];},
      addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
      emit(type) { for (const fn of this.listeners[type] || []) fn({target:this}); }
    });
    return fields.get(id);
  };
  const modal=get('routeModal');
  modal.contains=el=>el!==get('openRouteModal') && [...fields.values()].includes(el);
  modal.querySelectorAll=()=>[get('closeRouteModal'),get('routeName'),get('btnPreviewRoute')];
  doc.body={children:[header,content,modal]}; doc.activeElement=get('openRouteModal'); doc.getElementById=get;
  get('routeName').value = 'sample';
  get('routeBase').value = '/sample/';
  get('routeUpstream').value = 'http://web:3000';
  const collector = html.slice(html.indexOf('function collectRoutePayload('), html.indexOf('function showRouteResult('));
  vm.runInNewContext(collector + region, {
    document:doc,
    post(endpoint,payload){calls.push({endpoint,payload}); return new Promise((resolve,reject)=>pending.push({resolve,reject}));},
    showError(){shared.push('error');}, showLoading(){shared.push('loading');}, showRouteResult(){shared.push('result');}, setRouteDownload(){}, applyPreset(){get('routeName').value='preset';}
  });
  return {get,calls,pending,shared,doc,header,content,preview:()=>get('btnPreviewRoute').onclick(),install:()=>get('btnCreateRoute').onclick()};
}
const previewResponse = {ok:true,installed:null,basePath:'/sample/',upstream:'http://web:3000',config:'fixture config'};
test('first visit is preview-only and even scripted install cannot post', async () => {
  const f=fixture();
  assert.equal(f.get('routeInstall').checked,false);
  assert.equal(f.get('routeInstall').disabled,true);
  assert.equal(f.get('btnCreateRoute').disabled,true);
  await f.install();
  assert.equal(f.calls.length,0);
});
test('review requires explicit opt-in and one exact draft, then consumes it', async () => {
  const f=fixture(); const p=f.preview();
  assert.equal(f.calls[0].payload.options.install,false);
  f.pending[0].resolve(previewResponse); await p;
  assert.equal(f.get('routeInstall').disabled,false);
  assert.equal(f.get('btnCreateRoute').disabled,true);
  f.get('routeInstall').checked=true; f.get('routeInstall').emit('change');
  assert.equal(f.get('btnCreateRoute').disabled,false);
  const install=f.install();
  assert.equal(f.calls[1].payload.options.install,true);
  await f.install(); assert.equal(f.calls.length,2);
  f.pending[1].resolve({ok:true,installed:'sample.conf',config:'fixture config'}); await install;
  await f.install(); assert.equal(f.calls.length,2);
});
test('changed fields invalidate consent and a stale preview never restores it', async () => {
  const f=fixture(); const p=f.preview();
  f.get('routeBase').value='/changed/'; f.get('routeBase').emit('input');
  f.pending[0].resolve(previewResponse); await p;
  assert.equal(f.get('routeInstall').disabled,true);
  f.get('routeInstall').checked=true; await f.install();
  assert.equal(f.calls.length,1);
});
test('a scripted field change without an input event cannot reuse the review', async () => {
  const f=fixture(); const p=f.preview(); f.pending[0].resolve(previewResponse); await p;
  f.get('routeInstall').checked=true; f.get('routeInstall').emit('change');
  f.get('routeUpstream').value='http://other:3000';
  await f.install(); assert.equal(f.calls.length,1);
});
test('failed and unexpected preview results do not authorize install', async () => {
  for (const result of [{ok:false,installed:null,config:'x'},{ok:true,installed:'unexpected.conf',config:'x'},{ok:true,installed:null,config:''}]) {
    const f=fixture(); const p=f.preview(); f.pending[0].resolve(result); await p;
    f.get('routeInstall').checked=true; await f.install(); assert.equal(f.calls.length,1);
  }
});
test('ambiguous install result consumes review and cannot automatically retry', async () => {
  const f=fixture(); const p=f.preview(); f.pending[0].resolve(previewResponse); await p;
  f.get('routeInstall').checked=true; f.get('routeInstall').emit('change');
  const i=f.install(); f.pending[1].reject(new Error('network')); await i;
  f.get('routeInstall').checked=true; await f.install(); assert.equal(f.calls.length,2);
});
test('all form fields and options are bound to the review; preset and close consume it', async () => {
  for (const id of ['routeName','routeBase','routeUpstream','routeRedirect','routeWebsockets','routePrefixHeader']) {
    const f=fixture(); const p=f.preview(); f.pending[0].resolve(previewResponse); await p;
    f.get('routeInstall').checked=true; f.get('routeInstall').emit('change');
    if (id === 'routeName' || id === 'routeBase' || id === 'routeUpstream') f.get(id).value += 'x';
    else f.get(id).checked = !f.get(id).checked;
    await f.install(); assert.equal(f.calls.length,1);
  }
  for (const id of ['btnApplyPreset','closeRouteModal']) {
    const f=fixture(); const p=f.preview(); f.pending[0].resolve(previewResponse); await p;
    f.get('routeInstall').checked=true; f.get('routeInstall').emit('change');
    if (id === 'btnApplyPreset') f.get(id).onclick();
    else f.get(id).emit('click');
    assert.equal(f.get('routeInstall').checked,false);
    await f.install(); assert.equal(f.calls.length,1);
  }
});
test('unknown installation outcome blocks even a subsequent successful preview in the same page', async () => {
  const f=fixture(); const p=f.preview(); f.pending[0].resolve(previewResponse); await p;
  f.get('routeInstall').checked=true; f.get('routeInstall').emit('change');
  const i=f.install(); f.pending[1].resolve({ok:true,installed:null}); await i;
  const next=f.preview(); f.pending[2].resolve(previewResponse); await next;
  assert.equal(f.get('routeInstall').disabled,true);
  f.get('routeInstall').checked=true; await f.install(); assert.equal(f.calls.length,3);
});

test('a non-installing preview is owned by the current modal draft, not shared tool results', async () => {
  const f=fixture();
  f.shared.push('unrelated tool result');
  const p=f.preview();
  assert.deepEqual(f.shared,['unrelated tool result']);
  f.pending[0].resolve(previewResponse); await p;
  assert.deepEqual(f.shared,['unrelated tool result']);
  assert.match(f.get('routePreviewText').textContent,/fixture config/);
  assert.equal(f.get('routePreviewEvidence').hidden,false);
  f.get('routeBase').value='/changed/'; f.get('routeBase').emit('input');
  assert.equal(f.get('routePreviewEvidence').hidden,true);
  assert.equal(f.get('routePreviewText').textContent,'');
  assert.deepEqual(f.shared,['unrelated tool result']);
});
test('close or late response cannot resurrect preview evidence; failure stays in the modal', async () => {
  const f=fixture(); const pending=f.preview();
  f.get('closeRouteModal').emit('click');
  f.pending[0].resolve(previewResponse); await pending;
  assert.equal(f.get('routePreviewEvidence').hidden,true);
  assert.equal(f.get('routePreviewText').textContent,'');
  assert.deepEqual(f.shared,[]);
  const failed=f.preview(); f.pending[1].reject(new Error('synthetic network')); await failed;
  assert.match(f.get('routeReviewMessage').textContent,/Review unavailable/);
  assert.equal(f.get('routePreviewEvidence').hidden,true);
  assert.deepEqual(f.shared,[]);
});

test('modal owns focus, traps Tab and restores prior inert state on Escape', () => {
  const f=fixture();
  f.get('openRouteModal').emit('click');
  assert.equal(f.doc.activeElement,f.get('routeName'));
  assert.equal(f.header.inert,true);
  assert.equal(f.content.inert,true);
  const key=(key,shiftKey=false)=>f.doc.listeners.keydown({key,shiftKey,preventDefault(){}});
  f.get('closeRouteModal').focus(); key('Tab',true);
  assert.equal(f.doc.activeElement,f.get('btnPreviewRoute'));
  key('Tab');
  assert.equal(f.doc.activeElement,f.get('closeRouteModal'));
  key('Escape');
  assert.equal(f.doc.activeElement,f.get('openRouteModal'));
  assert.equal(f.header.inert,false);
  assert.equal(f.content.inert,true);
});
