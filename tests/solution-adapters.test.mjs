import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {Store} from '../apps/server/intent-recognition/dist/store.js';
import {Business} from '../apps/server/intent-recognition/dist/business.js';
import {RecognitionService} from '../apps/server/intent-recognition/dist/service.js';
import {ContractFixture} from '../apps/server/intent-recognition/dist/provider.js';
import {createHttpServer} from '../apps/server/intent-recognition/dist/server.js';

function setup(t) {
 const directory=mkdtempSync(join(tmpdir(),'solution-adapters-'));
 const file=join(directory,'test.sqlite');const store=new Store(file);const business=new Business(store);
 t.after(()=>{store.close();rmSync(directory,{recursive:true,force:true});});
 return {store,business,directory};
}
function catalog(b,company,solutions,revision=0) {
 return b.save({key:`intent-studio-company-${encodeURIComponent(company)}-solutions-v2`,revision,value:JSON.stringify(solutions.map(([id,method])=>({id,config:{method}})))});
}
const request=(company,solution,id=crypto.randomUUID())=>({request_id:id,company_id:company,solution_id:solution,input:{query:'test'}});

test('same-type solution adapters and companies route independently and retain snapshots',async t=>{
 const {business:b}=setup(t);const calls=[];
 const upstream=createServer(async(req,res)=>{let raw='';for await(const c of req)raw+=c;const body=JSON.parse(raw);calls.push(req.url);assert.equal(body.operation,'query');assert.equal(body.read_only,true);assert.equal(body.company_id,undefined);assert.equal(req.headers['idempotency-key'],body.request_id);res.end(JSON.stringify({status:'succeeded',answer:req.url}));});
 await new Promise(r=>upstream.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>upstream.close(r)));
 const base=`http://127.0.0.1:${upstream.address().port}`;
 catalog(b,'one',[['a','txt-2-sql'],['b','txt-2-sql']]);catalog(b,'two',[['a','txt-2-sql']]);
 for(const [company,id,path] of [['one','a','a'],['one','b','b'],['two','a','other']]) b.configureSolution(company,id,{enabled:true,url:`${base}/${path}`,protocol:'standard'});
 const body=request('one','a');const first=await b.execute(body);assert.equal(first.answer,'/a');assert.equal(first.company_id,'one');assert.equal(first.solution_id,'a');assert.equal(first.adapter_snapshot.url,`${base}/a`);
 assert.equal((await b.execute(request('one','b'))).answer,'/b');assert.equal((await b.execute(request('two','a'))).answer,'/other');
 b.configureSolution('one','a',{enabled:true,url:`${base}/changed`});assert.deepEqual(await b.execute(body),first);assert.equal(b.task(body.request_id).adapter_snapshot.url,`${base}/a`);assert.deepEqual(calls,['/a','/b','/other']);
 await assert.rejects(()=>b.execute({...request('one','a'),handler_id:'rag'}),/不一致/);
 await assert.rejects(()=>b.execute(request('missing','a')),/尚未保存/);
});

test('test mode needs no URL or credentials; missing, disabled and changed-type configs never fall back globally',async t=>{
 const {business:b}=setup(t);
 catalog(b,'one',[['sql','txt-2-sql'],['api','txt-2-api'],['rag','rag'],['empty','rag']]);
 b.configure('rag',{protocol:'test-123',enabled:true});
 for(const [id,answer] of [['sql','1'],['api','2'],['rag','3']]) {
  b.configureSolution('one',id,{enabled:true,protocol:'test-123',token_env:'UNSET_FIXTURE_TOKEN'});
  const r=await b.execute(request('one',id));assert.equal(r.answer,answer);assert.equal(r.source,'test_fixture');
 }
 assert.equal((await b.execute(request('one','empty'))).error.code,'adapter_not_configured');
 b.configureSolution('one','rag',{enabled:false,protocol:'test-123'});assert.equal((await b.execute(request('one','rag'))).status,'failed');
 catalog(b,'one',[['sql','rag']],1);assert.equal((await b.execute(request('one','sql'))).status,'failed');
 assert.throws(()=>b.configureSolution('one','sql',{enabled:true,protocol:'standard'}),/地址/);
 assert.throws(()=>b.configureSolution('one','sql',{enabled:true,url:'https://user:password@example.invalid/'}),/凭据/);
 assert.throws(()=>b.configureSolution('one','sql',{enabled:true,protocol:'text2sql-sse',url:'http://127.0.0.1/'}),/只能/);
 assert.equal((await b.execute({request_id:'legacy',handler_id:'rag',input:{}})).answer,'3');
});

