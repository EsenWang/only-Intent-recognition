import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const source = process.argv[2] ?? './reference-intents';
const packDir = path.join(source, 'runtime/data/poc/jev-intent-v1/intents/checkpoints/boundary-v0.2-20261012-01');
const pack = JSON.parse(fs.readFileSync(path.join(packDir, 'intent_pack.v4.json'), 'utf8'));
const example = e => ({ text_zh: e.text_zh, background_zh: e.background_zh ?? null, history_zh: (e.history_zh ?? []).map(m => ({ role: m.role, text: m.text })), ...(e.expected_intent_id ? { expected_intent_id: e.expected_intent_id } : {}) });
const data = {
  source: 'zhinengwenda / 1.0.3/v4',
  company: { id: 'local-customer', name: 'example-games', industry: '游戏客户服务', description: '游戏客户服务与意图配置工作空间。', color: 'teal' },
  business_scope: pack.business_scope,
  policy: fs.readFileSync(path.join(packDir, 'decision_policy.v4.md'), 'utf8'),
  intents: pack.intents.map(i => ({ id: i.id, name: i.name, definition: i.definition, include_when: i.include_when, exclude_when: i.exclude_when, context_rules: i.context_rules, confusable_intent_ids: i.confusable_intent_ids, is_fallback: i.is_fallback, positive_examples: i.positive_examples.map(example), negative_examples: i.negative_examples.map(example) })),
};
fs.writeFileSync(path.join(root, 'src/projectOneIntentData.json'), JSON.stringify(data, null, 2) + '\n');
console.log(`已导入 ${data.company.name}：${data.intents.length} 个意图。`);
