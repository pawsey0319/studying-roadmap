// 平台模型代理的纯函数（云函数和单元测试共用，不依赖任何 npm 包）
export const FEATS = ['agent', 'digest', 'summary', 'translate', 'tree', 'import', 'onboard', 'test', 'other', 'asr', 'tts', 'search', 'fetch', 'ocr'];
export const LIGHT = ['summary', 'translate'];   // 自动总结和翻译：单独的每日次数，不占主额度
export const bearer = h => { const m = /^Bearer\s+(\S+)$/i.exec(String(h || '').trim()); return m ? m[1] : ''; };
const int = (v, d) => { const n = parseInt(v, 10); return Number.isFinite(n) && n >= 0 ? n : d; };

// 这个用户的额度：有未过期的订阅记录用订阅额度，否则用免费额度。数值来自云函数环境变量，记录里单独写了的优先
export function limitsFor(ent, env, now = Date.now()) {
  const light = int(env.AI_LIGHT_DAY, 60);
  const sub = !!(ent && ent.plan === 'sub' && (!ent.until || Date.parse(ent.until) > now));
  if (sub) return { plan: 'sub', day: int(ent.day_limit, int(env.AI_SUB_DAY, 200)), month: int(ent.month_limit, int(env.AI_SUB_MONTH, 4000)), light };
  // 免费套餐也支持 ai_entitlements 里单独写上限（邀请制/内测用）；过期订阅记录不再沿用，按免费默认值
  const free = ent && ent.plan === 'free' ? ent : null;
  return { plan: 'free', day: int(free && free.day_limit, int(env.AI_FREE_DAY, 30)), month: int(free && free.month_limit, int(env.AI_FREE_MONTH, 300)), light };
}

// 图片预算与前端一致；请求体另加 base64 开销，正文仍独立限制为 20 万字符。
export const IMAGE_LIMITS = { perImage: 2 * 1024 * 1024, count: 4, total: 6 * 1024 * 1024 };
export const VISION_BODY_BYTES = 4 * Math.ceil(IMAGE_LIMITS.total / 3) + 200000 * 6 + 65536;
const keysOnly = (o, keys) => o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).every(k => keys.includes(k));
function imageBytes(url) {
  if (typeof url !== 'string') return 0;
  const m = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/.exec(url);
  if (!m || m[2].length % 4 || m[2].length > 4 * Math.ceil(IMAGE_LIMITS.perImage / 3)) return 0;
  const bytes = Buffer.from(m[2], 'base64');
  // Buffer 解码本身很宽松；回编码比对同时拒绝错误 padding、非零 pad bits 等非规范形式。
  if (!bytes.length || bytes.length > IMAGE_LIMITS.perImage || bytes.toString('base64') !== m[2]) return 0;
  const starts = hex => bytes.subarray(0, hex.length / 2).equals(Buffer.from(hex, 'hex'));
  const ascii = (a, b) => bytes.toString('latin1', a, b);
  const valid = m[1] === 'png' ? bytes.length >= 24 && starts('89504e470d0a1a0a') && bytes.readUInt32BE(8) === 13 && ascii(12, 16) === 'IHDR' && bytes.readUInt32BE(16) > 0 && bytes.readUInt32BE(20) > 0
    : m[1] === 'jpeg' ? bytes.length >= 4 && starts('ffd8ff') && bytes.subarray(-2).equals(Buffer.from('ffd9', 'hex'))
    : m[1] === 'gif' ? bytes.length >= 13 && ['GIF87a', 'GIF89a'].includes(ascii(0, 6)) && bytes.readUInt16LE(6) > 0 && bytes.readUInt16LE(8) > 0
    : bytes.length >= 20 && ascii(0, 4) === 'RIFF' && bytes.readUInt32LE(4) === bytes.length - 8 && ascii(8, 12) === 'WEBP' && ['VP8 ', 'VP8L', 'VP8X'].includes(ascii(12, 16));
  return valid ? bytes.length : 0;
}
const textLength = m => typeof m.content === 'string' ? m.content.length : m.content.reduce((n, p) => n + (p.type === 'text' ? p.text.length : 0), 0);

