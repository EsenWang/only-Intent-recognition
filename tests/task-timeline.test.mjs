import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'vite';

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
const { taskStepsForTurn } = await server.ssrLoadModule('/src/TestTaskTimeline.tsx');
const { initialDemoStore, attachExecution } = await server.ssrLoadModule('/src/demoStore.ts');
const { companyPresetTemplates } = await server.ssrLoadModule('/src/companyPresets.ts');
const { createConversation, conversationInput, appendConversationTurn, restoreConversationStore } = await server.ssrLoadModule('/src/conversations.ts');
const { createContext, matchCandidates } = await server.ssrLoadModule('/src/matcher.ts');
const { requestBoundSolutionAnswers } = await server.ssrLoadModule('/src/solutionExecution.ts');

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
function run(store, enabled = true, nl2sqlOnly = false) {
  const conversation = createConversation(role, true);
  conversation.input.topK = 1;
  const input = conversationInput(conversation);
  const testOptions = { thinkingEnabled: true, nl2sqlOnly };
  const result = { context: createContext(input, role), query: input.query, enabledCount: role.candidates.length,
    matches: attachExecution(matchCandidates(input, role.candidates), store, testOptions), testOptions,
    solutionStates: [{ ...sql, enabled }] };
  return appendConversationTurn(conversation, result);
}
async function answer(conversation) {
  const turn = conversation.turns[0];
  turn.solutionAnswers = await requestBoundSolutionAnswers(turn.result, [sql], new AbortController().signal);
  return turn;
}

test('intent-only output stops at recognition despite configured thinking/model/source', async () => {
  const conversation = run(initialDemoStore('manufacturing-demo'), false);
  const turn = await answer(conversation);
  assert.ok(turn.result.matches[0].execution.modelName);
  assert.deepEqual(taskStepsForTurn(turn).map(step => step.title), ['意图识别']);
  turn.result.matches = [];
  assert.deepEqual(taskStepsForTurn(turn).map(step => step.title), ['意图识别']);
});

test('SQL-only output stops at SQL generation and survives history restoration', async () => {
  const conversation = run(initialDemoStore('manufacturing-demo'), true, true);
  const turn = await answer(conversation);
  assert.match(turn.solutionAnswers[0].answer, /SQL 示例：/);
  assert.deepEqual(taskStepsForTurn(turn).map(step => step.title), ['意图识别', '生成 SQL']);
  const restored = restoreConversationStore(JSON.stringify({ activeId: conversation.id, conversations: [conversation] }), [role]);
  assert.deepEqual(taskStepsForTurn(restored.conversations[0].turns[0]), taskStepsForTurn(turn));
});

test('answer output adds only the answering step; missing SQL resources never show generation completed', async () => {
  const store = initialDemoStore('manufacturing-demo');
  const turn = await answer(run(store));
  assert.deepEqual(taskStepsForTurn(turn).map(step => step.title), ['意图识别', '解决方法回答']);
  store.sources.forEach(source => { source.enabled = false; });
  for (const sqlOnly of [false, true]) {
    const blocked = await answer(run(store, true, sqlOnly));
    const steps = taskStepsForTurn(blocked);
    assert.deepEqual(steps.map(step => step.title), ['意图识别', '解决方法检查']);
    assert.equal(steps.at(-1).status, '待配置');
  }
});

test('clarification stays pending and never appears as a completed solution',()=>{
 const conversation=run(initialDemoStore('manufacturing-demo'));
 conversation.turns[0].solutionAnswers=[{status:'needs_human',answer:'请补充日期。'}];
 const steps=taskStepsForTurn(conversation.turns[0]);assert.equal(steps.at(-1).status,'待补充');assert.equal(steps.at(-1).title,'需要补充信息');assert.ok(!steps.some(step=>step.title==='解决方法回答'));
});
