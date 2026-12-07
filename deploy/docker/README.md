# 意图识别工作台 · Docker 部署（linux/amd64）

单容器方案：前端是构建期内联的单个 `index.html`，服务端只用 Node 内置模块和 `node:sqlite`，所以镜像里没有 `node_modules`，也不需要外置数据库。

## 1. 前置

- 服务器：x86_64（amd64）、Linux、Docker 20.10+、Docker Compose（v2 的 `docker compose` 或 CentOS 7 上常见的 v1 `docker-compose` 都可以，v1 会忽略文件里的 `name:` 字段）
- 网络出口：需要能访问 `openrouter.ai`（意图识别）和你的 WeKnora 地址（真实 RAG）

CentOS 7 这类老系统也能跑，但老 Docker 的 seccomp 会拦掉新版 glibc 的 `clone3`，容器会以 139 反复重启。compose 里已经默认加了 `security_opt: seccomp=unconfined` 规避；Docker 升级到 20.10.10 以上后可以删掉那两行。

## 2. 上传并解包

```sh
scp intent-studio-docker-amd64.tar.gz user@server:/opt/
ssh user@server
cd /opt && tar xzf intent-studio-docker-amd64.tar.gz
cd intent-studio-docker-amd64
```

解包后结构：

```
docker-compose.yml
.env                                   # 已填好密钥、管理员初始密码、凭据主密钥
data/online-intent-mvp/intent.sqlite   # 已初始化：公司、21 个意图、9 个方案、适配器地址
secrets/jev-api-key                    # 已填入项目现用的 Jev 密钥
image/intent-studio-0.1.0-amd64.tar.gz # 镜像本体
```

## 3. 配置

密钥、域名、管理员密码都已在包里，**正常不需要改配置**。确需调整时：

```sh
vi .env
```

本包已预置 `ALLOWED_HOSTS=intent.example.invalid`，域名一致时直接启动即可。换域名时改这一行：**它必须等于浏览器地址栏里的 host:port**，多个用英文逗号分隔，不能带 `http://`。

- 直连 IP：`192.0.2.20:10231`
- 换了端口（`HOST_PORT=9000`）：`192.0.2.20:9000`
- 走 nginx 域名：`intent.example.invalid`（80/443 不用带端口）

留空或填错时：留空 `docker compose` 会直接报错并提示这一项；填错则是页面能打开、接口 403 `invalid_host`。`HOST_PORT` 与 `ALLOWED_HOSTS` 的端口必须一致。

换密钥：`WEKNORA_API_KEY` / `DEEPSEEK_API_KEY` 改 `.env`，Jev 改 `secrets/jev-api-key`，改完 `docker compose up -d` 重建容器才生效。

> 这个部署包内含明文密钥，按机密文件保管；部署完成后把上传到服务器的压缩包删掉。

## 4. 启动

```sh
docker load -i image/intent-studio-0.1.0-amd64.tar.gz
docker compose up -d
docker compose ps          # 等 STATUS 变成 healthy
docker compose logs -f     # 应看到 {"url":"http://0.0.0.0:10231/", ...}
```

浏览器打开 `https://你的域名/`（或 `http://<IP>:<HOST_PORT>/`），用 `.env` 里的 `ADMIN_USER` / `ADMIN_PASSWORD` 登录，进「示例贸易」→ 测试工作台即可。

密码在打包输出里打印过一次，也写在 `.env`。`ADMIN_PASSWORD` 只用于首次创建管理员，之后改它不会改已有账号的密码——要改密码在「凭据管理 → 成员」里重新建号，或用 API 重置后删旧号。

## 4.1 凭据管理（谁都能加方案，不用再找运维）

左侧「凭据管理」页：

- **托管凭据**：管理员直接录入密钥（名称 + 用途 + 值），值用 `CREDENTIAL_MASTER_KEY` 做 AES-256-GCM 加密后落库，界面和接口只返回名称与末四位指纹。
- **引用方式**：在「解决方法 → 设置」里「凭据引用」下拉选名称，或请求头写 `{{env:名称}}`。方案配置里永远只有名称。
- **成员**：管理员可以加人，角色分管理员（能管凭据）和成员（只能用、不能看/改密钥）。
- **环境变量中的凭据**：`.env` 里已有的名字会列出来，只读；改值要改 `.env` 后重建容器。

解析顺序是「进程环境变量优先，其次托管库」，所以运维仍可用 `.env` 紧急覆盖某个凭据，不用动界面。

`CREDENTIAL_MASTER_KEY` 一旦更换，已托管的凭据就解不开（报 `credential_decrypt_failed`），只能重新录入。备份 `./data` 时要连同 `.env` 里的主密钥一起保存，否则恢复后凭据不可用。

