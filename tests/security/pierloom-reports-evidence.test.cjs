/* Production renderer regression, derived from Designer-I #376.
 * No network, real report data, filesystem mutations or production execution.
 * Run from a checkout: node tests/security/pierloom-reports-evidence.test.cjs status/reports.html
 * Extracts the current legacy renderer seam; adapt the seam after refactoring, not the acceptance conditions.
 */
'use strict';
async function run(html) {
  const start=html.indexOf('      let currentPage = 1;');
  const end=html.indexOf('      // This is an interaction guard',start);
  if(start<0||end<0)throw Error('Legacy renderer seam not found; adapt harness to the new implementation.');
  const nodes=new Map(),pending=[],timers=new Map();
  let timerSeq=0;
  class Controller { constructor(){this.signal={aborted:false};} abort(){this.signal.aborted=true;} }
  const clock={AbortController:Controller,setTimeout(fn,ms){timers.set(++timerSeq,{fn,ms});return timerSeq;},clearTimeout(id){timers.delete(id);}};
  const tick=async()=>{for(let i=0;i<40;i++)await Promise.resolve();};
  const expire=()=>{for(const timer of [...timers.values()])timer.fn();};
  function make(tag='div'){
    return {tag,textContent:'',dataset:{},children:[],hidden:false,attrs:{},classList:{add(){},remove(){}},style:{},
      setAttribute(k,v){this.attrs[k]=v;},getAttribute(k){return this.attrs[k];},removeAttribute(k){delete this.attrs[k];},
      appendChild(c){this.children.push(c);},replaceChildren(...c){this.children=c;},addEventListener(){},querySelector:k=>node(k)};
  }
  function node(k){if(!nodes.has(k))nodes.set(k,make());return nodes.get(k);}
  const doc={getElementById:node,querySelector:node,querySelectorAll:()=>[],createElement:make};
  const f=new Function('document','window','fetch',html.slice(start,end)+'\nreturn {select:n=>{selectedNames=n;return refreshSelection()},load,compareClient,validObserved,reread:typeof rereadSelectedReports==="function"?rereadSelectedReports:null};')(
    doc,{...clock,DTP:{config:{apiPath:x=>x}}},async (url,options)=>new Promise(resolve=>pending.push({url,options,resolve})));
  const response=body=>({ok:true,json:async()=>body});
  const report=name=>({ok:true,name,kind:'health-json',text:JSON.stringify({target:'local',generatedAt:'2026-12-08T12:00:00Z',status:'ok'}),truncated:false,mtimeMs:1760000000000,observedAt:'2026-12-08T12:00:00Z'});
  const A='health-alpha.json',B='health-beta.json',C='health-gamma.json';
  const checks=[];
  function check(name,pass,actual){checks.push({name,pass:!!pass,actual});}
  let p=f.select([A]);pending.shift().resolve(response(report(A)));await p;
  p=f.select([B]);
  check('Pending B must not display A raw evidence as current',node('[data-report-text]').hidden||node('[data-report-text]').textContent==='',{identity:node('reportSelected').attrs['data-report-selected'],rawVisible:!node('[data-report-text]').hidden});
  pending.shift().resolve(response(report(C)));await p;
  check('Returned C must not be accepted under requested B',node('[data-report-text]').hidden&&node('reportSelected').attrs['data-report-selected']===B,{identity:node('reportSelected').attrs['data-report-selected'],message:node('[data-report-inspection]').textContent});
  p=f.select([A]);pending.shift().resolve(response({ok:true,name:A}));await p;
  check('Missing read body is unavailable rather than a successful empty report',node('[data-report-text]').hidden,{message:node('[data-report-inspection]').textContent,rawVisible:!node('[data-report-text]').hidden});
  p=f.load(1);pending.shift().resolve(response({ok:true,incomplete:true,items:[{name:A,size:10,mtimeMs:1760000000000}],pagination:{total:10}}));await p;
  check('Partial page must not imply ten displayed rows when one was returned',!node('pagination-info').textContent.includes('Showing 1-10'),node('pagination-info').textContent);
  p=f.load(1);pending.shift().resolve(response({ok:true,items:[{name:A,size:10,mtimeMs:1760000000000}],pagination:{total:1}}));await p;
  check('Fresh complete catalog clears prior partial warning',!node('[data-report-note]').textContent.includes('Partial catalog'),node('[data-report-note]').textContent);
  p=f.select([B]);const earlier=pending.shift();
  const q=f.select([C]);pending.shift().resolve(response(report(C)));await q;
  earlier.resolve(response(report(B)));await p;
  check('Late B cannot replace C',node('reportSelected').attrs['data-report-selected']===C&&!node('[data-report-text]').hidden,node('reportSelected').attrs['data-report-selected']);
  p=f.select([A]);pending.shift().resolve(response({...report(A),truncated:true}));await p;
  check('Truncated receipt is unavailable',node('[data-report-text]').hidden,{visible:!node('[data-report-text]').hidden});
  p=f.load(1);pending.shift().resolve(response({ok:true,items:[{name:A}],pagination:{total:9}}));const bad=await p;
  check('Incomplete unmarked page is malformed',bad==='malformed',bad);
  p=f.load(1);pending.shift().resolve(response({ok:true,incomplete:true,items:[],pagination:{total:0}}));const partial=await p;
  check('Empty partial is not a confirmed empty catalog',partial==='partial',partial);
  const same=report(A);
  const wrongClock={...report(B),observedAt:'2026-12-09T12:00:00Z'};
  check('Inconsistent receipt clock cannot establish comparison',!f.compareClient(same,wrongClock).available,f.compareClient(same,wrongClock));
  check('Invalid calendar date is not an observation',!f.validObserved('2026-02-30T12:00:00Z'),f.validObserved('2026-02-30T12:00:00Z'));
  const markdown=name=>({...report(name),kind:'health-md'});
  check('Markdown with JSON-shaped text remains raw only',!f.compareClient(markdown('health-a.md'),markdown('health-b.md')).available,f.compareClient(markdown('health-a.md'),markdown('health-b.md')));
  const ordinary='other-latest.json';
  p=f.select([ordinary]);pending.shift().resolve(response({...report(ordinary),kind:'other'}));await p;
  check('Non-protected filename containing latest is readable when server kind agrees',!node('[data-report-text]').hidden,{visible:!node('[data-report-text]').hidden});
  p=f.select([B]);pending.shift().resolve(response(wrongClock));await p;
  check('Raw evidence remains readable but contradictory time is unavailable',!node('[data-report-text]').hidden&&node('[data-report-inspection]').textContent.includes('Observation time unavailable'),node('[data-report-inspection]').textContent);
  p=f.load(1);pending.shift().resolve(response({ok:true,items:[{name:'health-latest.json',size:1,mtimeMs:1},{name:'report with space.json',size:1,mtimeMs:1}],pagination:{total:2}}));await p;
  const latestRows=node('rows').children.slice(-2);
  check('Metadata-only names retained without enabled reads',latestRows.every(row=>row.children[0].children.at(-1).disabled===true),latestRows.map(row=>row.children[0].children.at(-1).textContent));
  p=f.select([A]);
  check('Pending selection has distinct phase and is not settled comparison',node('reportSelected').attrs['data-report-phase']==='pending'&&node('reportComparison').attrs['data-report-comparison']==='pending',node('reportSelected').attrs);
  pending.shift().resolve(response(report(A)));await p;
  check('Successful receipt marks the selection settled',node('reportSelected').attrs['data-report-phase']==='ready',node('reportSelected').attrs);
  p=f.load(2);pending.shift().resolve(response({ok:true,items:[],pagination:{total:1}}));
  for(let turn=0;turn<32&&!pending.length;turn++) await Promise.resolve();
  if(!pending.length) throw Error('Expected bounded catalog recovery read');
  pending.shift().resolve(response({ok:true,items:[{name:A}],pagination:{total:1}}));await p;
  check('Successful range recovery retains its own explanation',node('[data-report-note]').textContent.includes('outside the catalog'),node('[data-report-note]').textContent);
  p=f.load(1);pending.shift().resolve(response({ok:true,items:[{name:A}],pagination:{total:1}}));await p;
  check('Later ordinary read clears obsolete range recovery explanation',node('[data-report-note]').textContent==='',node('[data-report-note]').textContent);
  p=f.select([A,B]);
  pending.shift().resolve(response(report(A)));
  for(let turn=0;turn<32&&!pending.length;turn++) await Promise.resolve();
  if(!pending.length)throw Error('Expected second report read');
  pending.shift().resolve(response(report(B)));await p;
  const root=node('[data-report-comparison-text]');
  const cards=root.children.find(el=>el.className==='comparison-evidence')?.children || [];
  check('Each selected report has its exact filename and structured observation fields',cards.length===2&&cards.every((card,i)=>card.children.some(el=>el.className==='comparison-name'&&el.textContent===[A,B][i])&&card.children.some(el=>el.tag==='dl'&&el.children.some(field=>field.tag==='dt'&&field.textContent==='Observed at (UTC)')&&el.children.some(field=>field.tag==='dd'&&field.textContent==='2026-12-08T12:00:00.000Z')&&el.children.some(field=>field.tag==='dd'&&field.textContent==='ok'))),cards.map(card=>card.children.map(el=>el.textContent)));
  p=f.select([C]);
  check('Starting another read removes both old comparison observations',!root.children.some(el=>el.className==='comparison-evidence')&&node('reportComparison').attrs['data-report-comparison']==='pending',root.children.map(el=>el.className));
  pending.shift().resolve(response(report(C)));await p;
  const summary=node('reportSelectionSummary'),list=node('reportSelectionList');
  p=f.select([A,B]);
  check('Pending reads expose both exact selected filenames independently of the catalog',list.children.length===2&&list.children.every((li,i)=>li.children.some(el=>el.textContent===[A,B][i])&&li.children.some(el=>el.tag==='button'&&el.attrs['aria-label']==='Remove '+[A,B][i]+' from selection'))&&summary.textContent.includes('2 of 2'),{summary:summary.textContent,items:list.children.length});
  pending.shift().resolve(response(report(A)));
  for(let turn=0;turn<32&&!pending.length;turn++)await Promise.resolve();
  if(!pending.length)throw Error('Expected second report read');
  pending.shift().resolve(response(report(B)));await p;
  p=f.select([]);
  await p;
  check('Clearing selection removes all tray controls and reports zero selected',list.children.length===0&&summary.textContent.includes('0 of 2'),summary.textContent);
  const reread=node('rereadSelectedReports');
  p=f.select([A]);pending.shift().resolve(response(report(A)));await p;
  check('Settled selection offers an explicit read-only retry',reread.attrs['aria-disabled']==='false'&&typeof f.reread==='function',reread.attrs);
  if(typeof f.reread==='function'){
    p=f.reread();
    const request=pending.shift();
    check('Reread hides old raw evidence, binds the same filename and suppresses duplicate requests',request?.url.endsWith('name='+A)&&node('[data-report-text]').hidden&&reread.attrs['aria-disabled']==='true'&&(await f.reread())===undefined&&pending.length===0,{url:request?.url,hidden:node('[data-report-text]').hidden});
    request.resolve(response({ok:false}));await p;
    check('Unsuccessful reread preserves selection and enables recovery without stale data',node('reportSelected').attrs['data-report-phase']==='unavailable'&&node('[data-report-text]').hidden&&reread.attrs['aria-disabled']==='false',node('reportSelected').attrs);
    p=f.reread();pending.shift().resolve(response(report(A)));await p;
    check('Successful recovery restores evidence for the same selected report',node('reportSelected').attrs['data-report-phase']==='ready'&&!node('[data-report-text]').hidden&&node('reportSelected').attrs['data-report-selected']===A,node('reportSelected').attrs);
  }else{
    for(const name of ['Reread hides old raw evidence, binds the same filename and suppresses duplicate requests','Unsuccessful reread preserves selection and enables recovery without stale data','Successful recovery restores evidence for the same selected report'])check(name,false,'No reread action');
  }
  await f.select([]);
  check('No selected report means no reread request',reread.attrs['aria-disabled']==='true'&&(typeof f.reread==='function'?(await f.reread())===undefined&&pending.length===0:false),reread.attrs);
  // Additional bounded selected-read cases. On the legacy source, report the
  // missing deadline as RED without leaving an unresolved harness promise.
  p=f.select([A]);let stalled=pending.shift();
  let settled=false;p.then(()=>{settled=true;});
  check('Selected read has a bounded deadline and no-store request',timers.size===1&&stalled.options?.cache==='no-store'&&!!stalled.options?.signal,{timers:timers.size,cache:stalled.options?.cache});
  expire();await tick();
  check('Stalled headers settle unavailable and unlock deliberate reread',settled&&node('reportSelected').attrs['data-report-phase']==='unavailable'&&reread.attrs['aria-disabled']==='false'&&stalled.options?.signal?.aborted===true,node('reportSelected').attrs);
  stalled.resolve(response(report(A)));await p;
  p=f.select([B]);stalled=pending.shift();let lateBody;
  stalled.resolve({ok:true,json:()=>new Promise(resolve=>{lateBody=resolve;})});await tick();
  settled=false;p.then(()=>{settled=true;});expire();await tick();
  check('Stalled response body reaches same deadline and clears raw evidence',settled&&node('[data-report-text]').hidden&&reread.attrs['aria-disabled']==='false'&&timers.size===0,node('reportSelected').attrs);
  if(settled){
    const recovery=f.reread();pending.shift().resolve(response(report(B)));await recovery;
    lateBody(report(C));await p;await tick();
    check('Late body cannot replace a successful deliberate recovery',node('reportSelected').attrs['data-report-selected']===B&&node('reportSelected').attrs['data-report-phase']==='ready'&&node('[data-report-inspection]').textContent.includes(B)&&timers.size===0,node('reportSelected').attrs);
  }else{
    lateBody(report(B));await p;
    check('Late body cannot replace a successful deliberate recovery',false,'Legacy body never reaches a deadline');
  }
  return {checks,passed:checks.filter(c=>c.pass).length,failed:checks.filter(c=>!c.pass).length,networkRequests:0};
}
module.exports={run};
if(require.main===module){
  const fs=require('node:fs');
  const path=require('node:path');
  const test=require('node:test');
  const assert=require('node:assert/strict');
  test('actual Reports evidence renderer: all committed regression checks',async()=>{
    const result=await run(fs.readFileSync(path.resolve(__dirname,'../../status/reports.html'),'utf8'));
    assert.equal(result.checks.length,32,'all acceptance checks must execute');
    for(const check of result.checks) assert.equal(check.pass,true,check.name+': '+JSON.stringify(check.actual));
  });
}
