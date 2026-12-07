import type { DemoStore, DemoTable } from './demoStore';

type CompanyConfig = { name: string; database: string; analyst: string; advisor: string; scope: string; model: string; provider: string; tables: DemoTable[]; terms: [string, string, string][] };
function table(name: string, label: string, fields: [string, string, string][]): DemoTable {
  return { name, label, selected: true, columns: fields.map(([name, label, sample], i) => ({ name, label, sample, type: 'varchar(100)', key: i === 0, nullable: false })) };
}
const presets: Record<string, CompanyConfig> = {
  'galaxy-tech': {
    name: '星河科技', database: 'galaxy_support_demo', analyst: '产品与技术分析助手', advisor: '产品服务顾问', scope: '产品版本、服务套餐、客户工单和技术支持', model: 'deepseek-chat', provider: 'deepseek',
    tables: [table('support_ticket', '技术支持工单', [['ticket_no', '工单编号', 'TICKET-DEMO-001'], ['product_name', '产品名称', '协作平台'], ['status', '工单状态', '处理中']]), table('product_plan', '产品服务套餐', [['plan_code', '套餐编号', 'PLAN-DEMO-01'], ['plan_name', '套餐名称', '企业版'], ['monthly_price', '每月价格', '199.00']])],
    terms: [['工单进度', '客户技术问题的受理、排查和处理阶段。', '工单状态、支持进度'], ['套餐价格', '所选产品版本和服务人数对应的演示费用。', '报价、服务费用']],
  },
  'voyage-commerce': {
    name: '远航电商', database: 'voyage_orders_demo', analyst: '订单售后分析助手', advisor: '电商服务顾问', scope: '商品、订单、物流和售后退款', model: 'qwen-plus', provider: 'qwen',
    tables: [table('sales_order', '商品订单', [['order_no', '订单编号', 'ORDER-DEMO-001'], ['product_name', '商品名称', '演示商品'], ['status', '订单状态', '待收货']]), table('after_sales', '售后退款记录', [['request_no', '售后编号', 'RETURN-DEMO-001'], ['order_no', '关联订单', 'ORDER-DEMO-001'], ['refund_status', '退款状态', '审核中']])],
    terms: [['退款进度', '退款申请从提交、审核到退款完成的处理阶段。', '退款状态、售后进度'], ['退货条件', '商品可申请退货的时间、状态和凭证要求。', '退货规则、退换货要求']],
  },
  '安心-finance': {
    name: '安信金融', database: 'anxin_transactions_demo', analyst: '账户交易分析助手', advisor: '金融服务顾问', scope: '账户服务、交易状态和金融产品', model: 'deepseek-v3', provider: 'deepseek',
    tables: [table('transaction_record', '交易记录', [['transaction_no', '交易编号', 'TX-DEMO-001'], ['channel', '交易渠道', '手机银行'], ['status', '交易状态', '处理中']]), table('account_service', '账户服务记录', [['request_no', '服务编号', 'ACCOUNT-DEMO-001'], ['service_type', '服务类型', '账户信息变更'], ['status', '办理状态', '待受理']])],
    terms: [['到账状态', '交易在受理、清算和到账环节中的当前状态。', '转账进度、交易状态'], ['风险等级', '金融产品风险分类的演示说明，具体以正式产品文件为准。', '产品风险、风险分类']],
  },
  'bright-people': {
    name: '智汇人力', database: 'bright_recruitment_demo', analyst: '招聘人事分析助手', advisor: '招聘员工服务顾问', scope: '岗位、候选人、面试安排和员工服务', model: 'qwen-turbo', provider: 'qwen',
    tables: [table('job_opening', '招聘岗位', [['job_no', '岗位编号', 'JOB-DEMO-001'], ['job_title', '岗位名称', '前端工程师'], ['location', '工作地点', '上海']]), table('interview_record', '面试安排', [['interview_no', '面试编号', 'INTERVIEW-DEMO-001'], ['job_no', '关联岗位', 'JOB-DEMO-001'], ['status', '面试状态', '待确认']])],
    terms: [['招聘进度', '岗位需求、简历筛选、面试和录用的处理阶段。', '招聘状态、录用进度'], ['入职材料', '员工办理入职手续所需资料的演示清单。', '入职资料、报到材料']],
  },
};

export function companyDemoConfig(base: DemoStore, companyId: string): DemoStore {
  const preset = presets[companyId];
  if (!preset) return base;
  return {
    ...base, companyConfigVersion: 1,
    models: base.models.map(model => ({ ...model, name: preset.model, provider: preset.provider })),
    sources: base.sources.map(source => ({ ...source, name: `${preset.name}业务库 · 演示`, database: preset.database, tables: structuredClone(preset.tables) })),
    agents: base.agents.map(agent => ({ ...agent, name: agent.id === 'demo-analyst' ? preset.analyst : preset.advisor, description: `处理${preset.scope}相关的问题。`, tags: preset.scope, prompts: agent.prompts.map(prompt => ({ ...prompt, name: agent.id === 'demo-analyst' ? `${preset.name}数据查询规则` : `${preset.name}业务说明规则`, content: agent.id === 'demo-analyst' ? `查询${preset.scope}时，先确认业务编号、时间和查询范围；使用本公司所选数据表，说明查询条件，缺少信息时先询问用户。` : `围绕${preset.scope}解释本公司的业务名词和服务规则，先给出清楚的说明，再说明适用条件。` })) })),
    terms: base.terms.map((term, i) => ({ ...term, name: preset.terms[i][0], description: preset.terms[i][1], synonyms: preset.terms[i][2] })),
  };
}

function sameData(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const left = a as Record<string, unknown>, right = b as Record<string, unknown>;
  return Object.keys(left).length === Object.keys(right).length && Object.keys(left).every(key => Object.hasOwn(right, key) && sameData(left[key], right[key]));
}

export function upgradeCompanyDemoConfig(saved: DemoStore, legacy: DemoStore, companyId: string): DemoStore {
  if (!presets[companyId] || saved.companyConfigVersion === 1) return saved;
  const next = companyDemoConfig(legacy, companyId);
  // Replace only untouched generic examples. Keep edits, additions and deletions.
  const upgrade = <T extends { id: string }>(items: T[], oldItems: T[], newItems: T[]) => items.map(item => {
    const old = oldItems.find(old => old.id === item.id), replacement = newItems.find(next => next.id === item.id);
    return old && replacement && sameData(item, old) ? replacement : item;
  });
  return { ...saved, companyConfigVersion: 1, agents: upgrade(saved.agents, legacy.agents, next.agents), models: upgrade(saved.models, legacy.models, next.models), sources: upgrade(saved.sources, legacy.sources, next.sources), terms: upgrade(saved.terms, legacy.terms, next.terms) };
}
