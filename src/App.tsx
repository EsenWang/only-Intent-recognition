import { SolutionReport } from './SolutionReport';
import { requestMe, loginRequest, logoutRequest, type AuthUser } from './authClient';
import { CredentialsPage } from './CredentialsPage';
import { flushServerStorage, serverStorageReady, saveServerSetting, getServerSetting, loadConversationHistory, saveConversationState } from './server-storage';
import { addProjectOneCompany, projectOneCompanySeedKey, settingsFor, runRecognition, recognitionInput, buildRecognitionConfig } from './recognition';
import { RecognitionPanel, MessageFields } from './RecognitionPanels';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Bot, Check, CheckCheck, ChevronDown, ChevronRight, Copy, Database, Folder, FolderOpen, HelpCircle, History, Layers3, LayoutGrid, LoaderCircle, MessageSquareText, Network, Pencil, Play, Plus, Rocket, Search, Settings2, SlidersHorizontal, Sparkles, Trash2, Users, X } from 'lucide-react';
import { roles as defaultRoles, type Role } from './data';
import { companyWorkspaceKey, createCandidateCombination, createRoleTemplate, updateRoleTemplate, type CandidateDraft, type RoleDraft, updateCandidateCombination } from './catalog';
import { companyPresetKey, loadCompanyCatalog } from './companyPresets';
import { CreateCard, EditCandidateDialog, NewCandidateDialog, NewRoleDialog } from './CreationDialogs';
import { createContext, matchCandidates, type ContextInput, type Match } from './matcher';
import { appendConversationTurn, conversationInput, createConversation, enterRoleConversation, loadConversationScenario, restoreConversationStore, type Conversation, type ConversationStore, type ConversationTurn, type RunResult, type SolutionAnswer } from './conversations';
import { detectRelatedIntents, relatedFromServer } from './relatedIntents';
import { companyStorageKey, companySeedKey, loadCompanies, CompanySelection, LoginScreen, type Company } from './AccessScreens';
import { SolutionsPage } from './SolutionsPage';
import { restoreConfig, restoreSolutions, singleSolutionIds, type Solution } from './solutions';
import { MatchSolutionPicker } from './MatchSolutionPicker';
import { handlingDecision, requestBoundSolutionAnswers, requestManualSolutionAnswer, requestSolutionFollowUpAnswer } from './solutionExecution';
import { DemoProvider, useDemo } from './DemoContext';
import { attachExecution, seedDemoBindings } from './demoStore';
import { TestTaskTimeline } from './TestTaskTimeline';
import { CandidateCard } from './CandidateCard';
import { RoleGrid, RoleIcon } from './RoleGrid';
import { Sidebar, Topbar } from './AppChrome';
import { previewJson } from './display';
import { copyText } from './ids';

const makeInput = (role?: Role): ContextInput => ({userId:'U-10086',profile:'',channel:'网页咨询',sessionId:'S-20261008-001',state:'进行中',query:role?.query ?? '',currentHistory:role?.history ?? '',historicalSummary:'',historicalSessionIds:'',historicalRawText:'',preferredLanguage:'auto',topK:3});

function sessionRows(result: RunResult): [string, string][] {
  const { context } = result;
  return [
    ['当前问题', context.query],
    ...(result.solutionStates ? [['绑定解决方法', result.solutionStates.map(item => `${item.name}（${item.enabled ? '已开启' : '已关闭'}，意图识别 ${item.config.testCount} 次）`).join('、') || '未绑定解决方法']] as [string, string][] : result.solution ? [['解决方法', result.solution.name], ['意图识别次数', `${result.solution.config.testCount} 次`]] as [string, string][] : []),
    ['职位', context.role_name ?? defaultRoles.find(role => role.id === context.role_id)?.name ?? ''],
    ['用户资料', context.basic_info.user_profile || '未填写'],
    ['渠道', context.basic_info.channel],
    ['会话状态', context.basic_info.session_state],
    ['当前会话历史', context.memory.current_session_text || '未填写'],
    ['历史会话摘要', context.memory.historical_session_summary || '未填写'],
    ['历史会话编号', context.basic_info.historical_session_index.join('、') || '未填写'],
    ['历史会话原文', context.memory.historical_session_raw_text || '未填写'],
    ['回复语言', context.language.reply_language === 'en' ? '英语' : '简体中文'],
    ['匹配范围', `${result.enabledCount} 个已启用组合`],
    ['候选数量', `${context.top_k} 个`],
  ];
}

function SessionSummary({ result }: { result: RunResult }) {
  return <dl className="session-summary">{sessionRows(result).map(([label, value]) =>
    <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
  )}</dl>;
}

const agentText = (name?: string) => name && name !== '未指定助手' ? name : '';
function solutionByline(answer: SolutionAnswer, result: RunResult) {
  const execution = answer.execution ?? result.matches.find(match => match.id === answer.matchId)?.execution;
  return [agentText(execution?.agentName), answer.solutionName, answer.execution?.modelName].filter(Boolean).join(' · ');
}
function formatResult(result: RunResult) {
  return [
    ...sessionRows(result).map(([label, value]) => `${label}：${value}`),
    '', '匹配结果（关键词匹配）',
    ...result.matches.flatMap((match, index) => [
      `${index + 1}. ${match.business} · ${match.name}：${Math.round(match.score * 100)}%`,
      `匹配依据：${match.reason}`,
      ...(agentText(match.execution?.agentName) ? [`负责的助手：${agentText(match.execution?.agentName)}`, `使用的模型：${match.execution?.modelName ?? '未选择'}`] : []),
    ]),
    ...(!result.matches.length ? ['未找到匹配结果'] : []),
  ].join('\n');
}

function MatchExplanation({ matches, id = 'test-match-explanation' }: { matches: Match[]; id?: string }) {
  const percent = (value: number) => `${Math.round(value * 100)}%`;
  return <div className="match-explanation" id={id}>
    <div className="match-explanation-title"><HelpCircle size={14}/>为什么得到这些匹配度？</div>
    
    <div className="explanation-list">{matches.map(match => <div key={match.id}>
      <div><strong>{match.business} · {match.name}</strong><span>{percent(match.score)}</span></div>
      <p>{match.reason}</p>
      <dl className="explanation-evidence">
        <div><dt>本轮命中词</dt><dd>{match.hits.join('、') || '无'}</dd></div>
        <div><dt>历史补充词</dt><dd>{match.historicalHits.join('、') || '无额外命中词'}</dd></div>
      </dl>
      <div className="score-calculation">基础 {percent(match.scoreDetails.base)} + 本轮 {percent(match.scoreDetails.queryContribution)} + 历史 {percent(match.scoreDetails.historyContribution)} = {percent(match.score)}{match.scoreDetails.base + match.scoreDetails.queryContribution + match.scoreDetails.historyContribution > match.scoreDetails.cap ? `（分数上限 ${percent(match.scoreDetails.cap)}）` : ''}</div>
    </div>)}</div>
    {!matches.length && <p>当前没有匹配结果：本轮问题与历史信息都未命中已启用组合的关键词。</p>}
  </div>;
}

function ConversationNavigation({ conversations, activeId, role, roles, onSelect, onSelectRole, onCreate, onRename, onDelete }: {
  roles: Role[];
  conversations: Conversation[]; activeId: string; role: Role;
  onSelect: (id: string) => void; onSelectRole: (role: Role) => void;
  onCreate: (role: Role) => void; onRename: (id: string, title: string) => void; onDelete: (id: string) => void;
}) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  useEffect(() => { setCollapsed(prev => ({ ...prev, [role.id]: false })); setEditingId(null); }, [role.id, activeId]);
  function saveTitle(id: string) { if (title.trim()) onRename(id, title.trim()); setEditingId(null); }
  return <aside className="conversation-sidebar" aria-label="历史对话">
    <div className="conversation-sidebar-heading"><h2>对话</h2><span>{conversations.length}</span></div>
    <button className="new-conversation-button" onClick={() => onCreate(role)}><Plus size={16}/>新建对话</button>
    <div className="conversation-folders">{roles.map(item => {
      const children = conversations.filter(conversation => conversation.roleId === item.id).sort((a, b) => b.updatedAt - a.updatedAt);
      const expanded = collapsed[item.id] === false || (collapsed[item.id] === undefined && (role.id === item.id || children.length > 0));
      return <section className={`conversation-folder ${role.id === item.id ? 'selected-role' : ''}`} key={item.id}>
        <div className="conversation-folder-heading">
          <button className="folder-toggle" aria-label={`${expanded ? '收起' : '展开'}${item.name}对话`} aria-expanded={expanded} onClick={() => setCollapsed(prev => ({ ...prev, [item.id]: expanded }))}>{expanded ? <ChevronDown size={13}/> : <ChevronRight size={13}/>}</button>
          <button className="folder-select" onClick={() => { setCollapsed(prev => ({ ...prev, [item.id]: false })); onSelectRole(item); }}>{expanded ? <FolderOpen size={17}/> : <Folder size={17}/>}<span>{item.name}</span></button>
          <button className="folder-create" aria-label={`新建${item.name}对话`} title={`新建${item.name}对话`} onClick={() => onCreate(item)}><Plus size={14}/></button>
        </div>
        {expanded && <div className="conversation-children">{children.map(conversation => <div className={`conversation-entry ${activeId === conversation.id ? 'active' : ''}`} key={conversation.id}>
          {editingId === conversation.id ? <form className="conversation-rename" onSubmit={event => { event.preventDefault(); saveTitle(conversation.id); }}><input aria-label="对话名称" autoFocus maxLength={40} value={title} onChange={event => setTitle(event.target.value)} onKeyDown={event => { if (event.key === 'Escape') setEditingId(null); }}/><button aria-label="保存对话名称" type="submit"><Check size={13}/></button><button aria-label="取消重命名" type="button" onClick={() => setEditingId(null)}><X size={13}/></button></form> : <>
            <button className="conversation-select" aria-current={activeId === conversation.id ? 'page' : undefined} title={conversation.title} onClick={() => onSelect(conversation.id)}><MessageSquareText size={13}/><span>{conversation.title}</span></button>
            <div className="conversation-entry-actions"><button aria-label={`重命名${conversation.title}`} title="重命名" onClick={() => { setEditingId(conversation.id); setTitle(conversation.title); }}><Pencil size={12}/></button><button aria-label={`删除${conversation.title}`} title="删除对话" onClick={() => onDelete(conversation.id)}><Trash2 size={12}/></button></div>
          </>}
        </div>)}{!children.length && <button className="folder-empty" onClick={() => onCreate(item)}><Plus size={12}/>新建对话</button>}</div>}
      </section>;
    })}</div>
  </aside>;
}