// 检查全部内容后才返回；禁止过滤掉不支持的附件后继续回答。visionModels 必须由服务端配置。
export function cleanBody(b, models, { maxChars = 200000, maxTokens = 4000, visionModels = [] } = {}) {
  if (!b || typeof b !== 'object') return { ok: false, status: 400, error: '请求格式不对' };
  const list = Array.isArray(models) ? models : [];
  const model = list.includes(b.model) ? b.model : list[0];
  const vision = Array.isArray(visionModels) && visionModels.includes(model);
  const reject = error => ({ ok: false, status: 400, error });
  const messages = []; let images = 0, bytes = 0;
  for (const m of Array.isArray(b.messages) ? b.messages : []) {
    if (!m) continue;
    if (typeof m.content === 'string') {
      if (['system', 'user', 'assistant'].includes(m.role) && m.content.trim()) messages.push(m);
      continue;
    }
    if (!vision) return reject('平台模型目前仅支持纯文本消息，不支持音频、图片等多模态内容；请改用支持该能力的独立接口或已配置的视觉模型');
    if (m.role !== 'user' || !Array.isArray(m.content) || !m.content.length) return reject('仅支持 user 消息中的 text/image_url 内容数组，不支持音频或其他内容');
    for (const p of m.content) {
      if (p?.type === 'text' && keysOnly(p, ['type', 'text']) && typeof p.text === 'string') continue;
      if (p?.type !== 'image_url' || !keysOnly(p, ['type', 'image_url']) || !keysOnly(p.image_url, ['url', 'detail']) || (p.image_url.detail != null && !['auto', 'low', 'high'].includes(p.image_url.detail)))
        return reject('不支持的内容块：仅允许 text 与内联 image_url，不支持音频或未知字段');
      const size = imageBytes(p.image_url.url);
      if (!size) return reject('图片须为有效的内联 PNG/JPEG/WebP/GIF base64，禁止远程 URL，且每张不得超过 2MiB');
      images++; bytes += size;
      if (images > IMAGE_LIMITS.count || bytes > IMAGE_LIMITS.total) return { ok: false, status: 413, error: '图片最多 4 张，总大小不得超过 6MiB' };
    }
    messages.push({ role: m.role, content: m.content });
  }
  if (!messages.length) return reject('没有消息内容');
  // 只计字符串及 text 块正文，不把 base64、JSON 转义和角色字段算进文字预算。
  if (messages.reduce((n, m) => n + textLength(m), 0) > maxChars) return { ok: false, status: 413, error: '内容太长，请缩短后再试' };
  const t = Number(b.temperature);
  const cap = Math.max(int(maxTokens, 4000), 1);
  return { ok: true, model, messages, max_tokens: Math.min(Math.max(int(b.max_tokens, 2048), 1), cap),
    temperature: b.temperature != null && Number.isFinite(t) ? Math.min(Math.max(t, 0), 1.5) : 0.4, feat: FEATS.includes(b.feat) ? b.feat : 'other' };
}

