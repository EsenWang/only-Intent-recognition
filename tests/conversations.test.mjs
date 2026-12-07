import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'vite';

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
const { createConversation, appendConversationTurn, conversationInput, restoreConversationStore, enterRoleConversation } = await server.ssrLoadModule('/src/conversations.ts');
const { roles } = await server.ssrLoadModule('/src/data.ts');
const { createContext, matchCandidates } = await server.ssrLoadModule('/src/matcher.ts');
const { createRoleTemplate, createCandidateCombination, restoreCatalog, restoreCompanyCatalog, companyWorkspaceKey, updateRoleTemplate } = await server.ssrLoadModule('/src/catalog.ts');
const { companyPresetTemplates, loadCompanyCatalog } = await server.ssrLoadModule('/src/companyPresets.ts');
const { requestBoundSolutionAnswers } = await server.ssrLoadModule('/src/solutionExecution.ts');
const { companies, loadCompanies } = await server.ssrLoadModule('/src/AccessScreens.tsx');

// Explicit transport fixture for legacy presentation assertions; no production fallback.
const { demoSolutionAnswer: fixtureAnswer } = await server.ssrLoadModule('/src/solutionExecution.ts');
globalThis.fetch = async (_url, options) => {
  const { input, handler_id } = JSON.parse(options.body);
  const match = { id: input.intent_id, name: input.intent_name, business: input.business, execution: input.resources };
  return new Response(JSON.stringify({ status: 'succeeded', answer: fixtureAnswer({ id: handler_id, config: { method: handler_id } }, match, { query: input.query, testOptions: input.options }) }), { headers: { 'Content-Type': 'application/json' } });
};

await server.close();

test('Jiangyin company is seeded first without losing saved companies or reviving deletions', () => {
  const custom = { id: 'custom', name: '自建公司', industry: '制造业', description: '自己的说明', color: 'blue' };
  const previous = [...companies.slice(1), custom];
  const seeded = loadCompanies(JSON.stringify(previous), false);
  assert.equal(seeded[0].name, '示例制造企业');
  assert.equal(seeded[0].industry, '制造业');
  assert.deepEqual(seeded.slice(1), previous);
  assert.deepEqual(loadCompanies(JSON.stringify(seeded), false), seeded);
  assert.deepEqual(loadCompanies(JSON.stringify(previous), true), previous);
  assert.deepEqual(loadCompanies('[]', true), []);
  assert.equal(loadCompanies(null, false)[0].name, '示例制造企业');
});

test('Jiangyin quality inspection template restores and matches its sample question', () => {
  const templates = loadCompanyCatalog(null, 'manufacturing-demo', false);
  assert.equal(templates.length, 1);
  const [template] = templates;
  assert.equal(template.name, '质检查询');
  assert.equal(template.candidates.length, 4);
  assert.deepEqual(restoreCompanyCatalog(JSON.stringify(templates)), templates);
  const matches = matchCandidates(conversationInput(createConversation(template, true)), template.candidates);
  assert.equal(matches[0].name, '查询批次检验结果');
  assert.deepEqual(loadCompanyCatalog('[]', 'manufacturing-demo', true), []);
});

test('company presets contain complete, independent templates with usable sample queries', () => {
  const allIds = new Set();
  for (const companyId of ['galaxy-tech', 'voyage-commerce', '安心-finance', 'bright-people']) {
    const templates = companyPresetTemplates(companyId);
    assert.equal(templates.length, 3);
    assert.deepEqual(restoreCompanyCatalog(JSON.stringify(templates)), templates);
    for (const template of templates) {
      assert.equal(template.candidates.length, 4);
      assert.ok(template.sampleProfile && template.sampleSummary && template.history);
      assert.ok(!allIds.has(template.id));
      allIds.add(template.id);
      for (const candidate of template.candidates) {
        assert.ok(!allIds.has(candidate.id));
        allIds.add(candidate.id);
        assert.ok(candidate.intentDefinition && candidate.examples.length && candidate.requiredInfo.length);
      }
      const conversation = createConversation(template, true);
      const matches = matchCandidates(conversationInput(conversation), template.candidates);
      assert.ok(matches.length > 0 && matches[0].hits.length > 0, template.name);
    }
    templates[0].candidates.pop();
    assert.equal(companyPresetTemplates(companyId)[0].candidates.length, 4);
  }
  assert.equal(allIds.size, 60);
  assert.deepEqual(companyPresetTemplates('custom-company'), []);
});