test('startup migration copies globals once, preserves independent edits and survives reopening',async t=>{
 const {business:b,store}=setup(t);
 for(const kind of ['rag','txt-2-sql','txt-2-api']) b.configure(kind,{enabled:true,protocol:'test-123'});
 catalog(b,'公司/一',[['s','txt-2-sql'],['a','txt-2-api'],['r','rag']]);
 b.migrateAdapters();assert.equal(b.solutionAdapter('公司/一','s').enabled,true);
 for(const [id,answer] of [['s','1'],['a','2'],['r','3']]) assert.equal((await b.execute(request('公司/一',id))).answer,answer);
 b.configureSolution('公司/一','s',{enabled:false,protocol:'standard'});b.migrateAdapters();
 const reopened=new Business(store);assert.equal(reopened.solutionAdapter('公司/一','s').enabled,false);assert.equal(reopened.solutionAdapter('公司/一','s').protocol,'standard');
 assert.equal(reopened.adapters().filter(a=>a.id==='txt-2-sql').length,1);
 catalog(b,'other',[['missing','rag']]);store.db.prepare('DELETE FROM adapters WHERE id=?').run('rag');b.migrateAdapters();assert.equal(b.solutionAdapter('other','missing').enabled,false);
 // Tuple encoding distinguishes delimiter-containing IDs.
 catalog(b,'a:b',[['c','rag']]);catalog(b,'a',[['b:c','rag']]);b.configureSolution('a:b','c',{enabled:true,protocol:'test-123'});assert.equal(b.solutionAdapter('a','b:c').enabled,false);
});

test('independent adapters preserve clarification and classify malformed responses and timeouts',async t=>{
 const {business:b}=setup(t);catalog(b,'one',[['s','rag']]);
 const upstream=createServer((req,res)=>{if(req.url==='/wait')return;if(req.url==='/bad')return res.end('invalid-json');res.end(JSON.stringify({status:'needs_human',answer:'请补充日期',external_request_id:'external-1'}));});
 await new Promise(r=>upstream.listen(0,'127.0.0.1',r));t.after(()=>{upstream.closeAllConnections();return new Promise(r=>upstream.close(r));});
 const base=`http://127.0.0.1:${upstream.address().port}`;
 b.configureSolution('one','s',{enabled:true,url:`${base}/clarify`});const pending=await b.execute(request('one','s'));assert.equal(pending.status,'needs_human');assert.equal(pending.answer,'请补充日期');assert.equal(pending.external_request_id,'external-1');
 b.configureSolution('one','s',{enabled:true,url:`${base}/bad`});const bad=await b.execute(request('one','s'));assert.equal(bad.status,'unknown');assert.equal(bad.error.code,'invalid_json');
 b.configureSolution('one','s',{enabled:true,url:`${base}/wait`});
 const timeout=AbortSignal.timeout;AbortSignal.timeout=()=>timeout(25);
 try {const result=await b.execute(request('one','s'));assert.equal(result.status,'unknown');assert.equal(result.error.code,'adapter_timeout');assert.equal(result.answer,'3');assert.equal(result.fallback,true);}finally{AbortSignal.timeout=timeout;}
});

