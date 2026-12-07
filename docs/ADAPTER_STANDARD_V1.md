# 处理适配器统一接口协议 v1

适用：RAG、Text2SQL、业务 API 的查询类处理。本文与当前后端 standard 协议一致；不涉及意图识别模型接口。适配器将各外部系统不同的接口转换为本文格式。

## 1. 调用方向与配置

工作台 → 本项目后端 → 你的适配器 → 外部系统。

为 rag、txt-2-sql、txt-2-api 分别配置完整接口 URL，选择 standard 协议并启用。可以是同一服务的三个路由，例如 /rag/query、/sql/query、/api/query；具体路由由你定义。本项目不会在 URL 后追加路径，也不会在请求体中发送 handler_id；若三类处理需要区分，请配置不同路由。

当前 test-123 模式在本项目内部按类型返回 SQL=1、API=2、RAG=3，不调用适配器。联调适配器时必须切换到 standard。

## 2. HTTP 请求

- 方法：POST。
- Content-Type: application/json。
- Idempotency-Key: 与 request_id 相同。
- 可选 Authorization: Bearer <token>。在本项目配置 token_env 环境变量名，实际 token 由服务端环境变量读取。
- 超时：30 秒，包含接收响应；不自动重试，不跟随重定向。
- 响应必须为完整 JSON 对象，不使用 SSE。

```json
{
  "request_id": "e9b65343-90be-4e23-8394-c1f41ad2bf8d",
  "operation": "query",
  "read_only": true,
  "input": {
    "query": "查询某产品的检验报告数量",
    "intent_id": "report_query",
    "intent_name": "检验报告查询",
    "business": "质量管理"
  }
}
```

| 字段 | 类型 | 约定 |
|---|---|---|
| request_id | string | 必填，调用方生成，最长 100 字符，作为幂等键 |
| operation | string | 必填，固定 query |
| read_only | boolean | 必填，固定 true；适配器仍须实际落实只读权限 |
| input | object | 必填，业务输入 |
| input.query | string | 适配器应校验为非空问题；当前本项目 standard 分支仅校验 input 是对象 |
| input.intent_id | string | 工作台正常调用时提供，识别出的意图 ID |
| input.intent_name | string | 可选，意图展示名 |
| input.business | string | 可选，所属业务 |
| input.options | object | 可选，工作台运行选项，适配器可以忽略 |
| input.context | object | 可选，工作台上下文快照，适配器可以忽略 |
| input.resources | object | 可选，工作台资源快照，适配器可以忽略 |

options、context、resources 当前是透传扩展字段，其内部结构不属于本协议的固定业务必需项。适配器不要依赖未约定的内部字段，不要将这些字段视为数据库连接凭据或权限证明。缺少可选字段时必须可处理。

## 3. 固定响应格式

有效业务响应统一返回 HTTP 200、Content-Type: application/json，并完整返回以下六个顶层字段。不要额外包裹在 result 或 payload 中。

```json
{
  "status": "succeeded",
  "answer": "123",
  "data": {},
  "references": [],
  "external_request_id": "adapter-task-001",
  "error": null
}
```

| 字段 | 类型 | 约定 |
|---|---|---|
| status | string | succeeded、failed、needs_human、pending、unknown 之一 |
| answer | string 或 null | succeeded 时必须为非空字符串；needs_human 时填写需要用户补充的问题；其余可为 null |
| data | object 或 null | 结构化结果，无结果时为 null 或空对象；页面当前主要展示 answer |
| references | array | 引用列表，无引用时为空数组 |
| external_request_id | string 或 null | 适配器或外部系统任务编号，用于核对 |
| error | object 或 null | 失败或未知时填写 code、message；成功时 null |

当前后端严格检查 status 和成功时的 answer，其余字段请按本协议自行校验。当前后端不会透传 error：failed 会转换为通用 adapter_business_failed，其他状态的 error 被置为 null。因此不要依赖 error.message 在页面显示；需用户补充的信息必须放到 needs_human 的 answer。

### 状态含义

