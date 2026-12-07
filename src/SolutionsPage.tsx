import { useEffect, useState } from 'react';
import { ArrowLeft, BookOpen, Building2, Check, Database, Link2, Pencil, Plug, Plus, Save, Search, Trash2, X } from 'lucide-react';
import { CreateCard, CreationDialog } from './CreationDialogs';
import './solutions.css';
import { flushServerStorage, saveServerSetting } from './server-storage';
import { useDemo } from './DemoContext';

import { methods, restoreConfig, restoreSolutions, solutionsStorageKey, validLink, type Method, type Solution } from './solutions';

const solutionIcons = { 'txt-2-sql': Database, 'txt-2-api': Plug, rag: BookOpen };

function SolutionDialog({ solution, solutions, onClose, onSave }: { solution?: Solution; solutions: Solution[]; onClose: () => void; onSave: (solution: Solution) => Promise<void> }) {
  const [draft, setDraft] = useState({ name: solution?.name ?? '', provider: solution?.provider ?? '', description: solution?.description ?? '', tasks: solution?.tasks.join('\n') ?? '', example: solution?.example ?? '', url: solution?.url ?? '', method: restoreConfig(solution?.config, solution?.id ?? '').method });
  const [error, setError] = useState('');
  function field(key: keyof typeof draft, value: string) { setDraft(prev => ({ ...prev, [key]: value })); setError(''); }
  return <CreationDialog title={solution ? '编辑解决方法' : '创建解决方法'} onClose={onClose}>
    <form onSubmit={async event => {
      event.preventDefault();
      const name = draft.name.trim();
      const description = draft.description.trim();
      const url = draft.url.trim();
      if (!name || !description) { setError('请填写名称和说明。'); return; }
      if (solutions.some(item => item.id !== solution?.id && item.name.trim().toLowerCase() === name.toLowerCase())) { setError('已有同名解决方法，请使用其他名称。'); return; }
      if (url && !validLink(url)) { setError('请填写以 http:// 或 https:// 开头的完整链接。'); return; }
      try { await onSave({ ...solution, id: solution?.id ?? `solution-${crypto.randomUUID()}`, name, description, config: { ...restoreConfig(solution?.config, solution?.id ?? ''), method: draft.method }, provider: draft.provider.trim(), tasks: draft.tasks.split('\n').map(task => task.trim()).filter(Boolean), example: draft.example.trim(), url, mark: solution?.mark ?? Array.from(name)[0].toUpperCase(), color: solution?.color ?? ['green', 'blue', 'orange', 'purple', 'mint', 'slate'][solutions.length % 6] });
      onClose(); } catch(e) {setError(e instanceof Error?e.message:'保存失败');}
    }}>
      <div className="creation-fields">
        <label>名称 <span className="required-mark">*</span><input autoFocus required maxLength={40} value={draft.name} onChange={event => field('name', event.target.value)} placeholder="填写工具、服务或处理方式的名称"/></label>
        <label>处理类型<select value={draft.method} disabled={Boolean(solution)} onChange={event => field('method', event.target.value as Method)}>{methods.map(method => <option key={method.value} value={method.value}>{method.name}</option>)}</select><small>类型用于分类；三种类型均通过独立接口执行。已有方案保留原类型。</small></label>
        <label>提供方 <span className="optional">选填</span><input maxLength={40} value={draft.provider} onChange={event => field('provider', event.target.value)} placeholder="填写公司或团队名称"/></label>
        <label>说明 <span className="required-mark">*</span><textarea required rows={3} maxLength={600} value={draft.description} onChange={event => field('description', event.target.value)} placeholder="说明它能帮助解决什么问题"/></label>
        <label>适合处理 <span className="optional">选填</span><textarea rows={3} maxLength={1000} value={draft.tasks} onChange={event => field('tasks', event.target.value)} placeholder="每行填写一项任务"/></label>
        <label>使用示例 <span className="optional">选填</span><textarea rows={2} maxLength={1000} value={draft.example} onChange={event => field('example', event.target.value)} placeholder="填写使用场景或操作示例"/></label>
        <label>相关链接 <span className="optional">选填</span><input type="url" maxLength={2000} value={draft.url} onChange={event => field('url', event.target.value)} placeholder="https://"/></label>
        {error && <p className="error-text" role="alert">{error}</p>}
      </div>
      <div className="creation-dialog-footer"><button type="button" className="secondary-button" onClick={onClose}>取消</button><button type="submit" className="primary-button">{solution ? <Pencil size={16}/> : <Plus size={16}/>} {solution ? '保存修改' : '创建解决方法'}</button></div>
    </form>
  </CreationDialog>;
}

