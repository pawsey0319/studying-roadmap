// 平台模型代理（腾讯云开发 HTTP 云函数，Node 20，不依赖任何 npm 包）。部署和环境变量见同目录 README.md。
// 流程：校验登录 → 查额度并记一次 → 转发给模型服务 → 原样流式返回 → 结束后补记 token 用量和成本。
// 模型 Key、数据库服务端 Key、调用口令都只在云函数环境变量里，不进网页、不进仓库。
//
// v3.4 R14：同一个入口按 action 分派到 chat（缺省，逐字保持不变）与 asr / tts / search / fetch / ocr 五类工具能力。
// 分派依据：查询串 ?action= 优先，其次 JSON 体的 action 字段；都没有 ≡ chat（现网 providers.js 的调用形态）。
// AI_TOOLS 默认空 = 五项全关（fail-closed）：本轮没有凭据验证 AI_KEY 是否具备 /v1/tools/* 端点权限，
// 默认声明可用就是对前端说假话。管理员验证后填 AI_TOOLS=asr,tts,search,fetch,ocr 才会在 GET 里出现 tools 字段。
import http from 'node:http';
import crypto from 'node:crypto';
import {
  bearer, limitsFor, cleanBody, usageFromSSE, textFromSSE, estimate, costMicro, allowOrigin, quotaMessage, VISION_BODY_BYTES,
  envInt, toolsEnabled, toolsBase, toolPrice, billedChars, asrCostMicro, ttsCostMicro, countCostMicro, pageCostMicro,
  parseMultipart, audioMeta, docKind, cleanTts, cleanSearch, cleanFetchUrl, cleanOcr, toolError, mapUpstream,
  TTS_VOICES, TTS_FORMATS, OCR_PURPOSES,
} from './lib.mjs';

const env = (k, d = '') => String(process.env[k] ?? d).trim();
const GW = () => `https://${env('CB_ENV')}.api.tcloudbasegateway.com`;
const MODELS = () => env('AI_MODELS').split(',').map(s => s.trim()).filter(Boolean);
const FMT = () => (env('AI_FORMAT') === 'anthropic' ? 'anthropic' : 'openai');
// 显式能力白名单，默认无；只公布实际可选择且使用 OpenAI 协议的模型。
const VISION_MODELS = () => FMT() === 'openai' ? [...new Set(env('AI_VISION_MODELS').split(',').map(s => s.trim()).filter(s => s && MODELS().includes(s)))] : [];
const price = m => { try { const p = JSON.parse(env('AI_PRICES', '{}'))[m]; return Array.isArray(p) ? p : [0, 0]; } catch (e) { return [0, 0]; } };
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex').slice(0, 16);
const MiB = n => n * 1048576;

