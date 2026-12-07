import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildIntentRequest, validateIntentAnswer, recognizeIntent, runSolution, CoreError } from './intent-core.mjs';

const config = {
  business_scope: { description: '售后客服' }, policy: '仅识别一个主意图',
  settings: { history_mode: 'recent', recent_n: 2, top_k: 3, low_confidence: 0.5 },
  intents: [
    { id: 'a', name: 'A', definition: 'A 类', include_when: 'a', exclude_when: 'b', confusable_intent_ids: ['b'], is_fallback: false, enabled: true, positive_examples: [{ text_zh: 'a1', background_zh: null, history_zh: [] }], negative_examples: [] },
    { id: 'b', name: 'B', definition: 'B 类', is_fallback: false, enabled: true, positive_examples: [], negative_examples: [] },
    { id: 'z', name: '兜底', definition: '其他', is_fallback: true, enabled: true, positive_examples: [], negative_examples: [] },
  ],
};

test('编译请求只包含启用意图并裁剪历史', () => {
  const { request, history } = buildIntentRequest(config, { query: '问一句', messages: [{ id: '1', role: 'customer', text: '旧1', source: 'manual', at: '' }, { id: '2', role: 'customer', text: '旧2', source: 'manual', at: '' }, { id: '3', role: 'customer', text: '新', source: 'manual', at: '' }] });
  assert.deepEqual(Object.keys(request.questions.intent.criteria), ['a', 'b', 'z']);
  assert.equal(request.state.history_zh.length, 2);
  assert.equal(request.state.history_zh.at(-1).text, '新');
  assert.equal(history.included.length, 2);
  assert.equal(request.questions.intent.criteria.a.contrast_with[0].id, 'b');
});

test('配置缺兜底或启用不足会被拒绝', () => {
  assert.throws(() => buildIntentRequest({ ...config, intents: config.intents.filter(i => !i.is_fallback) }, { query: 'x' }), /兜底/);
  assert.throws(() => buildIntentRequest({ ...config, intents: config.intents.map(i => ({ ...i, enabled: i.id === 'z' })) }, { query: 'x' }), /至少/);
});

test('回执校验：合法通过，概率/置信度/候选不合法拒绝', () => {
  const { request } = buildIntentRequest(config, { query: 'x' });
  const ok = { model: 'typesafe/jev-1.13', answers: { intent: { type: 'choice', choice: 'a', probabilities: { a: 0.8, b: 0.15, z: 0.05 }, confidence: 0.8 } } };
  assert.equal(validateIntentAnswer(ok, request).intent_id, 'a');
  assert.throws(() => validateIntentAnswer({ ...ok, model: 'gpt-4' }, request), /Jev/);
  assert.throws(() => validateIntentAnswer({ ...ok, answers: { intent: { ...ok.answers.intent, probabilities: { a: 0.8, b: 0.3, z: 0.05 } } } }, request), /概率/);
  assert.throws(() => validateIntentAnswer({ ...ok, answers: { intent: { ...ok.answers.intent, choice: 'nope' } } }, request), /choice/);
});

test('recognizeIntent 走一次真实 HTTP 形状的调用', async () => {
  const fake = async (url, options) => {
    assert.equal(url, 'https://example.test/decisions');
    assert.equal(options.headers.Authorization, 'Bearer key');
    return new Response(JSON.stringify({ model: 'typesafe/jev-1.13', answers: { intent: { type: 'choice', choice: 'b', probabilities: { a: 0.1, b: 0.85, z: 0.05 }, confidence: 0.85 } } }), { status: 200 });
  };
  const result = await recognizeIntent({ config, input: { query: 'x' }, credential: 'key', endpoint: 'https://example.test/decisions', fetchImpl: fake });
  assert.equal(result.intent_id, 'b');
  assert.ok(result.elapsedMs >= 0);
});

test('runSolution：统一 JSON 合同', async () => {
  const fake = async (url, options) => {
    assert.equal(options.headers['Idempotency-Key'], 'r1');
    return new Response(JSON.stringify({ status: 'succeeded', answer: '好的', references: [] }), { status: 200 });
  };
  const result = await runSolution({ config: { url: 'https://x.test/api', enabled: true }, input: { query: 'q' }, requestId: 'r1', fetchImpl: fake });
  assert.equal(result.status, 'succeeded');
  assert.equal(result.answer, '好的');
});

test('runSolution：自定义模板 + 取值路径 + env 头', async () => {
  const fake = async (url, options) => {
    assert.equal(options.headers['X-Key'], 'secret');
    const body = JSON.parse(options.body);
    assert.equal(body.q, '问一句');
    return new Response(JSON.stringify({ choices: [{ message: { content: '答案' } }] }), { status: 200 });
  };
  const result = await runSolution({
    config: { url: 'https://x.test/chat', enabled: true, headers: { 'X-Key': '{{env:TEST_KEY}}' }, body_template: '{"q":"{{query}}"}', answer_path: 'choices.0.message.content' },
    input: { query: '问一句' }, requestId: 'r2', env: { TEST_KEY: 'secret' }, fetchImpl: fake,
  });
  assert.equal(result.answer, '答案');
});

test('runSolution：SSE 拼接与引用', async () => {
  const fake = async () => new Response('event:message\ndata:{"response_type":"references","knowledge_references":[{"knowledge_title":"d","content":"c","score":1}]}\n\nevent:message\ndata:{"response_type":"answer","content":"答"}\n\nevent:message\ndata:{"response_type":"answer","content":"案"}\n\nevent:message\ndata:{"response_type":"complete","done":true}\n\n', { status: 200 });
  const result = await runSolution({ config: { url: 'https://x.test/sse', enabled: true, protocol: 'sse', body_template: '{"query":"{{query}}"}' }, input: { query: 'q' }, requestId: 'r3', fetchImpl: fake });
  assert.equal(result.answer, '答案');
  assert.equal(result.references.length, 1);
});

test('runSolution：会话创建替换 session_id', async () => {
  const calls = [];
  const fake = async url => {
    calls.push(url);
    if (url.endsWith('/sessions')) return new Response(JSON.stringify({ data: { id: 'sess-9' } }), { status: 200 });
    assert.equal(url, 'https://x.test/chat/sess-9');
    return new Response('event:message\ndata:{"response_type":"answer","content":"好"}\n\nevent:message\ndata:{"response_type":"complete"}\n\n', { status: 200 });
  };
  const result = await runSolution({ config: { url: 'https://x.test/chat/{{session_id}}', session_url: 'https://x.test/sessions', enabled: true, protocol: 'sse', body_template: '{"query":"{{query}}"}' }, input: { query: 'q' }, requestId: 'r4', fetchImpl: fake });
  assert.equal(result.answer, '好');
  assert.deepEqual(calls, ['https://x.test/sessions', 'https://x.test/chat/sess-9']);
});

test('错误路径给出稳定 code', async () => {
  await assert.rejects(() => runSolution({ config: { url: 'https://x.test', enabled: false }, input: {}, requestId: 'r' }), (e) => e instanceof CoreError && e.code === 'adapter_disabled');
  await assert.rejects(() => runSolution({ config: { url: 'https://x.test', enabled: true, token_env: 'MISSING' }, input: {}, requestId: 'r', env: {} }), /credential_missing|环境变量/);
});