function RecognitionResult({ result, confirmed, pending, onConfirm, actionError }: {
  result: RunResult;
  /** 已经单独处理过的附加诉求（按 matchId 记） */
  confirmed?: Set<string>;
  pending?: string | null;
  onConfirm?: (id: string) => void;
  actionError?: string;
}) {
  const info = result.recognition!;
  const decision = handlingDecision(result);
  const criteria = (info.request as any)?.questions?.intent?.criteria ?? {};
  const related = info.related ?? [];
  const relatedIds = new Set(related.map(item => item.id));
  const competing = Object.entries(info.probabilities).filter(([id]) => !relatedIds.has(id)).sort((a, b) => b[1] - a[1]).slice(0, result.context.top_k);
  return <div className="recognition-result">
    <h3>{decision.needsConfirmation ? '候选意图待确认' : `主意图 · ${decision.match?.name ?? '无法确定或范围外'}`}</h3>
    <p>{info.source === 'contract_fixture' ? '隔离合同测试，非真实模型识别' : '模型识别'} · 版本 {info.version.slice(0, 8)} · 置信度 {Math.round(info.confidence * 100)}%</p>
    {info.lowConfidence && <p>置信度低于配置门槛，建议人工复核。</p>}
    {related.length > 0 && <div className="related-intents">
      <div className="related-intents-head"><Layers3 size={14}/><strong>另发现 {related.length} 个诉求</strong><span>{related.every(item => confirmed?.has(item.id)) ? '已处理' : '待确认'}</span></div>
      <div className="related-intents-grid">{related.map(item => <div className={`related-intent-card ${confirmed?.has(item.id) ? 'confirmed' : ''}`} key={item.id}>
        <div className="related-intent-meta"><span>{item.business}</span><b>{Math.round(item.probability * 100)}%</b></div>
        <h4>{item.name}</h4>
        <small>不计入主意图，确认后单独处理</small>
        {confirmed?.has(item.id)
          ? <span className="related-intent-done">已单独处理</span>
          : onConfirm && <button type="button" className="related-intent-confirm" disabled={pending === item.id} onClick={() => onConfirm(item.id)}>{pending === item.id ? '处理中…' : '确认处理'}</button>}
      </div>)}</div>
      {actionError && <p className="error-text" role="alert">{actionError}</p>}
      <small className="related-intents-note">来自一次单独的「还有没有别的诉求」判断，表示这句话里可能还有另一件事；不计入主意图，点「确认处理」会单独跑一次它绑定的解决方法。</small>
    </div>}
    <small>{related.length > 0 ? '以下为未计入上方诉求的其余候选概率，业务处理只使用主意图。' : '以下为竞争候选的概率，业务处理只使用主意图。'}</small>{competing.map(([id, probability]) => <div className="recognition-probability" key={id}><span>{criteria[id]?.name ?? id}</span><b>{(probability * 100).toFixed(1)}%</b></div>)}<details><summary>完整概率与本次识别请求</summary><pre>{previewJson({ probabilities: info.probabilities, request: info.request })}</pre></details>
  </div>;
}

