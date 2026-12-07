import { useEffect, useState, type ReactNode } from 'react';
import { Bot, Check, ChevronDown, Database, Link2, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useDemo } from './DemoContext';
import { Editor, uniqueName } from './DemoPages';
import { demoTables, sourceRelations, type BusinessTerm, type Model, type Prompt, type Source, type TableRelation } from './demoStore';
import { CreationDialog } from './CreationDialogs';
import { ModelConfigDialog } from './ModelConfigDialog';
import { SourceConfigDialog } from './SourceConfigDialog';
import './configuration.css';
import { ConfigHeader, Empty, Status, SearchInput, usePaged } from './ConfigLayout';

export function PromptsPage({ initialAgentId }: { initialAgentId?: string }) {
  const { store, update } = useDemo();
  const [agentId, setAgentId] = useState(store.agents.some(a => a.id === initialAgentId) ? initialAgentId! : store.agents[0]?.id ?? '');
  const agent = store.agents.find(a => a.id === agentId);
  const [type, setType] = useState('all');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [editing, setEditing] = useState<Prompt | 'new' | null>(null);
  useEffect(() => { setSelected([]); }, [agentId, type, search]);
  const prompt = editing && editing !== 'new' ? editing : undefined;
  const types = [...new Set(['通用规则', '意图识别', '查询增强', 'SQL 生成', '报表生成', ...(agent?.prompts.map(p => p.promptType || '通用规则') ?? [])])];
  const visible = [...(agent?.prompts ?? [])].filter(p => (type === 'all' || (p.promptType || '通用规则') === type) && `${p.name} ${p.description ?? ''} ${p.content}`.includes(search)).sort((a, b) => (a.displayOrder ?? a.priority) - (b.displayOrder ?? b.priority) || a.priority - b.priority);
  const { rows, pagination } = usePaged(visible);
  function change(transform: (p: Prompt) => Prompt) { update(s => ({ ...s, agents: s.agents.map(a => a.id === agentId ? { ...a, prompts: a.prompts.map(transform) } : a) })); }
  const allSelected = rows.length > 0 && rows.every(p => selected.includes(p.id));
  return <section className="config-page">
    <ConfigHeader title="提示词配置" subtitle="维护助手的提示词，支持分类、批量启停与优先级管理。"><button className="primary-button" disabled={!agent} onClick={() => setEditing('new')}><Plus size={15}/>添加配置</button></ConfigHeader>
    <div className="config-filter-bar"><label>智能体<select aria-label="提示词智能体" value={agentId} onChange={e => setAgentId(e.target.value)}>{!store.agents.length && <option value="">暂无智能体</option>}{store.agents.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label><label>提示词类型<select aria-label="提示词类型筛选" value={type} onChange={e => setType(e.target.value)}><option value="all">全部类型</option>{types.map(t => <option key={t}>{t}</option>)}</select></label><SearchInput label="搜索名称、描述、内容" value={search} onChange={setSearch}/><span className="config-count">{visible.length} 条</span></div>
    {!!selected.length && <div className="config-bulk"><span>已选择 {selected.length} 条</span><button onClick={() => change(p => selected.includes(p.id) ? { ...p, enabled: true } : p)}>批量启用</button><button onClick={() => change(p => selected.includes(p.id) ? { ...p, enabled: false } : p)}>批量禁用</button><button onClick={() => setSelected([])}>取消选择</button></div>}
    <div className="config-table-card"><div className="config-table-scroll"><table className="config-table prompts-table"><thead><tr><th><input type="checkbox" aria-label="选择本页提示词" checked={allSelected} onChange={() => setSelected(allSelected ? selected.filter(id => !rows.some(p => p.id === id)) : [...new Set([...selected, ...rows.map(p => p.id)])])}/></th><th>名称</th><th>描述</th><th>优化提示词</th><th>优先级</th><th>顺序</th><th>状态</th><th>操作</th></tr></thead><tbody>{rows.map(p => <tr key={p.id}><td><input type="checkbox" aria-label={`选择${p.name}`} checked={selected.includes(p.id)} onChange={() => setSelected(selected.includes(p.id) ? selected.filter(id => id !== p.id) : [...selected, p.id])}/></td><td><strong>{p.name}</strong><small>{p.promptType || '通用规则'}</small></td><td><span className="config-truncate" title={p.description}>{p.description || '—'}</span></td><td><span className="config-truncate prompt-content" title={p.content}>{p.content}</span></td><td>{p.priority}</td><td>{p.displayOrder ?? p.priority}</td><td><button onClick={() => change(x => x.id === p.id ? { ...x, enabled: !x.enabled } : x)} aria-label={`${p.enabled ? '停用' : '启用'}${p.name}`}><Status active={p.enabled}>{p.enabled ? '启用' : '禁用'}</Status></button></td><td><div className="config-row-actions"><button aria-label={`编辑${p.name}`} onClick={() => setEditing(p)}><Pencil size={15}/></button><button className="danger" aria-label={`删除${p.name}`} onClick={() => { if (window.confirm(`删除提示词“${p.name}”？`)) { update(s => ({ ...s, agents: s.agents.map(a => a.id === agentId ? { ...a, prompts: a.prompts.filter(x => x.id !== p.id) } : a) })); setSelected(selected.filter(id => id !== p.id)); } }}><Trash2 size={15}/></button></div></td></tr>)}</tbody></table></div>{!visible.length && <Empty text="暂无提示词配置"/>}{pagination}</div>
    {editing && agent && <Editor title={prompt ? '编辑提示词配置' : '添加提示词配置'} initial={{ name: prompt?.name ?? '', description: prompt?.description ?? '', content: prompt?.content ?? '', promptType: prompt?.promptType ?? (type === 'all' ? '通用规则' : type), priority: String(prompt?.priority ?? 1), displayOrder: String(prompt?.displayOrder ?? agent.prompts.length + 1) }} fields={[{ key: 'name', label: '配置名称', required: true }, { key: 'description', label: '配置描述', type: 'textarea' }, { key: 'promptType', label: '提示词类型', type: 'select', options: types.map(t => ({ value: t, label: t })) }, { key: 'content', label: '优化提示词内容', type: 'textarea', required: true }, { key: 'priority', label: '优先级（数字越小越靠前）', type: 'number', min: 1, max: 100, required: true }, { key: 'displayOrder', label: '显示顺序', type: 'number', min: 0, max: 999, required: true }]} onClose={() => setEditing(null)} onSave={v => { const id = prompt?.id ?? crypto.randomUUID(); uniqueName(agent.prompts, id, v.name); const next: Prompt = { ...prompt, id, name: v.name, description: v.description, content: v.content, promptType: v.promptType, priority: Number(v.priority), displayOrder: Number(v.displayOrder), enabled: prompt?.enabled ?? true }; update(s => ({ ...s, agents: s.agents.map(a => a.id === agentId ? { ...a, prompts: prompt ? a.prompts.map(p => p.id === id ? next : p) : [...a.prompts, next] } : a) })); }}/>} 
  </section>;
}

export function BusinessKnowledgePage() {
  const { store, update } = useDemo();
  const [agentId, setAgentId] = useState(store.agents[0]?.id ?? '');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<BusinessTerm | 'new' | null>(null);
  const term = editing && editing !== 'new' ? editing : undefined;
  const scoped = store.terms.filter(t => !t.agentId || t.agentId === agentId);
  const { rows, pagination } = usePaged(scoped.filter(t => `${t.name} ${t.description} ${t.synonyms}`.includes(search)));
  return <section className="config-page"><ConfigHeader title="业务知识配置" subtitle="管理业务名词、定义和同义词，设置是否参与问答召回。"><button className="secondary-button" disabled={!scoped.length} onClick={() => update(s => ({ ...s, terms: s.terms.map(t => !t.agentId || t.agentId === agentId ? { ...t, vectorState: 'synced' } : t) }), '演示同步完成，未连接向量库')}><RefreshCw size={14}/>同步到向量库</button><button className="primary-button" onClick={() => setEditing('new')}><Plus size={15}/>添加知识</button></ConfigHeader>
    <div className="config-filter-bar"><label>智能体<select aria-label="业务知识智能体" value={agentId} onChange={e => { setAgentId(e.target.value); setSearch(''); }}>{!store.agents.length && <option value="">暂无智能体</option>}{store.agents.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label><SearchInput label="搜索业务名词、描述或同义词" value={search} onChange={setSearch}/><span className="config-count">{scoped.length} 条</span></div>
    <div className="config-table-card"><div className="config-table-scroll"><table className="config-table knowledge-table"><thead><tr><th>ID</th><th>业务名词</th><th>描述</th><th>同义词</th><th>向量化状态</th><th>召回状态</th><th>创建时间</th><th>操作</th></tr></thead><tbody>{rows.map(t => <tr key={t.id}><td><code title={t.id}>{t.referenceId ?? t.id.slice(0, 8)}</code></td><td><strong>{t.name}</strong></td><td><span className="config-truncate" title={t.description}>{t.description}</span></td><td><span className="config-truncate" title={t.synonyms}>{t.synonyms || '—'}</span></td><td><Status active={t.vectorState === 'synced'}>{t.vectorState === 'synced' ? '演示已同步' : '未同步'}</Status></td><td><button aria-label={`${t.enabled ? '停用' : '启用'}${t.name}召回`} onClick={() => update(s => ({ ...s, terms: s.terms.map(x => x.id === t.id ? { ...x, enabled: !x.enabled } : x) }))}><Status active={t.enabled}>{t.enabled ? '允许召回' : '关闭召回'}</Status></button></td><td>{t.createdAt ? new Date(t.createdAt).toLocaleDateString('zh-CN') : '预设知识'}</td><td><div className="config-row-actions"><button aria-label={`编辑${t.name}`} onClick={() => setEditing(t)}><Pencil size={15}/></button><button className="danger" aria-label={`删除${t.name}`} onClick={() => { if (window.confirm(`删除业务知识“${t.name}”？`)) update(s => ({ ...s, terms: s.terms.filter(x => x.id !== t.id) })); }}><Trash2 size={15}/></button></div></td></tr>)}</tbody></table></div>{!rows.length && <Empty text="暂无业务知识"/>}{pagination}</div>
    {editing && <Editor title={term ? '编辑业务知识' : '添加业务知识'} initial={{ name: term?.name ?? '', description: term?.description ?? '', synonyms: term?.synonyms ?? '', enabled: term?.enabled === false ? 'no' : 'yes' }} fields={[{ key: 'name', label: '业务名词', required: true }, { key: 'description', label: '描述', type: 'textarea', required: true }, { key: 'synonyms', label: '同义词（用顿号分隔）' }, { key: 'enabled', label: '允许问答召回', type: 'select', options: [{ value: 'yes', label: '允许' }, { value: 'no', label: '不允许' }] }]} onClose={() => setEditing(null)} onSave={v => { const id = term?.id ?? crypto.randomUUID(); uniqueName(scoped, id, v.name); const next: BusinessTerm = { ...term, id, agentId: term?.agentId ?? (agentId || undefined), name: v.name, description: v.description, synonyms: v.synonyms, enabled: v.enabled === 'yes', vectorState: 'pending', createdAt: term?.createdAt ?? Date.now() }; update(s => ({ ...s, terms: term ? s.terms.map(t => t.id === id ? next : t) : [...s.terms, next] })); }}/>} 
  </section>;
}

function MetadataColumnMeaning({ sourceId, tableName, columnName, label }: { sourceId: string; tableName: string; columnName: string; label: string }) {
  const { update } = useDemo();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(label);
  function save() {
    update(s => ({
      ...s,
      sources: s.sources.map(source => source.id === sourceId ? {
        ...source,
        tables: source.tables.map(table => table.name === tableName ? {
          ...table,
          columns: table.columns.map(column => column.name === columnName ? { ...column, label: draft.trim() } : column),
        } : table),
      } : source),
    }), '中文含义已保存');
    setEditing(false);
  }
  if (editing) return <form className="metadata-label-editor" onSubmit={e => { e.preventDefault(); save(); }}>
    <textarea aria-label={`${columnName}的中文含义`} autoFocus rows={4} value={draft} onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); setEditing(false); } }}/>
    <div><button type="submit" className="primary-button">保存</button><button type="button" className="secondary-button" onClick={() => setEditing(false)}>取消</button></div>
  </form>;
  return <div className="metadata-label-value"><span>{label || '未填写'}</span><button type="button" aria-label={`编辑${columnName}的中文含义`} title="编辑中文含义" onClick={() => { setDraft(label); setEditing(true); }}><Pencil size={14}/></button></div>;
}

