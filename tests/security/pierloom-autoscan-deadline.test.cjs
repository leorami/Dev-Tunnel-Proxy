/* Exact monitoring component in a deterministic isolated DOM/transport adapter.
 * No owner service, real timers, settings writes or network access.
 */
'use strict';
async function run(source) {
 const results=[],assert=(c,m='assertion failed')=>{if(!c)throw Error(m)};
 const test=async(name,fn)=>{try{await fn();results.push({name,pass:true})}catch(e){results.push({name,pass:false,error:String(e)})}};
 const flush=async()=>{for(let i=0;i<40;i++)await Promise.resolve()};
 const deferred=()=>{let resolve,reject;const promise=new Promise((r,j)=>{resolve=r;reject=j});return {promise,resolve,reject}};
 const value=(intervalSeconds=30,enabled=true)=>({enabled,intervalSeconds});
 const response=(settings=value(),ok=true)=>({ok,json:async()=>({ok,settings})});
 function fixture(queue){
  const nodes=new Map(),timers=new Map(),calls=[],aborts=[];let serial=0;
  function node(id){
   if(!nodes.has(id))nodes.set(id,{id,value:'',checked:false,disabled:false,hidden:false,textContent:'',dataset:{},listeners:{},attrs:{},setAttribute(k,v){this.attrs[k]=v},addEventListener(k,fn){this.listeners[k]=fn}});
   return nodes.get(id);
  }
  const root={getElementById:node,innerHTML:''};
  class Host{attachShadow(){this.shadowRoot=root;return root}}
  class Controller{constructor(){this.signal={aborted:false};}abort(){this.signal.aborted=true;aborts.push(this.signal);}}
  class LocalURL{constructor(path,origin){this.pathname=path;this.origin=origin}}
  const win={HTMLElement:Host,location:{origin:'https://fixture.invalid'},AbortController:Controller,setTimeout(fn,ms){timers.set(++serial,{fn,ms});return serial;},clearTimeout(id){timers.delete(id)},fetch(url,options){
   calls.push({url,options});const entry=queue.shift();if(!entry)throw Error('unexpected transport');return typeof entry==='function'?entry():Promise.resolve(entry);
  }};
  new Function('window','URL',source)(win,LocalURL);
  win.DevProxyMonitoringSettings.mount(new Host(),{endpoint:'/devproxy/api/settings/auto-scan'});
  return {node,calls,aborts,timers,fire(){assert(timers.size===1,'one complete-request deadline expected');[...timers.values()][0].fn();},state(){return node('autoScanState').textContent;},async edit(n){node('autoScanInterval').value=String(n);node('autoScanInterval').listeners.input();await flush()},async click(id){node(id).listeners.click({preventDefault(){}});await flush()},posts(){return calls.filter(c=>c.options.method==='POST')}};
 }
 const open=async(queue)=>{const f=fixture(queue);await flush();return f};
 await test('successful initial read releases deadline and keeps runtime unverified',async()=>{const f=await open([response()]);assert(f.state()==='Configuration reported');assert(f.timers.size===0);assert(f.node('autoScanInterval').value==='30');assert(f.posts().length===0)});
 await test('stalled initial headers recover without a write',async()=>{const d=deferred(),f=await open([()=>d.promise,response(value(60))]);f.fire();await flush();assert(f.state()==='Configuration unavailable');assert(!f.node('autoScanRead').hidden);assert(f.node('autoScanInterval').disabled);await f.click('autoScanRead');assert(f.node('autoScanInterval').value==='60');d.resolve(response(value(90)));await flush();assert(f.node('autoScanInterval').value==='60');assert(f.posts().length===0)});
 await test('stalled initial body reaches the same deadline',async()=>{const d=deferred(),f=await open([{ok:true,json:()=>d.promise}]);f.fire();await flush();assert(f.state()==='Configuration unavailable');assert(f.aborts.length===1&&f.timers.size===0);d.resolve({ok:true,settings:value(90)});await flush();assert(f.state()==='Configuration unavailable')});
 await test('preflight timeout retains draft and cannot send POST',async()=>{const d=deferred(),f=await open([response(),()=>d.promise,response(value(35))]);await f.edit(45);await f.click('autoScanSave');f.fire();await flush();assert(f.state()==='Configuration check unavailable');assert(f.posts().length===0);assert(f.node('autoScanInterval').value==='45');assert(f.node('autoScanReportedLabel').textContent==='Previous reported configuration');await f.click('autoScanRead');assert(f.node('autoScanInterval').value==='45'&&!f.node('autoScanSave').disabled);d.resolve(response(value(30)));await flush();assert(f.posts().length===0&&f.node('autoScanReported').textContent.includes('35'))});
 await test('POST body timeout is uncertain and late acknowledgement cannot overwrite a newer read',async()=>{const d=deferred(),f=await open([response(),response(),{ok:true,json:()=>d.promise},response(value(40))]);await f.edit(45);await f.click('autoScanSave');assert(f.posts().length===1);f.fire();await flush();assert(f.state()==='Save outcome uncertain');assert(f.node('autoScanInterval').value==='45');assert(f.node('autoScanReportedLabel').textContent==='Previous reported configuration');assert(f.node('autoScanEditLegend').textContent==='Your retained draft');await f.click('autoScanRead');assert(f.node('autoScanReported').textContent.includes('40'));d.resolve({ok:true,settings:value(45)});await flush();assert(f.posts().length===1&&f.node('autoScanReported').textContent.includes('40'))});
 await test('repeated recovery deadline retains uncertain receipt and draft',async()=>{const a=deferred(),b=deferred(),f=await open([response(),response(),()=>a.promise,()=>b.promise]);await f.edit(45);await f.click('autoScanSave');f.fire();await flush();await f.click('autoScanRead');f.fire();await flush();assert(f.state()==='Save outcome uncertain'&&f.node('autoScanInterval').value==='45');assert(!f.node('autoScanRead').hidden&&f.posts().length===1);a.reject(Error('late'));b.reject(Error('late'));await flush();assert(f.state()==='Save outcome uncertain')});
 await test('matching re-read does not replay or imply confirmed save',async()=>{const d=deferred(),f=await open([response(),response(),()=>d.promise,response(value(45))]);await f.edit(45);await f.click('autoScanSave');f.fire();await flush();await f.click('autoScanRead');assert(f.state()==='Configuration reported');assert(f.node('autoScanDetail').textContent.includes('earlier save outcome'));assert(f.node('autoScanSave').disabled&&f.posts().length===1)});
 await test('successful save preserves exact request policy and restart requirement',async()=>{const f=await open([response(),response(),response(value(45))]);await f.edit(45);await f.click('autoScanSave');assert(f.state()==='Saved · restart required');const o=f.posts()[0].options;assert(o.credentials==='same-origin'&&o.cache==='no-store'&&o.redirect==='error'&&o.body===JSON.stringify(value(45)));assert(f.timers.size===0&&f.posts().length===1)});
 await test('malformed response clears deadline and leaves no editable baseline',async()=>{const f=await open([response(value(999))]);assert(f.state()==='Configuration unavailable'&&f.node('autoScanSave').disabled&&f.timers.size===0)});
 return {results,passed:results.filter(x=>x.pass).length,failed:results.filter(x=>!x.pass).length,actualNetwork:0};
}
module.exports={run};
if(require.main===module){
 const fs=require('node:fs'),path=require('node:path'),test=require('node:test'),assert=require('node:assert/strict');
 const source=fs.readFileSync(path.join(__dirname,'../../status/monitoring-settings.js'),'utf8');
 test('Auto-Scan complete request deadline and explicit recovery',async t=>{
  const r=await run(source);
  for(const x of r.results)await t.test(x.name,()=>assert.equal(x.pass,true,x.error));
 });
}
