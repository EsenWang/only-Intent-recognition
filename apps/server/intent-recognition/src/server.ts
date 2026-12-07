import http from 'node:http';
import { readFileSync, appendFileSync, mkdirSync, existsSync, unlinkSync, writeFileSync, statSync, renameSync } from 'node:fs';
import { resolve, dirname, join, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Fault, exact, requireThat, object, string, now, ENDPOINT, MODEL } from './contracts.js';
import { Store } from './store.js';
import { Business } from './business.js';
import { ConversationStorage } from './conversation-storage.js';
import { RecognitionService } from './service.js';
import { JevRelay, ContractFixture } from './provider.js';
import { Auth, SESSION_COOKIE, readCookie, sessionCookie, clearCookie } from './auth.js';
import { Credentials, envCredentialNames, referencedCredentialNames } from './credentials.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
export function hostPolicy(origin: string, extra?: string) {
  const defaultHost = new URL(origin).host;
  const added = (extra ?? '').split(',').map(value => value.trim()).filter(Boolean);
  for (const host of added) requireThat(/^[A-Za-z0-9.\-:[\]]+$/.test(host), 'invalid_host', `ALLOWED_HOSTS 含无效条目：${host}`);
  return { hosts: new Set([defaultHost, ...added]), origins: new Set([origin, ...added.flatMap(host => [`http://${host}`, `https://${host}`])]) };
}
/**
 * Host 白名单按「域名 + 端口都写了就必须都相等；只写域名就忽略端口」比较。
 * 浏览器地址栏是 http://域名:10231，而运维配置里通常只写域名；反过来走 nginx 443 时
 * 请求又不带端口。严格字符串相等会把这两种正常场景都判成 invalid_host。
 */
