'use strict';
/**
 * Pure presentation projection of the same route report consumed by Status.
 * No file access, network, owner state, route removal, or health inference.
 * Raw route evidence remains in the original report. No configuration text,
 * source paths, upstream URLs or arbitrary target payloads in this projection.
 */
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype;
const get=(x,k)=>plain(x)&&Object.hasOwn(x,k)?x[k]:undefined;
const key=r=>r==='/'?r:r.replace(/\/$/,'');
const parts=r=>key(r).split('/').filter(Boolean);
const childOf=(r,p)=>p!=='/'&&key(r).startsWith(key(p)+'/');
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
function readings(report,r){
 const out={};
 for(const target of ['localhost','local-proxy','ngrok']){
  const code=get(get(get(report.summary,target),r),'status');
  if(Number.isSafeInteger(code)&&code>=100&&code<=599)out[target]=code;
 }
 return Object.freeze(out);
}
function projectApplicationCards(report){
 if(!plain(report)||!plain(report.metadata)||!plain(report.summary))return {ok:false,code:'ROUTE_REPORT_UNAVAILABLE'};
 const meta=report.metadata,routes=Object.keys(meta).sort();
 if(routes.length>4096||routes.some(r=>typeof r!=='string'||!r.length||r.length>512||/[\x00-\x1f\x7f]/.test(r)))
  return {ok:false,code:'ROUTE_REPORT_UNSUPPORTED'};
 const ordinary=routes.filter(r=>r.startsWith('/')&&!isTechnical(r));
 const sameOwner=(r,p)=>source(meta,r)!==null&&source(meta,r)===source(meta,p);
 const roots=ordinary.filter(r=>!ordinary.some(p=>p!==r&&childOf(r,p)&&sameOwner(r,p)));
 const cards=roots.map(route=>({route,name:route==='/'?'Root application':parts(route).join('/'),primaryReadings:readings(report,route),details:[]}));
 const infrastructure=[];
 for(const route of routes){
  if(roots.includes(route))continue;
  const item={route,readings:readings(report,route)};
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
 return Object.freeze({ok:true,cards:Object.freeze(cards.map(c=>Object.freeze({...c,details:Object.freeze(c.details)}))),infrastructure:Object.freeze(infrastructure)});
}
module.exports=Object.freeze({projectApplicationCards});
