import type { RecognitionMessage } from './recognition';
import type { Candidate, Role } from './data';
export type ContextInput = { userId: string; profile: string; channel: string; sessionId: string; state: string; query: string; currentHistory: string; historicalSummary: string; historicalSessionIds?: string; historicalRawText?: string; preferredLanguage: string; topK: number; recognitionMessages?: RecognitionMessage[]; recognitionHistoryMode?: 'none' | 'recent' | 'all'; recognitionRecentN?: number };
export type ScoreDetails = { base: number; queryContribution: number; historyContribution: number; cap: number };
export type ExecutionSnapshot = { agentId?: string; modelId?: string; sourceId?: string; basePrompt?: string; prompts?: {id:string;name:string;content:string;priority:number}[]; model?: {id:string;name:string;provider:string;temperature:number;maxTokens:number}; source?: {id:string;name:string;type:string;database:string;tables:import('./demoStore').DemoTable[];relations?:import('./demoStore').TableRelation[]}; resourceStatus?: {agent:string;model:string;source:string}; agentName?: string; modelName?: string; sourceName?: string; tables?: string[]; promptNames: string[]; solutionSources: Record<string, { name?: string; tables: string[]; tableNames?: string[]; sourceId?:string; metadata?:import('./demoStore').DemoTable[]; relations?:import('./demoStore').TableRelation[] }>; businessTerms?: { name: string; description: string; synonyms: string }[] };
export type Match = Candidate & { score: number; reason: string; hits: string[]; historicalHits: string[]; scoreDetails: ScoreDetails; execution?: ExecutionSnapshot };
export function calculateMatchScore(queryHits: number, historyHits: number) {
  const scoreDetails: ScoreDetails = queryHits > 0
    ? { base: 0.42, queryContribution: queryHits * 0.11, historyContribution: Math.min(historyHits, 2) * 0.03, cap: 0.98 }
    : historyHits > 0
      ? { base: 0.16, queryContribution: 0, historyContribution: historyHits * 0.04, cap: 0.32 }
      : { base: 0, queryContribution: 0, historyContribution: 0, cap: 0 };
  const score = Math.min(scoreDetails.cap, scoreDetails.base + scoreDetails.queryContribution + scoreDetails.historyContribution);
  return { score, scoreDetails };
}
export function createContext(input: ContextInput, role: Role) {
  const detectLanguage = (text: string) => /[\u4e00-\u9fff]/.test(text) ? 'zh-CN' : /[a-zA-Z]/.test(text) ? 'en' : 'unknown';
  const detected = detectLanguage(input.query);
  const historicalLanguage = detectLanguage(`${input.currentHistory} ${input.historicalSummary} ${input.historicalRawText ?? ''}`);
  return {
    query: input.query.trim(), role_id: role.id, role_name: role.name,
    basic_info: { user_id: input.userId.trim() || null, user_profile: input.profile.trim() || null, channel: input.channel, session_id: input.sessionId.trim() || null, session_state: input.state, historical_session_index: (input.historicalSessionIds ?? '').split(/[,，\n]/).map(s=>s.trim()).filter(Boolean) },
    memory: { current_session_text: input.currentHistory.trim(), historical_session_summary: input.historicalSummary.trim(), historical_session_raw_text: input.historicalRawText?.trim() || null },
    language: { current_query_language: detected, historical_session_language: historicalLanguage, preferred_language: input.preferredLanguage, reply_language: input.preferredLanguage === 'auto' ? (detected === 'unknown' ? (historicalLanguage === 'unknown' ? 'zh-CN' : historicalLanguage) : detected) : input.preferredLanguage },
    candidate_scope: role.candidates.map(c => ({ domain: c.domain, action: c.action })),
    top_k: input.topK
  };
}
export function matchCandidates(input: ContextInput, candidates: Candidate[]): Match[] {
  const query = input.query.toLowerCase();
  const history = `${input.currentHistory} ${input.historicalSummary} ${input.historicalRawText ?? ''}`.toLowerCase();
  return candidates.map(candidate => {
    const hits = candidate.keywords.filter(k => query.includes(k.toLowerCase()));
    const historicalHits = candidate.keywords.filter(k => !hits.includes(k) && history.includes(k.toLowerCase()));
    const { score, scoreDetails } = calculateMatchScore(hits.length, historicalHits.length);
    const reason = hits.length ? `本轮问题包含“${hits.join('”“')}”，符合${candidate.name}的场景。${historicalHits.length ? `对话上下文中的“${historicalHits.join('”“')}”提供了补充线索。` : ''}` : historicalHits.length ? `仅对话上下文包含“${historicalHits.join('”“')}”，当前问题缺少直接线索。` : '当前问题和对话上下文未命中该组合的演示关键词。';
    return { ...candidate, score, reason, hits, historicalHits, scoreDetails };
  }).filter(c => c.score > 0).sort((a,b) => b.score - a.score).slice(0,input.topK);
}
