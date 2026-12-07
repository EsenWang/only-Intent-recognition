import { useState } from 'react';
import { CircleAlert, Check, ChevronDown, Rocket } from 'lucide-react';
import type { ConversationTurn } from './conversations';

type TaskStep = { id: string; title: string; summary: string; lines: string[]; status: '完成' | '待配置' | '待补充' | '失败' | '结果未知' | '待完成' };

export function taskStepsForTurn(turn: ConversationTurn): TaskStep[] {
  const { result, solutionAnswers = [] } = turn;
  // Configuration choices do not prove a step ran. Only display produced outputs.
  const steps: TaskStep[] = [
    { id: 'intent', title: '意图识别', status: '完成', summary: `${result.matches.length} 个匹配结果`, lines: result.matches.length ? result.matches.map(m => `${m.business} · ${m.name} 匹配度 ${Math.round(m.score * 100)}%`) : ['本轮问题和历史信息未命中已启用意图的关键词。'] },
  ];
  if (!solutionAnswers.length) return steps;
  const blocked = solutionAnswers.filter(answer => /^(?:请先选择可用的数据源及数据表|尚未选择可用的数据连接|当前连接没有选择数据表|当前演示需要|本轮已开启“仅 NL2SQL”)/.test(answer.answer.split('\n\n')[1] ?? ''));
  const clarifications = solutionAnswers.filter(answer => answer.status === 'needs_human');
  if (clarifications.length) steps.push({ id: 'clarification', title: '需要补充信息', status: '待补充', summary: '上游等待澄清', lines: clarifications.map(answer => answer.answer) });
  const unfinished=solutionAnswers.filter(answer=>answer.status&&['failed','unknown','pending'].includes(answer.status));
  for(const answer of unfinished) steps.push({id:`handling-${answer.id}`,title:'解决方法处理',status:answer.status==='failed'?'失败':answer.status==='unknown'?'结果未知':'待完成',summary:answer.solutionName,lines:[answer.answer,...(answer.taskId?[`任务ID：${answer.taskId}`]:[])]});
  const produced = solutionAnswers.filter(answer => !blocked.includes(answer) && answer.status !== 'needs_human' && !unfinished.includes(answer));
  if (result.testOptions?.nl2sqlOnly) {
    // The local SQL demo produces this marker only after source/table validation.
    const generated = produced.filter(answer => answer.method === 'txt-2-sql' && answer.answer.split('\n\n')[1]?.startsWith('SQL 示例：'));
    if (generated.length) steps.push({ id: 'sql', title: '生成 SQL', status: '完成', summary: `${generated.length} 条 SQL`, lines: generated.map(answer => `${answer.intentName} → ${answer.solutionName}\n${answer.answer}`) });
    if (blocked.length) steps.push({ id: 'configuration', title: '解决方法检查', status: '待配置', summary: '需要补充配置', lines: blocked.map(answer => answer.answer) });
    return steps;
  }
  if (produced.length) steps.push({ id: 'answer', title: '解决方法回答', status: '完成', summary: `${produced.length} 条回答${produced.some(a=>a.demo)?'（含测试结果）':''}`, lines: produced.map(answer => `${answer.intentName} → ${answer.solutionName}\n${answer.answer}`) });
  if (blocked.length) steps.push({ id: 'configuration', title: '解决方法检查', status: '待配置', summary: '需要补充配置', lines: blocked.map(answer => answer.answer) });
  return steps;
}

export function TestTaskTimeline({ turn }: { turn: ConversationTurn }) {
  const [open, setOpen] = useState<string[]>([]);
  const { result } = turn;
  const steps = taskStepsForTurn(turn);
  const allOpen = steps.every(s => open.includes(s.id));
  return <section className="test-task-card" aria-label="任务步骤">
    <header><h3><Rocket size={20}/>任务开始</h3><div><span>{result.elapsedMs !== undefined ? `总用时 ${(result.elapsedMs / 1000).toFixed(1)} 秒` : '演示流程'}</span><button onClick={() => setOpen(allOpen ? [] : steps.map(s => s.id))} aria-expanded={allOpen}><ChevronDown size={13}/>{allOpen ? '收起全部' : '展开全部'}</button></div></header>
    <ol className="test-task-steps">{steps.map(step => <li key={step.id}>
      <span className={`test-step-check ${step.status !== '完成' ? 'needs-configuration' : ''}`}>{step.status !== '完成' ? <CircleAlert size={19}/> : <Check size={19}/>}</span>
      <button className="test-step-toggle" aria-expanded={open.includes(step.id)} aria-controls={`${turn.id}-${step.id}`} onClick={() => setOpen(prev => prev.includes(step.id) ? prev.filter(id => id !== step.id) : [...prev, step.id])}>
        <strong>{step.title}</strong><span className={`test-step-status ${step.status !== '完成' ? 'needs-configuration' : ''}`}>{step.status}</span><small>{step.summary}</small><ChevronDown size={14} className={open.includes(step.id) ? 'rotated' : ''}/>
      </button>
      {open.includes(step.id) && <div className="test-step-detail" id={`${turn.id}-${step.id}`}>{step.lines.map((line, i) => <p key={i}>{line}</p>)}</div>}
    </li>)}</ol>
  </section>;
}
