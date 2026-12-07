import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'vite';

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
const { initialDemoStore, restoreDemoStore, demoStorageKey, attachExecution, seedDemoBindings, sourceRelations } = await server.ssrLoadModule('/src/demoStore.ts');
const { companyPresetTemplates } = await server.ssrLoadModule('/src/companyPresets.ts');
const { createConversation, conversationInput, appendConversationTurn, restoreConversationStore } = await server.ssrLoadModule('/src/conversations.ts');
const { createContext, matchCandidates } = await server.ssrLoadModule('/src/matcher.ts');
const { demoSolutionAnswer, requestBoundSolutionAnswers, requestManualSolutionAnswer, requestSolutionFollowUpAnswer } = await server.ssrLoadModule('/src/solutionExecution.ts');
const { updateCandidateCombination, createCandidateCombination, restoreCompanyCatalog, restoreCatalog } = await server.ssrLoadModule('/src/catalog.ts');

// Explicit transport fixture for legacy presentation assertions; no production fallback.
const { demoSolutionAnswer: fixtureAnswer } = await server.ssrLoadModule('/src/solutionExecution.ts');
globalThis.fetch = async (_url, options) => {
  const { input, handler_id } = JSON.parse(options.body);
  const match = { id: input.intent_id, name: input.intent_name, business: input.business, execution: input.resources };
  return new Response(JSON.stringify({ status: 'succeeded', answer: fixtureAnswer({ id: handler_id, config: { method: handler_id } }, match, { query: input.query, testOptions: input.options }) }), { headers: { 'Content-Type': 'application/json' } });
};

await server.close();
const role = companyPresetTemplates('manufacturing-demo')[0];
const sql = { id: 'txt-2-sql', name: 'SQL 查询', config: { method: 'txt-2-sql', testCount: 3 } };
const rag = { id: 'rag', name: '资料解答', config: { method: 'rag', testCount: 3 } };
function run(store, query = role.query) {
  const c = createConversation(role, true); c.input.query = query;
  const input = conversationInput(c);
  return { context: createContext(input, role), query, enabledCount: role.candidates.length, matches: attachExecution(matchCandidates(input, role.candidates), store), solutionStates: [sql, rag].map(s => ({ ...s, enabled: true })) };
}

test('manual SQL uses chosen agent, model and source without changing bindings or previous answers', async () => {
  const store = initialDemoStore('manufacturing-demo');
  const source = { ...structuredClone(store.sources[0]), id: 'manual-source', name: '手动选择的数据库', enabled: true };
  const model = { ...store.models.find(item => item.kind !== 'embedding'), id: 'manual-model', name: '手动选择的模型' };
  const agent = { ...structuredClone(store.agents.find(item => item.status === 'published')), id: 'manual-agent', name: '手动选择的智能体', sourceId: source.id, modelId: model.id };
  store.sources.push(source); store.models.push(model); store.agents.push(agent);
  const result = run(store);
  result.solutionStates.forEach(state => { state.enabled = false; });
  const before = structuredClone(result);
  const answer = await requestManualSolutionAnswer(sql, result.matches[0], result, store, { agentId: agent.id, modelId: model.id }, new AbortController().signal);
  assert.equal(answer.execution.agentName, agent.name);
  assert.equal(answer.execution.modelName, model.name);
  assert.equal(answer.execution.solutionSources[sql.id].name, source.name);
  assert.equal(answer.agentId, agent.id); assert.equal(answer.modelId, model.id);
  assert.match(answer.answer, /合格率：98%/);
  assert.deepEqual(result, before);
  const conversation = appendConversationTurn(createConversation(role, true), result);
  conversation.turns[0].solutionAnswers = [answer];
  agent.name = '后来修改的名称'; model.name = '后来修改的模型'; source.name = '后来修改的数据源';
  const restored = restoreConversationStore(JSON.stringify({ activeId: conversation.id, conversations: [conversation] }), [role]);
  assert.deepEqual(restored.conversations[0].turns[0].solutionAnswers, [answer]);
  assert.equal(answer.execution.agentName, '手动选择的智能体');
});

