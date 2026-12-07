import { useEffect, useState } from 'react';
import { Cpu, KeyRound, LoaderCircle, ShieldAlert, Trash2, UserPlus, Users } from 'lucide-react';
import { addUser, listCredentials, listUsers, removeCredential, removeUser, saveCredential, type CredentialItem, type CredentialList, type UserItem } from './authClient';
import './credentials.css';

const NAME_PATTERN = /^[A-Z][A-Z0-9_]{2,63}$/;

// 模型服务的密钥与地址统一放在「凭据管理」，改完立即生效，不用改 .env 也不用重启服务。
const MODEL_SERVICES = [
  { title: 'DeepSeek', hint: '方案里的对话类接口（行情解读、客服问答等）', keyName: 'DEEPSEEK_API_KEY', urlName: 'DEEPSEEK_BASE_URL', defaultUrl: 'https://api.deepseek.com', urlHint: '只填到域名，方案会在此基础上拼 /chat/completions。' },
  { title: '意图识别模型', hint: '意图判定用的在线模型；界面上只显示这个称呼，不显示具体模型名', keyName: 'INTENT_MODEL_API_KEY', urlName: 'INTENT_MODEL_BASE_URL', defaultUrl: 'https://openrouter.ai/api/alpha', urlHint: '只填到前缀，系统会补 /decisions；填完整接口地址也可以。' },
];
const MODEL_SERVICE_NAMES = MODEL_SERVICES.flatMap(service => [service.keyName, service.urlName]);

function ModelServiceCard({ service, items, onSaved }: { service: typeof MODEL_SERVICES[number]; items: CredentialItem[]; onSaved: () => Promise<void> }) {
  const keyItem = items.find(item => item.name === service.keyName);
  const urlItem = items.find(item => item.name === service.urlName);
  const [apiKey, setApiKey] = useState('');
  const [baseUrl, setBaseUrl] = useState(urlItem?.value || service.defaultUrl);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  useEffect(() => { setBaseUrl(urlItem?.value || service.defaultUrl); }, [urlItem?.value, service.defaultUrl]);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true); setError(''); setSaved(false);
    try {
      if (apiKey.trim()) await saveCredential(service.keyName, `${service.title} · API Key`, apiKey.trim(), 'secret');
      const nextUrl = baseUrl.trim();
      if (nextUrl && nextUrl !== (urlItem?.value ?? '')) await saveCredential(service.urlName, `${service.title} · Base URL`, nextUrl, 'config');
      setApiKey('');
      await onSaved();
      setSaved(true);
    } catch (failure) { setError(failure instanceof Error ? failure.message : '保存失败。'); }
    finally { setSaving(false); }
  }
  return <form className="model-service" onSubmit={submit}>
    <div className="model-service-head"><strong>{service.title}</strong><small>{service.hint}</small></div>
    <div className="model-service-fields">
      <label>API Key
        <input type="password" value={apiKey} onChange={event => { setApiKey(event.target.value); setSaved(false); }} autoComplete="new-password" placeholder={keyItem ? `已保存 · 末四位 ${keyItem.fingerprint}` : '尚未配置'}/>
        <small>{keyItem ? `已保存，留空表示不修改；最近更新 ${new Date(keyItem.updated_at).toLocaleString('zh-CN')}` : '密钥只保存在服务端，加密后落库，页面不回显。'}</small>
      </label>
      <label>Base URL
        <input type="url" value={baseUrl} maxLength={2000} onChange={event => { setBaseUrl(event.target.value); setSaved(false); }} placeholder={service.defaultUrl}/>
        <small>{service.urlHint}</small>
      </label>
    </div>
    {error && <p className="error-text" role="alert">{error}</p>}
    <div className="model-service-footer"><span role="status">{saved && '已保存'}</span><button type="submit" className="primary-button" disabled={saving}>{saving ? '保存中…' : '保存'}</button></div>
  </form>;
}

