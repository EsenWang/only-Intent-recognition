import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { Store } from './store.js';
import { requireThat } from './contracts.js';

export type Role = 'admin' | 'member';
export type CurrentUser = { username: string; role: Role };

export const SESSION_COOKIE = 'intent_studio_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

type StoredUser = { salt: string; hash: string; role: Role; created_at: string };
type StoredSession = { username: string; role: Role; created_at: string; expires_at: string };

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

/**
 * 单实例内的账号与登录态。
 * 只有显式设置 AUTH_REQUIRED=1 才强制登录；本机开发默认关闭，容器部署默认开启。
 */
export class Auth {
  readonly enabled = process.env.AUTH_REQUIRED === '1';

  constructor(private store: Store) {
    store.db.exec(`CREATE TABLE IF NOT EXISTS users(username TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS auth_sessions(token_hash TEXT PRIMARY KEY, value TEXT NOT NULL);`);
    this.bootstrap();
  }

  private users(): { username: string; value: StoredUser }[] {
    return this.store.db.prepare('SELECT username, value FROM users ORDER BY username').all()
      .map(row => ({ username: String(row.username), value: JSON.parse(row.value as string) }));
  }

  private hash(salt: string, password: string) { return scryptSync(password, salt, 64).toString('hex'); }

  private bootstrap() {
    if (!this.enabled || this.users().length) return;
    const username = (process.env.ADMIN_USER?.trim() || 'admin').slice(0, 64);
    const password = process.env.ADMIN_PASSWORD?.trim();
    requireThat(!!password && password.length >= 8, 'admin_password_missing', '启用登录时必须设置 ADMIN_PASSWORD（至少 8 位）。');
    this.create(username, password!, 'admin');
    console.log(JSON.stringify({ event: 'auth.bootstrap', username }));
  }

  private create(username: string, password: string, role: Role) {
    const salt = randomBytes(16).toString('hex');
    this.store.db.prepare('INSERT INTO users(username,value) VALUES(?,?)')
      .run(username, JSON.stringify({ salt, hash: this.hash(salt, password), role, created_at: new Date().toISOString() }));
  }

  listUsers() { return this.users().map(({ username, value }) => ({ username, role: value.role, created_at: value.created_at })); }

  addUser(username: string, password: string, role: Role) {
    requireThat(/^[A-Za-z0-9_.@-]{2,64}$/.test(username), 'invalid_username', '账号只能包含字母、数字、下划线、点、@ 和短横线，2 到 64 位。');
    requireThat(password.length >= 8, 'weak_password', '密码至少 8 位。');
    requireThat(!this.users().some(item => item.username === username), 'user_exists', '该账号已存在。', 409);
    this.create(username, password, role);
    return this.listUsers();
  }

  removeUser(username: string) {
    const target = this.users().find(item => item.username === username);
    requireThat(target, 'user_not_found', '账号不存在。', 404);
    const admins = this.users().filter(item => item.value.role === 'admin');
    requireThat(!(target!.value.role === 'admin' && admins.length <= 1), 'last_admin', '不能删除最后一个管理员。');
    this.store.db.prepare('DELETE FROM users WHERE username=?').run(username);
    for (const row of this.store.db.prepare('SELECT token_hash, value FROM auth_sessions').all()) {
      if ((JSON.parse(row.value as string) as StoredSession).username === username) this.store.db.prepare('DELETE FROM auth_sessions WHERE token_hash=?').run(row.token_hash as string);
    }
    return this.listUsers();
  }

  login(username: string, password: string) {
    const user = this.users().find(item => item.username === username);
    requireThat(user, 'invalid_login', '账号或密码不正确。', 401);
    const expected = Buffer.from(user!.value.hash, 'hex');
    const actual = Buffer.from(this.hash(user!.value.salt, password), 'hex');
    requireThat(expected.length === actual.length && timingSafeEqual(expected, actual), 'invalid_login', '账号或密码不正确。', 401);
    const token = randomBytes(32).toString('base64url');
    const now = Date.now();
    this.store.db.prepare('INSERT INTO auth_sessions(token_hash,value) VALUES(?,?)').run(sha256(token), JSON.stringify({
      username: user!.username, role: user!.value.role,
      created_at: new Date(now).toISOString(), expires_at: new Date(now + SESSION_TTL_MS).toISOString(),
    }));
    for (const row of this.store.db.prepare('SELECT token_hash, value FROM auth_sessions').all()) {
      if (Date.parse((JSON.parse(row.value as string) as StoredSession).expires_at) < now) this.store.db.prepare('DELETE FROM auth_sessions WHERE token_hash=?').run(row.token_hash as string);
    }
    return { token, user: { username: user!.username, role: user!.value.role } as CurrentUser };
  }

  authenticate(token: string | undefined): CurrentUser | null {
    if (!token) return null;
    const row = this.store.db.prepare('SELECT value FROM auth_sessions WHERE token_hash=?').get(sha256(token));
    if (!row) return null;
    const session = JSON.parse(row.value as string) as StoredSession;
    if (Date.parse(session.expires_at) < Date.now()) {
      this.store.db.prepare('DELETE FROM auth_sessions WHERE token_hash=?').run(sha256(token));
      return null;
    }
    return { username: session.username, role: session.role };
  }

  logout(token: string | undefined) {
    if (token) this.store.db.prepare('DELETE FROM auth_sessions WHERE token_hash=?').run(sha256(token));
  }
}

export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return decodeURIComponent(rest.join('='));
  }
  return undefined;
}

export const sessionCookie = (token: string) => `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`;
export const clearCookie = () => `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