function ConversationMessages({ turn, solutions, onAnswer, onFollowUp, showDetails }: { turn: ConversationTurn; solutions: Solution[]; onAnswer: (turnId: string, answer: SolutionAnswer) => void; onFollowUp: (turnId: string, answer: SolutionAnswer, followUp: string) => Promise<void>; showDetails: boolean }) {
  const [contextOpen, setContextOpen] = useState(false);
  const [explainOpen, setExplainOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const [followUps, setFollowUps] = useState<Record<string, string>>({});
  const [followUpPending, setFollowUpPending] = useState<string | null>(null);
  const [followUpError, setFollowUpError] = useState('');
  const { result } = turn;
  const hasHandlingAnswer = !!turn.solutionAnswers?.length;
  const methods = result.testOptions?.nl2sqlOnly ? solutions.filter(s => restoreConfig(s.config, s.id).method === 'txt-2-sql') : solutions;
  // 附加诉求的确认：找它绑定的解决方法单独跑一次，结果作为一条独立回答挂在同一轮。
  const { store: demoStore, companyId } = useDemo();
  const [relatedPending, setRelatedPending] = useState<string | null>(null);
  const [relatedError, setRelatedError] = useState('');
  const confirmedRelated = new Set((turn.solutionAnswers ?? []).map(answer => answer.matchId));
  async function confirmRelated(id: string) {
    const match = result.matches.find(item => item.id === id);
    if (!match) { setRelatedError('这条诉求已不在当前识别结果里，请重新识别。'); return; }
    const solution = methods.find(item => item.id === singleSolutionIds(match.solutionIds)[0]);
    if (!solution) { setRelatedError(`「${match.name}」还没有绑定解决方法，请先到「解决方法」里完成绑定。`); return; }
    if (result.solutionStates?.some(state => state.id === solution.id && state.enabled) === false) { setRelatedError(`已绑定「${solution.name}」，但本轮关闭了解决方法执行。`); return; }
    setRelatedPending(id); setRelatedError('');
    try {
      const answer = await requestManualSolutionAnswer(solution, match, result, demoStore, { agentId: '', modelId: '' }, new AbortController().signal, companyId);
      onAnswer(turn.id, answer);
    } catch (failure) { setRelatedError(failure instanceof Error ? failure.message : '处理失败，请重试。'); }
    finally { setRelatedPending(null); }
  }
  async function copy() {
    try { await copyText([formatResult(result), ...(turn.solutionAnswers ?? []).map(item => `\n${item.business} · ${item.intentName}\n${item.solutionName}${item.status === 'needs_human' ? '需要补充信息' : '回答'}：\n${item.answer}`)].join('\n')); setCopyError(false); setCopied(true); setTimeout(() => setCopied(false), 1800); }
    catch { setCopyError(true); }
  }
  return <div className="test-turn">
    <div className="chat-message user"><div className="message-bubble">{result.query}</div><span className="message-avatar user-avatar-chat">我</span></div>
    <div className="chat-message assistant"><span className="message-avatar"><Bot size={22}/></span><div className="assistant-result">
      {showDetails && !result.recognition && <TestTaskTimeline turn={turn}/>}{result.recognition && <RecognitionResult result={result} confirmed={confirmedRelated} pending={relatedPending} onConfirm={confirmRelated} actionError={relatedError}/>} 
      {!hasHandlingAnswer && <div className="message-bubble result-bubble"><strong>{result.recognition ? '主意图处理' : '匹配结果（演示关键词评分）'}</strong>
        <MatchSolutionPicker result={result} solutions={methods} onAnswer={answer => onAnswer(turn.id, answer)}/>
      </div>}
      {(turn.solutionAnswers ?? []).map(answer => <div className="message-bubble solution-answer-bubble" key={answer.id}>
        <div className="test-answer-heading"><strong>{answer.business} · {answer.intentName}</strong><span className="solution-demo-label">{answer.fallback ? '降级测试结果' : answer.status === 'needs_human' ? '需要补充信息' : answer.status === 'failed' ? '处理失败' : answer.status === 'unknown' ? '结果未知' : answer.status === 'pending' ? '处理中' : answer.demo ? '演示回答' : '接口回答'}</span></div>
        <div className="test-answer-byline">{solutionByline(answer, result)}</div><SolutionReport answer={answer.answer}/>{answer.fallback && <p role="status">接口未成功完成，已返回固定测试值。{answer.error?.message}{answer.status === 'unknown' && ' 执行结果未知，请核对任务，不要直接重试。'}</p>}{(answer.references?.length ?? 0) > 0 && <div className="solution-citations"><span>引用来源</span><ol>{answer.references!.map((reference, index) => <li key={`${reference.chunk_id ?? reference.title}-${index}`} title={reference.content ?? ''}><b>[{index + 1}]</b>{reference.title}{reference.chunk_id ? <code>{reference.chunk_id.slice(0, 8)}</code> : null}</li>)}</ol></div>}{answer.taskId && <small>任务ID：{answer.taskId}</small>}{answer.status === 'needs_human' && <><p role="status">请补充上面的问题后继续，回答会在当前窗口追加到本轮对话。{answer.externalRequestId && ` 外部任务：${answer.externalRequestId}`}</p><form className="solution-follow-up" onSubmit={async event => { event.preventDefault(); const followUp = followUps[answer.id]?.trim() ?? ''; if (!followUp || followUpPending) return; setFollowUpPending(answer.id); setFollowUpError(''); try { await onFollowUp(turn.id, answer, followUp); setFollowUps(prev => ({ ...prev, [answer.id]: '' })); } catch (error) { setFollowUpError(error instanceof Error ? error.message : '补充信息提交失败，请重试。'); } finally { setFollowUpPending(null); } }}><textarea aria-label="补充信息" rows={2} value={followUps[answer.id] ?? ''} onChange={event => setFollowUps(prev => ({ ...prev, [answer.id]: event.target.value }))} placeholder="请输入补充信息" disabled={followUpPending === answer.id}/><button type="submit" disabled={followUpPending === answer.id || !(followUps[answer.id]?.trim())}>{followUpPending === answer.id ? '提交中…' : '提交补充信息'}</button></form>{followUpError && followUpPending === null && <p className="error-text" role="alert">{followUpError}</p>}</>}
      </div>)}
      <div className="chat-result-actions"><button aria-expanded={contextOpen} onClick={() => setContextOpen(!contextOpen)}><Layers3 size={14}/>会话信息</button><button aria-expanded={explainOpen} onClick={() => setExplainOpen(!explainOpen)}><HelpCircle size={14}/>{result.recognition ? '概率说明' : '匹配度说明'}</button><button onClick={copy}>{copied ? <Check size={14}/> : <Copy size={14}/>} {copied ? '已复制' : '复制结果'}</button></div>
      {contextOpen && <SessionSummary result={result}/>}{explainOpen && result.recognition && <p>候选概率表示各类别在同次识别中的竞争分布；置信度来自模型回执，均不代表经过业务核验的事实。</p>}{explainOpen && !result.recognition && <MatchExplanation matches={result.matches} id={`match-explanation-${turn.id}`}/>} 
      {turn.feedback && <p className="test-feedback-saved">人工反馈：{turn.feedback.rating === 'helpful' ? '有帮助' : '需要改进'}{turn.feedback.comment && ` · ${turn.feedback.comment}`}</p>}
      {copyError && <p className="error-text" role="alert">复制失败，请重试。</p>}
    </div></div>
  </div>;
}

function TestController({ storageKey, enabled, onBack, initialRole, roles }: { storageKey: string; enabled: Record<string, string[]>; onBack: () => void; initialRole: Role | null; roles: Role[] }) {
  const { store: demoStore, companyId } = useDemo();
  const [solutions] = useState<Solution[]>(() => restoreSolutions(companyId));
  const [store, setStore] = useState<ConversationStore>(() => {
    let saved: ConversationStore;
    try { saved = restoreConversationStore(getServerSetting(storageKey), roles); }
    catch { saved = restoreConversationStore(null, roles); }
    return initialRole ? enterRoleConversation(saved, initialRole) : saved;
  });
  const [processing, setRunning] = useState(false);
  const [phase, setPhase] = useState(0);
  const [pendingQuery, setPendingQuery] = useState('');
  const [error, setError] = useState('');
  const runRef = useRef(0);
  const answerRequestRef = useRef<AbortController | null>(null);
  const conversation = store.conversations.find(item => item.id === store.activeId)!;
  const running = processing || conversation.historyLoaded === false;
  const role = roles.find(item => item.id === conversation.roleId)!;
  const boundIds = new Set(role.candidates.filter(candidate => enabled[role.id].includes(candidate.id)).flatMap(candidate => candidate.solutionIds ?? []));
  const boundSolutions = solutions.filter(solution => boundIds.has(solution.id));
  useEffect(() => { void saveConversationState(storageKey, store).catch(e=>setError(e.message)); }, [store, storageKey]);
  useEffect(() => {
    if (conversation.historyLoaded !== false) return;
    let cancelled = false;
    void loadConversationHistory(storageKey, conversation.id).then(turns => {
      if (!cancelled) setStore(previous => ({ ...previous, conversations: previous.conversations.map(item => item.id === conversation.id ? { ...item, turns, historyLoaded: true } : item) }));
    }).catch(error => { if (!cancelled) setError(error.message); });
    return () => { cancelled = true; };
  }, [storageKey, conversation.id, conversation.historyLoaded]);
  useEffect(() => () => { runRef.current++; answerRequestRef.current?.abort(); }, []);
  function stopRun() { runRef.current++; answerRequestRef.current?.abort(); setRunning(false); setPendingQuery(''); setError(''); }
  function select(id: string) { stopRun(); setStore(prev => ({ ...prev, activeId: id })); }
  function create(next: Role) {
    stopRun();
    const fresh = createConversation(next, true);
    setStore(prev => ({ activeId: fresh.id, conversations: [fresh, ...prev.conversations] }));
  }
  function selectRole(next: Role) {
    stopRun();
    setStore(prev => enterRoleConversation(prev, next));
  }
  function update(id: string, transform: (item: Conversation) => Conversation) {
    setStore(prev => ({ ...prev, conversations: prev.conversations.map(item => item.id === id ? transform(item) : item) }));
  }
  function field<K extends keyof ContextInput>(key: K, value: ContextInput[K]) {
    update(conversation.id, item => ({ ...item, input: { ...item.input, [key]: value } })); setError('');
  }
  function setBoundSolutionsEnabled(active: boolean) {
    if (running || !boundSolutions.length) return;
    update(conversation.id, item => ({ ...item, boundSolutionsEnabled: active, updatedAt: Date.now() }));
  }
  function remove(id: string) {
    stopRun();
    setStore(prev => {
      const removed = prev.conversations.find(item => item.id === id)!;
      const remaining = prev.conversations.filter(item => item.id !== id);
      if (prev.activeId !== id) return { ...prev, conversations: remaining };
      const replacement = remaining.find(item => item.roleId === removed.roleId) ?? remaining[0];
      if (replacement) return { activeId: replacement.id, conversations: remaining };
      const fresh = createConversation(roles.find(item => item.id === removed.roleId)!, true);
      return { activeId: fresh.id, conversations: [fresh] };
    });
  }
  async function recordRecognition(result: RunResult, recognitionSessionId?: string) {
    const recorded=appendConversationTurn(recognitionSessionId?{...conversation,recognitionSessionId}:conversation,result);
    const next={...store,conversations:store.conversations.map(item=>item.id===conversation.id?recorded:item)};
    setStore(next);setPendingQuery('');
    await saveConversationState(storageKey,next);
    return recorded.turns[recorded.turns.length-1].id;
  }
  async function run() {
    if (running) return;
    const input = conversationInput(conversation);
    if (!input.query.trim()) { setError('请先输入本轮用户问题。'); return; }
    const candidates = role.candidates.filter(item => enabled[role.id].includes(item.id));
    if (!candidates.length) { setError('请先在意图选择中启用至少一个组合。'); return; }
    const runId = ++runRef.current;
    const startedAt = performance.now();
    setRunning(true); setError(''); setPendingQuery(input.query);
    // “仅 NL2SQL / 深度思考”开关已从界面移除：历史会话里可能仍残留 true，这里统一钉成 false，
    // 避免出现“按钮没有了、行为却还开着”的隐形状态。底层能力保留，将来恢复入口时改回读取 testResources 即可。
    const testOptions = { ...conversation.testResources, nl2sqlOnly: false, thinkingEnabled: false };
    if (settingsFor(role).method === 'jev') {
      try {
        setPhase(2);
        const record = await runRecognition(companyId, role, enabled[role.id], conversation);
        if (runRef.current !== runId) return;
        const recognitionCandidates = buildRecognitionConfig(role, enabled[role.id]).intents.filter(intent => intent.enabled).map(intent => role.candidates.find(candidate => candidate.id === intent.id) ?? { id: intent.id, name: intent.name, domain: role.id, action: intent.id, business: '其他', description: intent.definition, hint: 'rag' as const, keywords: [], isFallback: intent.is_fallback });
        const actual = recognitionInput(conversation, role);
        const included = actual.history_mode === 'none' ? [] : actual.history_mode === 'recent' ? actual.messages.slice(-actual.recent_n) : actual.messages;
        const snapshot = { ...conversation.input, profile: actual.background ?? '', currentHistory: included.map(m => `${m.role}: ${m.text}`).join('\n'), historicalSummary: '', historicalRawText: '' };
        const result: RunResult = { context: createContext(snapshot, role), query: actual.query, enabledCount: candidates.length, elapsedMs: Math.round(performance.now() - startedAt), recognition: { source: record.source, version: record.config_version, confidence: record.result.confidence, probabilities: record.result.probabilities, request: record.request, lowConfidence: record.display_settings.low_confidence_enabled !== false && record.result.confidence < record.display_settings.low_confidence, related: relatedFromServer(record.result.related, recognitionCandidates) ?? detectRelatedIntents(record.result.probabilities, recognitionCandidates) }, testOptions, matches: attachExecution(recognitionCandidates.map(candidate => ({ ...candidate, score: record.result.probabilities[candidate.id] ?? 0, reason: '模型返回的候选概率。', hits: [], historicalHits: [], scoreDetails: { base: 0, queryContribution: 0, historyContribution: 0, cap: 1 } })).sort((a, b) => b.score - a.score), demoStore, testOptions), solutionStates: boundSolutions.map(solution => ({ id: solution.id, name: solution.name, config: restoreConfig(solution.config, solution.id), enabled: conversation.boundSolutionsEnabled !== false })) };
        const turnId=await recordRecognition(result,record.session_id);
        if(runRef.current!==runId)return;
        setPhase(3);
        const controller = new AbortController(); answerRequestRef.current = controller;
        const answers = await requestBoundSolutionAnswers(result, solutions, controller.signal, companyId);
        if (runRef.current !== runId || controller.signal.aborted) return;
        update(conversation.id,item=>({...item,turns:item.turns.map(turn=>turn.id===turnId?{...turn,solutionAnswers:answers}:turn)}));
      } catch (e) { if (runRef.current === runId) setError(e instanceof Error ? e.message : '识别失败。'); }
      finally { if (runRef.current === runId) { answerRequestRef.current=null;setRunning(false); setPendingQuery(''); } }
      return;
    }
    for (let step = 0; step < 3; step++) {
      setPhase(step); await new Promise(resolve => setTimeout(resolve, 320));
      if (runRef.current !== runId) return;
    }
    const result: RunResult = { context: createContext(input, { ...role, candidates }), matches: attachExecution(matchCandidates({ ...input, topK: Math.max(2, input.topK) }, candidates), demoStore, testOptions), query: input.query.trim(), enabledCount: candidates.length, testOptions,
      solutionStates: boundSolutions.map(solution => ({ id: solution.id, name: solution.name, config: restoreConfig(solution.config, solution.id), enabled: conversation.boundSolutionsEnabled !== false })) };
    const controller = new AbortController();
    answerRequestRef.current = controller;
    try {
      const turnId=await recordRecognition(result);
      if(runRef.current!==runId)return;
      if (result.matches.some(match => solutions.some(solution => match.solutionIds?.includes(solution.id) && result.solutionStates?.some(state => state.id === solution.id && state.enabled) && (!testOptions.nl2sqlOnly || restoreConfig(solution.config, solution.id).method === 'txt-2-sql')))) setPhase(3);
      const answers = await requestBoundSolutionAnswers(result, solutions, controller.signal, companyId);
      if (controller.signal.aborted || runRef.current !== runId) return;
      result.elapsedMs = Math.round(performance.now() - startedAt);
      update(conversation.id,item=>({...item,turns:item.turns.map(turn=>turn.id===turnId?{...turn,solutionAnswers:answers}:turn)}));
    } catch (error) {
      if (controller.signal.aborted || runRef.current !== runId) return;
      setError(error instanceof Error ? error.message : '回答请求异常，未能确认结果。');
    } finally {
      if (answerRequestRef.current === controller) answerRequestRef.current = null;
    }
    setRunning(false); setPendingQuery('');
  }
  async function followUp(turnId: string, previous: SolutionAnswer, followUpText: string) {
    if (running) throw new Error('当前仍有请求处理中，请稍候。');
    const turn = conversation.turns.find(item => item.id === turnId);
    const solution = solutions.find(item => item.id === previous.solutionId);
    const match = turn?.result.matches.find(item => item.id === previous.matchId);
    if (!turn || !solution || !match) throw new Error('找不到需要继续处理的原任务。');
    const controller = new AbortController();
    answerRequestRef.current = controller; setRunning(true); setError('');
    try {
      const answer = await requestSolutionFollowUpAnswer(solution, match, turn.result, followUpText, controller.signal, companyId, previous.externalRequestId ?? previous.taskId);
      if (!controller.signal.aborted) update(conversation.id, item => ({ ...item, updatedAt: Date.now(), turns: item.turns.map(current => current.id === turnId ? { ...current, solutionAnswers: [...(current.solutionAnswers ?? []), answer] } : current) }));
    } finally {
      if (answerRequestRef.current === controller) answerRequestRef.current = null;
      setRunning(false);
    }
  }
  return <TestWorkspace solutions={boundSolutions} availableSolutions={solutions} onSolutionAnswer={(turnId, answer) => update(conversation.id, item => ({ ...item, updatedAt: Date.now(), turns: item.turns.map(turn => turn.id === turnId ? { ...turn, solutionAnswers: [...(turn.solutionAnswers ?? []), answer] } : turn) }))} onFollowUp={followUp} onSetBoundSolutionsEnabled={setBoundSolutionsEnabled} role={role} roles={roles} input={conversation.input} enabled={enabled} conversation={conversation} conversations={store.conversations} running={running} phase={phase} pendingQuery={pendingQuery} loadingHistory={conversation.historyLoaded === false} error={error} onBack={onBack} onSelectRole={selectRole} onSelectConversation={select} onCreateConversation={create} onRenameConversation={(id, title) => update(id, item => ({ ...item, title, updatedAt: Date.now() }))} onDeleteConversation={remove} onField={field} onRun={run} onLoadExample={() => { update(conversation.id, item => ({ ...item, input: loadConversationScenario(item, role).input })); setError(''); }}/>
}

type TestWorkspaceProps = {
  solutions: Solution[];
  availableSolutions: Solution[];
  onSolutionAnswer: (turnId: string, answer: SolutionAnswer) => void;
  onFollowUp: (turnId: string, answer: SolutionAnswer, followUp: string) => Promise<void>;
  onSetBoundSolutionsEnabled: (active: boolean) => void;
  roles: Role[];
  role: Role;
  input: ContextInput;
  enabled: Record<string, string[]>;
  conversation: Conversation;
  conversations: Conversation[];
  running: boolean;
  loadingHistory?: boolean;
  phase: number;
  pendingQuery: string;
  error: string;
  onBack: () => void;
  onSelectRole: (role: Role) => void;
  onField: <K extends keyof ContextInput>(key: K, value: ContextInput[K]) => void;
  onRun: () => void;
  onSelectConversation: (id: string) => void;
  onCreateConversation: (role: Role) => void;
  onRenameConversation: (id: string, title: string) => void;
  onDeleteConversation: (id: string) => void;
  onLoadExample: () => void;
};

function TestWorkspace({ solutions, availableSolutions, onSolutionAnswer, onFollowUp, onSetBoundSolutionsEnabled, role, roles, input, enabled, conversation, conversations, running, phase, pendingQuery, loadingHistory, error, onBack, onSelectRole, onSelectConversation, onCreateConversation, onRenameConversation, onDeleteConversation, onField, onRun, onLoadExample }: TestWorkspaceProps) {
  const [wideLayout, setWideLayout] = useState(() => window.matchMedia('(min-width: 1200px)').matches);
  const [historyOpen, setHistoryOpen] = useState(wideLayout);
  const [contextOpen, setContextOpen] = useState(wideLayout);
  const [showDetails, setShowDetails] = useState(true);
  const historyRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => { historyRef.current?.scrollTo({ top: historyRef.current.scrollHeight, behavior: 'smooth' }); }, [conversation.id, conversation.turns.length, conversation.turns.reduce((count, turn) => count + (turn.solutionAnswers?.length ?? 0), 0), running]);
  useEffect(() => {
    const media = window.matchMedia('(min-width: 1200px)');
    const resize = () => { setWideLayout(media.matches); setHistoryOpen(media.matches); setContextOpen(media.matches); };
    media.addEventListener('change', resize);
    return () => media.removeEventListener('change', resize);
  }, []);
  useEffect(() => { if (!wideLayout) { setHistoryOpen(false); setContextOpen(false); } }, [conversation.id, wideLayout]);
  useEffect(() => { if (!wideLayout && contextOpen) dialogRef.current?.showModal(); else dialogRef.current?.close(); }, [contextOpen, wideLayout]);
  const phaseLabel = ['读取会话信息…', '整理信息…', '匹配意图选择…', '正在获取回答…'][phase] ?? '正在处理…';
  const bindingEnabled = solutions.length > 0 && conversation.boundSolutionsEnabled !== false;
  const optionsDisabled = running || !bindingEnabled;
  const contextPanel = (
      <aside className="test-context-panel"><div className="context-panel-heading"><span className="panel-icon"><Users size={18}/></span><h3>用户与会话信息</h3><button className="test-icon-button" aria-label="关闭会话设置" onClick={() => setContextOpen(false)}><X size={18}/></button></div>
        <fieldset disabled={running}>{settingsFor(role).method === 'jev' && <div className="recognition-test-context"><label>本次历史选择<select value={input.recognitionHistoryMode ?? settingsFor(role).historyMode} onChange={e => onField('recognitionHistoryMode', e.target.value as 'none' | 'recent' | 'all')}><option value="none">不使用消息历史</option><option value="recent">最近 N 条消息</option><option value="all">全部消息历史</option></select></label>{(input.recognitionHistoryMode ?? settingsFor(role).historyMode) === 'recent' && <label>最近消息数<input type="number" min={1} max={500} value={input.recognitionRecentN ?? settingsFor(role).recentN} onChange={e => onField('recognitionRecentN', Number(e.target.value))}/></label>}<details><summary>手工补充带角色历史</summary><MessageFields value={input.recognitionMessages ?? []} onChange={v => onField('recognitionMessages', v)}/></details><small>用户资料作为背景；手工历史、摘要及历次用户发言按所选历史策略纳入。演示分类和演示回答不作为真实客服历史。</small></div>}<div className="form-two"><label>渠道来源<select aria-label="渠道来源" value={input.channel} onChange={e=>onField('channel',e.target.value)}><option>网页咨询</option><option>应用内咨询</option><option>邮件</option><option>电话转写</option></select></label><label>会话状态<select aria-label="会话状态" value={input.state} onChange={e=>onField('state',e.target.value)}><option>进行中</option><option>等待用户补充</option><option>新会话</option></select></label></div><label>用户基础信息 <span className="optional">选填</span><input value={input.profile} onChange={e=>onField('profile',e.target.value)} placeholder="填写用户基础信息"/></label><div className="form-divider"/><label>当前会话历史<textarea rows={3} value={input.currentHistory} onChange={e=>onField('currentHistory',e.target.value)} placeholder="填写当前会话历史"/></label><label>历史会话摘要 <span className="optional">选填</span><textarea rows={2} value={input.historicalSummary} onChange={e=>onField('historicalSummary',e.target.value)} placeholder="填写历史会话摘要"/></label><details className="history-details"><summary>历史会话记录 <span>选填</span></summary><label>历史会话编号<input value={input.historicalSessionIds ?? ''} onChange={e=>onField('historicalSessionIds',e.target.value)} placeholder="会话编号"/></label><label>历史会话原文<textarea rows={2} value={input.historicalRawText ?? ''} onChange={e=>onField('historicalRawText',e.target.value)} placeholder="填写历史会话原文"/></label></details><div className="context-scope-box"><div><Network size={15}/><strong>匹配范围 · {role.name}</strong></div><span>{enabled[role.id].length} 个已启用意图选择</span><label className="result-count">候选结果数量<select aria-label="候选结果数量" value={input.topK} onChange={e=>onField('topK',Number(e.target.value))}>{Array.from({ length: settingsFor(role).method === 'jev' ? 255 : 7 }, (_, i) => i + 1).map(n=><option key={n} value={n}>{n} 个</option>)}</select></label></div></fieldset>
        
<button className="test-dialog-done" onClick={() => setContextOpen(false)}>完成</button></aside>
  );
  return <section className="test-workspace">
    <header className="test-workspace-heading">
      <div className="test-workspace-title"><button className="test-icon-button" onClick={onBack} aria-label="返回职位意图"><ArrowLeft size={18}/></button><h1>测试工作台</h1><span className="test-demo-badge">{settingsFor(role).method === 'jev' ? '模型识别' : '演示'}</span></div>
      <div className="test-workspace-tools"><button className="test-toolbar-button" aria-label="历史对话" aria-expanded={historyOpen} onClick={() => setHistoryOpen(!historyOpen)}><History size={16}/><span>历史对话</span></button><button className="test-toolbar-button" aria-label="会话设置" aria-expanded={contextOpen} onClick={() => setContextOpen(wideLayout ? !contextOpen : true)}><SlidersHorizontal size={16}/><span>会话设置</span></button><span className="test-agent-pill">{role.name} · 智能问数</span></div>
    </header>
    <div className={`test-workspace-layout ${wideLayout && historyOpen ? 'has-history-panel' : ''} ${wideLayout && contextOpen ? 'has-context-panel' : ''}`}>
      {wideLayout && historyOpen && <div className="test-history-panel"><button className="test-history-close" aria-label="收起历史对话" onClick={() => setHistoryOpen(false)}><X size={17}/></button><ConversationNavigation roles={roles} conversations={conversations} activeId={conversation.id} role={role} onSelect={onSelectConversation} onSelectRole={onSelectRole} onCreate={onCreateConversation} onRename={onRenameConversation} onDelete={onDeleteConversation}/></div>}
    <div className="test-chat-body">
      {!wideLayout && historyOpen && <><button className="test-history-backdrop" aria-label="关闭历史对话" onClick={() => setHistoryOpen(false)}/><div className="test-history-drawer"><button className="test-history-close" aria-label="收起历史对话" onClick={() => setHistoryOpen(false)}><X size={17}/></button><ConversationNavigation roles={roles} conversations={conversations} activeId={conversation.id} role={role} onSelect={onSelectConversation} onSelectRole={onSelectRole} onCreate={onCreateConversation} onRename={onRenameConversation} onDelete={onDeleteConversation}/></div></>}
      <div className="test-chat-scroll" ref={historyRef} aria-live="polite" aria-busy={running}><div className="test-chat-content">
        <div className="test-conversation-caption">{conversation.title} · {new Date(conversation.createdAt).toLocaleDateString('zh-CN')}</div>
        {!conversation.turns.length && !running && <div className="test-welcome"><span className="test-welcome-icon"><Bot size={34}/></span><h2>你好，有什么可以帮你查询？</h2><p>输入问题，查看意图识别过程与演示回答。</p><button onClick={onLoadExample}>载入{role.name}示例<ArrowRight size={15}/></button></div>}
        {conversation.turns.map(turn => <ConversationMessages key={turn.id} turn={turn} solutions={availableSolutions} onAnswer={onSolutionAnswer} onFollowUp={onFollowUp} showDetails={showDetails}/>)}
        {loadingHistory && <p role="status"><LoaderCircle size={17} className="spin"/>正在读取历史会话…</p>}
        {running && !loadingHistory && <div className="test-turn"><div className="chat-message user"><div className="message-bubble">{pendingQuery}</div><span className="message-avatar user-avatar-chat">我</span></div><div className="chat-message assistant"><span className="message-avatar"><Bot size={22}/></span><div className="test-pending-card"><h3><Rocket size={19}/>任务开始</h3><div><LoaderCircle size={17} className="spin"/>{phaseLabel}</div></div></div></div>}
      </div></div>
      <div className="test-composer-area"><div className="test-composer-inner">
        <div className="test-resource-selectors">
          <button className="test-option-chip" disabled={running || !solutions.length} aria-pressed={!!solutions.length && conversation.boundSolutionsEnabled !== false} onClick={() => onSetBoundSolutionsEnabled(conversation.boundSolutionsEnabled === false)}><Layers3 size={14}/>绑定方法<span>{solutions.length && conversation.boundSolutionsEnabled !== false ? '开' : '关'}</span></button>
          <button className="test-option-chip" onClick={onLoadExample} disabled={running}><Sparkles size={14}/>载入示例</button>
        </div>
        <textarea className="test-question-input" aria-label="本轮用户问题" rows={3} maxLength={2000} value={input.query} disabled={running} onChange={e => onField('query', e.target.value)} onKeyDown={e => { if(e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); onRun(); } }} placeholder="在这里提问，例如：查询今天各批次的检验结果与合格率…"/>
        <div className="test-composer-actions"><div className="test-option-chips">
          <button className="test-option-chip" disabled={optionsDisabled} title={!bindingEnabled ? '请先开启绑定方法' : undefined} aria-pressed={bindingEnabled && showDetails} onClick={() => setShowDetails(!showDetails)}><Database size={14}/>显示查询明细</button>
        </div><button className="test-send-button" disabled={running || !input.query.trim()} onClick={onRun} aria-label="发送问题">{running ? <><LoaderCircle size={17} className="spin"/>处理中</> : <>发送<ArrowRight size={19}/></>}</button></div>
        {error && <p role="alert" className="error-text">{error}</p>}
      </div></div>
    </div>
      {wideLayout && contextOpen && <div className="test-context-sidebar">{contextPanel}</div>}
    </div>
    {!wideLayout && <dialog ref={dialogRef} className="test-context-dialog" aria-label="用户与会话信息" onCancel={() => setContextOpen(false)} onClick={e => { if (e.target === e.currentTarget) setContextOpen(false); }}>
      {contextPanel}
    </dialog>}
  </section>;
}