| 状态 | 含义与当前界面行为 |
|---|---|
| succeeded | 已确认完成，展示 answer |
| needs_human | 需要补充信息，展示 answer 为待补充；不算查询完成 |
| failed | 明确失败，页面显示通用失败信息，可按外部任务编号排查 |
| pending | 尚在执行；当前页面提示未完成，不自动轮询，不接收回调 |
| unknown | 是否完成无法确认，页面提示核对任务，不能直接重试 |

首期建议采用同步返回 succeeded、failed 或 needs_human，在 30 秒内给出结果。当前不提供从工作台续接外部澄清任务的固定协议；不要假定下一次请求会带外部会话 ID。

## 4. 三类结果示例

以下是结构样例，不代表真实业务数据。data 的内部字段为建议，由适配器约定；本项目不依赖这些字段判定成功。

### RAG

```json
{
  "status": "succeeded",
  "answer": "根据检验规范，需按对应版本执行尺寸检查。",
  "data": {"knowledge_version": "v1"},
  "references": [
    {"document_id": "doc-001", "chunk_id": "chunk-002", "version": "v1", "title": "检验规范"}
  ],
  "external_request_id": "rag-task-001",
  "error": null
}
```

RAG 实际成功时应返回可追溯引用；无法确认时不得编造答案或引用。

### SQL

```json
{
  "status": "succeeded",
  "answer": "共查询到 3 份报告。",
  "data": {
    "columns": ["report_count"],
    "rows": [{"report_count": 3}],
    "row_count": 1,
    "truncated": false
  },
  "references": [],
  "external_request_id": "sql-task-001",
  "error": null
}
```

SQL 适配器负责只读账号、白名单、参数化、超时、行数限制、脱敏；不要直接执行工作台传来的任意 SQL。read_only=true 只是请求约定，不能替代数据库权限。

### API

```json
{
  "status": "succeeded",
  "answer": "该任务当前状态为处理中。",
  "data": {"task_id": "business-task-001", "state": "processing"},
  "references": [],
  "external_request_id": "api-task-001",
  "error": null
}
```

本期 API 仅查询，不执行资金、账户、退款等写操作。

### 需要补充信息

```json
{
  "status": "needs_human",
  "answer": "请补充报告日期和零件名称。",
  "data": null,
  "references": [],
  "external_request_id": "task-002",
  "error": null
}
```

### 明确失败

```json
{
  "status": "failed",
  "answer": null,
  "data": null,
  "references": [],
  "external_request_id": "task-003",
  "error": {"code": "DATA_SOURCE_UNAVAILABLE", "message": "数据源不可用"}
}
```

## 5. 幂等、异常与限制

- 适配器按 request_id 去重；同 ID 同内容返回相同结果，同 ID 不同内容应拒绝并记录冲突。
- 本项目同 ID 同内容返回已保存记录，不重复调用适配器；这不替代适配器自身的幂等处理。
- 有效业务失败使用 HTTP 200 + status=failed。HTTP 非 2xx、响应非 JSON、超时、缺少成功回答等不会被本项目视为成功；已发出但未确认的请求一般保留 unknown。
- JSON 响应限制为 2,000,000 字节；当前是在读取完整响应后检查，并非流式限流。适配器应主动限制响应体。
- answer 按普通文本编写即可，不依赖 HTML 渲染；不得包含密钥、密码或敏感原始数据。
- 外部接口如果使用 SSE 或其他专有格式，由适配器转换为本协议。现有 text2sql-sse 是单独的兼容模式，不属于此统一标准。

## 6. 最小联调步骤

1. 适配器先实现 POST 路由，接收请求并按上述成功格式返回 answer="123"。
2. 在处理接口配置中填入该路由，选择 standard、启用；不要保留 test-123。
3. 工作台识别出已绑定对应处理方式的意图后，触发处理；核对适配器实际收到 request_id 和 input.query。
4. 分别验证 succeeded、needs_human、failed，以及超时或非法 JSON；核对页面和本项目任务记录。
5. 最后接入真实 RAG、数据库或业务 API，保留同样的外层协议。

