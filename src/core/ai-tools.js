// R15–R17 平台能力客户端：前端调用平台 ASR / TTS / Search / Fetch / OCR 的**唯一**出口。
//
// 四条职责边界（改动前先读）：
//   1. 唯一出口：前端要调平台五项能力只能 import 本模块；不得在别处 fetch(ep.url)。
//   2. 不带 Key：只消费 cloud.aiEndpoint() 给的 { url, headers }（含用户令牌），
//      永不读取本机 sttBase / sttKey / audioBase / audioKey，也永不调用 providers.js 的
//      transcribe() / understandAudio()。两条路径（平台 / 自带 Key）并存、互不顶替。
//   3. 不做 UI：不 import toast、不碰 DOM、不写 document.*。返回结构化结果，由调用方决定提示方式。
//   4. 可单测：所有函数接受可选 ep（{url, headers}），省略时才去要令牌；纯函数单独导出。
//
// 上游契约只认 docs/release/v3.4-spec-gateway.md（云函数 /lh-ai 的 ?action= 分派）。
// 本文件不含「已上线 / 已生效」任何含义：AI_TOOLS 默认为空时，服务端根本不返回 tools，
// 能力判定（toolCaps）会把五项全部判为不可用 —— 这是上线后的正常初始状态。

import * as cloud from '../store/cloud.js';
import {
  toolCaps, TOOL_ACTIONS, HARD_LIMITS, ASR_FORMATS, TTS_VOICES, TTS_FORMATS, OCR_PURPOSES,
  TOOL_DISABLED_REASON, TOOL_REASON
} from './ai-capability.js';

// 纯函数与常量直接转出，调用方只 import 本模块即可（定义仍在 ai-capability.js，
// 因为那里承诺「纯函数、无副作用、不依赖任何其它模块」，不能被 cloud 依赖污染）。
export {
  toolCaps, TOOL_ACTIONS, HARD_LIMITS, ASR_FORMATS, TTS_VOICES, TTS_FORMATS, OCR_PURPOSES,
  TOOL_DISABLED_REASON
};

/** 取消时统一返回这个（不弹提示）。 */
const ABORTED = Object.freeze({ ok: false, code: 'aborted', error: '' });

/* ---------- 纯函数：URL / 计费字符 / 错误文案 ---------- */

/**
 * 把 action 设进 URL，**保留已有 query**。
 * 绝不能字符串拼 '?action=asr'：cloud.aiEndpoint() 的派生分支地址自带 ?webfn=true，
 * 拼字符串会得到两个 ?，action 变成一个值的一部分，服务端会静默走 chat 分支。
 * @param {string} url
 * @param {string} action
 * @returns {string}
 */
export function actionUrl(url, action) {
  const base = globalThis.location && globalThis.location.href ? globalThis.location.href : 'http://localhost/';
  const u = new URL(String(url || ''), base);
  u.searchParams.set('action', action);
  return u.toString();
}

// 汉字区间：与云函数 lib.mjs 的 billedChars 逐字同口径（扩展 A、基本区、兼容区）。
const HAN = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/u;

/**
 * TTS 计费字符：汉字按 2 计、其它字符按 1 计。与官方口径一致，前端预算展示必须用它。
 * @param {string} text
 * @returns {number}
 */
export function billedChars(text) {
  const s = typeof text === 'string' ? text : (text == null ? '' : String(text));
  let n = 0;
  for (const ch of s) n += HAN.test(ch) ? 2 : 1;
  return n;
}

// 网关已经写好了用户中文文案的 code（A 类：透传服务端 error）。
const PASS_THROUGH = new Set([
  'not_configured', 'quota_exhausted', 'too_large',
  'asr_bad_format', 'asr_too_long', 'asr_upload_timeout',
  'tts_text_too_long', 'tts_bad_format', 'tts_content_risk', 'tts_truncated', 'tts_too_large',
  'search_bad_query', 'fetch_bad_url', 'fetch_forbidden', 'fetch_no_content',
  'ocr_bad_input', 'ocr_failed', 'upstream_rate_limited'
]);

