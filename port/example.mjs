// 运行：node port/example.mjs（全部使用假 fetch，不联网、不花钱）
import { buildIntentRequest, validateIntentAnswer, recognizeIntent, runSolution } from './intent-core.mjs';

const config = {
  business_scope: { description: '电商售后客服，受理物流、退款、改地址。', scope_limit: '只判断可见文本。' },
  policy: '仅识别一个主意图；无法判断时选兜底。',
  settings: { history_mode: 'recent', recent_n: 20, top_k: 3, low_confidence: 0.5 },
  intents: [
    { id: 'logistics', name: '查询物流', definition: '用户想知道发货或配送进度。', include_when: '询问发货、配送', exclude_when: '要求退款', confusable_intent_ids: ['refund'], positive_examples: [{ text_zh: '我的快递到哪了？', background_zh: null, history_zh: [] }], negative_examples: [], is_fallback: false, enabled: true },
    { id: 'refund', name: '申请退款', definition: '用户要求退款或退货。', include_when: '要求退款、退货', exclude_when: '只问物流', confusable_intent_ids: ['logistics'], positive_examples: [], negative_examples: [], is_fallback: false, enabled: true },
    { id: 'other', name: '其他', definition: '无法判断或范围外。', is_fallback: true, enabled: true },
  ],
};

// 1) 编译请求
const { request } = buildIntentRequest(config, { query: '我的快递到哪了？' });
console.log('候选意图:', Object.keys(request.questions.intent.criteria));
console.log('问题:', request.state.query_zh);

// 2) 校验回执
const answer = validateIntentAnswer({ model: 'typesafe/jev-1.13', answers: { intent: { type: 'choice', choice: 'logistics', probabilities: { logistics: 0.92, refund: 0.05, other: 0.03 }, confidence: 0.92 } } }, request);
console.log('识别结果:', answer);

// 3) 一次识别（假 fetch）
const fakeJev = async () => new Response(JSON.stringify({ model: 'typesafe/jev-1.13', answers: { intent: { type: 'choice', choice: 'logistics', probabilities: { logistics: 0.9, refund: 0.08, other: 0.02 }, confidence: 0.9 } } }), { status: 200 });
const recognized = await recognizeIntent({ config, input: { query: '快递到哪了？' }, credential: 'sk-demo', fetchImpl: fakeJev });
console.log('识别（含耗时）:', { intent: recognized.intent_id, confidence: recognized.confidence, elapsedMs: recognized.elapsedMs });

// 4) 执行解决方法：自定义请求体 + 取值路径（模拟 DeepSeek）
const fakeChat = async () => new Response(JSON.stringify({ choices: [{ message: { content: '您的包裹已到达杭州中转站。' } }] }), { status: 200 });
const answerResult = await runSolution({
  config: {
    url: 'https://api.example.com/chat/completions', enabled: true, protocol: 'standard', token_env: 'DEMO_KEY',
    body_template: JSON.stringify({ model: 'deepseek-chat', messages: [{ role: 'user', content: '{{query}}' }] }),
    answer_path: 'choices.0.message.content',
  },
  input: { query: '我的快递到哪了？' }, requestId: 'req-1', env: { DEMO_KEY: 'sk-demo' }, fetchImpl: fakeChat,
});
console.log('解决方法（自定义模板）:', answerResult.status, answerResult.answer);

// 5) 执行解决方法：SSE（模拟 WeKnora）
const fakeSse = async () => new Response([
  'event:message\ndata:{"response_type":"references","knowledge_references":[{"knowledge_title":"doc.md","content":"片段","score":0.9}]}\n\n',
  'event:message\ndata:{"response_type":"answer","content":"答"}\n\n',
  'event:message\ndata:{"response_type":"answer","content":"案"}\n\n',
  'event:message\ndata:{"response_type":"complete","done":true}\n\n',
].join(''), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
const sseResult = await runSolution({
  config: { url: 'https://api.example.com/chat/fixed', enabled: true, protocol: 'sse', body_template: '{"query":"{{query}}"}' },
  input: { query: '部署方式' }, requestId: 'req-2', env: {}, fetchImpl: fakeSse,
});
console.log('解决方法（SSE）:', sseResult.status, sseResult.answer, sseResult.references.length, '条引用');