test('manual SQL rejects unavailable agents and embedding models; other methods need no SQL selections', async () => {
  const store = initialDemoStore('manufacturing-demo');
  const result = run(store);
  const agent = store.agents.find(item => item.status === 'published');
  const model = store.models.find(item => item.kind !== 'embedding');
  const signal = new AbortController().signal;
  await assert.rejects(requestManualSolutionAnswer(sql, result.matches[0], result, store, { agentId: 'missing', modelId: model.id }, signal), /智能体/);
  store.models.push({ ...model, id: 'embedding-only', kind: 'embedding' });
  await assert.rejects(requestManualSolutionAnswer(sql, result.matches[0], result, store, { agentId: agent.id, modelId: 'embedding-only' }, signal), /模型/);
  const answer = await requestManualSolutionAnswer(rag, result.matches[0], result, store, { agentId: '', modelId: '' }, signal);
  assert.equal(answer.method, 'rag'); assert.ok(answer.answer); assert.equal(answer.execution, undefined);
});

test('company resources preserve edits and deletions without sharing state', () => {
  const a = initialDemoStore('manufacturing-demo');
  const b = initialDemoStore('galaxy-tech');
  a.agents[0].name = '我的质检助手'; a.terms = []; a.models = [];
  assert.equal(b.agents[0].name, '产品与技术分析助手');
  assert.notEqual(demoStorageKey('manufacturing-demo'), demoStorageKey('galaxy-tech'));
  const restored = restoreDemoStore(JSON.stringify(a), 'manufacturing-demo');
  assert.equal(restored.agents[0].name, '我的质检助手');
  assert.deepEqual(restored.models, []); assert.deepEqual(restored.terms, []);
  const damaged = structuredClone(a); damaged.sources[0].tables[0].columns = [{ name: 42 }];
  assert.equal(restoreDemoStore(JSON.stringify(damaged), 'manufacturing-demo').sources.some(s => s.id === 'demo-source'), false);
  assert.equal(restoreDemoStore('{broken', 'manufacturing-demo').agents.length, 5);
});

test('configuration metadata restores with edits and explicit relationship removal', () => {
  const store = initialDemoStore('manufacturing-demo');
  Object.assign(store.agents[0].prompts[0], { description: '说明', promptType: '报表生成', displayOrder: 2 });
  store.terms[0].vectorState = 'synced'; store.terms[0].createdAt = 1791763200000;
  store.sources[0].relations = sourceRelations(store.sources[0]);
  const restored = restoreDemoStore(JSON.stringify(store), 'manufacturing-demo');
  assert.deepEqual(restored, store);
  assert.equal(sourceRelations(restored.sources[0]).length, 73);
  store.sources[0].relations = [];
  assert.deepEqual(sourceRelations(restoreDemoStore(JSON.stringify(store), 'manufacturing-demo').sources[0]), []);
  store.sources[0].relations = [{ id: 'broken', fromTable: 'missing' }];
  store.agents[0].prompts[0].promptType = 42;
  store.terms[0].vectorState = { invalid: true };
  const repaired = restoreDemoStore(JSON.stringify(store), 'manufacturing-demo');
  assert.equal(repaired.sources.length, 7);
  assert.deepEqual(sourceRelations(repaired.sources[0]), []);
  assert.equal(repaired.agents[0].prompts[0].promptType, undefined);
  assert.equal(repaired.terms[0].vectorState, undefined);
  assert.equal(initialDemoStore('galaxy-tech').terms[0].vectorState, undefined);
});

test('embedding models persist separately and cannot be used for chat execution', () => {
  const store = initialDemoStore('manufacturing-demo');
  store.models.push({ ...store.models[0], id: 'embedding', kind: 'embedding', name: '演示嵌入模型', isDefault: true });
  const restored = restoreDemoStore(JSON.stringify(store), 'manufacturing-demo');
  assert.equal(restored.models.find(m => m.id === 'embedding').kind, 'embedding');
  const result = run(restored);
  assert.equal(result.matches[0].execution.modelName, 'deepseek-flash');
  assert.equal(attachExecution(result.matches, restored, { modelId: 'embedding' })[0].execution.modelName, undefined);
});

