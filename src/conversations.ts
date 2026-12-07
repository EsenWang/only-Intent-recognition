import { settingsFor } from './recognition';
import { roles, type Role } from './data';
import { createContext, type ContextInput, type Match } from './matcher';
import { roleScenarios, scenarioInput } from './scenarios';
import type { Method, SolutionConfig } from './solutions';
import type { RelatedIntent } from './relatedIntents';

export type BoundSolutionState = { id: string; name: string; config: SolutionConfig; enabled: boolean };
export type TestResourceOptions = { sourceId?: string; modelId?: string; nl2sqlOnly?: boolean; thinkingEnabled?: boolean };
export type RunResult = { context: ReturnType<typeof createContext>; matches: Match[]; query: string; enabledCount: number; elapsedMs?: number; recognition?: { source: string; version: string; confidence: number; probabilities: Record<string, number>; request: unknown; lowConfidence: boolean; related?: RelatedIntent[] }; testOptions?: TestResourceOptions; solution?: { id: string; name: string; config: SolutionConfig }; solutionStates?: BoundSolutionState[] };
export type SolutionCitation = { title: string; chunk_id?: string; kb_id?: string; content?: string; score?: number | null };
export type SolutionAnswer = { references?: SolutionCitation[]; fallback?: boolean; adapterSnapshot?: Record<string,unknown>; error?: {code:string;message:string} | null; status?: string; taskId?: string; externalRequestId?: string; id: string; matchId: string; business: string; intentName: string; solutionId: string; solutionName: string; method: Method; answer: string; createdAt: number; demo?: boolean; automatic?: boolean; agentId?: string; modelId?: string; execution?: Match['execution'] };
export type TurnFeedback = { rating: 'helpful' | 'unhelpful'; comment: string };
export type ConversationTurn = { id: string; createdAt: number; result: RunResult; solutionAnswers?: SolutionAnswer[]; feedback?: TurnFeedback };
export type Conversation = {
  id: string;
  roleId: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  input: ContextInput;
  turns: ConversationTurn[];
  /** 本会话在识别服务里对应的 session id：整个会话复用同一个，多轮历史才能连续 */
  recognitionSessionId?: string;
  historyLoaded?: boolean;
  scenario?: boolean;
  solutionId?: string;
  solutionEnabled?: Record<string, boolean>;
  boundSolutionsEnabled?: boolean;
  testResources?: TestResourceOptions;
};
export type ConversationStore = { activeId: string; conversations: Conversation[] };
export const conversationStorageKey = 'intent-studio-conversations-v1';
const newId = () => crypto.randomUUID();

export function createConversation(role: Role, withScenario = false): Conversation {
  const id = newId();
  const now = Date.now();
  const conversation: Conversation = {
    id, roleId: role.id, title: '新对话', createdAt: now, updatedAt: now,
    input: { userId: '', profile: '', channel: '网页咨询', sessionId: `S-${id.slice(0, 8)}`, state: '新会话', query: '', currentHistory: '', historicalSummary: '', historicalSessionIds: '', historicalRawText: '', preferredLanguage: 'auto', topK: settingsFor(role).topK, recognitionHistoryMode: settingsFor(role).historyMode, recognitionRecentN: settingsFor(role).recentN, recognitionMessages: [] },
    turns: [],
  };
  return withScenario ? loadConversationScenario(conversation, role) : conversation;
}

export function loadConversationScenario(conversation: Conversation, role: Role): Conversation {
  return { ...conversation, scenario: true, title: conversation.turns.length ? conversation.title : roleScenarios[role.id]?.title ?? `${role.name}咨询`, input: scenarioInput(role, conversation.input) };
}

export function enterRoleConversation(store: ConversationStore, role: Role): ConversationStore {
  const pending = store.conversations.filter(item => item.roleId === role.id && item.historyLoaded !== false && item.scenario && !item.turns.length).sort((a, b) => b.updatedAt - a.updatedAt)[0];
  if (pending) return { ...store, activeId: pending.id };
  const empty = store.conversations.find(item => item.roleId === role.id && item.historyLoaded !== false && !item.turns.length && !item.input.query.trim() && !item.input.profile.trim() && !item.input.currentHistory.trim() && !item.input.historicalSummary.trim() && !item.input.historicalRawText?.trim());
  if (empty) return { activeId: empty.id, conversations: store.conversations.map(item => item.id === empty.id ? loadConversationScenario(item, role) : item) };
  const fresh = createConversation(role, true);
  return { activeId: fresh.id, conversations: [fresh, ...store.conversations] };
}

export function initialConversationStore(availableRoles: Role[] = roles): ConversationStore {
  const conversation = createConversation(availableRoles[0], true);
  return { activeId: conversation.id, conversations: [conversation] };
}

