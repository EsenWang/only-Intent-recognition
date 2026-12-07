# 会话增量存储与恢复

## 保存方式

会话使用现有 SQLite `business_settings` 表，内部键以 `conversation-v2:` 开头；没有新增表或生产依赖。公司隔离的目录保存会话 ID、标题、职位和时间；每个会话保存输入、选项及轮次引用。轮次和执行资源按 SHA-256 内容寻址，不可变快照复用已有内容。

工作台启动读取目录及会话元数据，只读取当前会话的轮次；切换历史会话再加载其内容。新增轮次、回答或反馈只上传变化后的轮次与新增资源。已有快照不重复上传。大于 100000 个字符的快照分片上传，校验内容哈希后才提交；原 HTTP 2200000 字节限制保持不变。单快照上限 100 MB。未完成分片不进入会话引用；已提交分片清理不影响历史快照。

## API

以下路径中的公司和会话 ID 必须 URL 编码；写请求需要工作台 Origin 和 `Content-Type: application/json`。

- `GET /api/companies/:company/conversations`：目录及 revision；首次读取按需迁移旧全量记录。
- `PUT /api/companies/:company/conversations`：`{value:{activeId,items},revision}`，提交目录。
- `GET /api/companies/:company/conversations/:id`：会话元数据及 `turnRefs:[{id,hash}]`。
- `PUT /api/companies/:company/conversations/:id`：`{value,revision}`，先上传快照再保存会话。
- `GET /api/companies/:company/conversation-blobs/:hash`：返回 `{value}`，其中 value 为原 JSON 字符串。
- `PUT /api/companies/:company/conversation-blobs/:hash`：`{value}` 直接提交，或 `{chunks:N}` 校验并合并分片。
- `PUT /api/companies/:company/conversation-blobs/:hash/chunks/:index`：`{value}`，从 0 开始，每片最多 100000 字符。
- `GET /api/business/settings?conversation_metadata=1`：旧会话行仅返回 key/revision，value 为 null；内部快照不在普通配置接口返回。

目录和会话通过 revision 防止陈旧页面覆盖；相同内容重试幂等。移除会话仅移出目录，旧记录和快照保留。不同公司不能读取彼此的快照。旧全量会话写入口在公司迁移后返回升级提示，不能再写出两套历史。

## 浏览器恢复

首次载入新版时，在替换旧 localStorage 缓存前，将完整缓存存入 IndexedDB 数据库 `intent-studio-conversation-recovery` 的 `copies` 对象仓库。键 `<原会话key>:original` 保留迁移原件，原会话 key 保存 `{pending,store}`。

每次会话上传前先写入恢复副本；服务端确认全部提交后标记 pending=false。失败时不显示保存成功。刷新后将 pending 副本中的新轮次和新回答合并回服务端历史；不覆盖原识别证据。localStorage 此后仅保留 `storageVersion:2` 目录摘要，不存全部报告。恢复副本和 SQLite 均可能包含对话及资源内容，应按业务数据保护；浏览器清除网站数据会删除恢复副本。

不要在旧页面报错后清除网站数据。新版加载前工具无法读取用户当前浏览器的未同步缓存；自动恢复在用户原浏览器刷新加载新版时执行。若浏览器禁用 IndexedDB 或存储不足，页面明确报错，应保留原页面数据。

## 回滚

本次修改前的一致性数据库备份、相关源码及前后端构建位于：
`runtime/backups/incremental-conversations-20261020-170947/`。

部署前另存最新数据库为该目录中的 `intent-before-restart.sqlite`。需要回滚时先停止服务，将当前数据库另做一致性备份，恢复旧源码/构建与所需备份数据库，再按原命令启动 10231。恢复旧数据库会失去备份时刻之后的新增记录；不要直接覆盖唯一一份新数据。旧全量会话原记录在新版中保留，但不再更新，因此运行新版后应优先排障修复，不能只启动旧构建并认为新历史仍会出现。
