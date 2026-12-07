# 意图识别核心 · 移植包

从「意图工作台」里抽出的**最小可移植能力**：把意图配置编译成模型请求、校验回执，以及按意图绑定的「解决方法」执行一次调用。

- **零依赖**：只用 `fetch`、`TextDecoder`、`AbortSignal.timeout`
- **无状态**：不碰数据库、不启 HTTP 服务、不需要框架
- **Node ≥ 18**；浏览器端同样可用（去掉了 `Buffer` 的那处判断即可）

## 文件

| 文件 | 作用 |
|---|---|
| `intent-core.mjs` | 全部核心逻辑，约 220 行 |
| `example.mjs` | 可运行示例，全部用假 fetch，不联网 |
| `core.test.mjs` | 9 个用例，`node --test port/core.test.mjs` |
| `README.md` | 本文档 |

## 30 秒上手

```js
import { recognizeIntent, runSolution } from './intent-core.mjs';

// 1) 识别：配置 + 输入 → 一个主意图
const result = await recognizeIntent({
  config,                                  // 意图配置，见下文
  input: { query: '我的快递到哪了？' },
  credential: process.env.JEV_KEY,         // 或你自己的代理服务凭据
});
// { intent_id, confidence, probabilities, model, usage, elapsedMs }

// 2) 执行该意图绑定的解决方法
const answer = await runSolution({
  config: adapterConfig,                   // 接口配置，见下文
  input: { query: '我的快递到哪了？', intent_id: result.intent_id },
  requestId: crypto.randomUUID(),
});
// { status, answer, references?, error?, elapsedMs }
```

## 数据契约

### 意图配置 `config`

```jsonc
{
  "business_scope": { "description": "电商售后客服，受理物流、退款、改地址。", "scope_limit": "只判断可见文本。" },
  "policy": "仅识别一个主意图；无法判断时选兜底。",
  "settings": { "history_mode": "recent", "recent_n": 20, "top_k": 3, "low_confidence": 0.5 },
  "intents": [
    {
      "id": "logistics",                  // 唯一，回执里就是它
      "name": "查询物流",
      "definition": "用户想知道发货或配送进度。",
      "include_when": "询问发货、配送",
      "exclude_when": "要求退款",
      "context_rules": "",
      "confusable_intent_ids": ["refund"],
      "intent_contrasts": [{ "intent_id": "refund", "distinction": "退款是要求退钱。" }],
      "positive_examples": [{ "text_zh": "我的快递到哪了？", "background_zh": null, "history_zh": [] }],
      "negative_examples": [{ "text_zh": "我要退款", "background_zh": null, "history_zh": [], "expected_intent_id": "refund" }],
      "is_fallback": false,
      "enabled": true
    },
    { "id": "other", "name": "其他", "definition": "无法判断", "is_fallback": true, "enabled": true }
  ]
}
```

硬性约束（`assertConfig` 会拒绝）：

- 必须有且只有一个 `is_fallback: true`，且它必须启用
- 启用的意图至少 2 个（一个业务 + 一个兜底）
- `id` 唯一

### 输入 `input`

```jsonc
{
  "query": "我的快递到哪了？",                       // 必填
  "background": "用户资料，可选",
  "messages": [{ "id": "m1", "role": "customer", "text": "上一轮问题", "source": "manual", "at": "..." }],
  "history_mode": "recent",   // none | recent | all，缺省用 config.settings
  "recent_n": 20
}
```

历史裁剪规则：`none` 不带、`recent` 取最后 N 条、`all` 全带。只把 `{role, text}` 送进模型。

### 识别结果

```ts
{ intent_id: string, confidence: number, probabilities: Record<string, number> }
```

校验规则（`validateIntentAnswer`）：

- 回执 `model` 必须是 `jev` 或 `typesafe/jev-*`
- `answers.intent.type === 'choice'`
- 概率键集合必须与候选意图完全一致，值在 0–1，总和偏离 1 不超过 0.02
- `choice` 必须在候选内，且是概率最大的那个
- `confidence` 在 0–1

