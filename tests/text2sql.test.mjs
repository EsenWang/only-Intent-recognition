import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readText2Sql} from '../apps/server/intent-recognition/dist/text2sql.js';
const event=e=>`data:${JSON.stringify(e)}\r\n\r\n`;
function response(text){const bytes=new TextEncoder().encode(text);return new Response(new ReadableStream({start(c){for(let i=0;i<bytes.length;i+=7)c.enqueue(bytes.slice(i,i+7));c.close();}}),{headers:{'Content-Type':'text/event-stream'}});}
test('SSE split UTF8 and frames preserve report SQL result sets and completion',async()=>{
 const stream=event({textType:'SQL',text:'SELECT 1',threadId:'thread'})+event({textType:'RESULT_SET',text:JSON.stringify({resultSet:{data:[{count:420}],errorMsg:null}})})+event({nodeName:'ReportGeneratorNode',textType:'MARK_DOWN',text:'真实结果：420'})+event({nodeName:'ReportGeneratorNode',complete:true});
 const result=await readText2Sql(response(stream));assert.equal(result.answer,'真实结果：420');assert.equal(result.external_request_id,'thread');assert.equal(result.data.result_sets[0].resultSet.data[0].count,420);assert.deepEqual(result.data.sql,['SELECT 1']);
});
test('SqlExecuteNode FINAL_ANSWER is accepted as a completed report',async()=>{
 const stream=event({threadId:'sql-final',textType:'SQL',text:'SELECT 1'})+event({nodeName:'SqlExecuteNode',textType:'FINAL_ANSWER',text:'批次合格。'})+event({nodeName:'SqlExecuteNode',complete:true});
 const result=await readText2Sql(response(stream));assert.equal(result.status,'succeeded');assert.equal(result.answer,'批次合格。');assert.equal(result.external_request_id,'sql-final');
});
test('SSE interruption upstream errors and invalid events never succeed',async()=>{
 await assert.rejects(()=>readText2Sql(response(event({nodeName:'ReportGeneratorNode',textType:'MARK_DOWN',text:'partial'}))),error=>error.code==='text2sql_missing_completion' && error.diagnostics.data.partial_report==='partial');
 await assert.rejects(()=>readText2Sql(response(event({error:true,errorMessage:'private detail'}))),/执行错误/);
 await assert.rejects(()=>readText2Sql(response('data:not-json\n\n')));
});

test('missing report retains event summaries and external task id',async()=>{
 await assert.rejects(()=>readText2Sql(response(event({threadId:'external',nodeName:'OtherNode',textType:'TEXT',text:'upstream text'}))), error=>{
  assert.equal(error.code,'text2sql_missing_report');assert.equal(error.diagnostics.external_request_id,'external');assert.equal(error.diagnostics.data.stream.event_count,1);assert.equal(error.diagnostics.data.stream.events[0].node,'OtherNode');return true;
 });
});
test('awaiting input remains a human action rather than a successful query',async()=>{
 const result=await readText2Sql(response(event({threadId:'external',nodeName:'ClarificationNode',awaitingInput:true})));
 assert.equal(result.status,'needs_human');assert.equal(result.error.code,'text2sql_awaiting_input');assert.equal(result.external_request_id,'external');
});

test('clarification text is assembled and persisted as a non-success answer',async()=>{
 const result=await readText2Sql(response(event({threadId:'followup',nodeName:'ClarificationNode',textType:'TEXT',text:'请补充',awaitingInput:true})+event({nodeName:'ClarificationNode',textType:'TEXT',text:'查询日期。'})+event({nodeName:'ClarificationNode',complete:true})));
 assert.equal(result.status,'needs_human');assert.equal(result.answer,'请补充查询日期。');assert.equal(result.data.clarification,result.answer);assert.equal(result.data.stream.report_complete,false);
});
test('ConversationPlan ASK_CLARIFICATION is a real clarification, not a missing report',async()=>{
 const plan=JSON.stringify({agentId:'8',threadId:'plan-thread',plan:{operation:'ASK_CLARIFICATION',clarificationQuestion:'请补充查询范围。'},status:'CLARIFICATION',message:'请补充查询范围。'});
 const result=await readText2Sql(response(event({threadId:'outer',nodeName:'ConversationPlan',textType:'JSON',text:plan})+event({textType:'TEXT',text:null,complete:true})));
 assert.equal(result.status,'needs_human');assert.equal(result.answer,'请补充查询范围。');assert.equal(result.external_request_id,'outer');assert.equal(result.data.stream.awaiting_input,true);
});