function App() {
  // 登录态以服务端会话为准：只有服务端明确开启 AUTH_REQUIRED 时才拦登录页。
  const [authChecked, setAuthChecked] = useState(false);
  const [authEnabled, setAuthEnabled] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [account, setAccount] = useState('');
  const [userRole, setUserRole] = useState<AuthUser['role']>('admin');
  useEffect(() => {
    let alive = true;
    requestMe().then(me => {
      if (!alive) return;
      setAuthEnabled(me.auth_enabled);
      if (!me.auth_enabled) {
        try { setAccount(localStorage.getItem('intent-studio-account') || '本机用户'); } catch { setAccount('本机用户'); }
        setUserRole('admin'); setAuthenticated(true);
      } else if (me.user) {
        setAccount(me.user.username); setUserRole(me.user.role); setAuthenticated(true);
      }
      setAuthChecked(true);
    }).catch(() => { if (alive) { setAuthEnabled(true); setAuthChecked(true); } });
    return () => { alive = false; };
  }, []);
  const [companyId, setCompanyId] = useState(() => {
    try { return localStorage.getItem('intent-studio-company') || ''; } catch { return ''; }
  });
  const [companyList, setCompanyList] = useState<Company[]>(() => {
    try { return addProjectOneCompany(loadCompanies(localStorage.getItem(companyStorageKey), localStorage.getItem(companySeedKey) === 'applied'), localStorage.getItem(projectOneCompanySeedKey) === 'applied'); }
    catch { return addProjectOneCompany(loadCompanies(null, false), false); }
  });
  const [companyStorageError, setCompanyStorageError] = useState('');
  useEffect(() => {
    try { localStorage.setItem(companyStorageKey, JSON.stringify(companyList)); localStorage.setItem(companySeedKey, 'applied'); localStorage.setItem(projectOneCompanySeedKey, 'applied'); void flushServerStorage().then(()=>setCompanyStorageError('')).catch(e=>setCompanyStorageError(e.message)); }
    catch { setCompanyStorageError('公司保存失败，请检查浏览器存储空间。'); }
  }, [companyList]);
  async function login(nextAccount: string, password: string) {
    if (authEnabled) {
      const result = await loginRequest(nextAccount, password);
      setUserRole(result.user.role);
    }
    // 首屏因未登录没连上存储：登录后刷新一次，让存储连接和配置一起就位。
    if (!serverStorageReady()) { location.reload(); return; }
    setAccount(nextAccount); setAuthenticated(true); setCompanyId('');
    try { localStorage.setItem('intent-studio-auth', 'logged-in'); localStorage.setItem('intent-studio-account', nextAccount); localStorage.removeItem('intent-studio-company'); } catch { /* The page still works without browser storage. */ }
  }
  function chooseCompany(company: Company) {
    setCompanyId(company.id);
    try { localStorage.setItem('intent-studio-company', company.id); } catch { /* The selection lasts for this page session. */ }
  }
  function removeCompany(id: string) {
    const company = companyList.find(item => item.id === id);
    if (!company || !window.confirm(`确定删除“${company.name}”吗？`)) return;
    setCompanyList(prev => prev.filter(item => item.id !== id));
    if (companyId === id) switchCompany();
  }
  function logout() {
    if (authEnabled) void logoutRequest().catch(() => undefined);
    setAuthenticated(false); setAccount(''); setCompanyId('');
    try { localStorage.removeItem('intent-studio-auth'); localStorage.removeItem('intent-studio-account'); localStorage.removeItem('intent-studio-company'); } catch { /* The page still works without browser storage. */ }
  }
  function switchCompany() {
    setCompanyId('');
    try { localStorage.removeItem('intent-studio-company'); } catch { /* The selection lasts for this page session. */ }
  }
  const selectedCompany = companyList.find(company => company.id === companyId);
  if (!authChecked) return <main className="access-shell"><p className="access-loading">正在连接工作台…</p></main>;
  if (!authenticated) return <LoginScreen authEnabled={authEnabled} onLogin={login}/>;
  if (!selectedCompany) return <CompanySelection account={account} companyList={companyList} selectedId={companyId} storageError={companyStorageError} onSelect={chooseCompany} onCreate={async company => {const next=[...companyList,company];await saveServerSetting(companyStorageKey,JSON.stringify(next));setCompanyList(next);}} onDelete={removeCompany} onLogout={logout}/>;
  return <DemoProvider key={selectedCompany.id} companyId={selectedCompany.id}><CompanyWorkspace selectedCompany={selectedCompany} switchCompany={switchCompany} userRole={userRole} authEnabled={authEnabled}/></DemoProvider>;
}

