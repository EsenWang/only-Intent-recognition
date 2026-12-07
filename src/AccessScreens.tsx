import { useState } from 'react';
import { ArrowRight, Building2, Check, LogOut, Plus, ShieldCheck, Trash2, UserRound } from 'lucide-react';
import { CreationDialog } from './CreationDialogs';
import { LOGO_DATA_URL } from './assets/logo';

export type Company = { id: string; name: string; industry: string; description: string; color: string };

export const companies: Company[] = [
  // Company description source: https://www.example.invalid/aboutCompany?tab=0
  { id: 'manufacturing-demo', name: '示例制造企业', industry: '制造业', description: '主要从事汽车保险杠等零部件、塑料制品和模具的开发、生产与销售，提供汽车外饰件系统服务。', color: 'teal' },
  { id: 'galaxy-tech', name: '星河科技', industry: '技术服务', description: '面向企业客户提供产品咨询与技术支持。', color: 'teal' },
  { id: 'voyage-commerce', name: '远航电商', industry: '电商零售', description: '围绕商品、订单和售后服务处理用户咨询。', color: 'blue' },
  { id: '安心-finance', name: '安信金融', industry: '金融服务', description: '处理账户、交易和金融产品相关的服务需求。', color: 'gold' },
  { id: 'bright-people', name: '智汇人力', industry: '招聘与人力资源', description: '支持岗位咨询、候选人沟通和员工服务。', color: 'purple' },
];

export const companyStorageKey = 'intent-studio-companies-v1';
export const companySeedKey = 'intent-studio-companies-manufacturing-demo-v1';

export function loadCompanies(raw: string | null, alreadySeeded: boolean): Company[] {
  const saved = restoreCompanies(raw);
  if (alreadySeeded) return saved;
  const preset = companies[0];
  const existing = saved.find(company => company.id === preset.id || company.name === preset.name);
  return [{ ...(existing ?? preset) }, ...saved.filter(company => company !== existing)];
}

export function restoreCompanies(raw: string | null): Company[] {
  try {
    const saved: unknown = JSON.parse(raw ?? 'null');
    if (Array.isArray(saved)) {
      const ids = new Set<string>();
      return saved.filter((company): company is Company => {
        if (!company || typeof company !== 'object' ||
          !['id', 'name', 'industry', 'description', 'color'].every(key => typeof company[key] === 'string') ||
          !company.id.trim() || !company.name.trim() || ids.has(company.id)) return false;
        ids.add(company.id);
        return true;
      });
    }
  } catch { /* Use the initial companies when saved data cannot be read. */ }
  return companies.map(company => ({ ...company }));
}

function NewCompanyDialog({ companyList, onClose, onCreate }: { companyList: Company[]; onClose: () => void; onCreate: (company: Company) => void | Promise<void> }) {
  const [name, setName] = useState('');
  const [industry, setIndustry] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  return <CreationDialog title="新建公司" onClose={onClose}>
    <form onSubmit={async event => {
      event.preventDefault();
      if (!name.trim() || !industry.trim()) { setError('请填写公司名称和所属行业。'); return; }
      if (companyList.some(company => company.name.toLowerCase() === name.trim().toLowerCase())) { setError('已有同名公司，请使用其他名称。'); return; }
      try { await onCreate({ id: `company-${crypto.randomUUID()}`, name: name.trim(), industry: industry.trim(), description: description.trim(), color: ['teal', 'blue', 'gold', 'purple'][companyList.length % 4] });
      onClose(); } catch(e) {setError(e instanceof Error?e.message:'公司保存失败');}
    }}>
      <div className="creation-fields">
        <label>公司名称 <span className="required-mark">*</span><input autoFocus required maxLength={40} value={name} onChange={event => { setName(event.target.value); setError(''); }} placeholder="填写公司名称"/></label>
        <label>所属行业 <span className="required-mark">*</span><input required maxLength={40} value={industry} onChange={event => { setIndustry(event.target.value); setError(''); }} placeholder="填写所属行业"/></label>
        <label>公司说明 <span className="optional">选填</span><textarea rows={3} maxLength={300} value={description} onChange={event => setDescription(event.target.value)} placeholder="填写公司说明"/></label>
        {error && <p className="error-text" role="alert">{error}</p>}
      </div>
      <div className="creation-dialog-footer"><button type="button" className="secondary-button" onClick={onClose}>取消</button><button type="submit" className="primary-button"><Plus size={16}/>创建公司</button></div>
    </form>
  </CreationDialog>;
}

