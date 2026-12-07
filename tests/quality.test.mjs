import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'vite';

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
const { qualityTemplate, qualityRoleId, upgradeQualityTemplates } = await server.ssrLoadModule('/src/qualityIntent.ts');
const { loadCompanyCatalog } = await server.ssrLoadModule('/src/companyPresets.ts');
const { createConversation, conversationInput } = await server.ssrLoadModule('/src/conversations.ts');
const { matchCandidates } = await server.ssrLoadModule('/src/matcher.ts');
await server.close();

test('quality questions identify the user goal rather than matching only the product name', () => {
  const checks = [
    ['这批保险杠合格了吗？', '查询批次检验结果'],
    ['查一下昨天保险杠的合格率和不良率。', '查询合格率与不良率'],
    ['查询保险杠表面划痕的缺陷数量。', '查询不良缺陷明细'],
    ['保险杠的尺寸公差和外观验收标准是什么？', '查询检验标准'],
  ];
  for (const [query, name] of checks) {
    const conversation = createConversation(qualityTemplate);
    conversation.input.query = query;
    const matches = matchCandidates(conversationInput(conversation), qualityTemplate.candidates);
    assert.equal(matches[0]?.name, name, query);
    assert.equal(matches[0].agentId, name === '查询检验标准' ? 'demo-advisor' : 'demo-analyst');
  }
  const blank = createConversation(qualityTemplate); blank.input.query = '保险杠';
  assert.deepEqual(matchCandidates(conversationInput(blank), qualityTemplate.candidates), []);
});

test('legacy quality defaults upgrade while identifiers, user edits and removed choices remain', () => {
  const old = structuredClone(qualityTemplate);
  old.name = '质检查询问述'; old.category = '客户服务'; old.description = '';
  old.candidates[1].name = '查询质量合格率';
  old.candidates[2].name = '追溯不合格原因';
  old.candidates[3].name = '解释检验标准';
  old.candidates[0].intentDefinition = '我自己编辑的规则';
  old.candidates[0].agentId = 'my-agent'; old.candidates[0].solutionIds = [];
  old.candidates = old.candidates.slice(0, 3);
  const [upgraded] = loadCompanyCatalog(JSON.stringify([old]), 'manufacturing-demo', true);
  assert.equal(upgraded.id, qualityRoleId);
  assert.equal(upgraded.name, '质检查询'); assert.equal(upgraded.category, '质量管理');
  assert.equal(upgraded.candidates.length, 3);
  assert.equal(upgraded.candidates[1].name, '查询合格率与不良率');
  assert.equal(upgraded.candidates[2].name, '查询不良缺陷明细');
  assert.equal(upgraded.candidates[0].intentDefinition, '我自己编辑的规则');
  assert.equal(upgraded.candidates[0].agentId, 'my-agent'); assert.deepEqual(upgraded.candidates[0].solutionIds, []);
  assert.deepEqual(upgradeQualityTemplates([upgraded]), [upgraded]);
  assert.deepEqual(loadCompanyCatalog('[]', 'manufacturing-demo', true), []);
  const renamed = { ...old, name: '我自定义的模板' };
  assert.equal(upgradeQualityTemplates([renamed])[0].name, renamed.name);
});
