/* Run: node --test tests/design/project-manifest-intake.test.cjs */
'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../../dashboard/public/index.html'),'utf8');
const start=source.indexOf('      // User-selected manifest only.');
const end=source.indexOf('      function openRouteModal(){',start);
assert(start>=0&&end>start);
function setup(){
  const ids=Object.fromEntries(['routeProjectProposal','routeProjectApply','routeProjectName','routeProjectPath','routeProjectFramework','routeProjectStatus','routeProjectFile','routeProjectAddressAssist','routeProjectPort','routeProjectHost','routeProjectAddressApply','routeProjectAddressStatus','routeName','routeBase','routeUpstream'].map(id=>[id,{value:'',textContent:'',hidden:false,disabled:false,addEventListener(){}}]));
  let invalidated=0,message='';
  const api=new Function('routeField','invalidateRouteReview','uncertainRouteMessage','let routeModalOpen=true, routeInstalling=false, routeInstallUncertain=false;\n'+source.slice(start,end)+'return {parseProjectManifest,readProjectManifest,applyProjectProposal,applyProjectAddress,resetProjectIntake,lockProjectIntake,close(){routeModalOpen=false;resetProjectIntake()},install(){routeInstalling=true;clearProjectProposal("Installation in progress.");lockProjectIntake(true)},uncertain(){routeInstallUncertain=true}}')(id=>ids[id],m=>{invalidated++;message=m},()=> 'Outcome uncertain; no automatic retry.');
  return {...api,ids,invalidated:()=>invalidated,message:()=>message};
}
const file=(data,name='package.json',size=100)=>({name,size,text:async()=>JSON.stringify(data)});
test('manifest proposes safe name/path and declared framework; not upstream',async()=>{const h=setup();await h.readProjectManifest(file({name:'studio',dependencies:{vite:'^6'}}));assert.equal(h.ids.routeProjectName.textContent,'studio');assert.equal(h.ids.routeProjectPath.textContent,'/studio/');assert.equal(h.ids.routeProjectFramework.textContent,'Vite');assert.equal(h.ids.routeName.value,'');assert.equal(h.invalidated(),0);h.applyProjectProposal();assert.equal(h.ids.routeName.value,'studio');assert.equal(h.ids.routeBase.value,'/studio/');assert.equal(h.ids.routeUpstream.value,'');assert.equal(h.invalidated(),1)});
test('existing values are preserved and unchanged proposal does not invalidate review',async()=>{const h=setup();h.ids.routeName.value='existing';h.ids.routeBase.value='/existing/';h.ids.routeUpstream.value='http://custom:1234';await h.readProjectManifest(file({name:'studio'}));h.applyProjectProposal();assert.equal(h.ids.routeName.value,'existing');assert.equal(h.ids.routeBase.value,'/existing/');assert.equal(h.ids.routeUpstream.value,'http://custom:1234');assert.equal(h.invalidated(),0)});
test('partial fill invalidates once, uncertain outcome is retained',async()=>{const h=setup();h.ids.routeName.value='existing';h.uncertain();await h.readProjectManifest(file({name:'studio'}));h.applyProjectProposal();assert.equal(h.ids.routeName.value,'existing');assert.equal(h.ids.routeBase.value,'/studio/');assert.equal(h.invalidated(),1);assert.match(h.message(),/Outcome uncertain/)});
test('bounded and malformed manifests cannot trigger suggestions',async()=>{const h=setup();let reads=0;await h.readProjectManifest({name:'package.json',size:131073,text:async()=>{reads++;return '{}'}});assert.equal(reads,0);await h.readProjectManifest({name:'secret.json',size:10,text:async()=>{reads++;return '{}'}});assert.equal(reads,0);assert.equal(h.parseProjectManifest('{'),null);assert.equal(h.parseProjectManifest('[]'),null);assert.equal(h.parseProjectManifest('x'.repeat(131073)),null);for(const name of ['<img>','../x','health','devproxy-test','foo/bar']){const r=h.parseProjectManifest(JSON.stringify({name}));assert.equal(r.name,null);assert.equal(r.path,null)}});
test('scoped names and multiple framework declarations remain explicit',()=>{const h=setup();const r=h.parseProjectManifest(JSON.stringify({name:'@team/studio',dependencies:{next:'1'},devDependencies:{vite:'2'}}));assert.equal(r.name,'team--studio');assert.equal(r.path,'/team--studio/');assert.equal(r.framework,'Next.js + Vite')});
test('later selection or modal close invalidates old async reads',async()=>{const h=setup();let resolve;const pending=h.readProjectManifest({name:'package.json',size:10,text:()=>new Promise(r=>{resolve=r})});await h.readProjectManifest(file({name:'fresh'}));resolve('{"name":"stale"}');await pending;assert.equal(h.ids.routeProjectName.textContent,'fresh');let late;const p=h.readProjectManifest({name:'package.json',size:10,text:()=>new Promise(r=>{late=r})});h.close();late('{"name":"late"}');await p;assert(h.ids.routeProjectProposal.hidden);assert(h.ids.routeProjectApply.disabled);assert.equal(h.ids.routeProjectName.textContent,'')});
test('install lock clears proposal and forbids applying or late reads',async()=>{const h=setup();let resolve;const p=h.readProjectManifest({name:'package.json',size:10,text:()=>new Promise(r=>{resolve=r})});h.install();resolve('{"name":"studio"}');await p;h.applyProjectProposal();assert(h.ids.routeProjectFile.disabled);assert(h.ids.routeProjectApply.disabled);assert.equal(h.ids.routeName.value,'');assert.equal(h.invalidated(),0)});