// B 类：技术细节不外泄，按表替换成用户能懂的一句话。
const REPLACE = {
  tool_disabled: '平台还没有开放这个能力',
  unknown_action: '平台能力暂时不可用，请稍后再试',
  action_conflict: '平台能力暂时不可用，请稍后再试',
  bad_request: '请求参数不对，请稍后再试',
  method_not_allowed: '请求参数不对，请稍后再试',
  unauthorized: '登录状态已失效，请重新登录',
  not_real_user: '平台能力只对已实名的账号开放',
  invite_only: '平台能力当前只对受邀账号开放',
  cors_denied: '这个网站没有权限调用平台能力，请联系管理员',
  upstream_bad_gateway: '上游服务暂时不可用，请稍后再试',
  upstream_unavailable: '上游服务暂时不可用，请稍后再试',
  upstream_unreachable: '上游服务暂时不可用，请稍后再试',
  upstream_timeout: '上游服务暂时不可用，请稍后再试',
  upstream_bad_request: '模型服务鉴权或额度有问题，需要管理员处理'
};

const FALLBACK_TEXT = '平台能力暂时不可用，请稍后再试';
const clip = text => String(text == null ? '' : text).trim().slice(0, 200);

/**
 * 错误码 → 面向用户的一句话。
 * A 类（网关已写好中文）逐字透传服务端 error；B 类按表替换；未知 code 走兜底。
 * @param {string} code
 * @param {string} serverError 服务端给的 error 原文（可空）
 * @returns {string}
 */
export function toolErrorText(code, serverError = '') {
  const said = clip(serverError);
  const key = typeof code === 'string' ? code.trim() : '';
  if (key === 'aborted') return '';
  if (PASS_THROUGH.has(key)) return said || REPLACE[key] || FALLBACK_TEXT;
  if (Object.prototype.hasOwnProperty.call(REPLACE, key)) return REPLACE[key];
  if (key && typeof console !== 'undefined' && console.warn) console.warn('ai-tools: unknown code', key);
  return said || FALLBACK_TEXT;
}

/**
 * HTTP 失败响应 → { ok:false, code, error }。payload 可能是解析好的对象，也可能是 HTML 原文。
 * 非 JSON（网关前面挂了错误页返回 HTML 502）一律归 upstream_bad_gateway，不得冒 SyntaxError。
 * @param {number} status
 * @param {object|string} payload
 * @returns {{ok: false, code: string, error: string}}
 */
export function toolResultError(status, payload) {
  const j = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : null;
  const code = j && typeof j.code === 'string' && j.code.trim() ? j.code.trim() : '';
  const said = j ? j.error : (typeof payload === 'string' ? payload : '');
  if (code) return { ok: false, code, error: toolErrorText(code, said) };
  const fallback = Number(status) >= 500 ? 'upstream_bad_gateway' : 'bad_request';
  return { ok: false, code: fallback, error: toolErrorText(fallback, said) };
}

/* ---------- 内部：能力上限 / 端点 / 解析 ---------- */

/**
 * 解析某个动作的生效上限。
 * - 调用方注入 caps（来自 toolCaps）且该项 ok!==true → 直接判 tool_disabled，一次网络都不发；
 * - 未注入 caps → 不做前端禁用判定（服务端才是权威），上限取本地硬上限，
 *   服务端若未开启会返回 tool_disabled，前端照样拿到明确原因。
 * @returns {{disabled?: object, limits?: object}}
 */
function resolve(action, caps) {
  const given = caps && typeof caps === 'object' && caps[action] && typeof caps[action] === 'object' ? caps[action] : null;
  if (given && given.ok !== true) return { disabled: given };
  if (given) return { limits: toolCaps({ tools: { [action]: { ...given, ok: true } } })[action] };
  return { limits: toolCaps({ tools: { [action]: { ok: true } } })[action] };
}

const disabledResult = cap => ({
  ok: false, code: 'tool_disabled',
  // 用能力项自己的原因（说明「是哪一项没开」），不要退化成通用的 tool_disabled 文案。
  error: (cap && typeof cap.reason === 'string' && cap.reason.trim()) || TOOL_DISABLED_REASON
});

async function endpointFor(opts) {
  if (opts && opts.ep && typeof opts.ep === 'object' && opts.ep.url) return opts.ep;
  return await cloud.aiEndpoint();
}

