import { requireThat, type Json } from './contracts.js';

export async function readText2Sql(response: Response): Promise<Json> {
  requireThat(response.headers.get('content-type')?.includes('text/event-stream'), 'invalid_response', 'Text2SQL接口未返回SSE事件流。');
  requireThat(response.body, 'invalid_response', 'Text2SQL事件流为空。');
  const reader=response.body!.getReader(), decoder=new TextDecoder();
  let buffer='', bytes=0, complete=false, answer='', clarification='', threadId: string | null=null;
  const sql: string[]=[], resultSets: unknown[]=[];
  const events: Json[]=[];
  let eventCount=0, awaitingInput=false;
  const diagnostics=()=>({external_request_id:threadId,data:{sql,result_sets:resultSets,partial_report:answer,clarification,stream:{bytes,event_count:eventCount,report_complete:complete,awaiting_input:awaitingInput,events}}});
  const consume=(block:string)=>{
    const lines=block.split('\n').filter(line=>line.startsWith('data:')).map(line=>line.slice(5).trimStart());
    if(!lines.length) return;
    let event: Json;
    try { event=JSON.parse(lines.join('\n')); } catch { throw {code:'invalid_json',message:'Text2SQL事件不是有效JSON。'}; }
    requireThat(event && typeof event==='object', 'invalid_response', 'Text2SQL事件格式错误。');
    requireThat(!event.error && !event.errorMessage, 'invalid_response', 'Text2SQL服务报告执行错误，请核对外部任务。');
    eventCount++;
    events.push({node:event.nodeName??null,type:event.textType??null,event_type:event.eventType??null,complete:event.complete===true,awaiting_input:event.awaitingInput===true,sequence:event.sequence??null,text_length:typeof event.text==='string'?event.text.length:0});
    if(events.length>100) events.shift();
    if(event.awaitingInput===true) awaitingInput=true;
    if(event.threadId) threadId=String(event.threadId);
    if(event.textType==='SQL' && typeof event.text==='string' && !sql.includes(event.text.trim())) sql.push(event.text.trim());
    if(event.textType==='RESULT_SET' && typeof event.text==='string') {
      let result: Json;
      try {result=JSON.parse(event.text);} catch {throw {code:'invalid_json',message:'Text2SQL结果集不是有效JSON。'};}
      requireThat(!result.resultSet?.errorMsg,'invalid_response','Text2SQL数据库查询失败。'); resultSets.push(result);
    }
    if(event.nodeName==='ClarificationNode' && event.textType==='TEXT' && typeof event.text==='string' && !event.timingOnly) clarification+=event.text;
    // Domus emits ASK_CLARIFICATION inside a ConversationPlan JSON event, so
    // event.awaitingInput stays false. Treat the plan itself as the ask.
    if(event.nodeName==='ConversationPlan' && event.textType==='JSON' && typeof event.text==='string') {
      try {
        const plan: Json=JSON.parse(event.text);
        if(plan.threadId && !threadId) threadId=String(plan.threadId);
        const operation=plan.plan?.operation, status=plan.status;
        if(operation==='ASK_CLARIFICATION' || status==='CLARIFICATION') {
          awaitingInput=true;
          const question=plan.plan?.clarificationQuestion ?? plan.message;
          if(typeof question==='string' && question.trim() && !clarification.includes(question)) clarification+=question;
        }
      } catch { /* The plan text is diagnostic only when it is not JSON. */ }
    }
    if(event.nodeName==='ReportGeneratorNode') {
      if(event.textType==='MARK_DOWN' && typeof event.text==='string') answer+=event.text;
      if(event.complete===true) complete=true;
    }
    // Some deployed Text2SQL flows finish at SqlExecuteNode instead of emitting
    // a separate ReportGeneratorNode. FINAL_ANSWER is the terminal report text.
    if(event.nodeName==='SqlExecuteNode' && event.textType==='FINAL_ANSWER' && typeof event.text==='string') answer+=event.text;
    if(event.nodeName==='SqlExecuteNode' && event.complete===true) complete=true;
  };
  try {
    while(true) {
      const chunk=await reader.read();
      if(chunk.done) break;
      bytes+=chunk.value.byteLength;requireThat(bytes<=8000000,'invalid_response','Text2SQL响应超过8MB限制。');
      buffer+=decoder.decode(chunk.value,{stream:true});buffer=buffer.replace(/\r\n/g,'\n');
      let boundary: number;
      while((boundary=buffer.indexOf('\n\n'))>=0) {consume(buffer.slice(0,boundary));buffer=buffer.slice(boundary+2);}
    }
    buffer+=decoder.decode();if(buffer.trim())consume(buffer);
    if(awaitingInput) return {status:'needs_human',answer:clarification.trim() || '上游要求补充信息，但未提供追问正文，请核对原系统。',...diagnostics(),error:{code:'text2sql_awaiting_input',message:'Text2SQL接口要求补充信息；请根据外部任务核对，不能视为查询完成。'}};
    requireThat(answer.trim(),'text2sql_missing_report','Text2SQL流已结束，但未收到报告内容。');
    requireThat(complete,'text2sql_missing_completion','Text2SQL已收到部分报告，但缺少报告完成标记。');
    return {status:'succeeded',answer,data:{sql,result_sets:resultSets,report:answer},external_request_id:threadId,references:[]};
  } catch (error: any) {
    throw Object.assign(new Error(error?.message??'Text2SQL事件流中断，结果未确认。'),{code:error?.code??'text2sql_stream_interrupted',diagnostics:diagnostics()});
  } finally {await reader.cancel().catch(()=>{});reader.releaseLock();}
}
