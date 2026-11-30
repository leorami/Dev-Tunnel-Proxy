'use strict';
// Synthetic Status inventory: no owner data, service, or route mutation.
const test=require('node:test');
const assert=require('node:assert/strict');
const {projectApplicationCards}=require('../../utils/status-application-projection.cjs');
const report={
 metadata:{
  '/alpha/':{sourceFile:'apps/alpha.conf'},
  '/alpha/settings/':{sourceFile:'apps/alpha.conf'},
  '/alpha/mcp':{sourceFile:'apps/alpha.conf'},
  '/.well-known/oauth-authorization-server/alpha':{sourceFile:'apps/alpha.conf'},
  '/.well-known/oauth-protected-resource/alpha/mcp':{sourceFile:'apps/alpha.conf'},
  '/beta/':{sourceFile:'apps/beta.conf'},
  '/oauth-console/':{sourceFile:'apps/oauth-console.conf'},
  '/status-board/':{sourceFile:'apps/status-board.conf'},
  '/.well-known/oauth-authorization-server':{sourceFile:'shared/gateway.conf'},
  '/_next/static/fixture.js':{sourceFile:'shared/gateway.conf'},
  '/gamma/':{sourceFile:'apps/multi.conf'},
  '/delta/':{sourceFile:'apps/multi.conf'},
  '/.well-known/oauth-protected-resource':{sourceFile:'apps/multi.conf'}
 },
 summary:{localhost:{
  '/alpha/':{status:503},'/alpha/mcp':{status:404},
  '/beta/':{status:200},'/.well-known/oauth-authorization-server':{status:404}
 },ngrok:{'/alpha/':{status:503},'/beta/':{status:200}}}
};
test('default cards are apps, not discovery endpoints, framework assets, or child routes',()=>{
 const out=projectApplicationCards(report);
 assert.equal(out.ok,true);
 assert.deepEqual(out.cards.map(c=>c.route).sort(),['/alpha/','/beta/','/delta/','/gamma/','/oauth-console/','/status-board/']);
 const a=out.cards.find(c=>c.route==='/alpha/');
 assert.deepEqual(a.details.map(x=>x.route).sort(),['/.well-known/oauth-authorization-server/alpha','/.well-known/oauth-protected-resource/alpha/mcp','/alpha/mcp','/alpha/settings/']);
 assert.equal(a.primaryReadings.localhost,503);
 assert.equal(a.primaryReadings.ngrok,503);
 assert.equal(a.details.find(x=>x.route==='/alpha/mcp').readings.localhost,404);
 const b=out.cards.find(c=>c.route==='/beta/');
 assert.equal(b.primaryReadings.localhost,200);
 assert.equal(b.details.length,0);
});
test('ambiguous technical ownership is preserved in infrastructure, not guessed',()=>{
 const out=projectApplicationCards(report);
 assert.deepEqual(out.infrastructure.map(x=>x.route).sort(),['/.well-known/oauth-authorization-server','/.well-known/oauth-protected-resource','/_next/static/fixture.js']);
 assert.equal(out.infrastructure.find(x=>x.route==='/.well-known/oauth-authorization-server').readings.localhost,404);
 const paths=[...out.cards.flatMap(c=>[c.route,...c.details.map(d=>d.route)]),...out.infrastructure.map(x=>x.route)];
 assert.equal(new Set(paths).size,paths.length);
 assert.deepEqual(paths.sort(),Object.keys(report.metadata).sort());
});
test('same path prefix in another configuration cannot imply ownership',()=>{
 const out=projectApplicationCards({metadata:{
  '/alpha/':{sourceFile:'apps/alpha.conf'},
  '/alpha/mcp':{sourceFile:'apps/other.conf'},
  '/.well-known/oauth-authorization-server/alpha':{sourceFile:'apps/other.conf'}
 },summary:{}});
 assert.deepEqual(out.cards.map(x=>x.route),['/alpha/']);
 assert.deepEqual(out.infrastructure.map(x=>x.route).sort(),['/.well-known/oauth-authorization-server/alpha','/alpha/mcp']);
});
test('do not hide an unfamiliar real service or invent readings from malformed rows',()=>{
 const out=projectApplicationCards({metadata:{
  '/status-workbench':{},'/apiary/':{},'/unfamiliar/deep/service':{},'/':{}
 },summary:{localhost:{'/status-workbench':{status:'503'},'/apiary/':{status:999}}}});
 assert.equal(out.ok,true);
 assert.deepEqual(out.cards.map(c=>c.route).sort(),['/','/apiary/','/status-workbench','/unfamiliar/deep/service']);
 assert.deepEqual(out.cards.find(c=>c.route==='/apiary/').primaryReadings,{});
});
test('projection is read-only and no raw configuration or transport payload leaks into cards',()=>{
 const value={metadata:{'/app/':{sourceFile:'/private/fixture.conf',upstream:'PRIVATE_UPSTREAM'}},summary:{localhost:{'/app/':{status:200,body:'PRIVATE_BODY'}}}};
 const before=JSON.stringify(value);
 const out=projectApplicationCards(value);
 assert.equal(JSON.stringify(value),before);
 assert.doesNotMatch(JSON.stringify(out),/PRIVATE_|\/private\/fixture/);
 assert.equal(projectApplicationCards({metadata:[],summary:{}}).ok,false);
});