type AdapterConfig = { url: string | null; protocol: 'standard' | 'text2sql-sse' | 'test-123' | 'sse'; token_env: string | null; enabled: boolean; timeout_ms?: number; headers?: Record<string, string> | null; body_template?: string | null; answer_path?: string | null; session_url?: string | null };

async function adapterRequest(path: string, config?: AdapterConfig, signal?: AbortSignal): Promise<AdapterConfig> {
  const response = await fetch(path, config ? { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(config), signal } : { signal });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message ?? '接口配置请求失败。');
  return data;
}

function SolutionSettings({ solution, storageError, onBack, onSave }: { solution: Solution; storageError: string; onBack: () => void; onSave: (solution: Solution) => Promise<void> }) {
  const { companyId } = useDemo();
  const method = restoreConfig(solution.config, solution.id).method;
  const Icon = solutionIcons[method];
  const path = `/api/companies/${encodeURIComponent(companyId)}/solutions/${encodeURIComponent(solution.id)}/adapter`;
  const [name, setName] = useState(solution.name);
  const [description, setDescription] = useState(solution.description);
  const [adapter, setAdapter] = useState<AdapterConfig>({ url: '', protocol: 'standard', token_env: '', enabled: false });
  const [realProtocol, setRealProtocol] = useState<'standard' | 'text2sql-sse' | 'sse'>('standard');
  const [timeoutSeconds, setTimeoutSeconds] = useState('30');
  const [headersText, setHeadersText] = useState('');
  const [bodyTemplate, setBodyTemplate] = useState('');
  const [answerPath, setAnswerPath] = useState('');
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [reload, setReload] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [credentialNames, setCredentialNames] = useState<string[]>([]);
  useEffect(() => {
    let alive = true;
    fetch('/api/credentials', { credentials: 'same-origin' })
      .then(response => response.ok ? response.json() : null)
      .then((data: any) => {
        if (!alive || !data) return;
        const names = [...(data.items ?? []).map((item: any) => item.name), ...(data.env ?? [])] as string[];
        setCredentialNames([...new Set(names)].filter(Boolean).sort());
      })
      .catch(() => undefined);
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setLoaded(false); setError(''); setSaved(false);
    void adapterRequest(path, undefined, controller.signal).then(value => {
      setAdapter(value);
      setRealProtocol(value.protocol === 'text2sql-sse' ? 'text2sql-sse' : value.protocol === 'sse' ? 'sse' : 'standard');
      setTimeoutSeconds(String((value.timeout_ms ?? (value.protocol === 'text2sql-sse' ? 120000 : 30000)) / 1000));
      setHeadersText(value.headers && Object.keys(value.headers).length ? JSON.stringify(value.headers, null, 2) : '');
      setBodyTemplate(value.body_template ?? '');
      setAnswerPath(value.answer_path ?? '');
      setLoaded(true);
    }).catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : '读取接口配置失败。'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [path, reload]);
  function changed() { setSaved(false); setError(''); }
  function field<K extends keyof AdapterConfig>(key: K, value: AdapterConfig[K]) { setAdapter(prev => ({ ...prev, [key]: value })); changed(); }
  return <>
    <button className="back-link" disabled={saving} onClick={onBack}><ArrowLeft size={16}/>返回解决方法</button>
    <div className="solution-settings-heading"><span className={`solution-mark ${solution.color}`}><Icon size={25}/></span><div><h1>{solution.name}</h1><p>{methods.find(item => item.value === method)?.name} · 独立接口配置</p></div></div>
    <form className="solution-settings" onSubmit={async event => {
      event.preventDefault();
      if (!loaded || saving) return;
      const seconds = Number(timeoutSeconds);
      if (!name.trim() || !description.trim()) { setError('请填写名称和描述。'); return; }
      if (!Number.isInteger(seconds) || seconds < 1 || seconds > 600) { setError('超时时间须为 1 到 600 秒的整数。'); return; }
      let headers: Record<string, string> | null = null;
      const headersRaw = headersText.trim();
      if (headersRaw) { try { const parsed = JSON.parse(headersRaw); if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || Object.values(parsed).some(item => typeof item !== 'string')) throw new Error('shape'); headers = parsed as Record<string, string>; } catch { setError('请求头必须是 JSON 对象，例如 {"X-Example":"value"}。'); return; } }
      setSaving(true); setSaved(false); setError('');
      let detailsSaved = false;
      try {
        if (name.trim() !== solution.name || description.trim() !== solution.description) {
          await onSave({ ...solution, name: name.trim(), description: description.trim() });
          detailsSaved = true;
        }
        const value = await adapterRequest(path, { ...adapter, url: adapter.url?.trim() || null, token_env: adapter.token_env?.trim() || null, timeout_ms: seconds * 1000, headers, body_template: bodyTemplate.trim() || null, answer_path: answerPath.trim() || null });
        setAdapter(value); setSaved(true);
      } catch (reason) {
        setError(`${detailsSaved ? '名称与描述已保存，但接口配置未确认保存：' : ''}${reason instanceof Error ? reason.message : '保存失败，请重新读取核对。'}`);
      } finally { setSaving(false); }
    }}>
      {loading && <p role="status">正在读取接口配置…</p>}
      {!loading && !loaded && <button type="button" className="secondary-button" onClick={() => setReload(value => value + 1)}>重新读取配置</button>}
      <fieldset className="solution-interface-fields" disabled={loading || !loaded || saving}>
        <label>名称与描述<input aria-label="名称" required maxLength={40} value={name} onChange={event => { setName(event.target.value); changed(); }}/><textarea aria-label="描述" required rows={3} maxLength={600} value={description} onChange={event => { setDescription(event.target.value); changed(); }}/></label>
        <label>接口地址<input type="text" maxLength={2000} required={adapter.enabled && adapter.protocol !== 'test-123'} value={adapter.url ?? ''} onChange={event => field('url', event.target.value)} placeholder="https://adapter.example/query"/><small>独立业务接口地址；与列表中的相关链接分开保存。测试模式无需填写。可写 {'{{env:DEEPSEEK_BASE_URL}}/chat/completions'} 引用「凭据管理」里配置的地址。</small></label>
        <label>协议<select value={adapter.protocol === 'test-123' ? realProtocol : adapter.protocol} disabled={adapter.protocol === 'test-123'} onChange={event => { const protocol = event.target.value as 'standard' | 'text2sql-sse' | 'sse'; setRealProtocol(protocol); field('protocol', protocol); }}><option value="standard">统一 JSON 协议</option><option value="sse">SSE 事件流（问答）</option>{method === 'txt-2-sql' && <option value="text2sql-sse">Text2SQL SSE 协议</option>}</select><small>统一 JSON 使用 POST 请求；SSE 事件流逐条解析 answer；SQL 额外兼容 Text2SQL SSE。</small></label>
        {(adapter.protocol === 'sse' || realProtocol === 'sse') && <label>会话创建地址 <span className="optional">选填</span><input value={adapter.session_url ?? ''} maxLength={2000} onChange={event => field('session_url', event.target.value)} placeholder="http://localhost:8080/api/v1/sessions"/><small>每个请求先在该地址建会话，再把返回的 data.id 替换进接口地址的 {'{{session_id}}'}。请求体固定为 {'{"title":"意图工作台 RAG"}'}。</small></label>}
        <label>请求头 <span className="optional">选填</span><textarea rows={3} value={headersText} onChange={event => { setHeadersText(event.target.value); changed(); }} placeholder='{"X-Example":"value"}'/><small>JSON 对象，例如 {'{ "X-Example": "value" }'}；密钥不要写在这里，仍用上方环境变量名。</small></label>
        <label>请求体模板 <span className="optional">选填</span><textarea rows={7} value={bodyTemplate} onChange={event => { setBodyTemplate(event.target.value); changed(); }} placeholder='{"model":"deepseek-chat","messages":[{"role":"user","content":"{{query}}"}],"stream":false}'/><small>留空则沿用默认查询合同。占位符 {'{{query}}'}、{'{{input}}'}、{'{{request_id}}'}、{'{{company_id}}'}、{'{{solution_id}}'} 会替换为转义后的值，引号由模板自己保留。</small></label>
        <label>响应取值路径 <span className="optional">选填</span><input value={answerPath} maxLength={200} onChange={event => { setAnswerPath(event.target.value); changed(); }} placeholder="choices.0.message.content"/><small>按点路径从回执取文本作为回答，例如 choices.0.message.content；留空则要求适配器返回 {'{status, answer}'} 合同。</small></label>
        <label>凭据引用<input list="adapter-credential-options" value={adapter.token_env ?? ''} maxLength={200} pattern="[A-Z][A-Z0-9_]*" onChange={event => field('token_env', event.target.value)} placeholder="选择或填写凭据名"/><datalist id="adapter-credential-options">{credentialNames.map(name => <option key={name} value={name}/>)}</datalist><small>下拉里是「凭据管理」中的托管凭据和 .env 里已配置的名称；只引用名称，密钥值不进页面。无认证可留空。</small></label>
        <label>超时时间（秒）<input type="number" min={1} max={600} step={1} required value={timeoutSeconds} onChange={event => { setTimeoutSeconds(event.target.value); changed(); }}/></label>
        <label>启用状态与测试模式<select aria-label="启用状态" value={adapter.enabled ? 'enabled' : 'disabled'} onChange={event => field('enabled', event.target.value === 'enabled')}><option value="disabled">禁用</option><option value="enabled">启用</option></select><select aria-label="执行模式" value={adapter.protocol === 'test-123' ? 'test' : 'real'} onChange={event => field('protocol', event.target.value === 'test' ? 'test-123' : realProtocol)}><option value="test">测试模式</option><option value="real">真实接口</option></select><small>测试模式不调用外部接口，SQL 返回 1、API 返回 2、RAG 返回 3。真实接口失败、超时或回执无效时降级为对应测试值，保留原错误；待补充、处理中不降级。切换后需保存生效。</small></label>
      </fieldset>
      {(error || storageError) && <p className="error-text" role="alert">{error || storageError}</p>}
      <div className="solution-settings-footer"><span role="status">{saved && !storageError && <><Check size={15}/>已保存</>}</span><button disabled={loading || !loaded || saving} type="submit" className="primary-button"><Save size={16}/>{saving ? '保存中…' : '保存设置'}</button></div>
    </form>
  </>;
}

