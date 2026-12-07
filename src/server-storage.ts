import { ConversationClient, conversationCompany, conversationSummary, recoveryCopy } from './conversation-storage';
import type { ConversationStore } from './conversations';

let queue=Promise.resolve();
const errors=new Map<string,Error>();
const clients=new Map<string,ConversationClient>();
const cache=new Map<string,ConversationStore>();
let writeConversation: ((key:string,store:ConversationStore)=>void) | undefined;
let pending=0;
let recoveryQueue=Promise.resolve();
const recoveryVersions=new Map<string,number>();
function preserveRecovery(action:()=>Promise<unknown>) {
  const saved=recoveryQueue.then(action);
  recoveryQueue=saved.then(()=>{},()=>{});
  return saved;
}
export function getServerSetting(key: string) { const store=cache.get(key); return store ? JSON.stringify(store) : localStorage.getItem(key); }
export async function saveConversationState(key: string, store: ConversationStore) {
  if(!writeConversation) throw new Error('会话存储尚未就绪，请保留页面。');
  writeConversation(key,store);
  await flushServerStorage();
}
export async function loadConversationHistory(key: string, id: string) {
  const client=clients.get(key);
  if(!client) throw new Error('会话存储尚未就绪，请保留页面。');
  return client.history(id);
}
// 只报和本次保存相关的错误：别的键（例如某个会话）没同步成功，不应该让这次的编辑看起来失败。
export async function flushServerStorage(keys?: string[]) {
  let current: Promise<void>;
  do {current=queue;await current;} while(current!==queue);
  const error = keys?.length ? keys.map(key=>errors.get(key)).find(Boolean) : errors.values().next().value;
  if(error) throw error;
}
export async function saveServerSetting(key: string, value: string) {
  localStorage.setItem(key,value);
  await flushServerStorage([key]);
}
// SQLite is authoritative; localStorage stores only a small conversation directory.
let connection: Promise<void> | null = null;
let ready = false;
export const serverStorageReady = () => ready;
/**
 * 幂等连接。登录开启时首屏这次请求会是 401，调用方拿到 code=unauthorized 后可以先渲染登录页，
 * 登录成功再刷新页面重连；重复调用不会把 Storage.setItem 二次打补丁。
 */