本地手动请求适配器示例（端口和路由换成你的配置）：

```sh
curl -i http://127.0.0.1:9000/rag/query \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: adapter-test-001' \
  -d '{"request_id":"adapter-test-001","operation":"query","read_only":true,"input":{"query":"测试问题","intent_id":"test-intent"}}'
```

## 7. 工作台独立接口配置（解决方案级）

页面已按原型恢复，不提供接口配置控件。通过以下服务端 API 维护独立接口；“相关链接”和意图弹窗保留的预留地址不覆盖服务端接口。

- `GET /api/companies/:companyId/solutions/:solutionId/adapter`：读取接口配置。
- `PUT /api/companies/:companyId/solutions/:solutionId/adapter`：保存 `url`、`protocol`、`token_env`、`enabled`；路径中的 ID 需要 URL 编码。
- `protocol` 支持 `standard`、`test-123`，SQL 还支持 `text2sql-sse`。`test-123` 为保留的内部协议标识，现在实际固定返回 SQL=1、API=2、RAG=3；无需 URL 和凭据。
- 新工作台调用本项目 `POST /api/handling` 时发送 `company_id`、`solution_id`、`request_id`、`input`。处理类型从服务端保存的解决方案读取；若仍传 `handler_id`，必须与服务端一致。
- 发给你的外部适配器的请求仍使用本文第 2 节格式，不附加上述本地路由字段。
- 首次启动按旧全局类型配置复制到已有解决方案，仅补缺项；无旧配置的方案默认禁用。后续新方案也默认未配置，不会自动使用全局接口。
- 修改处理类型后，旧类型的接口默认停止启用，需要在新类型下重新保存确认。
- 旧 `/api/adapters` 和仅携带 `handler_id` 的处理请求保留兼容；新工作台不使用全局配置作为回退。

### 本次升级与回滚

升级前应停止服务，通过 SQLite backup API 备份数据库，并保留前后端构建；此次备份在本地 `runtime/backups/solution-adapters-20261015/`，不纳入交付或提交。没有数据库 schema 变更。

如需回滚，先停止服务，使用备份数据库替换当前数据库（停止后核对并处理同名 WAL/SHM 文件），恢复备份构建，再按原 Jev 凭据文件和 `--allow-live` 参数启动。回滚会丢失备份之后新增的配置和任务，操作前需另行保留当前数据库。


## 8. 服务端维护示例

以下使用本机地址和示例公司/方案 ID。实际 ID 可从 `GET /api/business/settings` 的解决方案列表读取；不存在的方案不会被配置 API 自动创建。

```sh
# 读取配置；修改前请将结果保留用于恢复。
curl http://127.0.0.1:10231/api/companies/manufacturing-demo/solutions/rag/adapter

# 测试模式，无需URL。SQL/API/RAG分别返回1/2/3。
curl -X PUT http://127.0.0.1:10231/api/companies/manufacturing-demo/solutions/rag/adapter \
  -H 'Origin: http://127.0.0.1:10231' -H 'Content-Type: application/json' \
  -d '{"enabled":true,"protocol":"test-123"}'

# 真实模式，仅在适配器已可用后显式启用；token_env引用服务端环境变量。
curl -X PUT http://127.0.0.1:10231/api/companies/manufacturing-demo/solutions/rag/adapter \
  -H 'Origin: http://127.0.0.1:10231' -H 'Content-Type: application/json' \
  -d '{"enabled":true,"protocol":"standard","url":"http://127.0.0.1:9000/rag/query","token_env":"ADAPTER_TOKEN"}'

# 禁用；接口配置为完整替换，请同时提供需要保留的原字段。
curl -X PUT http://127.0.0.1:10231/api/companies/manufacturing-demo/solutions/rag/adapter \
  -H 'Origin: http://127.0.0.1:10231' -H 'Content-Type: application/json' \
  -d '{"enabled":false,"protocol":"standard","url":"http://127.0.0.1:9000/rag/query","token_env":"ADAPTER_TOKEN"}'
```

