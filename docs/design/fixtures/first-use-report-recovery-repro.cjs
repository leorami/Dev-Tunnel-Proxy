'use strict';
// Design-only exact-source reproduction. Usage:
// node docs/design/fixtures/first-use-report-recovery-repro.cjs /path/to/status/status.html
// Intentionally RED against d8808002729756b7cbf10ff694a3b25ce252335e's Status renderer.
// No network, file writes, real timer delay or application runtime.
async function inspect(source) {
  function between(start,end) {
    const i=source.indexOf(start),j=source.indexOf(end,i);
    if(i<0||j<=i) throw Error('Exact source boundary missing: '+start);
    return source.slice(i,j);
  }
  const classifier=between('      function plainReportObject','      function scanTimeLabel');
  const reader=between('      function readRouteReport(options)','      // Re-read the last scan report in place.');
  const make=new Function('fetch','setTimeout','document',
    'let routeReportGeneration=0,routeReportFlight=null,appliedRouteReport=null;'+
    'const ROUTE_REPORT_BOUND_MS=8000;let failures=[],applied=[];'+
    'function showPendingReport(){} function renderRouteReportFailure(reason){failures.push(reason)} '+
    'async function applyRouteReport(report){applied.push(report)} '+classifier+reader+
    'return {classifyRouteReport,readRouteReport,failures,applied,getFlight:()=>routeReportFlight};');
  const results=[];
  function check(name,actual,expected){results.push({name,actual,expected,pass:actual===expected});}
  async function settle(){for(let i=0;i<24;i++) await Promise.resolve();}
  let timers=[],calls=0,resolveBody;
  const x=make(async()=>{calls++;return {status:200,text:()=>new Promise(r=>{resolveBody=r})}},
    fn=>timers.push(fn),{getElementById:()=>null});
  const cases=[
    ['valid empty',{metadata:{},summary:{}},true],
    ['valid optional metadata fields absent',{metadata:{'/app/':{}},summary:{}},true],
    ['malformed target table',{metadata:{},summary:{local:[]}},false],
    ['invalid sourceFile type',{metadata:{'/app/':{sourceFile:42}},summary:{}},false],
    ['invalid metadata row',{metadata:{'/app/':null},summary:{}},false]
  ];
  for(const [name,payload,want] of cases) check(name,x.classifyRouteReport(200,JSON.stringify(payload)).ok,want);
  check('denied remains denied',x.classifyRouteReport(403,'{}').reason,'denied');
  const p=x.readRouteReport({});await settle();
  if(!resolveBody||timers.length!==1) throw Error('Synthetic header/body boundary not reached');
  const late=resolveBody;
  timers.shift()();await settle();
  check('deadline releases read lock',x.getFlight()===null,true);
  check('deadline reports failure',x.failures.length===1,true);
  const q=x.readRouteReport({stamped:true});await settle();
  check('deliberate retry starts new flight',q!==p&&calls===2,true);
  late(JSON.stringify({metadata:{},summary:{}}));await settle();
  check('late timed-out body cannot replace evidence',x.applied.length===0,true);
  return results;
}
if(typeof module!=='undefined') {
  module.exports={inspect};
  if(require.main===module) inspect(require('node:fs').readFileSync(process.argv[2],'utf8')).then(results=>{
    for(const r of results) console.log((r.pass?'PASS':'RED ')+r.name+' expected='+r.expected+' actual='+r.actual);
    process.exitCode=results.some(r=>!r.pass)?1:0;
  }).catch(error=>{console.error(error);process.exitCode=1;});
}
