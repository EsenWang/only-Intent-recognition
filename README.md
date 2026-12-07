# 意图识别工作台

一个可以本地运行的意图配置、识别与处理编排工作台。使用 React + TypeScript 构建界面，Node.js 提供 API 与静态文件服务，SQLite 保存配置、发布版本、会话和执行记录。

核心流程：

```text
用户问题与上下文
  → 使用当前启用版本识别意图
  → 按意图绑定选择解决方案
  → 服务端调用 SQL / API / RAG 适配器
  → 展示回答、引用、追问或错误，并保存执行记录
```

## 能做什么

- **配置识别标准**：管理公司、职位和意图，编辑定义、纳入/排除条件、上下文规则、临近意图区分、正例和反例。
- **版本发布**：区分草稿与启用版本，支持版本恢复；请求保留所用版本和输入快照。
- **识别模式**：支持关键词演示与真实 Jev 接口；包含直判、分级识别和多意图相关实现，具体行为取决于职位设置。
- **解决方案编排**：SQL、API、RAG 统一从服务端发起调用，同类型方案可以绑定不同接口；接口配置按公司和方案隔离。
- **适配器协议**：支持统一 JSON、自定义 JSON 请求体及回答路径、Text2SQL SSE、先创建会话再执行问答的 SSE 接口。
- **测试与追溯**：测试工作台支持历史会话、执行状态、人工反馈、引用展示及补充信息；会话按轮次增量保存，执行资源按内容去重。
- **可选认证与凭据托管**：可启用服务端账号/会话；凭据支持服务端环境变量和加密托管，托管功能需要单独配置主密钥。
- **轻量交付**：一个 Node 服务提供前端和 API，包含 Docker 部署文件及独立意图核心移植包。

## 运行要求

- Node.js **22.13 或以上**，推荐使用 `.nvmrc` 指定的 **22.15.1**。
- npm。后端使用 Node 内置的 `node:sqlite`，无需另装数据库服务。
- 真实 Jev、SQL、API、RAG 调用需要自行准备可用服务、凭据及对应业务数据。

仓库提供源码和脱敏示例，不包含本地 SQLite、真实密钥、历史客户会话或本机部署产物。

## 快速启动

```bash
git clone https://github.com/EsenWang/only-Intent-recognition.git
cd only-Intent-recognition
npm ci
npm ci --prefix apps/server/intent-recognition
npm run build:server
npm run build
```

### 不调用真实模型的合同测试模式

```bash
npm run start:fixture -- --port 10231
```

打开 <http://127.0.0.1:10231/>。Fixture 仅用于验证识别接口合同，结果不能作为真实模型预测或业务执行证据；外部解决方案仍由各自配置决定，fixture 不会自动替换它们。

### 使用真实 Jev

macOS / Linux 可使用项目启动脚本。先创建密钥目录，把有效 Jev 密钥保存在 `runtime/secrets/jev-api-key`，再启动：

```bash
mkdir -p runtime/secrets
# 将密钥写入 runtime/secrets/jev-api-key，勿提交该文件
chmod 600 runtime/secrets/jev-api-key
bash scripts/run-foreground.sh
```

脚本默认监听 10231，加载本地密钥并开启真实识别。首次启动还会创建凭据托管主密钥 `runtime/secrets/credential-master-key`，需要与数据一同妥善备份。

也可以自行设置 `JEV_API_KEY` 或 `JEV_API_KEY_FILE`，再运行跨平台 Node 入口：

```bash
node apps/server/intent-recognition/dist/server.js --port 10231 --allow-live
```

仅添加 `--allow-live` 不会自动加载密钥文件。密钥未配置时服务仍可启动，真实识别会明确报错。识别 provider 的 `configured` 状态不代表密钥额度或外部模型调用已通过验证。

### 健康检查

```bash
curl http://127.0.0.1:10231/api/health
```

返回服务、数据目录可写性、前端文件可读性、schema 版本及识别 provider 配置状态。

## 使用流程

