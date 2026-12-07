import type { Candidate, Role } from './data';

export const qualityRoleId = 'company-preset-manufacturing-demo-1';

// Keep identifiers stable so enabled choices and saved conversations retain their references.
export const qualityTemplate: Role = {
  id: qualityRoleId, name: '质检查询', en: '', category: '质量管理', icon: 'technical', color: 'slate',
  description: '查询产品和批次的检验结果、合格率、不良缺陷及检验标准。',
  scenarios: ['检验结果', '合格率与不良率', '不良缺陷', '检验标准'],
  query: '请查询批次 DEMO-20261012-01 的检验结果，看看这批汽车保险杠是否合格。',
  history: '用户正在核对汽车保险杠批次 DEMO-20261012-01 的检验情况。',
  sampleProfile: '制造业质检人员，负责汽车外饰件批次检验，关注检验结果、合格率和不良缺陷。',
  sampleSummary: '用户已说明产品和批次，希望确认检验结果。',
  candidates: [
    {
      id: `${qualityRoleId}-combination-1`, domain: qualityRoleId, action: 'action-1', business: '检验结果', name: '查询批次检验结果', hint: 'readonly_api',
      description: '查询指定产品或批次的检验报告、检验结论和合格情况。',
      intentDefinition: '用户想知道某个产品或批次的检验结果：是否合格、哪些项目通过、哪些项目未通过。查询已有检验记录，不推断未记录的原因。',
      keywords: ['质检报告', '检验报告', '检验结果', '检测结果', '检验结论', '是否合格', '合格吗', '合格了吗', '检验通过', '检测通过'],
      examples: ['请查询批次 DEMO-20261012-01 的检验结果。', '这批保险杠合格了吗？', '这批产品哪些检验项目没有通过？'],
      requiredInfo: ['产品名称或批次号', '检验时间（按时间查时）'], agentId: 'demo-analyst', solutionIds: ['txt-2-sql'],
    },
    {
      id: `${qualityRoleId}-combination-2`, domain: qualityRoleId, action: 'action-2', business: '质量统计', name: '查询合格率与不良率', hint: 'readonly_api',
      description: '按产品、工厂、产线或时间范围查询检验数量、合格率和不良率。',
      intentDefinition: '用户想知道指定范围内检验了多少件、合格多少件、不合格多少件，或合格率、不良率是多少。需要明确统计范围和时间，区别于查询单份报告或询问指标定义。',
      keywords: ['合格率', '不良率', '不合格率', '通过率', '检验数量', '合格数量', '不合格数量', '质量统计', '质量趋势', '合格率对比'],
      examples: ['示例工厂昨天保险杠的合格率和不良率分别是多少？', '本周这条产线检验了多少件，合格数量是多少？', '比较本周和上周的合格率。'],
      requiredInfo: ['产品、工厂或产线', '统计时间范围', '统计指标'], agentId: 'demo-analyst', solutionIds: ['txt-2-sql'],
    },
    {
      id: `${qualityRoleId}-combination-3`, domain: qualityRoleId, action: 'action-3', business: '不良缺陷', name: '查询不良缺陷明细', hint: 'readonly_api',
      description: '查询不合格项目、缺陷类型、缺陷数量及对应的产品或批次记录。',
      intentDefinition: '用户想查看已记录的不良缺陷：有哪些缺陷、每种缺陷有多少件、涉及哪些产品或批次，以及已有处理记录。提供记录中的事实，不能仅凭缺陷名称断定原因。',
      keywords: ['不良明细', '缺陷', '不合格项', '不良项', '缺陷数量', '不良分布', '划痕', '划伤', '开裂', '不合格原因', '质量异常', '处理记录'],
      examples: ['这个批次有哪些缺陷，每种缺陷有多少件？', '查询昨天保险杠表面划痕的不良明细。', '这批不合格产品的处理记录在哪里？'],
      requiredInfo: ['产品名称或批次号', '检验时间', '缺陷类型（筛选时）'], agentId: 'demo-analyst', solutionIds: ['txt-2-sql'],
    },
    {
      id: `${qualityRoleId}-combination-4`, domain: qualityRoleId, action: 'action-4', business: '检验标准', name: '查询检验标准', hint: 'rag',
      description: '查询产品对应的检验标准、判定条件、尺寸公差和检查方法。',
      intentDefinition: '用户想了解某项检验怎样判定合格，例如外观验收标准、尺寸公差、检查方法或标准版本。回答标准和规则，区别于查询某批次已经产生的检验结果。',
      keywords: ['检验标准', '检测标准', '验收标准', '判定条件', '判定标准', '尺寸公差', '外观标准', '检查方法', '标准版本', '怎么判定'],
      examples: ['保险杠的尺寸公差和外观验收标准是什么？', '这项检验怎么判定合格？', '查询这款产品使用的检验标准版本。'],
      requiredInfo: ['产品名称', '检验项目', '标准版本（有指定时）'], agentId: 'demo-advisor', solutionIds: ['rag'],
    },
  ],
};