test('one-time seeding preserves custom and edited data and respects later deletions', () => {
  const companyId = 'galaxy-tech';
  const custom = createRoleTemplate({ name: '技术支持专员', category: '客户服务', icon: 'headset', scenarios: '', query: '自定义问题', profile: '', history: '', summary: '' }, []);
  custom.candidates.push(createCandidateCombination({ business: '自定义业务', name: '自定义动作', keywords: '自定义' }, custom));
  const seeded = loadCompanyCatalog(JSON.stringify([custom]), companyId, false);
  assert.equal(seeded.length, 3);
  assert.deepEqual(seeded[0], custom);
  assert.deepEqual(loadCompanyCatalog(JSON.stringify(seeded), companyId, false), seeded);
  const removed = { ...seeded[1], name: '已编辑的顾问', candidates: seeded[1].candidates.slice(1) };
  assert.deepEqual(loadCompanyCatalog(JSON.stringify([removed]), companyId, true), [removed]);
  assert.deepEqual(loadCompanyCatalog('[]', companyId, true), []);
  assert.deepEqual(loadCompanyCatalog(JSON.stringify([custom]), 'custom-company', false), [custom]);
});

test('company catalogs start empty and preserve independent same-name templates', () => {
  assert.deepEqual(restoreCompanyCatalog(null), []);
  assert.deepEqual(restoreCompanyCatalog('{broken'), []);
  assert.deepEqual(restoreCompanyCatalog('[]'), []);
  const draft = { name: '客服', category: '客户服务', icon: 'headset', scenarios: '', query: '', profile: '', history: '', summary: '' };
  const first = createRoleTemplate(draft, []);
  const second = createRoleTemplate(draft, []);
  first.candidates.push(createCandidateCombination({ business: '订单', name: '退款', keywords: '退款' }, first));
  second.candidates.push(createCandidateCombination({ business: '合同', name: '续约', keywords: '续约' }, second));
  const storage = new Map([
    [companyWorkspaceKey('first', 'catalog'), JSON.stringify([first])],
    [companyWorkspaceKey('second', 'catalog'), JSON.stringify([second])],
  ]);
  assert.deepEqual(restoreCompanyCatalog(storage.get(companyWorkspaceKey('first', 'catalog'))), [first]);
  assert.deepEqual(restoreCompanyCatalog(storage.get(companyWorkspaceKey('second', 'catalog'))), [second]);
  assert.equal(new Set(['catalog', 'enabled', 'conversations'].flatMap(section => ['first', 'second'].map(id => companyWorkspaceKey(id, section)))).size, 6);
  assert.deepEqual(restoreCompanyCatalog(JSON.stringify([first, first, { id: 'broken' } ])), [first]);
});

test('editing a company template preserves its combinations and conversation references', () => {
  const draft = { name: '客服', category: '客户服务', icon: 'headset', scenarios: '售后', query: '退款怎么申请？', profile: '', history: '', summary: '' };
  const role = createRoleTemplate(draft, []);
  role.candidates.push(createCandidateCombination({ business: '订单', name: '退款', keywords: '退款' }, role));
  const store = enterRoleConversation({ activeId: '', conversations: [] }, role);
  const edited = updateRoleTemplate(role, { ...draft, name: '售后专员', query: '如何退款？', profile: '已购买的用户' }, [role]);
  assert.equal(edited.id, role.id);
  assert.deepEqual(edited.candidates, role.candidates);
  assert.equal(edited.name, '售后专员');
  assert.equal(edited.sampleProfile, '已购买的用户');
  assert.deepEqual(restoreCompanyCatalog(JSON.stringify([edited])), [edited]);
  assert.deepEqual(restoreConversationStore(JSON.stringify(store), [edited]), store);
  const other = createRoleTemplate({ ...draft, name: '招聘者' }, [role]);
  assert.throws(() => updateRoleTemplate(role, { ...draft, name: other.name }, [role, other]));
});

