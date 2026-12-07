import type { Match } from './matcher';
import type { Role } from './data';
import type { TestResourceOptions } from './conversations';
import projectOneData from './projectOneData.json';
import { companyDemoConfig, upgradeCompanyDemoConfig } from './companyDemoConfig';

export type Prompt = { id: string; name: string; content: string; enabled: boolean; priority: number; description?: string; promptType?: string; displayOrder?: number };
export type Agent = { id: string; name: string; description: string; category: string; tags: string; status: 'published' | 'draft' | 'offline'; modelId: string; sourceId: string; prompts: Prompt[]; createdAt?: number; referenceId?: number; basePrompt?: string };
export type Model = { id: string; name: string; provider: string; endpoint: string; temperature: number; maxTokens: number; isDefault: boolean; kind?: 'chat' | 'embedding'; protocol?: string; thinkingEnabled?: boolean; reasoningEffort?: string | null; completionsPath?: string; embeddingsPath?: string };
export type Column = { name: string; label: string; type: string; key?: boolean; nullable?: boolean; sample: string };
export type DemoTable = { name: string; label: string; selected: boolean; columns: Column[] };
export type TableRelation = { id: string; fromTable: string; fromColumn: string; toTable: string; toColumn: string; cardinality: string; description: string; type: 'physical' | 'logical' };
export type Source = { id: string; name: string; type: string; host: string; port: string; database: string; username: string; enabled: boolean; tested: boolean; tables: DemoTable[]; description?: string; jdbc?: string; relations?: TableRelation[] };
export type BusinessTerm = { id: string; name: string; description: string; synonyms: string; enabled: boolean; vectorState?: 'pending' | 'synced'; createdAt?: number; referenceId?: number; agentId?: string };
export type DemoStore = { agents: Agent[]; models: Model[]; sources: Source[]; terms: BusinessTerm[]; solutionSources: Record<string, string>; projectOneVersion?: number; companyConfigVersion?: number };
export const demoStorageKey = (companyId: string) => `intent-studio-company-${encodeURIComponent(companyId)}-demo-v1`;

export function seedDemoBindings(roles: Role[]): Role[] {
  return roles.map(role => ({ ...role, candidates: role.candidates.map(candidate => {
    if (!candidate.id.startsWith('company-preset-')) return candidate;
    return { ...candidate, agentId: candidate.agentId ?? (/解释|标准|规则|推荐/.test(candidate.name) ? 'demo-advisor' : 'demo-analyst'), solutionIds: candidate.solutionIds ?? [/查询|统计|追溯/.test(candidate.name) ? 'txt-2-sql' : /申请|提交|预约|修改|办理|安排|取消/.test(candidate.name) ? 'txt-2-api' : 'rag'] };
  }) }));
}

export function demoTables(quality = true): DemoTable[] {
  return quality ? [
    { name: 'inspection_report', label: '批次检验报告', selected: true, columns: [
      { name: 'batch_no', label: '批次号', type: 'varchar(40)', key: true, sample: 'DEMO-20261012-01' },
      { name: 'product_name', label: '产品名称', type: 'varchar(100)', sample: '汽车保险杠' },
      { name: 'inspected_count', label: '检验数量', type: 'int', sample: '1000' },
      { name: 'qualified_count', label: '合格数量', type: 'int', sample: '980' },
      { name: 'inspection_date', label: '检验日期', type: 'date', sample: '2026-10-12' },
    ] },
    { name: 'defect_record', label: '不合格记录', selected: true, columns: [
      { name: 'id', label: '记录编号', type: 'int', key: true, sample: '1' },
      { name: 'batch_no', label: '批次号（关联检验报告）', type: 'varchar(40)', sample: 'DEMO-20261012-01' },
      { name: 'defect_name', label: '缺陷名称', type: 'varchar(100)', sample: '表面划痕' },
      { name: 'defect_count', label: '缺陷数量', type: 'int', sample: '12' },
    ] },
  ] : [
    { name: 'service_record', label: '业务办理记录', selected: true, columns: [
      { name: 'id', label: '业务编号', type: 'varchar(40)', key: true, sample: 'DEMO-1001' },
      { name: 'customer_name', label: '客户姓名', type: 'varchar(100)', sample: '演示客户' },
      { name: 'status', label: '处理状态', type: 'varchar(20)', sample: '处理中' },
      { name: 'updated_at', label: '更新时间', type: 'datetime', sample: '2026-10-12 10:00' },
    ] },
    { name: 'service_plan', label: '服务套餐', selected: true, columns: [
      { name: 'id', label: '套餐编号', type: 'int', key: true, sample: '1' },
      { name: 'name', label: '套餐名称', type: 'varchar(100)', sample: '标准版' },
      { name: 'price', label: '每人每月价格', type: 'decimal(10,2)', sample: '99.00' },
    ] },
  ];
}

