// 界面只对客户讲「意图识别模型 / 识别服务」，不暴露具体引擎与模型标识。
// 原始请求、识别记录里带回来的模型名在展示前统一换掉，避免从 JSON 预览里漏出去。
const ENGINE_MODEL_ALIAS = '意图识别模型';

export const maskEngine = (text: string) => text
  .replace(/typesafe\/jev-[0-9.]+/gi, ENGINE_MODEL_ALIAS)
  .replace(/jev/gi, ENGINE_MODEL_ALIAS);

export const previewJson = (value: unknown) => maskEngine(JSON.stringify(value, null, 2));
