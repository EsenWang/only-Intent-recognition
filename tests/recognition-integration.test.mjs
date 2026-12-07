import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer as createNodeServer } from 'node:http';
import { createServer } from 'vite';
import { validateConfig, buildRequest, buildRequestTemplate, identity } from '../apps/server/intent-recognition/dist/contracts.js';
import { Store } from '../apps/server/intent-recognition/dist/store.js';
import { RecognitionService } from '../apps/server/intent-recognition/dist/service.js';
import { ContractFixture } from '../apps/server/intent-recognition/dist/provider.js';
import { createHttpServer } from '../apps/server/intent-recognition/dist/server.js';

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
const recognition = await vite.ssrLoadModule('/src/recognition.ts');
const { createConversation, restoreConversationStore } = await vite.ssrLoadModule('/src/conversations.ts');
const { restoreCompanyCatalog, updateCandidateCombination } = await vite.ssrLoadModule('/src/catalog.ts');
const { companyPresetTemplates, loadCompanyCatalog } = await vite.ssrLoadModule('/src/companyPresets.ts');
await vite.close();
const role = recognition.importedTemplates()[0];
const enabled = role.candidates.map(c => c.id);
const config = recognition.buildRecognitionConfig(role, enabled);

test('project-one company seeds once and preserves user companies, edits and deletions', () => {
  const custom = { id: 'custom', name: '我的公司' };
  const seeded = recognition.addProjectOneCompany([custom], false);
  assert.equal(seeded[1].name, 'example-games');
  assert.deepEqual(recognition.addProjectOneCompany(seeded, false), seeded);
  assert.deepEqual(recognition.addProjectOneCompany([custom], true), [custom]);
  assert.deepEqual(loadCompanyCatalog('[]', 'local-customer', true), []);
  assert.equal(companyPresetTemplates('local-customer')[0].candidates.length, 35);
  const edited = structuredClone(role); edited.candidates[0].name = '用户修改';
  assert.equal(loadCompanyCatalog(JSON.stringify([edited]), 'local-customer', true)[0].candidates[0].name, '用户修改');
});

test('all imported criteria and examples validate, survive refresh, and match the server request builder', () => {
  validateConfig(config);
  assert.equal(config.intents.filter(i => i.is_fallback).length, 1);
  assert.equal(config.intents.filter(i => !i.is_fallback).length, 34);
  assert.deepEqual(restoreCompanyCatalog(JSON.stringify([role])), [role]);
  for (const c of role.candidates) recognition.validateStandard(c.standard, c.id, role.candidates);
  assert.deepEqual(recognition.requestTemplate(config), buildRequestTemplate(config).request_template);
  const candidate = role.candidates[0];
  const edited = updateCandidateCombination(candidate, { business: candidate.business, name: candidate.name, description: candidate.description, intentDefinition: candidate.intentDefinition, keywords: '', examples: '', requiredInfo: '', solutionIds: ['rag'] }, role);
  assert.deepEqual(edited.standard, candidate.standard);
  assert.equal(edited.id, candidate.id);
  assert.deepEqual(edited.solutionIds, ['rag']);
});

test('invalid boundaries and references fail; fallback and disabled references cannot be published', () => {
  const broken = structuredClone(role.candidates[0].standard);
  broken.negative_examples = [{ text_zh: '反例', background_zh: null, history_zh: [], expected_intent_id: role.candidates[0].id }];
  assert.throws(() => recognition.validateStandard(broken, role.candidates[0].id, role.candidates));
  const disabled = structuredClone(config); disabled.intents.find(i => i.is_fallback).enabled = false;
  assert.throws(() => validateConfig(disabled), /兜底/);
  const linked = config.intents.find(i => i.confusable_intent_ids.length);
  if (linked) assert.throws(() => validateConfig(recognition.buildRecognitionConfig(role, enabled.filter(id => id !== linked.confusable_intent_ids[0]))), /停用/);
  assert.equal(identity('安心-finance'), '安心-finance');
  assert.equal(identity('account.login'), 'account.login');
  assert.throws(() => identity('..'));
  assert.throws(() => identity('../foreign'));
});

test('history policies exclude manual history and simulated replies, and defaults apply only to new conversations', () => {
  const conversation = createConversation(role);
  conversation.input.query = '当前问题';
  conversation.input.profile = '用户背景';
  conversation.input.currentHistory = '以前的问题';
  conversation.input.recognitionMessages = [{ role: 'human_agent', text: '真实人工回复' }];
  conversation.turns = [{ result: { query: '之前用户发言', matches: [{ name: '模拟类别' }] }, solutionAnswers: [{ demo: true, answer: '模拟回答' }, { demo: false, answer: '真实回答' }] }];
  const input = recognition.recognitionInput(conversation, role);
  const request = buildRequest(config, input).request;
  assert.equal(request.state.background_zh, '用户背景');
  assert.equal(JSON.stringify(request).includes('模拟回答'), false);
  assert.equal(JSON.stringify(request).includes('模拟类别'), false);
  assert.deepEqual(request.state.history_zh.slice(-2), [{ role: 'customer', text: '之前用户发言' }, { role: 'assistant', text: '真实回答' }]);
  conversation.input.recognitionHistoryMode = 'none';
  assert.deepEqual(buildRequest(config, recognition.recognitionInput(conversation, role)).request.state.history_zh, []);
  conversation.input.recognitionHistoryMode = 'recent'; conversation.input.recognitionRecentN = 1;
  assert.deepEqual(buildRequest(config, recognition.recognitionInput(conversation, role)).request.state.history_zh, [{ role: 'assistant', text: '真实回答' }]);
  const modified = { ...role, recognition: { ...role.recognition, recentN: 3 } };
  assert.equal(createConversation(modified).input.recognitionRecentN, 3);
  assert.equal(conversation.input.recognitionRecentN, 1);
});