test('migration only fills missing preset bindings and preserves explicit choices', () => {
  const old = structuredClone(role); delete old.candidates[0].agentId; delete old.candidates[0].solutionIds;
  old.candidates[1].agentId = ''; old.candidates[1].solutionIds = [];
  old.candidates.push({ ...old.candidates[0], id: 'custom-candidate-1', agentId: undefined, solutionIds: undefined });
  const migrated = seedDemoBindings([old])[0];
  assert.equal(migrated.candidates[0].agentId, 'demo-analyst');
  assert.deepEqual(migrated.candidates[0].solutionIds, ['txt-2-sql']);
  assert.equal(migrated.candidates[1].agentId, ''); assert.deepEqual(migrated.candidates[1].solutionIds, []);
  assert.equal(migrated.candidates.at(-1).agentId, undefined);
  assert.deepEqual(seedDemoBindings([migrated]), [migrated]);
  assert.equal(old.candidates[0].agentId, undefined);
});

test('agent binding can be cleared and survives catalog serialization', () => {
  const candidate = role.candidates[0];
  const updated = updateCandidateCombination(candidate, { ...candidate, intentDefinition: candidate.description, keywords: candidate.keywords.join('、'), examples: '', requiredInfo: '', agentId: '' }, role);
  assert.equal(JSON.parse(JSON.stringify(updated)).agentId, '');
});

test('SQL agent and model selections survive create, edit, catalog and conversation restoration', () => {
  const store = initialDemoStore('manufacturing-demo');
  const agent = store.agents.find(item => item.status === 'published');
  const model = { ...store.models[0], id: 'intent-model', name: '意图指定模型' };
  store.models.push(model);
  const draft = { business: '演示业务', name: '查询记录', description: '', intentDefinition: '查询业务记录', keywords: '查询、记录', examples: '', requiredInfo: '', solutionIds: [sql.id], agentId: agent.id, modelId: model.id };
  const candidate = createCandidateCombination(draft, role);
  const updated = updateCandidateCombination(candidate, { ...draft, name: '查询最新记录' }, role);
  const savedRole = { ...role, candidates: [updated] };
  const restored = restoreCompanyCatalog(JSON.stringify([savedRole]))[0];
  assert.equal(restored.candidates[0].agentId, agent.id);
  assert.equal(restored.candidates[0].modelId, model.id);
  const conversation = createConversation(restored, true);
  conversation.input.query = '查询最新记录';
  const input = conversationInput(conversation);
  const matches = attachExecution(matchCandidates(input, restored.candidates), store);
  assert.equal(matches[0].execution.agentName, agent.name);
  assert.equal(matches[0].execution.modelName, model.name);
  const result = { context: createContext(input, restored), query: input.query, enabledCount: 1, matches };
  const next = appendConversationTurn(conversation, result);
  const history = restoreConversationStore(JSON.stringify({ activeId: next.id, conversations: [next] }), [restored]);
  assert.equal(history.conversations[0].turns[0].result.matches[0].modelId, model.id);
  const cleared = updateCandidateCombination(updated, { ...draft, modelId: '' }, savedRole);
  assert.equal(cleared.modelId, '');
  assert.equal(attachExecution([{ ...matches[0], ...cleared }], store)[0].execution.modelName, store.models.find(m => m.id === agent.modelId).name);
  assert.deepEqual(restoreCompanyCatalog(JSON.stringify([{ ...savedRole, candidates: [{ ...updated, modelId: 42 }] }])), []);
});

test('intent SQL model overrides agent default, test resources override intent, and unavailable models are not substituted', () => {
  const store = initialDemoStore('manufacturing-demo');
  store.models.push({ ...store.models[0], id: 'intent-model', name: '意图模型' }, { ...store.models[0], id: 'test-model', name: '会话模型' }, { ...store.models[0], id: 'embedding-model', kind: 'embedding' });
  const original = run(store).matches[0];
  const match = { ...original, modelId: 'intent-model' };
  assert.equal(attachExecution([match], store)[0].execution.modelName, '意图模型');
  assert.equal(attachExecution([match], store, { modelId: 'test-model' })[0].execution.modelName, '会话模型');
  assert.equal(attachExecution([{ ...match, modelId: 'deleted-model' }], store)[0].execution.modelName, undefined);
  assert.equal(attachExecution([{ ...match, modelId: 'embedding-model' }], store)[0].execution.modelName, undefined);
  assert.equal(attachExecution([original], store)[0].execution.modelName, 'deepseek-flash');
  assert.equal(store.agents[0].modelId, 'demo-model');
});