export function LoginScreen({ onLogin, authEnabled = true }: { onLogin: (account: string, password: string) => Promise<void> | void; authEnabled?: boolean }) {
  const [account, setAccount] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!account.trim() || !password) { setError('请输入账号和密码。'); return; }
    setPending(true); setError('');
    try { await onLogin(account.trim(), password); }
    catch (failure) { setError(failure instanceof Error ? failure.message : '登录失败，请重试。'); }
    finally { setPending(false); }
  }
  return <main className="access-shell"><section className="login-card" aria-labelledby="login-title">
    <div className="access-brand"><img className="access-brand-mark" src={LOGO_DATA_URL} alt="" width={34} height={34}/><strong>意图工作台</strong></div>
    <div className="login-heading"><span className="access-icon"><ShieldCheck size={23}/></span><h1 id="login-title">登录工作台</h1><p>{authEnabled ? '使用管理员分配的账号登录。' : '本机演示入口，不验证身份；进入后选择公司。'}</p></div>
    <form onSubmit={submit}>
      <label>账号<input autoFocus value={account} onChange={event => { setAccount(event.target.value); setError(''); }} placeholder="请输入账号" autoComplete="username"/></label>
      <label>密码<input type="password" value={password} onChange={event => { setPassword(event.target.value); setError(''); }} placeholder="请输入密码" autoComplete="current-password"/></label>
      {error && <p className="access-error" role="alert">{error}</p>}
      <button className="access-primary-button" type="submit" disabled={pending}>{pending ? '登录中…' : '登录'}<ArrowRight size={17}/></button>
    </form>
  </section></main>;
}

export function CompanySelection({ account, companyList, selectedId, storageError, onSelect, onCreate, onDelete, onLogout }: { account: string; companyList: Company[]; selectedId: string; storageError: string; onSelect: (company: Company) => void; onCreate: (company: Company) => void | Promise<void>; onDelete: (id: string) => void; onLogout: () => void }) {
  const [creating, setCreating] = useState(false);
  return <main className="access-shell company-shell"><section className="company-picker" aria-labelledby="company-title">
    <div className="company-picker-top"><div className="access-brand"><img className="access-brand-mark" src={LOGO_DATA_URL} alt="" width={34} height={34}/><strong>意图工作台</strong></div><button className="access-logout" onClick={onLogout}><LogOut size={15}/>退出登录</button></div>
    <div className="company-heading"><div><span className="access-icon"><Building2 size={23}/></span><h1 id="company-title">选择公司</h1><p>{account}，请选择要进入的工作空间。</p></div><span className="company-count">{companyList.length} 家公司</span></div>
    {storageError && <p className="error-text catalog-storage-error" role="alert">{storageError}</p>}
    <div className="company-grid">{companyList.map(company => <article className={`company-card ${selectedId === company.id ? 'selected' : ''}`} key={company.id}>
      <button className="company-enter" aria-label={`进入${company.name}`} onClick={() => onSelect(company)}><span className={`company-logo ${company.color}`}><Building2 size={25}/></span><span className="company-card-copy"><strong>{company.name}</strong><small>{company.industry}</small><em>{company.description}</em></span><ArrowRight className="company-card-arrow" size={18}/>{selectedId === company.id && <span className="company-selected"><Check size={13}/>当前</span>}</button>
      <button className="company-delete" aria-label={`删除${company.name}`} title="删除公司" onClick={() => onDelete(company.id)}><Trash2 size={14}/></button>
    </article>)}<button className="company-add-card" onClick={() => setCreating(true)}><span><Plus size={24}/></span><strong>新建公司</strong></button></div>
    <p className="company-footer"><UserRound size={14}/>登录账号：{account}</p>
    {creating && <NewCompanyDialog companyList={companyList} onClose={() => setCreating(false)} onCreate={onCreate}/>}
  </section></main>;
}
