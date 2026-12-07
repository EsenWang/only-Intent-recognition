import type { Role } from './data';
import type { ContextInput } from './matcher';

type RoleScenario = Pick<ContextInput, 'profile' | 'historicalSummary'> & { title: string };

export const roleScenarios: Record<string, RoleScenario> = {
  support: { title: '提现进度咨询', profile: '陈女士，上海个人客户，已完成实名认证，昨天申请提现 2,000 元。', historicalSummary: '用户此前咨询过提现到账时间，客服告知通常需要 1 至 2 个工作日。' },
  recruiter: { title: '前端岗位与简历投递', profile: '林先生，本科学历，三年前端开发经验，熟悉页面开发与团队协作；意向城市为上海，期望月薪 18,000 至 22,000 元，一个月内可到岗。', historicalSummary: '候选人此前咨询过上海研发岗位，希望了解岗位要求和简历投递流程，尚未投递简历。' },
  sales: { title: '企业采购与演示预约', profile: '王经理，杭州科技公司采购负责人，团队 20 人，计划本季度采购协作工具，年度预算 30,000 元。', historicalSummary: '客户此前了解过基础版，关注权限管理、团队协作与企业版报价。' },
  commerce: { title: '订单物流查询', profile: '赵女士，广州客户，三天前购买了一件外套，订单已发货，收货地址为广州市天河区。', historicalSummary: '用户昨日咨询过发货进度，物流停留在中转站，尚未收到包裹。' },
  technical: { title: '服务访问权限排查', profile: '周先生，企业技术人员，首次接入服务，已完成账户授权与访问配置，当前无法正常访问。', historicalSummary: '用户此前已完成接入配置，现需要检查授权范围和访问权限。' },
  hr: { title: '年假申请咨询', profile: '刘女士，市场部员工，入职两年，今年剩余年假 5 天，计划下周休假 3 天。', historicalSummary: '员工此前咨询过年假余额，尚未提交休假申请。' },
  admin: { title: '会议室预约', profile: '孙先生，产品部员工，组织 10 人项目会议，预计明天下午两点开始，持续一小时，需要投影设备。', historicalSummary: '员工此前询问过会议室容量和设备，尚未完成预约。' },
  finance: { title: '跨行转账进度咨询', profile: '吴女士，个人银行客户，今天上午发起跨行转账 5,000 元，收款人尚未收到款项。', historicalSummary: '用户此前咨询过跨行转账时效，本次希望查询交易处理状态。' },
};

export function scenarioInput(role: Role, input: ContextInput): ContextInput {
  const scenario = roleScenarios[role.id] ?? { title: `${role.name}咨询`, profile: role.sampleProfile || `用户希望咨询${role.name}相关业务。`, historicalSummary: role.sampleSummary || '' };
  return { ...input, query: role.query, profile: scenario.profile, channel: '网页咨询', state: '进行中', currentHistory: role.history, historicalSummary: scenario.historicalSummary, historicalSessionIds: '', historicalRawText: '', preferredLanguage: 'auto', topK: 3 };
}