export function initialDemoStore(companyId: string): DemoStore {
  if (companyId === 'manufacturing-demo') return structuredClone(projectOneData) as DemoStore;
  return companyDemoConfig(genericDemoStore(), companyId);
}

export function genericDemoStore(): DemoStore {
  const quality = false;
  return {
    solutionSources: { 'txt-2-sql': 'demo-source' },
    models: [{ id: 'demo-model', name: 'DeepSeek Chat', provider: 'DeepSeek', endpoint: 'https://api.example.com/v1', temperature: 0.3, maxTokens: 4096, isDefault: true }],
    sources: [{ id: 'demo-source', name: quality ? '质检业务库 · 演示' : '业务数据库 · 演示', type: 'MySQL', host: 'demo.local', port: '3306', database: quality ? 'quality_demo' : 'business_demo', username: 'demo_reader', enabled: true, tested: true, tables: demoTables(quality) }],
    agents: [
      { id: 'demo-analyst', name: quality ? '质检分析助手' : '业务分析助手', description: quality ? '查看批次检验结果，分析合格率和质量异常。' : '查询业务记录，整理统计结果和处理进度。', category: '数据分析', tags: '数据查询、统计分析', status: 'published', modelId: 'demo-model', sourceId: 'demo-source', prompts: [{ id: 'demo-query-prompt', name: '数据查询与回答', content: '先确认用户希望查询的范围，再根据可用数据回答。说明查询条件和统计口径，缺少必要信息时先询问用户。', enabled: true, priority: 1 }] },
      { id: 'demo-advisor', name: quality ? '质检业务顾问' : '业务服务顾问', description: '解释业务术语、规则和办理流程。', category: '业务咨询', tags: '规则说明、业务咨询', status: 'published', modelId: 'demo-model', sourceId: '', prompts: [{ id: 'demo-advice-prompt', name: '业务说明', content: '使用清楚、简短的中文解释业务规则。先给出直接回答，再说明条件和需要补充的信息。', enabled: true, priority: 1 }] },
    ],
    terms: quality ? [
      { id: 'term-pass', name: '合格率', description: '合格数量 ÷ 检验数量 × 100%。统计时需明确产品、批次和检验时间。', synonyms: '通过率、检验合格率', enabled: true },
      { id: 'term-defect', name: '不良率', description: '不合格数量 ÷ 检验数量 × 100%。同一件产品的多个缺陷不重复计入不合格数量。', synonyms: '不合格率、缺陷产品占比', enabled: true },
    ] : [
      { id: 'term-status', name: '办理进度', description: '业务申请当前所处的处理阶段，包括待受理、处理中和已完成。', synonyms: '处理状态、业务状态', enabled: true },
      { id: 'term-price', name: '套餐价格', description: '按所选版本和使用人数计算的服务费用。', synonyms: '报价、收费标准', enabled: true },
    ],
  };
}