test('execution snapshots retain original assistant and resources in restored conversations', () => {
  const store = initialDemoStore('manufacturing-demo'); const result = run(store);
  assert.equal(result.matches[0].execution.agentName, '示例工厂质检-正式');
  assert.equal(result.matches[0].execution.solutionSources['txt-2-sql'].name, '示例工厂质检-0922测试账号');
  store.agents[0].name = '后来改名的助手'; store.sources[0].name = '后来改名的数据库';
  store.sources[0].tables.find(t => t.name === 'final_inspection_record').selected = false;
  assert.equal(result.matches[0].execution.agentName, '示例工厂质检-正式');
  assert.ok(result.matches[0].execution.solutionSources['txt-2-sql'].tableNames.includes('final_inspection_record'));
  const conversation = appendConversationTurn(createConversation(role, true), result);
  const restored = restoreConversationStore(JSON.stringify({ activeId: conversation.id, conversations: [conversation] }), [role]);
  assert.equal(restored.conversations[0].turns[0].result.matches[0].execution.agentName, '示例工厂质检-正式');
  const broken = structuredClone(conversation); broken.turns[0].result.matches[0].execution.promptNames = null;
  assert.equal(restoreConversationStore(JSON.stringify({ activeId: broken.id, conversations: [broken] }), [role]).conversations[0].turns.length, 0);
});

test('conversation resource choices affect new execution without changing company bindings or history', () => {
  const store = initialDemoStore('manufacturing-demo');
  store.models.push({ ...store.models[0], id: 'alternate-model', name: '测试模型 B' });
  store.sources.push({ ...structuredClone(store.sources[0]), id: 'alternate-source', name: '测试库 B' });
  store.sources.at(-1).tables.forEach(t => { t.selected = t.name === 'final_inspection_record'; });
  const previous = run(store);
  const resources = { sourceId: 'alternate-source', modelId: 'alternate-model' };
  const matches = attachExecution(previous.matches, store, resources);
  assert.equal(matches[0].execution.modelName, '测试模型 B');
  assert.equal(matches[0].execution.solutionSources['txt-2-sql'].name, '测试库 B');
  assert.deepEqual(matches[0].execution.solutionSources['txt-2-sql'].tableNames, ['final_inspection_record']);
  assert.equal(previous.matches[0].execution.modelName, 'deepseek-flash');
  assert.equal(store.solutionSources['txt-2-sql'], 'demo-source');
  assert.equal(store.agents[0].modelId, 'demo-model');
  const conversation = createConversation(role, true);
  conversation.testResources = resources;
  const restored = restoreConversationStore(JSON.stringify({ activeId: conversation.id, conversations: [conversation] }), [role]);
  assert.deepEqual(restored.conversations[0].testResources, resources);
  conversation.testResources = { sourceId: 42, modelId: 'alternate-model', extra: 'ignored' };
  const repaired = restoreConversationStore(JSON.stringify({ activeId: conversation.id, conversations: [conversation] }), [role]);
  assert.deepEqual(repaired.conversations[0].testResources, { modelId: 'alternate-model' });
  assert.equal(createConversation(role).testResources, undefined);
});

test('quality demo answers respect selected tables and disabled connections', async () => {
  const store = initialDemoStore('manufacturing-demo'); const result = run(store);
  const answers = await requestBoundSolutionAnswers(result, [sql, rag], new AbortController().signal);
  assert.ok(answers.some(a => a.answer.includes('合格率：98%')));
  store.sources[0].tables.find(t => t.name === 'final_inspection_record').selected = false;
  const blocked = run(store);
  assert.match(demoSolutionAnswer(sql, blocked.matches[0], blocked), /选择该表/);
  store.sources[0].enabled = false;
  const disabled = run(store);
  assert.match(demoSolutionAnswer(sql, disabled.matches[0], disabled), /尚未选择可用的数据连接/);
  store.agents[0].status = 'draft';
  assert.equal(run(store).matches[0].execution.agentName, '助手未发布或已删除');
});

