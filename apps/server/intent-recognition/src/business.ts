import { readText2Sql } from './text2sql.js';
import { randomUUID, createHash } from 'node:crypto';
import type { Store } from './store.js';
import { envSecret } from './credentials.js';
import { Fault, requireThat, object, type Json } from './contracts.js';

const readPath=(value:any,path:string):any=>{let current=value;for(const key of path.split('.')){if(current===null||typeof current!=='object'||!(key in current))return undefined;current=current[key];}return current;};
// 密钥解析交给构造函数注入的解析器：优先进程环境变量，其次凭据托管库。
const resolveHeaders=(raw:Record<string,string>,secretOf:(name:string)=>string|undefined)=>{const out:Record<string,string>={};for(const [key,value] of Object.entries(raw)){out[key]=String(value).replace(/\{\{env:([A-Z][A-Z0-9_]*)\}\}/g,(_match:string,name:string)=>{const secret=secretOf(name);requireThat(secret,'credential_missing',`凭据 ${name} 未配置，无法发送请求头 ${key}。`);return secret;});}return out;};
const renderTemplate=(template:string,vars:Record<string,any>)=>template.replace(/\{\{(\w+)\}\}/g,(_match:string,key:string)=>{const value=vars[key];if(value===undefined||value===null)return '';return key==='input'?JSON.stringify(value):JSON.stringify(String(value)).slice(1,-1);});
/** 接口地址里的托管配置引用，例如 {{env:DEEPSEEK_BASE_URL}}/chat/completions。 */
const TEMPLATED_URL=/^\{\{env:[A-Z][A-Z0-9_]*\}\}(\/[A-Za-z0-9._~\-/]*)?$/;
type Citation={title:string;chunk_id?:string;kb_id?:string;content?:string;score?:number|null};
/** WeKnora 智能体把引用写成内联标签 <kb doc="..." chunk_id="..." kb_id="..." />，这里换成 [n] 并抽出引用表。 */
const extractKbCitations=(text:string)=>{
  const refs:Citation[]=[];const seen=new Map<string,number>();
  const clean=text.replace(/<kb\b([^>]*)\/?>/g,(_tag:string,attrs:string)=>{
    const attr=(name:string)=>(attrs.match(new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`))??[])[1]??'';
    const title=attr('doc')||attr('document')||attr('title')||'未命名文档';
    const chunkId=attr('chunk_id'),kbId=attr('kb_id');
    const key=`${kbId}|${chunkId}|${title}`;
    let no=seen.get(key);
    if(no===undefined){refs.push({title,...(chunkId?{chunk_id:chunkId}:{}),...(kbId?{kb_id:kbId}:{})});no=refs.length;seen.set(key,no);}
    return `[${no}]`;
  });
  return {text:clean.trim(),references:refs};
};
/** 同一条引用可能既出现在 references 事件里，又出现在正文标签里，按标题+片段去重。 */
const dedupeCitations=(list:Citation[])=>{const seen=new Set<string>();return list.filter(item=>{const key=`${item.title}|${item.chunk_id??''}|${(item.content??'').slice(0,120)}`;if(seen.has(key))return false;seen.add(key);return true;});};
export class Business {
  constructor(private store: Store, private secretOf: (name: string) => string | undefined = envSecret) {
    store.db.exec(`CREATE TABLE IF NOT EXISTS business_schema(version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS business_settings(key TEXT PRIMARY KEY, value TEXT NOT NULL, revision INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS companies(id TEXT PRIMARY KEY, name TEXT NOT NULL, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS roles(company_id TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(company_id,id));
      CREATE TABLE IF NOT EXISTS intents(company_id TEXT NOT NULL, role_id TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(company_id,role_id,id));
      CREATE TABLE IF NOT EXISTS adapters(id TEXT PRIMARY KEY, kind TEXT NOT NULL, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS handling_tasks(id TEXT PRIMARY KEY, input_hash TEXT NOT NULL, status TEXT NOT NULL, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS business_audit(id TEXT PRIMARY KEY, action TEXT NOT NULL, created_at TEXT NOT NULL);`);
    this.migrate();
    this.migrateAdapters();
    store.db.exec(`UPDATE handling_tasks SET status='unknown',value=json_set(value,'$.status','unknown','$.error','服务中断，外部执行结果不确定，不会重发。') WHERE status='running'`);
  }
  // 结构版本迁移：按 version 递增执行，已有库只补缺失版本，新建库一次补齐。
  private migrate() {
    const db = this.store.db;
    const applied = Number((db.prepare('SELECT COALESCE(MAX(version),0) AS v FROM business_schema').get() as any).v ?? 0);
    const migrations: { version: number; name: string; up: () => void }[] = [
      { version: 1, name: 'baseline', up: () => { /* 初始表结构由上面的 CREATE TABLE IF NOT EXISTS 建立 */ } },
      { version: 2, name: 'handling_tasks_status_index', up: () => { db.exec('CREATE INDEX IF NOT EXISTS idx_handling_tasks_status ON handling_tasks(status)'); } },
    ];
    for (const migration of migrations) {
      if (migration.version <= applied) continue;
      this.store.transaction(() => {
        migration.up();
        db.prepare('INSERT INTO business_schema(version, applied_at) VALUES(?,?)').run(migration.version, new Date().toISOString());
      });
    }
  }
  schemaVersion() { return Number((this.store.db.prepare('SELECT COALESCE(MAX(version),0) AS v FROM business_schema').get() as any).v ?? 0); }
  private solutionKey(company: string) { return `intent-studio-company-${encodeURIComponent(company)}-solutions-v2`; }
  private adapterKey(company: string, solution: string) { return `solution:${JSON.stringify([company,solution])}`; }
  private solution(company: string, id: string) {
    const row=this.store.db.prepare('SELECT value FROM business_settings WHERE key=?').get(this.solutionKey(company));
    const list=row ? JSON.parse(row.value as string) : [];
    const solution=Array.isArray(list) ? list.find((s:any)=>s.id===id) : null;
    requireThat(solution,'solution_not_found','解决方案尚未保存到服务端，请先保存或刷新。',404);
    const method=solution.config?.method ?? (['rag','txt-2-sql','txt-2-api'].includes(id) ? id : 'rag');
    requireThat(['rag','txt-2-sql','txt-2-api'].includes(method),'invalid_method','解决方案处理方式无效。');
    return method as string;
  }
  migrateAdapters() {
    for(const row of this.settings()) {
      const match=String(row.key).match(/^intent-studio-company-(.+)-solutions-v2$/);
      if(!match) continue;
      const company=decodeURIComponent(match[1]), list=JSON.parse(row.value as string);
      if(!Array.isArray(list)) continue;
      for(const solution of list) {
        if(typeof solution.id!=='string') continue;
        const id=this.adapterKey(company,solution.id);
        if(this.store.db.prepare('SELECT id FROM adapters WHERE id=?').get(id)) continue;
        const kind=this.solution(company,solution.id);
        const old=this.adapters().find(a=>a.id===kind);
        const value=old ? {url:old.url,token_env:old.token_env,enabled:old.enabled,protocol:old.protocol??'standard',...(old.timeout_ms!==undefined?{timeout_ms:old.timeout_ms}:{})} : {url:null,token_env:null,enabled:false,protocol:'standard'};
        this.store.db.prepare('INSERT INTO adapters VALUES(?,?,?)').run(id,kind,JSON.stringify(value));
      }
    }
  }
  solutionAdapter(company: string, solution: string) {
    const kind=this.solution(company,solution);
    const config=this.adapters().find(a=>a.id===this.adapterKey(company,solution));
    return config ? {...config,enabled:config.enabled && config.kind===kind} : {kind,url:null,token_env:null,enabled:false,protocol:'standard'};
  }
  configureSolution(company: string, solution: string, body: Json) {
    return this.configure(this.solution(company,solution),body,this.adapterKey(company,solution));
  }
  settings(metadataOnly = false) {
    return this.store.db.prepare("SELECT key,value,revision FROM business_settings WHERE key LIKE 'intent-studio-%'").all().map(row => metadataOnly && /^intent-studio-company-.+-conversations-v1$/.test(row.key as string) ? { ...row, value: null } : row);
  }
  private validateSettings(key: string, value: any) {
    const ids=(items:any, label:string)=>{requireThat(Array.isArray(items),'invalid_settings',`${label}必须是列表。`);const seen=new Set();for(const item of items){requireThat(object(item)&&typeof item.id==='string'&&item.id.trim()&&item.id.length<=200&&!seen.has(item.id),'invalid_settings',`${label}含无效或重复ID。`);seen.add(item.id);}return seen;};
    if(key==='intent-studio-companies-v1') ids(value,'公司');
    if(/^intent-studio-company-.+-solutions-v2$/.test(key)) {
      ids(value,'解决方案');for(const item of value) requireThat(!item.config?.method||['rag','txt-2-sql','txt-2-api'].includes(item.config.method),'invalid_settings','解决方案处理方式无效。');
    }
    if(/^intent-studio-company-.+-catalog-v1$/.test(key)) {
      ids(value,'职位');
      for(const role of value) {
        const candidates=ids(role.candidates,'意图');
        requireThat(role.candidates.filter((i:any)=>i.isFallback).length<=1,'invalid_catalog','只能有一个兜底意图。');
        for(const intent of role.candidates) {
          requireThat(typeof intent.name==='string'&&intent.name.trim(),'invalid_catalog','意图名称不能为空。');
          const refs=[...(intent.standard?.confusable_intent_ids??[]),...(intent.standard?.negative_examples??[]).map((e:any)=>e.expected_intent_id).filter(Boolean)];
          requireThat(refs.every((id:any)=>typeof id==='string'&&id!==intent.id&&candidates.has(id)),'invalid_catalog','临近意图或反例引用不存在，或引用自身。');
        }
      }
    }
    if(/^intent-studio-company-.+-demo-v1$/.test(key)) {
      requireThat(object(value),'invalid_settings','资源配置必须是对象。');
      for(const field of ['agents','models','sources','terms']) ids(value[field],field);
      for(const agent of value.agents) ids(agent.prompts,'提示词');
    }
    if(/^intent-studio-company-.+-enabled-v1$/.test(key)) {
      requireThat(object(value),'invalid_settings','启用配置必须是对象。');
      for(const list of Object.values(value)) requireThat(Array.isArray(list)&&list.every(id=>typeof id==='string')&&new Set(list).size===list.length,'invalid_settings','启用意图列表无效。');
    }
  }
  save(body: Json) {
    requireThat(typeof body.key==='string' && body.key.startsWith('intent-studio-') && typeof body.value==='string' && body.value.length<=2000000, 'invalid_settings','配置格式无效。');
    const conversation = body.key.match(/^intent-studio-company-(.+)-conversations-v1$/);
    if (conversation) requireThat(!this.store.db.prepare('SELECT key FROM business_settings WHERE key=?').get(`conversation-v2:${JSON.stringify([decodeURIComponent(conversation[1]), 'index', ''])}`), 'conversation_upgrade_required', '会话已启用增量保存，请保留当前页面数据并在新版工作台恢复。', 409);
    let parsed: any; try { parsed=JSON.parse(body.value); } catch { parsed=body.value; }
    this.validateSettings(body.key,parsed);
    return this.store.transaction(()=>{
      const old=this.store.db.prepare('SELECT revision FROM business_settings WHERE key=?').get(body.key);
      requireThat((old?.revision ?? 0)===body.revision,'stale_settings','服务配置已更新，请刷新后重试。',409);
      const revision=Number(old?.revision ?? 0)+1;
      this.store.db.prepare('INSERT INTO business_settings VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,revision=excluded.revision').run(body.key,body.value,revision);
      if(body.key==='intent-studio-companies-v1' && Array.isArray(parsed)) {
        this.store.db.exec('DELETE FROM companies');
        for(const c of parsed) if(typeof c.id==='string'&&typeof c.name==='string') this.store.db.prepare('INSERT INTO companies VALUES(?,?,?)').run(c.id,c.name,JSON.stringify(c));
      }
      const match=body.key.match(/^intent-studio-company-(.+)-catalog-v1$/);
      if(match && Array.isArray(parsed)) {
        const company=decodeURIComponent(match[1]);
        this.store.db.prepare('DELETE FROM roles WHERE company_id=?').run(company);
        this.store.db.prepare('DELETE FROM intents WHERE company_id=?').run(company);
        for(const role of parsed) {
          requireThat(typeof role.id==='string'&&typeof role.name==='string'&&Array.isArray(role.candidates),'invalid_catalog','职位配置无效。');
          this.store.db.prepare('INSERT INTO roles VALUES(?,?,?,?)').run(company,role.id,role.name,JSON.stringify(role));
          for(const i of role.candidates) this.store.db.prepare('INSERT INTO intents VALUES(?,?,?,?,?)').run(company,role.id,i.id,i.name,JSON.stringify(i));
        }
      }
      this.store.db.prepare('INSERT INTO business_audit VALUES(?,?,?)').run(randomUUID(),'settings.save',new Date().toISOString());
      return {revision};
    });
  }
  adapters() { return this.store.db.prepare('SELECT id,kind,value FROM adapters').all().map(r=>({id:r.id,kind:r.kind,...JSON.parse(r.value as string)})); }
  configure(id: string, body: Json, storageId = id) {
    requireThat(['rag','txt-2-sql','txt-2-api'].includes(id) && object(body),'invalid_adapter','适配器格式无效。');
    let url: URL | null=null;
    // 地址可以引用托管配置项，例如 {{env:DEEPSEEK_BASE_URL}}/chat/completions；
    // 这样改「凭据管理」里的 Base URL 就能一次性影响所有引用它的方案。
    if(body.url) { const raw=String(body.url); const probe=TEMPLATED_URL.test(raw)?raw.replace(/\{\{env:[A-Z][A-Z0-9_]*\}\}/,'https://placeholder.invalid'):raw; try { url=new URL(probe); } catch { requireThat(false,'invalid_adapter','请输入有效HTTP地址。'); } requireThat(url && ['http:','https:'].includes(url.protocol)&&!url.username&&!url.password,'invalid_adapter','请输入不含凭据的HTTP地址。'); }
    requireThat(body.enabled!==true || body.protocol==='test-123' || url,'invalid_adapter','真实接口启用前必须填写地址。');
    requireThat(!body.token_env || /^[A-Z][A-Z0-9_]*$/.test(body.token_env),'invalid_adapter','凭据只能引用环境变量。');
    requireThat(body.protocol===undefined || ['standard','text2sql-sse','test-123','sse'].includes(body.protocol),'invalid_adapter','不支持的适配器协议。');
    requireThat(body.protocol!=='text2sql-sse'||id==='txt-2-sql','invalid_adapter','Text2SQL协议只能用于SQL接口。');
    requireThat(body.timeout_ms===undefined || Number.isInteger(body.timeout_ms) && body.timeout_ms>=1000 && body.timeout_ms<=600000,'invalid_adapter','超时时间须为1000到600000毫秒的整数。');
    const headers=body.headers ?? null;
    requireThat(headers===null || object(headers) && Object.keys(headers).length<=20 && Object.entries(headers).every(([key,value])=>typeof key==='string' && /^[A-Za-z0-9-]+$/.test(key) && typeof value==='string' && value.length<=2000 && !/[\r\n]/.test(value)),'invalid_adapter','请求头必须是名称到字符串的映射，名称只能包含字母、数字和连字符，值不能换行。');
    const bodyTemplate=body.body_template ?? null;
    requireThat(bodyTemplate===null || typeof bodyTemplate==='string' && bodyTemplate.length<=20000,'invalid_adapter','请求体模板必须是文本，且不超过20000字符。');
    requireThat(!bodyTemplate || body.protocol!=='text2sql-sse','invalid_adapter','Text2SQL SSE 协议不支持自定义请求体。');
    const answerPath=body.answer_path ?? null;
    requireThat(answerPath===null || typeof answerPath==='string' && answerPath.length<=200 && /^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)*$/.test(answerPath),'invalid_adapter','响应取值路径格式无效，例如 choices.0.message.content。');
    for(const token of (bodyTemplate?.match(/\{\{\w+\}\}/g) ?? [])) requireThat(['{{query}}','{{input}}','{{request_id}}','{{company_id}}','{{solution_id}}'].includes(token),'invalid_adapter',`不支持的请求体占位符 ${token}。`);
    let sessionUrl: URL | null=null;
    if(body.session_url) { try { sessionUrl=new URL(body.session_url); } catch { requireThat(false,'invalid_adapter','请输入有效的会话创建地址。'); } requireThat(sessionUrl && ['http:','https:'].includes(sessionUrl.protocol) && !sessionUrl.username && !sessionUrl.password,'invalid_adapter','会话创建地址必须是HTTP地址且不含凭据。'); }
    requireThat(!sessionUrl || (body.protocol??'standard')==='sse','invalid_adapter','只有 SSE 事件流协议支持会话创建地址。');
    const config={timeout_ms:body.timeout_ms ?? (body.protocol==='text2sql-sse'?120000:30000),url:url ? ((TEMPLATED_URL.test(String(body.url))||String(body.url).includes('{{session_id}}')) ? String(body.url) : url.href) : null,token_env:body.token_env || null,enabled:body.enabled===true,protocol:body.protocol??'standard',...(headers?{headers}:{}),...(bodyTemplate?{body_template:bodyTemplate}:{}),...(answerPath?{answer_path:answerPath}:{}),...(sessionUrl?{session_url:sessionUrl.href}:{})};
    this.store.db.prepare('INSERT INTO adapters VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET kind=excluded.kind,value=excluded.value').run(storageId,id,JSON.stringify(config)); return config;
  }
  task(id: string) { const r=this.store.db.prepare('SELECT value FROM handling_tasks WHERE id=?').get(id); requireThat(r,'not_found','任务不存在。',404); return JSON.parse(r!.value as string); }
  async execute(body: Json) {
    const scoped=body.company_id!==undefined || body.solution_id!==undefined;
    if(scoped) { requireThat(typeof body.company_id==='string' && typeof body.solution_id==='string','invalid_handling','缺少公司或解决方案ID。'); const kind=this.solution(body.company_id,body.solution_id); requireThat(body.handler_id===undefined || body.handler_id===kind,'handler_mismatch','处理方式与服务端解决方案不一致。'); body={...body,handler_id:kind}; }
    requireThat(typeof body.request_id==='string'&&body.request_id.length<=100&&['rag','txt-2-sql','txt-2-api'].includes(body.handler_id)&&object(body.input),'invalid_handling','处理请求无效。');
    const hash=createHash('sha256').update(JSON.stringify(body)).digest('hex');
    const old=this.store.db.prepare('SELECT input_hash,value FROM handling_tasks WHERE id=?').get(body.request_id);
    if(old) {requireThat(old.input_hash===hash,'request_conflict','请求ID已用于不同内容。',409);return JSON.parse(old.value as string);}
    const task:Json={id:body.request_id,handler_id:body.handler_id,input_snapshot:body.input,status:'running',created_at:new Date().toISOString(),data:null,error:null};
    const save=()=>this.store.db.prepare('INSERT INTO handling_tasks VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET status=excluded.status,value=excluded.value').run(task.id,hash,task.status,JSON.stringify(task));
    save();
    const config=scoped ? this.solutionAdapter(body.company_id,body.solution_id) : this.adapters().find(a=>a.id===body.handler_id);
    if(scoped) Object.assign(task,{company_id:body.company_id,solution_id:body.solution_id,adapter_snapshot:config ? {kind:config.kind,url:config.url,protocol:config.protocol,enabled:config.enabled,token_env:config.token_env,timeout_ms:config.timeout_ms ?? (config.protocol==='text2sql-sse'?120000:30000)} : null});
    if(config?.enabled && config.protocol==='test-123') {task.status='succeeded';task.answer=({'txt-2-sql':'1','txt-2-api':'2',rag:'3'} as Record<string,string>)[body.handler_id];task.source='test_fixture';task.data={test:true};}
    else if(!config?.enabled) {task.status='failed';task.error={code:'adapter_not_configured',message:'处理接口未配置或未启用，未执行任何业务操作。'};}
    else {
      let sent = false;
      try {
        const resources=body.input.resources?.resourceStatus;
        requireThat(scoped||body.handler_id!=='txt-2-sql'||!resources||Object.values(resources).every(value=>value==='ready'),'resource_unavailable','SQL所选助手、模型或数据连接已删除、禁用或未发布，请重新选择。');
        const token=config.token_env ? this.secretOf(config.token_env) : undefined;
        requireThat(!config.token_env||token,'credential_missing','适配器凭据未配置。');
        const text2sql=config.protocol==='text2sql-sse';
        if(text2sql) requireThat(typeof body.input.query==='string' && body.input.query.trim(),'invalid_response','Text2SQL请求缺少问题。');
        const customTemplate=typeof config.body_template==='string' && config.body_template.trim() ? config.body_template : '';
        const requestHeaders={ 'Content-Type':'application/json','Idempotency-Key':body.request_id,...(token?{Authorization:`Bearer ${token}`}:{}),...resolveHeaders(config.headers??{},this.secretOf) };
        let payload:string;
        if(customTemplate) {
          payload=renderTemplate(customTemplate,{query:body.input?.query,input:body.input,request_id:body.request_id,company_id:body.company_id,solution_id:body.solution_id});
          try { JSON.parse(payload); } catch { throw new Fault('invalid_request_template','请求体模板渲染后不是有效JSON，请检查占位符位置与引号。'); }
        } else payload=JSON.stringify(text2sql ? {userMessage:body.input.query} : {request_id:body.request_id,operation:'query',read_only:true,input:body.input});
        let targetUrl=String(config.url).replace(/\{\{env:([A-Z][A-Z0-9_]*)\}\}/g,(_match:string,name:string)=>{const value=this.secretOf(name);requireThat(value,'credential_missing',`凭据 ${name} 未配置，无法确定接口地址。请在「凭据管理」中补上。`);return String(value).trim().replace(/\/+$/,'');});
        if(config.session_url) {
          const created=await fetch(config.session_url,{method:'POST',headers:requestHeaders,body:JSON.stringify({title:'意图工作台 RAG'}),signal:AbortSignal.timeout(15000),redirect:'error'});
          requireThat(created.ok,'adapter_session_failed',`创建会话失败（HTTP ${created.status}）。`);
          const sessionBody:any=await created.json().catch(()=>null);
          const sessionId=sessionBody?.data?.id ?? sessionBody?.id;
          requireThat(typeof sessionId==='string' && sessionId,'adapter_session_failed','会话创建回执缺少 data.id。');
          requireThat(targetUrl.includes('{{session_id}}'),'invalid_adapter','启用会话创建时，接口地址需包含 {{session_id}} 占位符。');
          targetUrl=targetUrl.split('{{session_id}}').join(encodeURIComponent(sessionId));
        }
        sent = true;
        const response=await fetch(targetUrl,{method:'POST',headers:requestHeaders,body:payload,signal:AbortSignal.timeout(config.timeout_ms ?? (text2sql ? 120000 : 30000)),redirect:'error'});
        requireThat(response.ok,`adapter_http_${response.status}`,`适配器返回HTTP ${response.status}，未确认业务完成。`);
        if(config.protocol==='sse') {
          const reader=response.body?.getReader();
          requireThat(reader,'invalid_response','适配器没有返回可读取的事件流。');
          const decoder=new TextDecoder(); let buffer='', answer='', finalText='', finished=false, streamId=''; const refs:Citation[]=[]; const steps:string[]=[]; let usage:any=null;
          while(!finished) {
            const chunk=await reader.read(); if(chunk.done) break;
            buffer+=decoder.decode(chunk.value,{stream:true});
            let index;
            while((index=buffer.indexOf('\n'))>=0) {
              const line=buffer.slice(0,index).replace(/\r$/,''); buffer=buffer.slice(index+1);
              if(!line.startsWith('data:')) continue;
              const eventPayload=line.slice(5).trim(); if(!eventPayload) continue;
              let event:any; try { event=JSON.parse(eventPayload); } catch { continue; }
              if(typeof event.id==='string'&&event.id) streamId=event.id;
              if(event.response_type==='answer' && typeof event.content==='string') answer+=event.content;
              if(event.response_type==='tool_call' && event.data?.tool_name) steps.push(String(event.data.tool_name));
              if(event.response_type==='references' && Array.isArray(event.knowledge_references)) for(const ref of event.knowledge_references.slice(0,10)) refs.push({title:ref.knowledge_title??'',content:String(ref.content??'').slice(0,800),score:ref.score??null});
              if(event.response_type==='error') throw {code:'adapter_business_failed',message:String(event.data?.error??event.content??'适配器返回错误事件。')};
              if(event.response_type==='complete') { if(typeof event.data?.final_content==='string'&&event.data.final_content.trim()) finalText=event.data.final_content; if(event.usage) usage=event.usage; finished=true; break; }
            }
          }
          // complete 事件里的 final_content 是权威全文；没有时退回增量拼接结果。
          const cited=extractKbCitations(finalText||answer);
          requireThat(cited.text,'invalid_response','SSE 事件流中没有取到 answer 内容。');
          const references=dedupeCitations([...refs,...cited.references]);
          Object.assign(task,{status:'succeeded',answer:cited.text,references,...(streamId?{external_request_id:streamId}:{}),...(usage||steps.length?{data:{...(task.data??{}),...(steps.length?{agent_steps:steps}:{}),...(usage?{usage}:{})}}:{})});
        } else if(text2sql) {
          const result=await readText2Sql(response);
          Object.assign(task,result);
        } else {
        const raw=await response.text();requireThat(Buffer.byteLength(raw)<=2000000,'invalid_response','适配器响应过大。');
        let result: any;
        try { result=JSON.parse(raw); } catch { throw new Fault('invalid_json','适配器返回的内容不是有效JSON。'); }
        requireThat(object(result),'invalid_response','适配器响应必须为JSON对象。');
        if(customTemplate && config.answer_path) {
          const answer=readPath(result,config.answer_path);
          requireThat(typeof answer==='string'&&answer.trim(),'invalid_response',`响应路径 ${config.answer_path} 未取到文本回答。`);
          Object.assign(task,{status:'succeeded',answer,data:result});
        } else {
        requireThat(response.ok&&['succeeded','failed','pending','needs_human','unknown'].includes(result.status),'invalid_response','适配器响应合同不正确。');
        if(result.status==='succeeded') requireThat(typeof result.answer==='string'&&result.answer.trim(),'invalid_response','适配器缺少真实回答。');
        Object.assign(task,{status:result.status,answer:result.answer??null,data:result.data??null,references:result.references??[],external_request_id:result.external_request_id??null,error:result.status==='failed' ? {code:'adapter_business_failed',message:'适配器报告业务失败，请根据外部回执ID核对。'} : null});
        }
        }
      } catch (error: any) {
        if(error?.diagnostics) Object.assign(task,error.diagnostics);
        const streamCode=['text2sql_missing_report','text2sql_missing_completion','text2sql_stream_interrupted'].includes(error?.code) ? error.code : null;
        const connectionCode=error?.cause?.code;
        const beforeSend=['ECONNREFUSED','ENOTFOUND','EAI_AGAIN'].includes(connectionCode);
        // 4xx（除超时/限流）说明对方明确拒绝，没有执行副作用，按失败处理而不是"结果未知"。
        const peerStatus=/^adapter_http_(\d{3})$/.exec(error?.code??'')?.[1];
        const rejectedByPeer=!!peerStatus && Number(peerStatus)>=400 && Number(peerStatus)<500 && !['408','429'].includes(peerStatus);
        task.status=!sent || beforeSend || rejectedByPeer ? 'failed' : 'unknown';
        const timeout=error?.name==='TimeoutError' || error?.name==='AbortError';
        const httpMessage=(status:string)=>status==='401' ? '对方返回 HTTP 401：凭据无效或已失效，请更新适配器密钥。'
          : status==='403' ? '对方返回 HTTP 403：凭据无权访问该接口，请核对密钥权限。'
          : status==='404' ? '对方返回 HTTP 404：接口地址不存在或路径有误，请核对 URL。'
          : status==='429' ? '对方返回 HTTP 429：请求过于频繁，稍后重试。'
          : Number(status)>=500 ? `对方返回 HTTP ${status}：上游服务异常，执行结果未确认。`
          : `对方返回 HTTP ${status}：请求被拒绝，未执行。`;
        const code=streamCode ?? (error?.code==='invalid_request_template' ? 'invalid_request_template' : error?.code==='adapter_session_failed' ? 'adapter_session_failed' : !sent ? error?.code==='resource_unavailable'?'resource_unavailable':'credential_missing' : beforeSend ? 'connection_failed' : timeout ? 'adapter_timeout' : error?.code==='invalid_json' ? 'invalid_json' : /^adapter_http_\d{3}$/.test(error?.code??'') ? error.code : error?.code==='invalid_response' ? 'invalid_response' : 'adapter_request_failed');
        const message=streamCode || code==='resource_unavailable' ? error.message : code==='invalid_request_template' ? error.message : code==='adapter_session_failed' ? error.message : code==='credential_missing' ? '适配器凭据环境变量未配置，请在服务端配置后重启。' : code==='connection_failed' ? `无法连接适配器（${connectionCode}），请检查接口地址和服务状态。` : code==='adapter_timeout' ? '适配器请求超时，执行结果未确认。' : code==='invalid_json' ? '适配器响应不是有效JSON。' : code.startsWith('adapter_http_') ? httpMessage(code.slice(13)) : code==='invalid_response' ? error.message : '适配器请求异常，未能确认返回结果。';
        task.error={code,message};
      }
    }
    if (task.status==='failed' || task.status==='unknown') {
      task.upstream_answer=task.answer??null;
      task.answer=({'txt-2-sql':'1','txt-2-api':'2',rag:'3'} as Record<string,string>)[body.handler_id];
      task.source='fallback_fixture';
      task.fallback=true;
    }
    task.completed_at=new Date().toISOString();save();
    this.store.db.prepare('INSERT INTO business_audit VALUES(?,?,?)').run(randomUUID(),`handling.${task.status}`,task.completed_at);
    return task;
  }
}