// 拿端点失败（未登录 / 站点没接平台模型）：不当成上游故障，把服务端的中文原因如实给用户。
async function withEndpoint(opts, run) {
  let ep;
  try { ep = await endpointFor(opts); }
  catch (e) {
    return { ok: false, code: 'not_configured', error: clip(e && e.message) || toolErrorText('not_configured') };
  }
  return run(ep);
}

async function readJson(res) {
  const ct = String((res.headers && res.headers.get && res.headers.get('content-type')) || '');
  if (!ct.includes('json')) {
    const text = await res.text().catch(() => '');
    return { ok: false, raw: clip(text).slice(0, 300) };
  }
  try { return { ok: true, json: await res.json() }; }
  catch (e) { return { ok: false, raw: '' }; }
}

const failOf = (status, parsed) => toolResultError(status, parsed && parsed.ok ? parsed.json : (parsed ? parsed.raw : ''));

function failureFrom(e) {
  if (e && (e.name === 'AbortError' || e.code === 'ABORT_ERR')) return { ...ABORTED };
  const said = clip(e && e.message);
  return { ok: false, code: 'upstream_unreachable', error: toolErrorText('upstream_unreachable', said) };
}

const mib = text => `${text} MiB`;

/* ---------- 五个动作 ---------- */

/**
 * 语音转写。录音（WebM/Opus 或 WAV）→ 平台 ASR → 文本。
 * 前端不做时长校验：blob 是容器格式算不出可靠时长，voice.js 的 maxMs 已把录音卡在 60 秒。
 * @param {Blob} blob
 * @param {{ep?: object, caps?: object, signal?: AbortSignal}} opts
 * @returns {Promise<{ok: true, text: string, durationMs: number}|{ok: false, code: string, error: string}>}
 */
export async function asr(blob, opts = {}) {
  if (opts.signal && opts.signal.aborted) return { ...ABORTED };
  try {
    const got = resolve('asr', opts.caps);
    if (got.disabled) return disabledResult(got.disabled);
    const lim = got.limits;
    if (!blob || typeof blob.size !== 'number' || !blob.size) {
      return { ok: false, code: 'bad_request', error: '没有录到声音，请重试' };
    }
    if (blob.size > lim.maxBytes) {
      return { ok: false, code: 'too_large', error: `录音超过 ${mib(Math.round(lim.maxBytes / 1048576))}，请缩短后再试` };
    }
    return await withEndpoint(opts, async ep => {
      const form = new FormData();
      // 不手动设 content-type：multipart 的 boundary 必须由浏览器生成。
      form.append('file', blob, 'audio.wav');
      const res = await fetch(actionUrl(ep.url, 'asr'), { method: 'POST', headers: { ...ep.headers }, body: form, signal: opts.signal });
      const parsed = await readJson(res);
      if (!res.ok || !parsed.ok) return failOf(res.status, parsed);
      const j = parsed.json || {};
      return { ok: true, text: typeof j.text === 'string' ? j.text : '', durationMs: Number(j.duration_ms) || 0 };
    });
  } catch (e) { return failureFrom(e); }
}

/**
 * 语音合成。文本 → 平台 TTS → 音频 Blob。
 * 中文计费按汉字 2 字符计，与官方口径一致；超限在发请求之前就拦下（省一次计费）。
 * @param {string} text
 * @param {{ep?: object, caps?: object, signal?: AbortSignal, voiceId?: string, format?: string}} opts
 * @returns {Promise<{ok: true, blob: Blob, billedChars: number, type: string}|{ok: false, code: string, error: string}>}
 */
