import { ChevronRight, KeyRound, Layers3, LayoutGrid, MessageSquareText, Network } from 'lucide-react';
import { LOGO_DATA_URL } from './assets/logo';

export type WorkspacePage = 'catalog' | 'solutions' | 'test' | 'credentials';

export function Sidebar({ roleCount, page, onHome, onTest, onSolutions, onCredentials }: {
  roleCount: number;
  page: WorkspacePage;
  onHome: () => void;
  onTest: () => void;
  onSolutions: () => void;
  onCredentials: () => void;
}) {
  return (
    <aside className="sidebar">
      <button className="brand" onClick={onHome} aria-label="返回职位意图"><img className="brand-mark" src={LOGO_DATA_URL} alt="" width={34} height={34}/><span>意图工作台</span></button>
      <div className="nav-caption">工作台</div>
      <button className={`nav-item ${page === 'catalog' ? 'active' : ''}`} aria-label="意图模板" onClick={onHome}><LayoutGrid size={19} /><span>意图模板</span><span className="nav-count">{roleCount}</span></button>
      <button className={`nav-item ${page === 'test' ? 'active' : ''}`} aria-label="测试工作台" onClick={onTest}><MessageSquareText size={19} /><span>测试工作台</span></button>
      <button className={`nav-item ${page === 'solutions' ? 'active' : ''}`} aria-label="解决方法" onClick={onSolutions}><Layers3 size={19} /><span>解决方法</span></button>
      <button className={`nav-item ${page === 'credentials' ? 'active' : ''}`} aria-label="凭据管理" onClick={onCredentials}><KeyRound size={19} /><span>凭据管理</span></button>
      <div className="sidebar-bottom"><div className="user"><span className="user-avatar">我</span><div>工作空间管理员<small>本地工作空间</small></div><span className="online-dot" /></div></div>
    </aside>
  );
}

export function Topbar({ page, roleName, companyName, onHome, onSolutions, onTest, onSwitchCompany }: {
  page: WorkspacePage;
  roleName?: string;
  companyName: string;
  onHome: () => void;
  onSolutions: () => void;
  onTest: () => void;
  onSwitchCompany: () => void;
}) {
  const label = page === 'credentials' ? '凭据管理' : page === 'solutions' ? '解决方法' : page === 'test' ? '测试工作台' : '意图模板';
  const go = page === 'credentials' ? onHome : page === 'solutions' ? onSolutions : page === 'test' ? onTest : onHome;
  return (
    <header className="topbar">
      <div className="breadcrumb">
        <span>工作台</span><ChevronRight size={14} /><button onClick={go}>{label}</button>
        {roleName && page !== 'test' && <><ChevronRight size={14} /><span className="breadcrumb-current">{roleName}</span></>}
      </div>
      <div className="topbar-right">
        <button className="company-topbar-button" onClick={onSwitchCompany}><span />{companyName}<small>切换公司</small></button>
        <span className="header-avatar">我</span>
      </div>
    </header>
  );
}
