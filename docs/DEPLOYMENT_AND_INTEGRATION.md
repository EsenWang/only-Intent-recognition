# 部署与集成指南

面向**把工作台交给别人部署**或**与其他系统对接**的场景。本项目的定位是**本机运行的原型系统**，不是多租户生产服务，边界见第 13 节。

---

## 1. 最小交付清单

必须带上：

```
dist/                                   # 前端构建产物（单文件 index.html）
apps/server/intent-recognition/dist/    # 后端构建产物（Node 直接执行）
apps/server/intent-recognition/package.json   # "type":"module"
scripts/start-10231.sh                  # 启动脚本
docs/                                   # 协议与边界文档
package.json                            # 仅用于重新构建
```

按需带上：

| 路径 | 什么时候需要 |
|---|---|
| `src/`、`tests/`、`tsconfig.json`、`vite.config.ts` | 对方要改代码或跑测试 |
| `runtime/data/online-intent-mvp/intent.sqlite` | 要沿用现有配置和历史 |
| `runtime/secrets/` | 要沿用现有密钥（建议改为对方自己申请） |

**不要带**：`node_modules/`、`runtime/backups/`、`runtime/archive/`、`.git/`（除非要交付历史）。

## 2. 环境要求

| 项 | 要求 |
|---|---|
| Node.js | **≥ 22.13**（依赖内置 `node:sqlite`；验证版本 22.15.1） |
| npm | 仅在需要重新构建时使用 |
| 运行时依赖 | **零**，只 import `node:*` |
| 端口 | 1024–65535，默认 10231 |
| 操作系统 | macOS / Linux；Windows 未验证 |

## 3. 首次部署

### 3.1 直接运行现成构建（推荐）

```bash
cd 项目目录
node apps/server/intent-recognition/dist/server.js --port 10231 --allow-live
# 或
scripts/start-10231.sh
```

验证：

```bash
curl http://127.0.0.1:10231/api/health
# {"ok":true,"service":"up","sqlite_writable":true,"frontend_readable":true,"provider_configured":true,...}
```

浏览器打开 http://127.0.0.1:10231/ ，任意非空账号密码即可进入（演示登录，无认证）。

### 3.2 从源码构建

```bash
npm ci                 # 前端构建依赖
npm run build          # tsc + vite + 生成 dist/index.html
npm run build:server   # 编译后端到 apps/server/intent-recognition/dist
npm test               # 99 个用例，全部应通过
```

## 4. 配置项

全部通过**环境变量**注入，不写进代码或数据库。

| 变量 | 作用 | 缺省行为 |
|---|---|---|
| `JEV_API_KEY_FILE` | Jev 识别凭据文件路径 | 与 `JEV_API_KEY` 二选一；都没有则真实识别返回 503 |
| `JEV_API_KEY` | Jev 凭据明文 | 同上 |
| `DEEPSEEK_API_KEY` | 解决方法适配器用的 DeepSeek 密钥 | 缺失时该适配器报 `credential_missing` |
| `WEKNORA_API_KEY` | WeKnora RAG 密钥（供请求头 `{{env:WEKNORA_API_KEY}}` 使用） | 同上 |
| `ALLOWED_HOSTS` | 额外允许的 Host，逗号分隔 | 只允许 `127.0.0.1:<端口>` |
| `PORT` / `--port` | 监听端口 | 10231（脚本）/ 5173（直接跑 server.js） |
| `DATA_DIR` / `--data-dir` | 数据目录 | `runtime/data/online-intent-mvp` |

推荐把密钥放在 `runtime/secrets/`（权限 600），文件名固定为 `jev-api-key`、`deepseek-api-key`、`weknora-api-key`，启动脚本会自动读取。

## 5. 网络与访问控制

### 5.1 默认只允许本机

服务启动时会校验 `Host` 头，必须精确等于 `127.0.0.1:<端口>`；**`localhost` 默认会被 403 拒绝**（`invalid_host`）。写请求还要求 `Origin` 同源。

### 5.2 允许 localhost 或内网访问

```bash
ALLOWED_HOSTS="localhost:10231,192.0.2.20:10231" scripts/start-10231.sh
# 或直接传参
node .../server.js --port 10231 --allow-live --allow-host localhost:10231
```

放行后，该 Host 对应的 `http://` 与 `https://` Origin 也会自动放行。

### 5.3 远程访问的两种做法

**A. SSH 隧道（最安全，不改代码）**

```bash
ssh -L 10231:127.0.0.1:10231 user@server
# 本地浏览器打开 http://127.0.0.1:10231/
```

**B. 反向代理（需要放行域名）**

```nginx
server {
  listen 80;
  server_name studio.example.com;
  location / {
    proxy_pass http://127.0.0.1:10231;
    proxy_set_header Host $host;
  }
}
```