test('Jev result snapshots restore with their original version, complete probabilities and request', () => {
  const conversation = createConversation(role);
  const first = role.candidates[0];
  const context = { query: '问题', role_id: role.id, basic_info: { user_id: null, user_profile: null, session_id: null, channel: '网页', session_state: '新会话', historical_session_index: [] }, memory: { current_session_text: '', historical_session_summary: '', historical_session_raw_text: null }, language: { reply_language: 'zh-CN' }, top_k: 3 };
  conversation.turns = [{ id: crypto.randomUUID(), createdAt: Date.now(), result: { context, query: '问题', enabledCount: 35, matches: [{ ...first, score: 1, reason: '合同', hits: [], historicalHits: [], scoreDetails: { base: 0, queryContribution: 0, historyContribution: 0, cap: 1 } }], recognition: { source: 'contract_fixture', version: 'original-version', confidence: 1, probabilities: { [first.id]: 1 }, request: recognition.requestTemplate(config), lowConfidence: false } } }];
  const restored = restoreConversationStore(JSON.stringify({ activeId: conversation.id, conversations: [conversation] }), [role]);
  assert.deepEqual(restored.conversations[0].turns, conversation.turns);
});

test('isolated SQLite fixture supports draft, publish, restore, recognition receipts and company isolation without live calls', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'intent-integration-'));
  const store = new Store(join(directory, 'test.sqlite'));
  const provider = new ContractFixture(0);
  const service = new RecognitionService(store, provider, directory, directory, false);
  try {
    const first = service.createWorkspace({ company_id: 'local-customer', company_name: 'example-games', role_id: role.id, role_name: role.name, config });
    const wid = first.workspace.id;
    const initialVersion = first.active.id;
    const revised = structuredClone(config); revised.intents[0].definition += '（修订）';
    const draft = service.draft(wid, { expected_revision: first.workspace.draft_revision, config: revised });
    assert.equal(draft.active.id, initialVersion);
    assert.throws(() => service.publish(wid, { expected_revision: first.workspace.draft_revision }), /变化/);
    const published = service.publish(wid, { expected_revision: draft.workspace.draft_revision });
    assert.notEqual(published.active.id, initialVersion);
    let session = service.createSession(wid);
    session = service.editSession(wid, session.id, { expected_revision: session.revision, query: '合同测试', background: null, messages: [], history_mode: 'none', recent_n: 1 });
    const record = service.submit(wid, { request_id: crypto.randomUUID(), session_id: session.id, expected_revision: session.revision, config_version: published.active.id, query: session.query });
    await service.idle();
    const completed = service.record(record.id, wid);
    assert.equal(completed.status, 'succeeded');
    assert.equal(completed.source, 'contract_fixture');
    assert.equal(Object.keys(completed.result.probabilities).length, 35);
    assert.equal(provider.calls, 1);
    assert.ok(completed.raw_ref);
    const other = service.createWorkspace({ company_id: '安心-finance', company_name: '其他公司', role_id: 'finance', role_name: '财务', config });
    assert.throws(() => service.record(record.id, other.workspace.id), /不属于/);
    assert.throws(() => service.publish(other.workspace.id, { expected_revision: other.workspace.draft_revision, restore_version: initialVersion }), /其他职位/);
    const restored = service.publish(wid, { expected_revision: published.workspace.draft_revision, restore_version: initialVersion });
    assert.deepEqual(restored.active.config, config);
    assert.deepEqual(recognition.buildRecognitionConfig(recognition.configToRole(role, restored.active.config), enabled), config);
    assert.equal(service.record(record.id, wid).config_version, published.active.id);
  } finally { store.close(); rmSync(directory, { recursive: true, force: true }); }
});

test('disabled real provider is never called; Windows static path and origin checks work', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'intent-http-'));
  const store = new Store(join(directory, 'test.sqlite'));
  let calls = 0;
  const provider = { source: 'jev_relay', configured: async () => false, credential: async () => { calls++; throw new Error('must not read credential'); }, call: async () => { calls++; } };
  const service = new RecognitionService(store, provider, directory, directory, false);
  const view = service.createWorkspace({ company_id: 'local-customer', company_name: 'example-games', role_id: role.id, role_name: role.name, config });
  let session = service.createSession(view.workspace.id);
  session = service.editSession(view.workspace.id, session.id, { expected_revision: session.revision, query: '问题', background: null, messages: [], history_mode: 'none', recent_n: 1 });
  const pending = service.submit(view.workspace.id, { request_id: crypto.randomUUID(), session_id: session.id, expected_revision: session.revision, config_version: view.active.id, query: '问题' });
  await service.idle();
  assert.equal(service.record(pending.id, view.workspace.id).error.code, 'live_disabled');
  assert.equal(calls, 0);
  const reservation = createNodeServer();
  await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve));
  const port = reservation.address().port;
  await new Promise(resolve => reservation.close(resolve));
  const base = `http://127.0.0.1:${port}`;
  const http = createHttpServer(service, join(process.cwd(), 'dist'), base);
  await new Promise(resolve => http.listen(port, '127.0.0.1', resolve));
  try {
    const response = await fetch(base);
    assert.equal(response.status, 200);
    assert.match(await response.text(), /意图/);
    const denied = await fetch(`${base}/api/workspaces`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://untrusted.example' }, body: '{}' });
    assert.equal(denied.status, 403);
  } finally { await new Promise(resolve => http.close(resolve)); store.close(); rmSync(directory, { recursive: true, force: true }); }
});
