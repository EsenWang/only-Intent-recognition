import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Store } from '../apps/server/intent-recognition/dist/store.js';
import { RecognitionService } from '../apps/server/intent-recognition/dist/service.js';

const intent = (id, name, business, extra = {}) => ({
  id, name, definition: `${name}的定义。`, include_when: '', exclude_when: '', context_rules: '',
  confusable_intent_ids: [], positive_examples: [], negative_examples: [],
  is_fallback: false, enabled: true, business, ...extra
});

const config = (settings = {}) => ({
  business_scope: { description: '电解镍现货贸易的报价、开票与物流咨询。', scope_limit: '只判断可见文本。' },
  policy: '仅识别当前用户一个主意图；范围外或无法判断归兜底。',
  settings: { history_mode: 'none', recent_n: 1, top_k: 3, low_confidence: 0.5, low_confidence_enabled: true, mode: 'direct', tiers: 2, multi_intent: true, ...settings },
  intents: [
    intent('quote', '查询当日牌价', '销售报价'),
    intent('invoice', '开票申请', '单据发票'),
    intent('other', '无法确定或范围外', '兜底服务', { is_fallback: true })
  ]
});

const primary = (request) => ({ model: 'typesafe/jev-1.13', answers: { intent: { type: 'choice', choice: 'quote', probabilities: Object.fromEntries(Object.keys(request.questions.intent.criteria).map(k => [k, k === 'quote' ? 0.95 : k === 'invoice' ? 0.04 : 0.01])), confidence: 0.95 } }, usage: { cost: 0.001 } });

/** 依次回答主意图、第二诉求判定、二次归因；calls 记录每次请求，便于断言调用次数。 */
class MultiProvider {
  source = 'jev_relay';
  calls = [];
  constructor({ gate = 'has_more', second = 'invoice', attribution = 0.9 } = {}) { this.gate = gate; this.second = second; this.attribution = attribution; }
  async configured() { return true; }
  async credential() { return 'test-key'; }
  async call(request) {
    this.calls.push(request);
    const questions = request.questions;
    if (questions.more) {
      return { model: 'typesafe/jev-1.13', answers: { more: { type: 'choice', choice: this.gate, probabilities: this.gate === 'has_more' ? { has_more: 0.93, only_one: 0.07 } : { has_more: 0.08, only_one: 0.92 }, confidence: 0.93 } }, usage: {} };
    }
    if (questions.second && questions.third) {
      const options = Object.keys(questions.second.criteria);
      const spread = Object.fromEntries(options.map(key => [key, key === this.second ? this.attribution : 0]));
      spread.none = Number((1 - this.attribution).toFixed(4));
      const pick = (choice) => ({ type: 'choice', choice, probabilities: choice === 'none' ? { ...Object.fromEntries(options.map(k => [k, 0])), none: 1 } : spread, confidence: 0.9 });
      return { model: 'typesafe/jev-1.13', answers: { second: pick(this.second), third: pick('none') }, usage: {} };
    }
    return primary(request);
  }
}

async function run(provider, settings) {
  const directory = mkdtempSync(join(tmpdir(), 'intent-multi-'));
  const service = new RecognitionService(new Store(join(directory, 'test.sqlite')), provider, directory, directory, true);
  const created = service.createWorkspace({ company_id: 'boyu', company_name: '示例贸易', role_id: 'sales', role_name: '销售询价与报价', config: config(settings) });
  const wid = created.workspace.id;
  let session = service.createSession(wid);
  session = service.editSession(wid, session.id, { expected_revision: session.revision, query: '买1吨电解镍今天什么价？顺便帮我开个专票。', background: null, messages: [], history_mode: 'none', recent_n: 1 });
  const record = service.submit(wid, { request_id: randomUUID(), session_id: session.id, expected_revision: session.revision, config_version: created.active.id, query: session.query });
  await service.idle();
  return { completed: service.record(record.id, wid), directory };
}

test('命中第二诉求时：主意图 + 一次判定 + 一次归因，结果带 related', async () => {
  const provider = new MultiProvider();
  const { completed, directory } = await run(provider);
  assert.equal(completed.status, 'succeeded');
  assert.equal(completed.result.choice, 'quote');
  assert.deepEqual(completed.result.related, [{ id: 'invoice', probability: 0.9 }]);
  assert.equal(provider.calls.length, 3);
  assert.ok(provider.calls[1].questions.more, '第二次调用是第二诉求判定');
  assert.ok(provider.calls[2].questions.second && provider.calls[2].questions.third, '第三次调用是二次归因');
  assert.equal(JSON.stringify(provider.calls[2].questions.second.criteria).includes('"quote"'), false, '归因不得再把主意图当候选');
  const receipts = readdirSync(join(directory, 'receipts'));
  assert.ok(receipts.some(name => name.includes('-multi-gate.json')));
  assert.ok(receipts.some(name => name.includes('-multi-attribution.json')));
  assert.ok(existsSync(join(directory, 'receipts', receipts.find(name => name.includes('-multi-gate.json')))));
});

test('判定为只有一件事时：只多一次调用，不产生附加诉求', async () => {
  const provider = new MultiProvider({ gate: 'only_one' });
  const { completed } = await run(provider);
  assert.equal(completed.status, 'succeeded');
  assert.equal(completed.result.related, undefined);
  assert.equal(provider.calls.length, 2);
});

test('关闭多意图开关后只调用一次', async () => {
  const provider = new MultiProvider();
  const { completed } = await run(provider, { multi_intent: false });
  assert.equal(completed.result.related, undefined);
  assert.equal(provider.calls.length, 1);
});

test('主意图落到兜底时不追问第二诉求', async () => {
  const provider = new MultiProvider();
  provider.call = async function (request) {
    this.calls.push(request);
    return { model: 'typesafe/jev-1.13', answers: { intent: { type: 'choice', choice: 'other', probabilities: { quote: 0.02, invoice: 0.01, other: 0.97 }, confidence: 0.97 } }, usage: {} };
  };
  const { completed } = await run(provider);
  assert.equal(completed.result.choice, 'other');
  assert.equal(completed.result.related, undefined);
  assert.equal(provider.calls.length, 1);
});
