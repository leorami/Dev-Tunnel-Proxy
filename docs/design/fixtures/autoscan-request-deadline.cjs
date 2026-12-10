/* Design-only bounded request reference for the existing Auto-Scan component.
 * No endpoint or authority change; no automatic retries. Caller supplies transport.
 */
'use strict';
function valid(value){
  return !!value&&typeof value==='object'&&!Array.isArray(value)&&
    typeof value.enabled==='boolean'&&Number.isSafeInteger(value.intervalSeconds)&&
    value.intervalSeconds>=5&&value.intervalSeconds<=300;
}
async function boundedSettingsRequest({fetch,url,method,value,deadlineMs=10000,clock=globalThis,Controller=globalThis.AbortController}){
  const controller=new Controller();
  let timer;
  try{
    // The deadline covers response headers, body and validation, not headers alone.
    const deadline=new Promise((_,reject)=>{
      timer=clock.setTimeout(()=>{
        reject(Object.assign(new Error('SETTINGS_DEADLINE'),{code:'SETTINGS_DEADLINE'}));
        controller.abort();
      },deadlineMs);
    });
    const operation=(async()=>{
      const response=await fetch(url,{method,credentials:'same-origin',cache:'no-store',redirect:'error',
        signal:controller.signal,
        headers:method==='POST'?{'Content-Type':'application/json','Accept':'application/json'}:{'Accept':'application/json'},
        ...(method==='POST'?{body:JSON.stringify(value)}:{})});
      const body=await response.json();
      if(!response.ok||!body||body.ok!==true||!valid(body.settings))throw Error('SETTINGS_UNCONFIRMED');
      return {enabled:body.settings.enabled,intervalSeconds:body.settings.intervalSeconds};
    })();
    return await Promise.race([deadline,operation]);
  }finally{clock.clearTimeout(timer);}
}
function observationPresentation(baseline,phase){
  if(!baseline)return {label:'Reported configuration',value:phase==='loading'?'Reading…':'Unavailable'};
  const prior=['preflight','saving','checking','uncertain','check-unavailable'].includes(phase);
  return {label:prior?'Previous reported configuration':'Reported configuration',
    value:(baseline.enabled?'Enabled':'Disabled')+' · '+baseline.intervalSeconds+' s'};
}
module.exports={boundedSettingsRequest,observationPresentation};
