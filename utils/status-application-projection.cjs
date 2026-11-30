'use strict';
/**
 * Pure presentation projection of the same route report consumed by Status.
 * No file access, network, owner state, route removal, or health inference.
 * Raw route evidence remains in the original report. No configuration text,
 * source paths, upstream URLs or arbitrary target payloads in this projection.
 *
 * The live read-only inventory measured for this assignment was 28 routes.
 * PROCESS_ROUTE_LIMIT is headroom over that size. Above it, the result is an
 * explicit partial projection, not a discarded inventory.
 */
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype;
const get=(x,k)=>plain(x)&&Object.hasOwn(x,k)?x[k]:undefined;
const key=r=>r==='/'?r:r.replace(/\/$/,'');
const parts=r=>key(r).split('/').filter(Boolean);
const childOf=(r,p)=>p!=='/'&&key(r).startsWith(key(p)+'/');
const PROCESS_ROUTE_LIMIT=512;
const STALE_AFTER_MS=15*60*1000;
const KNOWN_TARGETS=['localhost','local-proxy','ngrok'];
const source=(meta,r)=>{
 const s=get(get(meta,r),'sourceFile');
 return typeof s==='string'&&s.length<=1024&&s.trim()&&s!=='unknown.conf'?s:null;
};
const TECH_ROOT=new Set(['.well-known','_next','static','sockjs-node','node_modules','@vite','@fs','.storybook']);
const TECH_EXACT=new Set(['/favicon.ico','/asset-manifest.json','/health.json','/routes.json','/status.json']);
const isTechnical=r=>{
 const p=parts(r);
 return TECH_ROOT.has(p[0])||TECH_EXACT.has(key(r))||
  (p.length>=2&&(p.at(-1)==='mcp'||p.includes('_next')||p.includes('.well-known')));
};
function displayName(route){
 if(route==='/')return 'Root application';
 return parts(route).map(seg=>seg.replace(/-/g,' ')).join(' / ');
}
function readings(report,r){
 const out={};
 for(const target of KNOWN_TARGETS){
  const code=get(get(get(report.summary,target),r),'status');
  if(Number.isSafeInteger(code)&&code>=100&&code<=599)out[target]=code;
 }
 return Object.freeze(out);
}
function signalsFor(report,route){
 const out={};
 if(!plain(report.summary))return Object.freeze(out);
 for(const target of KNOWN_TARGETS){
  const table=get(report.summary,target);
  if(!plain(table))continue;
  const row=get(table,route);
  if(!plain(row)){out[target]=Object.freeze({kind:'unmeasured'});continue;}
  const code=get(row,'status');
  if(Number.isSafeInteger(code)&&code>=100&&code<=599)out[target]=Object.freeze({kind:'http',status:code});
  else if(typeof get(row,'error')==='string'&&get(row,'error'))out[target]=Object.freeze({kind:'transport_error'});
  else out[target]=Object.freeze({kind:'unmeasured'});
 }
 return Object.freeze(out);
}
function dispositionOf(signals){
 const own=Object.values(signals||{});
 const http=own.some(s=>s.kind==='http');
 const transport=own.some(s=>s.kind==='transport_error');
 if(http&&transport)return 'mixed';
 if(transport)return 'transport';
 if(!http)return 'unmeasured';
 return 'http';
}
function attentionOf(signals,details){
 const own=Object.values(signals);
 if(own.some(s=>s.kind==='http'&&s.status>=500))return 'failing';
 const auxiliary=details.flatMap(d=>Object.values(d.signals||{}).map(s=>({route:d.route,...s})));
 if(auxiliary.some(s=>s.kind==='http'&&s.status>=500))return 'warning';
 if(auxiliary.some(s=>s.kind==='http'&&s.status>=400&&/(^|\/)mcp$/.test(key(s.route))))return 'warning';
 const http=own.some(s=>s.kind==='http');
 const transport=own.some(s=>s.kind==='transport_error');
 // A successful reading on one target does not erase a transport failure on another.
 if(http&&transport)return 'mixed';
 if(!http)return 'unknown';
 // A required MCP child that cannot be reached is an integration warning.
 // It is not an application outage, and a 2xx on the primary does not hide it.
 if(auxiliary.some(s=>s.kind==='transport_error'&&/(^|\/)mcp$/.test(key(s.route))))return 'warning';
 if(own.some(s=>s.kind==='http'&&s.status>=400))return 'reported';
 return 'ok-reported';
}
function openPathFor(route){
 if(typeof route!=='string'||route.length<1||route.length>512)return null;
 if(route[0]!=='/'||route[1]==='/')return null;
 if(/[\\\x00-\x1f\x7f\s%?#:]/.test(route))return null;
 if(route.includes('//'))return null;
 if(route.split('/').some(part=>part==='.'||part==='..'))return null;
 return route;
}
function findRoute(report,route){
 if(!plain(report)||!plain(report.metadata)||typeof route!=='string'||!Object.hasOwn(report.metadata,route))return null;
 const ordered=Object.keys(report.metadata).sort();
 return Object.freeze({route,readings:readings(report,route),signals:signalsFor(report,route),placement:ordered.indexOf(route)<PROCESS_ROUTE_LIMIT?'grouped':'not-grouped'});
}
function freshnessOf(report,now){
 const raw=get(report,'generatedAt');
 if(typeof raw!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(raw))return {generatedAt:null,freshness:'unknown'};
 const ms=Date.parse(raw);
 if(!Number.isFinite(ms)||!Number.isSafeInteger(now)||ms>now)return {generatedAt:null,freshness:'unknown'};
 const iso=new Date(ms).toISOString();
 if(iso.slice(0,19)!==raw.slice(0,19))return {generatedAt:null,freshness:'unknown'};
 return {generatedAt:iso,freshness:now-ms>STALE_AFTER_MS?'stale':'fresh'};
}
function projectApplicationCards(report,now=Date.now()){
 if(!plain(report)||!plain(report.metadata)||!plain(report.summary))return {ok:false,code:'ROUTE_REPORT_UNAVAILABLE'};
 const meta=report.metadata;
 const all=Object.keys(meta).sort();
 if(all.some(r=>typeof r!=='string'||!r.length||r.length>512||/[\x00-\x1f\x7f]/.test(r)))
  return {ok:false,code:'ROUTE_REPORT_UNSUPPORTED'};
 const omitted=all.length>PROCESS_ROUTE_LIMIT?all.length-PROCESS_ROUTE_LIMIT:0;
 const routes=omitted?all.slice(0,PROCESS_ROUTE_LIMIT):all;
 const rest=omitted?all.slice(PROCESS_ROUTE_LIMIT):[];
 const ordinary=routes.filter(r=>r.startsWith('/')&&!isTechnical(r));
 const sameOwner=(r,p)=>source(meta,r)!==null&&source(meta,r)===source(meta,p);
 const roots=ordinary.filter(r=>!ordinary.some(p=>p!==r&&childOf(r,p)&&sameOwner(r,p)));
 const cards=roots.map(route=>({route,name:displayName(route),primaryReadings:readings(report,route),signals:signalsFor(report,route),details:[]}));
 const infrastructure=[];
 for(const route of routes){
  if(roots.includes(route))continue;
  const signals=signalsFor(report,route);
  const item={route,readings:readings(report,route),signals,disposition:dispositionOf(signals)};
  // Prefer an explicit route hierarchy with the exact same source.
  let owners=cards.filter(c=>childOf(route,c.route)&&sameOwner(route,c.route));
  if(owners.length>1){
   const max=Math.max(...owners.map(c=>key(c.route).length));owners=owners.filter(c=>key(c.route).length===max);
  }
  const p=parts(route);
  if(!owners.length&&p[0]==='.well-known'){
   // Discovery aliases may name a service after their protocol marker.
   // Do not attach a named alias to an unrelated sole source.
   const aliases=p.slice(2);
   if(aliases.length)owners=cards.filter(c=>sameOwner(route,c.route)&&parts(c.route).length>0&&parts(c.route).every((v,i)=>aliases[i]===v));
   else owners=cards.filter(c=>sameOwner(route,c.route));
  }
  if(!owners.length&&isTechnical(route)&&p[0]!=='.well-known'&&!cards.some(c=>childOf(route,c.route)))
   owners=cards.filter(c=>sameOwner(route,c.route));
  if(owners.length===1)owners[0].details.push(Object.freeze(item));
  else infrastructure.push(Object.freeze(item));
 }
 const time=freshnessOf(report,now);
 const ungrouped=rest.map(route=>{
  const signals=signalsFor(report,route);
  return Object.freeze({route,readings:readings(report,route),signals,disposition:dispositionOf(signals),placement:'not-grouped'});
 });
 return Object.freeze({ok:true,partial:omitted>0,omitted,generatedAt:time.generatedAt,freshness:time.freshness,cards:Object.freeze(cards.map(c=>Object.freeze({...c,attention:attentionOf(c.signals,c.details),disposition:dispositionOf(c.signals),details:Object.freeze(c.details)}))),infrastructure:Object.freeze(infrastructure),ungrouped:Object.freeze(ungrouped)});
}
module.exports=Object.freeze({projectApplicationCards,PROCESS_ROUTE_LIMIT,openPathFor,findRoute});
