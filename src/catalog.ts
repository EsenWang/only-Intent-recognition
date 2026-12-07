import { validateStandard, type RecognitionStandard } from './recognition';
import { categories, roles as builtInRoles, type Candidate, type Role } from './data';
import { singleSolutionIds } from './solutions';

export const catalogStorageKey = 'intent-studio-catalog-v1';
export const companyWorkspaceKey = (companyId: string, section: 'catalog' | 'enabled' | 'conversations') => `intent-studio-company-${encodeURIComponent(companyId)}-${section}-v1`;
export type RoleDraft = { name: string; category: string; icon: string; scenarios: string; query: string; profile: string; history: string; summary: string };
export type CandidateDraft = { business: string; name: string; description: string; intentDefinition: string; keywords: string; examples: string; requiredInfo: string; solutionIds?: string[]; solutionEndpoints?: Record<string, string>; agentId?: string; modelId?: string; standard?: RecognitionStandard; enabled?: boolean };
const colors: Record<string, string> = { headset: 'green', recruiter: 'purple', sales: 'orange', commerce: 'blue', technical: 'slate', hr: 'rose', admin: 'yellow', finance: 'mint' };
export const splitTerms = (text: string) => [...new Map(text.split(/[,，、;；\n]+/).map(value => value.trim()).filter(Boolean).map(value => [value.toLowerCase(), value])).values()];

export function createRoleTemplate(draft: RoleDraft, existing: Role[]): Role {
  const name = draft.name.trim();
  if (!name) throw new Error('请填写职位名称。');
  if (existing.some(role => role.name.toLowerCase() === name.toLowerCase())) throw new Error('该职位名称已存在。');
  if (!categories.slice(1).includes(draft.category)) throw new Error('请选择职位分类。');
  return {
    id: `custom-role-${crypto.randomUUID()}`, name, en: '', category: draft.category, description: '',
    icon: colors[draft.icon] ? draft.icon : 'sales', color: colors[draft.icon] ?? 'orange',
    scenarios: splitTerms(draft.scenarios), query: draft.query.trim() || `我想咨询${name}相关的服务，请问有哪些办理要求？`,
    history: draft.history.trim(), sampleProfile: draft.profile.trim(), sampleSummary: draft.summary.trim(), candidates: [],
  };
}

export function updateRoleTemplate(role: Role, draft: RoleDraft, existing: Role[]): Role {
  const edited = createRoleTemplate(draft, existing.filter(item => item.id !== role.id));
  return { ...role, ...edited, id: role.id, candidates: role.candidates };
}

function boundEndpoints(ids: string[], endpoints: Record<string, string> = {}): Record<string, string> {
  return Object.fromEntries(ids.filter(id => typeof endpoints[id] === 'string' && endpoints[id].trim()).map(id => [id, endpoints[id].trim()]));
}

function normalizeBinding(candidate: Candidate): Candidate {
  if (candidate.solutionIds === undefined) return candidate;
  const solutionIds = singleSolutionIds(candidate.solutionIds);
  return { ...candidate, solutionIds, ...(candidate.solutionEndpoints !== undefined ? { solutionEndpoints: boundEndpoints(solutionIds, candidate.solutionEndpoints) } : {}) };
}

// 读取时补齐识别模式字段，让历史数据自愈，不再出现半截 recognition 对象。
const normalizeRoleBindings = (role: Role): Role => ({
  ...role,
  ...(role.recognition ? { recognition: { ...role.recognition, mode: role.recognition.mode === 'tiered' ? 'tiered' : 'direct', tiers: Number(role.recognition.tiers) === 3 ? 3 : 2 } } : {}),
  candidates: role.candidates.map(normalizeBinding)
});

export function createCandidateCombination(draft: CandidateDraft, role: Role): Candidate {
  const business = draft.business.trim();
  const name = draft.name.trim();
  const keywords = splitTerms(draft.keywords);
  if (!business || !name) throw new Error('请填写业务名称和动作名称。');
  if (!keywords.length && !draft.standard && role.recognition?.method !== 'jev') throw new Error('请填写至少一个匹配关键词。');
  if (role.candidates.some(candidate => candidate.business.toLowerCase() === business.toLowerCase() && candidate.name.toLowerCase() === name.toLowerCase())) throw new Error('该意图选择已存在。');
  if (draft.standard) validateStandard(draft.standard, '', role.candidates);
  const id = crypto.randomUUID();
  const definition = (draft.intentDefinition ?? '').trim() || (draft.description ?? '').trim();
  const solutionIds = singleSolutionIds(draft.solutionIds);
  return { ...(draft.standard ? { standard: draft.standard } : {}), id: `custom-candidate-${id}`, domain: role.id, action: `custom-action-${id}`, business, name, description: definition || `处理${business}中的${name}需求。`, intentDefinition: definition, examples: splitTerms(draft.examples ?? ''), requiredInfo: splitTerms(draft.requiredInfo ?? ''), hint: 'rag', keywords, ...(draft.agentId !== undefined ? { agentId: draft.agentId } : {}), ...(draft.modelId !== undefined ? { modelId: draft.modelId } : {}), solutionIds, solutionEndpoints: boundEndpoints(solutionIds, draft.solutionEndpoints) };
}