function run(conversation) {
  const role = roles.find(item => item.id === conversation.roleId);
  const input = conversationInput(conversation);
  return { context: createContext(input, role), matches: matchCandidates(input, role.candidates), query: input.query, enabledCount: role.candidates.length };
}

test('automatic replies use only enabled methods bound to matched combinations and restore with the turn', async () => {
  const conversation = createConversation(roles[0], true);
  const result = run(conversation);
  result.matches[0].solutionIds = ['txt-2-sql', 'rag', 'rag', 'deleted'];
  result.matches = result.matches.slice(0, 1);
  const solutions = ['txt-2-sql', 'rag', 'txt-2-api'].map(id => ({ id, name: id, config: { method: id, testCount: 3 } }));
  result.solutionStates = solutions.map(solution => ({ ...solution, enabled: true }));
  const answers = await requestBoundSolutionAnswers(result, solutions, new AbortController().signal);
  assert.deepEqual(answers.map(item => item.solutionId), ['txt-2-sql']);
  assert.ok(answers.every(item => item.automatic && item.demo === false && item.matchId === result.matches[0].id && item.answer));
  const completed = appendConversationTurn(conversation, result);
  completed.turns[0].solutionAnswers = answers;
  assert.deepEqual(restoreConversationStore(JSON.stringify({ activeId: completed.id, conversations: [completed] })).conversations[0], completed);
  const disabled = { ...result, solutionStates: result.solutionStates.map(item => ({ ...item, enabled: false })) };
  assert.deepEqual(await requestBoundSolutionAnswers(disabled, solutions, new AbortController().signal), []);
  const firstDisabled = { ...result, solutionStates: result.solutionStates.map(item => ({ ...item, enabled: item.id !== 'txt-2-sql' })) };
  assert.deepEqual(await requestBoundSolutionAnswers(firstDisabled, solutions, new AbortController().signal), []);
  assert.deepEqual(await requestBoundSolutionAnswers({ ...result, matches: [] }, solutions, new AbortController().signal), []);
});

test('the bound method yes/no setting restores false and stays independent between conversations', () => {
  const first = createConversation(roles[0]);
  const second = createConversation(roles[0]);
  first.boundSolutionsEnabled = false;
  const store = { activeId: first.id, conversations: [first, second] };
  const restored = restoreConversationStore(JSON.stringify(store));
  assert.deepEqual(restored, store);
  assert.equal(restored.conversations[0].boundSolutionsEnabled, false);
  assert.equal(restored.conversations[1].boundSolutionsEnabled, undefined);
  const damaged = { ...first, boundSolutionsEnabled: 'false' };
  const repaired = restoreConversationStore(JSON.stringify({ activeId: first.id, conversations: [damaged] }));
  assert.equal(repaired.conversations[0].id, first.id);
  assert.equal(repaired.conversations[0].boundSolutionsEnabled, undefined);
});

test('past matching results retain method states when later turns change the yes/no setting', () => {
  let conversation = createConversation(roles[0], true);
  const states = [{ id: 'rag', name: 'rag', config: { method: 'rag', testCount: 3 }, enabled: true }];
  conversation = appendConversationTurn(conversation, { ...run(conversation), solutionStates: states });
  conversation = { ...conversation, boundSolutionsEnabled: false, input: { ...conversation.input, query: '如何查询进度？' } };
  conversation = appendConversationTurn(conversation, { ...run(conversation), solutionStates: states.map(item => ({ ...item, enabled: false })) });
  const restored = restoreConversationStore(JSON.stringify({ activeId: conversation.id, conversations: [conversation] }));
  assert.deepEqual(restored.conversations[0], conversation);
  assert.equal(restored.conversations[0].turns[0].result.solutionStates[0].enabled, true);
  assert.equal(restored.conversations[0].turns[1].result.solutionStates[0].enabled, false);
});