test('HTTP solution endpoints decode IDs and enforce server-side handler selection',async t=>{
 const {business:b,store,directory}=setup(t);catalog(b,'公司/一',[['solution/one','rag']]);
 const reserve=createServer();await new Promise(r=>reserve.listen(0,'127.0.0.1',r));const port=reserve.address().port;await new Promise(r=>reserve.close(r));
 const base=`http://127.0.0.1:${port}`;const service=new RecognitionService(store,new ContractFixture(0),directory,directory,false);
 const server=createHttpServer(service,directory,base);await new Promise(r=>server.listen(port,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const path='/api/companies/'+encodeURIComponent('公司/一')+'/solutions/'+encodeURIComponent('solution/one')+'/adapter';
 const call=(path,body)=>fetch(base+path,body?{method:'PUT',headers:{'Content-Type':'application/json',Origin:base},body:JSON.stringify(body)}:{});
 assert.equal((await (await call(path)).json()).enabled,false);
 assert.equal((await call(path,{protocol:'test-123',enabled:true})).status,200);
 assert.equal((await (await call(path)).json()).enabled,true);
 const execute=async body=>fetch(base+'/api/handling',{method:'POST',headers:{'Content-Type':'application/json',Origin:base},body:JSON.stringify(body)});
 assert.equal((await (await execute(request('公司/一','solution/one'))).json()).answer,'3');
 const invalid=await execute({...request('公司/一','solution/one'),handler_id:'txt-2-sql'});assert.equal(invalid.status,400);
 assert.equal((await call(path,{protocol:'standard',enabled:true})).status,400);
});

test('automatic and manual frontend execution both send explicit company and solution scope',async()=>{
 const {createServer:createViteServer}=await import('vite');
 const vite=await createViteServer({server:{middlewareMode:true},appType:'custom'});
 const originalFetch=globalThis.fetch;
 try {
  const {requestBoundSolutionAnswers,requestManualSolutionAnswer}=await vite.ssrLoadModule('/src/solutionExecution.ts');
  const sent=[];globalThis.fetch=async(_url,options)=>{sent.push(JSON.parse(options.body));return {ok:true,json:async()=>({status:'succeeded',answer:'3',source:'test_fixture'})};};
  const solution={id:'s',name:'s',config:{method:'rag'}};const match={id:'i',name:'i',solutionIds:['s']};const result={query:'test',matches:[match],solutionStates:[{id:'s',enabled:true}]};
  const automatic=await requestBoundSolutionAnswers(result,[solution],new AbortController().signal,'company-one');
  const manual=await requestManualSolutionAnswer(solution,match,result,{}, {},new AbortController().signal,'company-two');
  assert.equal(sent[0].company_id,'company-one');assert.equal(sent[1].company_id,'company-two');assert.equal(sent[0].solution_id,'s');assert.equal(sent[1].solution_id,'s');assert.equal(automatic[0].demo,true);assert.equal(manual.demo,true);
 }finally{globalThis.fetch=originalFetch;await vite.close();}
});


test('solution interfaces persist validated timeouts, execute independently of legacy resources and retain timeout snapshots',async t=>{
 const {business:b}=setup(t);catalog(b,'one',[['s','txt-2-sql']]);
 const upstream=createServer((req,res)=>res.end(JSON.stringify({status:'succeeded',answer:'independent'})));
 await new Promise(r=>upstream.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>upstream.close(r)));
 const url=`http://127.0.0.1:${upstream.address().port}/query`;
 for(const timeout_ms of [0,999,600001,1.5,'30000',null]) assert.throws(()=>b.configureSolution('one','s',{enabled:true,url,timeout_ms}),/超时/);
 b.configureSolution('one','s',{enabled:true,url,protocol:'standard',timeout_ms:17000});
 assert.equal(b.solutionAdapter('one','s').timeout_ms,17000);
 const timeout=AbortSignal.timeout;const seen=[];AbortSignal.timeout=ms=>{seen.push(ms);return timeout(ms);};
 try {
  const body={...request('one','s'),input:{query:'test',resources:{resourceStatus:{agent:'missing',model:'missing',source:'missing'}}}};
  const result=await b.execute(body);assert.equal(result.answer,'independent');assert.equal(result.adapter_snapshot.timeout_ms,17000);assert.deepEqual(seen,[17000]);
  b.configureSolution('one','s',{enabled:true,url,timeout_ms:25000});assert.equal((await b.execute(body)).adapter_snapshot.timeout_ms,17000);
 }finally{AbortSignal.timeout=timeout;}
});

test('scoped manual SQL calls no longer require local agents or models',async()=>{
 const {createServer:createViteServer}=await import('vite');const vite=await createViteServer({server:{middlewareMode:true},appType:'custom'});
 const originalFetch=globalThis.fetch;
 try {
  const {requestManualSolutionAnswer}=await vite.ssrLoadModule('/src/solutionExecution.ts');
  globalThis.fetch=async(_url,options)=>{const body=JSON.parse(options.body);assert.equal(body.company_id,'one');assert.equal(body.solution_id,'sql');return {ok:true,json:async()=>({status:'succeeded',answer:'1',source:'test_fixture'})};};
  const answer=await requestManualSolutionAnswer({id:'sql',name:'sql',config:{method:'txt-2-sql'}},{id:'intent',name:'query'},{query:'test'}, {},{agentId:'',modelId:''},new AbortController().signal,'one');
  assert.equal(answer.answer,'1');assert.equal(answer.demo,true);
 }finally{globalThis.fetch=originalFetch;await vite.close();}
});


test('fallback retains upstream status and errors, preserves valid replies, and never repeats calls',async t=>{
 const {business:b}=setup(t);catalog(b,'one',[['sql','txt-2-sql'],['api','txt-2-api'],['rag','rag']]);
 const calls=[];const upstream=createServer((req,res)=>{calls.push(req.url);if(req.url==='/bad')return res.end('bad');if(req.url==='/http'){res.statusCode=503;return res.end('down');}const status=req.url.slice(1);res.end(JSON.stringify({status,answer:status==='succeeded'?'real answer':status==='needs_human'?'clarify':status==='pending'?'working':'upstream answer'}));});
 await new Promise(r=>upstream.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>upstream.close(r)));const base=`http://127.0.0.1:${upstream.address().port}`;
 for(const [id,expected] of [['sql','1'],['api','2'],['rag','3']]) {
  for(const path of ['bad','http','failed','unknown']) {
   b.configureSolution('one',id,{enabled:true,url:`${base}/${path}`});const body=request('one',id);const r=await b.execute(body);
   assert.equal(r.answer,expected);assert.equal(r.source,'fallback_fixture');assert.equal(r.fallback,true);assert.ok(['failed','unknown'].includes(r.status));if(path==='bad')assert.equal(r.error.code,'invalid_json');
   const count=calls.length;assert.deepEqual(await b.execute(body),r);assert.equal(calls.length,count);assert.equal(b.task(body.request_id).answer,expected);
  }
  for(const [status,answer] of [['succeeded','real answer'],['needs_human','clarify'],['pending','working']]) {
   b.configureSolution('one',id,{enabled:true,url:`${base}/${status}`});const r=await b.execute(request('one',id));assert.equal(r.answer,answer);assert.equal(r.status,status);assert.equal(r.fallback,undefined);
  }
  b.configureSolution('one',id,{enabled:false});const disabled=await b.execute(request('one',id));assert.equal(disabled.answer,expected);assert.equal(disabled.error.code,'adapter_not_configured');
 }
});


