'use strict';
/**
 * Read-only projection of the existing route scan report (Status card schema).
 * This is historical report evidence, never a live probe or action permission.
 * Caller must authenticate and choose the fixed server-owned root. No browser
 * supplied report/path, raw metadata, URL, response body, or arbitrary target
 * reaches the model. A caller must establish report/served-source parity.
 */
const fs=require('node:fs');
const path=require('node:path');
const {projectApplicationCards}=require('./status-application-projection.cjs');
const MAX_BYTES=4*1024*1024;
const MAX_ROUTES=4096;
const MAX_MATCHES=4;
const STALE_AFTER_MS=15*60*1000;
const TARGETS=Object.freeze(['localhost','local-proxy','ngrok']);
const FLAGS=Object.freeze({usedAI:false,healingPerformed:false,liveAttested:false,
 executionAuthorized:false,productionChangeAuthorized:false,networkTransferAuthorized:false});
const fail=code=>Object.freeze({ok:false,code,...FLAGS});
const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.getPrototypeOf(value)===Object.prototype;
const own=(value,key)=>plain(value)&&Object.hasOwn(value,key)?value[key]:undefined;
function same(a,b){return a.dev===b.dev&&a.ino===b.ino&&a.nlink===b.nlink&&a.mode===b.mode&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs;}
function safeStat(s){return s.isFile()&&s.nlink===1n&&(s.mode&0o022n)===0n&&s.size>=2n&&s.size<=BigInt(MAX_BYTES);}
function readRouteReport({root}={}){
 if(typeof root!=='string'||!path.isAbsolute(root)||path.normalize(root)!==root||root==='/'||/[\x00-\x1f\x7f]/.test(root))return fail('ROUTE_REPORT_UNAVAILABLE');
 let fd;
 try{
  const dir=fs.lstatSync(root);if(!dir.isDirectory()||dir.isSymbolicLink())return fail('ROUTE_REPORT_UNAVAILABLE');
  // Match the existing authenticated /routes.json nginx alias. Never fall back
  // to a different root-level file which could be stale or unrelated.
  let reportDir=root;
  for(const segment of ['.artifacts','reports']){
   reportDir=path.join(reportDir,segment);
   const stat=fs.lstatSync(reportDir);
   if(!stat.isDirectory()||stat.isSymbolicLink())return fail('ROUTE_REPORT_UNAVAILABLE');
  }
  const file=path.join(reportDir,'scan-apps-latest.json');
  const a=fs.lstatSync(file,{bigint:true});if(!safeStat(a))return fail('ROUTE_REPORT_UNAVAILABLE');
  fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
  const b=fs.fstatSync(fd,{bigint:true});if(!safeStat(b)||!same(a,b))return fail('ROUTE_REPORT_UNAVAILABLE');
  const bytes=Buffer.alloc(Number(b.size));
  let offset=0;while(offset<bytes.length){const n=fs.readSync(fd,bytes,offset,bytes.length-offset,offset);if(!n)return fail('ROUTE_REPORT_UNAVAILABLE');offset+=n;}
  const c=fs.fstatSync(fd,{bigint:true}),d=fs.lstatSync(file,{bigint:true});
  if(!same(b,c)||!same(c,d))return fail('ROUTE_REPORT_UNAVAILABLE');
  const report=JSON.parse(bytes.toString('utf8'));
  if(!plain(report)||!plain(report.metadata)||!plain(report.summary))return fail('ROUTE_REPORT_UNAVAILABLE');
  // Report is internal data, not a response payload. Project only minimal facts.
  return Object.freeze({ok:true,report});
 }catch{return fail('ROUTE_REPORT_UNAVAILABLE');}
 finally{if(fd!==undefined){try{fs.closeSync(fd);}catch{}}}
}
function validRoute(route){
 return typeof route==='string'&&route.length<=160&&/^\/(?:\.well-known|[A-Za-z0-9_-]+)(?:\/[A-Za-z0-9._~-]+)*\/?$/.test(route)&&!route.split('/').some(x=>x==='.'||x==='..');
}
function scanTime(report,now){
 const raw=own(report,'generatedAt');
 if(typeof raw!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(raw))return null;
 const ms=Date.parse(raw);
 if(!Number.isFinite(ms)||ms>now)return null;
 const iso=new Date(ms).toISOString();
 // Reject normalized invalid calendar dates rather than silently changing them.
 if(iso.slice(0,19)!==raw.slice(0,19))return null;
 return {iso,stale:now-ms>STALE_AFTER_MS};
}
function normalizedRoute(route){return route.replace(/\/$/,'');}
function statuses(report,route,time){
 if(!time)return [];
 return TARGETS.flatMap(target=>{
  const row=own(own(report.summary,target),route),status=own(row,'status');
  return Number.isSafeInteger(status)&&status>=100&&status<=599?[{target,status}]:[];
 });
}
function scanLabel(time){return time?'Last scan '+time.iso+(time.stale?' (stale)':'')+'; not live health.':'Scan time unknown; readings cannot establish current status.';}
function transportLine(report,route,time){
 if(!time)return [];
 return TARGETS.flatMap(target=>{
  const row=own(own(report.summary,target),route);
  if(!plain(row))return [];
  const status=own(row,'status');
  if(Number.isSafeInteger(status)&&status>=100&&status<=599)return [];
  return typeof own(row,'error')==='string'&&own(row,'error')?[target+': transport error']:[];
 });
}
function finish(answer,evidence,facts,time){
 return Object.freeze({ok:true,mode:'local_route_report',answer,
  sources:Object.freeze(['routes.json']),evidence:Object.freeze(evidence),facts:Object.freeze(facts),
  scanGeneratedAt:time?time.iso:null,scanStale:time?time.stale===true:null,...FLAGS});
}
// Explicit operational questions with no matching inventory evidence deserve
// uncertainty, not generic documentation or an unrelated fleet overview.
function inventoryIntent(query){
 return /^(?:please\s+)?(?:list|show(?:\s+me)?|name)\s+(?:(?:all|the|my|known|registered|available)\s+)*(?:apps|applications|services)[.!?]*$/i.test(query.trim())||
  /^(?:what|which)\s+(?:(?:my|the|known|registered|available)\s+)*(?:apps|applications|services)(?:\s+(?:do you know(?: about)?|are (?:in (?:the|this|my) (?:report|scan|inventory)|known|registered|available)|are there|do (?:i|we) have))?[.!?]*$/i.test(query.trim());
}
function documentationIntent(query){
 const q=query.trim().replace(/\s+/g,' ');
 // A procedure can name a real route without asking for its recorded status.
 return /^(?:how (?:do|can|could|should|would) (?:i|we|you)|what does|where (?:can|do|is).*documented)\b/i.test(q);
}
function operationalIntent(query){
 const q=query.trim().replace(/\s+/g,' ');
 if(inventoryIntent(q))return true;
 if(documentationIntent(q))return false;
 const symptom=/\b(?:fail(?:ing|ed|s|ure)?|errors?|outages?|down|up|online|offline|unhealthy|healthy|broken|reachable|unreachable|working|doing|missing|unavailable|timeout|timed out|redirect(?:ing|ed)?|respond(?:ing|ed)?|return(?:ing|ed)?|[45]\d\d)\b/i;
 if(/^(?:why\b|how (?:is|are|was|were)\b)/i.test(q))return symptom.test(q);
 return /^(?:what (?:caused|happened|(?:is|was) (?:wrong|the cause|the status|the health))\b|what's (?:wrong|the cause|the status)\b|(?:status|health) of\b|is\b.*\b(?:healthy|up|down|online|offline|failing|broken|reachable|working|available)\b|are\b.*\b(?:healthy|up|down|online|offline|failing|broken|reachable|working|available)\b|does\b.*\b(?:work|respond)\b|which\b.*\b(?:errors?|failing|down|unhealthy|broken|issues?|status|health)\b)/i.test(q);
}
function fleetOverviewIntent(query){
 const q=query.trim().replace(/\s+/g,' ');
 // A plural fleet subject, not a named unknown app (e.g. phantom-app).
 const subject=String.raw`(?:(?:all|the|my|our|known|registered|available|any|these)\s+)*(?:routes|apps|applications|services)\b`;
 return new RegExp('^(?:which|what|are|how are)\\s+'+subject,'i').test(q)||
  new RegExp('^(?:what (?:is|was)|what\\x27s)\\s+(?:the\\s+)?(?:status|health)\\s+of\\s+'+subject,'i').test(q);
}
function noOperationalEvidence(time,available){
 const label=available?scanLabel(time):'The route report is unavailable; not a live health observation.';
 const answer=(available?'I cannot determine the requested status or cause from the route report. The requested application, route, or incident is not identified by the available evidence.':'I cannot determine the requested status or cause because the route report is unavailable.')+' '+label+' The cause is unknown. Use the existing inventory or a read-only Diagnose check; no repair was performed.';
 if(available)return finish(answer,[Object.freeze({id:'doc:route-scan-unknown',kind:'document',summary:'The report does not establish the requested status or cause. '+label})],[],time);
 return Object.freeze({ok:true,mode:'local_route_report',answer,sources:Object.freeze([]),evidence:Object.freeze([]),facts:Object.freeze([]),scanGeneratedAt:null,scanStale:null,...FLAGS});
}
function groundRouteQuestion({query,report,now=Date.now()}={}){
 if(typeof query!=='string'||!query.trim()||Buffer.byteLength(query,'utf8')>512||/[\x00-\x1f\x7f]/.test(query)||!Number.isSafeInteger(now)||now<0)return fail('INVALID_ROUTE_QUESTION');
 if(documentationIntent(query))return fail('NO_MATCHING_ROUTE_QUESTION');
 if(!plain(report)||!plain(report.metadata)||!plain(report.summary)){
  const explicit=(query.match(/\/(?:\.well-known|[A-Za-z0-9_-]+)(?:\/[A-Za-z0-9._~-]+)*\/?/g)||[]).some(validRoute);
  return (operationalIntent(query)||explicit)?noOperationalEvidence(null,false):fail('ROUTE_REPORT_UNAVAILABLE');
 }
 const all=Object.keys(report.metadata);
 const listed=all.filter(validRoute).sort();
 // Measured inventory was 28 routes. Above the safety ceiling, say so.
 const omitted=Math.max(0,listed.length-MAX_ROUTES);
 const routes=omitted?listed.slice(0,MAX_ROUTES):listed;
 const boundNote=omitted?' Partial result: '+omitted+' additional routes were not included in this answer.':'';
 const time=scanTime(report,now),label=scanLabel(time);
 const explicit=(query.match(/\/(?:\.well-known|[A-Za-z0-9_-]+)(?:\/[A-Za-z0-9._~-]+)*\/?/g)||[]).filter(validRoute).map(normalizedRoute);
 // An ordinary inventory request needs application identities, not merely error counts.
 // Restrict the deterministic list intent so documentation/setup questions remain available.
 const listIntent=inventoryIntent(query);
 if(!explicit.length&&listIntent){
  const inventory=projectApplicationCards(report,now);
  if(!inventory.ok)return fail('ROUTE_REPORT_UNAVAILABLE');
  const safe=inventory.cards.filter(c=>c.route==='/'||validRoute(c.route));
  const coverage=inventory.partial?'Partial application inventory: '+inventory.cards.length+' applications represented; '+inventory.omitted+' additional routes not grouped. They are not absent.':inventory.cards.length+' known applications in the scan.';
  const restricted=inventory.cards.length-safe.length;
  const note=restricted?' '+restricted+' application routes cannot be safely displayed here; use the authenticated Status inventory.':'';
  const names=safe.map(c=>c.name+' ('+c.route+')');
  const answer=coverage+note+(names.length?'\n'+names.join('\n'):'')+'\n'+label+' No repair was performed.';
  const evidence=[Object.freeze({id:'doc:route-scan-inventory',kind:'document',summary:coverage+note+' '+label})];
  return finish(answer,evidence,safe.map(c=>Object.freeze({route:c.route,readings:Object.freeze(statuses(report,c.route,time).map(Object.freeze))})),time);
 }
 const GENERIC=new Set(['status','health','healthy','app','apps','application','applications','service','services','route','routes','error','errors','down','unhealthy','failing','broken','issue','issues','api','oauth','mcp','ok','warn','err']);
 const wordsOf=text=>text.toLowerCase().match(/[a-z0-9]+/g)||[];
 const segWords=route=>(route.split('/')[1]||'').toLowerCase().split('-').filter(Boolean);
 const phraseAt=(hay,needle)=>{for(let i=0;i+needle.length<=hay.length;i++)if(needle.every((w,j)=>hay[i+j]===w))return true;return false;};
 let matches;
 // Exact lookup spans the complete parsed inventory, not the overview window.
 if(explicit.length)matches=listed.filter(route=>explicit.includes(normalizedRoute(route)));
 else {
  const hay=wordsOf(query);
  const rootSegs=new Set(listed.filter(route=>normalizedRoute(route).split('/').filter(Boolean).length===1).map(route=>route.split('/')[1].toLowerCase()));
  const candidates=listed.filter(route=>{
   const needle=segWords(route);
   if(!needle.length||(needle.length===1&&GENERIC.has(needle[0]))||!phraseAt(hay,needle))return false;
   const top=normalizedRoute(route).split('/').filter(Boolean).length===1;
   return top||!rootSegs.has(route.split('/')[1].toLowerCase());
  });
  matches=candidates.filter(route=>{
   const needle=segWords(route);
   return !candidates.some(other=>other!==route&&segWords(other).length>needle.length&&needle.every((w,i)=>segWords(other)[i]===w)&&phraseAt(hay,segWords(other)));
  });
 }
 // A named route missing from this historical snapshot is not necessarily
 // nonexistent or down. Preserve that distinction, including mixed questions.
 const missing=[...new Set(explicit)].filter(route=>!matches.some(match=>normalizedRoute(match)===route));
 const missingLine=missing.length?missing.slice(0,MAX_MATCHES).join(', ')+' not present in the route report.'+(missing.length>MAX_MATCHES?' Additional requested routes are absent.':'')+' Absence is not proof a route does not exist or is down.':'';
 const covered=new Set(matches.flatMap(route=>segWords(route)));
 const unnamed=[...new Set(query.toLowerCase().match(/\b[a-z0-9]+(?:-[a-z0-9]+)+\b/g)||[])].filter(name=>!name.split('-').every(part=>covered.has(part)||GENERIC.has(part)));
 const unnamedLine=unnamed.length?unnamed.slice(0,MAX_MATCHES).join(', ')+' is not identified in the route report.'+(unnamed.length>MAX_MATCHES?' Additional named targets are not identified.':'')+' Absence is not proof it does not exist or is down.':'';
 if(matches.length){
  // Use the Status projection's exact ownership, never infer a child by prefix.
  // Only a timestamped scan can support integration warning readings.
  const inventory=time?projectApplicationCards(report,now):null;
  function integrationWarning(route){
   const card=inventory?.ok?inventory.cards.find(c=>c.route===route):null;
   if(!card)return '';
   const details=card.details.flatMap(d=>{
    const mcp=/(^|\/)mcp$/.test(normalizedRoute(d.route));
    const readings=Object.entries(d.signals||{}).flatMap(([target,signal])=>{
     if(!TARGETS.includes(target))return [];
     if(signal.kind==='transport_error'&&mcp)return [target+': transport error'];
     if(signal.kind==='http'&&(signal.status>=500||(mcp&&signal.status>=400)))return [target+': '+signal.status];
     return [];
    });
    return readings.length?[{route:validRoute(d.route)?d.route:'Grouped technical route',readings}]:[];
   });
   if(!details.length)return '';
   const shown=details.slice(0,MAX_MATCHES).map(d=>d.route+' ('+d.readings.join(', ')+')');
   return ' Recorded integration warning: '+shown.join('; ')+'.'+(details.length>shown.length?' Additional integration warnings are in the Status card.':'')+' This is not proof of an application outage.';
  }
  const selected=matches.slice(0,MAX_MATCHES);
  const facts=selected.map(route=>Object.freeze({route,readings:Object.freeze(statuses(report,route,time).map(Object.freeze))}));
  const lines=facts.map(({route,readings})=>{
   const http=readings.length?readings.map(x=>x.target+': '+x.status).join(', ')+'.':'';
   const transport=transportLine(report,route,time);
   const transportText=transport.length?transport.join(', ')+'.':'';
   const body=http||transportText?(http+(http&&transportText?' ':'')+transportText):'No usable timestamped HTTP readings.';
   return route+' is in the route report. '+body;
  });
  const warnings=facts.map(fact=>integrationWarning(fact.route));
  const answerLines=lines.map((line,i)=>line+warnings[i]);
  const truncated=matches.length>selected.length?' More matching routes exist; showing '+selected.length+'.':'';
  const uncertain=/\b(?:why|cause|caused)\b/i.test(query)?' The cause is unknown.':'';
  const answer=answerLines.join('\n')+(missingLine?'\n'+missingLine:'')+(unnamedLine?'\n'+unnamedLine:'')+'\n'+label+truncated+uncertain+' Cause is not established by HTTP codes alone. Use the existing read-only Diagnose check for a fresh observation; no repair was performed.'+boundNote;
  const evidence=facts.map((fact,i)=>Object.freeze({id:'doc:route-scan-'+(i+1),kind:'document',summary:lines[i]+' '+label+(warnings[i]?' The Status projection records an integration warning; it does not prove application outage.':'')+' Cause not established.'}));
  return finish(answer,evidence,facts,time);
 }
 if(missingLine){
  const answer=missingLine+' '+label+' Check the existing inventory or use a read-only diagnostic; no repair was performed.'+boundNote;
  return finish(answer,[Object.freeze({id:'doc:route-scan-absence',kind:'document',summary:'Requested route not present in the scan. '+label+' Absence is not proof of nonexistence or downtime.'})],[],time);
 }
 // An unresolved operational question must never be answered from unrelated historical docs.
 if(operationalIntent(query)&&!fleetOverviewIntent(query))return noOperationalEvidence(time,true);
 // Keep broad inventory summaries separate from unknown named applications.
 if(explicit.length||!/\b(?:routes?|apps?|applications?|services?)\b/i.test(query)||!/\b(?:errors?|down|unhealthy|failing|broken|issues?|status|health)\b/i.test(query))return fail('NO_MATCHING_ROUTE_QUESTION');
 // Application questions use the same ownership projection as the Status view.
 // Do not mistake multiple failed endpoint readings for multiple down apps.
 if(/\b(?:apps?|applications?|services?)\b/i.test(query)&&!/\broutes?\b/i.test(query)){
  const inventory=projectApplicationCards(report);
  if(!inventory.ok)return fail('ROUTE_REPORT_UNAVAILABLE');
  const app5xx=inventory.cards.filter(c=>statuses(report,c.route,time).some(x=>x.status>=500));
  const app4xx=inventory.cards.filter(c=>statuses(report,c.route,time).some(x=>x.status>=400&&x.status<500));
  const appTransport=inventory.cards.filter(c=>transportLine(report,c.route,time).length>0);
  const unknown=inventory.cards.filter(c=>statuses(report,c.route,time).length===0&&transportLine(report,c.route,time).length===0);
  const auxiliary=[...inventory.cards.flatMap(c=>c.details),...inventory.infrastructure];
  const tech4xx=auxiliary.reduce((n,d)=>n+statuses(report,d.route,time).filter(x=>x.status>=400&&x.status<500).length,0);
  const tech5xx=auxiliary.reduce((n,d)=>n+statuses(report,d.route,time).filter(x=>x.status>=500).length,0);
  const techTransport=auxiliary.reduce((n,d)=>n+transportLine(report,d.route,time).length,0);
  const coverage=inventory.partial?'Partial application inventory: '+inventory.cards.length+' applications represented; '+inventory.omitted+' additional route'+(inventory.omitted===1?'':'s')+' not included in this projection. Omitted routes are not absent. ':inventory.cards.length+' known applications in the scan; ';
  const text=coverage+app5xx.length+' reported application 5xx, '+app4xx.length+' application 4xx, '+appTransport.length+' applications with reported transport errors, '+unknown.length+' without usable readings; '+tech4xx+' technical 4xx, '+tech5xx+' technical 5xx and '+techTransport+' technical transport error'+(techTransport===1?'':'s')+' readings. Application categories can overlap across targets. Auxiliary errors are not proof of application downtime. '+label;
  const examples=app5xx.slice(0,MAX_MATCHES).filter(c=>validRoute(c.route)).map(c=>c.route);
  return finish(text+(examples.length?' Applications with reported 5xx: '+examples.join(', ')+'.':'')+' Cause is not established; no repair was performed.'+boundNote,[Object.freeze({id:'doc:route-scan-overview',kind:'document',summary:text})],[],time);
 }
 const totals={serverErrors:0,clientErrors:0,success:0,other:0,transportErrors:0,unmeasured:0};
 const examples=[];
 for(const route of routes){
  const readings=statuses(report,route,time);
  const transports=transportLine(report,route,time).length;
  totals.transportErrors+=transports;
  totals.unmeasured+=TARGETS.filter(t=>plain(own(report.summary,t))).length-readings.length-transports;
  for(const {target,status} of readings){
   if(status>=500){totals.serverErrors++;if(examples.length<MAX_MATCHES)examples.push(route+' '+target+': '+status);}
   else if(status>=400)totals.clientErrors++;
   else if(status>=200&&status<300)totals.success++;
   else totals.other++;
  }
 }
 const text=routes.length+' known routes; '+totals.serverErrors+' reported 5xx readings, '+totals.clientErrors+' reported 4xx readings, '+totals.success+' reported 2xx readings, '+totals.other+' other HTTP readings, '+totals.transportErrors+' reported transport errors, '+totals.unmeasured+' unmeasured target/route pairs. These are readings, not counts of down applications. '+label;
 const answer=text+(examples.length?' Examples of 5xx: '+examples.join('; ')+'.':'')+' Cause is not established; no repair was performed.';
 return finish(answer+boundNote,[Object.freeze({id:'doc:route-scan-overview',kind:'document',summary:text})],[Object.freeze(totals)],time);
}
module.exports=Object.freeze({readRouteReport,groundRouteQuestion});