test('business term edits affect new demo answers while old answers keep their context', () => {
  const store = initialDemoStore('manufacturing-demo');
  const result = run(store, '查询合格率和流通率是什么意思？');
  const match = result.matches[0];
  const term = store.terms.find(t => t.agentId === 'demo-analyst' && t.name === '流通率');
  assert.ok(demoSolutionAnswer(rag, match, result).includes(term.description));
  term.description = '新的演示口径';
  assert.doesNotMatch(demoSolutionAnswer(rag, match, result), /新的演示口径/);
  const next = run(store, '查询合格率和流通率是什么意思？');
  assert.match(demoSolutionAnswer(rag, next.matches[0], next), /新的演示口径/);
});

test('single method bindings survive create, replace, reload and clearing without stale endpoints', () => {
  const draft = { business: '演示业务', name: '查询记录', description: '', intentDefinition: '查询业务记录', keywords: '记录、查询', examples: '', requiredInfo: '', solutionIds: ['txt-2-sql', 'rag'], solutionEndpoints: { 'txt-2-sql': 'sql-demo', rag: 'rag-demo' } };
  const candidate = createCandidateCombination(draft, role);
  assert.deepEqual(candidate.solutionIds, ['txt-2-sql']);
  assert.deepEqual(candidate.solutionEndpoints, { 'txt-2-sql': 'sql-demo' });
  const updated = updateCandidateCombination(candidate, { ...draft, solutionIds: ['rag'] }, role);
  assert.deepEqual(updated.solutionIds, ['rag']);
  assert.deepEqual(updated.solutionEndpoints, { rag: 'rag-demo' });
  const unbound = updateCandidateCombination(updated, { ...draft, solutionIds: [] }, role);
  assert.deepEqual(unbound.solutionIds, []); assert.deepEqual(unbound.solutionEndpoints, {});
  const legacy = { ...candidate, solutionIds: ['txt-2-sql', 'rag'], solutionEndpoints: draft.solutionEndpoints };
  const raw = JSON.stringify([{ ...role, candidates: [legacy] }]);
  for (const restore of [restoreCompanyCatalog, restoreCatalog]) {
    const restored = restore(raw).find(r => r.id === role.id);
    // Company presets use a distinct catalog; generic catalogs merge only known/custom roles.
    if (restore === restoreCompanyCatalog) {
      assert.deepEqual(restored.candidates[0].solutionIds, ['txt-2-sql']);
      assert.deepEqual(restored.candidates[0].solutionEndpoints, { 'txt-2-sql': 'sql-demo' });
    }
  }
  const custom = { ...role, id: 'custom-role-single-binding', candidates: [legacy] };
  assert.deepEqual(restoreCatalog(JSON.stringify([custom])).find(r => r.id === custom.id).candidates[0].solutionIds, ['txt-2-sql']);
});

test('equally matched intents sharing a method wait for confirmation instead of executing twice', async () => {
  const result = run(initialDemoStore('manufacturing-demo'));
  const match = result.matches[0];
  result.matches = [match, { ...match, id: 'other-intent', name: '另一查询意图', solutionIds: ['txt-2-sql'] }];
  const answers = await requestBoundSolutionAnswers(result, [sql], new AbortController().signal);
  assert.deepEqual(answers, []);
  for (const selected of result.matches) {
    const confirmed = await requestBoundSolutionAnswers({ ...result, matches: [selected] }, [sql], new AbortController().signal);
    assert.equal(confirmed.length, 1);
    assert.equal(confirmed[0].matchId, selected.id);
  }
});

