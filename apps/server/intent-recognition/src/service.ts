import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync, openSync, fsyncSync, closeSync } from 'node:fs';
import { join } from 'node:path';
import { buildRequest, buildRequestTemplate, exact, Fault, hash, id, identity, now, object, requireThat, string, validateConfig, validateInput, validateResponse, type Config, type Input, type Json } from './contracts.js';
import { argmax, composeLevelRequest, mergeTiered, planLevels } from './tiered.js';
import { attributionRequest, GATE_MIN_PROBABILITY, gateQuestion, multiEnabled, readAttribution, readGate } from './multi.js';
import { ProviderFailure, type Provider } from './provider.js';
import { Store } from './store.js';

export class RecognitionService {
  busy = false;
  tasks = new Set<Promise<void>>();
  constructor(public store: Store, public provider: Provider, public dataDir: string, public seedDir: string, public live = false) {
    mkdirSync(join(dataDir, 'receipts'), { recursive: true, mode: 0o700 }); this.correctDefaultIdentity(); this.recover();
  }
  private correctDefaultIdentity() {
    const w=this.store.all('workspaces').find(w=>w.company_id==='local-customer'&&w.role_id==='customer-service');
    if(w&&w.company_name==='本机客服工作区'&&w.role_name==='客服识别'){
      w.identity_correction={at:now(),source:'human-confirmed example-games / 游戏客服',previous_company_name:w.company_name,previous_role_name:w.role_name};
      w.company_name='example-games';w.role_name='游戏客服';this.store.write('workspaces',w);
    }
  }
  private must(table: 'workspaces' | 'versions' | 'sessions' | 'requests', key: string) { const v = this.store.get(table, identity(key)); requireThat(v, 'not_found', '记录不存在。', 404); return v; }
  workspace(key: string) { return this.must('workspaces', key); }
  session(key: string, workspaceId: string) { const s = this.must('sessions', key); requireThat(s.workspace_id === workspaceId, 'foreign_session', '会话不属于当前职位。', 403); return s; }
  record(key: string, workspaceId: string) { const r = this.must('requests', key); requireThat(r.workspace_id === workspaceId, 'foreign_request', '请求不属于当前职位。', 403); return this.details(r); }
  details(r: Json): Json { return { ...r, attempts: this.store.all('attempts').filter(a => a.request_id === r.id), corrections: this.store.all('corrections').filter(c => c.request_id === r.id) }; }
  view(workspaceId: string) {
    const w = this.workspace(workspaceId);
    return { workspace: w, active: this.must('versions', w.active_version), versions: this.store.all('versions').filter(v => v.workspace_id === w.id).map(({ config: _config, ...meta }) => meta), sessions: this.store.all('sessions').filter(s => s.workspace_id === w.id), records: this.store.all('requests').filter(r => r.workspace_id === w.id).map(r => this.details(r)) };
  }
  createWorkspace(body: Json) {
    exact(body, ['company_id', 'company_name', 'role_id', 'role_name', 'config']); identity(body.company_id); identity(body.role_id); string(body.company_name, '公司名称', 100); string(body.role_name, '职位名称', 100);
    const existing = this.store.all('workspaces').find(w => w.company_id === body.company_id && w.role_id === body.role_id); if (existing) return this.view(existing.id);
    const config = structuredClone(body.config) as Config;
    validateConfig(config);
    const { config: _config, ...scope } = body;
    const w = { ...scope, id: id(), draft_revision: 1, draft: config, active_version: '', created_at: now() };
    this.store.transaction(() => { this.store.write('workspaces', w, true); this.publishInside(w, config, 'seed'); });
    return this.view(w.id);
  }
  draft(workspaceId: string, body: Json) {
    exact(body, ['expected_revision', 'config']); const w = this.workspace(workspaceId);
    requireThat(w.draft_revision === body.expected_revision, 'stale_draft', '配置草稿已变化，请重新读取后再保存。', 409);
    requireThat(object(body.config) && Buffer.byteLength(JSON.stringify(body.config)) <= 2000000, 'invalid_config', '草稿格式无效或过大。');
    w.draft = body.config; w.draft_revision++; this.store.write('workspaces', w); return this.view(w.id);
  }
  preview(workspaceId: string, body: Json) {
    this.workspace(workspaceId);
    exact(body, body.mode === 'template' ? ['config', 'mode'] : ['config', 'input']);
    requireThat(object(body.config) && Buffer.byteLength(JSON.stringify(body.config)) <= 2000000, 'invalid_config', '预览配置格式无效或过大。');
    if (body.mode === 'template') return buildRequestTemplate(body.config as Config);
    requireThat(object(body.input), 'invalid_input', '请填写预览问题与资料。');
    exact(body.input, ['query', 'background', 'messages', 'history_mode', 'recent_n']);
    // The same builder owns preview and submission. No provider or persistence operation here.
    return buildRequest(body.config as Config, body.input as Input);
  }
  private publishInside(w: Json, config: Config, source: string) {
    const version = { id: id(), workspace_id: w.id, hash: hash(config), config: structuredClone(config), source, created_at: now() };
    this.store.write('versions', version, true); w.active_version = version.id; this.store.write('workspaces', w); return version;
  }
  publish(workspaceId: string, body: Json) {
    exact(body, ['expected_revision', 'restore_version']); const w = this.workspace(workspaceId);
    requireThat(w.draft_revision === body.expected_revision, 'stale_draft', '配置草稿已变化，请重新读取。', 409);
    let config = w.draft, source = 'draft';
    if (body.restore_version) { const old = this.must('versions', body.restore_version); requireThat(old.workspace_id === w.id, 'foreign_version', '不能恢复其他职位的配置。', 403); config = old.config; source = old.id; }
    validateConfig(config);
    this.store.transaction(() => { w.draft = config; w.draft_revision++; this.publishInside(w, config, source); }); return this.view(w.id);
  }
  createSession(workspaceId: string) {
    const w = this.workspace(workspaceId), config = this.must('versions', w.active_version).config;
    const s = { id: id(), workspace_id: w.id, title: '新会话', revision: 1, query: '', background: null, messages: [], history_mode: config.settings.history_mode, recent_n: config.settings.recent_n, created_at: now() };
    this.store.write('sessions', s, true); return s;
  }
  editSession(workspaceId: string, sessionId: string, body: Json) {
    exact(body, ['expected_revision', 'query', 'background', 'messages', 'history_mode', 'recent_n']); const s = this.session(sessionId, workspaceId);
    requireThat(s.revision === body.expected_revision, 'stale_session', '会话资料已变化，请重新读取。', 409); validateInput(body);
    // 只在同一工作区内比对：不同工作区（换职位/重建工作区）的会话历史不该互相阻塞。
    const foreign = new Set(this.store.all('sessions').filter(x => x.id !== s.id && x.workspace_id === s.workspace_id).flatMap(x => x.messages.map((m: Json) => m.id)));
    requireThat(body.messages.every((m: Json) => !foreign.has(m.id)), 'foreign_message', '不能引用其他会话的消息。', 403);
    const messages = body.messages.map((m: Json) => { const old = s.messages.find((x: Json) => x.id === m.id); if (m.source_id !== undefined) string(m.source_id, '消息来源标识', 200, true); return { id: m.id, role: m.role, text: m.text, source: old && old.role === m.role && old.text === m.text ? old.source : 'manual', at: old?.at ?? now(), ...(m.source_id ? { source_id: m.source_id } : {}) }; });
    Object.assign(s, { query: body.query, background: body.background, history_mode: body.history_mode, recent_n: body.recent_n, messages, revision: s.revision + 1 }); this.store.write('sessions', s); return s;
  }
  submit(workspaceId: string, body: Json) {
    exact(body, ['request_id', 'session_id', 'expected_revision', 'config_version', 'query']); identity(body.request_id); identity(body.session_id); identity(body.config_version); string(body.query, '用户问题');
    const bodyHash = hash({ workspace_id: workspaceId, ...body });
    const prior = this.store.get('requests', body.request_id);
    if (prior) { requireThat(prior.workspace_id === workspaceId && prior.body_hash === bodyHash, 'request_conflict', '同一请求ID已用于不同内容。', 409); return this.record(prior.id, workspaceId); }
    const w = this.workspace(workspaceId), s = this.session(body.session_id, w.id);
    requireThat(w.active_version === body.config_version, 'stale_config', '页面配置版本已过期，请重新读取并确认。', 409);
    requireThat(s.revision === body.expected_revision && s.query === body.query, 'stale_session', '当前问题或会话版本已变化，请先保存最新资料。', 409);
    requireThat(!this.busy && !this.store.all('requests').some(r => ['pending', 'running'].includes(r.status)), 'inflight', '已有识别正在进行，请等待完成。', 409);
    const version = this.must('versions', body.config_version), built = buildRequest(version.config, s as Input);
    const r = { id: body.request_id, workspace_id: w.id, company_id: w.company_id, role_id: w.role_id, session_id: s.id, config_version: version.id, config_hash: version.hash, body_hash: bodyHash, submission: structuredClone(body), session_revision: s.revision, input_hash: hash(built.request.state), request_hash: hash(built.request), request: built.request, history: built.history, display_settings: version.config.settings, fallback_id: version.config.intents.find((i: Json) => i.is_fallback).id, input: structuredClone(s), message_id: id(), status: 'pending', attempt_count: 0, source: this.provider.source, created_at: now(), result: null, error: null, raw_ref: null };
    this.store.transaction(() => { this.store.write('requests', r, true); s.messages.push({ id: r.message_id, role: 'customer', text: body.query, source: 'submitted', at: now() }); s.query = ''; s.revision++; if (s.title === '新会话') s.title = body.query.slice(0, 28); this.store.write('sessions', s); });
    this.schedule(r); return this.details(r);
  }
  retry(workspaceId: string, requestId: string) {
    const r = this.record(requestId, workspaceId);
    requireThat(!this.busy && r.status === 'failed' && r.error?.retryable && r.attempt_count < 2, 'retry_forbidden', '这个请求不能重试；未知发送不能自动或手动重发。', 409);
    r.status = 'pending'; r.error = null; this.store.write('requests', r); this.schedule(r); return this.details(r);
  }
  correct(workspaceId: string, requestId: string, body: Json) {
    exact(body, ['intent_id', 'note']); const r = this.record(requestId, workspaceId), config = this.must('versions', r.config_version).config;
    requireThat(r.status === 'succeeded' && config.intents.some((i: Json) => i.id === body.intent_id && i.enabled), 'invalid_correction', '请选择当时版本的有效意图。');
    const correction = { id: id(), request_id: r.id, source: 'human', intent_id: body.intent_id, note: string(body.note ?? '', '确认备注', 2000, true), at: now() }; this.store.write('corrections', correction, true); return this.record(r.id, workspaceId);
  }
  private schedule(r: Json) {
    this.busy = true; const task = this.execute(r).finally(() => { this.busy = false; this.tasks.delete(task); }); this.tasks.add(task);
  }
  async idle() { await Promise.all([...this.tasks]); }
  private rawPath(r: Json) { return join(this.dataDir, 'receipts', `${r.id}-attempt-${r.attempt_count}.json`); }
  /** 分级模式每一层都有独立回执，出问题能定位到具体哪一层。 */
  private tierPath(r: Json, level: number) { return join(this.dataDir, 'receipts', `${r.id}-attempt-${r.attempt_count}-tier-${level}.json`); }
  /** 多意图是增强项，两次追加调用也各自留回执，便于对账。 */
  private multiPath(r: Json, kind: string) { return join(this.dataDir, 'receipts', `${r.id}-attempt-${r.attempt_count}-multi-${kind}.json`); }
  private writeReceiptAt(file: string, payload: Json) {
    const tmp = `${file}.tmp`; const fd = openSync(tmp, 'w', 0o600);
    try { writeFileSync(fd, JSON.stringify(payload)); fsyncSync(fd); } finally { closeSync(fd); }
    renameSync(tmp, file);
    if (process.platform !== 'win32') { const dir = openSync(join(this.dataDir, 'receipts'), 'r'); try { fsyncSync(dir); } finally { closeSync(dir); } }
  }
  /** 分级：逐层收敛候选，最后把路径合并回完整的单意图分布，对上层保持同一个合同。 */
  private async runTiered(r: Json, config: Config, credential: string): Promise<Json> {
    const levels = planLevels(config);
    requireThat(levels.length >= 2, 'tier_unavailable', '当前配置无法分层：至少需要两个业务分组。');
    const activeIds = config.intents.filter(i => i.enabled).map(i => i.id);
    const fallback = config.intents.find(i => i.enabled && i.is_fallback)!;
    const state = r.request.state as Json;
    let restrict: Set<string> | null = null, leaf: Json = {}, last: Json | null = null;
    const path: string[] = [], pathProbabilities: number[] = [];
    for (const level of levels) {
      const { request, nodes } = composeLevelRequest(config, state, level, restrict);
      const raw = await this.provider.call(request, credential);
      this.writeReceiptAt(this.tierPath(r, level.index), { request_id: r.id, attempt_count: r.attempt_count, level: level.index, kind: level.kind, received_at: now(), raw });
      const answer = validateResponse(raw, request);
      const choice = argmax(answer.probabilities);
      path.push(choice); pathProbabilities.push(Number(answer.probabilities[choice]));
      last = raw;
      if (choice === fallback.id) { leaf = { [fallback.id]: 1 }; break; }
      const node = nodes.find(n => n.id === choice);
      requireThat(!!node, 'tier_branch_missing', `第${level.index}层选择的分支不存在。`, 502);
      restrict = new Set(node!.intentIds);
      if (level.kind === 'intent') leaf = answer.probabilities as Json;
    }
    requireThat(Object.keys(leaf).length > 0, 'tier_no_leaf', '分级未能收敛到具体意图。', 502);
    const merged = mergeTiered(activeIds, pathProbabilities, leaf);
    r.tier_path = path; r.tier_levels = path.length; r.tier_joint = merged.joint;
    const usage = (last as Json)?.usage ?? null;
    return { model: (last as Json).model, answers: { intent: { type: 'choice', choice: merged.choice, probabilities: merged.probabilities, confidence: merged.confidence } }, usage, tier: { levels: path.length, path } };
  }
  /**
   * 多意图增强：主意图确定后，先做一次「是否还有第二个诉求」的二分类，
   * 命中才对剩余候选做一次二次归因。任何一步失败都退回单意图，不影响主结果。
   */
  private async attachSecondary(r: Json, config: Config, credential: string, primary: Json): Promise<Json | null> {
    if (this.provider.source === 'contract_fixture' || !multiEnabled(config)) return null;
    const fallback = config.intents.find((i: Json) => i.enabled && i.is_fallback);
    if (!primary?.choice || primary.choice === fallback?.id) return null;
    const primaryIntent = config.intents.find((i: Json) => i.id === primary.choice);
    const others = config.intents.filter((i: Json) => i.enabled && !i.is_fallback && i.id !== primary.choice);
    if (!primaryIntent || !others.length) return null;
    const state = r.request.state as Json, calls: Json[] = [];
    try {
      const gateRaw = await this.provider.call({ model: r.request.model, state, questions: { more: gateQuestion(config, primaryIntent) } }, credential);
      this.writeReceiptAt(this.multiPath(r, 'gate'), { request_id: r.id, kind: 'gate', received_at: now(), raw: gateRaw });
      const gate = readGate(gateRaw);
      calls.push({ kind: 'gate', choice: gateRaw?.answers?.more?.choice ?? null, probability: gate?.probability ?? null, usage: gateRaw?.usage ?? null });
      if (!gate?.hasMore || gate.probability < GATE_MIN_PROBABILITY) return { related: [], calls, gate: gate ?? null };
      const attrRaw = await this.provider.call(attributionRequest(config, state, primaryIntent), credential);
      this.writeReceiptAt(this.multiPath(r, 'attribution'), { request_id: r.id, kind: 'attribution', received_at: now(), raw: attrRaw });
      const related = readAttribution(attrRaw, new Set(others.map((i: Json) => i.id)), primary.choice);
      calls.push({ kind: 'attribution', related, usage: attrRaw?.usage ?? null });
      return { related, calls, gate };
    } catch (error) {
      console.error('[multi-intent]', error instanceof Error ? error.message : error);
      return { related: [], calls, failed: true };
    }
  }
  private persistRaw(r: Json, raw: Json) {
    const file = this.rawPath(r), tmp = `${file}.tmp`; const fd = openSync(tmp, 'w', 0o600);
    try { writeFileSync(fd, JSON.stringify({ request_id: r.id, attempt_count: r.attempt_count, received_at: now(), raw })); fsyncSync(fd); } finally { closeSync(fd); }
    renameSync(tmp, file); r.raw_ref = file;
    if (process.platform !== 'win32') { const dir = openSync(join(this.dataDir, 'receipts'), 'r'); try { fsyncSync(dir); } finally { closeSync(dir); } }
  }
  private commitSuccess(r: Json, raw: Json) {
    r.result = validateResponse(raw, r.request);
    if (Array.isArray(r.multi?.related) && r.multi.related.length) r.result.related = r.multi.related;
    r.model = raw.model; r.usage = raw.usage ?? null; r.cost = raw.usage?.cost ?? raw.cost ?? null; r.status = 'succeeded'; r.completed_at = now(); r.error = null; this.store.write('requests', r);
  }
  private async execute(r: Json) {
    let attempt: Json | null = null, received = false, reserved = false;
    try {
      requireThat(this.live || this.provider.source === 'contract_fixture', 'live_disabled', '当前未开启真实识别调用，请按启动说明开启。', 503);
      const credential = await this.provider.credential();
      this.store.transaction(() => {
        r.attempt_count++; r.status = 'running'; r.started_at = now(); this.store.write('requests', r);
        attempt = { id: id(), request_id: r.id, number: r.attempt_count, status: 'sending', started_at: now(), request_hash: r.request_hash }; this.store.write('attempts', attempt, true);
      });
      reserved = true;
      const started = performance.now();
      const version = this.must('versions', r.config_version);
      const raw = version.config.settings.mode === 'tiered'
        ? await this.runTiered(r, version.config, credential)
        : await this.provider.call(r.request, credential);
      received = true;
      this.persistRaw(r, raw);
      // 多意图增强：先校验主结果，再决定要不要追加两次调用；失败只影响附加诉求。
      try {
        const primary = validateResponse(raw, r.request);
        const multi = await this.attachSecondary(r, version.config, credential, primary);
        if (multi) r.multi = multi;
      } catch (error) { if (!(error instanceof Fault)) console.error('[multi-intent]', error); }
      r.elapsed_ms = Math.round(performance.now() - started);
      this.store.transaction(() => {
        this.commitSuccess(r, raw);
        Object.assign(attempt!, { status: 'succeeded', completed_at: now(), raw_ref: r.raw_ref }); this.store.write('attempts', attempt!);
      });
    } catch (e) {
      if (!reserved) { attempt = null; r.attempt_count = this.store.get('requests', r.id)?.attempt_count ?? 0; }
      const error = e instanceof ProviderFailure || e instanceof Fault ? e : new Fault('storage_error', received ? '回执已到达但保存失败，请保留现场并恢复已有回执；不会重发。' : '本机存储失败，识别未完成。', 500);
      const unknown = error instanceof ProviderFailure && error.unknown || received && error.code === 'storage_error';
      r.status = unknown ? 'unknown' : 'failed'; r.result = null; r.error = { code: error.code, message: error.message, retryable: error instanceof ProviderFailure && error.retryable, at: now() }; r.completed_at = now();
      if (error instanceof ProviderFailure && error.raw) { try { this.persistRaw(r, error.raw as Json); } catch { /* Original request remains recoverable as unknown. */ } }
      try {
        this.store.write('requests', r);
        if (attempt) { Object.assign(attempt, { status: r.status, error: r.error, completed_at: now(), raw_ref: r.raw_ref }); this.store.write('attempts', attempt); }
      } catch { /* An I/O failure must not cause provider retry; startup reconciles raw receipts. */ }
    }
  }
  recover() {
    for (const r of this.store.all('requests').filter(r => ['pending', 'running', 'unknown'].includes(r.status))) {
      if (existsSync(this.rawPath(r))) {
        try { const receipt = JSON.parse(readFileSync(this.rawPath(r), 'utf8')); requireThat(receipt.request_id === r.id && receipt.attempt_count === r.attempt_count, 'invalid_receipt', '回执身份不一致。'); r.raw_ref = this.rawPath(r); this.store.transaction(() => { this.commitSuccess(r, receipt.raw); for (const a of this.store.all('attempts').filter(a => a.request_id === r.id && a.number === r.attempt_count)) this.store.write('attempts', { ...a, status: 'succeeded', recovered_at: now(), raw_ref: r.raw_ref }); }); continue; } catch { /* Leave uncertain evidence intact. */ }
      }
      r.status = 'unknown'; r.result = null; r.error = { code: 'interrupted', message: '服务中断，发送或保存状态不确定；已保留资料，不会自动重发。', retryable: false, at: now() }; this.store.write('requests', r);
    }
  }
}