// 跨域：AI_ALLOW_ORIGIN 为空时不处理（交给云开发网关的“安全来源”）；填了就只允许列出的来源
function cors(req) {
  const list = env('AI_ALLOW_ORIGIN'), origin = req.headers.origin || '';
  if (!list) return { ok: true, h: {} };
  const o = allowOrigin(origin, list);
  if (origin && !o) return { ok: false, h: {} };
  return { ok: true, h: o ? { 'access-control-allow-origin': o, vary: 'Origin', 'access-control-allow-headers': 'authorization, content-type, x-user-token, x-device-id',
    'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-expose-headers': 'x-ai-format, x-ai-plan, x-ai-tool, x-ai-billed-chars', 'access-control-max-age': '600' } : {} };
}
function json(res, h, status, data) { res.writeHead(status, { ...h, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(data)); }
// 工具分支的所有响应都带 x-ai-tool，便于前端与日志归因；错误也一样。
function jsonTool(res, h, status, action, data, extra) {
  const isTool = !!action && action !== 'chat';
  res.writeHead(status, { ...h, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...(isTool ? { 'x-ai-tool': action } : {}), ...(extra || {}) });
  res.end(JSON.stringify(data));
}

// 数据库函数：用服务端 API Key 调 PostgREST 的 /rpc，每次带上调用口令（数据库里核对）
async function rpc(name, args) {
  const r = await fetch(`${GW()}/v1/rdb/rest/rpc/${name}`, { method: 'POST',
    headers: { authorization: 'Bearer ' + env('CB_SERVICE_KEY'), 'content-type': 'application/json' }, body: JSON.stringify({ p_secret: env('AI_DB_SECRET'), ...args }) });
  const t = await r.text();
  if (!r.ok) throw new Error(`数据库返回 ${r.status}：${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : null;
}

// 登录校验：拿用户的 access_token 问云开发“我是谁”；同一个令牌 5 分钟内不重复问
const SEEN = new Map();
async function whoami(token) {
  const k = sha(token), hit = SEEN.get(k);
  if (hit && hit.exp > Date.now()) return hit.u;
  const r = await fetch(`${GW()}/auth/v1/user/me?client_id=${encodeURIComponent(env('CB_ENV'))}`, { headers: { authorization: 'Bearer ' + token } });
  if (!r.ok) return null;
  const j = await r.json().catch(() => ({}));
  const id = String(j.sub || j.user_id || '');
  if (!id) return null;
  const u = { id, real: !!(j.email || j.phone_number) };
  if (SEEN.size > 5000) SEEN.clear();
  SEEN.set(k, { u, exp: Date.now() + 300e3 });
  return u;
}

// 字节上限只防超大请求；真正的 20 万字限制在 cleanBody 里按字符判断（中文一个字 3 字节）
// readRaw 返回 Buffer 而不是字符串：ASR/OCR 传的是 WAV/PDF/图片，经 utf8 解码会被 U+FFFD 破坏正文。
function readRaw(req, max = 1000000) {
  return new Promise((resolve, reject) => {
    let n = 0, tooLarge = false; const parts = [];
    req.on('data', c => {
      n += c.length;
      if (tooLarge) return; // 丢弃后续字节但不销毁 socket，确保客户端收到明确 413 而不是 ECONNRESET。
      if (n > max) {
        tooLarge = true; parts.length = 0;
        reject(Object.assign(new Error('内容太长，请缩短后再试'), { status: 413 }));
      } else parts.push(c);
    });
    req.on('end', () => { if (!tooLarge) resolve(Buffer.concat(parts)); });
    req.on('error', reject);
    req.on('aborted', () => reject(new Error('请求已中止')));
  });
}

// 动作级读体上限：multipart 的 ASR/OCR 用各自上限 + 64 KiB 边界开销，chat 与今天完全一致。
function bodyCap(action) {
  if (action === 'asr') return envInt(process.env.AI_ASR_MAX_BYTES, 8388608, 1048576, 8388608) + 65536;
  if (action === 'ocr') return envInt(process.env.AI_OCR_MAX_BYTES, 20971520, 1048576, 104857600) + 65536;
  if (action === 'tts') return 262144;
  if (action === 'search' || action === 'fetch') return 65536;
  return VISION_MODELS().length ? VISION_BODY_BYTES : 1000000;
}

// 上游响应必须先收齐再写响应头（TTS 尤其：写出去就无法把截断判成失败）。
// 不能用 up.arrayBuffer()：它没有上限，异常上游可以在我们检查之前打爆 256 MB 堆。
async function readCapped(up, maxBytes, ctl) {
  if (!up.body) return { ok: false, code: 'upstream_bad_gateway', bytes: 0 };
  const reader = up.body.getReader();
  const parts = []; let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > maxBytes) { await reader.cancel().catch(() => {}); ctl.abort(); return { ok: false, over: true, bytes: total }; }
      parts.push(value);
    }
  } catch (e) { return { ok: false, code: 'upstream_bad_gateway', bytes: total }; }
  return { ok: true, buf: Buffer.concat(parts, total) };
}

// 每次调用现算，不能提成模块常量：常量会在 import 时把 AI_TTS_MAX_BYTES 固化，测试逐例改环境变量就读不到新值。
const toolMaxResponse = e => ({
  asr: MiB(4), search: MiB(4), fetch: MiB(4), ocr: MiB(4),
  tts: envInt(e.AI_TTS_MAX_BYTES, MiB(24), MiB(1), MiB(64)),
});

// GET 的能力声明：只列 AI_TOOLS 里启用的项，数值是夹取后实际生效的上限（不是环境变量原文）。
function toolCaps(list, e) {
  const caps = {};
  for (const a of list) {
    if (a === 'asr') caps.asr = { ok: true, maxSeconds: envInt(e.AI_ASR_MAX_SECONDS, 120, 1, 120), maxBytes: envInt(e.AI_ASR_MAX_BYTES, 8388608, 1048576, 8388608), formats: ['wav', 'ogg'] };
    else if (a === 'tts') caps.tts = { ok: true, maxChars: envInt(e.AI_TTS_MAX_CHARS, 10000, 1, 10000), maxBytes: envInt(e.AI_TTS_MAX_BYTES, MiB(24), MiB(1), MiB(64)), voices: [...TTS_VOICES], formats: [...TTS_FORMATS] };
    else if (a === 'search') caps.search = { ok: true, maxCount: envInt(e.AI_SEARCH_MAX_COUNT, 50, 1, 50) };
    else if (a === 'fetch') caps.fetch = { ok: true };
    else if (a === 'ocr') caps.ocr = { ok: true, maxPages: envInt(e.AI_OCR_MAX_PAGES, 1000, 1, 1000), maxBytes: envInt(e.AI_OCR_MAX_BYTES, 20971520, 1048576, 104857600), purposes: [...OCR_PURPOSES] };
  }
  return caps;
}

const refund = (u, feat) => rpc('ai_record', { p_user: u.id, p_feat: feat, p_in: 0, p_out: 0, p_cost: 0, p_refund: true }).catch(() => {});

export async function handle(req, res) {
  const c = cors(req), h = c.h;
  if (!c.ok) return json(res, {}, 403, { error: '这个来源不允许调用', code: 'cors_denied' });
  if (req.method === 'OPTIONS') { res.writeHead(204, h); res.end(); return; }
  if (!env('CB_ENV') || !env('CB_SERVICE_KEY') || !env('AI_DB_SECRET') || !env('AI_BASE') || !env('AI_KEY') || !MODELS().length)
    return json(res, h, 503, { error: '平台模型还没有配置好，请先在设置里换成自己的服务商', code: 'not_configured' });
  const token = String(req.headers['x-user-token'] || '') || bearer(req.headers.authorization);
  if (!token) return json(res, h, 401, { error: '平台模型需要先登录：设置 → 账号与云端同步', code: 'unauthorized' });
  const u = await whoami(token).catch(() => null);
  if (!u) return json(res, h, 401, { error: '登录已过期，请重新登录', code: 'unauthorized' });
  if (!u.real) return json(res, h, 403, { error: '请先用邮箱登录，再使用平台模型', code: 'not_real_user' });

  const ent = await rpc('ai_plan', { p_user: u.id }).catch(() => null);
  if (env('AI_INVITE_ONLY') === '1' && !ent) return json(res, h, 403, { error: '平台模型目前只对受邀用户开放，可以先在设置里换成自己的 Key', code: 'invite_only' });
  const lim = limitsFor(ent, process.env);
  const tools = toolsEnabled(process.env);
  if (req.method === 'GET') {
    const p = await rpc('ai_peek', { p_user: u.id });
    const out = { models: MODELS(), visionModels: VISION_MODELS(), plan: lim.plan, day: p.day, month: p.month, light: p.light, dayLimit: lim.day, monthLimit: lim.month, lightLimit: lim.light };
    if (tools.length) out.tools = toolCaps(tools, process.env);   // 默认不带 tools：既有 GET 的 9 键形状逐字不变
    return json(res, h, 200, out);
  }
  if (req.method !== 'POST') return json(res, h, 405, { error: '只支持 GET 和 POST', code: 'method_not_allowed' });

  // ① 读体前：只认查询串，并据此决定字节上限（multipart 必须走查询串，见 README）
  const qAct = (new URL(req.url, 'http://x').searchParams.get('action') || '').trim().toLowerCase();
  if (qAct && qAct !== 'chat' && !['asr', 'tts', 'search', 'fetch', 'ocr'].includes(qAct))
    return jsonTool(res, h, 400, qAct, { error: '不支持的能力', code: 'unknown_action' });
  if (qAct && qAct !== 'chat' && !tools.includes(qAct))
    return jsonTool(res, h, 403, qAct, { error: '平台未开放这个能力（AI_TOOLS 未启用）', code: 'tool_disabled' });
  const cap = bodyCap(qAct);
  // content-length 存在且超限：连一个字节都不缓存就拒；req.resume() 只是把已经在路上的字节丢弃，避免连接被重置
  const cl = Number(req.headers['content-length']);
  if (Number.isFinite(cl) && cl > cap) {
    jsonTool(res, h, 413, qAct || 'chat', { error: '内容太长，请缩短后再试', code: 'too_large' });
    req.resume();
    return;
  }
  let raw;
  try { raw = await readRaw(req, cap); }
  catch (e) {
    const msg = e.status ? e.message : '请求格式不对';
    return jsonTool(res, h, e.status || 400, qAct || 'chat', { error: msg, code: e.status === 413 ? 'too_large' : 'bad_request' });
  }

  // ② 读体后：解析体内的 action（multipart 一律忽略，ASR/OCR 必须用 ?action=）
  let action = qAct, bodyAct = '';
  if (raw.length && !String(req.headers['content-type'] || '').includes('multipart/')) {
    try { bodyAct = String((JSON.parse(raw.toString('utf8')) || {}).action || '').trim().toLowerCase(); }
    catch (e) { bodyAct = ''; }        // 解析失败不在这里报错，交给 chat 自己的 400「请求格式不对」
  }
  // ③ 冲突：查询串与体内都给了 action 且不一致（在扣额前）；?action=chat 是唯一例外，保护现网 chat 不新增 400
  if (qAct && qAct !== 'chat' && bodyAct && bodyAct !== qAct)
    return jsonTool(res, h, 400, qAct, { error: '请求里的能力与地址栏不一致', code: 'action_conflict' });
  // ④ 仅当查询串没给 action 时，体内 action 才决定分支
  if (!qAct && bodyAct) {
    if (!['asr', 'tts', 'search', 'fetch', 'ocr'].includes(bodyAct))
      return jsonTool(res, h, 400, bodyAct, { error: '不支持的能力', code: 'unknown_action' });
    if (!tools.includes(bodyAct))
      return jsonTool(res, h, 403, bodyAct, { error: '平台未开放这个能力（AI_TOOLS 未启用）', code: 'tool_disabled' });
    action = bodyAct;
    if (bodyCap(action) < raw.length) return jsonTool(res, h, 413, action, { error: '内容太长，请缩短后再试', code: 'too_large' });
  }

  if (!action || action === 'chat') return chat(req, res, h, u, lim, raw);
  return tool(action, raw, req, res, h, u, lim);
}

// 原 :93-141 的 chat 逻辑整体下沉，行为逐字不变（读体已提前到分派之前）
async function chat(req, res, h, u, lim, raw) {
  let b;
  try {
    const visionModels = VISION_MODELS();
    b = cleanBody(JSON.parse(raw.toString('utf8')), MODELS(),
      { maxTokens: +env('AI_MAX_TOKENS', '4000') || 4000, visionModels });
  }
  catch (e) { return json(res, h, e.status || 400, { error: e.status ? e.message : '请求格式不对' }); }
  if (!b.ok) return json(res, h, b.status, { error: b.error });

  const q = await rpc('ai_take', { p_user: u.id, p_feat: b.feat, p_day: lim.day, p_month: lim.month, p_light: lim.light });
  if (!q.ok) return json(res, h, 429, { error: quotaMessage(q, lim, b.feat) });

  const fmt = FMT(), base = env('AI_BASE').replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
  const ctl = new AbortController(), t0 = Date.now();
  // 客户端在流式返回中途断开时（res 还没有写完）才中止上游；req 的 close 在请求体读完时就会触发，不能用
  res.on('close', () => { if (!res.writableEnded) ctl.abort(); });
  let up;
  try {
    if (fmt === 'anthropic') {
      const sys = b.messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n');
      // Anthropic 的 temperature 只接受 0–1，cleanBody 按 OpenAI 的 0–1.5 夹取后这里再收一次
      const temperature = Math.min(b.temperature, 1);
      up = await fetch(base + '/messages', { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json', 'x-api-key': env('AI_KEY'), 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model: b.model, ...(sys ? { system: sys } : {}), messages: b.messages.filter(m => m.role !== 'system'), max_tokens: b.max_tokens, temperature, stream: true }) });
    } else {
      up = await fetch(base + '/chat/completions', { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + env('AI_KEY') },
        body: JSON.stringify({ model: b.model, messages: b.messages, max_tokens: b.max_tokens, temperature: b.temperature, stream: true, ...(env('AI_USAGE_OPT', '1') === '1' ? { stream_options: { include_usage: true } } : {}) }) });
    }
  } catch (e) { await refund(u, b.feat); return json(res, h, 502, { error: '连不上模型服务，稍后再试' }); }
  if (!up.ok) {
    const t = (await up.text().catch(() => '')).slice(0, 300);
    await refund(u, b.feat);
    console.log(JSON.stringify({ u: sha(u.id), feat: b.feat, model: b.model, status: up.status }));
    return json(res, h, 502, { error: `模型服务返回 ${up.status}${up.status === 429 ? '（模型服务限流，稍后再试）' : ''}：${t}` });
  }
  res.writeHead(200, { ...h, 'content-type': up.headers.get('content-type') || 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', 'x-ai-format': fmt, 'x-ai-plan': lim.plan });
  const dec = new TextDecoder(); let acc = '';
  try {
    const rd = up.body.getReader();
    for (;;) { const { value, done } = await rd.read(); if (done) break; res.write(value); if (acc.length < 2e6) acc += dec.decode(value, { stream: true }); }
  } catch (e) { /* 用户中途停止或网络断开：按已经收到的部分记账 */ }
  if (acc.length < 2e6) acc += dec.decode();   // 冲掉最后一个多字节字符
  res.end();
  let us = usageFromSSE(acc, fmt);
  if (!us.in && !us.out) us = estimate(b.messages, textFromSSE(acc, fmt));
  const [pi, po] = price(b.model);
  await rpc('ai_record', { p_user: u.id, p_feat: b.feat, p_in: us.in, p_out: us.out, p_cost: costMicro(us, pi, po), p_refund: false }).catch(e => console.log('记账失败', e.message));
  // 日志只记匿名编号、功能、用量和耗时，不记消息内容
  console.log(JSON.stringify({ u: sha(u.id), feat: b.feat, model: b.model, in: us.in, out: us.out, ms: Date.now() - t0, status: 200 }));
}

// 一次上游调用：超时、客户端断开、错误映射都在这里收口。
// 超时与客户端断开必须用我们自己的标志位区分——两条路径都会让 ctl.signal.aborted 变 true。
async function callUpstream(action, url, init) {
  const ctl = new AbortController();
  const long = action === 'asr' || action === 'ocr';
  const ms = long ? envInt(process.env.AI_TOOL_LONG_TIMEOUT_MS, 100000, 5000, 110000) : envInt(process.env.AI_TOOL_TIMEOUT_MS, 30000, 5000, 110000);
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; ctl.abort(new Error('timeout')); }, ms);
  let up;
  try { up = await fetch(url, { ...init, signal: ctl.signal }); }
  catch (e) {
    clearTimeout(timer);
    return { ok: false, e: timedOut ? toolError(504, 'upstream_timeout', `模型服务响应超时（${Math.round(ms / 1000)} 秒），稍后再试`) : toolError(502, 'upstream_unreachable', '连不上模型服务，稍后再试') };
  }
  if (!up.ok) {
    const body = await readCapped(up, 65536, ctl).catch(() => ({ ok: false, buf: Buffer.alloc(0) }));
    clearTimeout(timer);
    const t = body.ok ? body.buf.toString('utf8') : '';
    const e = mapUpstream(up.status, t, action);
    const ra = Number(up.headers.get('retry-after'));
    if (up.status === 429 && Number.isFinite(ra) && ra > 0) e.retryAfter = Math.min(Math.max(Math.round(ra), 1), 600);
    return { ok: false, e, status: up.status, text: t.slice(0, 300) };
  }
  const got = await readCapped(up, toolMaxResponse(process.env)[action], ctl);
  clearTimeout(timer);
  if (!got.ok) {
    if (action === 'tts') return { ok: false, e: got.over ? toolError(502, 'tts_too_large', '合成的音频过大，请缩短文字') : toolError(502, 'tts_truncated', '语音合成中断，请重试') };
    return { ok: false, e: toolError(502, 'upstream_bad_gateway', '模型服务返回的内容异常') };
  }
  return { ok: true, buf: got.buf, headers: up.headers };
}

// WAV 完整性：content-length 缺失时只能靠容器结构自证（PCM 没有结构，见 README 的诚实边界）
function wavIntact(buf) {
  if (buf.length < 12 || buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WAVE') return false;
  let i = 12;
  while (i + 8 <= buf.length) {
    const id = buf.toString('latin1', i, i + 4), size = buf.readUInt32LE(i + 4), body = i + 8;
    if (id === 'data') return size <= buf.length - body;
    i = body + size + (size % 2);
    if (i <= body) break;
  }
  return false;
}

// 五类工具能力：校验（全部在扣额前）→ ai_take → 上游 → 记账/退款
async function tool(action, raw, req, res, h, u, lim) {
  const t0 = Date.now(), e = process.env;

  // —— ① 入参清洗（一律在 ai_take 之前，且已在登录之后）——
  let payload, meta = null, purpose = '', filename = 'file';
  if (action === 'asr') {
    const mp = parseMultipart(raw, req.headers['content-type']);
    if (!mp.ok) return jsonTool(res, h, 400, action, { error: '请求格式不对', code: 'bad_request' });
    if (!mp.files.length) return jsonTool(res, h, 400, action, { error: '请选择要识别的音频文件', code: 'bad_request' });
    const f = mp.files[0];
    meta = audioMeta(f.data);
    if (!meta.ok) return jsonTool(res, h, 400, action, { error: '音频格式不支持：只接受 16-bit PCM WAV 或 Ogg Opus，采样率 8000/16000/22050/24000/32000/44100/48000', code: 'asr_bad_format' });
    const maxSec = envInt(e.AI_ASR_MAX_SECONDS, 120, 1, 120);
    if (meta.kind === 'wav' && meta.seconds > maxSec)
      return jsonTool(res, h, 400, action, { error: `音频 ${Math.round(meta.seconds)} 秒，超过上限 ${maxSec} 秒`, code: 'asr_too_long' });
    if (f.data.length > envInt(e.AI_ASR_MAX_BYTES, 8388608, 1048576, 8388608))
      return jsonTool(res, h, 413, action, { error: '音频文件超过上限（8 MiB）', code: 'too_large' });
    payload = f.data;
  } else if (action === 'tts') {
    let b;
    try { b = JSON.parse(raw.toString('utf8')); } catch (x) { return jsonTool(res, h, 400, action, { error: '请求格式不对', code: 'bad_request' }); }
    const c2 = cleanTts(b, { maxChars: envInt(e.AI_TTS_MAX_CHARS, 10000, 1, 10000) });
    if (!c2.ok) return jsonTool(res, h, c2.status, action, { error: c2.error, code: c2.code });
    payload = c2.out; meta = { chars: c2.chars };
  } else if (action === 'search') {
    let b;
    try { b = JSON.parse(raw.toString('utf8')); } catch (x) { return jsonTool(res, h, 400, action, { error: '请求格式不对', code: 'bad_request' }); }
    const c2 = cleanSearch(b, { maxCount: envInt(e.AI_SEARCH_MAX_COUNT, 50, 1, 50) });
    if (!c2.ok) return jsonTool(res, h, c2.status, action, { error: c2.error, code: c2.code });
    payload = c2.out;
  } else if (action === 'fetch') {
    let b;
    try { b = JSON.parse(raw.toString('utf8')); } catch (x) { return jsonTool(res, h, 400, action, { error: '请求格式不对', code: 'bad_request' }); }
    const c2 = cleanFetchUrl(b && b.url);
    if (!c2.ok) return jsonTool(res, h, c2.status, action, { error: c2.error, code: c2.code });
    payload = { url: c2.url };
  } else if (action === 'ocr') {
    const mp = parseMultipart(raw, req.headers['content-type']);
    if (!mp.ok) return jsonTool(res, h, 400, action, { error: '请求格式不对', code: 'bad_request' });
    if (!mp.files.length) return jsonTool(res, h, 400, action, { error: '请选择要识别的文件', code: 'bad_request' });
    const f = mp.files[0];
    const kind = docKind(f.data);
    const c2 = cleanOcr({ kind, purpose: mp.fields.purpose });
    if (!c2.ok) return jsonTool(res, h, c2.status, action, { error: c2.error, code: c2.code });
    if (f.data.length > envInt(e.AI_OCR_MAX_BYTES, 20971520, 1048576, 104857600))
      return jsonTool(res, h, 413, action, { error: '文件超过上限（20 MiB）', code: 'too_large' });
    payload = f.data; purpose = c2.purpose; filename = f.filename || 'file';
  }

  // —— ② 扣一次额度（工具仍按「每次调用 1 次」，成本另记）——
  const q = await rpc('ai_take', { p_user: u.id, p_feat: action, p_day: lim.day, p_month: lim.month, p_light: lim.light });
  if (!q.ok) return jsonTool(res, h, 429, action, { error: quotaMessage(q, lim, action), code: 'quota_exhausted' });

  const base = toolsBase(e);
  if (!base) { await refund(u, action); return jsonTool(res, h, 503, action, { error: '平台模型还没有配置好，请先在设置里换成自己的服务商', code: 'not_configured' }); }
  const url = base + '/' + action;
  const auth = { authorization: 'Bearer ' + env('AI_KEY') };

  // —— ③ 上游 ——
  let init;
  if (action === 'asr') {
    const fd = new FormData();
    const type = meta.kind === 'ogg' ? 'audio/ogg' : 'audio/wav';
    fd.append('file', new Blob([payload], { type }), meta.kind === 'ogg' ? 'audio.ogg' : 'audio.wav');
    init = { method: 'POST', headers: auth, body: fd };   // 官方无 language 参数，多传会 400
  } else if (action === 'ocr') {
    const fd = new FormData();
    fd.append('file', new Blob([payload]), String(filename).replace(/^.*[\\/]/, '').slice(0, 100) || 'file');
    fd.append('purpose', purpose);
    init = { method: 'POST', headers: auth, body: fd };
  } else {
    init = { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify(payload) };
  }

  const r = await callUpstream(action, url, init);
  if (!r.ok) {
    await refund(u, action);
    console.log(JSON.stringify({ u: sha(u.id), feat: action, status: r.e.status, code: r.e.code, up: r.status || 0, ms: Date.now() - t0 }));
    const extra = r.e.retryAfter ? { 'retry-after': String(r.e.retryAfter) } : undefined;
    return jsonTool(res, h, r.e.status, action, { error: r.e.error, code: r.e.code }, extra);
  }

  // —— ④ 收尾：先写响应，再记账（记账失败不影响用户已收到的内容）——
  let pIn = 0, pCost = 0, out = null, log = {};

  if (action === 'asr') {
    let j;
    try { j = JSON.parse(r.buf.toString('utf8')); } catch (x) { j = null; }
    if (!j || typeof j.text !== 'string') {
      await refund(u, action);
      return jsonTool(res, h, 502, action, { error: '模型服务返回的内容异常', code: 'upstream_bad_gateway' });
    }
    let sec, durSrc = 'upstream';
    if (Number.isFinite(Number(j.duration_ms)) && Number(j.duration_ms) > 0) sec = Math.max(1, Math.ceil(Number(j.duration_ms) / 1000));
    else if (meta && Number.isFinite(meta.seconds) && meta.seconds > 0) { sec = Math.max(1, Math.ceil(meta.seconds)); durSrc = 'wav'; }
    else { sec = 1; durSrc = 'fallback'; }
    pIn = sec; pCost = asrCostMicro(sec, toolPrice(e, 'asr'));
    out = { request_id: j.request_id, text: j.text, duration_ms: j.duration_ms };
    log = { durSrc };
  } else if (action === 'tts') {
    const cl = r.headers.get('content-length');
    if (cl != null && r.buf.length < Number(cl)) {
      await refund(u, action);
      return jsonTool(res, h, 502, action, { error: '语音合成中断，请重试', code: 'tts_truncated' });
    }
    // content-length 缺失时：wav 靠容器自证；pcm 无结构可校验，只能接受（无法证伪的边界）
    if (cl == null && payload.format === 'wav' && !wavIntact(r.buf)) {
      await refund(u, action);
      return jsonTool(res, h, 502, action, { error: '语音合成中断，请重试', code: 'tts_truncated' });
    }
    pIn = meta.chars; pCost = ttsCostMicro(meta.chars, toolPrice(e, 'tts'));
    res.writeHead(200, { ...h, 'content-type': r.headers.get('content-type') || (payload.format === 'pcm' ? 'audio/pcm' : 'audio/wav'),
      'cache-control': 'no-store', 'x-ai-tool': action, 'x-ai-plan': lim.plan, 'x-ai-billed-chars': String(meta.chars), 'content-length': String(r.buf.length) });
    res.end(r.buf);
    out = null;
  } else if (action === 'search') {
    let j;
    try { j = JSON.parse(r.buf.toString('utf8')); } catch (x) { j = null; }
    if (!j || !Array.isArray(j.results)) {
      await refund(u, action);
      return jsonTool(res, h, 502, action, { error: '模型服务返回的内容异常', code: 'upstream_bad_gateway' });
    }
    pIn = j.results.length;
    pCost = pIn ? countCostMicro(toolPrice(e, 'search')) : 0;   // 空结果是成功，不计费但计次
    out = j;                                                     // 原样透传，不改 url（R11 由前端阅读面板负责）
  } else if (action === 'fetch') {
    let j;
    try { j = JSON.parse(r.buf.toString('utf8')); } catch (x) { j = null; }
    if (!j || typeof j.content !== 'string') {
      await refund(u, action);
      return jsonTool(res, h, 502, action, { error: '模型服务返回的内容异常', code: 'upstream_bad_gateway' });
    }
    pIn = 1; pCost = countCostMicro(toolPrice(e, 'fetch'));
    out = { title: j.title, content: j.content };
  } else if (action === 'ocr') {
    let j;
    try { j = JSON.parse(r.buf.toString('utf8')); } catch (x) { j = null; }
    if (!j || typeof j !== 'object') {
      await refund(u, action);
      return jsonTool(res, h, 502, action, { error: '模型服务返回的内容异常', code: 'upstream_bad_gateway' });
    }
    // 官方行为：开始识别后就 200，失败时正文是 error 对象 —— 必须显式判，绝不把 error 当成功返回
    if (j.error) {
      await refund(u, action);
      const msg = typeof j.error === 'string' ? j.error : String((j.error && j.error.message) || '');
      return jsonTool(res, h, 502, action, { error: '文字识别失败：' + msg.slice(0, 200), code: 'ocr_failed' });
    }
    if (!Array.isArray(j.pages)) {
      await refund(u, action);
      return jsonTool(res, h, 502, action, { error: '模型服务返回的内容异常', code: 'upstream_bad_gateway' });
    }
    const pages = Number(j.page_count);
    if (!Number.isFinite(pages) || pages <= 0 || pages > 1000) {
      await refund(u, action);
      return jsonTool(res, h, 502, action, { error: '模型服务返回的内容异常', code: 'upstream_bad_gateway' });
    }
    pIn = pages; pCost = pageCostMicro(pages, toolPrice(e, 'ocr'));
    out = j;
  }

  if (out) jsonTool(res, h, 200, action, out, { 'x-ai-plan': lim.plan });

  await rpc('ai_record', { p_user: u.id, p_feat: action, p_in: pIn, p_out: 0, p_cost: pCost, p_refund: false }).catch(x => console.log('记账失败', x.message));
  // 日志纪律与 chat 一致：只记匿名编号、能力、用量、成本、耗时、状态，不记文本/URL/文件内容
  console.log(JSON.stringify({ u: sha(u.id), feat: action, in: pIn, cost: pCost, ms: Date.now() - t0, status: 200, ...log }));
}

if (process.env.LH_NO_LISTEN !== '1') {
  http.createServer((req, res) => handle(req, res).catch(e => { try { json(res, cors(req).h, 500, { error: '服务出错：' + e.message }); } catch (x) { /* 已经开始返回，忽略 */ } }))
    .listen(+env('PORT', '9000'));
}