test('Jiangyin imports project one settings with assistant-specific knowledge and full QC metadata', () => {
  const store = initialDemoStore('manufacturing-demo');
  assert.equal(store.agents.length, 5);
  assert.equal(store.models.filter(m => m.kind === 'chat').length, 9);
  assert.equal(store.models.filter(m => m.kind === 'embedding').length, 1);
  assert.equal(store.models.find(m => m.kind === 'chat' && m.isDefault).name, 'deepseek-flash');
  assert.equal(store.sources.length, 7);
  const source = store.sources.find(s => s.id === store.agents[0].sourceId);
  assert.equal(source.database, 'demo_quality');
  assert.equal(source.port, '3307');
  assert.equal(source.tables.filter(t => t.selected).length, 45);
  assert.equal(sourceRelations(source).length, 73);
  assert.ok(source.tables.every(t => t.columns.length && t.columns.every(c => typeof c.nullable === 'boolean')));
  assert.equal(store.agents[0].prompts.length, 2);
  assert.equal(store.agents[0].prompts.find(p => p.name === '报表生成').priority, 100);
  assert.equal(store.terms.filter(t => t.agentId === 'demo-analyst').length, 8);
  assert.equal(run(store).matches[0].execution.businessTerms.length, 8);
  const advisor = attachExecution([{ ...role.candidates[3] }], store)[0];
  assert.equal(store.terms.filter(t => t.agentId === 'demo-advisor').length, 9);
  assert.equal(advisor.execution.businessTerms.length, 8);
  assert.equal(restoreDemoStore(JSON.stringify(store), 'manufacturing-demo').sources[0].relations.length, 73);
  assert.ok(!JSON.stringify(store).includes('apiKey'));
  assert.ok(!JSON.stringify(store).includes('password'));
});

test('existing Jiangyin configuration aligns once, preserves custom additions and later deletions', () => {
  const old = initialDemoStore('galaxy-tech');
  old.agents[0].prompts.push({ id: 'my-prompt', name: '我的规则', content: '保留这条规则', enabled: true, priority: 2 });
  old.agents.push({ ...old.agents[0], id: 'my-agent', name: '我的助手' });
  old.models.push({ ...old.models[0], id: 'my-model', name: '我的模型', isDefault: false });
  old.sources.push({ ...old.sources[0], id: 'my-source', name: '我的数据库' });
  old.terms = [{ id: 'term-pass', name: '合格率', description: '旧演示口径', synonyms: '', enabled: true }, { id: 'my-term', name: '自定义名词', description: '保留', synonyms: '', enabled: true }];
  const aligned = restoreDemoStore(JSON.stringify(old), 'manufacturing-demo');
  assert.equal(aligned.agents[0].name, '示例工厂质检-正式');
  assert.equal(aligned.agents[0].sourceId, 'demo-source');
  assert.equal(aligned.agents[0].modelId, 'demo-model');
  assert.equal(aligned.sources[0].database, 'demo_quality');
  assert.equal(aligned.agents[0].prompts.find(p => p.id === 'my-prompt').content, '保留这条规则');
  assert.ok(aligned.agents.some(a => a.id === 'my-agent'));
  assert.ok(aligned.models.some(m => m.id === 'my-model'));
  assert.ok(aligned.sources.some(s => s.id === 'my-source'));
  assert.ok(aligned.terms.some(t => t.id === 'my-term'));
  assert.ok(!aligned.terms.some(t => t.id === 'term-pass'));
  aligned.agents[0].name = '后来编辑'; aligned.agents[0].prompts = []; aligned.terms = [];
  aligned.models = aligned.models.filter(m => m.id !== 'project-one-model-11');
  assert.deepEqual(restoreDemoStore(JSON.stringify(aligned), 'manufacturing-demo'), aligned);
  assert.equal(restoreDemoStore(JSON.stringify(old), 'galaxy-tech').sources[0].database, 'galaxy_support_demo');
});

