import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {Store} from '../apps/server/intent-recognition/dist/store.js';
import {Business} from '../apps/server/intent-recognition/dist/business.js';

test('SQLite business settings normalize catalogs, reject stale updates and survive reopening',()=>{
 const file=join(mkdtempSync(join(tmpdir(),'intent-business-')),'test.sqlite');let store=new Store(file);let b=new Business(store);
 b.save({key:'intent-studio-company-test-catalog-v1',revision:0,value:JSON.stringify([{id:'r',name:'Role',candidates:[{id:'i',name:'Intent'}]}])});
 assert.equal(store.db.prepare('SELECT count(*) n FROM intents').get().n,1);
 assert.throws(()=>b.save({key:'intent-studio-company-test-catalog-v1',revision:0,value:'[]'}),/更新/);
 store.close();store=new Store(file);b=new Business(store);assert.equal(b.settings()[0].revision,1);store.close();
});
test('unconfigured execution returns labeled fallback, idempotent retries never execute twice',async()=>{
 const store=new Store(join(mkdtempSync(join(tmpdir(),'intent-business-')),'test.sqlite'));const b=new Business(store);
 const body={request_id:'one',handler_id:'rag',input:{query:'q'}};const r=await b.execute(body);
 assert.equal(r.status,'failed');assert.equal(r.answer,'3');assert.equal(r.source,'fallback_fixture');assert.equal(r.error.code,'adapter_not_configured');assert.deepEqual(await b.execute(body),r);
 await assert.rejects(()=>b.execute({...body,input:{query:'other'}}),/请求ID/);store.close();
});
test('configured adapter receives query-only contract and returns actual response with references',async()=>{
 let calls=0;const server=createServer(async(req,res)=>{let raw='';for await(const c of req)raw+=c;const body=JSON.parse(raw);assert.equal(body.read_only,true);calls++;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({status:'succeeded',answer:'actual response',references:[{document_id:'doc'}]}));});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const store=new Store(join(mkdtempSync(join(tmpdir(),'intent-business-')),'test.sqlite'));const b=new Business(store);
 try {b.configure('rag',{url:`http://127.0.0.1:${server.address().port}`,enabled:true});const body={request_id:'two',handler_id:'rag',input:{query:'q'}};assert.equal((await b.execute(body)).answer,'actual response');await b.execute(body);assert.equal(calls,1);}finally{store.close();await new Promise(r=>server.close(r));}
});

test('adapter failures preserve safe diagnostic codes without exposing response bodies',async()=>{
 const server=createServer((req,res)=>{if(req.url==='/http'){res.writeHead(503);res.end('secret-upstream-body');}else res.end('not-json');});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const store=new Store(join(mkdtempSync(join(tmpdir(),'intent-errors-')),'test.sqlite'));const b=new Business(store);
 try {
  const absent=await b.execute({request_id:'absent',handler_id:'rag',input:{}});assert.equal(absent.error.code,'adapter_not_configured');assert.equal(absent.status,'failed');
  for(const [path,code] of [['http','adapter_http_503'],['json','invalid_json']]) {
   b.configure('rag',{url:`http://127.0.0.1:${server.address().port}/${path}`,enabled:true});
   const task=await b.execute({request_id:path,handler_id:'rag',input:{}});assert.equal(task.error.code,code);assert.equal(task.status,'unknown');assert.ok(!JSON.stringify(task).includes('secret-upstream-body'));
  }
  b.configure('rag',{url:`http://127.0.0.1:${server.address().port}`,enabled:true,token_env:'INTENT_TEST_MISSING_CREDENTIAL_2026'});
  const task=await b.execute({request_id:'missing-key',handler_id:'rag',input:{}});assert.equal(task.error.code,'credential_missing');assert.equal(task.status,'failed');
 }finally{store.close();await new Promise(r=>server.close(r));}
});

test('all three handlers support handler-specific fixed test responses',async()=>{
 const store=new Store(join(mkdtempSync(join(tmpdir(),'intent-123-')),'test.sqlite'));const b=new Business(store);
 try{for(const kind of ['rag','txt-2-sql','txt-2-api']){
  b.configure(kind,{url:'http://127.0.0.1:1/never-called',enabled:true,protocol:'test-123'});
  const result=await b.execute({request_id:kind,handler_id:kind,input:{query:'test'}});
  assert.equal(result.status,'succeeded');assert.equal(result.answer,{'txt-2-sql':'1','txt-2-api':'2',rag:'3'}[kind]);assert.equal(result.source,'test_fixture');
 }}finally{store.close();}
});