1. 选择或创建公司、职位及意图，补充识别边界和示例。
2. 在识别设置中选择模式；真实 Jev 使用前需要保存并启用识别版本。
3. 在解决方案中配置独立接口、协议、请求模板、凭据引用及超时；再将意图绑定到方案。
4. 打开测试工作台，输入问题和必要上下文，核对识别结果、实际执行状态、回答及来源。
5. 根据反馈调整草稿，验证后发布；避免将测试值或模型生成内容当作已确认的业务事实。

本地默认不强制认证。若启用 `AUTH_REQUIRED=1`，首次初始化需要设置 `ADMIN_PASSWORD`（至少 8 位），`ADMIN_USER` 默认是 `admin`。不要把任何演示输入理解成预置的真实账号。

## 真实能力与边界

| 能力 | 说明 |
| --- | --- |
| 关键词演示 | 本地规则匹配，分数不是模型概率 |
| Jev | 请求 `typesafe/jev-1.13`，需要有效凭据与已启用配置 |
| Fixture | 验证接口合同，不证明分类质量 |
| SQL / API / RAG | 调用外部适配器；仓库本身不提供完整业务数据库或知识库 |
| 固定测试模式 | SQL/API/RAG 分别返回 `1/2/3`，不访问外部适配器 |
| 失败降级 | 现有处理链可能返回固定测试值，同时保留失败/未知状态；这不代表业务成功 |
| 兜底意图 | 当前自动及手动执行入口仍会拦截兜底，绑定方案不会自动解除限制 |
| 分级与多意图 | 已有实现与测试入口，不应据此宣称所有业务场景已经验收 |

会话创建式 SSE 每次请求默认创建新外部会话；这不等于已实现所有外部系统的连续追问协议。认证、凭据托管和部署文件的存在，也不代表已完成公网生产安全验收。

## 开发与验证

```bash
npm test
npm run test:core
npm run build
npm run lint
```

`npm test` 构建后端并执行现有测试，主要使用临时 SQLite 和本地假适配器，不依赖真实业务密钥。`test:core` 验证独立核心移植包。

前端开发：

```bash
node apps/server/intent-recognition/dist/server.js --port 4200 --dev-origin http://127.0.0.1:5173
# 另一个终端
npm run dev
```

开发前端在 5173，将 `/api` 转发到 4200；这只是开发方式，日常运行仍使用 10231 单入口。Windows 使用 Node 入口，并在当前终端设置所需环境变量；Bash 脚本不是 Windows 原生命令。

## 数据与目录

```text
src/                               React 页面、识别配置和解决方案调用
apps/server/intent-recognition/     Node API、识别服务、SQLite 与适配器
scripts/                           构建、启动和本地维护脚本
tests/                             集成与回归测试
port/                              独立意图核心移植包
deploy/docker/                     Dockerfile、Compose 和部署说明
docs/                              协议与实现说明
runtime/                           本机数据库、密钥、回执和日志（不提交）
```

默认数据库：`runtime/data/online-intent-mvp/intent.sqlite`。服务端配置和历史使用 SQLite；浏览器保留兼容缓存与恢复副本。未同步提示出现时，应保留页面及恢复数据，不能把本地缓存视为服务端已确认保存。

备份运行中的 SQLite 应使用 SQLite backup API 或先停止服务；不要只复制数据库主文件而忽略 WAL。凭据托管主密钥丢失或变更后，已有加密凭据将无法正常解密。

## 部署与接口文档

- [部署与系统集成](docs/DEPLOYMENT_AND_INTEGRATION.md)
- [Docker 部署](deploy/docker/README.md)
- [适配器统一协议](docs/ADAPTER_PROTOCOL.md)
- [适配器配置与 SSE](docs/ADAPTER_STANDARD_V1.md)
- [会话增量存储与恢复](docs/CONVERSATION_STORAGE.md)
- [独立核心移植包](port/README.md)

部分文档保留了历史阶段说明；启动命令和当前能力边界以本 README 及对应源码为准。示例接口域名为占位地址，部署时必须替换为自己的服务。
