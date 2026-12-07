import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, chmodSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Json } from './contracts.js';
type Table = 'workspaces' | 'versions' | 'sessions' | 'requests' | 'attempts' | 'corrections';
export class Store {
  readonly db: DatabaseSync;
  // In-process fault injection for contract tests; never exposed through HTTP.
  fault?: (table: string, value: Json) => void;
  constructor(file: string) {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(file); chmodSync(file, 0o600);
    this.db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS workspaces(id TEXT PRIMARY KEY, company_id TEXT NOT NULL, role_id TEXT NOT NULL, value TEXT NOT NULL, UNIQUE(company_id,role_id));
      CREATE TABLE IF NOT EXISTS versions(id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id), value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id), value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS requests(id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id), session_id TEXT NOT NULL REFERENCES sessions(id), status TEXT NOT NULL, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS attempts(id TEXT PRIMARY KEY, request_id TEXT NOT NULL REFERENCES requests(id), value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS corrections(id TEXT PRIMARY KEY, request_id TEXT NOT NULL REFERENCES requests(id), value TEXT NOT NULL);
`);
  }
  get(table: Table, id: string): Json | null {
    const row = this.db.prepare(`SELECT value FROM ${table} WHERE id=?`).get(id); return row ? JSON.parse(row.value as string) : null;
  }
  all(table: Table): Json[] { return this.db.prepare(`SELECT value FROM ${table} ORDER BY rowid DESC`).all().map(row => JSON.parse(row.value as string)); }
  write(table: Table, value: Json, insert = false) {
    this.fault?.(table, value);
    const cols: Record<Table, string[]> = { workspaces: ['company_id', 'role_id'], versions: ['workspace_id'], sessions: ['workspace_id'], requests: ['workspace_id', 'session_id', 'status'], attempts: ['request_id'], corrections: ['request_id'] };
    const columns = ['id', ...cols[table], 'value'], values = [value.id, ...cols[table].map(k => value[k]), JSON.stringify(value)];
    const conflict = insert ? '' : ` ON CONFLICT(id) DO UPDATE SET ${columns.slice(1).map(k => `${k}=excluded.${k}`).join(',')}`;
    this.db.prepare(`INSERT INTO ${table}(${columns.join(',')}) VALUES(${columns.map(() => '?').join(',')})${conflict}`).run(...values);
  }
  transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE'); try { const result = fn(); this.db.exec('COMMIT'); return result; } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
  close() { this.db.close(); }
}
