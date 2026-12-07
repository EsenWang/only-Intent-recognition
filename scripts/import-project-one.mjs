import { readFile, writeFile } from 'node:fs/promises';
import ts from 'typescript';

// Only evaluate data literals; never run the reference application's JavaScript.
function literal(node) {
  if (ts.isObjectLiteralExpression(node)) return Object.fromEntries(node.properties.map(p => {
    if (!ts.isPropertyAssignment(p)) throw new Error('Unsupported snapshot property');
    return [p.name.text, literal(p.initializer)];
  }));
  if (ts.isArrayLiteralExpression(node)) return node.elements.map(literal);
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isNumericLiteral(node)) return ts.isNumericLiteral(node) ? Number(node.text) : node.text;
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (node.kind === ts.SyntaxKind.NullKeyword) return null;
  if (ts.isPrefixUnaryExpression(node)) {
    const value = literal(node.operand);
    if (node.operator === ts.SyntaxKind.ExclamationToken) return !value;
    if (node.operator === ts.SyntaxKind.MinusToken && typeof value === 'number') return -value;
  }
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.expression.getText() === 'JSON' && node.expression.name.text === 'parse' && node.arguments.length === 1 && ts.isStringLiteral(node.arguments[0])) return JSON.parse(node.arguments[0].text);
  throw new Error(`Unsupported snapshot expression: ${ts.SyntaxKind[node.kind]}`);
}

const referenceRoot = process.argv.slice(2).find(arg => !arg.startsWith('--')) || './reference-admin';
const source = await readFile(`${referenceRoot}/_nuxt/C-3edTve.js`, 'utf8');
const ast = ts.createSourceFile('snapshot.js', source, ts.ScriptTarget.ESNext, true, ts.ScriptKind.JS);
let data;
function visit(node) {
  if (ts.isVariableDeclaration(node) && node.name.getText() === 'N0' && ts.isObjectLiteralExpression(node.initializer)) data = Object.fromEntries(node.initializer.properties.filter(p => ts.isPropertyAssignment(p) && !/sessions|semantic-model|agent-knowledge|preset-questions/.test(p.name.text)).map(p => [p.name.text, literal(p.initializer)]));
  else ts.forEachChild(node, visit);
}
visit(ast);
if (!data?.['/api/agent/list']) throw new Error('Reference snapshot not found');

