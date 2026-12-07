import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'vite';
import { buildRequestTemplate } from '../apps/server/intent-recognition/dist/contracts.js';

// 前端「Jev 输入预览」和后端真正发出去的请求体必须完全一致，
// 否则预览看到的内容与调用模型的参数会悄悄分叉。
const config = {
  business_scope: { description: '电商售后客服，受理物流、退款、改地址三类诉求。', scope_limit: '只判断可见文本。' },
  policy: '仅识别一个主意图；无法判断时选兜底。',
  settings: { history_mode: 'recent', recent_n: 20, top_k: 3, low_confidence: 0.5, low_confidence_enabled: true },
  intents: [
    {
      id: 'logistics', name: '查询物流', definition: '用户想知道发货或配送进度。',
      include_when: '询问发货、配送、物流单号', exclude_when: '要求退款', context_rules: '',
      confusable_intent_ids: ['refund'], intent_contrasts: [{ intent_id: 'refund', distinction: '退款是要求退钱或退货。' }],
      positive_examples: [{ text_zh: '我的快递到哪了？', background_zh: null, history_zh: [] }],
      negative_examples: [{ text_zh: '我要退款', background_zh: null, history_zh: [], expected_intent_id: 'refund' }],
      is_fallback: false, enabled: true,
    },
    {
      id: 'refund', name: '申请退款', definition: '用户要求退款或退货。',
      include_when: '要求退款、退货', exclude_when: '只问物流', context_rules: '',
      confusable_intent_ids: ['logistics'], positive_examples: [{ text_zh: '尺码不合适要退货', background_zh: null, history_zh: [] }],
      negative_examples: [], is_fallback: false, enabled: true,
    },
    {
      id: 'other', name: '无法确定或范围外', definition: '无关或无法判断。',
      include_when: '', exclude_when: '', context_rules: '', confusable_intent_ids: [],
      positive_examples: [], negative_examples: [], is_fallback: true, enabled: true,
    },
  ],
};

test('前端预览模板与后端请求体完全一致', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
  try {
    const { requestTemplate } = await vite.ssrLoadModule('/src/recognition.ts');
    const frontend = requestTemplate(structuredClone(config));
    const backend = buildRequestTemplate(structuredClone(config)).request_template;

    assert.equal(frontend.model, backend.model);
    assert.deepEqual(frontend.questions.intent.instructions, backend.questions.intent.instructions);
    assert.deepEqual(Object.keys(frontend.questions.intent.criteria), Object.keys(backend.questions.intent.criteria));
    for (const id of Object.keys(backend.questions.intent.criteria)) {
      assert.deepEqual(frontend.questions.intent.criteria[id], backend.questions.intent.criteria[id], `意图 ${id} 的 criteria 不一致`);
    }
    assert.deepEqual(frontend.state, backend.state);
  } finally {
    await vite.close();
  }
});