export function hostAllowed(policy: { hosts: Set<string> }, host: string) {
  if (policy.hosts.has(host)) return true;
  const name = host.replace(/:\d+$/, '');
  const port = /:(\d+)$/.exec(host)?.[1];
  for (const entry of policy.hosts) {
    const entryName = entry.replace(/:\d+$/, '');
    if (entryName !== name) continue;
    const entryPort = /:(\d+)$/.exec(entry)?.[1];
    if (!entryPort || !port || entryPort === port) return true;
  }
  return false;
}
export function createHttpServer(service: RecognitionService, frontend: string, origin: string, extraOrigin?: string, credentials = new Credentials(service.store)) {
  const auth = new Auth(service.store);
  const business = new Business(service.store, name => credentials.resolve(name));
  const conversations = new ConversationStorage(service.store);
  const policy = hostPolicy(origin, process.env.ALLOWED_HOSTS);
  const origins = new Set([...policy.origins, ...(extraOrigin ? [extraOrigin] : [])]);
  // 请求处理里任何未捕获异常都不能带走整个服务：外层兜住 promise，respond 自身也不再抛出。
  return http.createServer((req, res) => {
    handle(req, res).catch(() => { try { res.destroy(); } catch { /* 连接已断开 */ } });
  });
  async function handle(req: http.IncomingMessage, res: http.ServerResponse) {
    const startedAt = performance.now();
    let result: unknown, status = 200, correlation: string | null = null, faultCode: string | null = null;
    const extraHeaders: Record<string, string> = {};
    // 访问日志：单文件超过 5MB 时按时间戳轮转，避免无限增长。
    const writeAccessLog = (entry: Record<string, unknown>) => {
      const file = join(service.dataDir, 'api.jsonl');
      try {
        if (existsSync(file) && statSync(file).size > 5 * 1024 * 1024) renameSync(file, join(service.dataDir, `api-${now().replace(/[:.]/g, '-')}.jsonl`));
      } catch { /* 轮转失败不影响请求结果 */ }
      try { appendFileSync(file, JSON.stringify(entry) + '\n', { mode: 0o600 }); } catch { /* 数据接口仍返回各自的持久化结果 */ }
    };
    // headers 已发出（静态文件写过、或客户端中途断开）时不再写第二次，否则会抛 ERR_HTTP_HEADERS_SENT 并退出进程。
    const respond = () => {
      try {
        if (res.headersSent || res.writableEnded) { if (!res.writableEnded) res.end(); return; }
        res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extraHeaders });
        res.end(JSON.stringify(result));
      } catch { try { res.destroy(); } catch { /* 尽力清理，不影响其他请求 */ } }
    };
    try {
      requireThat(hostAllowed(policy, req.headers.host ?? ''), 'invalid_host', '该 Host 未获允许，请用本机地址或通过 ALLOWED_HOSTS / --allow-host 显式放行。', 403);
      requireThat(!req.headers.origin || origins.has(req.headers.origin) || (() => { try { return hostAllowed(policy, new URL(req.headers.origin!).host); } catch { return false; } })(), 'invalid_origin', '调用来源未获允许。', 403);
      const url = new URL(req.url!, origin), route = url.pathname.split('/').filter(Boolean);
      if (!url.pathname.startsWith('/api/')) {
        requireThat(req.method === 'GET', 'method', '不支持的请求方式。', 405);
        const file = resolve(frontend, `.${decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)}`);
        const within = relative(resolve(frontend), file);
        requireThat(within !== '..' && !within.startsWith(`..${process.platform === 'win32' ? '\\' : '/'}`) && !isAbsolute(within) && existsSync(file) && statSync(file).isFile(), 'not_found', '页面尚未构建或文件不存在，请先执行前端构建。', 404);
        const content = readFileSync(file);
        const mime = file.endsWith('.html') ? 'text/html; charset=utf-8' : file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'application/octet-stream';
        res.writeHead(200, { 'Content-Type': mime, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' }); res.end(content); return;
      }
      let body: Record<string, any> = {};
      if (req.method !== 'GET') {
        requireThat(origins.has(req.headers.origin ?? ''), 'origin_required', '写入请求必须来自工作台。', 403);
        requireThat(req.headers['content-type']?.split(';')[0] === 'application/json', 'content_type', '请使用JSON请求。', 415);
        const chunks: Buffer[] = []; let size = 0;
        for await (const chunk of req) { size += chunk.length; requireThat(size <= 2200000, 'body_too_large', '请求超过本机服务2200000字节限制。', 413); chunks.push(chunk); }
        try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { throw new Fault('invalid_json', 'JSON格式无效。'); }
        requireThat(object(body), 'invalid_body', '请求必须是JSON对象。'); correlation = typeof body.request_id === 'string' ? body.request_id : null;
      }
      const method = req.method;
      const token = readCookie(req.headers.cookie, SESSION_COOKIE);
      const currentUser = auth.authenticate(token);
      const isAuthRoute = route[1] === 'auth';
      // 健康检查、登录相关接口始终公开；其余接口在启用登录后必须带会话。
      requireThat(!auth.enabled || isAuthRoute || route[1] === 'health' || currentUser, 'unauthorized', '登录已失效，请重新登录。', 401);
      // 未启用登录时是本机单用户模式，视为管理员，否则凭据与成员接口在本地永远 403。
  const requireAdmin = () => requireThat(!auth.enabled || currentUser?.role === 'admin', 'forbidden', '该操作需要管理员权限。', 403);
      if (route[1] === 'auth' && route[2] === 'login' && method === 'POST') {
        const username = string(body.username, '账号', 64), password = string(body.password, '密码', 200);
        const session = auth.login(username, password);
        extraHeaders['Set-Cookie'] = sessionCookie(session.token);
        result = { user: session.user };
      }
      else if (route[1] === 'auth' && route[2] === 'logout' && method === 'POST') { auth.logout(token); extraHeaders['Set-Cookie'] = clearCookie(); result = { ok: true }; }
      else if (route[1] === 'auth' && route[2] === 'me' && method === 'GET') result = { auth_enabled: auth.enabled, user: currentUser };
      else if (route[1] === 'credentials' && !route[2] && method === 'GET') result = { vault: credentials.enabled(), items: credentials.list(), env: envCredentialNames(referencedCredentialNames(business.adapters() as any)).filter(name => !credentials.has(name)) };
      else if (route[1] === 'credentials' && !route[2] && method === 'POST') { requireAdmin(); result = credentials.put(string(body.name, '凭据名称', 64), string(body.label ?? '', '用途说明', 80, true), string(body.value, body.kind === 'config' ? '配置值' : '密钥值', 8000), currentUser?.username ?? '本机用户', body.kind === 'config' ? 'config' : 'secret'); }
      else if (route[1] === 'credentials' && route[2] && method === 'DELETE') { requireAdmin(); credentials.remove(decodeURIComponent(route[2])); result = { ok: true }; }
      else if (route[1] === 'users' && !route[2] && method === 'GET') { requireAdmin(); result = auth.listUsers(); }
      else if (route[1] === 'users' && !route[2] && method === 'POST') { requireAdmin(); result = auth.addUser(string(body.username, '账号', 64), string(body.password, '密码', 200), body.role === 'member' ? 'member' : 'admin'); }
      else if (route[1] === 'users' && route[2] && method === 'DELETE') { requireAdmin(); result = auth.removeUser(decodeURIComponent(route[2])); }
      else if (route[1] === 'business' && route[2] === 'settings' && method === 'GET') result = business.settings(url.searchParams.has('conversation_metadata'));
      else if (route[1] === 'business' && route[2] === 'settings' && method === 'PUT') result = business.save(body);
      else if (route[1] === 'companies' && route[2] && route[3] === 'conversations' && route.length === 4 && method === 'GET') result = await conversations.index(decodeURIComponent(route[2]));
      else if (route[1] === 'companies' && route[2] && route[3] === 'conversations' && route.length === 4 && method === 'PUT') result = conversations.saveIndex(decodeURIComponent(route[2]), body);
      else if (route[1] === 'companies' && route[2] && route[3] === 'conversations' && route[4] && route.length === 5 && method === 'GET') result = conversations.conversation(decodeURIComponent(route[2]), decodeURIComponent(route[4]));
      else if (route[1] === 'companies' && route[2] && route[3] === 'conversations' && route[4] && route.length === 5 && method === 'PUT') result = conversations.saveConversation(decodeURIComponent(route[2]), decodeURIComponent(route[4]), body);
      else if (route[1] === 'companies' && route[2] && route[3] === 'conversation-blobs' && route[4] && route.length === 5 && method === 'GET') result = conversations.getBlob(decodeURIComponent(route[2]), route[4]);
      else if (route[1] === 'companies' && route[2] && route[3] === 'conversation-blobs' && route[4] && route.length === 5 && method === 'PUT') result = conversations.putBlob(decodeURIComponent(route[2]), route[4], body);
      else if (route[1] === 'companies' && route[2] && route[3] === 'conversation-blobs' && route[4] && route[5] === 'chunks' && route.length === 7 && method === 'PUT') result = conversations.putChunk(decodeURIComponent(route[2]), route[4], Number(route[6]), body);
      else if (route[1] === 'companies' && route[2] && route[3] === 'solutions' && route[4] && route[5] === 'adapter' && route.length === 6 && method === 'GET') result = business.solutionAdapter(decodeURIComponent(route[2]), decodeURIComponent(route[4]));
      else if (route[1] === 'companies' && route[2] && route[3] === 'solutions' && route[4] && route[5] === 'adapter' && route.length === 6 && method === 'PUT') result = business.configureSolution(decodeURIComponent(route[2]), decodeURIComponent(route[4]), body);
      else if (route[1] === 'adapters' && method === 'GET') result = business.adapters();
      else if (route[1] === 'adapters' && route[2] && method === 'PUT') result = business.configure(route[2], body);
      else if (route[1] === 'handling' && method === 'POST') result = await business.execute(body);
      else if (route[1] === 'handling' && route[2] && method === 'GET') result = business.task(route[2]);
      else if (route[1] === 'health' && method === 'GET') {
        let writable = true; try { writeFileSync(join(service.dataDir, '.health-check'), `${now()}\n`); unlinkSync(join(service.dataDir, '.health-check')); } catch { writable = false; }
        // 供应商是否就绪只作为诊断项：凭据损坏或网络异常不应该让健康检查 500。
        let providerConfigured = false;
        try { providerConfigured = await service.provider.configured(); } catch { providerConfigured = false; }
        result = { ok: writable, service: 'up', sqlite_writable: writable, frontend_readable: existsSync(frontend), schema_version: business.schemaVersion(), provider_configured: providerConfigured, source: service.provider.source };
        if (!writable || !existsSync(frontend)) status = 503;
      } else if (route[1] === 'status' && method === 'GET') {
        const recent = service.store.all('requests')[0];
        result = { live_enabled: service.live, provider_configured: await service.provider.configured(), source: service.provider.source, busy: service.busy, last_request: recent ? { id: recent.id, status: recent.status, at: recent.completed_at ?? recent.created_at } : null, requested_model: MODEL, endpoint: ENDPOINT };
      } else if (route[1] === 'workspaces' && route.length === 2) {
        if (method === 'GET') result = service.store.all('workspaces').map(({ draft: _draft, ...meta }) => meta);
        else if (method === 'POST') result = service.createWorkspace(body);
        else throw new Fault('method', '不支持的请求方式。', 405);
      } else if (route[1] === 'workspaces' && route[2]) {
        const wid = route[2], resource = route[3], rid = route[4], action = route[5]; service.workspace(wid);
        if (!resource && method === 'GET') result = service.view(wid);
        else if (resource === 'draft' && method === 'PUT') result = service.draft(wid, body);
        else if (resource === 'publish' && method === 'POST') result = service.publish(wid, body);
        else if (resource === 'preview' && method === 'POST') result = service.preview(wid, body);
        else if (resource === 'sessions' && !rid && method === 'POST') { exact(body, []); result = service.createSession(wid); }
        else if (resource === 'sessions' && rid && method === 'GET') result = service.session(rid, wid);
        else if (resource === 'sessions' && rid && method === 'PUT') result = service.editSession(wid, rid, body);
        else if (resource === 'recognitions' && !rid && method === 'POST') result = service.submit(wid, body);
        else if (resource === 'recognitions' && rid && !action && method === 'GET') { correlation = rid; result = service.record(rid, wid); }
        else if (resource === 'recognitions' && rid && action === 'retry' && method === 'POST') { exact(body, []); correlation = rid; result = service.retry(wid, rid); }
        else if (resource === 'recognitions' && rid && action === 'corrections' && method === 'POST') result = service.correct(wid, rid, body);
        else throw new Fault('not_found', '接口不存在。', 404);
      } else throw new Fault('not_found', '接口不存在。', 404);
    } catch (error) {
      // 兜底异常必须留痕，否则线上只能看到一个笼统的 internal_error。
      if (!(error instanceof Fault)) console.error('[request-error]', req.method, req.url, error);
      const fault = error instanceof Fault ? error : new Fault('internal_error', '本机服务处理失败，未确认保存成功；请重新读取记录。', 500); status = fault.status; faultCode = fault.code; result = { error: { code: fault.code, message: fault.message } };
    }
    writeAccessLog({ at: now(), method: req.method, path: req.url, request_id: correlation, status, ms: Math.round(performance.now() - startedAt), ...(faultCode ? { error: faultCode } : {}) });
    respond();
  }
}