启动时设置 `ALLOWED_HOSTS=studio.example.com`。⚠️ 没有认证，暴露公网前必须先加一层鉴权。

## 6. 进程托管

### systemd（Linux）

```ini
# /etc/systemd/system/intent-studio.service
[Unit]
Description=Intent Studio
After=network.target

[Service]
Type=simple
WorkingDirectory=/opt/intent-studio
Environment=ALLOWED_HOSTS=localhost:10231
EnvironmentFile=/opt/intent-studio/runtime/.env
ExecStart=/usr/bin/node apps/server/intent-recognition/dist/server.js --port 10231 --allow-live
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

### launchd（macOS）

```xml
<!-- ~/Library/LaunchAgents/com.intent-studio.plist -->
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.intent-studio</string>
  <key>ProgramArguments</key><array>
    <string>/usr/local/bin/node</string>
    <string>/opt/intent-studio/apps/server/intent-recognition/dist/server.js</string>
    <string>--port</string><string>10231</string>
    <string>--allow-live</string>
  </array>
  <key>EnvironmentVariables</key><dict>
    <key>ALLOWED_HOSTS</key><string>localhost:10231</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
</dict></plist>
```

## 7. 数据库与备份

单文件 SQLite：`runtime/data/online-intent-mvp/intent.sqlite`（WAL 模式，约 5 MB）。

| 表 | 作用 |
|---|---|
| `workspaces` / `versions` / `sessions` / `requests` / `attempts` / `corrections` | 识别链路：工作区、发布版本、会话、请求、发送尝试、人工纠正 |
| `business_settings` | 配置主存储（key + JSON + revision），会话快照也存在这里 |
| `companies` / `roles` / `intents` | 由 settings 物化的查询索引 |
| `adapters` | 解决方法接口配置（按公司 + 方案） |
| `handling_tasks` | 每次解决方法执行的输入快照、状态、回答 |
| `business_audit` | 配置变更审计 |
| `business_schema` | 结构版本（当前 1） |

备份与恢复（**先停服**）：

```bash
scripts/start-10231.sh --stop
cp runtime/data/online-intent-mvp/intent.sqlite \
   runtime/backups/intent-$(date +%Y%m%d-%H%M).sqlite
sqlite3 runtime/data/online-intent-mvp/intent.sqlite "pragma integrity_check;"
```

运行中热备份：

```bash
sqlite3 "file:runtime/data/online-intent-mvp/intent.sqlite?mode=ro" \
  ".backup 'runtime/backups/intent-hot.sqlite'"
