> **已废弃（2026-10-23）**：本文档为早期协议，字段与当前实现不一致。
> 现行协议与自定义请求体/SSE 说明见 [ADAPTER_STANDARD_V1.md](ADAPTER_STANDARD_V1.md)。

# 服务端适配器合同 v1

当前工作台采用解决方案独立配置，配置入口与调用方式以 [统一接口协议第 7 节](ADAPTER_STANDARD_V1.md#7-工作台独立接口配置解决方案级) 为准。下文全局配置接口保留给旧客户端兼容。

认证暂不实现，服务仅监听127.0.0.1。不要直接暴露到公网。

## 配置

GET /api/adapters 返回已配置接口。
PUT /api/adapters/:id 保存接口；id 为 rag、txt-2-sql 或 txt-2-api。
请求体：{"url":"http://127.0.0.1:9000/query","enabled":true,"token_env":"ADAPTER_TOKEN"}
凭据只引用服务端环境变量，不存储明文token。

## 执行

前端 POST /api/handling：
{"request_id":"唯一ID","handler_id":"rag","input":{"query":"问题","intent_id":"意图ID"}}
GET /api/handling/:id 查询已保存的结果；相同ID和内容只返回旧结果，不会重复发送。

服务端向配置URL发送 POST JSON：
{"request_id":"唯一ID","operation":"query","read_only":true,"input":{"query":"问题","intent_id":"意图ID"}}
请求头包含 Idempotency-Key，可选 Authorization: Bearer（环境变量值）。
超时30秒，不自动重试，不跟随重定向。适配器必须只执行只读查询，不允许根据自然语言直接执行写操作。

响应：
{"status":"succeeded","answer":"真实结果文字","data":{},"references":[{"document_id":"文档ID","chunk_id":"片段ID","version":"知识版本"}],"external_request_id":"外部回执ID","error":null}
status支持 succeeded、failed、pending、needs_human、unknown。成功必须有answer；网络错误、超时或异常响应保留unknown，不伪造成功。pending当前通过任务接口保留状态，后续可扩展回调；暂不自动轮询外部任务。

SQL适配器负责白名单、参数化、只读连接、行数及时间限制。RAG适配器负责检索、引用与知识版本。API适配器只允许查询；写业务需后续确认协议。

## SQLite

新增business_schema、companies、roles、intents、business_settings、adapters、handling_tasks、business_audit。
原识别workspaces/versions等表保留。配置使用revision做乐观锁；旧浏览器首次接入空数据库会导入现有配置，之后SQLite为来源，localStorage为兼容缓存。
当前配置同步为队列写入，跨浏览器并发冲突会提示刷新核对，不覆盖服务端较新配置。
备份位于runtime/backups/before-business-schema-20261015.sqlite。恢复必须先停止服务，再整体替换数据库及处理WAL状态；不要在线复制单个数据库文件。

## Text2SQL SSE 协议

SQL配置支持 `protocol: "text2sql-sse"`（默认仍为standard）。在工作台右下角选择SQL、Text2SQL会话消息协议，填写完整消息接口URL；地址保存在SQLite，不内置到源码。

发送 `POST {"userMessage":"当前问题"}`，等待上限120秒。解析 `text/event-stream`：SQL事件保留执行SQL，RESULT_SET事件保留结构化结果，ReportGeneratorNode/MARK_DOWN拼接报告；必须收到该报告节点的complete=true并有非空报告才返回成功。超过8MB、流中断、错误事件或查询错误均不会标记成功，不自动重发。

任务data含sql、result_sets、report；external_request_id保存threadId。当前仅连接已配置的远端会话，不自动创建会话。共享地址会复用外部会话上下文；需独立会话时必须另行提供创建接口合同。接口内部查询权限由上游负责，本机不会将自然语言接口声明视为SQL只读权限证明。

报告原样返回上游生成文字；数据正确性和报告推断需依据实际结果集复核，数量相等不等于已证明不存在缺失或重复。
