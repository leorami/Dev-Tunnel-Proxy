/* DESIGN-only legacy-source reproduction. No real filesystem, network or store writes.
 * node docs/design/fixtures/notification-store-source-repro.cjs utils/notificationsAPI.js status/status.html
 * Expected RED on pinned source: the acceptance conditions deliberately fail.
 */
'use strict';
async function run(api,html){
  const extract=(s,a,b)=>{const start=s.indexOf(a),end=s.indexOf(b,start);if(start<0||end<0)throw Error('source seam changed');return s.slice(start,end);};
  const read=extract(api,'function readStore()','function writeStore(');
  const save=extract(html,'      async function saveNotificationsStore(store){','      function makeNotifId()');
  const fixtures=[
    ['missing file',()=>{throw Object.assign(Error('missing'),{code:'ENOENT'});}],
    ['permission denied',()=>{throw Object.assign(Error('denied'),{code:'EACCES'});}],
    ['invalid JSON',()=>'{broken'],
    ['array root',()=>'[]'],
    ['valid empty',()=>'{"routes":{}}']
  ];
  const results=fixtures.map(([name,readFileSync])=>({name,value:new Function('fs','STORE_PATH',read+'\nreturn readStore;')({readFileSync},'fixture')()}));
  const saves=[];
  for(const [name,fetch] of [['HTTP 403',async()=>({ok:false,status:403})],['lost response',async()=>{throw Error('lost response');}]]){
    let localWrites=0;
    const fn=new Function('saveNotificationsStoreLocal','apiPathForNotifications','fetch',save+'\nreturn saveNotificationsStore;')(()=>localWrites++,()=>'/fictional',fetch);
    const result=await fn({routes:{}});
    saves.push({name,localWrites,resolved:result===undefined});
  }
  const checks=[
    {name:'Permission denial must differ from valid empty',pass:JSON.stringify(results[1].value)!==JSON.stringify(results[4].value)},
    {name:'Invalid JSON must differ from valid empty',pass:JSON.stringify(results[2].value)!==JSON.stringify(results[4].value)},
    {name:'Array root must not be accepted as store',pass:!Array.isArray(results[3].value)},
    {name:'Denied write must not resolve indistinguishably after cache promotion',pass:!saves[0].resolved||saves[0].localWrites===0},
    {name:'Lost response must not promote unconfirmed draft to saved cache',pass:saves[1].localWrites===0}
  ];
  return {results,saves,checks,passed:checks.filter(c=>c.pass).length,failed:checks.filter(c=>!c.pass).length,actualNetwork:0,actualFilesystemWrites:0};
}
module.exports={run};
if(require.main===module){const fs=require('node:fs');run(fs.readFileSync(process.argv[2]||'utils/notificationsAPI.js','utf8'),fs.readFileSync(process.argv[3]||'status/status.html','utf8')).then(r=>{console.log(JSON.stringify(r,null,2));process.exitCode=r.failed?1:0;}).catch(e=>{console.error(e);process.exitCode=2;});}
