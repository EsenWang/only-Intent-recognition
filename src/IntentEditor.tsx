import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { Candidate, Role } from './data';
import type { CandidateDraft } from './catalog';
import { standardFor } from './recognition';
import { StandardFields } from './RecognitionPanels';
import { IntentField, IntentFieldHeading, IntentHelp, IntentToggle } from './IntentEditorControls';
import { restoreSolutions, singleSolutionIds } from './solutions';
import { useDemo } from './DemoContext';
import './intent-editor.css';

export function CandidateDefinitionDialog({ role, candidate, enabled = true, onClose, onSave }: { role: Role; candidate?: Candidate; enabled?: boolean; onClose: () => void; onSave: (draft: CandidateDraft) => void | Promise<void> }) {
  const { companyId } = useDemo();
  const [solutions] = useState(() => restoreSolutions(companyId));
  const [draft, setDraft] = useState<CandidateDraft>(() => ({ business: candidate?.business ?? role.name, name: candidate?.name ?? '', description: candidate?.description ?? '', intentDefinition: candidate?.intentDefinition ?? candidate?.description ?? '', keywords: candidate?.keywords.join('、') ?? '', examples: candidate?.examples?.join('、') ?? '', requiredInfo: candidate?.requiredInfo?.join('、') ?? '', agentId: candidate?.agentId, modelId: candidate?.modelId, solutionIds: singleSolutionIds(candidate?.solutionIds), solutionEndpoints: { ...candidate?.solutionEndpoints }, standard: standardFor(candidate ?? { examples: [] }), enabled: candidate?.isFallback ? true : enabled }));
  const initial = useRef(JSON.stringify(draft));
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState('');
  const editing = !!candidate;
  const businessOptions = [...new Set(role.candidates.map(c => (c.business || '').trim()).filter(Boolean))];
  const dirty = JSON.stringify(draft) !== initial.current;
  useEffect(() => { const element = dialog.current; element?.showModal(); return () => element?.close(); }, []);
  useEffect(() => { if (!dirty) return; const protect = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; }; window.addEventListener('beforeunload', protect); return () => window.removeEventListener('beforeunload', protect); }, [dirty]);
  function close() { if (!dirty || window.confirm('放弃尚未保存的修改？')) onClose(); }
  function field<K extends keyof CandidateDraft>(key: K, value: CandidateDraft[K]) { setDraft(prev => ({ ...prev, [key]: value })); setError(''); }
  async function submit() {
    if (!draft.name.trim() || !draft.intentDefinition.trim()) { setError('请填写意图名称和定义。'); return; }
    try { await onSave(draft); } catch (e) { setError(e instanceof Error ? e.message : '保存失败，请重试。'); }
  }
  return <dialog ref={dialog} className="intent-editor" aria-labelledby="intent-editor-title" onCancel={event => { event.preventDefault(); close(); }}>
    <header className="intent-editor-header"><h2 id="intent-editor-title">{editing ? '编辑意图' : '新增意图'}</h2><span className="intent-editor-close"><button type="button" aria-label="关闭窗口" onClick={close}><X size={20}/></button><IntentHelp label="关闭窗口" text="关闭编辑窗口。尚未保存的修改会在关闭前提示确认。"/></span></header>
    <nav className="intent-editor-tabs" aria-label="意图编辑"><span className="active"><button type="button" aria-current="page">识别标准</button><IntentHelp label="识别标准" text="定义意图的识别边界、上下文和正反例。"/></span></nav>
    <form className="intent-editor-form" noValidate onSubmit={event => { event.preventDefault(); submit(); }}>
      <div className="intent-editor-body">
        <section>
          <IntentField label="业务分组" help="决定这个意图属于哪一类业务动作。分级识别先判分组再判意图，直判时只用于列表归类。新建时默认填职位名称，建议改成已有分组或新的业务分类。"><input list="candidate-business-list" maxLength={40} value={draft.business} placeholder="例如：销售报价" onChange={event => field('business', event.target.value)}/><datalist id="candidate-business-list">{businessOptions.map(option => <option key={option} value={option}/>)}</datalist></IntentField>
          <IntentField label="意图名称" help="为这一类诉求起一个容易辨认的名字。"><input required maxLength={100} value={draft.name} onChange={event => field('name', event.target.value)}/></IntentField>
          <div className="intent-editor-readonly"><IntentFieldHeading label={candidate?.isFallback ? '唯一兜底' : '启用意图'} help="启用的意图参与识别；唯一兜底始终启用。"/>{candidate?.isFallback ? <span>始终启用</span> : <IntentToggle label="启用意图" checked={!!draft.enabled} onChange={value => field('enabled', value)}/>}</div>
          <IntentField label="定义" help="用完整一句话说明用户想完成什么，不写客服下一步要做什么。"><textarea required rows={3} maxLength={20000} value={draft.intentDefinition} onChange={event => field('intentDefinition', event.target.value)}/></IntentField>
          <StandardFields role={role} ownId={candidate?.id ?? ''} value={draft.standard!} onChange={value => field('standard', value)} referenceLayout/>
          <fieldset className="candidate-solution-binding">
            <legend><IntentFieldHeading label="绑定解决方法" help="为当前意图选择一个解决方法，随意图配置一起保存。"/></legend>
            <label className={`candidate-solution-option ${!draft.solutionIds?.length ? 'selected' : ''}`}><input type="radio" name="bound-solution" checked={!draft.solutionIds?.length} onChange={() => field('solutionIds', [])}/><span><strong>暂不绑定</strong></span></label>
            {draft.solutionIds?.[0] && !solutions.some(solution => solution.id === draft.solutionIds?.[0]) && <label className="candidate-solution-option selected"><input type="radio" name="bound-solution" checked disabled/><span><strong>原绑定方法已不可用</strong><small>请选择其他解决方法或暂不绑定。</small></span></label>}
            {solutions.map(solution => <label key={solution.id} className={`candidate-solution-option ${draft.solutionIds?.[0] === solution.id ? 'selected' : ''}`}><input type="radio" name="bound-solution" checked={draft.solutionIds?.[0] === solution.id} onChange={() => field('solutionIds', [solution.id])}/><span><strong>{solution.name}</strong><small>{solution.description}</small></span></label>)}
            {!solutions.length && <p className="candidate-solution-empty">暂无解决方法，请先在“解决方法”中创建。</p>}
          </fieldset>
        </section>
        {error && <p className="error-text" role="alert">{error}</p>}
      </div>
      <footer className="intent-editor-footer"><span><button type="button" className="secondary-button" onClick={close}>取消</button><IntentHelp label="取消" text="取消编辑，保留原来的意图配置。"/></span><span><button type="submit" className="primary-button">加入配置草稿</button><IntentHelp label="加入配置草稿" text="保存当前意图修改；识别配置需在识别设置中保存并启用后生效。"/></span></footer>
    </form>
  </dialog>;
}
