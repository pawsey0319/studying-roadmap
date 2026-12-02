// 账号 AI 配置的纯逻辑：只做“非秘密”的模型方式/选择偏好的净化、归属判定与冲突选择。
// 边界（v3.3 R2）：
//   1. 这里不导入 DOM、cloud.js、store/index.js，也不发任何请求；WebCrypto 走全局 crypto.subtle。
//   2. encryptApiKey/decryptApiKey 只给“显式同步口令”入口用；登录/迁移流程绝不调用（见 tests/v33-account.test.js 用例 11）。
//   3. 账号归属只由 restoreSyncConfig() 比对 accountGen 决定；schema 只校验长度与字符边界，不承担归属判断。
//   4. 本模块永远不产生明文 Key 字段；keyCipher 只放 WebCrypto 密文元数据，默认 null（登录默认只同步非秘密配置）。

export const AI_CONFIG_VERSION = 1;
export const AI_CONFIG_KEY = 'cfg';

const PROVIDERS = ['hosted', 'modelscope', 'custom'];
const HTTPS_RE = /^https:\/\/[^\s"'?#]{1,480}$/;
const b64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
// 注意：`new Uint8Array(binaryString)` 会把字符串当成长度（得到空数组），必须逐字符转码。
const fromB64url = s => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

/**
 * 净化本机旧配置（store.localGet('ai')）或云端候选，只保留可以展示/同步的字段。
 * @param {object|null|undefined} raw
 * @returns {{provider:string,model:string,endpoint:string,budget:number,key:string|null}}
 * key 只在本机读取时短暂存在，禁止直接写入同步文档。
 */
export function sanitizeLocalAi(raw) {
  const p = raw && typeof raw === 'object' ? raw : {};
  const provider = PROVIDERS.includes(p.provider) ? p.provider : '';
  return {
    provider,
    model: typeof p.model === 'string' ? p.model.slice(0, 120) : '',
    endpoint: typeof p.endpoint === 'string' && HTTPS_RE.test(p.endpoint) ? p.endpoint : '',
    budget: Number.isInteger(p.budget) ? Math.max(0, Math.min(100000000, p.budget)) : 0,
    key: typeof p.key === 'string' && p.key.length <= 4096 ? p.key : null
  };
}

/**
 * 由后端种类与 uid 派生的不透明账号代际：同账号稳定、不同账号不同，uid 不原样写入文档。
 * @param {string} backend
 * @param {string} uid
 * @returns {Promise<string>} 'sha256:' + 64 位小写十六进制
 */
export async function accountGeneration(backend, uid) {
  if (typeof backend !== 'string' || !backend || typeof uid !== 'string' || !uid) throw new Error('账号标识无效');
  const data = new TextEncoder().encode(`learning-hub:v3.3:${backend}:${uid}`);
  const d = await crypto.subtle.digest('SHA-256', data);
  return 'sha256:' + [...new Uint8Array(d)].map(x => x.toString(16).padStart(2, '0')).join('');
}

/**
 * 只判断“当前这次操作属于同一账号的同一会话代际”，不能替代 cloud.js 的 check(c)。
 * @param {{backend:string,uid:string,generation:number}} a
 * @param {{backend:string,uid:string,generation:number}} b
 */
export function sameAccount(a, b) {
  return !!a && !!b && typeof a.backend === 'string' && typeof b.backend === 'string'
    && typeof a.uid === 'string' && typeof b.uid === 'string'
    && a.backend === b.backend && a.uid === b.uid
    && Number.isInteger(a.generation) && Number.isInteger(b.generation)
    && a.generation === b.generation;
}

/**
 * 组装可写入同步文档的 aiConfig 值；绝不包含明文 Key。
 * @param {object} clean sanitizeLocalAi 的结果
 * @param {string} accountGen accountGeneration() 的结果
 * @param {object|null} keyCipher WebCrypto 密文元数据；无 Key 时为 null
 * @param {number} updatedAt 毫秒时间戳
 */
export function toSyncConfig(clean, accountGen, keyCipher, updatedAt) {
  const c = sanitizeLocalAi(clean);
  return {
    v: AI_CONFIG_VERSION, accountGen, provider: c.provider, model: c.model, endpoint: c.endpoint,
    budget: c.budget, keyCipher: keyCipher || null, updatedAt: Number.isInteger(updatedAt) ? updatedAt : Date.now()
  };
}

/**
 * 已登录状态下“用户又改了一次 AI 配置”时，把本机这次保存整理成同步文档的值。
 * 与登录迁移的唯一区别：这里会保留同一账号代际下已经存在的密文，不新建明文、也不清空别的设备加密上传的 Key。
 * @param {{clean:object, gen:string, prev:object|null, now?:number}} args
 *   clean：sanitizeLocalAi 的结果；gen：accountGeneration()；prev：store.aiConfig() 的当前快照；now：毫秒时间戳
 * @returns {object} toSyncConfig() 的结果
 */
export function localSaveToSync({ clean, gen, prev, now } = {}) {
  if (typeof gen !== 'string' || !gen) throw new Error('账号标识无效');
  const keep = prev && prev.accountGen === gen ? prev.keyCipher : null;
  return toSyncConfig(clean, gen, keep, Number.isInteger(now) ? now : Date.now());
}

/**
 * 把云端 aiConfig 恢复成可展示的非秘密配置；代际不符或版本不认识时拒绝。
 * @param {object|null} remote 已通过 validFor('aiConfig') 的云端值
 * @param {string} accountGen 当前账号代际
 * @returns {object|null}
 */
export function restoreSyncConfig(remote, accountGen) {
  if (!remote || remote.v !== AI_CONFIG_VERSION || remote.accountGen !== accountGen || typeof remote.provider !== 'string') return null;
  return {
    provider: remote.provider, model: remote.model || '', endpoint: remote.endpoint || '',
    budget: remote.budget || 0, keyCipher: remote.keyCipher || null, updatedAt: remote.updatedAt || 0
  };
}

/** 云端是否有用户主动加密上传的 API Key，需要在本次会话输入同步口令才能解锁。 */
export function needsUnlock(remote) { return !!(remote && remote.keyCipher && remote.keyCipher.ciphertext); }

/**
 * 多设备冲突的唯一规则：updatedAt 较新者胜，相同时间远端胜。
 * @returns {'local'|'remote'|'equal'}
 */
export function chooseConfig(local, remote) {
  if (!local) return remote ? 'remote' : 'equal';
  if (!remote) return 'local';
  return (remote.updatedAt || 0) >= (local.updatedAt || 0) ? 'remote' : 'local';
}

/* ---------- 可选增强：API Key 加密同步（不导出，只有显式入口才调用；登录流程绝不调用） ---------- */
async function deriveAesKey(passphrase, saltBytes) {
  if (typeof passphrase !== 'string' || passphrase.length < 12 || passphrase.length > 128) throw new Error('同步口令需为 12–128 个字符');
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: saltBytes, iterations: 310000, hash: 'SHA-256' }, base,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** 仅由显式的“用同步口令同步我的 API Key”入口调用；失败信息与返回值都不含明文 Key。 */
export async function encryptApiKey(apiKey, passphrase) {
  if (typeof apiKey !== 'string' || !apiKey || apiKey.length > 4096) throw new Error('API Key 长度无效');
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase, salt);
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(apiKey));
  return {
    v: 1, alg: 'AES-GCM-256', kdf: 'PBKDF2-SHA-256', iterations: 310000,
    salt: b64url(salt), iv: b64url(iv), ciphertext: b64url(new Uint8Array(ciphertext))
  };
}

/** 仅由显式的“解锁 AI 配置”入口调用；口令错误只报可读原因，不回显任何密文细节。 */
export async function decryptApiKey(cipher, passphrase) {
  if (!cipher || cipher.alg !== 'AES-GCM-256' || cipher.kdf !== 'PBKDF2-SHA-256' || cipher.iterations !== 310000) throw new Error('同步口令格式不受支持');
  const key = await deriveAesKey(passphrase, fromB64url(cipher.salt));
  try {
    const p = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64url(cipher.iv) }, key, fromB64url(cipher.ciphertext));
    return new TextDecoder().decode(p);
  } catch (e) { throw new Error('同步口令不正确，无法解锁 API Key'); }
}