```

⚠️ 恢复时如果存在 `intent.sqlite-wal` / `-shm`，要一并处理，否则会读回旧数据。

### 会话清理

会话快照按内容寻址保存在 `business_settings`（键前缀 `conversation-v2:`）。删除会话只移出目录，快照会变成孤立行。定期清理：

```bash
node scripts/prune-conversations.mjs            # 只统计，不修改
node scripts/prune-conversations.mjs --check    # 只检查数据是否损坏（有缺失引用时退出码 2）
node scripts/prune-conversations.mjs --apply    # 先 VACUUM INTO 备份，再删除
```

删除对象仅限：索引里已移除的会话行，以及不再被**任何会话或快照**引用的 blob/chunk。注意快照之间会互相引用（turn 内嵌资源快照），脚本会扫描全部值来构建引用集；`--check` 会报告“被引用但缺失”的快照。执行前建议先 `--stop`，备份写到 `runtime/backups/`。

## 7.1 日志

| 日志 | 位置 | 内容 |
|---|---|---|
| 访问日志 | `runtime/data/online-intent-mvp/api.jsonl` | 每次请求的 `method`、`path`、`status`、`ms`、`request_id`、错误码；单文件超过 5 MB 自动轮转为 `api-<时间戳>.jsonl` |
| 进程日志 | `runtime/logs/server-10231.log` | 启动参数、SQLite 实验特性告警、崩溃信息 |
| 适配器任务 | SQLite `handling_tasks` | 输入快照、状态、回答、错误码、`fallback` 标记 |

排查顺序建议：先看 `api.jsonl` 的状态码与耗时，再看 `handling_tasks` 里对应任务的 `error.code`，最后看进程日志。

## 8. API 速查

所有 `/api/*` 返回 JSON；写请求需要 `Content-Type: application/json` 与同源 `Origin`。

### 识别链路

| 方法 | 路径 | 说明 |
|---|---|---|
| GET/POST | `/api/workspaces` | 列表 / 创建工作区（body 含 `company_id`、`role_id`、`config`） |
| GET | `/api/workspaces/:id` | 工作区 + 版本 + 会话 + 记录 |
| PUT | `/api/workspaces/:id/draft` | 保存草稿（`expected_revision`） |
| POST | `/api/workspaces/:id/publish` | 发布或恢复版本 |
| POST | `/api/workspaces/:id/preview` | 生成请求体；请求体传 `"mode":"template"` 时只返回模板，不调用模型 |
| POST | `/api/workspaces/:id/sessions` | 建识别会话 |
| PUT | `/api/workspaces/:id/sessions/:sid` | 写入 query/背景/历史 |
| POST | `/api/workspaces/:id/recognitions` | 提交识别 |
| GET | `/api/workspaces/:id/recognitions/:rid` | 查询结果 |
| POST | `/api/workspaces/:id/recognitions/:rid/retry` | 手动重试（仅可重试错误） |
| POST | `/api/workspaces/:id/recognitions/:rid/corrections` | 人工纠正 |

一次识别的顺序：**建 session → PUT 写入 query → POST 提交**，三步都要带正确的 revision。

### 业务配置

| 方法 | 路径 | 说明 |
|---|---|---|
| GET/PUT | `/api/business/settings` | 全量配置读写（`{key, value, revision}`） |
| GET/PUT | `/api/companies/:c/conversations` | 会话目录 |
| GET/PUT | `/api/companies/:c/conversations/:id` | 单个会话 |
| GET/PUT | `/api/companies/:c/conversation-blobs/:hash` | 内容寻址快照 |
| GET/PUT | `/api/companies/:c/solutions/:s/adapter` | 解决方法接口配置 |
| GET/PUT | `/api/adapters/:id` | 旧全局适配器（兼容保留） |
| POST | `/api/handling` | 执行一次解决方法 |
| GET | `/api/handling/:id` | 查询执行结果 |

### 运维

| 路径 | 说明 |
|---|---|
| `GET /api/health` | 服务、磁盘写、前端可读、Jev 凭据是否就绪 |
| `GET /api/status` | live 开关、来源、当前在途、最近一次请求 |

## 9. 与其他系统集成

### 方式 A：外部系统调工作台

适合"上游系统只想问一句：这句话是什么意图"。

1. 先为该公司/职位建好工作区并发布版本（一次性，可由界面完成）
2. 调 `POST /api/workspaces/:id/recognitions`
3. 轮询 `GET .../recognitions/:rid` 直到 `succeeded`

⚠️ 需要自己维护 session 与 revision，接口不是一键问答。若嫌麻烦，建议用方式 B 或在中间加一层封装。

### 方式 B：外部系统作为适配器（推荐）

工作台把请求 POST 给对方的接口，对方返回结果。三种形态：

| 形态 | 对方需要 | 适用 |
|---|---|---|
| 统一 JSON 合同 | 接收 `{request_id, operation, read_only, input}`，返回 `{status, answer, references}` | 自研业务接口 |
| 请求体模板 + 取值路径 | 任意 JSON 接口（如 OpenAI 兼容） | 直连模型/第三方 SaaS |
| SSE 事件流 | 按 `data:{...}` 推 `answer` 片段，最后 `complete` | 流式问答（如 WeKnora） |

配置入口：**解决方法 → 进入设置**。协议、请求头、请求体模板、响应取值路径、会话创建地址都在这一页。完整合同见 `docs/ADAPTER_STANDARD_V1.md`。

## 10. 常见故障

| 现象 | 原因 / 处理 |
|---|---|
| 403 `invalid_host` | Host 不在白名单；用 `127.0.0.1:<端口>` 或设置 `ALLOWED_HOSTS` |
| 403 `invalid_origin` | 写请求缺少同源 `Origin`；浏览器正常访问不会出现 |
| 503 `live_disabled` | 启动时没加 `--allow-live` |
| 503 `credential_missing` | Jev 密钥未加载；检查 `JEV_API_KEY_FILE` 指向的文件 |
| `credential_missing`（任务级） | 适配器引用的环境变量不存在（如 `{{env:WEKNORA_API_KEY}}`） |
| `adapter_session_failed` | 会话创建地址不可达或回执缺 `data.id` |
| `invalid_request_template` | 请求体模板渲染后不是合法 JSON（占位符引号问题） |
| 409 `data_in_use` | 同一数据目录已有实例在跑；先 `--stop` |
| 409 `stale_settings` / `stale_draft` | 页面版本落后；刷新后重试 |
| 409 `inflight` | 已有识别在途，等它结束 |
| 任务 `fallback: true` | 适配器失败后降级为固定文本，**不是成功**，要看 `error.code` |
| 页面空白 | `dist/` 缺失或未构建；`curl /api/health` 看 `frontend_readable` |

## 11. 升级与回滚

```bash
git pull                 # 或解压新版本
npm ci && npm run build && npm run build:server
npm test
scripts/start-10231.sh --stop
cp runtime/data/online-intent-mvp/intent.sqlite runtime/backups/intent-before-upgrade.sqlite
scripts/start-10231.sh
```

回滚：`git checkout <tag>` + 重新构建 + 恢复对应快照。基线标签为 `v0.1.0-baseline`。

## 12. 数据迁移到新机器

1. 停旧机服务，拷 `runtime/data/online-intent-mvp/` 整个目录（含 WAL）
2. 新机放好代码与 `dist`
3. 新机 `runtime/secrets/` 放自己的密钥（不要复用旧密钥）
4. 启动后 `curl /api/health` 与 `/api/status` 校验

## 13. 已知边界（对接前必须知道）

- **没有认证**：登录页只判断非空，服务端零校验。公网部署前必须加鉴权。
- **单实例**：同一数据目录只能跑一个进程；识别同一时刻只允许一个在途。
- **适配器只读**：仅支持只读查询语义，没有业务写入确认、异步回调、任务轮询。
- **降级机制**：适配器失败会返回固定文本并标记 `fallback`，调用方必须检查。
- **演示数据**：公司/职位/意图/知识等初始数据是演示配置，不代表真实业务口径。
- **Windows 未验证**：路径与信号处理只在 macOS/Linux 上验证过。

## 14. Docker 部署（linux/amd64）

适用于交付到客户服务器、不想在目标机装 Node 的场景。产物与步骤见 `deploy/docker/README.md`，此处只记要点：

- 镜像 `intent-studio:0.1.0`，多阶段构建；运行层只有 `dist`、服务端编译产物和 `node:22-bookworm-slim`，**没有 node_modules**（服务端零运行时依赖，前端是内联单文件）。
- 服务端新增 `--host` / `LISTEN_HOST`，容器内监听 `0.0.0.0`；本机默认仍是 `127.0.0.1`。
- `ALLOWED_HOSTS` 必须等于浏览器地址栏的 `host:port`，否则 Host/Origin 校验会 403；`HOST_PORT` 与它的端口必须一致。
- 状态全在 `./data/online-intent-mvp/`（SQLite + receipts + api.jsonl），compose 用 bind mount 挂出，备份打包该目录即可。
- 凭据：Jev 走 `secrets/jev-api-key` 挂成 `/run/secrets/jev-api-key`；WeKnora / DeepSeek 走 `.env`。密钥都不进镜像。
- 打包含已初始化的 SQLite（公司、意图、方案、适配器地址），首次启动即有示例贸易的完整配置。
- 构建与打包：`deploy/docker/build-image.sh` → `deploy/docker/pack-bundle.sh`，输出 `deploy/docker/dist/intent-studio-docker-amd64.tar.gz`（目标机 `docker load` + `docker compose up -d`）。
- 容器以 root 运行，`./data` 会归 root 所有；需要非 root 时改 compose 的 `user:` 并 `chown -R 1000:1000 data`。

## 15. 登录与凭据托管（2026-12-04）

服务端新增账号体系和凭据托管，解决"业务同学新增 RAG/API 方案时没有地方填密钥"的问题。

- **开关**：`AUTH_REQUIRED=1` 才强制登录；本机开发默认关闭，Docker 部署由 compose 默认打开。
- **账号**：`users` 表存 scrypt 派生的密码摘要，角色分 `admin`（可管理凭据与成员）和 `member`（只能用）。首次启动且没有任何账号时，用 `ADMIN_USER` / `ADMIN_PASSWORD` 创建管理员；之后改环境变量不会改已有账号的密码。
- **会话**：登录返回 32 字节随机 token，库里只存 SHA-256，Cookie 名 `intent_studio_session`，HttpOnly + SameSite=Lax，7 天过期。
- **凭据**：`credentials` 表只存 AES-256-GCM 密文（主密钥 `CREDENTIAL_MASTER_KEY`，base64 的 32 字节），接口 `GET/POST /api/credentials`、`DELETE /api/credentials/:name` 只返回名称、用途、末四位指纹和更新人；管理员才能写。
- **解析顺序**：适配器里的 `{{env:NAME}}` 先查进程环境变量，再查托管库，所以运维仍可用 `.env` 紧急覆盖。
- **界面**：左侧「凭据管理」页可增删托管凭据和成员；「解决方法 → 设置 → 凭据引用」改成可选已有名称的输入框（`datalist`）。
- **主密钥风险**：换掉主密钥后既有凭据无法解密，报 `credential_decrypt_failed`，只能重新录入；备份 `./data` 必须连同 `.env` 里的主密钥一起保存。
- 未启用登录时（本机），凭据页仍可访问，属于单用户本地模式。
