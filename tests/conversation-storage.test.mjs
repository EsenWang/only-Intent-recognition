import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';
import { Store } from '../apps/server/intent-recognition/dist/store.js';
import { Business } from '../apps/server/intent-recognition/dist/business.js';
import { ConversationStorage } from '../apps/server/intent-recognition/dist/conversation-storage.js';
import { contentHash, packTurn, unpackTurn } from '../apps/server/intent-recognition/dist/conversation-codec.js';
import { createHttpServer } from '../apps/server/intent-recognition/dist/server.js';
import { RecognitionService } from '../apps/server/intent-recognition/dist/service.js';
import { ContractFixture } from '../apps/server/intent-recognition/dist/provider.js';

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
const { ConversationClient, conversationSummary } = await vite.ssrLoadModule('/src/conversation-storage.ts');
await vite.close();
function setup(t) {
  const directory = mkdtempSync(join(tmpdir(), 'conversation-storage-'));
  const store = new Store(join(directory, 'test.sqlite'));
  new Business(store);
  t.after(() => { store.close(); rmSync(directory, { recursive: true, force: true }); });
  return { store, storage: new ConversationStorage(store), directory };
}
const turn = (id, payload = 'metadata') => ({ id, createdAt: 1, result: { query: id, matches: [{ execution: { source: { text: payload }, solutionSources: { main: { text: payload } } } }] }, solutionAnswers: [] });
const conversation = (id, turns = []) => ({ id, roleId: 'role', title: id, createdAt: 1, updatedAt: 1, input: { query: '' }, turns });
function legacy(store, company, conversations) {
  const key = `intent-studio-company-${encodeURIComponent(company)}-conversations-v1`;
  const value = JSON.stringify({ activeId: conversations[0]?.id ?? '', conversations });
  store.db.prepare('INSERT INTO business_settings VALUES(?,?,1)').run(key, value);
  return { key, value };
}
function transport(storage, company, calls = []) {
  return async (url, body) => {
    if (body !== undefined) assert.ok(Buffer.byteLength(JSON.stringify(body)) < 2200000);
    calls.push({ url, body });
    const route = url.split('/'); const resource = route[4]; const id = decodeURIComponent(route[5] ?? '');
    if (resource === 'conversations') return !id ? body === undefined ? storage.index(company) : storage.saveIndex(company, body) : body === undefined ? storage.conversation(company, id) : storage.saveConversation(company, id, body);
    if (route[6] === 'chunks') return storage.putChunk(company, id, Number(route[7]), body);
    return body === undefined ? storage.getBlob(company, id) : storage.putBlob(company, id, body);
  };
}

test('large legacy histories migrate once, retain original data and hide internal blobs from settings', async t => {
  const { store, storage } = setup(t);
  const old = legacy(store, 'company/一', [conversation('one', [turn('a', '元'.repeat(420000))]), conversation('two', [turn('b')])]);
  assert.ok(Buffer.byteLength(old.value) > 2200000);
  const first = await storage.index('company/一');
  assert.equal(first.value.items.length, 2);
  assert.deepEqual(await storage.index('company/一'), first);
  assert.equal(store.db.prepare('SELECT value FROM business_settings WHERE key=?').get(old.key).value, old.value);
  const business = new Business(store);
  assert.equal(business.settings().length, 1);
  assert.equal(business.settings(true)[0].value, null);
  assert.throws(() => business.save({ key: old.key, value: old.value, revision: 1 }), /增量保存|格式/);
  assert.throws(() => storage.conversation('another', 'one'), /不存在/);
});

test('lazy loading, incremental saves, snapshot reuse and large individual reports stay below HTTP body limit', async t => {
  const { store, storage } = setup(t); const resource = '元'.repeat(420000);
  legacy(store, 'company', [conversation('one', [turn('a', resource)]), conversation('two', [turn('b')])]);
  const calls = []; const client = new ConversationClient('company', transport(storage, 'company', calls));
  const state = await client.initialize();
  assert.equal(state.conversations[0].turns.length, 1);
  assert.equal(state.conversations[1].historyLoaded, false);
  assert.equal(calls.some(call => call.url.includes(storage.conversation('company', 'two').value.turnRefs[0].hash)), false);
  calls.length = 0;
  await client.save(state); assert.equal(calls.filter(call => call.body !== undefined).length, 0);
  state.conversations[0].turns.push(turn('new', resource)); state.conversations[0].updatedAt++;
  await client.save(state);
  const uploads = calls.filter(call => call.body !== undefined && call.url.includes('conversation-blobs'));
  assert.equal(uploads.length, 1, 'only the new turn uploads; existing resources are reused');
  assert.equal(storage.conversation('company', 'two').value.turnRefs.length, 1, 'unloaded history remains intact');
  calls.length = 0;
  state.conversations[0].turns[1] = { ...state.conversations[0].turns[1], solutionAnswers: [{ id: 'report', answer: '报'.repeat(850000) }] };
  await client.save(state);
  assert.ok(calls.some(call => call.url.includes('/chunks/')));
  const refreshed = new ConversationClient('company', transport(storage, 'company'));
  const restored = await refreshed.initialize();
  assert.equal(restored.conversations[0].turns[1].solutionAnswers[0].answer.length, 850000);
  assert.equal((await refreshed.history('two'))[0].id, 'b');
  assert.ok(Buffer.byteLength(conversationSummary(state)) < 1000);
  state.conversations = state.conversations.filter(item => item.id !== 'two');
  await client.save(state);
  assert.equal((await storage.index('company')).value.items.length, 1);
  assert.equal(storage.conversation('company', 'two').value.turnRefs.length, 1, 'removing from directory does not destroy history');
});