// 从流式返回里读出 token 用量和正文（OpenAI 兼容格式 / Anthropic 格式）
function events(text) {
  const out = [];
  for (const line of String(text).split('\n')) {
    const s = line.trim(); if (!s.startsWith('data:')) continue;
    const d = s.slice(5).trim(); if (!d || d === '[DONE]') continue;
    try { const j = JSON.parse(d); if (j && typeof j === 'object') out.push(j); } catch (e) { /* 不完整的一行，跳过 */ }
  }
  return out;
}
export function usageFromSSE(text, fmt = 'openai') {
  let u = { in: 0, out: 0 };
  for (const j of events(text)) {
    if (fmt === 'anthropic') {
      if (j.type === 'message_start' && j.message && j.message.usage) u.in = j.message.usage.input_tokens || u.in;
      if (j.type === 'message_delta' && j.usage) u.out = j.usage.output_tokens || u.out;
    } else if (j.usage) u = { in: j.usage.prompt_tokens || u.in, out: j.usage.completion_tokens || u.out };
  }
  return u;
}
export function textFromSSE(text, fmt = 'openai') {
  let out = '';
  for (const j of events(text)) {
    if (fmt === 'anthropic') { if (j.type === 'content_block_delta' && j.delta && j.delta.text) out += j.delta.text; }
    else { const c = (j.choices || [])[0]; if (c && c.delta && typeof c.delta.content === 'string') out += c.delta.content; }
  }
  return out;
}
// 服务商没返回用量时按字数粗估（中文约 1.5 字 / token），和网页里的估算一致
export const estimate = (messages, outText) => ({ in: Math.ceil(messages.reduce((a, m) => a + textLength(m), 0) / 1.5), out: Math.ceil(String(outText || '').length / 1.5) });
// 成本：价格单位是“元 / 百万 token”，结果单位是“微元”（百万分之一元），存成整数
export const costMicro = (u, pin, pout) => Math.round(u.in * (+pin || 0) + u.out * (+pout || 0));
// 允许的来源：逗号分隔的完整来源（协议 + 域名），不支持通配符
export function allowOrigin(origin, list) { const L = String(list || '').split(',').map(s => s.trim()).filter(Boolean); return origin && L.includes(origin) ? origin : ''; }
// 额度用完时给用户看的话
export function quotaMessage(q, lim, feat) {
  if (LIGHT.includes(feat)) return `今天的自动总结和翻译次数（${lim.light} 次）用完了，明天再来；也可以在设置里换成自己的 Key。`;
  const name = lim.plan === 'sub' ? '订阅额度' : '免费额度';
  return q.day >= lim.day ? `今天的 ${lim.day} 次${name}用完了，明天再来；也可以在设置里换成自己的 Key。` : `本月的 ${lim.month} 次${name}用完了；可以在设置里换成自己的 Key。`;
}

// ---------------------------------------------------------------------------
// v3.4 R14：多能力网关（ASR / TTS / OCR / Search / Fetch）的纯函数。
// 全部无 IO、不直读 process.env（env 由调用方显式传入），可毫秒级单测。
// ---------------------------------------------------------------------------

export const TOOL_ACTIONS = ['asr', 'tts', 'search', 'fetch', 'ocr'];
export const ASR_RATES = [8000, 16000, 22050, 24000, 32000, 44100, 48000];
export const TTS_VOICES = ['stella', 'tide'];
export const TTS_FORMATS = ['wav', 'pcm'];
export const OCR_PURPOSES = ['text_recognition', 'rich_layout_recognition'];

// 环境变量夹取：非法 → 默认值；越界 → 夹到区间。永不抛错。
export function envInt(v, d, lo, hi) {
  const n = parseInt(v, 10);
  const base = Number.isFinite(n) ? n : d;
  const a = Number.isFinite(lo) ? lo : Number.NEGATIVE_INFINITY;
  const b = Number.isFinite(hi) ? hi : Number.POSITIVE_INFINITY;
  return Math.min(Math.max(base, a), b);
}

// AI_TOOLS：逗号列表，大小写不敏感，允许 all；空串 = 五项全关（fail-closed）
export function toolsEnabled(env) {
  const raw = String((env && env.AI_TOOLS) || '').trim().toLowerCase();
  if (!raw) return [];
  const out = [];
  for (const x of raw.split(',').map(s => s.trim()).filter(Boolean)) {
    if (x === 'all') { for (const a of TOOL_ACTIONS) if (!out.includes(a)) out.push(a); continue; }
    if (TOOL_ACTIONS.includes(x) && !out.includes(x)) out.push(x);
  }
  return out;
}

// 上游工具基址：AI_TOOLS_BASE 优先（非法时回落），否则由 AI_BASE 派生 /tools
export function toolsBase(env) {
  const own = String((env && env.AI_TOOLS_BASE) || '').trim().replace(/\/+$/, '');
  if (/^https?:\/\/\S+$/i.test(own)) return own;
  const base = String((env && env.AI_BASE) || '').trim().replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
  return base ? base + '/tools' : '';
}

// AI_TOOL_PRICES 里的单项单价：解析失败、缺项、非数字、负数一律 0
export function toolPrice(env, name) {
  try {
    const j = JSON.parse(String((env && env.AI_TOOL_PRICES) || '{}'));
    const v = j && typeof j === 'object' && !Array.isArray(j) ? j[name] : undefined;
    return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0;
  } catch (e) { return 0; }
}