test('method replies restore with their matching turn and enter follow-up context once', () => {
  let conversation = createConversation(roles[0], true);
  const result = run(conversation);
  conversation = appendConversationTurn(conversation, result);
  const answer = { id: 'answer-one', matchId: result.matches[0].id, business: result.matches[0].business, intentName: result.matches[0].name,
    solutionId: 'rag', solutionName: 'rag', method: 'rag', answer: '提现通常在两个工作日内到账。', createdAt: Date.now() };
  conversation.turns[0].solutionAnswers = [answer];
  const restored = restoreConversationStore(JSON.stringify({ activeId: conversation.id, conversations: [conversation] }));
  assert.deepEqual(restored.conversations[0], conversation);
  assert.equal(conversationInput(restored.conversations[0]).currentHistory.split(answer.answer).length - 1, 1);
  assert.deepEqual(restored.conversations[0].turns[0].result, result);
  assert.equal(createConversation(roles[0]).turns.length, 0);
});

test('separate conversations have independent identifiers, drafts, fields and histories', () => {
  const first = createConversation(roles[0]);
  const second = createConversation(roles[0]);
  const recruiter = createConversation(roles[1]);
  first.input.query = '查询提现到账状态';
  first.input.profile = '上海客户';
  const completed = appendConversationTurn(first, run(first));
  assert.notEqual(first.id, second.id);
  assert.notEqual(first.input.sessionId, second.input.sessionId);
  assert.equal(second.input.profile, '');
  assert.equal(second.turns.length, 0);
  assert.equal(recruiter.roleId, roles[1].id);
  assert.equal(conversationInput(recruiter).currentHistory, '');
  assert.equal(completed.turns.length, 1);
  assert.equal(first.turns.length, 0);
  assert.equal(completed.input.query, '');
});

test('follow-up questions use prior turns once and keep earlier result snapshots intact', () => {
  let conversation = createConversation(roles[0]);
  conversation.input.currentHistory = '用户此前提供过订单编号。';
  conversation.input.query = '查询提现到账状态';
  conversation = appendConversationTurn(conversation, run(conversation));
  const firstSnapshot = JSON.stringify(conversation.turns[0]);
  conversation.input.query = '怎么样了';
  const input = conversationInput(conversation);
  assert.equal(input.currentHistory.split('用户：查询提现到账状态').length - 1, 1);
  assert.ok(input.currentHistory.includes('用户此前提供过订单编号。'));
  assert.ok(!input.currentHistory.includes('怎么样了'));
  const secondResult = run(conversation);
  assert.ok(secondResult.matches.some(match => match.name === '查询提现状态' && match.historicalHits.length > 0 && match.hits.length === 0));
  conversation = appendConversationTurn(conversation, secondResult);
  assert.equal(conversation.turns.length, 2);
  assert.equal(JSON.stringify(conversation.turns[0]), firstSnapshot);
  assert.equal(conversation.title, '查询提现到账状态');
});

test('refresh restores active conversation, draft, user details and complete results', () => {
  const first = createConversation(roles[0]);
  let second = createConversation(roles[1]);
  second.input.query = '我想预约面试';
  second = appendConversationTurn(second, run(second));
  second.title = '招聘咨询';
  second.input.query = '待发送问题';
  second.input.profile = '三年工作经验';
  const saved = { activeId: second.id, conversations: [first, second] };
  assert.deepEqual(restoreConversationStore(JSON.stringify(saved)), saved);
});

test('invalid saved records and removed active identifiers recover to a usable conversation', () => {
  const valid = createConversation(roles[0]);
  const invalid = { ...valid, id: 'invalid', input: { ...valid.input, query: {} } };
  const restored = restoreConversationStore(JSON.stringify({ activeId: 'removed', conversations: [invalid, valid, valid] }));
  assert.equal(restored.conversations.length, 1);
  assert.equal(restored.activeId, valid.id);
  const damaged = restoreConversationStore('{broken');
  assert.equal(damaged.conversations.length, 1);
  assert.equal(damaged.activeId, damaged.conversations[0].id);
});