test('frontend marks fallback and excludes it from genuine assistant history',async()=>{
 const {createServer:createViteServer}=await import('vite');const vite=await createViteServer({server:{middlewareMode:true},appType:'custom'});const originalFetch=globalThis.fetch;
 try {
  const {requestBoundSolutionAnswers}=await vite.ssrLoadModule('/src/solutionExecution.ts');
  const {companyPresetTemplates}=await vite.ssrLoadModule('/src/companyPresets.ts');
  const {createConversation,appendConversationTurn,conversationInput}=await vite.ssrLoadModule('/src/conversations.ts');
  const role=companyPresetTemplates('manufacturing-demo')[0],match={...role.candidates[0],solutionIds:['rag']};
  const result={query:'test',matches:[match],solutionStates:[{id:'rag',enabled:true}]};
  globalThis.fetch=async()=>new Response(JSON.stringify({id:'fallback-task',status:'unknown',answer:'FALLBACK_SENTINEL',source:'fallback_fixture',error:{code:'adapter_timeout',message:'timeout'}}));
  const answers=await requestBoundSolutionAnswers(result,[{id:'rag',name:'rag',config:{method:'rag'}}],new AbortController().signal,'one');
  assert.equal(answers[0].fallback,true);assert.equal(answers[0].demo,true);assert.equal(answers[0].status,'unknown');assert.equal(answers[0].error.code,'adapter_timeout');
  const conversation=appendConversationTurn(createConversation(role,true),result);conversation.turns[0].solutionAnswers=answers;assert.equal(conversationInput(conversation).currentHistory.includes('FALLBACK_SENTINEL'),false);
 }finally{globalThis.fetch=originalFetch;await vite.close();}
});