if (process.argv.includes('--summary')) {
  const body = path => data[path]?.data ?? data[path];
  console.log('paths', Object.keys(data).filter(p => /agent\/(13|12|10|9|8)|model-config/.test(p) && !/prompt-config/.test(p)));
  for (const agent of body('/api/agent/list')) {
    const id = agent.id;
    console.log('agent', JSON.stringify(body(`/api/agent/${id}`), (key, value) => /prompt|avatar|apikey|password/i.test(key) ? undefined : value));
    console.log('active', id, JSON.stringify(body(`/api/agent/${id}/datasources/active`), (key, value) => /datasource|selectTables/i.test(key) ? undefined : value));
    const meta = body(`/api/agent/${id}/datasources/metadata`);
    console.log('metadata', id, meta?.datasourceId, meta?.tables?.length, meta?.relations?.length);
    const terms = body(`/api/business-knowledge?agentId=${id}`);
    console.log('terms', id, terms?.map(t => ({id:t.id,name:t.businessTerm})));
    for (const type of ['report-generator','planner','sql-generator','general-chat']) console.log('prompts', id, type, body(`/api/prompt-config/list-by-type/${type}?agentId=${id}`)?.map(p => ({id:p.id,name:p.name,chars:(p.optimizationPrompt || p.systemPrompt || '').length})));
  }
  console.log('source', JSON.stringify(body('/api/datasource')[0], (key, value) => /password/i.test(key) ? undefined : value));
  console.log('table', JSON.stringify(body('/api/agent/13/datasources/metadata')?.tables?.[0]));
} else if (process.argv.includes('--inspect')) {
  const inspect = path => {
    const value = data[path];
    console.log(path, JSON.stringify(value, (key, value) => /apikey|password|avatar/i.test(key) ? undefined : value).slice(0, 7000));
  };
  for (const path of ['/api/agent/list','/api/agent/13','/api/model-config/list','/api/datasource','/api/agent/13/datasources/active','/api/agent/13/datasources','/api/business-knowledge?agentId=13']) inspect(path);
  for (const type of ['report-generator','planner','sql-generator','general-chat']) {
    const prompts = data[`/api/prompt-config/list-by-type/${type}?agentId=13`];
    console.log(type, JSON.stringify(prompts));
  }
  for (const path of ['/api/agent/13/datasources/metadata','/api/datasource/11/tables','/api/datasource/11/logical-relations']) {
    const value = data[path];
    console.log(path, 'keys', Object.keys(value ?? {}));
    const body = value?.data ?? value;
    console.log('body keys', Object.keys(body ?? {}));
    console.log('first', (JSON.stringify(Array.isArray(body) ? body[0] : { table: body?.tables?.[0], relation: body?.relations?.[0], foreignKey: body?.foreignKeys?.[0] }) ?? '').slice(0, 5500));
  }
} else {
  const body = path => data[path]?.data ?? data[path];
  const agentId = id => id === 13 ? 'demo-analyst' : id === 8 ? 'demo-advisor' : `project-one-agent-${id}`;
  const sourceId = id => id === 11 ? 'demo-source' : `project-one-source-${id}`;
  const modelId = id => id === 6 ? 'demo-model' : `project-one-model-${id}`;
  const date = value => value ? Date.parse(value.replace(' ', 'T') + '+08:00') : undefined;
  const agents = body('/api/agent/list');
  const types = { 'report-generator': '报表生成', planner: '查询规划', 'sql-generator': 'SQL 生成', 'general-chat': '通用对话' };
  const fixture = {
    projectOneVersion: 1,
    solutionSources: { 'txt-2-sql': 'demo-source' },
    agents: agents.map(a => {
      const detail = body(`/api/agent/${a.id}`);
      const active = body(`/api/agent/${a.id}/datasources/active`);
      return { id: agentId(a.id), referenceId: a.id, name: a.name, description: a.description || '', category: a.category || '', tags: a.tags || '', status: a.status, modelId: 'demo-model', sourceId: active?.datasourceId ? sourceId(active.datasourceId) : '', basePrompt: detail.prompt || '', createdAt: date(a.createTime), prompts: Object.entries(types).flatMap(([type, label]) => (body(`/api/prompt-config/list-by-type/${type}?agentId=${a.id}`) ?? []).map(p => ({ id: p.id, name: p.name, description: p.description || '', content: p.optimizationPrompt || p.systemPrompt || '', enabled: p.enabled, priority: p.priority, displayOrder: p.displayOrder, promptType: label }))) };
    }),
    models: body('/api/model-config/list').map(m => ({ id: modelId(m.id), name: m.modelName, provider: m.provider, endpoint: m.baseUrl, temperature: m.temperature, maxTokens: m.maxTokens, isDefault: m.isActive, kind: m.modelType === 'EMBEDDING' ? 'embedding' : 'chat', protocol: m.chatApiProtocol, thinkingEnabled: m.thinkingEnabled, reasoningEffort: m.reasoningEffort })),
    sources: body('/api/datasource').map(s => {
      const a = agents.find(a => body(`/api/agent/${a.id}/datasources/active`)?.datasourceId === s.id);
      const meta = a && body(`/api/agent/${a.id}/datasources/metadata`);
      const selected = a ? body(`/api/agent/${a.id}/datasources/active`)?.selectTables ?? [] : [];
      const tables = new Map((body(`/api/datasource/${s.id}/tables`) ?? []).map(name => [name, { name, label: name, selected: selected.includes(name), columns: [] }]));
      for (const t of meta?.tables ?? []) tables.set(t.tableName, { name: t.tableName, label: t.displayName || t.tableComment || t.tableName, selected: selected.includes(t.tableName), columns: t.columns.map(c => ({ name: c.columnName, label: c.displayName || c.columnComment || c.columnName, type: c.dataType, key: c.primaryKey, nullable: c.nullable, sample: '' })) });
      return { id: sourceId(s.id), name: s.name, type: s.type === 'mysql' ? 'MySQL' : s.type, host: s.host, port: String(s.port), database: s.databaseName, username: s.username, enabled: s.status === 'active', tested: s.testStatus === 'success', description: s.description || '', tables: [...tables.values()], relations: (meta?.relations ?? []).map((r, i) => ({ id: `project-one-relation-${s.id}-${i}`, fromTable: r.sourceTable, fromColumn: r.sourceColumn, toTable: r.targetTable, toColumn: r.targetColumn, cardinality: r.cardinality || '—', description: r.description || '', type: r.relationType === 'PHYSICAL' ? 'physical' : 'logical' })) };
    }),
    terms: agents.flatMap(a => (body(`/api/business-knowledge?agentId=${a.id}`) ?? []).map(t => ({ id: `project-one-term-${t.id}`, referenceId: t.id, agentId: agentId(a.id), name: t.businessTerm, description: t.description || '', synonyms: t.synonyms || '', enabled: t.isRecall, vectorState: t.embeddingStatus === 'COMPLETED' ? 'synced' : 'pending', createdAt: date(t.createdTime) }))),
  };
  await writeFile(new URL('../src/projectOneData.json', import.meta.url), JSON.stringify(fixture, null, 2) + '\n');
  console.log('Imported local Demo configuration:', fixture.agents.length, 'agents,', fixture.models.length, 'models,', fixture.sources.length, 'sources,', fixture.terms.length, 'terms');
  console.log('Active metadata:', fixture.sources[0].tables.length, 'tables,', fixture.sources[0].relations.length, 'relations');
}
