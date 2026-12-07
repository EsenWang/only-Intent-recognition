export type Method = 'txt-2-sql' | 'txt-2-api' | 'rag';
export type SolutionConfig = { method: Method; testCount: number };
export type Solution = { id: string; name: string; provider: string; mark: string; color: string; description: string; tasks: string[]; example: string; url: string; config?: SolutionConfig };
export const storageKey = 'intent-studio-solutions-v2';
export const solutionsStorageKey = (companyId: string) => `intent-studio-company-${encodeURIComponent(companyId)}-solutions-v2`;
export function singleSolutionIds(ids: readonly string[] = []): string[] {
  const id = ids.find(value => value.trim());
  return id ? [id.trim()] : [];
}
export const methods: { value: Method; name: string; description: string }[] = [
  { value: 'txt-2-sql', name: 'txt 2 sql', description: '根据用户的问题查询业务数据。' },
  { value: 'txt-2-api', name: 'txt 2 api', description: '根据用户的需求调用业务服务。' },
  { value: 'rag', name: 'rag', description: '从已有资料中检索相关内容。' },
];

export function restoreConfig(raw: unknown, id: string): SolutionConfig {
  const value = typeof raw === 'object' && raw !== null ? raw as Record<string, unknown> : {};
  const fallback = methods.find(method => method.value === id)?.value ?? 'rag';
  return {
    method: methods.find(method => method.value === value.method)?.value ?? fallback,
    testCount: typeof value.testCount === 'number' && Number.isInteger(value.testCount) && value.testCount >= 1 && value.testCount <= 100 ? value.testCount : 3,
  };
}

const defaultSolutions: Solution[] = [
  { id: 'txt-2-sql', name: 'txt 2 sql', provider: '', mark: 'SQL', color: 'blue',
    description: '把用户的问题转成数据查询，查找订单、交易或业务记录。',
    tasks: ['查询订单或交易状态', '统计销量、金额和业务数量', '按时间和条件查找记录'],
    example: '查询这个月已经完成退款的订单数量。', url: '' },
  { id: 'txt-2-api', name: 'txt 2 api', provider: '', mark: 'API', color: 'purple',
    description: '根据用户的需求调用业务服务，办理预约、申请或信息修改。',
    tasks: ['提交退换货或请假申请', '预约面试、演示或服务', '修改订单或联系人信息'],
    example: '把这次面试改到下周一下午三点。', url: '' },
  { id: 'rag', name: 'rag', provider: '', mark: 'RAG', color: 'green',
    description: '从已有资料中查找相关内容，回答规则、流程和产品问题。',
    tasks: ['查询产品说明和使用指南', '解答退换货、费用和办理规则', '查找岗位要求和公司制度'],
    example: '根据售后规则，告诉我退货需要准备哪些材料。', url: '' },
];

export function validLink(value: string) {
  try { return ['http:', 'https:'].includes(new URL(value).protocol); } catch { return false; }
}

export function restoreSolutions(companyId: string): Solution[] {
  try {
    // Preserve the older shared configuration in Jiangyin, where the merged Demo originated.
    const raw = localStorage.getItem(solutionsStorageKey(companyId)) ?? (companyId === 'manufacturing-demo' ? localStorage.getItem(storageKey) : null);
    const saved: unknown = JSON.parse(raw ?? 'null');
    if (Array.isArray(saved)) {
      const ids = new Set<string>();
      return saved.filter((item): item is Solution => {
        if (!item || typeof item !== 'object' ||
          !['id', 'name', 'provider', 'mark', 'color', 'description', 'example', 'url'].every(key => typeof item[key] === 'string') ||
          !item.id.trim() || !item.name.trim() || ids.has(item.id) ||
          !Array.isArray(item.tasks) || !item.tasks.every((task: unknown) => typeof task === 'string')) return false;
        ids.add(item.id);
        return true;
      }).map(item => ({ ...item, url: validLink(item.url) ? item.url : '', config: restoreConfig(item.config, item.id) }));
    }
  } catch { /* Use the initial list when saved data cannot be read. */ }
  const sqlDescriptions: Record<string, string> = {
    'manufacturing-demo': '把质检问题转成数据查询，查看批次检验、合格率和缺陷追溯。',
    'galaxy-tech': '查询产品版本、服务套餐、客户工单和技术支持记录。',
    'voyage-commerce': '查询商品、订单、物流和售后退款记录。',
    '安心-finance': '查询账户服务、交易状态和金融产品记录。',
    'bright-people': '查询岗位、候选人、面试安排和员工服务记录。',
  };
  return defaultSolutions.map(item => ({ ...item, description: item.id === 'txt-2-sql' ? sqlDescriptions[companyId] ?? item.description : item.description, tasks: [...item.tasks] }));
}

