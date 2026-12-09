/* Production renderer regression, derived from Designer-I #376.
 * No network, real report data, filesystem mutations or production execution.
 * Run from a checkout: node docs/design/fixtures/reports-selection-source-repro.cjs status/reports.html
 * Extracts the current legacy renderer seam; adapt the seam after refactoring, not the acceptance conditions.
 */
'use strict';
async function run(html) {
  const start=html.indexOf('      let currentPage = 1;');
  const end=html.indexOf('      // This is an interaction guard',start);
  if(start<0||end<0)throw Error('Legacy renderer seam not found; adapt harness to the new implementation.');
  const nodes=new Map(),pending=[];
  function make(tag='div'){
    return {tag,textContent:'',dataset:{},children:[],hidden:false,attrs:{},classList:{add(){},remove(){}},style:{},
      setAttribute(k,v){this.attrs[k]=v;},getAttribute(k){return this.attrs[k];},
      appendChild(c){this.children.push(c);},replaceChildren(...c){this.children=c;},addEventListener(){},querySelector:k=>node(k)};
  }
  function node(k){if(!nodes.has(k))nodes.set(k,make());return nodes.get(k);}
  const doc={getElementById:node,querySelector:node,querySelectorAll:()=>[],createElement:make};
  const f=new Function('document','window','fetch',html.slice(start,end)+'\nreturn {select:n=>{selectedNames=n;return refreshSelection()},load};')(
    doc,{DTP:{config:{apiPath:x=>x}}},async url=>new Promise(resolve=>pending.push({url,resolve})));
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
  return {checks,passed:checks.filter(c=>c.pass).length,failed:checks.filter(c=>!c.pass).length,networkRequests:0};
}
module.exports={run};
if(require.main===module){
  const fs=require('node:fs');
  run(fs.readFileSync(process.argv[2]||'status/reports.html','utf8')).then(result=>{console.log(JSON.stringify(result,null,2));process.exitCode=result.failed?1:0;},error=>{console.error(error);process.exitCode=2;});
}