const legacyRole = {
  name: '质检查询问述', category: '客户服务', description: '',
  scenarios: ['质检报告查询', '质量数据查询', '检验标准问答'],
  query: '请查询这批汽车保险杠的质检报告，看看各项检验结果是否合格。',
  history: '演示场景：用户正在核对一批汽车保险杠的检验情况，尚未提供具体批次号。',
  sampleProfile: '演示用户：制造业质检人员，负责汽车外饰件批次检验，关注产品检验结果和质量异常。',
  sampleSummary: '用户希望查询批次质检报告，确认各项指标的检验结果。',
};
const legacyCandidates = [
  { business: '质检报告', name: '查询批次检验结果', description: '用户希望按产品、批次或检验时间查询质检报告，确认各项检验结果是否合格。', keywords: ['质检报告', '批次', '检验结果', '是否合格', '保险杠'], examples: ['请查询这批汽车保险杠的质检报告，看看各项检验结果是否合格。'], requiredInfo: ['产品名称', '批次号', '检验时间'] },
  { business: '质量统计', name: '查询质量合格率', description: '用户希望查询指定产品、产线或时间范围内的检验数量、合格率和不良率。', keywords: ['合格率', '不良率', '检验数量', '质量统计', '产线'], examples: ['本周这条产线的检验合格率是多少？'], requiredInfo: ['产品或产线', '统计时间', '统计指标'] },
  { business: '质量追溯', name: '追溯不合格原因', description: '用户希望查看不合格项、缺陷记录和相关生产批次，了解质量异常原因及处理记录。', keywords: ['不合格原因', '缺陷', '追溯', '质量异常', '处理记录'], examples: ['这批产品的表面缺陷是什么原因，处理记录在哪里？'], requiredInfo: ['产品名称', '批次号', '异常现象'] },
  { business: '检验标准', name: '解释检验标准', description: '用户希望了解产品的外观、尺寸等检验标准、判定条件和检查方法。', keywords: ['检验标准', '判定条件', '尺寸', '外观', '检查方法'], examples: ['保险杠外观和尺寸的检验标准是什么？'], requiredInfo: ['产品名称', '检验项目', '标准版本'] },
];

// Upgrade old defaults field by field; keep user edits, removed combinations and all bindings.
export function upgradeQualityTemplates(roles: Role[]): Role[] {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  return roles.map(role => {
    if (role.id !== qualityRoleId) return role;
    const fields = Object.keys(legacyRole) as (keyof typeof legacyRole)[];
    const patch = Object.fromEntries(fields.filter(key => same(role[key], legacyRole[key])).map(key => [key, qualityTemplate[key]]));
    const candidates = role.candidates.map(candidate => {
      const index = qualityTemplate.candidates.findIndex(c => c.id === candidate.id);
      if (index === -1) return candidate;
      const old = legacyCandidates[index]; const current = qualityTemplate.candidates[index];
      const oldFields = { ...old, intentDefinition: old.description };
      const updates = Object.fromEntries((Object.keys(oldFields) as (keyof typeof oldFields)[]).filter(key => same(candidate[key], oldFields[key])).map(key => [key, current[key]]));
      return { ...candidate, ...updates } as Candidate;
    });
    return { ...role, ...patch, candidates };
  });
}