恢复配置：将此前读取的 url、protocol、token_env、enabled 四个字段组成 JSON，用相同 PUT 接口写回。不要将凭据值填入 JSON。修改不会改写已保存任务。

本地处理任务保存输入资源快照、接口配置快照和结果状态；外部接口未知或失败不影响本轮识别保存。资源快照包含实际启用提示词和选中表元数据，不包含连接密码或模型密钥；适配器是否采纳这些输入需由其实现与联调确认。


## 统一接口配置页（2026-10-19）

解决方法的“进入设置”现统一提供名称与描述、接口地址、协议、凭据环境变量名、超时时间（1–600秒）、启用状态与测试模式。SQL/API/RAG 为分类；新建时选择，已有方案不在本页修改类型。旧资源数据保留，不再通过解决方法页编辑。手动及自动执行均不要求工作台本地助手、模型或数据源配置；适配器负责内部业务资源管理。旧 resources 输入保留兼容，是否采用由适配器决定。

解决方案级 GET/PUT adapter API 新增可选 `timeout_ms`，整数范围1000–600000；省略时统一JSON默认30000，Text2SQL SSE默认120000，旧数据采用同样默认值。配置仍存现有 adapters 表的JSON，不修改数据库schema。外部请求响应合同不变，超时时间保存在执行配置快照内。测试模式对应内部协议 `test-123`，固定SQL/API/RAG分别返回1/2/3，禁用时不执行。

名称描述与接口配置分别保存；任一失败不显示“已保存”，部分成功明确提示。凭据只存环境变量名；密钥值不进入页面或数据库。真实调用目前仍只允许只读query，不开放写操作。


## 真实接口失败降级（2026-10-19）

真实接口成功时保留接口回答；失败、未知、连接或凭据错误、HTTP错误、超时、无效回执，以及未配置/禁用时，answer 降级为SQL/API/RAG对应1/2/3。任务保留原failed/unknown状态、error、external_request_id及配置快照，新增source=fallback_fixture、fallback=true，原回答保存为upstream_answer。降级只返回固定文本，不重发接口、不表示真实业务完成。测试模式不变。前端标记降级测试结果，排除在真实助手上下文之外。请求校验拒绝和工作台后端失联仍显示真实错误，不作为已保存的降级任务。

## 当前窗口补充信息

`needs_human` 结果会在原回答下显示补充输入框。用户提交后，工作台在当前窗口追加一条处理结果，并生成新的本地请求 ID；Text2SQL SSE 请求只发送用户补充内容，不重复发送原问题，同时在本地 `input_snapshot.follow_up_of` 保存原外部任务 ID或本地任务 ID。原追问记录保留，后续结果仍按 succeeded、needs_human、failed、unknown 解析。当前接口没有独立续答 API，因此这是同一外部会话消息接口上的后续消息，不宣称外部系统具备专用续答协议。

Text2SQL 完成报告兼容 `ReportGeneratorNode/MARK_DOWN` 和部分部署使用的 `SqlExecuteNode/FINAL_ANSWER`；两者都必须有非空最终文本和 `complete=true` 才判定成功。

## 自定义请求头与请求体（直连模型接口，2026-10-21）

解决方法的接口配置新增三个可选字段，随 `PUT /api/companies/:company/solutions/:solution/adapter` 保存：

- `headers`：对象，最多 20 个，名称只能包含字母、数字和连字符，值不能换行。会与默认的 `Content-Type`、`Idempotency-Key`、`Authorization` 合并，同名时自定义值优先。
- `body_template`：文本，最多 20000 字符；留空时沿用默认查询合同。支持的占位符：`{{query}}`、`{{input}}`、`{{request_id}}`、`{{company_id}}`、`{{solution_id}}`。字符串值按 JSON 转义后填入，引号由模板自己保留；`{{input}}` 写入完整 JSON。
- `answer_path`：点路径，例如 `choices.0.message.content`。模板渲染后按该路径取字符串作为回答，不再要求 `{status, answer}` 合同。

模板渲染后必须是合法 JSON，否则任务记为 `invalid_request_template`，不会发出请求。`text2sql-sse` 协议不支持自定义请求体。

