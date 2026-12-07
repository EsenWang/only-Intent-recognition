import type { RecognitionStandard, RecognitionSettings } from './recognition';
export type Candidate = { id: string; domain: string; action: string; business: string; name: string; description: string; hint: 'readonly_api' | 'rag' | 'dialogue' | 'workflow'; keywords: string[]; intentDefinition?: string; examples?: string[]; requiredInfo?: string[]; solutionIds?: string[]; solutionEndpoints?: Record<string, string>; agentId?: string; modelId?: string; standard?: RecognitionStandard; isFallback?: boolean };
export type Role = { id: string; name: string; en: string; category: string; description: string; color: string; icon: string; scenarios: string[]; query: string; history: string; candidates: Candidate[]; sampleProfile?: string; sampleSummary?: string; recognition?: RecognitionSettings };
const c = (domain: string, action: string, business: string, name: string, description: string, hint: Candidate['hint'], keywords: string[]): Candidate => ({ id: `${domain}.${action}`, domain, action, business, name, description, hint, keywords });
export const hintLabels = { readonly_api: '只读查询', rag: '知识检索', dialogue: '对话生成', workflow: '业务流程' };
export const roles: Role[] = [
  { id: 'support', name: '客服', en: 'Customer Support', category: '客户服务', description: '理解用户诉求，让每一次咨询找到合适的处理方向。', color: 'green', icon: 'headset', scenarios: ['状态查询', '规则咨询', '投诉反馈'], query: '我昨天申请的提现还没到账，能帮我查一下现在的状态吗？', history: '用户上一轮表示：昨天申请了一笔提现，订单号 WD20261007001。', candidates: [
    c('payment_withdrawal','readonly_status_lookup','提现服务','查询提现状态','用户想了解本人提现进度、到账情况或订单状态。','readonly_api',['提现','到账','进度','状态','withdrawal']),
    c('payment_withdrawal','explain_rule','提现服务','咨询提现规则','用户询问提现时效、限额、手续费或申请条件。','rag',['提现','多久','时效','限额','手续费','规则']),
    c('payment_withdrawal','troubleshoot_failure','提现服务','排查提现失败','用户需要理解失败原因并获得解决方法。','rag',['提现','失败','原因','退回','怎么办']),
    c('account','troubleshoot_access','账户服务','解决登录问题','识别无法登录、验证码异常和账户访问问题。','rag',['登录','验证码','密码','账户','账号']),
    c('customer_feedback','handle_complaint','客户反馈','处理投诉反馈','识别不满、投诉与服务体验反馈。','workflow',['投诉','不满','差劲','反馈','客服态度']),
    c('customer_service','human_handoff','人工服务','请求转接人工','用户明确要求人工客服或升级处理。','workflow',['人工','真人','转接','专员']),
    c('conversation','greeting_empathy','日常沟通','问候与情绪安抚','回应问候、感谢以及用户的焦虑情绪。','dialogue',['你好','谢谢','着急','担心','hello'])
  ] },
  { id: 'recruiter', name: '招聘者', en: 'Recruiting', category: '人才与组织', description: '读懂求职需求，连接岗位、候选人与面试安排。', color: 'purple', icon: 'recruiter', scenarios: ['岗位咨询', '简历匹配', '面试安排'], query: '我有三年前端开发经验，想了解你们的前端岗位要求，以及怎么投简历？', history: '候选人表示希望在上海工作，可在一个月内到岗。', candidates: [
    c('job','explain_requirements','岗位信息','咨询岗位要求','了解岗位职责、技能要求、工作地点等信息。','rag',['岗位','要求','职责','前端','工作地点']),
    c('candidate','profile_match','候选人评估','匹配候选人背景','根据工作经验与技能初步匹配岗位。','workflow',['经验','技能','匹配','背景','简历']),
    c('application','explain_submission','应聘流程','咨询投递方式','了解简历投递入口、材料与招聘流程。','rag',['投递','投简历','应聘','材料','申请']),
    c('interview','schedule_interview','面试安排','安排或调整面试','识别预约、改期与取消面试需求。','workflow',['面试','预约','改期','时间','取消']),
    c('application','readonly_status_lookup','应聘进度','查询招聘进度','查询简历处理、面试反馈或录用状态。','readonly_api',['进度','反馈','录用','状态','结果']),
    c('compensation','explain_benefits','薪酬福利','咨询薪资福利','解释薪资范围、社保与岗位福利。','rag',['工资','薪资','福利','社保','待遇'])
  ] },
  { id: 'sales', name: '销售顾问', en: 'Sales Consulting', category: '商业与增长', description: '识别购买意向，将产品咨询转化为下一步行动。', color: 'orange', icon: 'sales', scenarios: ['产品推荐', '报价咨询', '购买意向'], query: '我们团队有20个人，想了解企业版的价格，能安排一次产品演示吗？', history: '客户关注团队协作功能，计划本季度采购。', candidates: [
    c('product','recommend_solution','产品方案','推荐产品方案','根据使用场景和需求推荐合适的产品。','rag',['产品','方案','团队','功能','推荐']),
    c('pricing','explain_quote','价格报价','咨询价格报价','识别预算、折扣、套餐与报价需求。','rag',['价格','报价','预算','折扣','套餐']),
    c('sales','schedule_demo','销售跟进','预约产品演示','用户希望体验、试用或预约演示。','workflow',['演示','试用','体验','预约']),
    c('purchase','capture_intent','采购需求','确认采购意向','识别采购计划、规模与决策时间。','workflow',['购买','采购','企业版','合同','下单']),
    c('product','compare_options','产品比较','比较产品与方案','解释版本差异与不同方案的适用性。','rag',['区别','对比','比较','版本']),
    c('sales_order','readonly_status_lookup','销售订单','查询订单进度','查询合同、订单与交付进度。','readonly_api',['订单','交付','进度','状态'])
  ] },
  { id: 'commerce', name: '电商客服', en: 'E-commerce Support', category: '客户服务', description: '围绕商品与订单，快速分辨售前、售中和售后诉求。', color: 'blue', icon: 'commerce', scenarios: ['物流查询', '退换货', '商品咨询'], query: '我的订单已经三天没更新物流了，可以查一下快递到哪了吗？', history: '用户已提供订单号 EC20261005008。', candidates: [
    c('shipping','readonly_status_lookup','物流服务','查询物流进度','了解发货状态、快递位置与预计送达时间。','readonly_api',['物流','快递','发货','到哪','送达']),
    c('after_sales','request_return','售后服务','申请退换货','识别退货、换货与售后申请需求。','workflow',['退货','换货','售后','退换']),
    c('refund','readonly_status_lookup','退款服务','查询退款进度','了解退款处理状态和到账进度。','readonly_api',['退款','到账','进度']),
    c('product','explain_details','商品信息','咨询商品信息','解释尺寸、规格、材质与使用方式。','rag',['尺码','尺寸','规格','材质','商品']),
    c('order','modify_order','订单服务','修改或取消订单','识别收货地址修改与订单取消需求。','workflow',['取消','地址','修改','订单']),
    c('promotion','explain_offer','促销活动','咨询优惠活动','了解优惠券、活动规则与促销资格。','rag',['优惠','优惠券','活动','折扣'])
  ] },
  { id: 'technical', name: '技术支持', en: 'Technical Support', category: '客户服务', description: '从问题描述中识别故障类型和所需的技术帮助。', color: 'slate', icon: 'technical', scenarios: ['故障排查', '接入指导', '工单进度'], query: '我已经完成授权，但还是无法访问服务，应该怎么排查？', history: '用户正在首次接入服务。', candidates: [
    c('technical_issue','troubleshoot_error','故障处理','排查技术故障','根据错误信息和运行环境提供排查建议。','rag',['错误','报错','故障','403','失败','排查']),
    c('integration','explain_setup','产品接入','指导接入配置','解答服务接入与环境配置问题。','rag',['接口','api','接入','配置','sdk']),
    c('access','troubleshoot_permission','权限认证','排查认证权限','识别密钥、授权与访问权限问题。','rag',['密钥','权限','授权','认证','403']),
    c('ticket','readonly_status_lookup','支持工单','查询工单进度','查询支持工单状态与处理进展。','readonly_api',['工单','进度','状态']),
    c('incident','report_bug','问题反馈','提交缺陷反馈','收集可复现问题并提交反馈。','workflow',['bug','缺陷','反馈','复现']),
    c('technical_service','human_handoff','专家支持','转接技术专家','识别需要技术人员进一步处理的请求。','workflow',['专家','工程师','人工','远程'])
  ] },
  { id: 'hr', name: '人事专员', en: 'Human Resources', category: '人才与组织', description: '整理员工咨询，让制度、假勤与人事流程清晰可达。', color: 'rose', icon: 'hr', scenarios: ['假勤咨询', '薪资社保', '入离职'], query: '我想下周请三天年假，需要走什么审批流程？', history: '员工已入职两年。', candidates: [
    c('leave','explain_policy','假勤管理','咨询假勤制度','解释年假、病假、调休与考勤制度。','rag',['年假','病假','调休','请假','考勤']),
    c('leave','submit_application','假勤管理','发起请假申请','识别请假时间与申请审批需求。','workflow',['请','申请','审批','流程']),
    c('payroll','explain_payslip','薪资管理','咨询工资明细','解释薪资构成、发放时间与工资单。','rag',['工资','薪资','工资单','奖金']),
    c('benefits','explain_insurance','员工福利','咨询社保福利','解释社保、公积金与员工福利。','rag',['社保','公积金','福利']),
    c('employment','explain_onboarding','人事流程','咨询入离职流程','解释入职、离职、转正与所需材料。','rag',['入职','离职','转正','材料']),
    c('employee_document','request_certificate','人事证明','申请人事证明','识别在职证明与收入证明需求。','workflow',['证明','在职','收入证明'])
  ] },
  { id: 'admin', name: '行政助理', en: 'Office Administration', category: '人才与组织', description: '识别办公服务需求，协调资源与日常行政事项。', color: 'yellow', icon: 'admin', scenarios: ['资源预约', '用品申领', '费用报销'], query: '明天下午两点需要一个能容纳十人的会议室，可以帮我预约吗？', history: '会议预计持续一个小时，需要投影设备。', candidates: [
    c('office_resource','book_meeting_room','办公资源','预约会议室','识别会议室预约、时间与设备需求。','workflow',['会议室','预约','会议','投影']),
    c('office_supply','request_supplies','办公用品','申领办公用品','识别办公耗材、设备与用品申请。','workflow',['用品','耗材','申领','设备']),
    c('expense','explain_reimbursement','费用管理','咨询报销规则','解释费用报销标准、流程和票据要求。','rag',['报销','发票','费用','标准']),
    c('travel','request_booking','差旅服务','申请差旅安排','识别出差、机票和酒店预订需求。','workflow',['出差','机票','酒店','差旅']),
    c('facility','report_repair','设施管理','提交设施报修','识别办公设施故障与维修请求。','workflow',['维修','报修','坏了','空调']),
    c('office_policy','explain_policy','行政制度','咨询行政制度','解释访客、停车、门禁等制度。','rag',['访客','停车','门禁','制度'])
  ] },
  { id: 'finance', name: '金融服务顾问', en: 'Financial Services', category: '商业与增长', description: '区分账户、交易与产品咨询，明确金融服务需求。', color: 'mint', icon: 'finance', scenarios: ['交易查询', '产品咨询', '账户服务'], query: '我的转账还没有到账，能查询一下交易状态吗？', history: '用户表示今天上午发起了一笔跨行转账。', candidates: [
    c('transaction','readonly_status_lookup','交易服务','查询交易状态','查询转账、到账与交易处理状态。','readonly_api',['转账','到账','交易','状态']),
    c('financial_product','explain_features','产品咨询','了解产品规则','解释产品条款、费用与适用条件。','rag',['产品','条款','费用','规则']),
    c('account','explain_service','账户服务','咨询账户业务','解释开户、账户信息与服务流程。','rag',['开户','账户','资料','流程']),
    c('card','report_loss','银行卡服务','申请挂失处理','识别卡片丢失、盗用与挂失需求。','workflow',['挂失','丢失','盗用','银行卡']),
    c('transaction','troubleshoot_failure','交易服务','排查交易异常','解释交易失败或异常的处理方法。','rag',['失败','异常','原因','怎么办']),
    c('financial_service','human_handoff','专员服务','联系服务专员','识别人工服务与专员协助需求。','workflow',['人工','专员','顾问','联系'])
  ] }
];
export const categories = ['全部职位', '客户服务', '人才与组织', '商业与增长', '质量管理'];