// 计费字符：汉字（含扩展 A、兼容区）按 2 计，其余码点按 1 计
export function billedChars(text) {
  const s = String(text == null ? '' : text);
  let n = 0;
  for (const ch of s) n += /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/u.test(ch) ? 2 : 1;
  return n;
}

// 成本换算：结果单位是「微元」（百万分之一元），与 chat 的 costMicro 同一口径
export const asrCostMicro = (seconds, pricePerHour) => Math.round((+seconds || 0) * (+pricePerHour || 0) * 1e6 / 3600);
export const ttsCostMicro = (chars, pricePer10k) => Math.round((+chars || 0) * (+pricePer10k || 0) * 1e6 / 10000);
export const countCostMicro = pricePer1k => Math.round((+pricePer1k || 0) * 1e6 / 1000);
export const pageCostMicro = (pages, pricePer1k) => Math.round((+pages || 0) * (+pricePer1k || 0) * 1e6 / 1000);

export const toolError = (status, code, error) => ({ ok: false, status, code, error });

// 上游错误映射（只对工具分支生效；chat 分支仍保持「非 2xx → 502」）
// status=0 表示网络失败 / DNS / 连接被拒（没有 HTTP 状态码）
export function mapUpstream(status, text, action) {
  const t = String(text == null ? '' : text), brief = t.slice(0, 300);
  if (status === 0) return toolError(502, 'upstream_unreachable', '连不上模型服务，稍后再试');
  if (status === 400) {
    if (/Content Exists Risk/i.test(t)) return toolError(400, 'tts_content_risk', '这段文字没有通过内容审核，换一种说法再试');
    return toolError(400, 'upstream_bad_request', `模型服务不接受这个请求：${brief}`);
  }
  // 上游鉴权/额度/端点权限问题是我们自己的配置问题，不能让前端提示用户改输入
  if (status === 401 || status === 402) return toolError(502, 'upstream_bad_request', '模型服务鉴权或额度有问题，需要管理员处理');
  if (status === 403) return action === 'fetch'
    ? toolError(422, 'fetch_forbidden', '这个地址被安全策略拦截，换一个来源')
    : toolError(502, 'upstream_bad_request', '模型服务鉴权或额度有问题，需要管理员处理');
  if (status === 404) return action === 'fetch'
    ? toolError(422, 'fetch_no_content', '这个地址没有取到可读正文')
    : toolError(502, 'upstream_bad_gateway', `模型服务返回 404：${brief}`);
  if (status === 408) return toolError(504, 'asr_upload_timeout', '音频上传超时，请缩短录音或换网络后重试');
  if (status === 413) return toolError(413, 'too_large', '文件超过平台上限（8 MiB）');
  if (status === 429) return toolError(429, 'upstream_rate_limited', '模型服务限流，稍后再试');
  if (status === 503 || status === 504) return toolError(503, 'upstream_unavailable', '模型服务暂时不可用，稍后再试');
  return toolError(502, 'upstream_bad_gateway', `模型服务返回 ${status}：${brief}`);
}

// 零依赖 multipart 解析：全程在 Buffer 上切片，绝不对整段做 toString（WAV/PDF 会被破坏）
export function parseMultipart(buf, contentType) {
  const bad = { ok: false, error: '请求格式不对' };
  if (!Buffer.isBuffer(buf)) return bad;
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(String(contentType || ''));
  const boundary = m ? String(m[1] || m[2] || '').trim() : '';
  if (!boundary) return bad;
  const delim = Buffer.from('\r\n--' + boundary);
  // 首段之前补一个 CRLF，让「正文开头就是 --boundary」也命中同一个分隔符
  const body = Buffer.concat([Buffer.from('\r\n'), buf]);
  const parts = [];
  let at = body.indexOf(delim);
  if (at < 0) return bad;
  while (at >= 0) {
    let start = at + delim.length;
    if (body[start] === 0x2d && body[start + 1] === 0x2d) break;   // 收尾的 --boundary--
    if (body[start] === 0x0d && body[start + 1] === 0x0a) start += 2;
    const next = body.indexOf(delim, start);
    if (next < 0) return bad;
    parts.push(body.subarray(start, next));
    if (parts.length > 8) return bad;                              // 防 multipart 炸弹
    at = next;
  }
  const files = [], fields = {};
  for (const p of parts) {
    const sep = p.indexOf('\r\n\r\n');
    if (sep < 0) continue;
    const head = p.toString('utf8', 0, sep), data = p.subarray(sep + 4);
    const nm = /name="([^"]*)"/i.exec(head), fn = /filename="([^"]*)"/i.exec(head), tp = /content-type:\s*([^\r\n]+)/i.exec(head);
    const name = nm ? nm[1] : '';
    if (fn) {
      // 只认 file 段；多个 file 段向上层报错，避免「传了 A 却用了 B」
      if (name === 'file') files.push({ name, filename: String(fn[1]).replace(/^.*[\\/]/, '').slice(0, 100), type: tp ? tp[1].trim() : '', data });
    } else if (name) fields[name] = data.toString('utf8');
  }
  if (files.length > 1) return bad;
  return { ok: true, files, fields };
}