// Validate saved content before it reaches form fields or result components.
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
function isInput(value: unknown): value is ContextInput {
  if (!isRecord(value)) return false;
  return ['userId', 'profile', 'channel', 'sessionId', 'state', 'query', 'currentHistory', 'historicalSummary', 'preferredLanguage'].every(key => typeof value[key] === 'string')
    && ['historicalSessionIds', 'historicalRawText'].every(key => value[key] === undefined || typeof value[key] === 'string')
    && (value.recognitionHistoryMode === undefined || ['none', 'recent', 'all'].includes(String(value.recognitionHistoryMode)))
    && (value.recognitionRecentN === undefined || Number.isInteger(value.recognitionRecentN) && Number(value.recognitionRecentN) >= 1 && Number(value.recognitionRecentN) <= 500)
    && (value.recognitionMessages === undefined || Array.isArray(value.recognitionMessages) && value.recognitionMessages.length <= 500 && value.recognitionMessages.every(m => isRecord(m) && ['customer', 'assistant', 'human_agent', 'system'].includes(String(m.role)) && typeof m.text === 'string'))
    && Number.isInteger(value.topK) && Number(value.topK) >= 1 && Number(value.topK) <= 255;
}
function validSolutionSnapshot(value: unknown): boolean {
  return isRecord(value) && typeof value.id === 'string' && typeof value.name === 'string'
    && isRecord(value.config) && ['txt-2-sql', 'txt-2-api', 'rag'].includes(String(value.config.method))
    && Number.isInteger(value.config.testCount) && Number(value.config.testCount) >= 1 && Number(value.config.testCount) <= 100;
}

function validExecution(value: unknown): boolean {
  if (value === undefined) return true;
  if (!isRecord(value) || (value.agentName !== undefined && typeof value.agentName !== 'string') || !Array.isArray(value.promptNames) || !value.promptNames.every(p => typeof p === 'string')) return false;
  if (!['modelName', 'sourceName'].every(key => value[key] === undefined || typeof value[key] === 'string')) return false;
  if (value.tables !== undefined && (!Array.isArray(value.tables) || !value.tables.every(t => typeof t === 'string'))) return false;
  if (!isRecord(value.solutionSources) || !Object.values(value.solutionSources).every(s => isRecord(s) && (s.name === undefined || typeof s.name === 'string') && Array.isArray(s.tables) && s.tables.every(t => typeof t === 'string') && (s.tableNames === undefined || (Array.isArray(s.tableNames) && s.tableNames.every(t => typeof t === 'string'))))) return false;
  return value.businessTerms === undefined || (Array.isArray(value.businessTerms) && value.businessTerms.every(t => isRecord(t) && ['name', 'description', 'synonyms'].every(key => typeof t[key] === 'string')));
}
function isTurn(value: unknown): value is ConversationTurn {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.createdAt !== 'number' || !isRecord(value.result)) return false;
  if (value.solutionAnswers !== undefined && (!Array.isArray(value.solutionAnswers) || !value.solutionAnswers.every(item => isRecord(item)
    && ['id', 'matchId', 'business', 'intentName', 'solutionId', 'solutionName', 'answer'].every(key => typeof item[key] === 'string')
    && typeof item.createdAt === 'number' && (item.demo === undefined || typeof item.demo === 'boolean') && (item.automatic === undefined || typeof item.automatic === 'boolean')
    && ['agentId', 'modelId'].every(key => item[key] === undefined || typeof item[key] === 'string') && validExecution(item.execution)
    && ['txt-2-sql', 'txt-2-api', 'rag'].includes(String(item.method))))) return false;
  const result = value.result;
  if (value.feedback !== undefined && (!isRecord(value.feedback) || !['helpful', 'unhelpful'].includes(String(value.feedback.rating)) || typeof value.feedback.comment !== 'string')) return false;
  const options = result.testOptions;
  if (options !== undefined && (!isRecord(options) || !['nl2sqlOnly', 'thinkingEnabled'].every(key => options[key] === undefined || typeof options[key] === 'boolean'))) return false;
  if (result.elapsedMs !== undefined && (typeof result.elapsedMs !== 'number' || !Number.isFinite(result.elapsedMs) || result.elapsedMs < 0)) return false;
  if (result.solution !== undefined && !validSolutionSnapshot(result.solution)) return false;
  if (result.solutionStates !== undefined && (!Array.isArray(result.solutionStates)
    || !result.solutionStates.every(item => validSolutionSnapshot(item) && isRecord(item) && typeof item.enabled === 'boolean'))) return false;
  if (typeof result.query !== 'string' || typeof result.enabledCount !== 'number' || !Array.isArray(result.matches) || !isRecord(result.context)) return false;
  const context = result.context;
  if (typeof context.query !== 'string' || typeof context.role_id !== 'string' || !isRecord(context.basic_info) || !isRecord(context.memory) || !isRecord(context.language)) return false;
  if (!Array.isArray(context.basic_info.historical_session_index) || !context.basic_info.historical_session_index.every(item => typeof item === 'string')) return false;
  const basic = context.basic_info;
  const memory = context.memory;
  if (!['user_id', 'user_profile', 'session_id'].every(key => basic[key] === null || typeof basic[key] === 'string') || !['channel', 'session_state'].every(key => typeof basic[key] === 'string')) return false;
  if (!['current_session_text', 'historical_session_summary'].every(key => typeof memory[key] === 'string') || (memory.historical_session_raw_text !== null && typeof memory.historical_session_raw_text !== 'string')) return false;
  if (typeof context.language.reply_language !== 'string' || typeof context.top_k !== 'number') return false;
  return result.matches.every(match => isRecord(match)
    && ['id', 'business', 'name', 'reason'].every(key => typeof match[key] === 'string')
    && typeof match.score === 'number' && Number.isFinite(match.score)
    && validExecution(match.execution)
    && Array.isArray(match.hits) && match.hits.every(hit => typeof hit === 'string')
    && Array.isArray(match.historicalHits) && match.historicalHits.every(hit => typeof hit === 'string')
    && isRecord(match.scoreDetails) && ['base', 'queryContribution', 'historyContribution', 'cap'].every(key => typeof (match.scoreDetails as Record<string, unknown>)[key] === 'number'));
}