test('only explicit simple declared development ports become suggestions',()=>{
 const h=setup();
 const read=(script,deps={vite:'6',next:'15'})=>h.parseProjectManifest(JSON.stringify({name:'studio',dependencies:deps,scripts:{dev:script}})).port;
 for(const [script,port] of [['vite --port 5173',5173],['vite --port=8080',8080],['next dev -p 3000',3000],['next dev --port=65535',65535]])assert.equal(read(script),port);
 for(const script of ['vite','vite --port 0','vite --port 65536','vite --port $PORT','vite --port 5173 && echo yes','vite\n--port 5173','vite --port 05173','next start -p 3000','npx vite --port 5173','vite --port 3000 --port 5173'])assert.equal(read(script),null);
 assert.equal(read('vite --port 5173',{}),null);
});
test('hostname and port form an editable address only through explicit action',async()=>{
 const h=setup();await h.readProjectManifest(file({name:'studio',dependencies:{vite:'6'},scripts:{dev:'vite --port 5173'}}));
 assert(!h.ids.routeProjectAddressAssist.hidden);assert.equal(h.ids.routeProjectPort.textContent,'Port 5173');
 assert.equal(h.ids.routeUpstream.value,'');assert.equal(h.invalidated(),0);
 h.ids.routeProjectHost.value='studio-web';h.applyProjectAddress();
 assert.equal(h.ids.routeUpstream.value,'http://studio-web:5173');assert.equal(h.invalidated(),1);
 h.ids.routeProjectHost.value='another';h.applyProjectAddress();
 assert.equal(h.ids.routeUpstream.value,'http://studio-web:5173');assert.equal(h.invalidated(),1);
});
test('invalid host strings never fill the upstream or invalidate a review',async()=>{
 const h=setup();await h.readProjectManifest(file({name:'studio',dependencies:{next:'15'},scripts:{dev:'next dev -p 3000'}}));
 for(const host of ['https://x','x:80','user@x','x/path','x?query','x#hash','x y','127.1','010.0.0.1','999.1.1.1','a.123','0x7f.0.0.1','[::1]','<img>']){
  h.ids.routeProjectHost.value=host;h.applyProjectAddress();assert.equal(h.ids.routeUpstream.value,'');assert.equal(h.invalidated(),0);
 }
 h.ids.routeProjectHost.value='192.168.1.10';h.applyProjectAddress();assert.equal(h.ids.routeUpstream.value,'http://192.168.1.10:3000');
});
test('reselection clears port/host clues; lock and uncertain review remain protected',async()=>{
 const h=setup(),sample={name:'studio',dependencies:{vite:'6'},scripts:{dev:'vite --port 5173'}};
 await h.readProjectManifest(file(sample));h.ids.routeProjectHost.value='old-host';
 await h.readProjectManifest(file({name:'other'}));assert(h.ids.routeProjectAddressAssist.hidden);assert.equal(h.ids.routeProjectHost.value,'');assert.equal(h.ids.routeProjectPort.textContent,'');h.applyProjectAddress();assert.equal(h.ids.routeUpstream.value,'');
 await h.readProjectManifest(file(sample));h.ids.routeProjectHost.value='studio-web';h.uncertain();h.applyProjectAddress();assert.match(h.message(),/Outcome uncertain/);
 h.ids.routeUpstream.value='';h.install();h.applyProjectAddress();assert(h.ids.routeProjectAddressApply.disabled);assert.equal(h.ids.routeUpstream.value,'');
});