// Stored data is local and may come from an older or damaged demo version.
export function restoreDemoStore(raw: string | null, companyId: string): DemoStore {
  try {
    const parsed: unknown = JSON.parse(raw ?? 'null');
    if (!parsed || typeof parsed !== 'object') return initialDemoStore(companyId);
    const saved = parsed as DemoStore;
    if (![saved.agents, saved.models, saved.sources, saved.terms].every(Array.isArray)) return initialDemoStore(companyId);
    const strings = (item: unknown, keys: string[]) => !!item && typeof item === 'object' && keys.every(key => typeof (item as Record<string, unknown>)[key] === 'string');
    const unique = <T extends { id: string }>(items: T[]) => items.filter((item, index) => item.id && items.findIndex(other => other.id === item.id) === index);
    const restored: DemoStore = {
      ...(Number.isInteger(saved.projectOneVersion) ? { projectOneVersion: saved.projectOneVersion } : {}),
      ...(Number.isInteger(saved.companyConfigVersion) ? { companyConfigVersion: saved.companyConfigVersion } : {}),
      solutionSources: saved.solutionSources && typeof saved.solutionSources === 'object' ? Object.fromEntries(Object.entries(saved.solutionSources).filter(([, id]) => typeof id === 'string')) : { 'txt-2-sql': 'demo-source' },
      agents: unique(saved.agents.filter(a => strings(a, ['id', 'name', 'description', 'category', 'tags', 'modelId', 'sourceId']) && ['published', 'draft', 'offline'].includes(a.status) && Array.isArray(a.prompts) && a.prompts.every(p => strings(p, ['id', 'name', 'content']) && typeof p.enabled === 'boolean' && Number.isFinite(p.priority))).map(a => {
        if (a.referenceId !== undefined && !Number.isInteger(a.referenceId)) delete a.referenceId;
        if (a.basePrompt !== undefined && typeof a.basePrompt !== 'string') delete a.basePrompt;
        if (a.createdAt !== undefined && (!Number.isFinite(a.createdAt) || a.createdAt < 0)) delete a.createdAt;
        a.prompts = a.prompts.map(p => { if (p.description !== undefined && typeof p.description !== 'string') delete p.description; if (p.promptType !== undefined && typeof p.promptType !== 'string') delete p.promptType; if (p.displayOrder !== undefined && (!Number.isFinite(p.displayOrder) || p.displayOrder < 0)) delete p.displayOrder; return p; });
        return a;
      })),
      models: unique(saved.models.filter(m => strings(m, ['id', 'name', 'provider', 'endpoint']) && Number.isFinite(m.temperature) && Number.isFinite(m.maxTokens) && typeof m.isDefault === 'boolean').map(m => { if (m.protocol !== undefined && typeof m.protocol !== 'string') delete m.protocol; if (m.thinkingEnabled !== undefined && typeof m.thinkingEnabled !== 'boolean') delete m.thinkingEnabled; if (m.reasoningEffort !== undefined && m.reasoningEffort !== null && typeof m.reasoningEffort !== 'string') delete m.reasoningEffort; if (m.kind !== undefined && !['chat', 'embedding'].includes(m.kind)) delete m.kind; return m; })),
      sources: unique(saved.sources.filter(s => strings(s, ['id', 'name', 'type', 'host', 'port', 'database', 'username']) && typeof s.enabled === 'boolean' && typeof s.tested === 'boolean' && Array.isArray(s.tables) && s.tables.every(t => strings(t, ['name', 'label']) && typeof t.selected === 'boolean' && Array.isArray(t.columns) && t.columns.every(c => strings(c, ['name', 'label', 'type', 'sample'])))).map(s => {
        if (s.description !== undefined && typeof s.description !== 'string') delete s.description;
        if (s.jdbc !== undefined && typeof s.jdbc !== 'string') delete s.jdbc;
        if (s.relations !== undefined) s.relations = Array.isArray(s.relations) ? s.relations.filter(r => strings(r, ['id', 'fromTable', 'fromColumn', 'toTable', 'toColumn', 'cardinality', 'description']) && ['physical', 'logical'].includes(r.type) && s.tables.some(t => t.name === r.fromTable && t.columns.some(c => c.name === r.fromColumn)) && s.tables.some(t => t.name === r.toTable && t.columns.some(c => c.name === r.toColumn))) : [];
        return s;
      })),
      terms: unique(saved.terms.filter(t => strings(t, ['id', 'name', 'description', 'synonyms']) && typeof t.enabled === 'boolean').map(t => { if (t.agentId !== undefined && typeof t.agentId !== 'string') delete t.agentId; if (t.referenceId !== undefined && !Number.isInteger(t.referenceId)) delete t.referenceId; if (t.vectorState !== undefined && !['pending', 'synced'].includes(t.vectorState)) delete t.vectorState; if (t.createdAt !== undefined && (!Number.isFinite(t.createdAt) || t.createdAt < 0)) delete t.createdAt; return t; })),
    };
    if (companyId !== 'manufacturing-demo') return upgradeCompanyDemoConfig(restored, genericDemoStore(), companyId);
    if (restored.projectOneVersion === projectOneData.projectOneVersion) return restored;
    // Upgrade the old Jiangyin Demo once. Keep custom additions and stable intent bindings.
    const aligned = initialDemoStore(companyId);
    const merge = <T extends { id: string }>(defaults: T[], savedItems: T[], oldIds: string[]) => [...defaults, ...savedItems.filter(item => !oldIds.includes(item.id) && !defaults.some(d => d.id === item.id))];
    aligned.agents = merge(aligned.agents, restored.agents, ['demo-analyst', 'demo-advisor']).map(a => {
      const old = restored.agents.find(item => item.id === a.id);
      return old ? { ...a, prompts: merge(a.prompts, old.prompts, ['demo-query-prompt', 'demo-advice-prompt']) } : a;
    });
    aligned.models = merge(aligned.models, restored.models, ['demo-model']);
    aligned.sources = merge(aligned.sources, restored.sources, ['demo-source']);
    aligned.terms = merge(aligned.terms, restored.terms, ['term-pass', 'term-defect']);
    aligned.solutionSources = { ...restored.solutionSources, 'txt-2-sql': 'demo-source' };
    return aligned;
  } catch { return initialDemoStore(companyId); }
}