export function DatabaseMetadataPage({ solutionId }: { solutionId?: string }) {
  const { store, update } = useDemo();
  const [tableName, setTableName] = useState('');
  const [search, setSearch] = useState('');
  const source = solutionId ? store.sources.find(s => s.id === store.solutionSources[solutionId]) : store.sources.find(s => s.id === store.agents[0]?.sourceId && s.enabled) ?? store.sources.find(s => s.enabled) ?? store.sources[0];
  const sourceId = source?.id ?? '';
  const tables = source?.tables.filter(t => t.selected) ?? [];
  const visible = tables.filter(t => `${t.name} ${t.label} ${t.columns.map(c => `${c.name} ${c.label}`).join(' ')}`.toLowerCase().includes(search.toLowerCase()));
  const table = visible.find(t => t.name === tableName) ?? visible[0];
  const relations = source ? sourceRelations(source).filter(r => tables.some(t => t.name === r.fromTable) && tables.some(t => t.name === r.toTable)) : [];
  return <section className="config-page"><ConfigHeader title="数据库元数据" subtitle="查看已选数据表的结构、字段样例和表关系，点击铅笔可修改中文含义。"><button className="primary-button" disabled={!source} onClick={() => update(s => s, '已按本地演示表结构重新生成元数据')}><Database size={15}/>重新生成元数据</button></ConfigHeader>
    <div className="config-stat-strip"><div><span>已选择表</span><strong>{tables.length}</strong></div><div><span>已生成表</span><strong>{tables.filter(t => t.columns.length).length}</strong></div><div><span>元数据状态</span><Status active={!!tables.length && tables.every(t => t.columns.length)}>{!tables.length ? '未选择表' : tables.every(t => t.columns.length) ? '完整 · 演示' : '部分字段未提供'}</Status></div></div>
    <div className="metadata-layout"><aside className="metadata-table-list"><SearchInput label="搜索表或字段" value={search} onChange={setSearch}/><span>{visible.length} 张表</span>{visible.map(t => <button key={t.name} className={table?.name === t.name ? 'active' : ''} onClick={() => setTableName(t.name)}><strong>{t.label}</strong><code>{t.name}</code><small>{t.columns.length} 个字段</small></button>)}</aside><div className="metadata-detail">{table ? <><div className="metadata-detail-heading"><div><h2>{table.label}</h2><code>{table.name}</code></div><Status>{table.columns.length} 个字段</Status></div><div className="config-table-scroll"><table className="config-table"><thead><tr><th>中文含义</th><th>真实字段名</th><th>类型</th><th>约束</th><th>脱敏样例</th></tr></thead><tbody>{table.columns.map(c => <tr key={JSON.stringify([sourceId, table.name, c.name])}><td><MetadataColumnMeaning sourceId={sourceId} tableName={table.name} columnName={c.name} label={c.label}/></td><td><code>{c.name}</code></td><td><code>{c.type}</code></td><td>{c.key && <Status active>主键</Status>}{c.nullable === false ? <Status>非空</Status> : c.nullable === true ? <Status>可空</Status> : !c.key ? '—' : null}</td><td>{c.sample || '—'}</td></tr>)}</tbody></table></div></> : <Empty text={source ? '没有匹配的已选数据表' : '请先添加数据连接'}/>}</div></div>
    <div className="config-table-card metadata-relations"><div className="metadata-detail-heading"><div><h2>表关系</h2><p>物理外键与人工配置的逻辑关系</p></div><Status>{relations.length} 条</Status></div><div className="config-table-scroll"><table className="config-table"><thead><tr><th>来源字段</th><th>目标字段</th><th>类型</th><th>基数</th><th>说明</th></tr></thead><tbody>{relations.map(r => <tr key={r.id}><td><code>{r.fromTable}.{r.fromColumn}</code></td><td><code>{r.toTable}.{r.toColumn}</code></td><td><Status>{r.type === 'physical' ? '物理外键' : '逻辑关系'}</Status></td><td>{r.cardinality}</td><td>{r.description}</td></tr>)}</tbody></table></div>{!relations.length && <Empty text="暂无表关系"/>}</div>
  </section>;
}

