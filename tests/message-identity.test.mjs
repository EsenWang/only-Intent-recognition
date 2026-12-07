import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../apps/server/intent-recognition/dist/store.js';
import { RecognitionService } from '../apps/server/intent-recognition/dist/service.js';
import { ContractFixture } from '../apps/server/intent-recognition/dist/provider.js';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
const recognition = await vite.ssrLoadModule('/src/recognition.ts');
const { createConversation } = await vite.ssrLoadModule('/src/conversations.ts');
await vite.close();

const role = recognition.importedTemplates()[0];
const config = recognition.buildRecognitionConfig(role, role.candidates.map(c => c.id));
const draft = session => ({ expected_revision: session.revision, query: '今天镍什么价', background: null, messages: [{ id: 'shared-m0', role: 'customer', text: '今天镍什么价', source: 'manual' }], history_mode: 'none', recent_n: 1 });

test('cross-workspace message ids no longer block each other, same-workspace duplicates still rejected', () => {
  const directory = mkdtempSync(join(tmpdir(), 'intent-msg-id-'));
  const service = new RecognitionService(new Store(join(directory, 'test.sqlite')), new ContractFixture(0), directory, directory, false);
  try {
    const first = service.createWorkspace({ company_id: 'c1', company_name: 'c1', role_id: 'r1', role_name: 'r1', config });
    const second = service.createWorkspace({ company_id: 'c1', company_name: 'c1', role_id: 'r2', role_name: 'r2', config });

    const a = service.createSession(first.workspace.id);
    const written = service.editSession(first.workspace.id, a.id, draft(a));
    assert.equal(written.messages[0].id, 'shared-m0');

    // 换工作区（重建职位配置、换模板）后沿用同一批消息 ID，仍然可以写入。
    const b = service.createSession(second.workspace.id);
    assert.doesNotThrow(() => service.editSession(second.workspace.id, b.id, draft(b)));

    // 同一工作区的另一个会话引用已存在的 ID，仍然按「其他会话的消息」拒绝。
    const c = service.createSession(first.workspace.id);
    assert.throws(() => service.editSession(first.workspace.id, c.id, draft(c)), /不能引用其他会话的消息/);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('frontend message ids follow the server session, so a re-created session never collides', () => {
  const conversation = createConversation(role);
  conversation.input.recognitionMessages = [{ role: 'customer', text: '今天镍什么价' }];
  const one = recognition.recognitionInput(conversation, role, 'session-one');
  const two = recognition.recognitionInput(conversation, role, 'session-two');
  assert.ok(one.messages.length > 0);
  assert.ok(one.messages.every(m => m.id.startsWith('session-one-')));
  assert.ok(two.messages.every(m => m.id.startsWith('session-two-')));
  assert.ok(one.messages.every(m => !two.messages.some(other => other.id === m.id)));
  // 没拿到 session 时退回前端会话 ID，保持旧行为可读。
  assert.ok(recognition.recognitionInput(conversation, role).messages.every(m => m.id.startsWith(`${conversation.id}-`)));
});
