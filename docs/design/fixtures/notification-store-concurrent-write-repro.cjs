/* DESIGN-only source fixture. Intentionally RED on #382; no real files or network.
 * node docs/design/fixtures/notification-store-concurrent-write-repro.cjs utils/notificationsAPI.js
 */
'use strict';
function run(source){
 const start=source.indexOf('function ensureDir('),end=source.indexOf('function sendJson(',start);
 if(start<0||end<0)throw Error('Legacy seam changed; adapt harness, not acceptance condition');
 let raw=JSON.stringify({routes:{studio:{notifications:[]},workshop:{notifications:[]}}}),writes=0;
 const fs={readFileSync:()=>raw,mkdirSync(){},writeFileSync(_path,value){raw=value;writes++;}};
 const api=new Function('fs','path','STORE_PATH',source.slice(start,end)+'\nreturn {readStore,writeStore};')(fs,{dirname:()=>'/fictional'},'fixture');
 const a=api.readStore().store,b=api.readStore().store;
 a.routes.studio.notifications.push({id:'studio-rule'});
 b.routes.workshop.notifications.push({id:'workshop-rule'});
 const first=api.writeStore(a);let second=null,rejected=false;
 try{second=api.writeStore(b);}catch{rejected=true;}
 const final=api.readStore().store;
 const pass=rejected||final.routes.studio.notifications.some(n=>n.id==='studio-rule');
 return {pass,firstAcknowledged:first.routes.studio.notifications.length===1,secondAcknowledged:!!second,final,writes,actualFilesystemWrites:0,actualNetwork:0};
}
module.exports={run};
if(require.main===module){const r=run(require('node:fs').readFileSync(process.argv[2]||'utils/notificationsAPI.js','utf8'));console.log(JSON.stringify(r,null,2));process.exitCode=r.pass?0:1;}
