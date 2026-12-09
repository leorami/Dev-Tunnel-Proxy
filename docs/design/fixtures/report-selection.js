/* Isolated design reference. Injected read only; no endpoints or persistence. */
(function(root){
  'use strict';
  const lanes=['inspect','A','B'];
  const aliases=new Set(['health-latest.json','health-latest.md','scan-apps-latest.json']);
  function kindOf(name){
    if(/^health-.+\.json$/.test(name))return 'health-json';
    if(/^health-.+\.md$/.test(name))return 'health-md';
    if(/^scan-apps-.+\.json$/.test(name))return 'scan-apps';
    return 'other';
  }
  function allowed(name){return typeof name==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,180}$/.test(name)&&!aliases.has(name);}
  function utc(value){
    if(typeof value!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value))return null;
    const ms=Date.parse(value);if(!Number.isFinite(ms))return null;
    const iso=new Date(ms).toISOString();return iso.slice(0,19)===value.slice(0,19)?iso:null;
  }
  function observation(text){
    try{const d=JSON.parse(text);if(d&&typeof d==='object'&&!Array.isArray(d))return d;}catch{}
    return null;
  }
  function validate(name,value){
    if(!value||value.ok!==true||value.name!==name||value.kind!==kindOf(name)||typeof value.text!=='string'||value.truncated!==false)return null;
    const ms=value.fileModifiedMs??value.mtimeMs;
    if(typeof ms!=='number'||!Number.isFinite(ms)||ms<0||!Number.isFinite(new Date(ms).getTime()))return null;
    const data=observation(value.text),reported=utc(data?.generatedAt);
    // Invalid or contradictory observation time cannot establish a comparison.
    const observed=reported&&utc(value.observedAt)===reported?reported:null;
    const target=typeof data?.target==='string'&&data.target.trim()&&data.target.length<=300?data.target:null;
    const status=['ok','warn','error'].includes(data?.status)?data.status:null;
    return Object.freeze({name,kind:value.kind,text:value.text,modified:new Date(ms).toISOString(),observed,target,status});
  }
  function compare(a,b){
    if(a.phase!=='ready'||b.phase!=='ready')return {available:false,reason:'Choose two readable reports. Pending or unavailable evidence is not a comparison.'};
    const x=a.evidence,y=b.evidence;
    if(x.kind!==y.kind||!['health-json','scan-apps'].includes(x.kind))return {available:false,reason:'These reports are not like-for-like JSON observations.'};
    if(!x.observed||!y.observed||!x.target||!y.target||(x.kind==='health-json'&&(!x.status||!y.status)))return {available:false,reason:'Required observation time, target or status is missing or inconsistent.'};
    return {available:true,distinct:x.target!==y.target||x.observed!==y.observed,kind:x.kind,left:x,right:y};
  }
  function catalogView(data,page,limit=10){
    if(!Number.isSafeInteger(page)||page<1||!Number.isSafeInteger(limit)||limit<1||!data||data.ok!==true||!Array.isArray(data.items)||!Number.isSafeInteger(data.pagination?.total)||data.pagination.total<0)return {phase:'unavailable',note:'The response was not a usable report catalog.',count:'Count unavailable',items:[]};
    const total=data.pagination.total,start=(page-1)*limit,items=data.items;
    if(!Number.isSafeInteger(start)||items.length>limit||start+items.length>total||items.some(x=>!x||typeof x.name!=='string'||!x.name.length)||new Set(items.map(x=>x.name)).size!==items.length)return {phase:'unavailable',note:'The response was not a usable report catalog.',count:'Count unavailable',items:[]};
    if(page>1&&start>=total)return {phase:'out-of-range',note:'That page is outside the reported catalog.',count:'Reported total: '+total,items:[]};
    if(data.incomplete===true)return {phase:'partial',note:'Partial catalog. Some report names could not be read.',count:`${items.length} returned ${items.length===1?'entry':'entries'} on this page · ${total} reported total`,items:items.map(item=>({...item,readableName:allowed(item.name)}))};
    if(total===0&&page===1&&items.length===0)return {phase:'empty',note:'No saved reports were returned.',count:'0 reports returned',items:[]};
    if(items.length!==Math.min(limit,total-start))return {phase:'unavailable',note:'The response did not establish a complete page.',count:'Count unavailable',items:[]};
    return {phase:'ready',note:'',count:`Showing ${start+1}–${start+items.length} of ${total} reports`,items:items.map(item=>({...item,readableName:allowed(item.name)}))};
  }
  function createController({read,emit=()=>{}}){
    if(typeof read!=='function')throw new TypeError('Injected read required');
    const empty=()=>({name:null,phase:'empty',evidence:null});
    const state={inspect:empty(),A:empty(),B:empty()};const gen={inspect:0,A:0,B:0};
    const snapshot=()=>({inspect:{...state.inspect},A:{...state.A},B:{...state.B},comparison:compare(state.A,state.B)});
    const publish=()=>emit(snapshot());
    function clear(lane){if(!lanes.includes(lane))return false;gen[lane]++;state[lane]=empty();publish();return true;}
    function clearAll(){for(const lane of lanes){gen[lane]++;state[lane]=empty();}publish();}
    async function request(lane,name){
      const id=++gen[lane];state[lane]={name,phase:'pending',evidence:null};publish();
      let evidence=null;try{evidence=validate(name,await read(name));}catch{}
      if(id!==gen[lane])return 'superseded';
      state[lane]={name,phase:evidence?'ready':'unavailable',evidence};publish();return state[lane].phase;
    }
    function choose(lane,name){
      if(!lanes.includes(lane)||!allowed(name))return Promise.resolve('rejected');
      if(lane!=='inspect'){
        if(state[lane==='A'?'B':'A'].name===name)return Promise.resolve('duplicate');
        if(state[lane].name&&state[lane].name!==name)return Promise.resolve('occupied');
      }
      if(state[lane].name===name)return Promise.resolve('unchanged');
      return request(lane,name);
    }
    function retry(lane){if(!lanes.includes(lane)||!state[lane].name||state[lane].phase==='pending')return Promise.resolve('unchanged');return request(lane,state[lane].name);}
    return Object.freeze({choose,retry,clear,clearAll,snapshot});
  }
  const exports=Object.freeze({createController,catalogView,validate,compare,kindOf,utc});
  if(typeof module==='object'&&module.exports)module.exports=exports;else root.ReportSelectionReference=exports;
})(typeof globalThis==='object'?globalThis:this);