export function sourceRelations(source: Source): TableRelation[] {
  if (source.relations) return source.relations;
  if (source.tables.some(t => t.name === 'inspection_report') && source.tables.some(t => t.name === 'defect_record')) return [{ id: 'demo-batch-relation', fromTable: 'defect_record', fromColumn: 'batch_no', toTable: 'inspection_report', toColumn: 'batch_no', cardinality: '多对一', description: '按批次号关联检验报告与不合格记录', type: 'logical' }];
  return [];
}

export function normalizeResourceReferences(store: DemoStore): DemoStore {
  return {...store,
    agents:store.agents.map(a=>({...a,modelId:store.models.some(m=>m.id===a.modelId&&m.kind!=='embedding')?a.modelId:'',sourceId:store.sources.some(s=>s.id===a.sourceId)?a.sourceId:''})),
    solutionSources:Object.fromEntries(Object.entries(store.solutionSources).filter(([,id])=>store.sources.some(s=>s.id===id))),
    terms:store.terms.map(t=>t.agentId&&!store.agents.some(a=>a.id===t.agentId)?{...t,enabled:false}:t),
  };
}
export function attachExecution(matches: Match[], store: DemoStore, resources: TestResourceOptions = {}): Match[] {
  return matches.map(match => {
    const agent = store.agents.find(a => a.id === match.agentId && a.status === 'published');
    const model = store.models.find(m => m.id === (resources.modelId || match.modelId || agent?.modelId) && m.kind !== 'embedding');
    const source = store.sources.find(s => s.id === (resources.sourceId || agent?.sourceId) && s.enabled);
    const solutionSources = Object.fromEntries([...new Set([...Object.keys(store.solutionSources), ...(match.solutionIds ?? [])])].map(id => {
      const bound = store.sources.find(s => s.id === (resources.sourceId || store.solutionSources[id]) && s.enabled);
      return [id, { sourceId:bound?.id,metadata:bound?.tables.filter(t=>t.selected),relations:bound?.relations,name: bound?.name, tables: bound?.tables.filter(t => t.selected).map(t => t.label) ?? [], tableNames: bound?.tables.filter(t => t.selected).map(t => t.name) ?? [] }];
    }));
    return { ...match, execution: JSON.parse(JSON.stringify({ agentId:agent?.id,modelId:model?.id,sourceId:source?.id,basePrompt:agent?.basePrompt,prompts:agent?.prompts.filter(p=>p.enabled).sort((a,b)=>a.priority-b.priority).map(p=>({id:p.id,name:p.name,content:p.content,priority:p.priority}))??[],model:model?{id:model.id,name:model.name,provider:model.provider,temperature:model.temperature,maxTokens:model.maxTokens}:undefined,source:source?{id:source.id,name:source.name,type:source.type,database:source.database,tables:source.tables.filter(t=>t.selected),relations:source.relations}:undefined,resourceStatus:{agent:agent?'ready':'missing',model:model?'ready':'missing',source:source?'ready':'missing'},agentName: agent?.name ?? (match.agentId ? '助手未发布或已删除' : undefined), modelName: model?.name, sourceName: source?.name, tables: source?.tables.filter(t => t.selected).map(t => t.label), promptNames: agent?.prompts.filter(p => p.enabled).sort((a, b) => a.priority - b.priority).map(p => p.name) ?? [], solutionSources, businessTerms: store.terms.filter(t => t.enabled && (!t.agentId || t.agentId === agent?.id)).map(t => ({ name: t.name, description: t.description, synonyms: t.synonyms })) })) };
  });
}