// 音频头判定：只接受 16-bit PCM WAV 或 Ogg Opus，采样率必须在白名单里
export function audioMeta(buf) {
  const bad = { ok: false, error: '只支持 16-bit PCM WAV 或 Ogg Opus' };
  if (!Buffer.isBuffer(buf) || buf.length < 12) return bad;
  const ascii = (a, b) => buf.toString('latin1', a, Math.min(b, buf.length));
  if (ascii(0, 4) === 'OggS') {
    if (buf.toString('latin1', 0, Math.min(64, buf.length)).indexOf('OpusHead') < 0) return bad;
    return { ok: true, kind: 'ogg', sampleRate: 0, channels: 0, seconds: null };
  }
  if (ascii(0, 4) !== 'RIFF' || ascii(8, 12) !== 'WAVE') return bad;
  let i = 12, fmt = null, dataBytes = null;
  while (i + 8 <= buf.length) {
    const id = ascii(i, i + 4), size = buf.readUInt32LE(i + 4), body = i + 8;
    if (id === 'fmt ' && body + 16 <= buf.length) {
      fmt = { tag: buf.readUInt16LE(body), channels: buf.readUInt16LE(body + 2), sampleRate: buf.readUInt32LE(body + 4), bits: buf.readUInt16LE(body + 14) };
    } else if (id === 'data') {
      dataBytes = Math.min(size, buf.length - body);
      break;
    }
    i = body + size + (size % 2);
    if (i <= body) break;
  }
  if (!fmt || dataBytes == null) return bad;
  if (fmt.tag !== 1 || fmt.bits !== 16) return bad;
  if (!ASR_RATES.includes(fmt.sampleRate) || ![1, 2].includes(fmt.channels)) return bad;
  return { ok: true, kind: 'wav', sampleRate: fmt.sampleRate, channels: fmt.channels, seconds: dataBytes / (fmt.sampleRate * fmt.channels * 2) };
}

// OCR 支持的文档类型（按魔数短路，顺序即优先级）
export function docKind(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4) return '';
  const ascii = (a, b) => buf.toString('latin1', a, Math.min(b, buf.length));
  if (ascii(0, 5) === '%PDF-') return 'pdf';
  if (buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) {
    const s = buf.toString('latin1');
    if (s.includes('word/')) return 'docx';
    if (s.includes('ppt/')) return 'pptx';
    return '';
  }
  if (buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0) return 'ole';
  if (buf[0] === 0x89 && ascii(1, 4) === 'PNG') return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'webp';
  if (ascii(0, 4) === 'GIF8') return 'gif';
  if (ascii(0, 2) === 'BM') return 'bmp';
  if (ascii(0, 4) === 'II*\u0000' || ascii(0, 4) === 'MM\u0000*') return 'tiff';
  return '';
}

