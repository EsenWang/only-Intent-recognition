// Web Crypto 的 crypto.randomUUID / crypto.subtle 只在安全上下文（HTTPS 或 localhost）可用。
// 内网用 http://域名 访问时这两个 API 是 undefined，这里给出等价实现，避免整页崩掉。

const HEX = '0123456789abcdef';
const toHex = (bytes: Uint8Array) => Array.from(bytes, byte => HEX[byte >>> 4] + HEX[byte & 15]).join('');

/**
 * RFC 4122 v4 UUID；优先用原生实现，非安全上下文下退化为 getRandomValues + Math.random。
 * 原生实现必须在打补丁前抓住：installBrowserCryptoFallback 会把 crypto.randomUUID 指向 newId，
 * 若再回头读 crypto.randomUUID 就会自己调自己（RangeError: Maximum call stack size exceeded）。
 */
const NATIVE_UUID = typeof globalThis.crypto?.randomUUID === 'function' ? globalThis.crypto.randomUUID.bind(globalThis.crypto) : undefined;

export function newId(): string {
  if (NATIVE_UUID) return NATIVE_UUID();
  const webCrypto = globalThis.crypto;
  const bytes = new Uint8Array(16);
  if (typeof webCrypto?.getRandomValues === 'function') webCrypto.getRandomValues(bytes);
  else for (let index = 0; index < bytes.length; index++) bytes[index] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = toHex(bytes);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// ── SHA-256（非安全上下文下的退化实现，仅用于内容指纹）──────────────────────
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const rotr = (value: number, bits: number) => (value >>> bits) | (value << (32 - bits));

/** 纯 JS SHA-256，输入输出都是字节数组，结果与 crypto.subtle.digest('SHA-256') 一致。 */
export function sha256(bytes: Uint8Array): Uint8Array {
  const bitLength = bytes.length * 8;
  const padded = new Uint8Array((((bytes.length + 8) >> 6) + 1) * 64);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(bitLength / 0x100000000));
  view.setUint32(padded.length - 4, bitLength >>> 0);

  const state = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const w = new Uint32Array(64);
  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let index = 0; index < 16; index++) w[index] = view.getUint32(offset + index * 4);
    for (let index = 16; index < 64; index++) {
      const s0 = rotr(w[index - 15], 7) ^ rotr(w[index - 15], 18) ^ (w[index - 15] >>> 3);
      const s1 = rotr(w[index - 2], 17) ^ rotr(w[index - 2], 19) ^ (w[index - 2] >>> 10);
      w[index] = (w[index - 16] + s0 + w[index - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = state;
    for (let index = 0; index < 64; index++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[index] + w[index]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    state[0] = (state[0] + a) >>> 0; state[1] = (state[1] + b) >>> 0;
    state[2] = (state[2] + c) >>> 0; state[3] = (state[3] + d) >>> 0;
    state[4] = (state[4] + e) >>> 0; state[5] = (state[5] + f) >>> 0;
    state[6] = (state[6] + g) >>> 0; state[7] = (state[7] + h) >>> 0;
  }
  const digest = new Uint8Array(32);
  const out = new DataView(digest.buffer);
  for (let index = 0; index < 8; index++) out.setUint32(index * 4, state[index]);
  return digest;
}

export const sha256Hex = (text: string) => toHex(sha256(new TextEncoder().encode(text)));

/**
 * 内网用 http://域名 打开时页面不是安全上下文，crypto.randomUUID 和 crypto.subtle 都不存在，
 * 会在会话落盘时抛 "Cannot read properties of undefined (reading 'digest')"。
 * 这里只在缺失时补最小实现，HTTPS / localhost 下不会生效。
 */
export function installBrowserCryptoFallback() {
  // 有意放宽类型：原生 randomUUID 被声明成模板字面量返回类型，直接赋值会触发类型错误。
  const webCrypto = globalThis.crypto as unknown as { randomUUID?: () => string; subtle?: SubtleCrypto } | undefined;
  if (!webCrypto) return;
  if (typeof webCrypto.randomUUID !== 'function') {
    // 包一层而不是直接赋 newId：万一将来有人改 newId 里的判断，也不会形成自调用。
    try { webCrypto.randomUUID = () => newId(); } catch { /* 只读环境忽略 */ }
  }
  if (!webCrypto.subtle) {
    try {
      webCrypto.subtle = {
        digest: async (algorithm: AlgorithmIdentifier, data: BufferSource) => {
          // 只实现 SHA-256；其它算法必须显式失败，否则会静默返回错误的摘要。
          const name = typeof algorithm === 'string' ? algorithm : algorithm?.name;
          if (String(name).toUpperCase().replace('-', '') !== 'SHA256') throw new Error(`当前环境不支持 ${String(name)} 摘要算法。`);
          const bytes = ArrayBuffer.isView(data)
            ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
            : new Uint8Array(data as ArrayBuffer);
          return sha256(bytes).buffer;
        },
      } as unknown as SubtleCrypto;
    } catch { /* 只读环境忽略 */ }
  }
}

/**
 * 复制文本。navigator.clipboard 同样只在安全上下文可用，http://域名 下是 undefined，
 * 退化为 textarea + execCommand；两者都失败才抛错，交给调用方提示。
 */
export async function copyText(text: string): Promise<void> {
  const clipboard = navigator.clipboard as Clipboard | undefined;
  if (clipboard?.writeText) {
    try { await clipboard.writeText(text); return; } catch { /* 被权限或非安全上下文拦下，走退化路径 */ }
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.top = '-1000px';
  area.style.opacity = '0';
  document.body.append(area);
  area.select();
  area.setSelectionRange(0, text.length);
  let copied = false;
  try { copied = document.execCommand('copy'); } catch { copied = false; }
  area.remove();
  if (!copied) throw new Error('当前浏览器不允许复制，请手动选中文本。');
}
