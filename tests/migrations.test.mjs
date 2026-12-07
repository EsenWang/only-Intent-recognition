import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../apps/server/intent-recognition/dist/store.js';
import { Business } from '../apps/server/intent-recognition/dist/business.js';

const temp = () => mkdtempSync(join(tmpdir(), 'migrations-'));

test('新建库一次性迁移到最新版本并建立索引', t => {
  const dir = temp();
  const store = new Store(join(dir, 'test.sqlite'));
  t.after(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  const business = new Business(store);
  assert.equal(business.schemaVersion(), 2);
  const rows = store.db.prepare('SELECT version FROM business_schema ORDER BY version').all().map(r => r.version);
  assert.deepEqual(rows, [1, 2]);
  const index = store.db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_handling_tasks_status'").get();
  assert.ok(index, '索引应已创建');
});

test('重复启动不会重复执行迁移', t => {
  const dir = temp();
  const file = join(dir, 'test.sqlite');
  const first = new Store(file); new Business(first); first.close();
  const second = new Store(file);
  t.after(() => { second.close(); rmSync(dir, { recursive: true, force: true }); });
  const business = new Business(second);
  assert.equal(business.schemaVersion(), 2);
  assert.equal(second.db.prepare('SELECT COUNT(*) AS c FROM business_schema').get().c, 2);
});

test('旧库（version=1）只补执行后续迁移', t => {
  const dir = temp();
  const file = join(dir, 'test.sqlite');
  const first = new Store(file);
  new Business(first); // 先建到最新版本，再回退到 v1 场景
  // 模拟只迁移到 v1 的历史库：删掉 v2 记录与索引
  first.db.exec("DELETE FROM business_schema WHERE version=2; DROP INDEX IF EXISTS idx_handling_tasks_status;");
  first.close();
  const second = new Store(file);
  t.after(() => { second.close(); rmSync(dir, { recursive: true, force: true }); });
  const business = new Business(second);
  assert.equal(business.schemaVersion(), 2);
  const index = second.db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_handling_tasks_status'").get();
  assert.ok(index, '升级后索引应存在');
});
