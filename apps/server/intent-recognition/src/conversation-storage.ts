import { createHash } from 'node:crypto';
import { requireThat, object, type Json } from './contracts.js';
import type { Store } from './store.js';
import { packTurn } from './conversation-codec.js';

const digest = (text: string) => createHash('sha256').update(text).digest('hex');
const validId = (id: unknown) => typeof id === 'string' && id.length > 0 && id.length <= 200;
export class ConversationStorage {
  constructor(private store: Store) {}
  private key(company: string, kind: string, id = '') { return `conversation-v2:${JSON.stringify([company, kind, id])}`; }
  private read(key: string) {
    const row = this.store.db.prepare('SELECT value,revision FROM business_settings WHERE key=?').get(key);
    return row ? { value: JSON.parse(row.value as string), revision: Number(row.revision) } : null;
  }
  private write(key: string, value: any, expected: number) {
    return this.store.transaction(() => {
      const old = this.read(key);
      if (old && JSON.stringify(old.value) === JSON.stringify(value)) return old;
      requireThat((old?.revision ?? 0) === expected, 'stale_conversation', '会话已在其他页面更新，当前内容已保留在浏览器恢复副本中，请核对后重试。', 409);
      const revision = (old?.revision ?? 0) + 1;
      this.store.db.prepare('INSERT INTO business_settings VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,revision=excluded.revision').run(key, JSON.stringify(value), revision);
      return { value, revision };
    });
  }
  private validateCompany(company: string) { requireThat(validId(company), 'invalid_company', '公司ID无效。'); }
  private validateHash(hash: string) { requireThat(/^[a-f0-9]{64}$/.test(hash), 'invalid_snapshot', '快照标识无效。'); }
  getBlob(company: string, hash: string) {
    this.validateCompany(company); this.validateHash(hash);
    const row = this.store.db.prepare('SELECT value FROM business_settings WHERE key=?').get(this.key(company, 'blob', hash));
    requireThat(row, 'snapshot_not_found', '历史快照不存在。', 404);
    return { value: row!.value as string };
  }
  putBlob(company: string, hash: string, body: Json) {
    this.validateCompany(company); this.validateHash(hash);
    if (this.read(this.key(company, 'blob', hash))) return { hash };
    let text = body.value;
    if (body.chunks !== undefined) {
      requireThat(Number.isInteger(body.chunks) && body.chunks > 0 && body.chunks <= 1000, 'invalid_snapshot', '快照分片数无效。');
      text = '';
      for (let index = 0; index < body.chunks; index++) {
        const part = this.read(this.key(company, 'chunk', `${hash}:${index}`));
        requireThat(part, 'missing_chunk', '快照分片尚未完整上传。');
        text += part!.value;
        requireThat(Buffer.byteLength(text) <= 100000000, 'snapshot_too_large', '单个历史快照超过100MB限制。', 413);
      }
    }
    requireThat(typeof text === 'string' && Buffer.byteLength(text) <= 100000000 && digest(text) === hash, 'invalid_snapshot', '快照校验失败，未保存。');
    let parsed: any; try { parsed = JSON.parse(text); } catch { requireThat(false, 'invalid_snapshot', '快照不是有效JSON。'); }
    requireThat(parsed !== null && typeof parsed === 'object', 'invalid_snapshot', '快照必须是对象或列表。');
    this.store.transaction(() => {
      this.store.db.prepare('INSERT OR IGNORE INTO business_settings VALUES(?,?,1)').run(this.key(company, 'blob', hash), text);
      // Only staging fragments are removed; immutable history and legacy rows remain.
      if (body.chunks !== undefined) for (let index = 0; index < body.chunks; index++) this.store.db.prepare('DELETE FROM business_settings WHERE key=?').run(this.key(company, 'chunk', `${hash}:${index}`));
    });
    return { hash };
  }
  putChunk(company: string, hash: string, index: number, body: Json) {
    this.validateCompany(company); this.validateHash(hash);
    requireThat(Number.isInteger(index) && index >= 0 && index < 1000 && typeof body.value === 'string' && body.value.length <= 100000, 'invalid_chunk', '快照分片无效。');
    if (this.read(this.key(company, 'blob', hash))) return { index };
    const key = this.key(company, 'chunk', `${hash}:${index}`), old = this.read(key);
    requireThat(!old || old.value === body.value, 'chunk_conflict', '同一快照分片内容不一致。', 409);
    this.store.db.prepare('INSERT OR IGNORE INTO business_settings VALUES(?,?,1)').run(key, JSON.stringify(body.value));
    return { index };
  }
  async index(company: string) {
    this.validateCompany(company);
    const key = this.key(company, 'index'), existing = this.read(key);
    if (existing) return existing;
    const legacy = this.store.db.prepare('SELECT value FROM business_settings WHERE key=?').get(`intent-studio-company-${encodeURIComponent(company)}-conversations-v1`);
    const saved = legacy ? JSON.parse(legacy.value as string) : { activeId: '', conversations: [] };
    const records: any[] = [];
    const blobs = new Map<string, string>();
    for (const conversation of saved.conversations ?? []) {
      const { turns = [], ...metadata } = conversation;
      const turnRefs = [];
      for (const turn of turns) {
        const packed = await packTurn(turn);
        for (const [hash, text] of packed.blobs) blobs.set(hash, text);
        turnRefs.push({ id: turn.id, hash: packed.hash });
      }
      records.push({ ...metadata, turnRefs });
    }
    return this.store.transaction(() => {
      const current = this.read(key); if (current) return current;
      const insert = this.store.db.prepare('INSERT OR IGNORE INTO business_settings VALUES(?,?,1)');
      for (const [hash, text] of blobs) insert.run(this.key(company, 'blob', hash), text);
      for (const record of records) insert.run(this.key(company, 'conversation', record.id), JSON.stringify(record));
      const value = { activeId: saved.activeId, items: records.map(({ id, roleId, title, createdAt, updatedAt }) => ({ id, roleId, title, createdAt, updatedAt })) };
      insert.run(key, JSON.stringify(value));
      return this.read(key)!;
    });
  }
  conversation(company: string, id: string) {
    this.validateCompany(company); requireThat(validId(id), 'invalid_conversation', '会话ID无效。');
    const row = this.read(this.key(company, 'conversation', id));
    requireThat(row, 'conversation_not_found', '会话不存在。', 404); return row!;
  }
  saveConversation(company: string, id: string, body: Json) {
    this.validateCompany(company); requireThat(validId(id) && object(body.value) && body.value.id === id && validId(body.value.roleId) && typeof body.value.title === 'string' && object(body.value.input) && Number.isFinite(body.value.createdAt) && Number.isFinite(body.value.updatedAt), 'invalid_conversation', '会话内容无效。');
    const refs = body.value.turnRefs;
    requireThat(Array.isArray(refs) && new Set(refs.map((ref: any) => ref.id)).size === refs.length, 'invalid_conversation', '会话轮次无效或重复。');
    for (const ref of refs) {
      requireThat(object(ref) && validId(ref.id) && typeof ref.hash === 'string', 'invalid_conversation', '会话轮次无效。');
      const turn = JSON.parse(this.getBlob(company, ref.hash).value);
      requireThat(turn.id === ref.id && object(turn.result), 'invalid_conversation', '轮次与快照不一致。');
      for (const owner of [...(turn.result.matches ?? []), ...(turn.solutionAnswers ?? [])]) for (const field of ['source', 'solutionSources', 'prompts', 'businessTerms']) {
        const hash = owner.execution?.[field]?.$snapshot;
        if (hash) this.getBlob(company, hash);
      }
    }
    requireThat(Number.isInteger(body.revision) && body.revision >= 0, 'invalid_revision', '会话版本无效。');
    return this.write(this.key(company, 'conversation', id), body.value, body.revision);
  }
  saveIndex(company: string, body: Json) {
    this.validateCompany(company);
    requireThat(object(body.value) && Array.isArray(body.value.items) && Number.isInteger(body.revision) && body.revision >= 0, 'invalid_conversation', '会话目录无效。');
    const ids = new Set();
    for (const item of body.value.items) {
      requireThat(object(item) && validId(item.id) && !ids.has(item.id), 'invalid_conversation', '会话目录含重复或无效ID。'); ids.add(item.id);
      const stored = this.conversation(company, item.id).value;
      requireThat(['roleId', 'title', 'createdAt', 'updatedAt'].every(field => item[field] === stored[field]), 'invalid_conversation', '请先保存会话，再更新目录。');
    }
    requireThat(body.value.items.length === 0 ? body.value.activeId === '' : ids.has(body.value.activeId), 'invalid_conversation', '当前会话不在目录中。');
    return this.write(this.key(company, 'index'), body.value, body.revision);
  }
}