export function CredentialsPage({ role, authEnabled }: { role: 'admin' | 'member'; authEnabled: boolean }) {
  const [data, setData] = useState<CredentialList | null>(null);
  const [users, setUsers] = useState<UserItem[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: '', label: '', value: '' });
  const [member, setMember] = useState({ username: '', password: '', role: 'member' as 'admin' | 'member' });
  const admin = role === 'admin';
  const managedItems = (data?.items ?? []).filter(item => !MODEL_SERVICE_NAMES.includes(item.name));

  async function refresh() {
    try {
      const next = await listCredentials();
      setData(next);
      if (admin && authEnabled) setUsers(await listUsers());
      setError('');
    } catch (failure) { setError(failure instanceof Error ? failure.message : '读取凭据失败。'); }
    finally { setLoading(false); }
  }
  useEffect(() => { void refresh(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  async function submitCredential(event: React.FormEvent) {
    event.preventDefault();
    if (!NAME_PATTERN.test(form.name)) { setError('凭据名称需大写字母开头，只含字母、数字和下划线，3 到 64 位。'); return; }
    if (form.value.trim().length < 8) { setError('密钥值至少 8 位。'); return; }
    setSaving(true); setError(''); setNotice('');
    try {
      await saveCredential(form.name, form.label, form.value);
      setNotice(`已保存 ${form.name}，后续引用该名称的方案会立即生效。`);
      setForm({ name: '', label: '', value: '' });
      await refresh();
    } catch (failure) { setError(failure instanceof Error ? failure.message : '保存失败。'); }
    finally { setSaving(false); }
  }

  async function drop(name: string) {
    if (!window.confirm(`确定删除凭据 ${name}？引用它的方案将无法取到密钥。`)) return;
    try { await removeCredential(name); setNotice(`已删除 ${name}。`); await refresh(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : '删除失败。'); }
  }

  async function submitMember(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true); setError(''); setNotice('');
    try {
      setUsers(await addUser(member.username, member.password, member.role));
      setNotice(`已新增成员 ${member.username}。`);
      setMember({ username: '', password: '', role: 'member' });
    } catch (failure) { setError(failure instanceof Error ? failure.message : '新增成员失败。'); }
    finally { setSaving(false); }
  }

  async function dropMember(username: string) {
    if (!window.confirm(`确定删除成员 ${username}？该账号会立即退出。`)) return;
    try { setUsers(await removeUser(username)); setNotice(`已删除成员 ${username}。`); }
    catch (failure) { setError(failure instanceof Error ? failure.message : '删除成员失败。'); }
  }

  return <div className="credentials-page">
    <div className="page-title"><div><h1>凭据管理</h1><p>密钥只保存在服务端，加解密用主密钥；界面与数据库里都看不到明文，只能看到名称和指纹。</p>{!authEnabled && <p className="credentials-mode">本机模式未启用登录，当前按管理员处理；部署后由 <code>AUTH_REQUIRED</code> 强制登录。</p>}</div></div>

    {error && <p className="error-text" role="alert">{error}</p>}
    {notice && <p className="credentials-notice" role="status">{notice}</p>}
    {loading && <p className="credentials-hint"><LoaderCircle size={16} className="spin"/>正在读取…</p>}

    {data && !data.vault && <div className="credentials-warning" role="alert">
      <ShieldAlert size={18}/>
      <div><strong>服务端未启用凭据托管</strong><p>缺少环境变量 <code>CREDENTIAL_MASTER_KEY</code>（base64 的 32 字节）。补上后重建容器，这里就能新增凭据；在此之前只能使用 <code>.env</code> 里已有的变量。</p></div>
    </div>}

    {admin && data?.vault && <section className="credentials-section">
      <div className="credentials-section-head"><h2><Cpu size={17}/>模型服务</h2><span>密钥与地址</span></div>
      <p className="credentials-hint">集中管理 DeepSeek 和意图识别模型的 API Key 与 Base URL。保存后立即生效，不需要改 <code>.env</code>，也不需要重启服务。</p>
      <div className="model-service-list">{MODEL_SERVICES.map(service => <ModelServiceCard key={service.keyName} service={service} items={data.items} onSaved={refresh}/>)}</div>
    </section>}

    <section className="credentials-section">
      <div className="credentials-section-head"><h2><KeyRound size={17}/>托管凭据</h2><span>{managedItems.length} 项</span></div>
      {managedItems.length ? <div className="credentials-table-wrap"><table className="credentials-table">
        <thead><tr><th scope="col">名称</th><th scope="col">用途</th><th scope="col">指纹</th>{admin && <th scope="col">操作</th>}</tr></thead>
        <tbody>{managedItems.map(item => <tr key={item.name}>
          <td title={`最近更新：${item.updated_by} · ${new Date(item.updated_at).toLocaleString('zh-CN')}`}><code>{item.name}</code></td>
          <td>{item.label}</td>
          <td><span className="credentials-fingerprint">••••{item.fingerprint}</span></td>
          {admin && <td className="credentials-actions">
            <button type="button" className="link-button" onClick={() => setForm({ name: item.name, label: item.label, value: '' })}>轮换</button>
            <button type="button" className="link-button danger" onClick={() => drop(item.name)}><Trash2 size={13}/>删除</button>
          </td>}
        </tr>)}</tbody>
      </table></div> : <p className="credentials-hint">还没有托管凭据。{admin ? '在下面新增一个，方案里就能按名称引用。' : '请联系管理员添加。'}</p>}

      {admin && <form className="credentials-form" onSubmit={submitCredential}>
        <label>名称<input value={form.name} maxLength={64} onChange={event => setForm({ ...form, name: event.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '_') })} placeholder="WEKNORA_FINANCE_KEY"/><small>大写字母开头，只含字母、数字、下划线。</small></label>
        <label>用途<input value={form.label} maxLength={80} onChange={event => setForm({ ...form, label: event.target.value })} placeholder="财务知识库检索"/><small>显示在列表里，方便区分；留空则用名称。</small></label>
        <label>密钥值<input type="password" value={form.value} onChange={event => setForm({ ...form, value: event.target.value })} placeholder={form.name ? `粘贴 ${form.name} 的值` : '先填名称'} autoComplete="new-password"/><small>保存后不会再显示，只保留末四位指纹。</small></label>
        <div className="credentials-form-actions"><button type="submit" className="primary-button" disabled={saving}>{saving ? '保存中…' : '保存凭据'}</button></div>
      </form>}
    </section>

    <section className="credentials-section">
      <div className="credentials-section-head"><h2>环境变量中的凭据</h2><span>只读</span></div>
      <p className="credentials-hint">这些是 <code>.env</code> 里已有、或已被方案引用的变量名，值只在服务端进程里。要改值，改 <code>.env</code> 后重建容器。</p>
      <div className="credentials-chips">{data?.env.length ? data.env.map(name => <span key={name} className="credentials-chip"><code>{name}</code></span>) : <span className="credentials-hint">暂无。</span>}</div>
    </section>

    {admin && authEnabled && <section className="credentials-section">
      <div className="credentials-section-head"><h2><Users size={17}/>成员</h2><span>{users.length} 人</span></div>
      <div className="credentials-table-wrap"><table className="credentials-table">
        <thead><tr><th scope="col">账号</th><th scope="col">角色</th><th scope="col">创建</th><th scope="col">操作</th></tr></thead>
        <tbody>{users.map(item => <tr key={item.username}>
          <td><code>{item.username}</code></td>
          <td>{item.role === 'admin' ? '管理员' : '成员'}</td>
          <td>{new Date(item.created_at).toLocaleDateString('zh-CN')}</td>
          <td className="credentials-actions"><button type="button" className="link-button danger" onClick={() => dropMember(item.username)}><Trash2 size={13}/>删除</button></td>
        </tr>)}</tbody>
      </table></div>
      <form className="credentials-form" onSubmit={submitMember}>
        <label>账号<input value={member.username} maxLength={64} onChange={event => setMember({ ...member, username: event.target.value })} placeholder="zhangsan"/></label>
        <label>初始密码<input type="password" value={member.password} onChange={event => setMember({ ...member, password: event.target.value })} placeholder="至少 8 位" autoComplete="new-password"/></label>
        <label>角色<select value={member.role} onChange={event => setMember({ ...member, role: event.target.value as 'admin' | 'member' })}><option value="member">成员（不能管理凭据）</option><option value="admin">管理员</option></select></label>
        <div className="credentials-form-actions"><button type="submit" className="primary-button" disabled={saving}><UserPlus size={15}/>新增成员</button></div>
      </form>
    </section>}
  </div>;
}
