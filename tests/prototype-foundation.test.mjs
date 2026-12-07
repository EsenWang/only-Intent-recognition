import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'vite';
import {Store} from '../apps/server/intent-recognition/dist/store.js';
import {Business} from '../apps/server/intent-recognition/dist/business.js';
import {JevRelay} from '../apps/server/intent-recognition/dist/provider.js';
import {MODEL,validateResponse} from '../apps/server/intent-recognition/dist/contracts.js';

const vite=await createServer({server:{middlewareMode:true},appType:'custom'});
const {initialDemoStore,attachExecution,normalizeResourceReferences}=await vite.ssrLoadModule('/src/demoStore.ts');
const {companyPresetTemplates}=await vite.ssrLoadModule('/src/companyPresets.ts');
const {createConversation,appendConversationTurn,conversationInput}=await vite.ssrLoadModule('/src/conversations.ts');
const {taskStepsForTurn}=await vite.ssrLoadModule('/src/TestTaskTimeline.tsx');
const {requestBoundSolutionAnswers}=await vite.ssrLoadModule('/src/solutionExecution.ts');
const storage=await vite.ssrLoadModule('/src/server-storage.ts');
await vite.close();

function temporaryBusiness(t){const dir=mkdtempSync(join(tmpdir(),'prototype-'));const store=new Store(join(dir,'test.sqlite'));t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true});});return new Business(store);}

test('business saves reject duplicate IDs and dangling intent references without changing the prior revision',t=>{
 const b=temporaryBusiness(t);const key='intent-studio-company-test-catalog-v1';
 const valid=[{id:'role',name:'Role',candidates:[{id:'a',name:'A'},{id:'b',name:'B'}]}];b.save({key,revision:0,value:JSON.stringify(valid)});
 const invalid=structuredClone(valid);invalid[0].candidates[0].standard={confusable_intent_ids:['missing']};
 assert.throws(()=>b.save({key,revision:1,value:JSON.stringify(invalid)}),/引用/);
 assert.throws(()=>b.save({key,revision:1,value:JSON.stringify([...valid,...valid])}),/重复ID/);
 assert.equal(b.settings().find(s=>s.key===key).revision,1);
});

test('resource snapshots carry actual enabled prompts and selected metadata and remain immutable',()=>{
 const store=initialDemoStore('manufacturing-demo');const role=companyPresetTemplates('manufacturing-demo')[0];
 const agent=store.agents.find(a=>a.status==='published');const model=store.models.find(m=>m.kind!=='embedding');const source=store.sources.find(s=>s.enabled);
 agent.modelId=model.id;agent.sourceId=source.id;agent.prompts=[{id:'enabled',name:'Selected',content:'Real configured text',priority:1,enabled:true},{id:'disabled',name:'Unused',content:'Do not send',priority:2,enabled:false}];
 const match={...role.candidates[0],agentId:agent.id,solutionIds:['txt-2-sql']};
 const execution=attachExecution([match],store)[0].execution;
 assert.deepEqual(execution.prompts.map(p=>p.content),['Real configured text']);assert.equal(execution.model.id,model.id);assert.equal(execution.source.id,source.id);
 const before=JSON.stringify(execution);agent.prompts[0].content='Changed';if(source.tables[0])source.tables[0].label='Changed';assert.equal(JSON.stringify(execution),before);
 const broken=normalizeResourceReferences({...store,models:[],sources:[]});assert.equal(broken.agents.find(a=>a.id===agent.id).modelId,'');assert.equal(broken.agents.find(a=>a.id===agent.id).sourceId,'');
 const unavailable=attachExecution([match],{...store,agents:store.agents.map(a=>({...a,status:'offline'})),models:[],sources:[]})[0].execution;
 assert.equal(unavailable.resourceStatus.agent,'missing');assert.equal(unavailable.resourceStatus.model,'missing');assert.equal(unavailable.resourceStatus.source,'missing');
});

test('SQL cannot send a real request with unavailable resource snapshots',async t=>{
 const b=temporaryBusiness(t);b.configure('txt-2-sql',{enabled:true,url:'http://127.0.0.1:1/not-called'});
 const r=await b.execute({request_id:'invalid-resource',handler_id:'txt-2-sql',input:{query:'test',resources:{resourceStatus:{agent:'missing',model:'ready',source:'ready'}}}});
 assert.equal(r.status,'failed');assert.equal(r.error.code,'resource_unavailable');assert.equal(r.input_snapshot.query,'test');
});