function MethodSolutionsPage() {
  const { companyId } = useDemo();
  const [solutions, setSolutions] = useState<Solution[]>(() => restoreSolutions(companyId));
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Solution | null>(null);
  const [storageError, setStorageError] = useState('');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Solution | null>(null);
  useEffect(() => {
    try { localStorage.setItem(solutionsStorageKey(companyId), JSON.stringify(solutions)); void flushServerStorage().then(()=>setStorageError('')).catch(e=>setStorageError(e.message)); }
    catch { setStorageError('解决方法保存失败，请检查浏览器存储空间。'); }
  }, [solutions, companyId]);
  function removeSolution(solution: Solution) {
    if (!window.confirm(`确定删除“${solution.name}”吗？`)) return;
    setSolutions(prev => prev.filter(item => item.id !== solution.id));
    if (selected?.id === solution.id) setSelected(null);
  }
  function editSolution(solution: Solution) { setSelected(null); setEditing(solution); }
  async function saveSolution(solution: Solution) {
    if (solutions.some(item => item.id !== solution.id && item.name.trim().toLowerCase() === solution.name.trim().toLowerCase())) throw new Error('已有同名解决方法，请使用其他名称。');
    const next=solutions.some(item=>item.id===solution.id)?solutions.map(item=>item.id===solution.id?solution:item):[...solutions,solution];
    await saveServerSetting(solutionsStorageKey(companyId),JSON.stringify(next));
    setSolutions(next);
    setSelected(prev => prev?.id === solution.id ? solution : prev);
    setSearch('');
  }
  const visible = solutions.filter(solution => `${solution.name} ${solution.provider} ${solution.description}`.toLowerCase().includes(search.trim().toLowerCase()));
  if (selected) return <SolutionSettings key={selected.id} solution={selected} storageError={storageError} onBack={() => setSelected(null)} onSave={saveSolution}/>;
  return <>
    <section className="solutions-section" aria-label="解决方法列表">
      <div className="solutions-toolbar"><div className="filter-tabs"><button className="active" onClick={() => setSearch('')}>全部</button></div><label className="search-box"><Search size={17}/><input aria-label="搜索解决方法" placeholder="搜索解决方法" value={search} onChange={event => setSearch(event.target.value)}/>{search && <button aria-label="清除搜索" onClick={() => setSearch('')}><X size={14}/></button>}</label></div>
      {storageError && <p className="error-text catalog-storage-error" role="alert">{storageError}</p>}
      <div className="solutions-list">{visible.map(solution => {
        const config = restoreConfig(solution.config, solution.id);
        const Icon = solutionIcons[config.method];
        return <article className="solution-card" key={solution.id}>
          <button className="solution-open" onClick={() => setSelected(solution)} aria-label={`设置${solution.name}`}>
            <span className="solution-mark"><Icon size={26}/></span>
            <div className="solution-info">
              <h3>{solution.name}</h3>
              <p>{solution.description}</p>
              <div className="solution-meta" aria-hidden={solution.provider || solution.url ? undefined : true}>
                {solution.provider && <span><Building2 size={14}/>{solution.provider}</span>}
                {solution.url && <span title={solution.url}><Link2 size={14}/>{solution.url}</span>}
              </div>
            </div>
          </button>
          <div className="solution-actions">
            <button className="solution-settings-button" onClick={() => setSelected(solution)} aria-label={`进入${solution.name}设置`}>进入设置</button>
            <span className="solution-count">{methods.find(item => item.value === config.method)?.name}</span>
            <div className="solution-icon-actions">
              <button className="solution-edit" aria-label={`编辑${solution.name}`} title="编辑解决方法" onClick={() => editSolution(solution)}><Pencil size={18}/></button>
              <button className="solution-delete" aria-label={`删除${solution.name}`} title="删除解决方法" onClick={() => removeSolution(solution)}><Trash2 size={18}/></button>
            </div>
          </div>
        </article>;
      })}<CreateCard label="创建解决方法" description="添加一种问题处理方式" onClick={() => setCreating(true)}/></div>
      {!visible.length && <div className="empty-state"><Search size={30}/><h3>{solutions.length ? '没有找到相关解决方法' : '还没有解决方法'}</h3>{search && <button className="secondary-button" onClick={() => setSearch('')}>查看全部</button>}</div>}
    </section>
    {creating && <SolutionDialog solutions={solutions} onClose={() => setCreating(false)} onSave={saveSolution}/>}
    {editing && <SolutionDialog key={editing.id} solution={editing} solutions={solutions} onClose={() => setEditing(null)} onSave={saveSolution}/>}
  </>;
}

export function SolutionsPage() {
  return <><div className="integration-heading"><div><div className="integration-title"><h1>解决方法</h1><span className="integration-demo">Demo</span></div></div></div><MethodSolutionsPage/></>;
}
