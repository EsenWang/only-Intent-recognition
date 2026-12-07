export type AuthUser = { username: string; role: 'admin' | 'member' };
export type MeResponse = { auth_enabled: boolean; user: AuthUser | null };
export type CredentialItem = { name: string; label: string; kind?: 'secret' | 'config'; value?: string; fingerprint: string; updated_at: string; updated_by: string; source: 'vault' };
export type CredentialList = { vault: boolean; items: CredentialItem[]; env: string[] };
export type UserItem = { username: string; role: 'admin' | 'member'; created_at: string };

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { credentials: 'same-origin', ...init });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((data as any)?.error?.message ?? `请求失败（HTTP ${response.status}）`);
  return data as T;
}

const json = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export const requestMe = () => call<MeResponse>('/api/auth/me');
export const loginRequest = (username: string, password: string) => call<{ user: AuthUser }>('/api/auth/login', json({ username, password }));
export const logoutRequest = () => call<{ ok: boolean }>('/api/auth/logout', json({}));

export const listCredentials = () => call<CredentialList>('/api/credentials');
export const saveCredential = (name: string, label: string, value: string, kind: 'secret' | 'config' = 'secret') => call<CredentialItem>('/api/credentials', json({ name, label, value, kind }));
export const removeCredential = (name: string) => call<{ ok: boolean }>(`/api/credentials/${encodeURIComponent(name)}`, { method: 'DELETE' });

export const listUsers = () => call<UserItem[]>('/api/users');
export const addUser = (username: string, password: string, role: 'admin' | 'member') => call<UserItem[]>('/api/users', json({ username, password, role }));
export const removeUser = (username: string) => call<UserItem[]>(`/api/users/${encodeURIComponent(username)}`, { method: 'DELETE' });
