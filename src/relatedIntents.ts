import type { Candidate } from './data';

/**
 * 主意图之外的「疑似诉求」。
 * 它不是判定结果，只是一条召回线索：告诉业务员这句话里可能还有别的事。
 */
export type RelatedIntent = {
  id: string;
  name: string;
  business: string;
  probability: number;
  /** 业务分组在链路里的大致位置，按分组在意图配置中首次出现的顺序推断 */
  stage: number;
};

/** 低于这个概率的候选当噪声丢掉 */
export const RELATED_MIN_SCORE = 0.05;
/** 与主意图的阶段差小于这个值，视为同一件事的相邻环节，不作为独立诉求 */
export const RELATED_MIN_STAGE_GAP = 2;
/** 一次识别输出的意图总数上限（含主意图） */
export const RELATED_MAX_INTENTS = 3;

const businessOf = (candidate: Candidate) => (candidate.business || '').trim() || '未分组';

/** 业务分组在意图配置里首次出现的顺序，当作链路阶段号。 */
function stageIndex(candidates: Candidate[]) {
  const stageOf = new Map<string, number>();
  for (const candidate of candidates) {
    const business = businessOf(candidate);
    if (!stageOf.has(business)) stageOf.set(business, stageOf.size);
  }
  return stageOf;
}

/**
 * 服务端多意图链路给出的附加诉求（先做「是否还有第二诉求」判断，命中后归因一次）。
 * 返回 null 表示这次没有服务端结果，调用方应退回概率分布召回。
 */
export function relatedFromServer(list: unknown, candidates: Candidate[]): RelatedIntent[] | null {
  if (!Array.isArray(list) || !list.length) return null;
  const stageOf = stageIndex(candidates);
  const picked: RelatedIntent[] = [];
  for (const item of list) {
    const id = typeof item?.id === 'string' ? item.id : '';
    const candidate = candidates.find(c => c.id === id);
    if (!candidate) continue;
    const probability = Number(item?.probability ?? item?.confidence ?? 0);
    if (!Number.isFinite(probability) || probability <= 0) continue;
    const business = businessOf(candidate);
    picked.push({ id: candidate.id, name: candidate.name, business, probability, stage: stageOf.get(business) ?? 0 });
    if (picked.length >= RELATED_MAX_INTENTS - 1) break;
  }
  return picked.length ? picked : null;
}

/**
 * 判断一句话里是否还有主意图之外的其他诉求。
 *
 * 不做句法拆解，只从识别模型返回的完整概率分布里召回：主意图取最高分保持不变，
 * 其余候选必须同时满足四条才视为「疑似还有诉求」——
 *   1. 与主意图不同业务分组：同组的高分只是「这一件事属于哪个细分」，不是第二件事
 *   2. 概率不低于 minScore：再低就是噪声
 *   3. 不是兜底意图：兜底表示「没听懂」，不是「另一件事」
 *   4. 与主意图的业务分组在链路上不相邻：相邻环节通常是同一笔交易的上下游，合在一个待办里更合适
 *
 * 阶段号取业务分组在意图配置里首次出现的顺序。用户排分组的顺序通常就是业务链路的顺序，
 * 因此不需要按行业硬编码阶段表，换客户也能自动适配。
 */
export function detectRelatedIntents(
  probabilities: Record<string, number>,
  candidates: Candidate[],
  options: { minScore?: number; minStageGap?: number; maxIntents?: number } = {},
): RelatedIntent[] {
  const minScore = options.minScore ?? RELATED_MIN_SCORE;
  const minStageGap = options.minStageGap ?? RELATED_MIN_STAGE_GAP;
  const maxIntents = Math.max(1, options.maxIntents ?? RELATED_MAX_INTENTS);

  if (maxIntents === 1) return [];

  const stageOf = stageIndex(candidates);

  const ranked = candidates
    .map(candidate => ({ candidate, probability: probabilities[candidate.id] ?? 0 }))
    .sort((a, b) => b.probability - a.probability);

  const main = ranked[0];
  // 主意图都落到兜底，说明这句话没听懂，这时不该再去猜「还有别的事」
  if (!main || main.probability <= 0 || main.candidate.isFallback) return [];

  const mainBusiness = businessOf(main.candidate);
  const mainStage = stageOf.get(mainBusiness) ?? 0;
  const related: RelatedIntent[] = [];

  for (const { candidate, probability } of ranked.slice(1)) {
    if (related.length >= maxIntents - 1) break;
    if (candidate.isFallback) continue;
    if (probability < minScore) continue;
    const business = businessOf(candidate);
    if (business === mainBusiness) continue;
    const stage = stageOf.get(business) ?? 0;
    if (Math.abs(stage - mainStage) < minStageGap) continue;
    related.push({ id: candidate.id, name: candidate.name, business, probability, stage });
  }

  return related.sort((a, b) => b.probability - a.probability);
}