function CompanyWorkspace({ selectedCompany, switchCompany, userRole, authEnabled }: { selectedCompany: Company; switchCompany: () => void; userRole: AuthUser['role']; authEnabled: boolean }) {
  const { store: demoStore } = useDemo();
  const qualityCompany = selectedCompany.id === 'manufacturing-demo';
  const templateLabel = qualityCompany ? '质检意图' : '职位意图';
  const catalogKey = companyWorkspaceKey(selectedCompany.id, 'catalog');
  const enabledKey = companyWorkspaceKey(selectedCompany.id, 'enabled');
  const presetKey = companyPresetKey(selectedCompany.id);
  const [roles, setRoles] = useState<Role[]>(() => {
    try { return loadCompanyCatalog(localStorage.getItem(catalogKey), selectedCompany.id, localStorage.getItem(presetKey) === 'applied'); }
    catch { return loadCompanyCatalog(null, selectedCompany.id, false); }
  });
  const [creation, setCreation] = useState<'role' | 'candidate' | null>(null);
  const [editingRole, setEditingRole] = useState(false);
  const [editingCandidate, setEditingCandidate] = useState<import('./data').Candidate | null>(null);
  const [catalogStorageError, setCatalogStorageError] = useState('');
  useEffect(() => {
    try { localStorage.setItem(catalogKey, JSON.stringify(roles)); localStorage.setItem(presetKey, 'applied'); void flushServerStorage().then(()=>setCatalogStorageError('')).catch(e=>setCatalogStorageError(e.message)); }
    catch { setCatalogStorageError('职位意图保存失败，请检查浏览器存储空间。'); }
  }, [roles, catalogKey, presetKey]);
  useEffect(() => {
    const key = `${catalogKey}-demo-bindings-v1`;
    try { if (localStorage.getItem(key) === 'applied') return; localStorage.setItem(key, 'applied'); }
    catch { /* Existing templates remain usable when browser storage is unavailable. */ }
    setRoles(prev => seedDemoBindings(prev));
  }, [catalogKey]);
  const [role, setRole] = useState<Role | null>(null);
  const [testPage, setTestPage] = useState(false);
  const [solutionsPage, setSolutionsPage] = useState(false);
  const [credentialsPage, setCredentialsPage] = useState(false);
  const [initialTestRole, setInitialTestRole] = useState<Role | null>(null);

  const [recognitionDirty, setRecognitionDirty] = useState(false);
  const [tab, setTabState] = useState<'catalog' | 'trial' | 'settings'>('catalog');
  const [catalogTier, setCatalogTier] = useState('all');
  const tieredCatalog = (role?.recognition?.mode ?? 'direct') === 'tiered';
  const catalogTiers = (() => {
    const counts = new Map<string, number>();
    for (const c of role?.candidates ?? []) { const k = (c.business || '').trim() || '未分组'; counts.set(k, (counts.get(k) ?? 0) + 1); }
    return [{ key: 'all', label: '全部意图', count: role?.candidates.length ?? 0 }, ...[...counts].map(([key, count]) => ({ key, label: key, count }))];
  })();
  useEffect(() => { setCatalogTier('all'); }, [role?.id]);
  function setTab(next: typeof tab) { if (next !== tab && recognitionDirty && !window.confirm('放弃尚未保存的识别设置？')) return; setRecognitionDirty(false); setTabState(next); }
  const [input, setInput] = useState<ContextInput>(makeInput(roles[0]));
  const [enabled, setEnabled] = useState<Record<string, string[]>>(() => {
    try { const saved = JSON.parse(localStorage.getItem(enabledKey) || '{}'); return Object.fromEntries(roles.map(r => [r.id, Array.isArray(saved[r.id]) ? [...new Set<string>([...saved[r.id].filter((id: string) => r.candidates.some(c => c.id === id)), ...r.candidates.filter(c => c.isFallback).map(c => c.id)])] : r.candidates.map(c => c.id)])); } catch { return Object.fromEntries(roles.map(r => [r.id,r.candidates.map(c => c.id)])); }
  });
  const [result,setResult] = useState<RunResult | null>(null);
  const [running,setRunning] = useState(false);
  const [phase,setPhase] = useState(0);
  const [contextOpen,setContextOpen] = useState(false);
  const [copied,setCopied] = useState(false);
  const [error,setError] = useState('');
  const runRef = useRef(0);
  const resultsRef = useRef<HTMLDivElement>(null);
  useEffect(() => { try { localStorage.setItem(enabledKey,JSON.stringify(enabled)); } catch { /* The page still works when browser storage is disabled. */ } },[enabled,enabledKey]);
  useEffect(() => () => { runRef.current++; },[]);
  function selectRole(next: Role) {if (recognitionDirty && !window.confirm('放弃尚未保存的识别设置？')) return; setRecognitionDirty(false);runRef.current++;setRunning(false);setSolutionsPage(false);setTestPage(false);setRole(next);setInput(makeInput(next));setTabState('catalog');setResult(null);setError('');setContextOpen(false);window.scrollTo({top:0});}
  function openTest(next: Role | null = null) {if (recognitionDirty && !window.confirm('放弃尚未保存的识别设置？')) return; setRecognitionDirty(false);if (!roles.length) return;runRef.current++;setRunning(false);setSolutionsPage(false);setCredentialsPage(false);setInitialTestRole(next);setTestPage(true);setRole(next ?? roles[0]);setResult(null);setError('');setContextOpen(false);window.scrollTo({top:0});}
  function openSolutions() {if (recognitionDirty && !window.confirm('放弃尚未保存的识别设置？')) return; setRecognitionDirty(false);runRef.current++;setRunning(false);setSolutionsPage(true);setCredentialsPage(false);setTestPage(false);setRole(null);setResult(null);setError('');window.scrollTo({top:0});}
  function openCredentials() {if (recognitionDirty && !window.confirm('放弃尚未保存的识别设置？')) return; setRecognitionDirty(false);runRef.current++;setRunning(false);setSolutionsPage(false);setCredentialsPage(true);setTestPage(false);setRole(null);setResult(null);setError('');window.scrollTo({top:0});}
  function back() {if (recognitionDirty && !window.confirm('放弃尚未保存的识别设置？')) return; setRecognitionDirty(false);runRef.current++;setRunning(false);setSolutionsPage(false);setCredentialsPage(false);setTestPage(false);setRole(null);setResult(null);setError('');}

  function field<K extends keyof ContextInput>(key: K,value: ContextInput[K]) {setInput(prev => ({...prev,[key]:value}));setResult(null);setError('');}
  function toggleCandidate(id: string) {if (!role || role.candidates.find(c => c.id === id)?.isFallback) return;runRef.current++;setRunning(false);setEnabled(prev => ({...prev,[role.id]:prev[role.id].includes(id) ? prev[role.id].filter(x => x !== id) : [...prev[role.id],id]}));setResult(null);}
  async function run() {
    if (!role || running) return;
    if (!input.query.trim()) {setError('请先输入本轮用户问题。');return;}
    const candidates = role.candidates.filter(c => enabled[role.id].includes(c.id));
    if (!candidates.length) {setError('请先在意图选择中启用至少一个组合。');return;}
    const runId = ++runRef.current;
    const snapshot = {...input};
    setRunning(true);setResult(null);setError('');
    for (let step=0;step<3;step++) {setPhase(step);await new Promise(resolve => setTimeout(resolve,320));if (runRef.current !== runId) return;}
    const context = createContext(snapshot,{...role,candidates});
    setResult({context,matches:attachExecution(matchCandidates(snapshot,candidates),demoStore),query:snapshot.query,enabledCount:candidates.length});setRunning(false);setPhase(3);
    setTimeout(() => resultsRef.current?.scrollIntoView({behavior:'smooth',block:'start'}),50);
  }
  async function copyResult() {if (!result) return;try {await copyText(formatResult(result));setCopied(true);setTimeout(()=>setCopied(false),1800);}catch{setError('复制失败，请重试。');}}
  async function saveRole(draft: RoleDraft) {
    const next = createRoleTemplate(draft, roles);
    await saveServerSetting(catalogKey,JSON.stringify([...roles,next]));
    setRoles(prev => [...prev, next]);
    setEnabled(prev => ({ ...prev, [next.id]: [] }));
    setCreation(null); selectRole(next);
  }
  async function saveEditedRole(draft: RoleDraft) {
    if (!role) return;
    const next = updateRoleTemplate(role, draft, roles);
    await saveServerSetting(catalogKey,JSON.stringify(roles.map(item=>item.id===next.id?next:item)));
    setRoles(prev => prev.map(item => item.id === next.id ? next : item));
    setRole(next); setEditingRole(false); setResult(null);
  }
  function removeRole(roleId: string) {
    const template = roles.find(item => item.id === roleId);
    if (!template || !window.confirm(`确定删除“${template.name}”吗？该职位意图下的 ${template.candidates.length} 个意图选择也会一起删除。`)) return;
    setRoles(prev => prev.filter(item => item.id !== roleId));
    setEnabled(prev => { const next = { ...prev }; delete next[roleId]; return next; });
    if (initialTestRole?.id === roleId) setInitialTestRole(null);
    if (role?.id === roleId) { setEditingRole(false); setEditingCandidate(null); setCreation(null); back(); }
  }
  async function saveCandidate(draft: CandidateDraft) {
    if (!role) return;
    const candidate = createCandidateCombination(draft, role);
    const next = { ...role, candidates: [...role.candidates, candidate] };
    localStorage.setItem(enabledKey,JSON.stringify({...enabled,[next.id]:[...(enabled[next.id]??[]),...(draft.enabled===false?[]:[candidate.id])]}));
    await saveServerSetting(catalogKey,JSON.stringify(roles.map(item=>item.id===next.id?next:item)));
    setRoles(prev => prev.map(item => item.id === next.id ? next : item)); setRole(next);
    setEnabled(prev => ({ ...prev, [next.id]: [...(prev[next.id] ?? []), ...(draft.enabled === false ? [] : [candidate.id])] }));
    setResult(null); setCreation(null);
  }
  async function saveEditedCandidate(draft: CandidateDraft) {
    if (!role || !editingCandidate) return;
    if (editingCandidate.isFallback && draft.enabled === false) throw new Error('唯一兜底必须始终启用。');
    const updated = updateCandidateCombination(editingCandidate, draft, role);
    const next = { ...role, candidates: role.candidates.map(candidate => candidate.id === updated.id ? updated : candidate) };
    const nextEnabled = draft.enabled === undefined ? enabled : { ...enabled, [role.id]: draft.enabled || editingCandidate.isFallback ? [...new Set([...enabled[role.id], editingCandidate.id])] : enabled[role.id].filter(id => id !== editingCandidate.id) };
    localStorage.setItem(enabledKey, JSON.stringify(nextEnabled));
    await saveServerSetting(catalogKey, JSON.stringify(roles.map(item => item.id === next.id ? next : item)));
    setRoles(prev => prev.map(item => item.id === next.id ? next : item)); setRole(next);
    setEnabled(nextEnabled);
    setEditingCandidate(null); setResult(null);
  }
  function removeCandidate(candidateId: string) {
    if (!role) return;
    const candidate = role.candidates.find(item => item.id === candidateId);
    if (!candidate || candidate.isFallback) return;
    if (role.candidates.some(c => c.id !== candidateId && (c.standard?.confusable_intent_ids.includes(candidateId) || c.standard?.negative_examples.some(e => e.expected_intent_id === candidateId)))) { window.alert('其他意图的识别标准引用了此意图，请先移除临近引用与反例归属。'); return; }
    if (!window.confirm(`确定删除“${candidate.name}”吗？`)) return;
    const next = { ...role, candidates: role.candidates.filter(item => item.id !== candidateId) };
    setRoles(prev => prev.map(item => item.id === next.id ? next : item)); setRole(next);
    setEnabled(prev => ({ ...prev, [next.id]: (prev[next.id] ?? []).filter(id => id !== candidateId) }));
    setResult(null);
  }
  return <div className={`app-shell ${testPage ? 'has-test-workspace' : ''} ${solutionsPage ? 'has-config-page' : ''}`}>
    <Sidebar roleCount={roles.length} page={credentialsPage ? 'credentials' : solutionsPage ? 'solutions' : testPage ? 'test' : 'catalog'} onHome={back} onTest={() => openTest(role ?? null)} onSolutions={openSolutions} onCredentials={openCredentials} />
    <div className="main-shell">
      <Topbar page={credentialsPage ? 'credentials' : solutionsPage ? 'solutions' : testPage ? 'test' : 'catalog'} roleName={role?.name} companyName={selectedCompany.name} onHome={back} onSolutions={openSolutions} onTest={() => openTest()} onSwitchCompany={switchCompany} />
      <main>
        {catalogStorageError && <p className="error-text catalog-storage-error" role="alert">{catalogStorageError}</p>}
        {credentialsPage ? <CredentialsPage role={userRole} authEnabled={authEnabled}/> : solutionsPage ? <SolutionsPage key="method-solutions-v2"/> : !role ? <>
          <div className="page-title"><div><h1>意图模板</h1></div></div>

          <section className="template-section">
          <RoleGrid roles={roles} templateLabel={templateLabel} qualityCompany={qualityCompany} onSelect={selectRole} onRemove={removeRole} onCreate={() => setCreation('role')} />{!roles.length && <div className="empty-state"><LayoutGrid size={30}/><h3>还没有{templateLabel}模板</h3></div>}
          </section>
        </> : testPage ? <TestController storageKey={companyWorkspaceKey(selectedCompany.id, 'conversations')} enabled={enabled} onBack={back} initialRole={initialTestRole} roles={roles}/> : <>
            <button className="back-link" onClick={back}><ArrowLeft size={16}/>返回职位意图</button>
            <div className="detail-title"><RoleIcon role={role}/><div><div className="detail-title-line"><h1>{role.name}</h1><span className="category-pill">{role.category}</span></div></div><button className="secondary-button" onClick={() => setEditingRole(true)}><Pencil size={14}/>编辑{templateLabel}</button><div className="detail-header-right"><span className="detail-count"><Network size={17}/>{enabled[role.id].length} / {role.candidates.length} 个组合已启用</span></div></div>
            
            <div className="detail-tabs"><button className={tab==='catalog' ? 'active' : ''} onClick={()=>setTab('catalog')}><LayoutGrid size={17}/>意图选择<span>{role.candidates.length}</span></button><button className={tab==='settings' ? 'active' : ''} onClick={()=>setTab('settings')}><SlidersHorizontal size={17}/>识别设置</button></div>
          {tab === 'settings' ? <RecognitionPanel key={`${role.id}-${tab}`} role={role} enabled={enabled[role.id]} companyId={selectedCompany.id} companyName={selectedCompany.name} section={tab} onDirty={setRecognitionDirty} onEdit={candidate => { if (recognitionDirty && !window.confirm('放弃尚未保存的识别设置？')) return; setRecognitionDirty(false); setEditingCandidate(candidate); }} onSave={(next, ids) => { const updated = roles.map(r => r.id === next.id ? next : r); localStorage.setItem(catalogKey, JSON.stringify(updated)); if (ids) { const states = { ...enabled, [next.id]: ids.filter(id => next.candidates.some(c => c.id === id)) }; localStorage.setItem(enabledKey, JSON.stringify(states)); setEnabled(states); } setRoles(updated); setRole(next); }} /> : tab==='catalog' ? <><div className="catalog-heading"><div><h2>意图选择</h2></div><button className="primary-button" onClick={()=>openTest(role)}><Play size={16}/>试运行匹配<ArrowRight size={16}/></button></div><div className={`candidate-layout ${tieredCatalog ? 'with-tier' : ''}`}>{tieredCatalog && <nav className="candidate-tier-nav" aria-label="按业务分组筛选">{catalogTiers.map(t => <button key={t.key} type="button" className={catalogTier === t.key ? 'active' : ''} onClick={() => setCatalogTier(t.key)}><span>{t.label}</span><em>{t.count}</em></button>)}</nav>}<div className="candidate-grid">{role.candidates.map((candidate, i) => ({ candidate, i })).filter(({ candidate }) => !tieredCatalog || catalogTier === 'all' || ((candidate.business || '').trim() || '未分组') === catalogTier).map(({ candidate, i }) => <CandidateCard key={candidate.id} candidate={candidate} index={i} active={enabled[role.id].includes(candidate.id)} onOpen={() => setEditingCandidate(candidate)} onToggle={() => toggleCandidate(candidate.id)} onRemove={() => removeCandidate(candidate.id)} />)}{(!tieredCatalog || catalogTier === 'all') && <CreateCard label="创建组合" description="添加一个候选业务动作" onClick={() => setCreation('candidate')}/>}</div></div></> : <>
            <div className="trial-heading"><div><h2>意图测试</h2></div></div>
            <div className="trial-grid"><section className="panel information-panel"><div className="panel-heading"><span className="panel-icon"><Users size={18}/></span><h3>用户与会话信息</h3><span>01</span></div><fieldset disabled={running}><div className="form-two"><label>渠道来源<select value={input.channel} onChange={e=>field('channel',e.target.value)}><option>网页咨询</option><option>应用内咨询</option><option>邮件</option><option>电话转写</option></select></label><label>会话状态<select value={input.state} onChange={e=>field('state',e.target.value)}><option>进行中</option><option>等待用户补充</option><option>新会话</option></select></label></div><label>用户基础信息 <span className="optional">选填</span><input value={input.profile} onChange={e=>field('profile',e.target.value)} placeholder="填写用户基础信息"/></label><div className="form-divider"/><label>当前会话历史<textarea rows={3} value={input.currentHistory} onChange={e=>field('currentHistory',e.target.value)} placeholder="填写当前会话历史"/></label><label>历史会话摘要 <span className="optional">选填</span><textarea rows={2} value={input.historicalSummary} onChange={e=>field('historicalSummary',e.target.value)} placeholder="填写历史会话摘要"/></label><details className="history-details"><summary>历史会话记录 <span>选填</span></summary><label>历史会话编号<input value={input.historicalSessionIds ?? ''} onChange={e=>field('historicalSessionIds',e.target.value)} placeholder="会话编号"/></label><label>历史会话原文<textarea rows={3} value={input.historicalRawText ?? ''} onChange={e=>field('historicalRawText',e.target.value)} placeholder="填写历史会话原文"/></label></details></fieldset></section>
            <section className="panel query-panel"><div className="panel-heading"><span className="panel-icon"><MessageSquareText size={18}/></span><h3>本轮用户问题</h3><span>02</span></div><fieldset disabled={running}><label className="query-label">用户问题<textarea className="query-textarea" rows={5} maxLength={2000} value={input.query} onChange={e=>field('query',e.target.value)} placeholder="输入用户当前问题…"/></label><div className="query-meta"><button className="text-button" onClick={()=>{setInput(makeInput(role));setResult(null);setError('');}}>载入职位示例</button><span>{input.query.length} / 2000</span></div><div className="scope-preview"><span className="scope-icon"><Network size={18}/></span><div><strong>匹配范围 · {role.name}</strong><p>{enabled[role.id].length} 个已启用的业务动作组合</p></div><button aria-label="调整意图选择" onClick={()=>setTab('catalog')}><Settings2 size={17}/></button></div><div className="topk-row"><div><strong>候选结果数量</strong></div><select aria-label="候选结果数量" value={input.topK} onChange={e=>field('topK',Number(e.target.value))}>{[1,2,3,4,5,6,7].map(n=><option key={n} value={n}>{n} 个</option>)}</select></div><button className="primary-button run-button" onClick={run}>{running?<LoaderCircle className="spin" size={18}/>:<Sparkles size={18}/>}{running?['读取会话信息…','整理信息…','匹配意图选择…'][phase]:'开始匹配'}{!running && <ArrowRight size={17}/>}</button></fieldset>{error && <p role="alert" className="error-text">{error}</p>}</section></div>
            {result && <div ref={resultsRef} className="results-area"><div className="result-heading"><div><span className="success-label"><CheckCheck size={16}/>匹配完成</span><h2>匹配结果 · 关键词匹配</h2><p>从 {result.enabledCount} 个已启用组合中，找到 {result.matches.length} 个相关候选。</p></div><button className="secondary-button" onClick={copyResult}>{copied?<Check size={16}/>:<Copy size={16}/>}{copied?'已复制':'复制结果'}</button></div><button className="context-summary" aria-expanded={contextOpen} onClick={()=>setContextOpen(!contextOpen)}><span className="context-icon"><Layers3 size={21}/></span><div><strong>本次会话信息</strong></div><span className="context-language">{result.context.language.reply_language==='en'?'英语':'简体中文'}</span><span>{contextOpen?'收起':'展开查看'}</span><ChevronDown size={17} className={contextOpen?'rotated':''}/></button>{contextOpen && <SessionSummary result={result}/>}
            <div className="match-list">{result.matches.map((match,i)=><article className="match-card" key={match.id}><span className={`match-rank ${i===0?'first':''}`}>{String(i+1).padStart(2,'0')}</span><div className="match-content"><div className="match-title"><h3>{match.business}<ChevronRight size={15}/>{match.name}</h3></div><p>{match.reason}</p></div><div className="match-score"><strong>{Math.round(match.score*100)}<small>%</small></strong><span>匹配度</span><div><i style={{width:`${match.score*100}%`}}/></div></div></article>)}</div>{!result.matches.length && <div className="empty-state no-match"><Search size={28}/><h3>暂未找到相关意图选择</h3></div>}</div>}
        </>}
        </>}
      </main>
    </div>

    {creation === 'role' && <NewRoleDialog onClose={()=>setCreation(null)} onCreate={saveRole}/>}
    {editingRole && role && <NewRoleDialog role={role} onClose={() => setEditingRole(false)} onCreate={saveEditedRole}/>}
    {creation === 'candidate' && role && <NewCandidateDialog role={role} onClose={()=>setCreation(null)} onCreate={saveCandidate}/>}
    {editingCandidate && role && <EditCandidateDialog role={role} candidate={editingCandidate} enabled={enabled[role.id].includes(editingCandidate.id)} onClose={()=>setEditingCandidate(null)} onSave={saveEditedCandidate}/>}
  </div>;
}
export default App;