export async function tts(text, opts = {}) {
  if (opts.signal && opts.signal.aborted) return { ...ABORTED };
  try {
    const got = resolve('tts', opts.caps);
    if (got.disabled) return disabledResult(got.disabled);
    const lim = got.limits;
    const raw = typeof text === 'string' ? text : (text == null ? '' : String(text));
    // 纯空白与空串等价：都没有可朗读的文字，不值得发一次计费请求。
    if (!raw.trim()) return { ok: false, code: 'bad_request', error: '没有可朗读的文字' };
    const chars = billedChars(raw);
    if (!chars) return { ok: false, code: 'bad_request', error: '没有可朗读的文字' };
    if (chars > lim.maxChars) {
      return {
        ok: false, code: 'tts_text_too_long',
        error: `文字超过平台上限（${lim.maxChars} 计费字符，一个汉字按 2 计），请分段朗读`
      };
    }
    // 音色 / 格式不在两档时回落第一个合法值（调用方参数问题，不值得报错打断用户）。
    const voiceId = lim.voices.includes(opts.voiceId) ? opts.voiceId : lim.voices[0];
    const format = lim.formats.includes(opts.format) ? opts.format : lim.formats[0];
    return await withEndpoint(opts, async ep => {
      const res = await fetch(actionUrl(ep.url, 'tts'), {
        method: 'POST',
        headers: { ...ep.headers, 'content-type': 'application/json' },
        // filter_markdown 显式传 true：不依赖服务端缺省值的行为漂移。
        body: JSON.stringify({ text: raw, voice_id: voiceId, format, filter_markdown: true }),
        signal: opts.signal
      });
      const ct = String((res.headers && res.headers.get && res.headers.get('content-type')) || '');
      // 服务端其实返回了 JSON 错误（内容审核、额度等）
      if (ct.includes('json')) {
        if (!res.ok) return failOf(res.status, await readJson(res));
        const parsed = await readJson(res);
        return failOf(res.status, parsed);
      }
      if (!res.ok) return toolResultError(res.status, '');
      const blob = await res.blob();
      // 纵深防御：网关承诺「先收齐再写头」，这里再核一次字节数，截断一律按失败处理。
      const len = Number(res.headers.get('content-length'));
      if (Number.isFinite(len) && len >= 0 && blob.size !== len) {
        return { ok: false, code: 'tts_truncated', error: toolErrorText('tts_truncated') };
      }
      const billed = Number(res.headers.get('x-ai-billed-chars'));
      return { ok: true, blob, billedChars: Number.isFinite(billed) && billed > 0 ? billed : chars, type: ct || 'audio/wav' };
    });
  } catch (e) { return failureFrom(e); }
}

/**
 * 联网搜索。返回上游原样透传的 results 数组（不裁剪字段、不改写 url）。
 * @param {string} query
 * @param {{ep?: object, caps?: object, signal?: AbortSignal, count?: number, needContent?: boolean}} opts
 * @returns {Promise<{ok: true, results: object[]}|{ok: false, code: string, error: string}>}
 */
export async function search(query, opts = {}) {
  if (opts.signal && opts.signal.aborted) return { ...ABORTED };
  try {
    const got = resolve('search', opts.caps);
    if (got.disabled) return disabledResult(got.disabled);
    const lim = got.limits;
    const q = String(query == null ? '' : query).trim();
    // 按码点计长度，避免 emoji 被截断成半个代理对。
    const points = [...q].length;
    if (!points) return { ok: false, code: 'search_bad_query', error: '请输入要搜索的内容' };
    const asked = Number.isFinite(opts.count) ? Math.trunc(opts.count) : 10;
    const count = Math.max(1, Math.min(asked, lim.maxCount));
    const want = points > 128 ? [...q].slice(0, 128).join('') : q;
    return await withEndpoint(opts, async ep => {
      const res = await fetch(actionUrl(ep.url, 'search'), {
        method: 'POST',
        headers: { ...ep.headers, 'content-type': 'application/json' },
        body: JSON.stringify({ query: want, count, need_content: opts.needContent === true }),
        signal: opts.signal
      });
      const parsed = await readJson(res);
      if (!res.ok || !parsed.ok) return failOf(res.status, parsed);
      const j = parsed.json || {};
      if (!Array.isArray(j.results)) return { ok: false, code: 'upstream_bad_gateway', error: toolErrorText('upstream_bad_gateway') };
      // 空结果（results: []）是成功：官方口径里空结果不计费。
      return { ok: true, results: j.results };
    });
  } catch (e) { return failureFrom(e); }
}

/**
 * 网页抓取（Markdown 正文）。
 * @param {string} url
 * @param {{ep?: object, caps?: object, signal?: AbortSignal}} opts
 * @returns {Promise<{ok: true, title: string, content: string}|{ok: false, code: string, error: string}>}
 */