export function restoreConversationStore(raw: string | null, availableRoles: Role[] = roles): ConversationStore {
  try {
    const saved: unknown = JSON.parse(raw ?? 'null');
    if (isRecord(saved) && Array.isArray(saved.conversations)) {
      const ids = new Set<string>();
      const conversations = saved.conversations.filter((item): item is Conversation => {
        if (!isRecord(item) || typeof item.id !== 'string' || ids.has(item.id) || !availableRoles.some(role => role.id === item.roleId)
          || typeof item.title !== 'string' || !item.title.trim() || typeof item.createdAt !== 'number' || typeof item.updatedAt !== 'number'
          || !isInput(item.input) || !Array.isArray(item.turns) || !item.turns.every(isTurn)) return false;
        ids.add(item.id);
        if (typeof item.solutionId !== 'string') delete item.solutionId;
        if (typeof item.boundSolutionsEnabled !== 'boolean') delete item.boundSolutionsEnabled;
        if (isRecord(item.testResources)) item.testResources = Object.fromEntries(Object.entries(item.testResources).filter(([key, value]) => (['sourceId', 'modelId'].includes(key) && typeof value === 'string') || (['nl2sqlOnly', 'thinkingEnabled'].includes(key) && typeof value === 'boolean')));
        else delete item.testResources;
        if (item.solutionEnabled !== undefined) {
          if (isRecord(item.solutionEnabled)) item.solutionEnabled = Object.fromEntries(Object.entries(item.solutionEnabled).filter(([, state]) => typeof state === 'boolean'));
          else delete item.solutionEnabled;
        }
        return true;
      });
      if (conversations.length) return { activeId: conversations.some(item => item.id === saved.activeId) ? String(saved.activeId) : conversations[0].id, conversations };
    }
  } catch { /* A damaged saved record should not prevent opening the workspace. */ }
  return initialConversationStore(availableRoles);
}

export function conversationInput(conversation: Conversation): ContextInput {
  const transcript = conversation.turns.map(turn => {
    const directions = turn.result.matches.map(match => `${match.business} · ${match.name}`).join('、');
    const answers = turn.solutionAnswers?.filter(item=>item.demo!==true&&(!item.status||item.status==='succeeded')).map(item => item.answer).join('\n') ?? '';
    return `用户：${turn.result.query}\n助手：${[directions || '暂未找到相关意图选择', answers].filter(Boolean).join('\n')}`;
  }).join('\n');
  return { ...conversation.input, currentHistory: [conversation.input.currentHistory.trim(), transcript].filter(Boolean).join('\n') };
}

export function appendConversationTurn(conversation: Conversation, result: RunResult): Conversation {
  const now = Date.now();
  return {
    ...conversation,
    title: !conversation.turns.length && conversation.title === '新对话' ? result.query.trim().slice(0, 22) : conversation.title,
    updatedAt: now,
    input: { ...conversation.input, query: '', state: '进行中' },
    turns: [...conversation.turns, { id: newId(), createdAt: now, result }],
  };
}
