import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { ENDPOINT, MODEL, type Json } from './contracts.js';
const execute = promisify(execFile);
export class ProviderFailure extends Error {
  constructor(public code: string, message: string, public unknown = false, public retryable = false, public raw: unknown = null) { super(message); }
}
export interface Provider {
  readonly source: 'jev_relay' | 'contract_fixture';
  credential(): Promise<string>;
  configured(): Promise<boolean>;
  call(request: Json, credential: string): Promise<Json>;
}
export class JevRelay implements Provider {
  readonly source = 'jev_relay' as const;
  /** 凭据管理里托管的名字：意图识别模型的密钥与地址，改完即时生效，不必重启服务。 */
  constructor(private resolve: (name: string) => string | undefined = () => undefined) {}
  private secretFile() { const file = process.env.JEV_API_KEY_FILE?.trim(); return file && existsSync(file) ? file : undefined; }
  private async secret() {
    // 托管库优先于环境变量：运营在「凭据管理」里改的就是实际生效值。
    const managed = this.resolve('INTENT_MODEL_API_KEY')?.trim();
    if (managed) return managed;
    if (process.env.JEV_API_KEY?.trim()) return process.env.JEV_API_KEY.trim();
    const file = this.secretFile();
    if (file) { try { return readFileSync(file, 'utf8').trim() || undefined; } catch { return undefined; } }
    if (process.platform !== 'darwin') return undefined;
    try { const { stdout } = await execute('security', ['find-generic-password', '-s', 'codex-typesafe-openrouter', '-a', 'jev', '-w'], { timeout: 5000 }); return stdout.trim() || undefined; } catch { return undefined; }
  }
  /** 地址同样可托管：只填域名/前缀时自动补上识别接口路径。 */
  private endpoint() {
    const base = (this.resolve('INTENT_MODEL_BASE_URL') ?? process.env.INTENT_MODEL_BASE_URL ?? '').trim();
    if (!base) return ENDPOINT;
    const clean = base.replace(/\/+$/, '');
    return /\/decisions$/.test(clean) ? clean : `${clean}/decisions`;
  }
  async configured() { return Boolean(await this.secret()); }
  async credential() {
    const secret = await this.secret();
    if (secret) return secret;
    throw new ProviderFailure('credential_missing', '识别服务凭据不可用，请在「凭据管理」中配置意图识别模型的 API Key。');
  }
  async call(request: Json, credential: string) {
    let response: Response;
    try { response = await fetch(this.endpoint(), { method: 'POST', headers: { Authorization: `Bearer ${credential}`, 'Content-Type': 'application/json', 'HTTP-Referer': 'https://openrouter.ai', 'X-OpenRouter-Title': 'Codex online intent MVP' }, body: JSON.stringify({ ...request, model: MODEL }), signal: AbortSignal.timeout(30000), redirect: 'error' }); }
    catch (error: any) { const beforeSend = ['ENOTFOUND', 'ECONNREFUSED', 'EAI_AGAIN'].includes(error?.cause?.code); throw new ProviderFailure(beforeSend ? 'connection_failed' : 'unknown_send', beforeSend ? '连接失败，可在确认后重试。' : '请求超时或连接中断，发送状态不确定；不会自动重发。', !beforeSend, beforeSend); }
    let raw: any, text: string;
    try { text = await response.text(); }
    catch { throw new ProviderFailure('unknown_send', '连接在读取回执时中断，发送状态不确定；不会重发。', true); }
    try { raw = JSON.parse(text); }
    catch { throw new ProviderFailure('protocol_error', '服务回执不是有效JSON。', false, false, { response_text: text }); }
    if (!response.ok) throw new ProviderFailure(`http_${response.status}`, raw?.error?.metadata?.limit_source==='openrouter_key_limit' ? '识别服务额度已耗尽，请调整服务端密钥额度后再确认重试。' : response.status===401 ? '识别服务凭据无效，请核对服务端密钥配置。' : response.status===429 ? '识别服务请求频率受限，请稍后手动重试。' : `识别服务返回HTTP ${response.status}。`, false, response.status === 429, raw);
    return raw;
  }
}
// Only selected by a server test flag, never by browser payload. No semantic inference.
export class ContractFixture implements Provider {
  readonly source = 'contract_fixture' as const;
  calls = 0;
  constructor(private delay = 120) {}
  configured = async () => true;
  credential = async () => 'fixture';
  async call(request: Json) {
    this.calls++; await new Promise(resolve => setTimeout(resolve, this.delay));
    const options = Object.keys(request.questions.intent.criteria), choice = options[0];
    return { model: 'jev-contract-fixture', answers: { intent: { type: 'choice', choice, probabilities: Object.fromEntries(options.map(k => [k, k === choice ? 1 : 0])), confidence: 1 } }, usage: { fixture: true } };
  }
}
