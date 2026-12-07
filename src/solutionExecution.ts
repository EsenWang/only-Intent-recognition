import type { Match } from './matcher';
import type { RunResult, SolutionAnswer, SolutionCitation } from './conversations';
import { restoreConfig, singleSolutionIds, type Solution } from './solutions';
import { attachExecution, type DemoStore } from './demoStore';

export function demoSolutionAnswer(solution: Solution, match: Match, result: RunResult): string {
  const method = restoreConfig(solution.config, solution.id).method;
  const intent = `${match.business} ${match.name}`;
  const price = /价格|报价|套餐|费用|薪资|工资/.test(intent);
  const appointment = /预约|安排|面试|演示/.test(intent);
  const scope = `针对“${result.query}”，${match.business} · ${match.name}的处理结果如下：`;
  const source = match.execution?.solutionSources[solution.id];
  if (result.testOptions?.nl2sqlOnly) {
    if (method !== 'txt-2-sql') return `${scope}\n\n本轮已开启“仅 NL2SQL”，请选择 SQL 查询方法。`;
    const preferred = /缺陷|追溯/.test(match.name) ? 'paint_defect_detail' : /合格率|不良率/.test(match.name) ? 'paint_product_shift_stats' : 'final_inspection_record';
    const tables = source?.tableNames ?? [];
    const table = tables.includes(preferred) ? preferred : tables[0];
    if (!source?.name || !table || !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(table)) return `${scope}\n\n请先选择可用的数据源及数据表，再生成 SQL 演示。`;
    return `${scope}\n\nSQL 示例：\nSELECT *\nFROM ${table}\nLIMIT 20;\n\n本轮仅展示固定 SQL 样例，尚未根据问题生成实际筛选条件，也未执行查询。`;
  }
  if (method === 'txt-2-sql' && match.execution) {
    if (!source?.name) return `${scope}\n\n尚未选择可用的数据连接。请在“解决方法 → 当前 SQL 方法 → 数据连接”中选择一个连接后重新测试。`;
    if (!source.tables.length) return `${scope}\n\n当前连接没有选择数据表，请在数据连接的“表结构”中勾选允许查询的表后重新测试。`;
    if (/质检|检验|质量|合格|不良/.test(intent)) {
      const defects = /追溯|缺陷|原因/.test(match.name);
      const requiredTable = source.tableNames ? defects ? 'paint_defect_detail' : /合格率|不良率/.test(match.name) ? 'paint_product_shift_stats' : 'final_inspection_record' : defects ? '不合格记录' : '批次检验报告';
      const available = source.tableNames ?? source.tables;
      // Older synthetic Demo connections remain usable alongside the aligned schema.
      const legacyTable = defects ? 'defect_record' : 'inspection_report';
      if (!available.includes(requiredTable) && !(source.tableNames && source.tables.includes(defects ? '不合格记录' : '批次检验报告') && available.includes(legacyTable))) return `${scope}\n\n当前演示需要“${requiredTable}”表，请在数据连接的表结构中选择该表后重新测试。`;
      return `${scope}\n\n${defects ? '演示批次：DEMO-20261012-01\n缺陷示例：表面划痕 12 件。\n已关联批次检验报告，可继续查看该批次的检验数量和结果。' : '演示批次：DEMO-20261012-01\n产品：汽车保险杠\n检验数量：1,000 件\n合格数量：980 件\n不合格数量：20 件\n合格率：98%\n不良率：2%'}\n\n以上为固定样例，用于展示查询结果，不代表实际批次。`;
    }
  }
  if (method === 'rag' && match.execution) {
    const terms = (match.execution.businessTerms ?? []).filter(t => [t.name, ...t.synonyms.split(/[,，、]/)].some(word => word && result.query.includes(word)));
    if (terms.length) return `${scope}\n\n${terms.map(t => `${t.name}：${t.description}`).join('\n\n')}`;
    if (/检验标准/.test(intent)) return `${scope}\n\n检验标准应明确产品、检验项目和标准版本。\n演示检查项目：外观是否存在划痕、尺寸是否在规定范围内。\n请提供产品和标准版本，以便确认具体判定条件。\n\n此处为规则说明样例，不作为实际检验依据。`;
  }
  if (method === 'txt-2-sql') {
    const content = price
      ? '已查询到两种套餐：\n标准版：99 元/人/月，包含基础协作与权限管理。\n企业版：199 元/人/月，包含高级权限与专属支持。\n30 人团队的月度费用分别为 2,970 元和 5,970 元。'
      : appointment ? '已查询到可预约时间：\n下周一 10:00、下周二 14:00、下周三 15:30。\n请选一个方便的时间，以便继续安排。'
      : '已查询到相关业务记录：\n当前状态：处理中。\n最近更新：资料已收到，正在核对。\n预计两个工作日内完成，请留意后续通知。';
    return `${scope}\n\n${content}`;
  }
  if (method === 'txt-2-api') {
    const content = price
      ? '已提交报价申请，需求为团队采购及套餐咨询。\n当前状态：等待销售顾问处理。\n顾问将进一步确认使用人数、所需功能和采购时间，再提供正式报价。'
      : appointment ? '预约申请已提交。\n当前状态：等待工作人员确认。\n工作人员将联系您确认时间和参加方式，确认后发送预约通知。'
      : '业务处理申请已提交。\n当前状态：等待受理。\n请留意后续通知；如需补充资料，工作人员会与您联系。';
    return `${scope}\n\n${content}`;
  }
  const content = price
    ? '根据产品套餐说明，选择方案时可以重点比较团队人数、权限管理和协作需求。\n如果主要需要日常协作，可以考虑标准版；如果需要分级权限、统一管理或专属支持，可以考虑企业版。\n请补充预计使用人数和必须具备的功能，以便确定适合的套餐。'
    : appointment ? '预约前需要确认姓名、联系方式、希望安排的时间和参与人员。\n工作人员确认后会发送通知；如需改期，请提前说明新的时间。'
    : /方案|产品|功能/.test(intent) ? '根据产品使用指南，可先列出团队人数、使用场景和核心功能需求。\n日常协作可从基础方案开始；涉及多人权限、跨部门管理和统一配置时，可以考虑企业方案。\n请告诉我最需要的功能，我可以进一步帮助您比较。'
    : '根据相关服务说明，办理前请准备业务记录编号和必要的身份或订单信息。\n提交后可通过进度查询了解处理状态；如资料不完整，需要先补充再继续办理。\n您可以说明目前遇到的具体问题，我会进一步帮您梳理。';
  return `${scope}\n\n${content}`;
}

