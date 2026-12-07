import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { Store } from './store.js';
import { Fault, requireThat, type Json } from './contracts.js';

const NAME_PATTERN = /^[A-Z][A-Z0-9_]{2,63}$/;

type StoredCredential = {
  /** secret：加密保存、只回显指纹；config：非敏感配置（如接口地址），明文保存、可回读编辑。 */
  kind?: 'secret' | 'config';
  label: string;
  fingerprint: string;
  iv?: string;
  tag?: string;
  data?: string;
  plain?: string;
  updated_at: string;
  updated_by: string;
};

export type CredentialSummary = {
  name: string;
  label: string;
  kind: 'secret' | 'config';
  fingerprint: string;
  /** 仅 config 类型回传明文，secret 永不回传。 */
  value?: string;
  updated_at: string;
  updated_by: string;
  source: 'vault';
};

/**
 * 服务端凭据托管：值用 AES-256-GCM 加密后落库，接口只返回名称与指纹。
 * 主密钥来自环境变量 CREDENTIAL_MASTER_KEY（base64 的 32 字节），不进数据库、不进镜像。
 */
export class Credentials {
  constructor(private store: Store) {
    store.db.exec(`CREATE TABLE IF NOT EXISTS credentials(name TEXT PRIMARY KEY, value TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1);`);
  }

  private masterKey(): Buffer | null {
    const raw = process.env.CREDENTIAL_MASTER_KEY?.trim();
    if (!raw) return null;
    let key: Buffer;
    try { key = Buffer.from(raw, 'base64'); } catch { return null; }
    return key.length === 32 ? key : null;
  }

  /** 没有主密钥时托管不可用，调用方应退回环境变量方式。 */
  enabled() { return this.masterKey() !== null; }

  private rows(): { name: string; value: StoredCredential }[] {
    return this.store.db.prepare('SELECT name, value FROM credentials ORDER BY name').all()
      .map(row => ({ name: String(row.name), value: JSON.parse(row.value as string) as StoredCredential }));
  }

  list(): CredentialSummary[] {
    return this.rows().map(({ name, value }) => ({
      name, label: value.label, kind: value.kind === 'config' ? 'config' as const : 'secret' as const,
      fingerprint: value.fingerprint, ...(value.kind === 'config' ? { value: value.plain ?? '' } : {}),
      updated_at: value.updated_at, updated_by: value.updated_by, source: 'vault' as const,
    }));
  }

  has(name: string) { return !!this.store.db.prepare('SELECT 1 FROM credentials WHERE name=?').get(name); }

