import { Layers3, Trash2 } from 'lucide-react';
import type { Candidate } from './data';

const solutionLabels: Record<string, string> = { 'txt-2-sql': 'SQL 查询', 'txt-2-api': 'API 办理', rag: '资料解答', deepseek: 'DeepSeek 对话', 'demo-deepseek': 'DeepSeek 对话' };

export function CandidateCard({ candidate, index, active, onOpen, onToggle, onRemove }: {
  candidate: Candidate;
  index: number;
  active: boolean;
  onOpen: () => void;
  onToggle: () => void;
  onRemove: () => void;
}) {
  const solutions = (candidate.solutionIds ?? []).map(id => solutionLabels[id] ?? '自定义方法').join('、') || '未绑定方法';
  return (
    <article
      className={`candidate-card ${!active ? 'disabled' : ''}`}
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onOpen(); } }}
    >
      <div className="candidate-card-top">
        <span className="candidate-index">组合 {String(index + 1).padStart(2, '0')}</span>
        <button
          className={`toggle ${active ? 'on' : ''}`}
          role="switch"
          disabled={!!candidate.isFallback}
          aria-checked={active}
          aria-label={`${active ? '停用' : '启用'}${candidate.name}`}
          onClick={event => { event.stopPropagation(); onToggle(); }}
        ><span /></button>
      </div>
      <div className="business-line"><h3>{candidate.name}</h3></div>
      <p>{candidate.intentDefinition || candidate.description}</p>
      <div className="candidate-assistant"><Layers3 size={12} />{solutions}</div>
      <div className="candidate-bottom">
        <span className={active ? 'enabled-label' : 'disabled-label'}><span />{active ? '已启用' : '未启用'}</span>
        <button
          className="candidate-delete"
          disabled={!!candidate.isFallback}
          aria-label={`删除${candidate.name}`}
          title="删除组合"
          onClick={event => { event.stopPropagation(); onRemove(); }}
        ><Trash2 size={14} /></button>
      </div>
    </article>
  );
}