// TTS 入参清洗：只出站四个白名单字段，出站 JSON 另卡 64 KiB
export function cleanTts(b, { maxChars = 10000 } = {}) {
  const src = b && typeof b === 'object' && !Array.isArray(b) ? b : {};
  if (typeof src.text !== 'string') return toolError(400, 'bad_request', '请求格式不对');
  const chars = billedChars(src.text);
  if (!chars) return toolError(400, 'bad_request', '没有要合成的文字');
  const cap = envInt(maxChars, 10000, 1, 10000);
  if (chars > cap) return toolError(413, 'tts_text_too_long', `这段文字太长了（${chars} 个计费字符，上限 ${cap}），请分段合成`);
  const voice = src.voice_id == null || src.voice_id === '' ? 'stella' : src.voice_id;
  if (!TTS_VOICES.includes(voice)) return toolError(400, 'tts_bad_format', `音色只能是 ${TTS_VOICES.join(' / ')}`);
  const format = src.format == null || src.format === '' ? 'wav' : src.format;
  if (!TTS_FORMATS.includes(format)) return toolError(400, 'tts_bad_format', `音频格式只能是 ${TTS_FORMATS.join(' / ')}`);
  const filter = src.filter_markdown == null ? true : src.filter_markdown;
  if (typeof filter !== 'boolean') return toolError(400, 'bad_request', 'filter_markdown 只能是 true 或 false');
  const out = { text: src.text, voice_id: voice, format, filter_markdown: filter };
  if (Buffer.byteLength(JSON.stringify(out), 'utf8') > 65536) return toolError(413, 'tts_text_too_long', '这段文字太长了，请分段合成');
  return { ok: true, chars, format, out };
}

// Search 入参清洗：query 严格校验，count 夹取不报错，只出站白名单字段
export function cleanSearch(b, { maxCount = 50 } = {}) {
  const src = b && typeof b === 'object' && !Array.isArray(b) ? b : {};
  if (typeof src.query !== 'string') return toolError(400, 'search_bad_query', '请提供要搜索的内容');
  const len = [...src.query].length;
  if (len < 1 || len > 128) return toolError(400, 'search_bad_query', '搜索内容要在 1–128 个字符之间');
  const cap = envInt(maxCount, 50, 1, 50);
  let count = parseInt(src.count, 10);
  if (!Number.isFinite(count)) count = 10;
  count = Math.min(Math.max(count, 1), cap);
  const out = { query: src.query, count };
  for (const k of ['ori_question', 'localization']) {
    const v = src[k];
    if (v == null) continue;
    if (typeof v !== 'string' && typeof v !== 'boolean') return toolError(400, 'bad_request', '请求格式不对');
    out[k] = v;
  }
  if (src.need_content != null) {
    if (typeof src.need_content !== 'boolean') return toolError(400, 'bad_request', 'need_content 只能是 true 或 false');
    out.need_content = src.need_content;
  } else out.need_content = false;
  return { ok: true, count, out };
}

// Fetch 入参清洗：只做官方明示的三条约束，不加自定义域名黑名单
export function cleanFetchUrl(raw) {
  if (typeof raw !== 'string') return toolError(400, 'fetch_bad_url', '请提供要读取的网址');
  const u = raw.trim();
  if (!u || u.length > 8192) return toolError(400, 'fetch_bad_url', '网址不合法');
  let p;
  try { p = new URL(u); } catch (e) { return toolError(400, 'fetch_bad_url', '网址不合法'); }
  if (p.protocol !== 'http:' && p.protocol !== 'https:') return toolError(400, 'fetch_bad_url', '只支持 http 或 https 网址');
  if (p.username || p.password) return toolError(400, 'fetch_bad_url', '网址里不能带账号密码');
  return { ok: true, url: u };
}

// OCR 入参清洗：类型来自 docKind 的魔数判定，purpose 只有两档
export function cleanOcr(struct) {
  const s = struct && typeof struct === 'object' ? struct : {};
  const kind = typeof s.kind === 'string' ? s.kind : '';
  if (!kind) return toolError(400, 'ocr_bad_input', '只支持 PDF、Word、PPT、PNG、JPEG、WebP、GIF、BMP、TIFF');
  const purpose = s.purpose == null || s.purpose === '' ? 'text_recognition' : s.purpose;
  if (!OCR_PURPOSES.includes(purpose)) return toolError(400, 'ocr_bad_input', `识别模式只能是 ${OCR_PURPOSES.join(' / ')}`);
  return { ok: true, kind, purpose };
}
