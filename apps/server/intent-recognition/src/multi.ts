import { MODEL, criteriaFor, type Config, type Intent, type Json } from './contracts.js';

/**
 * 多意图：接口只支持 choice / score / noul / box 四种问题类型，没有原生的多标签输出，
 * 所以用「一次请求带多个问题 + 命中后再归因一次」实现等价效果：
 *   第 1 次：主意图（已有请求）+ 是否还有第二个诉求的二分类（同一个请求里问，不额外增加往返）
 *   第 2 次：只在剩余候选里做二次归因，一次问第二、第三两个诉求
 * 主意图为兜底、或没有其他候选时直接跳过。
 */
export const MULTI_MAX_RELATED = 2;
/** 二分类判「还有第二个诉求」的最低概率 */
export const GATE_MIN_PROBABILITY = 0.5;
/** 归因结果被采纳的最低概率 */
export const RELATED_MIN_PROBABILITY = 0.3;

const activeOf = (config: Config) => config.intents.filter((i: Intent) => i.enabled && !i.is_fallback);
const nameOf = (i: Intent) => (typeof (i as Json).business === 'string' && String((i as Json).business).trim()) || '未分组';

export function multiEnabled(config: Config) {
  return config.settings.multi_intent !== false;
}

/** 主请求里附带的第二个问题：这句话里是否还有另一件事。候选只给名字，保持这条判断便宜。 */
export function gateQuestion(config: Config, primary: Intent): Json {
  return {
    type: 'choice',
    instructions: {
      task: '判断这句话里除了主意图之外，是否还有另一个独立的业务动作。',
      primary: { id: primary.id, name: primary.name, definition: primary.definition, business: nameOf(primary) },
      known_actions: activeOf(config).filter(i => i.id !== primary.id).map(i => ({ id: i.id, name: i.name })),
      rule: '同一笔交易的连续环节（先报价再出报价单、先询价再问交期）算一件事；分属不同业务事项（询价的同时要求开票、催货的同时要改合同条款）才算两件事。补充条件、背景说明、情绪表达都不算第二件事。只依据本轮可见文本判断。',
      policy: config.policy
    },
    criteria: {
      has_more: { name: '还有另一个诉求', definition: '除主意图外，同一句话里还有一件独立的事要办。' },
      only_one: { name: '只有这一件事', definition: '整句话都在问同一件事，其余部分只是条件、背景或情绪。' }
    }
  };
}

export function readGate(raw: Json): { hasMore: boolean; probability: number } | null {
  const answer = raw?.answers?.more;
  if (!answer || answer.type !== 'choice' || !answer.probabilities || typeof answer.probabilities !== 'object') return null;
  const probability = Number(answer.probabilities.has_more ?? 0);
  if (!Number.isFinite(probability)) return null;
  return { hasMore: answer.choice === 'has_more', probability };
}

/** 二次归因：排除主意图，让模型在剩余候选里指认第二、第三件事，没有就选 none。 */
export function attributionRequest(config: Config, state: Json, primary: Intent): Json {
  const byId = new Map(config.intents.map(i => [i.id, i]));
  const options = activeOf(config).filter(i => i.id !== primary.id);
  const criteria: Json = Object.fromEntries(options.map(i => [i.id, criteriaFor(i, byId)]));
  criteria.none = { name: '没有额外的诉求', definition: '除了主意图之外，这句话里没有第二件独立的事。' };
  const ask = (ordinal: string) => ({
    type: 'choice',
    instructions: {
      task: `从候选里选出这句话中的第${ordinal}个业务动作，没有就选 none。不要重复主意图，不要选兜底，不要凭猜测补全。`,
      primary: { id: primary.id, name: primary.name, definition: primary.definition, business: nameOf(primary) },
      rule: '按用户实际提出的事项数量作答：只有一件事就全部选 none；有两件事就填 second、third 选 none；三件事才两个都填。',
      policy: config.policy
    },
    criteria
  });
  return { model: MODEL, state, questions: { second: ask('二'), third: ask('三') } };
}

export function readAttribution(raw: Json, allowed: Set<string>, primaryId: string): { id: string; probability: number }[] {
  const picked: { id: string; probability: number }[] = [];
  const seen = new Set<string>();
  for (const key of ['second', 'third']) {
    const answer = raw?.answers?.[key];
    if (!answer || answer.type !== 'choice') continue;
    const id = String(answer.choice ?? '');
    if (!allowed.has(id) || id === primaryId || seen.has(id)) continue;
    const probability = Number(answer.probabilities?.[id] ?? 0);
    if (!Number.isFinite(probability) || probability < RELATED_MIN_PROBABILITY) continue;
    seen.add(id);
    picked.push({ id, probability });
    if (picked.length >= MULTI_MAX_RELATED) break;
  }
  return picked;
}