async function requestSolutionResult(solution: Solution, match: Match, result: RunResult, signal: AbortSignal, companyId?: string, followUpOf?: string): Promise<{ answer: string; status: string; references?: SolutionCitation[]; fallback?: boolean; demo?: boolean; error?: {code:string;message:string} | null; adapterSnapshot?: Record<string,unknown>; taskId?: string; externalRequestId?: string }> {
  signal.throwIfAborted();
  const requestId=crypto.randomUUID();
  try {
  const response = await fetch('/api/handling', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
    body: JSON.stringify({ request_id: requestId, ...(companyId ? {company_id:companyId,solution_id:solution.id} : {}), handler_id: restoreConfig(solution.config, solution.id).method,
      input: { query: result.query, intent_id: match.id, intent_name: match.name, business: match.business, options: result.testOptions, context: result.context, resources: match.execution, ...(followUpOf ? { follow_up_of: followUpOf } : {}) } }) });
  const record = await response.json();
  if(!response.ok) return {answer:record.error?.message??'处理请求被拒绝。',status:'failed',error:record.error??{code:'handling_rejected',message:'处理请求被拒绝。'},...(record.id?{taskId:record.id}:{})};
  if(!['succeeded','needs_human','failed','unknown','pending'].includes(record.status)) throw new Error('处理响应状态无效。');
  return { answer: record.answer ?? record.error?.message ?? '处理尚未完成，请核对任务。', status: record.status, error:record.error??null, ...(Array.isArray(record.references)&&record.references.length?{references:record.references as SolutionCitation[]}:{}), ...(record.adapter_snapshot?{adapterSnapshot:record.adapter_snapshot}:{}), fallback: record.source === 'fallback_fixture', demo: record.source === 'test_fixture' || record.source === 'fallback_fixture', ...(record.id ? { taskId: record.id } : {}), ...(record.external_request_id ? { externalRequestId: record.external_request_id } : {}) };
  } catch(e) {
    signal.throwIfAborted();
    return {answer:'处理请求未能确认结果，请按任务ID核对，不要直接重试。',status:'unknown',taskId:requestId,error:{code:'handling_response_unknown',message:e instanceof Error?e.message:'处理响应不可用'}};
  }
}