DeepSeek 直连示例（服务端环境变量 `DEEPSEEK_API_KEY`）：

```sh
curl -X PUT http://127.0.0.1:10231/api/companies/demo-ecommerce/solutions/demo-deepseek/adapter \
  -H 'Origin: http://127.0.0.1:10231' -H 'Content-Type: application/json' \
  -d '{"enabled":true,"protocol":"standard","url":"https://api.deepseek.com/chat/completions","token_env":"DEEPSEEK_API_KEY","timeout_ms":60000,
       "body_template":"{\"model\":\"deepseek-chat\",\"messages\":[{\"role\":\"system\",\"content\":\"你是客服助手，用简体中文简洁回答。\"},{\"role\":\"user\",\"content\":\"{{query}}\"}],\"stream\":false}",
       "answer_path":"choices.0.message.content"}'
```

## WeKnora RAG 接入（2026-10-21）

WeKnora 的问答接口是 SSE 事件流，认证走 `X-API-Key`，且 URL 里必须带已存在的 session_id。配置方法：

- 协议选 **SSE 事件流（问答）**。
- 接口地址：`http://localhost:8080/api/v1/knowledge-chat/{{session_id}}`。
- 会话创建地址：`http://localhost:8080/api/v1/sessions`；适配器每次请求先建会话，再把 `data.id` 替换进地址。
- 请求头：`{"X-API-Key":"{{env:WEKNORA_API_KEY}}"}`，密钥只存在于服务端环境变量。
- 请求体模板：`{"query":"{{query}}","knowledge_base_ids":["<知识库ID>"],"channel":"api"}`。
- 超时建议 120 秒。

适配器会拼接 `response_type=answer` 的 `content`，收集 `references` 事件的 `knowledge_references`，遇到 `response_type=complete` 结束；`response_type=error` 记为失败。

## WeKnora 智能体（agent-chat）接入（2026-12-03）

示例贸易项目现已接入 WeKnora 的 **智能体模式**，与上面的知识库直连（knowledge-chat）并存，按解决方案分别配置：

- 协议：`sse`；超时建议 180000ms（智能体会多轮检索，比单次知识库问答慢）。
- 接口地址：`https://<host>/api/v1/agent-chat/{{session_id}}`。
- 会话创建地址：`https://<host>/api/v1/sessions`，请求体 `{"title":"意图工作台 RAG"}`，取回执 `data.id` 替换 `{{session_id}}`。智能体模式下 URL 同样必须带已存在的 session_id，所以每次处理都先建会话，天然隔离上下文。
- 请求头：`{"X-API-Key":"{{env:WEKNORA_API_KEY}}"}`，密钥只放服务端环境变量。
- 请求体模板：`{"query":"{{query}}","agent_enabled":true,"agent_id":"<智能体ID>","channel":"api"}`。`agent_id` 决定检索哪些知识库，`knowledge_base_ids` 可以不再传。

与 knowledge-chat 的差异，适配器已处理：

| 差异点 | 处理方式 |
|---|---|
| `complete` 事件带 `data.final_content` 全文 | 优先采用 final_content，缺失时才退回 `answer` 增量拼接，避免重复或截断 |
| 没有 `references` 事件 | 引用写成正文内联标签 `<kb doc="..." chunk_id="..." kb_id="..." />`，解析为 `[n]` 标记并抽出 `references`（同标题+同片段去重） |
| 混有 `thinking`/`tool_call`/`tool_result` 事件 | 忽略内容，仅把 `tool_name` 记入任务 `data.agent_steps`，便于核对检索过程 |
| `complete` 事件带 usage | 记入任务 `data.usage`（token 统计） |
| 流用 `event:message` 分帧，JSON 在 `data:` 行 | 现有解析按 `data:` 行逐条 JSON，兼容 |

已知限制：知识库覆盖范围由智能体绑定决定。只绑一份文档时，范围外问题会被如实回答"未找到"，不会编造；需要先把业务文档（报价口径、合同模板、开票规则等）上传到对应知识库，或给智能体增绑知识库。