### 解决方法配置 `adapterConfig`

```jsonc
{
  "url": "https://api.deepseek.com/chat/completions",
  "enabled": true,
  "protocol": "standard",                  // standard | sse
  "token_env": "DEEPSEEK_API_KEY",         // 只放环境变量名，不放密钥
  "headers": { "X-API-Key": "{{env:WEKNORA_API_KEY}}" },
  "body_template": "{\"model\":\"deepseek-chat\",\"messages\":[{\"role\":\"user\",\"content\":\"{{query}}\"}]}",
  "answer_path": "choices.0.message.content",
  "session_url": "https://host/api/v1/sessions",   // 可选，每次先建会话
  "timeout_ms": 60000
}
```

## 三种对接形态

| 形态 | 配置 | 对方需要返回 |
|---|---|---|
| 统一 JSON 合同 | 不填 `body_template` | `{status, answer, references?}`，`status` ∈ `succeeded / failed / pending / needs_human / unknown` |
| 自定义请求体 | 填 `body_template` + `answer_path` | 任意 JSON，按点路径能取到字符串即可（如 OpenAI 兼容接口） |
| SSE 事件流 | `protocol: "sse"` | `data:{"response_type":"answer","content":"..."}`，最后 `complete`；可选 `references` |

`body_template` 占位符：

| 占位符 | 展开为 |
|---|---|
| `{{query}}` | 用户问题（已按 JSON 字符串转义，引号自己保留） |
| `{{input}}` | 完整 input 的 JSON |
| `{{request_id}}` | 请求 ID |
| `{{session_id}}` | 配合 `session_url`，自动替换为新建会话的 id |

请求头里的 `{{env:名称}}` 在发送前从环境变量取值，**密钥不落库、不进代码**。

## 错误码

| code | 含义 |
|---|---|
| `invalid_config` / `invalid_scope` / `fallback_required` / `choice_count` / `duplicate_intent` | 配置不合法 |
| `invalid_input` / `context_too_long` | 输入为空或超过 200KB |
| `protocol_error` | 回执不符合合同（模型名、概率、置信度） |
| `http_401/403/429/5xx` | 识别服务返回错误 |
| `credential_missing` | 环境变量未配置 |
| `adapter_disabled` / `adapter_not_configured` | 解决方法未启用 / 未配 url |
| `invalid_request_template` | 模板渲染后不是合法 JSON（发送前拦截） |
| `adapter_session_failed` | 会话创建失败或回执缺 `data.id` |
| `invalid_json` / `invalid_response` | 回执不是 JSON / 缺字段 |
| `adapter_business_failed` | SSE 返回 error 事件 |

## 移植到其他语言

只有三件事需要照做：

1. **拼请求**：按 `buildIntentRequest` 的字段顺序把启用意图放进 `questions.intent.criteria`，`state` 只放业务范围、背景、带角色历史和问题。
2. **校验回执**：模型名、choice、概率键集合、总和容差 0.02、choice 是否最大、confidence 范围。
3. **执行解决方法**：三种形态里选一种；自定义模板时先渲染再 `JSON.parse`，失败就别发。

其余（HTTP 服务、SQLite、版本管理、前端界面）都不在核心能力内。

## 与工作台源码的对应

| 本模块 | 工作台源码 |
|---|---|
| `buildIntentRequest` | `apps/server/intent-recognition/src/contracts.ts` 的 `buildRequest` |
| `validateIntentAnswer` | 同文件 `validateResponse` |
| `recognizeIntent` | `provider.ts` 的 `JevRelay.call` |
| `runSolution` | `business.ts` 的 `execute`（去掉持久化与 HTTP 路由） |

## 不包含

- 配置的存储与版本（SQLite / 草稿 / 发布）
- 会话历史持久化与快照
- HTTP 服务、鉴权、多租户隔离
- 前端界面

这些留在原工作台里；移植方按自己的技术栈实现即可。

## 验证

```bash
node --test port/core.test.mjs   # 9 个用例，全部使用假 fetch
node port/example.mjs            # 打印识别与两种解决方法的执行结果
```
