import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'vite';

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
const { initialDemoStore, genericDemoStore, restoreDemoStore } = await server.ssrLoadModule('/src/demoStore.ts');
const { restoreSolutions, solutionsStorageKey, storageKey } = await server.ssrLoadModule('/src/solutions.ts');
await server.close();

test('each built-in company has its own SQL resources and business examples', () => {
  const ids = ['manufacturing-demo', 'galaxy-tech', 'voyage-commerce', '安心-finance', 'bright-people'];
  const stores = ids.map(initialDemoStore);
  assert.equal(new Set(stores.map(s => s.sources[0].database)).size, ids.length);
  assert.equal(new Set(stores.map(s => s.agents[0].prompts[0].content)).size, ids.length);
  assert.equal(new Set(stores.map(s => s.terms[0].name)).size, ids.length);
  assert.equal(stores[1].sources[0].tables[0].name, 'support_ticket');
  assert.equal(stores[2].sources[0].tables[0].name, 'sales_order');
  assert.equal(stores[3].sources[0].tables[0].name, 'transaction_record');
  assert.equal(stores[4].sources[0].tables[0].name, 'job_opening');
  stores[2].sources[0].tables[0].columns[0].label = '电商自定义';
  assert.notEqual(stores[1].sources[0].tables[0].columns[0].label, '电商自定义');
});

test('generic company examples upgrade once without replacing edits, additions or deletions', () => {
  const old = genericDemoStore();
  old.agents[0].name = '我的分析助手';
  old.agents.push({ ...structuredClone(old.agents[0]), id: 'my-agent' });
  old.terms = [];
  const updated = restoreDemoStore(JSON.stringify(old), 'voyage-commerce');
  assert.equal(updated.agents[0].name, '我的分析助手');
  assert.ok(updated.agents.some(a => a.id === 'my-agent'));
  assert.equal(updated.sources[0].database, 'voyage_orders_demo');
  assert.deepEqual(updated.terms, []);
  updated.sources[0].tables[0].columns[0].label = '用户中文含义';
  updated.models = [];
  assert.deepEqual(restoreDemoStore(JSON.stringify(updated), 'voyage-commerce'), updated);
  const customSource = genericDemoStore();
  customSource.sources[0].tables[0].columns[0].label = '我修改过的字段';
  assert.deepEqual(restoreDemoStore(JSON.stringify(customSource), 'bright-people').sources, customSource.sources);
});

test('solution settings migrate to Jiangyin only and restore from independent company keys', () => {
  const previous = globalThis.localStorage;
  const data = new Map();
  globalThis.localStorage = { getItem: key => data.get(key) ?? null };
  try {
    const legacy = restoreSolutions('manufacturing-demo');
    legacy[0].name = '示例工厂已有 SQL 方法'; legacy[0].config = { method: 'txt-2-sql', testCount: 8 };
    data.set(storageKey, JSON.stringify(legacy));
    assert.equal(restoreSolutions('manufacturing-demo')[0].name, '示例工厂已有 SQL 方法');
    assert.equal(restoreSolutions('galaxy-tech')[0].name, 'txt 2 sql');
    const galaxy = restoreSolutions('galaxy-tech');
    galaxy[0].config = { method: 'txt-2-sql', testCount: 12 };
    data.set(solutionsStorageKey('galaxy-tech'), JSON.stringify(galaxy));
    assert.equal(restoreSolutions('galaxy-tech')[0].config.testCount, 12);
    assert.equal(restoreSolutions('manufacturing-demo')[0].config.testCount, 8);
    assert.equal(restoreSolutions('voyage-commerce')[0].config?.testCount ?? 3, 3);
    data.set(solutionsStorageKey('manufacturing-demo'), '[]');
    assert.deepEqual(restoreSolutions('manufacturing-demo'), []);
    data.set(solutionsStorageKey('安心-finance'), '{broken');
    assert.match(restoreSolutions('安心-finance')[0].description, /账户/);
  } finally { if (previous === undefined) delete globalThis.localStorage; else globalThis.localStorage = previous; }
});
