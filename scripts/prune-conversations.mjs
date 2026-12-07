#!/usr/bin/env node
// 会话存储清理：删除索引里已移除的会话，以及不再被任何会话/快照引用的 blob/chunk。
// 注意：快照之间会互相引用（turn 里嵌资源快照），所以引用集必须扫描所有值，不能只看 turnRefs。
// 默认只统计（dry-run）；--apply 会先用 VACUUM INTO 备份再删除。
// 用法：node scripts/prune-conversations.mjs [--apply] [--check] [--data-dir 路径]
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const check = args.includes('--check');
const dataDirIndex = args.indexOf('--data-dir');
const dataDir = dataDirIndex >= 0 ? resolve(args[dataDirIndex + 1]) : join(root, 'runtime/data/online-intent-mvp');
const dbFile = join(dataDir, 'intent.sqlite');

if (!existsSync(dbFile)) { console.error(`找不到数据库：${dbFile}`); process.exit(1); }

const HASH = /\b[0-9a-f]{64}\b/g;
const parseKey = key => { try { return JSON.parse(key.slice('conversation-v2:'.length)); } catch { return null; } };

const db = new DatabaseSync(dbFile);
const rows = db.prepare("SELECT key, value FROM business_settings WHERE key LIKE 'conversation-v2:%'").all();

const indexes = new Map();       // company -> Set<conversationId>
const conversations = [];        // {key, company, id}
const snapshots = [];            // {key, company, hash, kind}
const referenced = new Map();    // company -> Set<hash>

const addRefs = (company, text, selfHash) => {
  if (!text) return;
  if (!referenced.has(company)) referenced.set(company, new Set());
  for (const hash of String(text).match(HASH) ?? []) if (hash !== selfHash) referenced.get(company).add(hash);
};

for (const row of rows) {
  const parts = parseKey(row.key);
  if (!Array.isArray(parts)) continue;
  const [company, kind, id] = parts;
  if (kind === 'index') {
    let items = [];
    try { items = JSON.parse(row.value).items ?? []; } catch { items = []; }
    indexes.set(company, new Set(items.map(item => item.id)));
  } else if (kind === 'conversation') {
    conversations.push({ key: row.key, company, id });
    addRefs(company, row.value);
  } else if (kind === 'blob' || kind === 'chunk') {
    const hash = String(id).split(':')[0];
    snapshots.push({ key: row.key, company, hash, kind });
    addRefs(company, row.value, hash);
  }
}

const staleConversations = conversations.filter(item => !(indexes.get(item.company)?.has(item.id)));
const orphans = snapshots.filter(item => !(referenced.get(item.company)?.has(item.hash)));

// 引用集里存在、但库里没有的快照：说明已有数据损坏，清理前必须先看到。
const existing = new Set(snapshots.map(item => `${item.company}:${item.hash}`));
const missing = [];
for (const [company, hashes] of referenced) for (const hash of hashes) if (!existing.has(`${company}:${hash}`)) missing.push(`${company}:${hash.slice(0, 12)}`);

console.log(`数据库：${dbFile}`);
console.log(`会话：${conversations.length}（索引中 ${conversations.length - staleConversations.length}，已移除 ${staleConversations.length}）`);
console.log(`快照行：${snapshots.length}（可回收 ${orphans.length}）`);
console.log(`已被引用但缺失的快照：${missing.length}${missing.length ? '\n  ' + missing.slice(0, 10).join('\n  ') : ''}`);

if (check) { db.close(); process.exit(missing.length ? 2 : 0); }
if (!apply) {
  console.log('\n这是 dry-run，未做任何修改。加 --apply 执行删除（会先自动备份）。');
  db.close();
  process.exit(0);
}

// 先做一致性备份，再删除。
const backupDir = join(dataDir, '..', '..', 'backups');
mkdirSync(backupDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const backupFile = join(backupDir, `intent-prune-${stamp}.sqlite`);
db.exec(`VACUUM INTO '${backupFile.replace(/'/g, "''")}'`);
console.log(`已备份：${backupFile}`);

db.exec('BEGIN IMMEDIATE');
try {
  const del = db.prepare('DELETE FROM business_settings WHERE key=?');
  for (const item of staleConversations) del.run(item.key);
  for (const item of orphans) del.run(item.key);
  db.exec('COMMIT');
} catch (error) {
  db.exec('ROLLBACK');
  console.error('清理失败，已回滚：', error.message);
  db.close();
  process.exit(1);
}
console.log(`已删除：会话 ${staleConversations.length}，快照行 ${orphans.length}`);
db.close();