function SourceTableSelection({ source }: { source: Source }) {
  const { update } = useDemo();
  const [selected, setSelected] = useState(source.tables[0]?.name ?? '');
  const table = source.tables.find(t => t.name === selected);
  return <div className="source-expanded"><div className="source-tables"><h3>选择允许查询的数据表</h3>{source.tables.map(t => <label key={t.name}><input type="checkbox" checked={t.selected} aria-label={`允许查询${t.label}`} onChange={() => update(s => ({ ...s, sources: s.sources.map(x => x.id === source.id ? { ...x, tables: x.tables.map(y => y.name === t.name ? { ...y, selected: !y.selected } : y) } : x) }))}/><button onClick={() => setSelected(t.name)} className={selected === t.name ? 'active' : ''}>{t.label}<code>{t.name}</code></button></label>)}</div><div className="config-table-scroll">{table && <table className="config-table"><thead><tr><th>字段名</th><th>中文含义</th><th>类型</th><th>演示样例</th></tr></thead><tbody>{table.columns.map(c => <tr key={c.name}><td><code>{c.name}</code></td><td>{c.label}</td><td>{c.type}</td><td>{c.sample}</td></tr>)}</tbody></table>}</div></div>;
}

function RelationsDialog({ source, onClose }: { source: Source; onClose: () => void }) {
  const { update } = useDemo();
  const relations = sourceRelations(source);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [cardinality, setCardinality] = useState('多对一');
  const [description, setDescription] = useState('');
  const fields = source.tables.flatMap(t => t.columns.map(c => ({ value: JSON.stringify([t.name, c.name]), label: `${t.name}.${c.name}` })));
  return <CreationDialog title={`${source.name} · 逻辑外键`} onClose={onClose}><div className="creation-fields"><div className="config-relation-list">{relations.map(r => <div key={r.id}><span>{r.fromTable}.{r.fromColumn} → {r.toTable}.{r.toColumn}<small>{r.cardinality} · {r.description}</small></span><button aria-label={`删除关系${r.id}`} onClick={() => update(s => ({ ...s, sources: s.sources.map(x => x.id === source.id ? { ...x, relations: relations.filter(y => y.id !== r.id) } : x) }))}><Trash2 size={16}/></button></div>)}</div><form onSubmit={e => { e.preventDefault(); const [fromTable, fromColumn] = JSON.parse(from); const [toTable, toColumn] = JSON.parse(to); if (from === to || relations.some(r => r.fromTable === fromTable && r.fromColumn === fromColumn && r.toTable === toTable && r.toColumn === toColumn)) return; const relation: TableRelation = { id: crypto.randomUUID(), fromTable, fromColumn, toTable, toColumn, cardinality, description, type: 'logical' }; update(s => ({ ...s, sources: s.sources.map(x => x.id === source.id ? { ...x, relations: [...relations, relation] } : x) })); setFrom(''); setTo(''); setDescription(''); }}><label>来源字段<select aria-label="来源字段" required value={from} onChange={e => setFrom(e.target.value)}><option value="">选择来源字段</option>{fields.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}</select></label><label>目标字段<select aria-label="目标字段" required value={to} onChange={e => setTo(e.target.value)}><option value="">选择目标字段</option>{fields.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}</select></label><label>关系基数<select aria-label="关系基数" value={cardinality} onChange={e => setCardinality(e.target.value)}>{['多对一', '一对多', '一对一', '多对多'].map(n => <option key={n}>{n}</option>)}</select></label><label>关系说明<input aria-label="关系说明" maxLength={300} value={description} onChange={e => setDescription(e.target.value)}/></label><button className="primary-button" type="submit" disabled={!from || !to || from === to}><Plus size={14}/>添加逻辑关系</button></form></div><div className="creation-dialog-footer"><button className="secondary-button" onClick={onClose}>完成</button></div></CreationDialog>;
}

