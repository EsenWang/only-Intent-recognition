import { packTurn, unpackTurn } from '../apps/server/intent-recognition/src/conversation-codec';
import type { Conversation, ConversationStore, ConversationTurn } from './conversations';

type RecordVersion = { value: any; revision: number };
export const conversationCompany = (key: string) => {
  const match = key.match(/^intent-studio-company-(.+)-conversations-v1$/);
  return match ? decodeURIComponent(match[1]) : null;
};

// IndexedDB holds unsynchronized content before any network write or cache replacement.
export async function recoveryCopy(key: string, value?: unknown): Promise<any> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('intent-studio-conversation-recovery', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('copies');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error('浏览器恢复副本无法打开，请保留页面。'));
  });
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction('copies', value === undefined ? 'readonly' : 'readwrite');
      const store = transaction.objectStore('copies');
      const request = value === undefined ? store.get(key) : store.put(value, key);
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = () => reject(new Error('浏览器恢复副本保存失败，请保留页面。'));
      transaction.onabort = () => reject(new Error('浏览器恢复副本保存被中断，请保留页面。'));
    });
  } finally { db.close(); }
}

export class ConversationClient {
  private index: RecordVersion = { value: { activeId: '', items: [] }, revision: 0 };
  private records = new Map<string, RecordVersion>();
  private blobs = new Map<string, any>();
  private uploaded = new Set<string>();
  private turnCache = new WeakMap<ConversationTurn, Awaited<ReturnType<typeof packTurn>>>();
  private base: string;
  constructor(company: string, private request: (url: string, body?: unknown) => Promise<any> = async (url, body) => {
    const response = await fetch(url, body === undefined ? undefined : { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error?.message ?? '会话保存失败。');
    return data;
  }) { this.base = `/api/companies/${encodeURIComponent(company)}`; }
  async initialize(): Promise<ConversationStore> {
    this.index = await this.request(`${this.base}/conversations`);
    const conversations = await Promise.all(this.index.value.items.map(async (item: any) => {
      const row = await this.request(`${this.base}/conversations/${encodeURIComponent(item.id)}`);
      this.records.set(item.id, row);
      return { ...row.value, turnRefs: undefined, turns: [], historyLoaded: false };
    }));
    const activeId = this.index.value.activeId;
    const active = conversations.find((item: Conversation) => item.id === activeId);
    if (active) { active.turns = await this.history(activeId); active.historyLoaded = true; }
    return { activeId, conversations };
  }
  private async readBlob(hash: string) {
    if (!this.blobs.has(hash)) {
      const data = await this.request(`${this.base}/conversation-blobs/${hash}`);
      this.blobs.set(hash, JSON.parse(data.value)); this.uploaded.add(hash);
    }
    return this.blobs.get(hash);
  }
  async history(id: string): Promise<ConversationTurn[]> {
    const row = this.records.get(id);
    if (!row) throw new Error('会话目录未加载，请保留页面。');
    const turns = [];
    for (const ref of row.value.turnRefs) {
      // 快照可能已被清理或损坏：跳过该轮而不是让整个页面加载失败。
      let turn;
      try {
        turn = await unpackTurn(await this.readBlob(ref.hash), hash => this.readBlob(hash));
      } catch {
        continue;
      }
      this.turnCache.set(turn, await packTurn(turn));
      turns.push(turn);
    }
    return turns;
  }
  private async upload(hash: string, text: string) {
    if (this.uploaded.has(hash)) return;
    const url = `${this.base}/conversation-blobs/${hash}`;
    // Bound each JSON request even when a single report or metadata snapshot is huge.
    if (text.length > 100000) {
      let chunks = 0;
      for (let offset = 0; offset < text.length; offset += 100000) await this.request(`${url}/chunks/${chunks++}`, { value: text.slice(offset, offset + 100000) });
      await this.request(url, { chunks });
    } else await this.request(url, { value: text });
    this.uploaded.add(hash);
  }
  async save(store: ConversationStore) {
    for (const conversation of store.conversations) {
      const previous = this.records.get(conversation.id);
      const { turns, historyLoaded: _loaded, ...metadata } = conversation;
      let turnRefs = previous?.value.turnRefs ?? [];
      if (conversation.historyLoaded !== false) {
        turnRefs = [];
        for (const turn of turns) {
          let packed = this.turnCache.get(turn);
          if (!packed) { packed = await packTurn(turn); this.turnCache.set(turn, packed); }
          for (const [hash, text] of packed.blobs) await this.upload(hash, text);
          turnRefs.push({ id: turn.id, hash: packed.hash });
        }
      }
      const value = { ...metadata, turnRefs };
      if (!previous || JSON.stringify(previous.value) !== JSON.stringify(value)) {
        const saved = await this.request(`${this.base}/conversations/${encodeURIComponent(conversation.id)}`, { value, revision: previous?.revision ?? 0 });
        this.records.set(conversation.id, saved);
      }
    }
    const value = { activeId: store.activeId, items: store.conversations.map(({ id, roleId, title, createdAt, updatedAt }) => ({ id, roleId, title, createdAt, updatedAt })) };
    if (JSON.stringify(this.index.value) !== JSON.stringify(value)) this.index = await this.request(`${this.base}/conversations`, { value, revision: this.index.revision });
  }
  async recover(remote: ConversationStore, local: ConversationStore): Promise<ConversationStore> {
    const conversations = [...remote.conversations];
    for (const cached of local.conversations ?? []) {
      if (cached.historyLoaded === false) continue;
      const index = conversations.findIndex(item => item.id === cached.id);
      if (index < 0) { conversations.push(cached); continue; }
      const existing = conversations[index];
      const turns = existing.historyLoaded === false ? await this.history(existing.id) : existing.turns;
      const merged = [...turns];
      for (const turn of cached.turns) {
        const position = merged.findIndex(item => item.id === turn.id);
        if (position < 0) merged.push(turn);
        else {
          const current = merged[position];
          // Keep original recognition evidence; append receipts not yet in SQLite.
          const answers = [...(current.solutionAnswers ?? [])];
          for (const answer of turn.solutionAnswers ?? []) if (!answers.some(item => item.id === answer.id)) answers.push(answer);
          merged[position] = { ...current, solutionAnswers: answers, feedback: cached.updatedAt >= existing.updatedAt ? turn.feedback ?? current.feedback : current.feedback };
        }
      }
      conversations[index] = { ...(cached.updatedAt >= existing.updatedAt ? cached : existing), turns: merged, historyLoaded: true };
    }
    return { activeId: conversations.some(item => item.id === local.activeId) ? local.activeId : remote.activeId, conversations };
  }
}

export const conversationSummary = (store: ConversationStore) => JSON.stringify({ ...store, storageVersion: 2, conversations: store.conversations.map(item => ({ ...item, turns: [], historyLoaded: false })) });