test('aligned quality queries require their own selected tables while old execution snapshots remain usable', () => {
  const store = initialDemoStore('manufacturing-demo');
  for (const [query, tableName] of [['查看产品检验结果', 'final_inspection_record'], ['查看产品合格率', 'paint_product_shift_stats'], ['查看产品缺陷数量', 'paint_defect_detail']]) {
    const result = run(store, query);
    assert.match(demoSolutionAnswer(sql, result.matches[0], result), /固定样例/);
    const table = store.sources[0].tables.find(t => t.name === tableName);
    table.selected = false;
    const blocked = run(store, query);
    assert.ok(demoSolutionAnswer(sql, blocked.matches[0], blocked).includes(`“${tableName}”`));
    table.selected = true;
  }
  const result = run(store);
  result.matches[0].execution.solutionSources['txt-2-sql'] = { name: '旧数据库', tables: ['批次检验报告'] };
  assert.match(demoSolutionAnswer(sql, result.matches[0], result), /合格率：98%/);
  const conversation = appendConversationTurn(createConversation(role, true), result);
  assert.equal(restoreConversationStore(JSON.stringify({ activeId: conversation.id, conversations: [conversation] }), [role]).conversations[0].turns.length, 1);
});

test('SQL-only mode restricts automatic methods and saves option and feedback snapshots per conversation', async () => {
  const result = run(initialDemoStore('manufacturing-demo'));
  result.testOptions = { nl2sqlOnly: true, thinkingEnabled: true };
  result.matches = [result.matches[0], { ...result.matches[0], id: 'rag-intent', score: result.matches[0].score / 10, solutionIds: ['rag'] }];
  const answers = await requestBoundSolutionAnswers(result, [sql, rag], new AbortController().signal);
  assert.equal(answers.length, 1);
  assert.match(answers[0].answer, /SELECT \*/);
  assert.match(answers[0].answer, /未执行查询/);
  assert.doesNotMatch(answers[0].answer, /合格率：98%/);
  const conversation = appendConversationTurn(createConversation(role, true), result);
  conversation.testResources = { sourceId: 'demo-source', nl2sqlOnly: true, thinkingEnabled: true };
  conversation.turns[0].feedback = { rating: 'unhelpful', comment: '补充筛选条件' };
  const next = createConversation(role, true);
  const restored = restoreConversationStore(JSON.stringify({ activeId: conversation.id, conversations: [conversation, next] }), [role]);
  assert.deepEqual(restored.conversations[0].testResources, conversation.testResources);
  assert.deepEqual(restored.conversations[0].turns[0].feedback, conversation.turns[0].feedback);
  assert.equal(restored.conversations[1].testResources, undefined);
  conversation.testResources.nl2sqlOnly = false;
  assert.equal(conversation.turns[0].result.testOptions.nl2sqlOnly, true);
  conversation.testResources.thinkingEnabled = 'bad';
  const repaired = restoreConversationStore(JSON.stringify({ activeId: conversation.id, conversations: [conversation] }), [role]);
  assert.equal(repaired.conversations[0].testResources.thinkingEnabled, undefined);
});

test('needs-human follow-up sends only the user clarification in the current conversation', async () => {
  const originalFetch = globalThis.fetch;
  const sent = [];
  try {
    globalThis.fetch = async (_url, options) => {
      sent.push(JSON.parse(options.body));
      return { ok: true, json: async () => ({ id: 'follow-up-task', status: 'succeeded', answer: '真实查询结果', external_request_id: 'follow-up-external' }) };
    };
    const solution = { id: 'txt-2-sql', name: 'txt 2 sql', config: { method: 'txt-2-sql' } };
    const match = { id: 'intent', name: '查询批次检验结果', business: '检验结果' };
    const result = { query: '原始查询', matches: [match], testOptions: {}, context: { query: '原始查询' } };
    const answer = await requestSolutionFollowUpAnswer(solution, match, result, '补充日期为2026年6月1日', new AbortController().signal, 'manufacturing-demo', 'external-task');
    assert.equal(answer.status, 'succeeded');
    assert.equal(answer.answer, '真实查询结果');
    assert.equal(sent[0].company_id, 'manufacturing-demo');
    assert.equal(sent[0].solution_id, 'txt-2-sql');
    assert.equal(sent[0].input.query, '补充日期为2026年6月1日');
    assert.equal(sent[0].input.follow_up_of, 'external-task');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