export async function requestSolutionAnswer(solution: Solution, match: Match, result: RunResult, signal: AbortSignal): Promise<string> {
  return (await requestSolutionResult(solution, match, result, signal)).answer;
}

export async function requestSolutionFollowUpAnswer(solution: Solution, match: Match, result: RunResult, followUp: string, signal: AbortSignal, companyId?: string, previousTaskId?: string): Promise<SolutionAnswer> {
  const query = followUp.trim();
  if (!query) throw new Error('请输入补充信息。');
  const followUpResult = { ...result, query };
  const method = restoreConfig(solution.config, solution.id).method;
  return {
    id: crypto.randomUUID(), matchId: match.id, business: match.business, intentName: match.name,
    solutionId: solution.id, solutionName: solution.name, method,
    ...await requestSolutionResult(solution, match, followUpResult, signal, companyId, previousTaskId), createdAt: Date.now(),
  };
}

export async function requestManualSolutionAnswer(solution: Solution, match: Match, result: RunResult, store: DemoStore, selection: { agentId: string; modelId: string }, signal: AbortSignal, companyId?: string): Promise<SolutionAnswer> {
  const method = restoreConfig(solution.config, solution.id).method;
  let selectedMatch = match;
  if (method === 'txt-2-sql' && !companyId) {
    const agent = store.agents.find(item => item.id === selection.agentId && item.status === 'published');
    const model = store.models.find(item => item.id === selection.modelId && item.kind !== 'embedding');
    if (!agent) throw new Error('请选择可用的智能体。');
    if (!model) throw new Error('请选择可用的模型。');
    [selectedMatch] = attachExecution([{ ...match, agentId: agent.id, solutionIds: [solution.id] }], store, {
      ...result.testOptions, modelId: model.id, sourceId: result.testOptions?.sourceId || agent.sourceId || undefined,
    });
  }
  return {
    id: crypto.randomUUID(), matchId: match.id, business: match.business, intentName: match.name,
    solutionId: solution.id, solutionName: solution.name, method,
    ...(method === 'txt-2-sql' && !companyId ? { agentId: selection.agentId, modelId: selection.modelId, execution: selectedMatch.execution } : {}),
    ...await requestSolutionResult(solution, selectedMatch, result, signal, companyId), createdAt: Date.now(),
  };
}

export function handlingDecision(result: RunResult) {
  const scores = result.recognition ? Object.entries(result.recognition.probabilities).map(([id, score]) => ({ id, score })) : result.matches.map(match => ({ id: match.id, score: match.score ?? (result.matches.length === 1 ? 1 : 0) }));
  const ranked = scores.filter(item => Number.isFinite(item.score) && item.score > 0).sort((a, b) => b.score - a.score);
  const [first, second] = ranked;
  const ratio = first ? first.score / (first.score + (second?.score ?? 0)) : 0;
  const needsConfirmation = !!second && first.score <= 1.5 * second.score;
  const candidates = ranked.slice(0, 2).flatMap(item => result.matches.filter(match => match.id === item.id));
  const match = first ? result.matches.find(match => match.id === first.id) : undefined;
  return { match, candidates, ratio, needsConfirmation };
}

export async function requestBoundSolutionAnswers(result: RunResult, solutions: Solution[], signal: AbortSignal, companyId?: string): Promise<SolutionAnswer[]> {
  const decision = handlingDecision(result);
  if (decision.needsConfirmation || !decision.match || decision.match.isFallback) return [];
  const requests = [decision.match].flatMap(match => singleSolutionIds(match.solutionIds).flatMap(id => {
    const solution = solutions.find(item => item.id === id);
    if (!solution || (result.testOptions?.nl2sqlOnly && restoreConfig(solution.config, solution.id).method !== 'txt-2-sql') || !result.solutionStates?.some(state => state.id === id && state.enabled)) return [];
    return [{ match, solution }];
  }));
  return Promise.all(requests.map(async ({ match, solution }) => ({
    id: crypto.randomUUID(), matchId: match.id, business: match.business, intentName: match.name,
    solutionId: solution.id, solutionName: solution.name, method: restoreConfig(solution.config, solution.id).method,
    ...await requestSolutionResult(solution, match, result, signal, companyId), createdAt: Date.now(), automatic: true,
  })));
}