export function DataSourcesPage({ solutionId }: { solutionId?: string }) {
  const { store, update } = useDemo();
  const [editing, setEditing] = useState<Source | 'new' | null>(null);
  const [expanded, setExpanded] = useState<string[]>([]);
  const [relationId, setRelationId] = useState('');
  const [agentId, setAgentId] = useState(store.agents[0]?.id ?? '');
  const source = editing && editing !== 'new' ? editing : undefined;
  const relationSource = store.sources.find(s => s.id === relationId);
  const agent = store.agents.find(a => a.id === agentId);
  const { rows, pagination } = usePaged(store.sources);
  function change(id: string, transform: (s: Source) => Source) { update(s => ({ ...s, sources: s.sources.map(x => x.id === id ? transform(x) : x) })); }
  return <section className="config-page"><ConfigHeader title="数据源配置" subtitle="管理数据库连接，选择可用数据表并配置逻辑外键。"><button className="primary-button" onClick={() => setEditing('new')}><Plus size={15}/>添加数据源</button></ConfigHeader>
    <div className="config-filter-bar">{solutionId ? <span className="config-help">选择本方法使用的数据连接，并在表结构中勾选允许查询的数据表。</span> : <><label>当前智能体<select aria-label="数据源当前智能体" value={agentId} onChange={e => setAgentId(e.target.value)}>{!store.agents.length && <option value="">暂无智能体</option>}{store.agents.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label><span className="config-help">“设为当前”更新这个助手的数据源；SQL 方法仍使用各自所选连接。</span></>}</div>
    <div className="config-table-card"><div className="config-table-scroll"><table className="config-table sources-table"><thead><tr><th>名称</th><th>类型</th><th>状态</th><th>连接状态</th><th>操作</th><th/></tr></thead><tbody>{rows.map(s => <SourceRows key={s.id} source={s} expanded={expanded.includes(s.id)} current={(solutionId ? store.solutionSources[solutionId] : agent?.sourceId) === s.id} onExpand={() => setExpanded(expanded.includes(s.id) ? expanded.filter(id => id !== s.id) : [...expanded, s.id])} actions={<><button disabled={!s.enabled || (!solutionId && !agent)} onClick={() => update(x => solutionId ? { ...x, solutionSources: { ...x.solutionSources, [solutionId]: s.id } } : { ...x, agents: x.agents.map(a => a.id === agentId ? { ...a, sourceId: s.id } : a) })}>{(solutionId ? store.solutionSources[solutionId] : agent?.sourceId) === s.id ? '当前连接' : '设为当前'}</button><button onClick={() => change(s.id, x => ({ ...x, enabled: !x.enabled }))}>{s.enabled ? '禁用' : '启用'}</button><button onClick={() => { update(x=>x,'数据库连接测试尚未接入，未验证连接。'); }}>测试连接</button><button onClick={() => setRelationId(s.id)}>逻辑外键</button><button aria-label={`编辑${s.name}`} onClick={() => setEditing(s)}><Pencil size={15}/></button><button className="danger" aria-label={`删除${s.name}`} onClick={() => { if (window.confirm(`删除数据源“${s.name}”？`)) update(x => ({ ...x, sources: x.sources.filter(y => y.id !== s.id), agents: x.agents.map(a => a.sourceId === s.id ? { ...a, sourceId: '' } : a), solutionSources: Object.fromEntries(Object.entries(x.solutionSources).filter(([, id]) => id !== s.id)) })); }}><Trash2 size={15}/></button></>}/>)}</tbody></table></div>{!rows.length && <Empty text="暂无数据连接"/>}{pagination}</div>
    {relationSource && <RelationsDialog source={relationSource} onClose={() => setRelationId('')}/>}
    {editing && <SourceConfigDialog source={source} onClose={() => setEditing(null)} onSave={v => { const id = source?.id ?? crypto.randomUUID(); uniqueName(store.sources, id, v.name); const changed = !source || ['type', 'host', 'port', 'database', 'username', 'jdbc'].some(k => v[k] !== (source[k as keyof Source] ?? '')); const next: Source = { ...source, id, ...v, name: v.name, type: v.type, host: v.host, port: v.port, database: v.database, username: v.username, enabled: source?.enabled ?? true, tested: changed ? false : source?.tested ?? false, tables: source?.tables ?? demoTables(false) }; update(s => ({ ...s, sources: source ? s.sources.map(x => x.id === id ? next : x) : [...s.sources, next] })); }}/>} 
  </section>;
}
function SourceRows({ source: s, expanded, current, actions, onExpand }: { source: Source; expanded: boolean; current: boolean; actions: ReactNode; onExpand: () => void }) {
  return <><tr className={current ? 'config-current-row' : ''}><td><div className="config-source-name"><Database size={19}/><div><strong>{s.name}</strong><small>{s.host}:{s.port}</small></div></div></td><td><Status>{s.type}</Status></td><td><Status active={s.enabled}>{s.enabled ? '启用' : '禁用'}</Status></td><td><Status active={s.tested}>{'未验证（连接测试未接入）'}</Status></td><td><div className="config-row-actions">{actions}</div></td><td><button aria-label={`${expanded ? '收起' : '展开'}${s.name}表结构`} onClick={onExpand} aria-expanded={expanded}><ChevronDown size={16} className={expanded ? 'rotated' : ''}/></button></td></tr>{expanded && <tr><td colSpan={6}><SourceTableSelection source={s}/></td></tr>}</>;
}

export function ModelConfigPage() {
  const { store, update } = useDemo();
  const [kind, setKind] = useState<'chat' | 'embedding'>('chat');
  const [editing, setEditing] = useState<Model | 'new' | null>(null);
  const model = editing && editing !== 'new' ? editing : undefined;
  const visible = store.models.filter(m => (m.kind ?? 'chat') === kind);
  return <section className="config-page"><ConfigHeader title="模型服务" subtitle="登记对话模型与嵌入模型；连接测试未接入，默认选项不改变后端识别引擎。"><button className="primary-button" onClick={() => setEditing('new')}><Plus size={15}/>添加{kind === 'chat' ? '对话' : '嵌入'}模型</button></ConfigHeader>
    <div className="config-model-tabs" role="tablist" aria-label="模型类型"><button role="tab" aria-selected={kind === 'chat'} onClick={() => setKind('chat')}>对话模型</button><button role="tab" aria-selected={kind === 'embedding'} onClick={() => setKind('embedding')}>嵌入模型</button></div>
    <div className="config-model-list">{visible.map(m => <article className={`config-model-card ${m.isDefault ? 'default' : ''}`} key={m.id}><span className="integration-icon"><Bot size={24}/></span><div className="config-model-info"><h2>{m.name}{m.isDefault && <Status active>默认</Status>}</h2><p>{m.provider}<span><Link2 size={12}/>{m.endpoint || '未填写接口地址'}</span></p></div><div className="config-row-actions">{!m.isDefault && <button className="config-default-button" onClick={() => update(s => ({ ...s, models: s.models.map(x => (x.kind ?? 'chat') === kind ? { ...x, isDefault: x.id === m.id } : x) }))}>设为默认</button>}<button className="secondary-button" onClick={() => update(s => s, '模型连接测试尚未接入；此模型配置不改变后端识别引擎。')}><Check size={13}/>测试连接</button><button aria-label={`编辑${m.name}`} onClick={() => setEditing(m)}><Pencil size={16}/></button><button className="danger" aria-label={`删除${m.name}`} onClick={() => { if (window.confirm(`删除模型“${m.name}”？`)) update(s => { const remaining = s.models.filter(x => x.id !== m.id); const replacement = remaining.find(x => (x.kind ?? 'chat') === kind)?.id; return { ...s, models: remaining.map(x => m.isDefault && (x.kind ?? 'chat') === kind ? { ...x, isDefault: x.id === replacement } : x), agents: s.agents.map(a => a.modelId === m.id ? { ...a, modelId: '' } : a) }; }); }}><Trash2 size={16}/></button></div></article>)}</div>{!visible.length && <Empty text={`暂无${kind === 'chat' ? '对话' : '嵌入'}模型`}/>}
    {editing && <ModelConfigDialog model={model} kind={kind} onClose={() => setEditing(null)} onSave={next => {
      uniqueName(store.models.filter(m => m.endpoint === next.endpoint && m.provider.toLowerCase() === next.provider && (m.kind ?? 'chat') === kind), next.id, next.name);
      const saved = { ...next, isDefault: model?.isDefault ?? !visible.length };
      update(s => ({ ...s, models: model ? s.models.map(m => m.id === next.id ? saved : m) : [...s.models, saved] }));
    }}/>}
  </section>;
}
