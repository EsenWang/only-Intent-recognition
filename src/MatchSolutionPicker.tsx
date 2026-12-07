import { useEffect, useId, useRef, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import type { RunResult, SolutionAnswer } from './conversations';
import { singleSolutionIds, restoreConfig, type Solution } from './solutions';
import { handlingDecision, requestManualSolutionAnswer } from './solutionExecution';
import { useDemo } from './DemoContext';

export function MatchSolutionPicker({ result, solutions, onAnswer }: { result: RunResult; solutions: Solution[]; onAnswer: (answer: SolutionAnswer) => void }) {
  const { store, companyId } = useDemo();
  const decision = handlingDecision(result);
  const radioGroup = useId();
  const [intentId, setIntentId] = useState('');
  const match = decision.needsConfirmation ? decision.candidates.find(item => item.id === intentId) : decision.match;
  const solution = solutions.find(item => item.id === singleSolutionIds(match?.solutionIds)[0]);
  const enabled = !!solution && result.solutionStates?.some(state => state.id === solution.id && state.enabled) === true;
  const allowed = enabled && (!result.testOptions?.nl2sqlOnly || restoreConfig(solution?.config, solution?.id).method === 'txt-2-sql');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const requestRef = useRef<AbortController | null>(null);
  useEffect(() => () => { requestRef.current?.abort(); }, []);
  async function confirm() {
    if (!match || !solution || !allowed || match.isFallback || requestRef.current) return;
    const controller = new AbortController();
    requestRef.current = controller; setPending(true); setError('');
    try {
      const answer = await requestManualSolutionAnswer(solution, match, result, store, { agentId: '', modelId: '' }, controller.signal, companyId);
      if (controller.signal.aborted) return;
      onAnswer(answer);
    } catch (error) {
      if (!controller.signal.aborted) setError(error instanceof Error ? error.message : '获取回答失败，请重试。');
    } finally {
      if (!controller.signal.aborted) { requestRef.current = null; setPending(false); }
    }
  }
  const configurationMessage = !match ? '未找到可处理的意图。' : match.isFallback ? '当前为兜底意图，请补充问题后重新识别。' : !solution ? '该意图未绑定可用的解决方法，请先在意图配置中完成绑定。' : !enabled ? `已绑定：${solution.name}；本轮已关闭解决方法执行。` : !allowed ? '本轮仅允许 SQL 查询，该意图绑定的方法不执行。' : `已绑定：${solution.name}`;
  return <div className="match-solution-picker">
    {decision.needsConfirmation ? <>
      <p>前两名匹配接近（最高项占前两名的 {(decision.ratio * 100).toFixed(1)}%），请确认本轮意图。解决方法使用预先绑定的配置。</p>
      <fieldset disabled={pending}><legend>确认意图</legend>{decision.candidates.map(candidate => <label key={candidate.id} style={{ display: 'block', margin: '8px 0' }}><input type="radio" name={radioGroup} value={candidate.id} checked={intentId === candidate.id} onChange={() => { setIntentId(candidate.id); setError(''); }}/> {candidate.business} · {candidate.name}（{Math.round(candidate.score * 100)}%）</label>)}</fieldset>
      {match && <p role="status">{configurationMessage}</p>}
      <button className="match-solution-confirm" disabled={pending || !allowed || !!match?.isFallback} onClick={confirm}>{pending ? <><LoaderCircle size={13} className="spin"/>正在获取回答</> : '确认意图并执行'}</button>
    </> : <><p><strong>{match ? `${match.business} · ${match.name}` : '无法确定或范围外'}</strong>{match && ` · ${Math.round(match.score * 100)}%`}</p><p role="status">{configurationMessage}{allowed && !match?.isFallback && '；按最高匹配意图自动执行，无需再次选择解决方法。'}</p></>}
    {error && <p className="error-text" role="alert">{error}</p>}
  </div>;
}
