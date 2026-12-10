/* Design-only acceptance. No actual network, storage, or service actions.
 * node docs/design/fixtures/autoscan-request-deadline.test.cjs status/monitoring-settings.v231-6074746ce7cb.js
 */
'use strict';
const {boundedSettingsRequest,observationPresentation}=require('./autoscan-request-deadline.cjs');
async function run(source){
 const results=[];
 const assert=(c,msg='assertion failed')=>{if(!c)throw Error(msg);};
 const test=async(name,fn)=>{try{await fn();results.push({name,pass:true});}catch(e){results.push({name,pass:false,error:String(e)});}};
 const tick=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
 const deferred=()=>{let resolve,reject;const promise=new Promise((r,j)=>{resolve=r;reject=j});return {promise,resolve,reject};};
 const settings={enabled:true,intervalSeconds:15};
 const ok=()=>({ok:true,json:async()=>({ok:true,settings})});
 function setup(fetch,method='GET',value){
  let pending=null,clears=0,aborts=0,calls=0,options;
  const clock={setTimeout(fn){pending=fn;return 1;},clearTimeout(){clears++;pending=null;}};
  class Controller{constructor(){this.signal={aborted:false};}abort(){this.signal.aborted=true;aborts++;}}
  const promise=boundedSettingsRequest({fetch:(url,opts)=>{calls++;options=opts;return fetch(url,opts);},url:'/settings/auto-scan',method,value,clock,Controller});
  const outcome=promise.then(value=>({value}),error=>({error:error.code||error.message}));
  return {outcome,fire:()=>pending?.(),state:()=>({clears,aborts,calls,options,pending:!!pending})};
 }
 await test('successful validated read settles and clears timer',async()=>{const x=setup(async()=>ok());assert((await x.outcome).value.intervalSeconds===15);assert(x.state().clears===1&&!x.state().pending&&!x.state().aborts);});
 await test('stalled headers reach deadline and abort once',async()=>{const x=setup(()=>deferred().promise);x.fire();assert((await x.outcome).error==='SETTINGS_DEADLINE');assert(x.state().aborts===1&&x.state().calls===1);});
 await test('stalled body reaches same complete deadline',async()=>{const d=deferred(),x=setup(async()=>({ok:true,json:()=>d.promise}));await tick();x.fire();assert((await x.outcome).error==='SETTINGS_DEADLINE');d.resolve({ok:true,settings});await tick();assert(x.state().calls===1&&!x.state().pending);});
 await test('transport rejection clears timer',async()=>{const x=setup(async()=>{throw Error('transport');});assert((await x.outcome).error==='transport');assert(x.state().clears===1);});
 await test('invalid body remains unconfirmed',async()=>{const x=setup(async()=>({ok:true,json:async()=>({ok:true,settings:{enabled:true,intervalSeconds:999}})}));assert((await x.outcome).error==='SETTINGS_UNCONFIRMED');});
 await test('denied response remains unconfirmed',async()=>{const x=setup(async()=>({ok:false,json:async()=>({ok:true,settings})}));assert((await x.outcome).error==='SETTINGS_UNCONFIRMED');});
 await test('one POST, unchanged auth and exact reviewed value',async()=>{const x=setup(()=>deferred().promise,'POST',settings);x.fire();assert((await x.outcome).error==='SETTINGS_DEADLINE');const s=x.state();assert(s.calls===1&&s.options.credentials==='same-origin'&&s.options.redirect==='error'&&s.options.cache==='no-store'&&s.options.signal.aborted&&s.options.body===JSON.stringify(settings));});
 await test('late rejected body handled after timeout',async()=>{const d=deferred(),x=setup(async()=>({ok:true,json:()=>d.promise}));await tick();x.fire();await x.outcome;d.reject(Error('late body'));await tick();assert(x.state().calls===1);});
 await test('previous evidence is labelled in every unsettled phase',()=>{for(const p of ['preflight','saving','checking','uncertain','check-unavailable'])assert(observationPresentation(settings,p).label==='Previous reported configuration');});
 await test('cold unavailable never implies disabled or default',()=>{assert(observationPresentation(null,'unavailable').value==='Unavailable');assert(observationPresentation(null,'loading').value==='Reading…');});
 await test('settled observation keeps current report label without running-state claim',()=>{assert(observationPresentation(settings,'ready').label==='Reported configuration');});
 const start=source.indexOf('    async function request(method,value){'),end=source.indexOf('    async function load(',start);
 if(start<0||end<0)throw Error('Legacy source seam changed');
 const actual=source.slice(start,end);
 let legacy=[];
 for(const seam of ['headers','body']){
  const d=deferred();let calls=0,settled=false,options;
  const fn=new Function('global','url','valid',actual+'\nreturn request;')({fetch:(_url,opts)=>{calls++;options=opts;return seam==='headers'?d.promise:Promise.resolve({ok:true,json:()=>d.promise});}},'/settings/auto-scan',()=>true);
  const pending=fn('GET').then(()=>settled=true,()=>settled=true);
  await tick();
  legacy.push({seam,settledWhileStalled:settled,abortSignal:!!options.signal,calls,deadlineImplemented:/setTimeout|AbortSignal\.timeout|Promise\.race/.test(actual)});
  d.resolve(seam==='headers'?ok():{ok:true,settings});await pending;
 }
 return {results,passed:results.filter(r=>r.pass).length,failed:results.filter(r=>!r.pass).length,legacy,actualNetwork:0};
}
module.exports={run};
if(require.main===module){const fs=require('node:fs');run(fs.readFileSync(process.argv[2]||'status/monitoring-settings.v231-6074746ce7cb.js','utf8')).then(r=>{console.log(JSON.stringify(r,null,2));process.exitCode=r.failed?1:0;}).catch(e=>{console.error(e);process.exitCode=2;});}