async function main() {
  const args = process.argv.slice(2), get = (name: string) => { const index = args.indexOf(name); return index < 0 ? undefined : args[index + 1]; };
  const port = Number(get('--port') ?? 5173); requireThat(Number.isInteger(port) && port >= 1024 && port <= 65535, 'invalid_port', '端口无效。');
  // 默认只监听回环地址；容器或反向代理场景显式传 --host 0.0.0.0 / LISTEN_HOST。
  const host = get('--host') ?? process.env.LISTEN_HOST?.trim() ?? '127.0.0.1';
  requireThat(/^[A-Za-z0-9.\-:[\]]+$/.test(host), 'invalid_host', '监听地址无效。');
  const dataDir = resolve(get('--data-dir') ?? join(ROOT, 'runtime/data/online-intent-mvp'));
  const seedDir = resolve(get('--seed-dir') ?? join(ROOT, 'runtime/data/poc/jev-intent-v1/intents/checkpoints/boundary-v0.2-20261012-01'));
  const frontend = resolve(get('--frontend') ?? join(ROOT, 'dist'));
  mkdirSync(dataDir, { recursive: true, mode: 0o700 }); const lock = join(dataDir, '.server.lock');
  if (existsSync(lock)) { let alive = false; try { const prior = JSON.parse(readFileSync(lock, 'utf8')); process.kill(prior.pid, 0); alive = true; } catch {} requireThat(!alive, 'data_in_use', '该数据目录已有运行中的服务，请使用原服务或独立目录。', 409); unlinkSync(lock); }
  writeFileSync(lock, JSON.stringify({ pid: process.pid, port, at: now() }), { flag: 'wx', mode: 0o600 });
  const store = new Store(join(dataDir, 'intent.sqlite'));
  const credentials = new Credentials(store);
  const fixture = args.includes('--fixture'), service = new RecognitionService(store, fixture ? new ContractFixture(Number(get('--fixture-delay-ms') ?? 120)) : new JevRelay(name => credentials.resolve(name)), dataDir, seedDir, args.includes('--allow-live'));
  const extra = get('--dev-origin'); if (extra) requireThat(/^http:\/\/127\.0\.0\.1:\d+$/.test(extra), 'invalid_origin', '开发origin必须是明确的127.0.0.1地址。');
  const allowHosts = args.reduce<string[]>((list, arg, index) => arg === '--allow-host' && args[index + 1] ? [...list, args[index + 1] as string] : list, []);
  if (allowHosts.length) process.env.ALLOWED_HOSTS = [...(process.env.ALLOWED_HOSTS?.split(',') ?? []), ...allowHosts].map(value => value.trim()).filter(Boolean).join(',');
  const server = createHttpServer(service, frontend, `http://127.0.0.1:${port}`, extra, credentials);
  const cleanup = () => { try { unlinkSync(lock); } catch {} };
  server.on('error', error => { cleanup(); console.error(error.message); process.exitCode = 1; });
  server.listen(port, host, () => console.log(JSON.stringify({ url: `http://${host}:${port}/`, listen_host: host, data_dir: dataDir, live_enabled: service.live, source: service.provider.source, allowed_hosts: process.env.ALLOWED_HOSTS ?? null })));
  let stopping = false;
  const stop = async () => { if (stopping) return; stopping = true; server.close(); await service.idle(); store.close(); cleanup(); process.exit(0); };
  process.once('SIGTERM', stop); process.once('SIGINT', stop);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(e => { console.error(e.message); process.exitCode = 1; });