test('snapshot hash, missing chunks, company scope and stale writes fail without corrupting committed data', async t => {
  const { storage } = setup(t);
  const text = JSON.stringify({ id: 'a', result: { matches: [] } }); const hash = await contentHash(text);
  storage.putChunk('one', hash, 0, { value: text.slice(0, 10) });
  assert.throws(() => storage.putBlob('one', hash, { chunks: 2 }), /完整/);
  assert.throws(() => storage.getBlob('one', hash), /不存在/);
  assert.throws(() => storage.putBlob('one', hash, { value: '{}' }), /校验失败/);
  storage.putBlob('one', hash, { value: text });
  const value = { ...conversation('c'), turnRefs: [{ id: 'a', hash }] }; delete value.turns;
  const first = storage.saveConversation('one', 'c', { value, revision: 0 });
  assert.deepEqual(storage.saveConversation('one', 'c', { value, revision: 0 }), first, 'lost acknowledgement retries are idempotent');
  assert.throws(() => storage.saveConversation('one', 'c', { value: { ...value, title: 'new' }, revision: 0 }), /其他页面更新/);
  assert.throws(() => storage.saveConversation('two', 'c', { value, revision: 0 }), /不存在/);
  assert.equal(storage.conversation('one', 'c').value.title, 'c');
});

test('pending browser cache merges new turns and receipts without replacing original recognition or server history', async t => {
  const { store, storage } = setup(t);
  legacy(store, 'one', [conversation('c', [turn('old')]), conversation('remote', [turn('remote-turn')])]);
  const client = new ConversationClient('one', transport(storage, 'one')); const remote = await client.initialize();
  const cached = { activeId: 'c', conversations: [conversation('c', [{ ...turn('old'), solutionAnswers: [{ id: 'receipt', answer: 'real answer' }] }, turn('unsaved')])] };
  const recovered = await client.recover(remote, cached); await client.save(recovered);
  const reader = new ConversationClient('one', transport(storage, 'one')); const restored = await reader.initialize();
  assert.deepEqual(restored.conversations[0].turns.map(item => item.id), ['old', 'unsaved']);
  assert.equal(restored.conversations[0].turns[0].solutionAnswers[0].answer, 'real answer');
  assert.equal((await reader.history('remote'))[0].id, 'remote-turn');
});

test('failed upload leaves prior turn list committed; retry resumes without reuploading acknowledged blobs', async t => {
  const { storage } = setup(t); const calls = []; const send = transport(storage, 'one', calls); let fail = true;
  const client = new ConversationClient('one', async (url, body) => {
    if (fail && body && url.endsWith('/conversations/c')) throw new Error('network unavailable');
    return send(url, body);
  });
  await client.initialize(); const state = { activeId: 'c', conversations: [conversation('c', [turn('a')])] };
  await assert.rejects(() => client.save(state), /network unavailable/);
  assert.equal((await storage.index('one')).value.items.length, 0);
  calls.length = 0; fail = false; await client.save(state);
  assert.equal(calls.filter(call => call.body && call.url.includes('/conversation-blobs/')).length, 0);
  assert.equal((await storage.index('one')).value.items.length, 1);
});

test('packing restores exact historical evidence and deduplicates equal resources', async () => {
  const original = turn('a'); original.solutionAnswers = [{ execution: structuredClone(original.result.matches[0].execution), answer: 'unchanged' }];
  const packed = await packTurn(original);
  assert.equal(packed.blobs.size, 3);
  assert.deepEqual(await unpackTurn(JSON.parse(packed.blobs.get(packed.hash)), async hash => JSON.parse(packed.blobs.get(hash))), original);
});

test('HTTP routes accept bounded chunks, reject oversized full requests, and exclude blobs from configuration bootstrap', async t => {
  const { store, directory } = setup(t);
  const service = new RecognitionService(store, new ContractFixture(0), directory, directory, false);
  // Host/Origin validation uses a fixed address supplied after reserving the port.
  const { createServer: httpServer } = await import('node:http'); const reserve = httpServer();
  await new Promise(resolve => reserve.listen(0, '127.0.0.1', resolve)); const port = reserve.address().port; await new Promise(resolve => reserve.close(resolve));
  const base = `http://127.0.0.1:${port}`; const server = createHttpServer(service, directory, base);
  await new Promise(resolve => server.listen(port, '127.0.0.1', resolve)); t.after(() => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); });
  const call = async (path, body) => { const response = await fetch(base + path, { signal: AbortSignal.timeout(5000), ...(body === undefined ? {} : { method: 'PUT', headers: { Origin: base, Connection: 'close', 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) }); return new Response(await response.text(), { status: response.status }); };
  const text = JSON.stringify({ text: '元'.repeat(800000) }); const hash = await contentHash(text); const path = `/api/companies/http/conversation-blobs/${hash}`;
  let count = 0;
  for (let offset = 0; offset < text.length; offset += 100000) assert.equal((await call(`${path}/chunks/${count++}`, { value: text.slice(offset, offset + 100000) })).status, 200);
  assert.equal((await call(path, { chunks: count })).status, 200);
  assert.equal((await (await call(path)).json()).value, text);
  assert.equal((await call('/api/companies/other/conversation-blobs/' + hash)).status, 404);
  assert.deepEqual(await (await call('/api/business/settings?conversation_metadata=1')).json(), []);
  // The existing streaming size guard can close an oversized upload before fetch receives its 413.
  try { assert.equal((await call(path, { value: text })).status, 413); } catch (error) { assert.equal(error.message, 'fetch failed'); }
  const { readFileSync } = await import('node:fs');
  assert.equal(JSON.parse(readFileSync(join(directory, 'api.jsonl'), 'utf8').trim().split('\n').at(-1)).status, 413);
});
