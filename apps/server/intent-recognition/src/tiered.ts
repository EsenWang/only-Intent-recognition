import { MODEL, criteriaFor, requestInstructions, type Config, type Intent, type Json } from './contracts.js';

/** 一个分级节点：可以是业务大类、业务分组，或叶子意图。 */
export type TierNode = { id: string; label: string; intentIds: string[] };
export type TierLevel = { index: number; kind: 'category' | 'business' | 'intent'; nodes: TierNode[] };

const TRADE = new Set(['销售报价', '商务条款']);
const FULFIL = new Set(['库存交付', '单据发票']);

/** 业务分组到识别大类的映射；未登记的分组归入「咨询与行情」。 */
export function categoryOf(business: string): string {
  if (TRADE.has(business)) return '交易条款';
  if (FULFIL.has(business)) return '履约单据';
  if (business === '兜底服务') return '兜底';
  return '咨询与行情';
}

export function businessOf(intent: Intent): string {
  const value = (intent as Json).business;
  return typeof value === 'string' && value.trim() ? value.trim() : '业务服务';
}

function groupBy(items: Intent[], key: (item: Intent) => string): Map<string, Intent[]> {
  const map = new Map<string, Intent[]>();
  for (const item of items) {
    const k = key(item);
    map.set(k, [...(map.get(k) ?? []), item]);
  }
  return map;
}

/** 依据配置派生分级层数。数据深度不够时自动少一层，不做无意义的单选。 */
export function planLevels(config: Config): TierLevel[] {
  if (config.settings.mode !== 'tiered') return [];
  const tiers = Number(config.settings.tiers) === 3 ? 3 : 2;
  const active = config.intents.filter(i => i.enabled && !i.is_fallback);
  if (active.length < 3) return [];
  const distinctBusiness = new Set(active.map(businessOf));
  if (distinctBusiness.size < 2) return []; // 没有可分组维度，分级无意义，退回直判

  const levels: TierLevel[] = [];
  if (tiers === 3) {
    const byCategory = groupBy(active, i => categoryOf(businessOf(i)));
    if (byCategory.size >= 2) {
      levels.push({ index: 1, kind: 'category', nodes: [...byCategory].map(([label, items]) => ({ id: `category-${label}`, label, intentIds: items.map(i => i.id) })) });
    }
  }
  const byBusiness = groupBy(active, businessOf);
  if (byBusiness.size >= 2) {
    levels.push({ index: levels.length + 1, kind: 'business', nodes: [...byBusiness].map(([label, items]) => ({ id: `business-${label}`, label, intentIds: items.map(i => i.id) })) });
  }
  levels.push({ index: levels.length + 1, kind: 'intent', nodes: active.map(i => ({ id: i.id, label: i.name, intentIds: [i.id] })) });
  return levels.length >= 2 ? levels : [];
}

/** 每一层只保留上一层已选分支里的节点；兜底始终在场，任何一层都可以退出。 */
export function nodesFor(level: TierLevel, restrictTo: Set<string> | null): TierNode[] {
  const nodes = restrictTo ? level.nodes.filter(node => node.intentIds.some(id => restrictTo.has(id))) : level.nodes;
  return nodes.map(node => ({ ...node, intentIds: node.intentIds.filter(id => !restrictTo || restrictTo.has(id)) }));
}

function sampleExamples(members: Intent[]): Json[] {
  const picked: Json[] = [];
  const seen = new Set<string>();
  for (const member of members) {
    let taken = 0;
    for (const example of member.positive_examples) {
      if (example.criteria_example === false || taken >= 2) continue;
      if (seen.has(example.text_zh)) continue;
      seen.add(example.text_zh);
      picked.push({ text_zh: example.text_zh, background_zh: example.background_zh, history_zh: example.history_zh.map(({ role, text }) => ({ role, text })) });
      taken++;
      if (picked.length >= 6) return picked;
    }
  }
  return picked;
}

/** 分层的单层请求：候选是节点而不是意图，每个节点带上成员意图的典型问法。 */
export function composeLevelRequest(config: Config, state: Json, level: TierLevel, restrictTo: Set<string> | null): { request: Json; nodes: TierNode[] } {
  const byId = new Map(config.intents.map(i => [i.id, i]));
  const nodes = nodesFor(level, restrictTo);
  const fallback = config.intents.find(i => i.enabled && i.is_fallback);
  const criteria: Json = {};

  for (const node of nodes) {
    if (level.kind === 'intent') {
      const intent = byId.get(node.id);
      if (intent) criteria[node.id] = criteriaFor(intent, byId);
      continue;
    }
    const members = node.intentIds.map(id => byId.get(id)).filter((i): i is Intent => !!i);
    criteria[node.id] = {
      name: node.label,
      definition: `${node.label}：包含 ${members.map(m => m.name).join('、') || node.label}。命中该组任一诉求即归入本组。`,
      positive_examples: sampleExamples(members),
      negative_examples: []
    };
  }

  if (fallback && !criteria[fallback.id]) {
    criteria[fallback.id] = { name: fallback.name, definition: fallback.definition, ...(fallback.include_when ? { include_when: fallback.include_when } : {}), positive_examples: [], negative_examples: [] };
  }

  return { request: { model: MODEL, state, questions: { intent: { type: 'choice', instructions: requestInstructions(config), criteria } } }, nodes };
}

export function argmax(probabilities: Json): string {
  return Object.entries(probabilities).reduce((best, [key, value]) => ((value as number) > (probabilities[best] as number) ? key : best), Object.keys(probabilities)[0]);
}

/**
 * 把多层结果合并成一份完整分布：路径概率相乘后归一化，其余意图置零。
 * 置信度取路径的联合概率，比只看最后一层更诚实。
 */
export function mergeTiered(activeIds: string[], pathProbabilities: number[], leaf: Json): { choice: string; probabilities: Json; confidence: number; joint: number } {
  const joint = pathProbabilities.reduce((product, value) => product * value, 1);
  const probabilities: Json = Object.fromEntries(activeIds.map(id => [id, 0]));
  for (const [id, value] of Object.entries(leaf)) if (id in probabilities) probabilities[id] = Number(value);
  const total = Object.values(probabilities).reduce((sum: number, value) => sum + (value as number), 0) || 1;
  for (const id of Object.keys(probabilities)) probabilities[id] = Number((probabilities[id] / total).toFixed(6));
  const choice = argmax(probabilities);
  return { choice, probabilities, confidence: Number(joint.toFixed(6)), joint };
}
