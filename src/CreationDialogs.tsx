import { CandidateDefinitionDialog } from './IntentEditor';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pencil, Plus, X } from 'lucide-react';
import { categories, type Candidate, type Role } from './data';
import type { CandidateDraft, RoleDraft } from './catalog';

export function CreateCard({ label, description, onClick }: { label: string; description: string; onClick: () => void }) {
  return <button className="creation-add-card" aria-label={label} onClick={onClick}><span><Plus size={24}/></span><strong>{label}</strong><small>{description}</small></button>;
}

export function CreationDialog({ title, onClose, children, className = '', icon }: { title: string; onClose: () => void; children: ReactNode; className?: string; icon?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} className={`creation-dialog ${className}`} aria-labelledby="creation-title" onCancel={event => { event.preventDefault(); onClose(); }}>
    <div className="creation-dialog-heading"><div><span className="creation-icon">{icon ?? <Plus size={20}/>}</span><h2 id="creation-title">{title}</h2></div><button aria-label="关闭窗口" onClick={onClose}><X size={19}/></button></div>
    {children}
  </dialog>;
}

export function NewRoleDialog({ role, onClose, onCreate }: { role?: Role; onClose: () => void; onCreate: (draft: RoleDraft) => void | Promise<void> }) {
  const quality = role?.category === '质量管理';
  const [draft, setDraft] = useState<RoleDraft>({ name: role?.name ?? '', category: role?.category ?? categories[1], icon: role?.icon ?? 'sales', scenarios: role?.scenarios.join('、') ?? '', query: role?.query ?? '', profile: role?.sampleProfile ?? '', history: role?.history ?? '', summary: role?.sampleSummary ?? '' });
  const [error, setError] = useState('');
  function field<K extends keyof RoleDraft>(key: K, value: RoleDraft[K]) { setDraft(prev => ({ ...prev, [key]: value })); setError(''); }
  return <CreationDialog title={role ? quality ? '编辑质检意图' : '编辑职位意图' : '创建职位意图'} onClose={onClose}>
    <form onSubmit={async event => { event.preventDefault(); try { await onCreate(draft); } catch (error) { setError(error instanceof Error ? error.message : '创建失败，请重试。'); } }}>
      <div className="creation-fields">
        <label>{quality ? '意图模板名称' : '职位名称'} <span className="required-mark">*</span><input autoFocus required maxLength={40} value={draft.name} onChange={event => field('name', event.target.value)} placeholder={quality ? '填写质检意图名称' : '填写职位名称'}/></label>
        <div className="form-two"><label>职位分类<select value={draft.category} onChange={event => field('category', event.target.value)}>{categories.slice(1).map(category => <option key={category}>{category}</option>)}</select></label><label>职位图标<select value={draft.icon} onChange={event => field('icon', event.target.value)}><option value="headset">耳机</option><option value="recruiter">人员</option><option value="sales">公文包</option><option value="commerce">购物袋</option><option value="technical">技术</option><option value="hr">团队</option><option value="admin">文档</option><option value="finance">钱包</option></select></label></div>
        <label>应用场景 <span className="optional">选填</span><input maxLength={100} value={draft.scenarios} onChange={event => field('scenarios', event.target.value)} placeholder="咨询办理、进度查询、问题反馈"/></label>
        <details className="creation-scenario"><summary>预设场景 <span>选填</span></summary><label>用户问题<textarea rows={3} maxLength={2000} value={draft.query} onChange={event => field('query', event.target.value)} placeholder="填写预设问题"/></label><label>用户基础信息<textarea rows={2} maxLength={600} value={draft.profile} onChange={event => field('profile', event.target.value)} placeholder="填写用户资料"/></label><label>当前会话历史<textarea rows={2} maxLength={2000} value={draft.history} onChange={event => field('history', event.target.value)} placeholder="填写当前会话历史"/></label><label>历史会话摘要<textarea rows={2} maxLength={1000} value={draft.summary} onChange={event => field('summary', event.target.value)} placeholder="填写历史会话摘要"/></label></details>
        {error && <p className="error-text" role="alert">{error}</p>}
      </div>
      <div className="creation-dialog-footer"><button type="button" className="secondary-button" onClick={onClose}>取消</button><button type="submit" className="primary-button">{role ? <Pencil size={16}/> : <Plus size={16}/>} {role ? '保存修改' : '创建职位意图'}</button></div>
    </form>
  </CreationDialog>;
}

export function NewCandidateDialog({ role, onClose, onCreate }: { role: Role; onClose: () => void; onCreate: (draft: CandidateDraft) => void | Promise<void> }) {
  return <CandidateDefinitionDialog role={role} onClose={onClose} onSave={onCreate}/>;
}

export function EditCandidateDialog({ role, candidate, enabled, onClose, onSave }: { role: Role; candidate: Candidate; enabled?: boolean; onClose: () => void; onSave: (draft: CandidateDraft) => void }) {
  return <CandidateDefinitionDialog role={role} candidate={candidate} enabled={enabled} onClose={onClose} onSave={onSave}/>;
}