test('entering every role provides a complete editable scenario without submitting it', () => {
  for (const role of roles) {
    const store = enterRoleConversation({ activeId: '', conversations: [] }, role);
    const scenario = store.conversations[0];
    assert.equal(scenario.roleId, role.id);
    assert.equal(scenario.input.query, role.query);
    assert.equal(scenario.input.currentHistory, role.history);
    assert.ok(scenario.input.profile.length > 10);
    assert.ok(scenario.input.historicalSummary.length > 10);
    assert.equal(scenario.turns.length, 0);
    assert.deepEqual(enterRoleConversation(store, role), store);
    assert.deepEqual(restoreConversationStore(JSON.stringify(store)), store);
  }
});

test('role entry fills a saved empty conversation and preserves edited drafts and past results', () => {
  const recruiter = roles[1];
  const empty = createConversation(recruiter);
  let store = enterRoleConversation({ activeId: empty.id, conversations: [empty] }, recruiter);
  assert.equal(store.conversations.length, 1);
  assert.equal(store.activeId, empty.id);
  store.conversations[0].input.query = '我的自定义问题';
  store.conversations[0].input.profile = '我的自定义资料';
  assert.deepEqual(enterRoleConversation(store, recruiter), store);
  const completed = appendConversationTurn(store.conversations[0], run(store.conversations[0]));
  const snapshot = JSON.stringify(completed);
  store = enterRoleConversation({ activeId: completed.id, conversations: [completed] }, recruiter);
  assert.equal(store.conversations.length, 2);
  assert.equal(JSON.stringify(store.conversations.find(item => item.id === completed.id)), snapshot);
  assert.equal(store.conversations.find(item => item.id === store.activeId).input.query, recruiter.query);
});

test('custom templates and combinations survive reload and remain available to conversations and matching', () => {
  const role = createRoleTemplate({ name: '校园顾问', category: '客户服务', icon: 'recruiter', scenarios: '入学咨询、学费咨询', query: '报名需要哪些材料？', profile: '家长，孩子计划明年入学。', history: '家长希望了解学校入学条件。', summary: '此前咨询过招生时间。' }, roles);
  const candidate = createCandidateCombination({ business: '招生服务', name: '咨询报名材料', description: '', keywords: '报名，材料、报名; ENROLL,enroll' }, role);
  const custom = { ...role, candidates: [candidate] };
  const restored = restoreCatalog(JSON.stringify([...roles, custom]));
  assert.equal(restored.length, roles.length + 1);
  assert.deepEqual(restored.at(-1), custom);
  assert.deepEqual(candidate.keywords, ['报名', '材料', 'enroll']);
  const store = enterRoleConversation({ activeId: '', conversations: [] }, custom);
  const input = conversationInput(store.conversations[0]);
  assert.equal(input.profile, role.sampleProfile);
  assert.equal(input.query, role.query);
  assert.equal(matchCandidates(input, custom.candidates)[0].id, candidate.id);
  assert.equal(createContext(input, custom).role_name, '校园顾问');
  assert.deepEqual(restoreConversationStore(JSON.stringify(store), restored), store);
});

test('new combinations extend built-in roles and invalid or duplicate submissions are rejected', () => {
  const role = roles[0];
  const candidate = createCandidateCombination({ business: '发票服务', name: '开具发票', description: '客户需要开具发票。', keywords: '发票、开票' }, role);
  const edited = { ...role, candidates: [...role.candidates, candidate] };
  const restored = restoreCatalog(JSON.stringify([edited]));
  assert.equal(restored[0].candidates.length, role.candidates.length + 1);
  assert.equal(restoreCatalog(JSON.stringify(restored))[0].candidates.length, edited.candidates.length);
  assert.throws(() => createCandidateCombination({ business: '发票服务', name: '开具发票', description: '', keywords: '发票' }, edited));
  assert.throws(() => createCandidateCombination({ business: '业务', name: '动作', description: '', keywords: '， ; ' }, role));
  assert.throws(() => createRoleTemplate({ name: role.name, category: role.category }, roles));
  assert.equal(restoreCatalog('{broken').length, roles.length);
});