  put(name: string, label: string, secret: string, actor: string, kind: 'secret' | 'config' = 'secret') {
    requireThat(NAME_PATTERN.test(name), 'invalid_credential_name', '凭据名称需大写字母开头，只含字母、数字和下划线，3 到 64 位。');
    const minLength = kind === 'config' ? 1 : 8;
    requireThat(typeof secret === 'string' && secret.trim().length >= minLength && secret.length <= 8000, 'invalid_credential_value', kind === 'config' ? '配置值不能为空，且不超过 8000 字符。' : '密钥值长度需在 8 到 8000 字符之间。');
    const key = this.masterKey();
    requireThat(key, 'vault_disabled', '服务端未配置 CREDENTIAL_MASTER_KEY，凭据托管不可用。', 503);
    const updated = { label: (label || name).slice(0, 80), updated_at: new Date().toISOString(), updated_by: actor };
    if (kind === 'config') {
      const stored: StoredCredential = { ...updated, kind: 'config', plain: secret.trim(), fingerprint: '' };
      this.store.db.prepare('INSERT INTO credentials(name,value,revision) VALUES(?,?,1) ON CONFLICT(name) DO UPDATE SET value=excluded.value, revision=credentials.revision+1')
        .run(name, JSON.stringify(stored));
      return this.summary(name)!;
    }
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key!, iv);
    const data = Buffer.concat([cipher.update(secret.trim(), 'utf8'), cipher.final()]);
    const stored: StoredCredential = {
      ...updated,
      kind: 'secret',
      fingerprint: secret.trim().slice(-4),
      iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'),
      data: data.toString('base64'),
    };
    this.store.db.prepare('INSERT INTO credentials(name,value,revision) VALUES(?,?,1) ON CONFLICT(name) DO UPDATE SET value=excluded.value, revision=credentials.revision+1')
      .run(name, JSON.stringify(stored));
    return this.summary(name)!;
  }

  remove(name: string) {
    requireThat(NAME_PATTERN.test(name), 'invalid_credential_name', '凭据名称无效。');
    const result = this.store.db.prepare('DELETE FROM credentials WHERE name=?').run(name);
    requireThat(Number(result.changes) > 0, 'credential_not_found', '凭据不存在。', 404);
  }

  private summary(name: string): CredentialSummary | null {
    const row = this.rows().find(item => item.name === name);
    if (!row) return null;
    const { value } = row;
    return {
      name, label: value.label, kind: value.kind === 'config' ? 'config' : 'secret',
      fingerprint: value.fingerprint, ...(value.kind === 'config' ? { value: value.plain ?? '' } : {}),
      updated_at: value.updated_at, updated_by: value.updated_by, source: 'vault',
    };
  }

  private decrypt(stored: StoredCredential): string {
    const key = this.masterKey();
    requireThat(key, 'vault_disabled', '服务端未配置 CREDENTIAL_MASTER_KEY，凭据无法解密。', 503);
    try {
      const decipher = createDecipheriv('aes-256-gcm', key!, Buffer.from(stored.iv ?? '', 'base64'));
      decipher.setAuthTag(Buffer.from(stored.tag ?? '', 'base64'));
      return Buffer.concat([decipher.update(Buffer.from(stored.data ?? '', 'base64')), decipher.final()]).toString('utf8');
    } catch {
      throw new Fault('credential_decrypt_failed', '凭据解密失败：主密钥可能已更换，请重新录入该凭据。', 500);
    }
  }

  /**
   * 解析顺序：托管库优先，环境变量兜底。
   * 「凭据管理」是运营实际维护的地方，页面上保存的值必须立即生效；
   * 环境变量只在没有托管记录时使用（容器里用 .env 部署的老方式仍然可用）。
   */
  resolve(name: string): string | undefined {
    const row = this.rows().find(item => item.name === name);
    if (row) {
      try {
        const value = row.value.kind === 'config' ? row.value.plain : this.decrypt(row.value);
        if (value?.trim()) return value;
      } catch (error) {
        // 单条凭据解不开（换了主密钥、从别处搬来的库）不应该打挂整个服务：
        // 留一条日志，退回环境变量；要修复到「凭据管理」里重新录一次这条。
        console.error('[credentials] 解密失败，改用环境变量：', name, error instanceof Error ? error.message : error);
      }
    }
    return process.env[name]?.trim() || undefined;
  }
}

/** 可用于下拉选择的凭据名：已被方案引用的 + 运维显式声明的；只返回名字，不返回值。 */
export function envCredentialNames(referenced: string[] = []): string[] {
  const declared = (process.env.CREDENTIAL_ENV_NAMES ?? '').split(',').map(item => item.trim()).filter(Boolean);
  const names = new Set([...referenced, ...declared]);
  for (const hidden of ['CREDENTIAL_MASTER_KEY', 'ADMIN_PASSWORD']) names.delete(hidden);
  return [...names].sort();
}

/** 扫描已保存的适配器配置，找出 `{{env:NAME}}` 和 token_env 引用到的名字。 */
export function referencedCredentialNames(adapters: { token_env?: string | null; headers?: Record<string, unknown> | null }[]): string[] {
  const names = new Set<string>();
  for (const adapter of adapters) {
    if (typeof adapter.token_env === 'string' && adapter.token_env) names.add(adapter.token_env);
    for (const value of Object.values(adapter.headers ?? {})) {
      for (const match of String(value).matchAll(/\{\{env:([A-Z][A-Z0-9_]*)\}\}/g)) names.add(match[1]);
    }
  }
  return [...names];
}

/** business 适配器只需要一个"名字到值"的函数，测试里默认只看环境变量。 */
export const envSecret = (name: string) => process.env[name]?.trim() || undefined;