export function updateCandidateCombination(candidate: Candidate, draft: CandidateDraft, role: Role): Candidate {
  const business = draft.business.trim();
  const name = draft.name.trim();
  const keywords = splitTerms(draft.keywords);
  if (!business || !name) throw new Error('请填写业务名称和动作名称。');
  if (!keywords.length && !candidate.standard && !draft.standard && role.recognition?.method !== 'jev') throw new Error('请填写至少一个匹配关键词。');
  if (role.candidates.some(item => item.id !== candidate.id && item.business.toLowerCase() === business.toLowerCase() && item.name.toLowerCase() === name.toLowerCase())) throw new Error('该意图选择已存在。');
  const definition = (draft.intentDefinition ?? '').trim() || (draft.description ?? '').trim();
  const solutionIds = singleSolutionIds(draft.solutionIds ?? candidate.solutionIds);
  if (draft.standard) validateStandard(draft.standard, candidate.id, role.candidates);
  return { ...candidate, ...(draft.standard ? { standard: draft.standard } : {}), business, name, description: definition || `处理${business}中的${name}需求。`, intentDefinition: definition, examples: splitTerms(draft.examples ?? ''), requiredInfo: splitTerms(draft.requiredInfo ?? ''), keywords, ...(draft.agentId !== undefined ? { agentId: draft.agentId } : {}), ...(draft.modelId !== undefined ? { modelId: draft.modelId } : {}), solutionIds, solutionEndpoints: boundEndpoints(solutionIds, draft.solutionEndpoints ?? candidate.solutionEndpoints) };
}

const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const stringList = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === 'string');
function validCandidate(value: unknown): value is Candidate {
  return record(value) && ['id', 'domain', 'action', 'business', 'name', 'description'].every(key => typeof value[key] === 'string')
    && typeof value.id === 'string' && !!value.id && ['readonly_api', 'rag', 'dialogue', 'workflow'].includes(String(value.hint))
    && stringList(value.keywords) && (value.keywords.length > 0 || record(value.standard)) && value.keywords.every(word => !!word.trim())
    && (value.solutionIds === undefined || stringList(value.solutionIds))
    && ['agentId', 'modelId'].every(key => value[key] === undefined || typeof value[key] === 'string')
    && (value.solutionEndpoints === undefined || (record(value.solutionEndpoints) && Object.values(value.solutionEndpoints).every(endpoint => typeof endpoint === 'string')))
    && ['intentDefinition', 'examples', 'requiredInfo'].every(key => value[key] === undefined || typeof value[key] === 'string' || stringList(value[key]));
}
function validRole(value: unknown): value is Role {
  return record(value) && ['id', 'name', 'en', 'category', 'description', 'color', 'icon', 'query', 'history'].every(key => typeof value[key] === 'string')
    && typeof value.id === 'string' && !!value.id && typeof value.name === 'string' && !!value.name.trim()
    && categories.slice(1).includes(String(value.category)) && !!colors[String(value.icon)]
    && ['sampleProfile', 'sampleSummary'].every(key => value[key] === undefined || typeof value[key] === 'string')
    && stringList(value.scenarios) && Array.isArray(value.candidates) && value.candidates.every(validCandidate)
    && validRecognitionFields(value);
}

function validRecognitionFields(value: Record<string, unknown>): boolean {
  try {
    const candidates = value.candidates as Candidate[];
    for (const c of candidates) {
      if (c.isFallback !== undefined && typeof c.isFallback !== 'boolean') return false;
      if (c.standard) validateStandard(c.standard, c.id, candidates);
    }
    if (value.recognition !== undefined) {
      const s = value.recognition;
      if (!record(s) || !['scope', 'scopeLimit', 'policy'].every(k => typeof s[k] === 'string')
        || !['demo', 'jev'].includes(String(s.method)) || !['none', 'recent', 'all'].includes(String(s.historyMode))
        || !Number.isInteger(s.recentN) || Number(s.recentN) < 1 || Number(s.recentN) > 500
        || !Number.isInteger(s.topK) || Number(s.topK) < 1 || Number(s.topK) > 255
        || typeof s.lowConfidence !== 'number' || !Number.isFinite(s.lowConfidence) || s.lowConfidence < 0 || s.lowConfidence > 1
        || typeof s.lowConfidenceEnabled !== 'boolean'
        || (s.multiIntent !== undefined && typeof s.multiIntent !== 'boolean')
        || (s.mode !== undefined && !['direct', 'tiered'].includes(String(s.mode)))
        // 缺 tiers 视为默认 2 层：旧数据与半截写入都不该让整个职位被判非法。
        || (s.mode === 'tiered' && s.tiers !== undefined && !(Number.isInteger(s.tiers) && Number(s.tiers) >= 2 && Number(s.tiers) <= 3))) return false;
    }
    return true;
  } catch { return false; }
}

export function restoreCompanyCatalog(raw: string | null): Role[] {
  try {
    const saved: unknown = JSON.parse(raw ?? 'null');
    if (!Array.isArray(saved)) return [];
    const ids = new Set<string>();
    return saved.filter(validRole).filter(role => {
      if (ids.has(role.id)) return false;
      ids.add(role.id);
      return true;
    }).map(normalizeRoleBindings);
  } catch { return []; }
}

export function restoreCatalog(raw: string | null): Role[] {
  try {
    const saved: unknown = JSON.parse(raw ?? 'null');
    if (!Array.isArray(saved)) return builtInRoles;
    const valid = saved.filter(validRole).map(normalizeRoleBindings);
    const roles = builtInRoles.map(role => {
      const savedRole = valid.find(item => item.id === role.id);
      return savedRole ? { ...role, ...savedRole, candidates: savedRole.candidates } : role;
    });
    const ids = new Set(roles.map(role => role.id));
    for (const role of valid) if (role.id.startsWith('custom-role-') && !ids.has(role.id)) { roles.push(role); ids.add(role.id); }
    return roles;
  } catch { return builtInRoles; }
}