export async function fetchPage(url, opts = {}) {
  if (opts.signal && opts.signal.aborted) return { ...ABORTED };
  try {
    const raw = String(url == null ? '' : url).trim();
    const bad = () => ({ ok: false, code: 'fetch_bad_url', error: '只能抓取 http/https 地址' });
    if (!raw || raw.length > 8192) return bad();
    let parsedUrl;
    try { parsedUrl = new URL(raw); } catch (e) { return bad(); }
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') return bad();
    if (parsedUrl.username || parsedUrl.password) return bad();

    const got = resolve('fetch', opts.caps);
    if (got.disabled) return disabledResult(got.disabled);
    return await withEndpoint(opts, async ep => {
      const res = await fetch(actionUrl(ep.url, 'fetch'), {
        method: 'POST',
        headers: { ...ep.headers, 'content-type': 'application/json' },
        body: JSON.stringify({ url: raw }),
        signal: opts.signal
      });
      const parsed = await readJson(res);
      if (!res.ok || !parsed.ok) return failOf(res.status, parsed);
      const j = parsed.json || {};
      if (typeof j.content !== 'string') {
        return { ok: false, code: 'upstream_bad_gateway', error: toolErrorText('upstream_bad_gateway') };
      }
      return { ok: true, title: typeof j.title === 'string' ? j.title : '', content: j.content };
    });
  } catch (e) { return failureFrom(e); }
}

/**
 * 文件识别（OCR）。PDF / Office / 图片 → 逐页文本。
 * 关键：上游「开始识别即 200」，失败时正文是 error 对象 —— 必须显式判错，不能当成功。
 * @param {{size: number, name?: string, type?: string}} file
 * @param {{ep?: object, caps?: object, signal?: AbortSignal, purpose?: string}} opts
 * @returns {Promise<{ok: true, pages: object[], text: string, kind: string, pageCount: number}|{ok: false, code: string, error: string}>}
 */
export async function ocr(file, opts = {}) {
  if (opts.signal && opts.signal.aborted) return { ...ABORTED };
  try {
    const got = resolve('ocr', opts.caps);
    if (got.disabled) return disabledResult(got.disabled);
    const lim = got.limits;
    if (!file || typeof file.size !== 'number' || !file.size) {
      return { ok: false, code: 'ocr_bad_input', error: toolErrorText('ocr_bad_input', '文件类型不支持') };
    }
    if (file.size > lim.maxBytes) {
      return { ok: false, code: 'too_large', error: `文件超过平台上限（${mib(Math.round(lim.maxBytes / 1048576))}）` };
    }
    const purpose = lim.purposes.includes(opts.purpose) ? opts.purpose : lim.purposes[0];
    return await withEndpoint(opts, async ep => {
      const form = new FormData();
      form.append('file', file, String(file.name || 'file').replace(/^.*[\\/]/, '').slice(0, 100) || 'file');
      form.append('purpose', purpose);
      const res = await fetch(actionUrl(ep.url, 'ocr'), { method: 'POST', headers: { ...ep.headers }, body: form, signal: opts.signal });
      const parsed = await readJson(res);
      if (!res.ok) return failOf(res.status, parsed);
      if (!parsed.ok) return { ok: false, code: 'upstream_bad_gateway', error: toolErrorText('upstream_bad_gateway') };
      const j = parsed.json || {};
      // 上游 200 但正文是 error：必须显式判错，绝不把 j 当成功文本返回。
      if (j.error) {
        return { ok: false, code: 'ocr_failed', error: `文字识别失败：${clip(j.error)}` };
      }
      if (!Array.isArray(j.pages)) return { ok: false, code: 'upstream_bad_gateway', error: toolErrorText('upstream_bad_gateway') };
      const pages = j.pages;
      // 全页空文本仍算成功（空白页是合法结果）。
      const text = pages.map(p => (p && typeof p.text === 'string' ? p.text : '')).join('\n').trim();
      return {
        ok: true, pages, text,
        kind: typeof j.object === 'string' ? j.object : '',
        pageCount: Number(j.page_count) > 0 ? Number(j.page_count) : pages.length
      };
    });
  } catch (e) { return failureFrom(e); }
}

/** 供调用方在错误提示里区分「未开放」与「上游故障」时使用（与 TOOL_REASON 同源）。 */
export const toolDisabledReason = action => TOOL_REASON[action] || TOOL_DISABLED_REASON;

/** 五个动作名（与网关 ?action= 取值一致），便于 UI 遍历渲染。 */
export const ACTIONS = TOOL_ACTIONS;