test('handling failure, unknown and clarification remain separate from the recognized turn and genuine history',async()=>{
 const original=globalThis.fetch;
 try {
  const role=companyPresetTemplates('manufacturing-demo')[0];const match={...role.candidates[0],solutionIds:['rag']};const result={query:'Recognized question',matches:[match],solutionStates:[{id:'rag',enabled:true}]};
  let conversation=appendConversationTurn(createConversation(role,true),result);const id=conversation.turns[0].id;
  for(const status of ['failed','unknown','needs_human']) {
   globalThis.fetch=async()=>new Response(JSON.stringify({id:'task',status,answer:status==='needs_human'?'补充日期':null,error:{code:'error',message:'Not completed'},adapter_snapshot:{protocol:'standard'}}));
   const answers=await requestBoundSolutionAnswers(result,[{id:'rag',name:'RAG',config:{method:'rag'}}],new AbortController().signal,'test');
   conversation.turns[0].solutionAnswers=answers;
   assert.equal(conversation.turns[0].id,id);assert.equal(conversation.turns[0].result.query,'Recognized question');assert.equal(answers[0].taskId,'task');assert.equal(answers[0].adapterSnapshot.protocol,'standard');
   const steps=taskStepsForTurn(conversation.turns[0]);assert.equal(steps[0].status,'完成');assert.equal(steps.some(s=>s.id==='answer'),false);assert.equal(steps[1].status,status==='failed'?'失败':status==='unknown'?'结果未知':'待补充');
   assert.equal(conversationInput(conversation).currentHistory.includes('补充日期'),false);
  }
  conversation.turns[0].solutionAnswers=[{answer:'FIXTURE_SENTINEL',demo:true,status:'succeeded'}];assert.equal(conversationInput(conversation).currentHistory.includes('FIXTURE_SENTINEL'),false);
  globalThis.fetch=async()=>{throw new Error('connection interrupted');};
  const unknown=await requestBoundSolutionAnswers(result,[{id:'rag',name:'RAG',config:{method:'rag'}}],new AbortController().signal,'test');assert.equal(unknown[0].status,'unknown');assert.ok(unknown[0].taskId);
 }finally{globalThis.fetch=original;}
});

test('Jev transport validates success and distinguishes key quota, timeout, and malformed receipts',async()=>{
 const original=globalThis.fetch;const p=new JevRelay();const request={model:MODEL,state:'test',questions:{intent:{type:'choice',criteria:{one:'One',two:'Two'}}}};
 try {
  globalThis.fetch=async(_url,opts)=>{assert.equal(JSON.parse(opts.body).model,'typesafe/jev-1.13');return new Response(JSON.stringify({model:MODEL,answers:{intent:{type:'choice',choice:'one',probabilities:{one:0.9,two:0.1},confidence:0.8}}}));};
  assert.equal(validateResponse(await p.call(request,'test-token'),request).choice,'one');
  globalThis.fetch=async()=>new Response(JSON.stringify({error:{metadata:{limit_source:'openrouter_key_limit'}}}),{status:403});
  await assert.rejects(()=>p.call(request,'test-token'),e=>e.code==='http_403'&&e.message.includes('额度'));
  globalThis.fetch=async()=>{throw new DOMException('timeout','TimeoutError');};await assert.rejects(()=>p.call(request,'test-token'),e=>e.code==='unknown_send'&&e.unknown);
  globalThis.fetch=async()=>new Response('invalid');await assert.rejects(()=>p.call(request,'test-token'),e=>e.code==='protocol_error');
  assert.throws(()=>validateResponse({model:MODEL,answers:{intent:{type:'choice',choice:'one',probabilities:{one:1,two:0}}}},request),/概率|置信度/);
 }finally{globalThis.fetch=original;}
});

test('server storage waits for acknowledgement, reports failed saves, retries safely, and bootstraps a new browser',async()=>{
 const names=['Storage','localStorage','document','window','fetch'];const originals=Object.fromEntries(names.map(n=>[n,globalThis[n]]));
 class BrowserStorage {getItem(key){return this[key]??null;}setItem(key,value){this[key]=value;}removeItem(key){delete this[key];}}
 const elements=[];let release;let writes=0;let fail=false;const key='intent-studio-company-test-solutions-v2';const remoteValue='[{"id":"server-only"}]';
 globalThis.Storage=BrowserStorage;globalThis.localStorage=new BrowserStorage();
 globalThis.document={createElement:()=>({style:{},setAttribute(){}}),body:{append:e=>elements.push(e)}};globalThis.window={addEventListener(){}};
 globalThis.fetch=async(_url,opts)=>{
  if(!opts)return new Response(JSON.stringify([{key,value:remoteValue,revision:4}]));
  const body=JSON.parse(opts.body);writes++;if(writes===1)await new Promise(r=>{release=r;});
  if(fail)return new Response(JSON.stringify({error:{message:'database unavailable'}}),{status:503});
  assert.equal(body.revision,writes===1||writes===2?4:5);return new Response(JSON.stringify({revision:body.revision+1}));
 };
 try {
  await storage.connectServerStorage();assert.equal(localStorage.getItem(key),remoteValue);
  let saved=false;fail=true;const first=storage.saveServerSetting(key,'[]').then(()=>{saved=true;});await new Promise(r=>setTimeout(r,0));assert.equal(saved,false);release();await assert.rejects(()=>first,/database unavailable/);assert.equal(saved,false);assert.equal(elements[0].style.display,'block');
  fail=false;await storage.saveServerSetting(key,'[]');assert.equal(elements[0].style.display,'none');await storage.saveServerSetting(key,'[]');
 }finally{for(const name of names){if(originals[name]===undefined)delete globalThis[name];else globalThis[name]=originals[name];}}
});
