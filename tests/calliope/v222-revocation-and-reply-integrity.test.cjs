'use strict';
// V222: no provider or owner runtime; deferred fixture promises exercise actual revocation.
const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {createCalliopeOwnerSessionBrain}=require('../../utils/calliope-owner-session-brain.cjs');
const {createLocalOllamaComplete}=require('../../utils/calliope-local-model-complete.cjs');
const {validateGroundedReadOnlyReply}=require('../../utils/calliope-grounded-local-turn.cjs');
const GOOD=JSON.stringify({answer:'This is a read-only fixture answer.',evidenceIds:[],hypotheses:[],nextStep:'Check the documented route.'});
function deferred(){let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};}
const ask=(brain,id='fixture-A')=>brain.ask({authenticated:true,ownerSessionId:id,query:'What is known about the route?'});

test('revocation while evidence is being read prevents a new model request',async()=>{
 const entered=deferred(), evidence=deferred();let calls=0;
 const brain=createCalliopeOwnerSessionBrain({getEvidence:()=>{entered.resolve();return evidence.promise;},complete:async()=>{calls++;return GOOD;}});
 const pending=ask(brain);await entered.promise;brain.invalidate('fixture-A');evidence.resolve([]);
 const result=await pending;
 assert.equal(result.ok,false);assert.equal(result.usedAI,false);assert.equal(calls,0);
});

test('revocation during inference discards the result and cannot recreate session history',async()=>{
 const entered=deferred(), inference=deferred();const prompts=[];
 const brain=createCalliopeOwnerSessionBrain({getEvidence:async()=>[],complete:async({messages})=>{
   prompts.push(JSON.parse(messages[1].content));
   if(prompts.length===1){entered.resolve();return inference.promise;}
   return GOOD;
 }});
 const pending=ask(brain);await entered.promise;brain.invalidate('fixture-A');inference.resolve(GOOD);
 const revoked=await pending;
 assert.equal(revoked.ok,false);assert.equal(revoked.usedAI,false);
 const separate=await ask(brain,'fixture-B');assert.equal(separate.ok,true);
 // Reusing the adapter key in a synthetic fixture cannot reveal the invalidated turn.
 const subsequent=await ask(brain);assert.equal(subsequent.ok,true);
 assert.deepEqual(prompts[1].history,[]);assert.deepEqual(prompts[2].history,[]);
});

test('transport does not silently repair duplicate evidence or excess hypotheses into a valid completion',async()=>{
 const bad=JSON.stringify({answer:'This is a read-only fixture answer.',evidenceIds:['doc:test','doc:test'],hypotheses:['First possibility','Second possibility','Third possibility','Fourth possibility'],nextStep:'Check the documented route.'});
 const requestImpl=(opts,respond)=>{
  const req=new EventEmitter();req.destroy=()=>{};
  req.end=()=>{const res=new EventEmitter();res.statusCode=200;respond(res);
   queueMicrotask(()=>{res.emit('data',Buffer.from(JSON.stringify({message:{content:bad}})));res.emit('end');});
  };return req;
 };
 const complete=createLocalOllamaComplete({requestImpl});
 const raw=await complete({messages:[{role:'system',content:'fixture'},{role:'user',content:'{}'}]});
 assert.deepEqual(JSON.parse(raw),JSON.parse(bad));
 assert.equal(validateGroundedReadOnlyReply(raw,{allowedEvidenceIds:['doc:test']}).ok,false);
});