test('preserve the existing synthetic browser local-proxy target label',()=>{
 const out=projectApplicationCards({metadata:{'/alpha/':{}},summary:{'local-proxy':{'/alpha/':{status:503}}}});
 assert.equal(out.cards[0].primaryReadings['local-proxy'],503);
});

test('a transport error is typed and never copies the producer error text',()=>{
 const out=projectApplicationCards({metadata:{'/alpha/':{sourceFile:'apps/alpha.conf',upstream:'http://secret.invalid'}},summary:{'local-proxy':{'/alpha/':{error:'connect ECONNREFUSED 10.9.8.7 secret'}}}});
 assert.equal(out.ok,true);
 assert.equal(out.cards[0].primaryReadings['local-proxy'],undefined);
 assert.deepEqual(out.cards[0].signals['local-proxy'],{kind:'transport_error'});
 assert.equal(out.cards[0].attention,'unknown');
 assert.doesNotMatch(JSON.stringify(out),/ECONNREFUSED|10\.9\.8\.7|secret|apps\/alpha/);
});

test('http 2xx is not health and a raw 404 is not downtime',()=>{
 const out=projectApplicationCards({generatedAt:'2026-01-02T11:59:00.000Z',metadata:{'/beta/':{},'/gamma/':{}},summary:{'local-proxy':{'/beta/':{status:200},'/gamma/':{status:404}}}},Date.parse('2026-01-02T12:00:00Z'));
 const beta=out.cards.find(c=>c.route==='/beta/');
 const gamma=out.cards.find(c=>c.route==='/gamma/');
 assert.equal(beta.attention,'ok-reported');
 assert.equal(gamma.attention,'reported');
 assert.equal(beta.name,'beta');
 assert.equal(out.freshness,'fresh');
});

test('an auxiliary mcp failure warns without calling the application down',()=>{
 const out=projectApplicationCards({metadata:{'/alpha/':{sourceFile:'apps/alpha.conf'},'/alpha/mcp':{sourceFile:'apps/alpha.conf'}},summary:{'local-proxy':{'/alpha/':{status:200},'/alpha/mcp':{status:404}}}});
 const card=out.cards[0];
 assert.equal(card.attention,'warning');
 assert.notEqual(card.attention,'failing');
});

test('a report larger than the measured headroom is partial instead of discarded',()=>{
 const metadata={};
 for(let i=0;i<513;i++) metadata['/app-'+i+'/']={sourceFile:'apps/app-'+i+'.conf'};
 const out=projectApplicationCards({metadata,summary:{}});
 assert.equal(out.ok,true);
 assert.equal(out.partial,true);
 assert.equal(out.omitted,1);
 assert.equal(out.cards.length,512);
});