export function connectServerStorage() {
  if (!connection) connection = connect().then(() => { ready = true; }).catch(error => { connection = null; throw error; });
  return connection;
}
async function connect() {
  const original=Storage.prototype.setItem;
  const relevant=(key:string)=>key.startsWith('intent-studio-')&&!/auth|account|preset|seed|applied/.test(key);
  const localCopies=new Map<string,ConversationStore>();
  for(const key of Object.keys(localStorage)) if(conversationCompany(key)!==null) {
    const raw=localStorage.getItem(key);
    if(!raw) continue;
    const parsed=JSON.parse(raw);
    if(parsed.storageVersion===2) continue;
    // Preserve the old tab's full cache before reading or replacing anything remotely.
    await recoveryCopy(`${key}:original`,raw);
    await recoveryCopy(key,{pending:true,store:parsed});
    localCopies.set(key,parsed);
  }
  const response=await fetch('/api/business/settings?conversation_metadata=1');
  if(!response.ok) {
    // 401/403 不是服务坏了，是还没登录：交给页面先渲染登录框，登录后刷新重连。
    if(response.status===401||response.status===403) throw Object.assign(new Error('需要登录后才能加载工作台数据。'),{code:'unauthorized'});
    throw new Error('服务端配置不可用，请检查10231服务后刷新。');
  }
  const rows: {key:string;value:string|null;revision:number}[]=await response.json();
  const revisions=new Map(rows.map(row=>[row.key,row.revision]));
  const remoteKeys=new Set(rows.map(row=>row.key));
  // Include companies whose v2 directory exists but never had a legacy full-store row.
  const companiesRow=rows.find(row=>row.key==='intent-studio-companies-v1');
  const companies=companiesRow?.value ? JSON.parse(companiesRow.value) : [];
  const conversationKeys=new Set([...localCopies.keys(),...rows.filter(row=>conversationCompany(row.key)!==null).map(row=>row.key),...companies.map((company:{id:string})=>`intent-studio-company-${encodeURIComponent(company.id)}-conversations-v1`)]);
  for(const key of Object.keys(localStorage)) if(relevant(key)&&conversationCompany(key)===null&&!remoteKeys.has(key)&&rows.length) localStorage.removeItem(key);
  for(const row of rows) if(relevant(row.key)&&conversationCompany(row.key)===null&&row.value!==null) original.call(localStorage,row.key,row.value);
  for(const key of conversationKeys) {
    const client=new ConversationClient(conversationCompany(key)!); clients.set(key,client);
    let store=await client.initialize();
    const copy=await recoveryCopy(key);
    if(copy?.pending&&copy.store) {
      store=await client.recover(store,copy.store);
      await recoveryCopy(key,{pending:true,store});
      // A failed recovery remains visible and retryable after the app opens.
      try { await client.save(store); await recoveryCopy(key,{pending:false,store}); }
      catch(error) { errors.set(key,error instanceof Error?error:new Error('会话恢复尚未同步。')); }
    }
    cache.set(key,store);original.call(localStorage,key,conversationSummary(store));
  }
  const status=document.createElement('div');status.setAttribute('role','status');Object.assign(status.style,{position:'fixed',bottom:'12px',left:'12px',zIndex:'99999',background:'#fff3cd',padding:'10px',display:'none'});document.body.append(status);
  const report=()=>{const error=errors.values().next().value;status.textContent=error?`未同步到数据库：${error.message.replace(/[。.]$/, '')}。请保留页面并重试；会话上传前会先保存浏览器恢复副本。`:'';status.style.display=error?'block':'none';};
  const persist=(key:string,value:string|ConversationStore)=>{
    pending++;
    const company=conversationCompany(key);
    const store=company!==null ? typeof value==='string' ? JSON.parse(value) as ConversationStore : value : null;
    const version=(recoveryVersions.get(key)??0)+1;recoveryVersions.set(key,version);
    // Backup is independent of slow network writes; older acknowledgements cannot erase a newer draft.
    const backup=store ? preserveRecovery(()=>recoveryCopy(key,{pending:true,store})) : Promise.resolve();
    void backup.catch(()=>{});
    queue=queue.then(async()=>{
      if(company!==null && store) {
        await backup;
        let client=clients.get(key);
        if(!client) {client=new ConversationClient(company);await client.initialize();clients.set(key,client);}
        await client.save(store);
        await preserveRecovery(async()=>{if(recoveryVersions.get(key)===version) await recoveryCopy(key,{pending:false,store});});
      } else {
        // 版本号被别处推进（其他标签页、或本页开着时服务端又写过）会返回 409；先取最新版本再重试一次，
        // 避免整页必须刷新才能继续编辑。
        const put=()=>fetch('/api/business/settings',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({key,value,revision:revisions.get(key)??0})});
        let r=await put();
        if(r.status===409) {
          const fresh=await fetch('/api/business/settings').then(response=>response.json()).catch(()=>null);
          const row=Array.isArray(fresh)?fresh.find((item:{key?:string;revision?:number})=>item.key===key):null;
          if(row&&typeof row.revision==='number') { revisions.set(key,row.revision); r=await put(); }
        }
        const data=await r.json();if(!r.ok) throw new Error(data.error?.message??'服务端保存失败');revisions.set(key,data.revision);
      }
      errors.delete(key);
    }).catch(error=>{errors.set(key,error instanceof Error?error:new Error('服务端保存失败'));}).finally(()=>{pending--;report();});
  };
  writeConversation=(key,store)=>{
    cache.set(key,store);original.call(localStorage,key,conversationSummary(store));persist(key,store);
  };
  Storage.prototype.setItem=function(key,value){
    if(this===localStorage&&conversationCompany(key)!==null) writeConversation!(key,JSON.parse(value));
    else {original.call(this,key,value);if(this===localStorage&&relevant(key))persist(key,value);}
  };
  if(!rows.length) for(const key of Object.keys(localStorage)) if(relevant(key)&&conversationCompany(key)===null) persist(key,localStorage.getItem(key)!);
  report();
  // Recovery conflicts must not prevent opening the preserved conversation.
  await queue;
  window.addEventListener('beforeunload',event=>{if(pending || errors.size){event.preventDefault();}});
}