## 5. 数据与备份

所有状态都在 `./data/online-intent-mvp/`：

- `intent.sqlite`：公司、意图、方案、适配器配置、会话、处理任务
- `receipts/`：每轮识别/处理的原始回执
- `api.jsonl`：访问日志（超过 5MB 自动轮转）

备份（服务运行时也安全）：

```sh
docker compose stop
tar czf intent-studio-data-$(date +%F).tar.gz data
docker compose start
```

恢复：停服务，用备份覆盖 `data/`，再启动。**不要**只替换单个 sqlite 文件而留下旧的 `-wal`/`-shm`。

重置演示数据：`docker compose down && rm -rf data && docker compose up -d`（然后用最初包里的 `data/` 恢复）。

## 6. 升级镜像

```sh
docker load -i image/intent-studio-0.1.1-amd64.tar.gz
sed -i 's/^IMAGE=.*/IMAGE=intent-studio:0.1.1/' .env
docker compose up -d
```

`./data` 不动，配置和会话都在。前端有改动必须重新打镜像，页面是构建期内联的，不能只替换 html。

## 7. 排错

| 现象 | 原因 |
|---|---|
| 点「新建对话 / 新建职位」没反应，刷新后白屏 | `http://域名` 不是安全上下文，浏览器不提供 `crypto.randomUUID`。旧镜像的退化实现会自己调自己（`RangeError: Maximum call stack size exceeded`），新建动作直接抛错、React 整树被卸载成白屏。**10:16 之后的镜像已修复**；前端是构建期内联的，必须重新 `docker load` 镜像，换 html 无效 |
| 接口 403 `invalid_host` | `.env` 的 `ALLOWED_HOSTS` 与实际访问的 host:port 不一致。新版按「域名相同，且双方都写了端口时才比较端口」匹配，写了 `intent.example.invalid` 也能匹配 `intent.example.invalid:10231`；早期镜像要求完全相等 |
| 写操作 403 `origin_required` | 用 IP 访问但 `ALLOWED_HOSTS` 只写了域名，或反过来 |
| 识别返回 503 `live_disabled` | 容器没带 `--allow-live`（compose 里已带），或 Jev 密钥缺失 |
| 识别返回 401/429 | Jev 密钥无效或额度不足 |
| RAG 回答是 `3` | 适配器失败降级（固定测试值），看任务 `error.code`：`credential_missing` / `adapter_timeout` / `connection_failed` |
| 容器 unhealthy | 多数是 `./data` 权限：默认以 root 运行可直接写；若改了 `user:`，先 `chown -R 1000:1000 data` |
| 页面报 `Cannot read properties of undefined (reading 'digest')` | 用 `http://域名` 打开时不是安全上下文，浏览器不提供 `crypto.subtle` / `crypto.randomUUID`。镜像内置了退化实现，正常不会再报；配 HTTPS 则从根上解决 |
| 容器 `Restarting (139)` | CentOS 7 等老内核 + Docker < 20.10.10 的 seccomp 会拦 glibc 的 `clone3`，日志里是 `uv_thread_create` 断言失败。compose 已默认带 `security_opt: seccomp=unconfined`；Docker ≥ 20.10.10 可删掉这两行 |
| 接口 401 `unauthorized` | 未登录或会话过期（7 天），重新登录即可 |
| 凭据页提示「未启用凭据托管」 | `.env` 缺 `CREDENTIAL_MASTER_KEY`，补上后 `up -d` |
| 启动报 `admin_password_missing` | 开了 `AUTH_REQUIRED=1` 但 `.env` 没有 `ADMIN_PASSWORD`（至少 8 位） |
| 凭据报 `credential_decrypt_failed` | 主密钥换过，重新录入该凭据 |
| 改完 `.env` 没生效 | `docker compose up -d` 会重建容器；只 `restart` 不重新读 env |

## 8. 安全须知

容器默认强制登录（`AUTH_REQUIRED=1`，账号见 `.env` 的 `ADMIN_USER` / `ADMIN_PASSWORD`），但仍是 HTTP 明文传输：

- 只在内网开放，或前面挂 nginx 做 HTTPS / IP 白名单
- 不要把 10231 直接映射到公网；需要公网访问就上 HTTPS，同时顺带消除前面那批「非安全上下文」问题
- 密钥只放在 `.env` 和 `secrets/jev-api-key`，两者都已在 `.gitignore` 里，别提交
- 部署包本身带明文密钥，转发/存档按机密文件处理；怀疑泄露就换密钥重新打一个包
