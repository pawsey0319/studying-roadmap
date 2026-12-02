// v3.4 R14：云函数多能力网关（asr / tts / search / fetch / ocr）。
// 用例编号逐条对齐 docs/release/v3.4-spec-gateway.md §14.3（A 1-12+10b、B 13-22+17b、C 23-27+24b、
// D 28-40+32b、E 41）。编号只增不重排：后续补缺口用 Nb 形式插入。
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import * as L from '../cloudbase/functions/ai/lib.mjs';

// ============================================================================
// A. 纯函数（lib.mjs，无 IO）
// ============================================================================

test('A1 envInt：非法→默认，越界→夹取，空串→默认', () => {
  assert.equal(L.envInt(undefined, 42, 1, 100), 42);
  assert.equal(L.envInt('', 42, 1, 100), 42, '空串取默认');
  assert.equal(L.envInt('abc', 42, 1, 100), 42, '非数字取默认');
  assert.equal(L.envInt('0', 42, 1, 100), 1, '低于下限夹到下限');
  assert.equal(L.envInt('999', 42, 1, 100), 100, '超过上限夹到上限');
  assert.equal(L.envInt('50', 42, 1, 100), 50);
  assert.equal(L.envInt('-5', 7, 0, 10), 0);
  assert.equal(L.envInt('12.9', 0, 0, 100), 12, 'parseInt 截断小数');
  assert.doesNotThrow(() => L.envInt(null, null, undefined, undefined), '永不抛错');
});

test('A2 toolsEnabled：空→全关，all→五项，大小写与未知词', () => {
  assert.deepEqual(L.toolsEnabled({}), []);
  assert.deepEqual(L.toolsEnabled({ AI_TOOLS: '' }), []);
  assert.deepEqual(L.toolsEnabled({ AI_TOOLS: '   ' }), []);
  assert.deepEqual(L.toolsEnabled({ AI_TOOLS: 'all' }), ['asr', 'tts', 'search', 'fetch', 'ocr']);
  assert.deepEqual(L.toolsEnabled({ AI_TOOLS: ' ASR , tts ' }), ['asr', 'tts'], '大小写不敏感 + 去空格');
  assert.deepEqual(L.toolsEnabled({ AI_TOOLS: 'asr,foo' }), ['asr'], '未知词忽略');
  assert.deepEqual(L.toolsEnabled({ AI_TOOLS: 'asr,asr' }), ['asr'], '去重');
  assert.deepEqual(L.toolsEnabled({ AI_TOOLS: 'all,tts' }), ['asr', 'tts', 'search', 'fetch', 'ocr'], 'all 已含五项不重复');
});

test('A3 toolsBase：AI_TOOLS_BASE 优先，否则由 AI_BASE 派生 /tools', () => {
  assert.equal(L.toolsBase({ AI_BASE: 'https://api.deepseek.com/v1' }), 'https://api.deepseek.com/v1/tools');
  assert.equal(L.toolsBase({ AI_BASE: 'https://api.deepseek.com/v1/' }), 'https://api.deepseek.com/v1/tools', '去尾斜杠');
  assert.equal(L.toolsBase({ AI_BASE: 'https://api.deepseek.com/v1/chat/completions' }), 'https://api.deepseek.com/v1/tools', '去掉 /chat/completions');
  assert.equal(L.toolsBase({ AI_BASE: 'https://api.deepseek.com/v1', AI_TOOLS_BASE: 'https://tools.example/x/' }), 'https://tools.example/x', '自有基址优先且去尾斜杠');
  assert.equal(L.toolsBase({ AI_BASE: 'https://api.deepseek.com/v1', AI_TOOLS_BASE: 'ftp://bad' }), 'https://api.deepseek.com/v1/tools', '非法基址回落派生值');
  assert.equal(L.toolsBase({}), '', '两者都没有时为空');
});

test('A4 toolPrice：缺项/解析失败/非数字/负数一律 0', () => {
  const e = p => ({ AI_TOOL_PRICES: p });
  assert.equal(L.toolPrice(e('{"asr":0.116}'), 'asr'), 0.116);
  assert.equal(L.toolPrice(e('{}'), 'asr'), 0);
  assert.equal(L.toolPrice(e('{bad'), 'asr'), 0, '解析失败');
  assert.equal(L.toolPrice(e('{"asr":-1}'), 'asr'), 0, '负数按 0');
  assert.equal(L.toolPrice(e('{"asr":"x"}'), 'asr'), 0, '非数字按 0');
  assert.equal(L.toolPrice({}, 'asr'), 0, '未配置');
  assert.equal(L.toolPrice(e('[1,2]'), 'asr'), 0, '非对象');
});

test('A5 billedChars：汉字按 2，其余码点按 1', () => {
  assert.equal(L.billedChars('你好'), 4);
  assert.equal(L.billedChars('ab'), 2);
  assert.equal(L.billedChars('你好ab'), 6);
  assert.equal(L.billedChars(''), 0);
  assert.equal(L.billedChars('😀'), 1, 'emoji 是单个码点，按 1 计');
  assert.equal(L.billedChars('㐀'), 2, '扩展 A 区汉字');
  assert.equal(L.billedChars('，'), 1, '全角标点不在汉字区间');
});

test('A6 成本换算：§4.4 的四个数字逐字断言', () => {
  // asr 0.116 元/小时 × 13 秒 = 419 微元
  assert.equal(L.asrCostMicro(13, 0.116), 419);
  // tts 0.45 元/万计费字符 × 「你好」的 4 个计费字符 = 180 微元
  assert.equal(L.ttsCostMicro(L.billedChars('你好'), 0.45), 180);
  // search / fetch 0.75 元/千次 = 750 微元
  assert.equal(L.countCostMicro(0.75), 750);
  // ocr 0.225 元/千页 × 3 页 = 675 微元
  assert.equal(L.pageCostMicro(3, 0.225), 675);
  assert.equal(L.asrCostMicro(0, 0.116), 0);
  assert.equal(L.pageCostMicro(2, 0.225), 450);
});

// —— WAV / 文档 / multipart 夹具 ——
const wav = ({ rate = 16000, ch = 1, bits = 16, seconds = 1, tag = 1 } = {}) => {
  const dataBytes = Math.round(rate * ch * (bits / 8) * seconds);
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0, 'latin1'); buf.writeUInt32LE(36 + dataBytes, 4); buf.write('WAVE', 8, 'latin1');
  buf.write('fmt ', 12, 'latin1'); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(tag, 20);
  buf.writeUInt16LE(ch, 22); buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * ch * (bits / 8), 28); buf.writeUInt16LE(ch * (bits / 8), 32); buf.writeUInt16LE(bits, 34);
  buf.write('data', 36, 'latin1'); buf.writeUInt32LE(dataBytes, 40);
  return buf;
};
const ogg = () => Buffer.concat([Buffer.from('OggS', 'latin1'), Buffer.alloc(10, 0), Buffer.from('OpusHead', 'latin1'), Buffer.alloc(30, 0)]);

test('A7 audioMeta：只接受 16-bit PCM WAV（白名单采样率）或 Ogg Opus', () => {
  const m = L.audioMeta(wav({ rate: 16000, ch: 1, seconds: 2 }));
  assert.equal(m.ok, true); assert.equal(m.kind, 'wav'); assert.equal(m.sampleRate, 16000); assert.equal(m.channels, 1);
  assert.equal(m.seconds, 2);
  assert.equal(L.audioMeta(wav({ rate: 44100, ch: 2, seconds: 1 })).ok, true, '44.1 kHz 立体声可接受');
  assert.equal(L.audioMeta(wav({ rate: 12345 })).ok, false, '采样率不在白名单');
  assert.equal(L.audioMeta(wav({ bits: 8 })).ok, false, '8-bit 拒绝');
  assert.equal(L.audioMeta(wav({ tag: 3 })).ok, false, '非 PCM');
  assert.equal(L.audioMeta(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(8), Buffer.from('WAVE')])).ok, false, '截断头');
  assert.equal(L.audioMeta(Buffer.from('ID3\u0004', 'latin1')).ok, false, 'MP3 拒绝');
  assert.equal(L.audioMeta(Buffer.alloc(0)).ok, false);
  const o = L.audioMeta(ogg());
  assert.equal(o.ok, true); assert.equal(o.kind, 'ogg'); assert.equal(o.seconds, null, 'Ogg 无法在服务端算时长');
  assert.equal(L.audioMeta(Buffer.concat([Buffer.from('OggS', 'latin1'), Buffer.alloc(80, 0)])).ok, false, 'OggS 但不是 Opus');
});

test('A8 docKind：按魔数识别 PDF/Office/图片', () => {
  const zip = inner => Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from(inner, 'latin1'), Buffer.alloc(8)]);
  assert.equal(L.docKind(Buffer.from('%PDF-1.7\n...', 'latin1')), 'pdf');
  assert.equal(L.docKind(zip('word/document.xml')), 'docx');
  assert.equal(L.docKind(zip('ppt/slides/slide1.xml')), 'pptx');
  assert.equal(L.docKind(zip('xl/workbook.xml')), '', 'PK 但不是 word/ppt');
  assert.equal(L.docKind(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0])), 'ole');
  assert.equal(L.docKind(Buffer.from('89504e470d0a1a0a', 'hex')), 'png');
  assert.equal(L.docKind(Buffer.from('ffd8ffe00002', 'hex')), 'jpeg');
  assert.equal(L.docKind(Buffer.concat([Buffer.from('RIFF', 'latin1'), Buffer.alloc(4), Buffer.from('WEBP', 'latin1')])), 'webp');
  assert.equal(L.docKind(Buffer.from('GIF89a', 'latin1')), 'gif');
  assert.equal(L.docKind(Buffer.from('BM123456', 'latin1')), 'bmp');
  assert.equal(L.docKind(Buffer.from('II*\u0000', 'latin1')), 'tiff');
  assert.equal(L.docKind(Buffer.from('MM\u0000*', 'latin1')), 'tiff');
  assert.equal(L.docKind(Buffer.from('纯文本内容', 'utf8')), '', '纯文本不识别');
  assert.equal(L.docKind(Buffer.alloc(0)), '');
});

test('A9 cleanFetchUrl：只做协议与账号密码两条官方约束', () => {
  assert.equal(L.cleanFetchUrl('http://a.com/x').ok, true);
  assert.equal(L.cleanFetchUrl('https://a.com/x').ok, true);
  assert.equal(L.cleanFetchUrl('ftp://a.com/x').code, 'fetch_bad_url', '非 http(s) 拒绝');
  assert.equal(L.cleanFetchUrl('https://u:p@h/').code, 'fetch_bad_url', '带账号密码拒绝');
  assert.equal(L.cleanFetchUrl('https://' + 'a'.repeat(8193) + '/').code, 'fetch_bad_url', '8193 字符拒绝');
  assert.equal(L.cleanFetchUrl(123).code, 'fetch_bad_url', '非字符串拒绝');
  assert.equal(L.cleanFetchUrl('').code, 'fetch_bad_url');
  assert.equal(L.cleanFetchUrl('not a url').code, 'fetch_bad_url');
});

test('A10 cleanTts：默认值、白名单、计费字符上限', () => {
  const d = L.cleanTts({ text: '你好' });
  assert.equal(d.ok, true);
  assert.deepEqual(d.out, { text: '你好', voice_id: 'stella', format: 'wav', filter_markdown: true }, '默认值');
  assert.equal(d.chars, 4);
  assert.equal(L.cleanTts({ text: '你好', voice_id: 'nope' }).status, 400);
  assert.equal(L.cleanTts({ text: '你好', voice_id: 'nope' }).code, 'tts_bad_format');
  assert.equal(L.cleanTts({ text: '你好', format: 'mp3' }).code, 'tts_bad_format');
  assert.equal(L.cleanTts({ text: '你好', filter_markdown: 'true' }).status, 400, '字符串不是布尔值');
  assert.equal(L.cleanTts({}).status, 400, 'text 必填');
  assert.equal(L.cleanTts({ text: '' }).code, 'bad_request', '没有要合成的文字');
  const over = L.cleanTts({ text: 'a'.repeat(11) }, { maxChars: 10 });
  assert.equal(over.status, 413); assert.equal(over.code, 'tts_text_too_long');
  // 出站 JSON > 65536 字节也会 413。注意：实现里 maxChars 经 envInt 夹到 1–10000，
  // 所以「计费字符上限」总是先一步命中，这条只保证大文本一定被拒、绝不会被静默截断后再出站。
  assert.equal(L.cleanTts({ text: 'a'.repeat(70000) }, { maxChars: 10000 }).status, 413);
  assert.equal(L.cleanTts({ text: 'a'.repeat(70000) }, { maxChars: 10000 }).code, 'tts_text_too_long');
});

test('A10b parseMultipart：二进制逐字节相等、只认单个 file 段', () => {
  const bin = Buffer.concat([Buffer.from([0x00, 0xff, 0x52, 0x49, 0x46, 0x46]), Buffer.from('二进制\u0000尾巴', 'utf8')]);
  const B = '----lhboundary';
  const build = parts => {
    const cs = [];
    for (const p of parts) {
      cs.push(Buffer.from(`--${B}\r\n${p.head}\r\n\r\n`, 'latin1'));
      cs.push(Buffer.isBuffer(p.data) ? p.data : Buffer.from(String(p.data), 'utf8'));
      cs.push(Buffer.from('\r\n', 'latin1'));
    }
    cs.push(Buffer.from(`--${B}--\r\n`, 'latin1'));
    return Buffer.concat(cs);
  };
  const fileHead = fn => `Content-Disposition: form-data; name="file"; filename="${fn}"\r\nContent-Type: audio/wav`;
  const fieldHead = n => `Content-Disposition: form-data; name="${n}"`;
  const ct = `multipart/form-data; boundary=${B}`;

  const one = L.parseMultipart(build([{ head: fileHead('a.wav'), data: bin }, { head: fieldHead('purpose'), data: 'text_recognition' }]), ct);
  assert.equal(one.ok, true);
  assert.equal(one.files.length, 1);
  assert.equal(one.files[0].data.equals(bin), true, '二进制原样，没有被 utf8 破坏');
  assert.equal(one.fields.purpose, 'text_recognition');

  assert.equal(L.parseMultipart(build([{ head: fileHead('a.wav'), data: bin }]), 'multipart/form-data').ok, false, '缺 boundary');
  assert.equal(L.parseMultipart(build([{ head: fileHead('a.wav'), data: bin }, { head: fileHead('b.wav'), data: bin }]), ct).ok, false, '两个 file 段');
  assert.equal(L.parseMultipart(build(Array.from({ length: 9 }, (_, i) => ({ head: fieldHead('f' + i), data: 'x' }))), ct).ok, false, '9 段超限');
  assert.equal(L.parseMultipart(build([{ head: fileHead('C:\\x\\a.wav'), data: bin }]), ct).files[0].filename, 'a.wav', '只留 basename');
});

test('A11 cleanSearch：count 夹取、query 边界、只出站白名单', () => {
  const d = L.cleanSearch({ query: '新闻' });
  assert.equal(d.ok, true);
  assert.deepEqual(d.out, { query: '新闻', count: 10, need_content: false }, '默认 count 10 / need_content false');
  const capped = L.cleanSearch({ query: 'x', count: 999 }, { maxCount: 50 });
  assert.equal(capped.out.count, 50, '超上限夹取而不是报错');
  assert.equal(L.cleanSearch({ query: 'x', count: 0 }).out.count, 1);
  assert.equal(L.cleanSearch({ query: 'x', count: 'abc' }).out.count, 10, '非数字回默认');
  assert.equal(L.cleanSearch({ query: '' }).status, 400);
  assert.equal(L.cleanSearch({ query: 'x'.repeat(129) }).status, 400, '129 字符拒绝');
  assert.equal(L.cleanSearch({ query: 'x'.repeat(128) }).ok, true, '128 字符通过');
  assert.equal(L.cleanSearch({}).status, 400, 'query 必填');
  const out = L.cleanSearch({ query: 'x', image: 'z', image_url: 'w', secret: 1 }).out;
  assert.deepEqual(Object.keys(out).sort(), ['count', 'need_content', 'query'], '未知字段不出站');
});

test('A12 mapUpstream：上游 4xx 不得一律 502，fetch 与非 fetch 必须不同', () => {
  const m = (s, t = '', a = 'search') => L.mapUpstream(s, t, a);
  assert.deepEqual([m(0).status, m(0).code], [502, 'upstream_unreachable'], '网络失败');
  assert.deepEqual([m(400).status, m(400).code], [400, 'upstream_bad_request']);
  assert.deepEqual([m(401).status, m(401).code], [502, 'upstream_bad_request'], '上游 401 → 502');
  assert.deepEqual([m(402).status, m(402).code], [502, 'upstream_bad_request']);
  assert.deepEqual([m(403, '', 'search').status, m(403, '', 'search').code], [502, 'upstream_bad_request'], '上游 403 + search → 502');
  assert.deepEqual([m(403, '', 'fetch').status, m(403, '', 'fetch').code], [422, 'fetch_forbidden'], '同一状态码不同 action 必须不同结果');
  assert.deepEqual([m(404, '', 'search').status, m(404, '', 'search').code], [502, 'upstream_bad_gateway']);
  assert.deepEqual([m(404, '', 'fetch').status, m(404, '', 'fetch').code], [422, 'fetch_no_content']);
  assert.deepEqual([m(408).status, m(408).code], [504, 'asr_upload_timeout']);
  assert.deepEqual([m(413).status, m(413).code], [413, 'too_large']);
  assert.deepEqual([m(429).status, m(429).code], [429, 'upstream_rate_limited']);
  assert.deepEqual([m(500).status, m(500).code], [502, 'upstream_bad_gateway']);
  assert.deepEqual([m(503).status, m(503).code], [503, 'upstream_unavailable']);
  assert.deepEqual([m(504).status, m(504).code], [503, 'upstream_unavailable']);
  assert.deepEqual([m(400, '{"error":"Content Exists Risk"}', 'tts').code], ['tts_content_risk'], '内容审核单独识别');
  assert.equal(m(400, '普通错误').code, 'upstream_bad_request');
});

// ============================================================================
// 假云开发网关 + 假上游（B/C/D/E 共用）
// ============================================================================
const calls = [];
const UP = {};              // action -> (req, res, buf) => void
let FULL = false;

const listen = srv => new Promise(r => srv.listen(0, '127.0.0.1', () => r(srv.address().port)));

const mock = http.createServer(async (req, res) => {
  const cs = []; for await (const c of req) cs.push(c);
  const buf = Buffer.concat(cs);
  calls.push({ url: req.url, method: req.method, auth: req.headers.authorization, ct: req.headers['content-type'] || '', body: buf });
  if (req.url.startsWith('/auth/v1/user/me')) {
    if (req.headers.authorization === 'Bearer good') return res.end(JSON.stringify({ sub: 'u1', email: 'a@b.c' }));
    if (req.headers.authorization === 'Bearer anon') return res.end(JSON.stringify({ sub: 'u2' }));
    res.writeHead(401); return res.end('{}');
  }
  if (req.url === '/v1/rdb/rest/rpc/ai_take') return res.end(JSON.stringify(FULL ? { ok: false, day: 30, month: 30, light: 0 } : { ok: true, day: 1, month: 1, light: 0 }));
  if (req.url === '/v1/rdb/rest/rpc/ai_plan') return res.end('null');
  if (req.url === '/v1/rdb/rest/rpc/ai_peek') return res.end('{"day":3,"month":9,"light":1}');
  if (req.url === '/v1/rdb/rest/rpc/ai_record') return res.end('null');
  if (req.url === '/v1/chat/completions') {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write('data: {"choices":[{"delta":{"content":"你好"}}]}\n\n');
    return res.end('data: {"choices":[],"usage":{"prompt_tokens":100,"completion_tokens":20}}\n\ndata: [DONE]\n\n');
  }
  if (req.url.startsWith('/v1/tools/')) {
    const fn = UP[req.url.slice('/v1/tools/'.length)];
    if (fn) return fn(req, res, buf);
    res.writeHead(404); return res.end('{"error":"no handler"}');
  }
  res.writeHead(404); res.end();
});

const MP = await listen(mock);
const real = globalThis.fetch;
const REWRITE = [
  [/^https:\/\/envx\.api\.tcloudbasegateway\.com/, () => `http://127.0.0.1:${MP}`],
  [/^https:\/\/up\.example\/v1/, () => `http://127.0.0.1:${MP}/v1`],
];
globalThis.fetch = (u, o) => real(REWRITE.reduce((s, [re, fn]) => s.replace(re, fn()), String(u)), o);
Object.assign(process.env, {
  LH_NO_LISTEN: '1', CB_ENV: 'envx', CB_SERVICE_KEY: 'svc', AI_DB_SECRET: 's'.repeat(32),
  AI_BASE: 'https://up.example/v1', AI_KEY: 'k', AI_MODELS: 'm1,m2', AI_VISION_MODELS: '',
  AI_FORMAT: 'openai', AI_PRICES: '{"m1":[1,2]}', AI_ALLOW_ORIGIN: 'https://ok.app',
  AI_TOOL_PRICES: '{"asr":0.116,"tts":0.45,"search":0.75,"fetch":0.75,"ocr":0.225}',
  AI_TOOLS: '', AI_TOOLS_BASE: '', AI_ASR_MAX_SECONDS: '', AI_ASR_MAX_BYTES: '',
  AI_TTS_MAX_CHARS: '', AI_TTS_MAX_BYTES: '', AI_OCR_MAX_PAGES: '', AI_OCR_MAX_BYTES: '',
  AI_SEARCH_MAX_COUNT: '', AI_TOOL_TIMEOUT_MS: '', AI_TOOL_LONG_TIMEOUT_MS: '',
});
const { handle } = await import('../cloudbase/functions/ai/index.mjs');
const srv = http.createServer((q, s) => handle(q, s));
const FP = await listen(srv);
const F = (path, o = {}) => real(`http://127.0.0.1:${FP}${path}`, o);
const AUTH = { 'x-user-token': 'good' };

test.after(() => {
  globalThis.fetch = real;
  for (const s of [srv, mock]) { s.closeAllConnections?.(); s.close(); }
});

const settle = () => new Promise(r => setTimeout(r, 60));
const takes = () => calls.filter(c => c.url === '/v1/rdb/rest/rpc/ai_take').length;
const recsFrom = at => calls.slice(at).filter(c => c.url === '/v1/rdb/rest/rpc/ai_record').map(c => JSON.parse(c.body));
const B = '----lhboundary';
const multipart = parts => {
  const cs = [];
  for (const p of parts) {
    cs.push(Buffer.from(`--${B}\r\n${p.head}\r\n\r\n`, 'latin1'));
    cs.push(Buffer.isBuffer(p.data) ? p.data : Buffer.from(String(p.data), 'utf8'));
    cs.push(Buffer.from('\r\n', 'latin1'));
  }
  cs.push(Buffer.from(`--${B}--\r\n`, 'latin1'));
  return { body: Buffer.concat(cs), ct: `multipart/form-data; boundary=${B}` };
};
const filePart = (data, filename = 'a.wav', type = 'audio/wav') => ({ head: `Content-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${type}`, data });
const fieldPart = (n, v) => ({ head: `Content-Disposition: form-data; name="${n}"`, data: v });
const postJson = (path, body) => F(path, { method: 'POST', headers: { ...AUTH, 'content-type': 'application/json' }, body: JSON.stringify(body) });
const postMp = (path, mp) => F(path, { method: 'POST', headers: { ...AUTH, 'content-type': mp.ct }, body: mp.body });
const toolCall = (action, body) => postJson(`/?action=${action}`, body);

// ============================================================================
// B. 分派与不变量
// ============================================================================

test('B13 无 action → chat：现状行为不变', async () => {
  const at = calls.length;
  const r = await postJson('/', { messages: [{ role: 'user', content: 'hi' }], feat: 'agent' });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('x-ai-format'), 'openai');
  assert.match(await r.text(), /你好/);
  const up = calls.slice(at).filter(c => c.url === '/v1/chat/completions').pop();
  assert.equal(JSON.parse(up.body).action, undefined, '出站 body 没有 action 字段');
});

test('B14 GET 且 AI_TOOLS 未设 → 9 键形状逐字不变（防回归）', async () => {
  process.env.AI_TOOLS = '';
  const r = await F('/', { headers: AUTH });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), {
    models: ['m1', 'm2'], visionModels: [], plan: 'free', day: 3, month: 9, light: 1,
    dayLimit: 30, monthLimit: 300, lightLimit: 60,
  });
});

test('B15 AI_TOOLS=asr,tts → GET 附带 tools，数值是夹取后的生效值', async () => {
  process.env.AI_TOOLS = 'asr,tts';
  const r = await F('/', { headers: AUTH });
  const j = await r.json();
  assert.deepEqual(j.tools.asr, { ok: true, maxSeconds: 120, maxBytes: 8388608, formats: ['wav', 'ogg'] });
  assert.deepEqual(j.tools.tts, { ok: true, maxChars: 10000, maxBytes: 25165824, voices: ['stella', 'tide'], formats: ['wav', 'pcm'] });
  for (const k of ['search', 'fetch', 'ocr']) assert.equal(k in j.tools, false, `${k} 未启用时不得出现`);
  assert.equal(Object.keys(j).length, 10, '9 键 + tools');
  process.env.AI_SEARCH_MAX_COUNT = '999';
  process.env.AI_TOOLS = 'search';
  assert.equal((await (await F('/', { headers: AUTH })).json()).tools.search.maxCount, 50, '越界被夹到上限');
  process.env.AI_SEARCH_MAX_COUNT = '';
  process.env.AI_TOOLS = '';
});

test('B16 未知 action → 400 unknown_action，且不扣额', async () => {
  process.env.AI_TOOLS = 'all';
  const t0 = takes();
  const r = await toolCall('video', { x: 1 });
  assert.equal(r.status, 400);
  assert.equal((await r.json()).code, 'unknown_action');
  assert.equal(takes(), t0, 'ai_take 未被调用');
  process.env.AI_TOOLS = '';
});

test('B17 ?action=asr 与 body.action=tts 冲突 → 400 action_conflict，未扣额', async () => {
  process.env.AI_TOOLS = 'all';
  const t0 = takes();
  const r = await toolCall('asr', { action: 'tts', text: '你好' });
  assert.equal(r.status, 400);
  assert.equal((await r.json()).code, 'action_conflict');
  assert.equal(takes(), t0);
  process.env.AI_TOOLS = '';
});

test('B17b ?action=chat + body.action=tts → 仍走 chat 且 200（唯一例外）', async () => {
  process.env.AI_TOOLS = 'all';
  const r = await postJson('/?action=chat', { action: 'tts', messages: [{ role: 'user', content: 'hi' }] });
  assert.equal(r.status, 200, '保护现网 chat 不新增 400');
  assert.equal(r.headers.get('x-ai-format'), 'openai');
  assert.match(await r.text(), /你好/);
  process.env.AI_TOOLS = '';
});

test('B18 AI_TOOLS 未启用时 ?action=tts → 403 tool_disabled，不扣额', async () => {
  process.env.AI_TOOLS = '';
  const t0 = takes();
  const r = await toolCall('tts', { text: '你好' });
  assert.equal(r.status, 403);
  const j = await r.json();
  assert.equal(j.code, 'tool_disabled');
  assert.match(j.error, /AI_TOOLS/);
  assert.equal(takes(), t0);
});

test('B19 无令牌 + 合法 action → 401（不是 400），且不扣额', async () => {
  process.env.AI_TOOLS = 'all';
  const t0 = takes();
  const r = await F('/?action=asr', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal(r.status, 401, '登录校验必须前置于 action 校验');
  assert.equal(takes(), t0);
  process.env.AI_TOOLS = '';
});

test('B20 不在名单的 Origin → 403 cors_denied；名单内的预检仍是 204', async () => {
  process.env.AI_TOOLS = 'all';
  let r = await F('/', { method: 'OPTIONS', headers: { origin: 'https://ok.app' } });
  assert.equal(r.status, 204, '预检正常');
  assert.equal(r.headers.get('access-control-allow-origin'), 'https://ok.app');
  assert.match(r.headers.get('access-control-expose-headers'), /x-ai-tool/, '暴露工具归因头');
  r = await toolCall('tts', {}).catch(() => null);
  assert.ok(r, '空请求不崩');
  r = await F('/?action=tts', { method: 'POST', headers: { ...AUTH, origin: 'https://evil.app', 'content-type': 'application/json' }, body: '{"text":"你好"}' });
  assert.equal(r.status, 403);
  assert.equal((await r.json()).code, 'cors_denied');
  process.env.AI_TOOLS = '';
});

test('B21 PUT → 405 method_not_allowed', async () => {
  const r = await F('/', { method: 'PUT', headers: AUTH, body: '{}' });
  assert.equal(r.status, 405);
  assert.equal((await r.json()).code, 'method_not_allowed');
});

test('B22 AI_TOOLS 全开但额度耗尽 → 429 quota_exhausted，文案明确', async () => {
  process.env.AI_TOOLS = 'all';
  FULL = true;
  try {
    const at = calls.length;
    const r = await toolCall('tts', { text: '你好' });
    assert.equal(r.status, 429);
    const j = await r.json();
    assert.equal(j.code, 'quota_exhausted');
    assert.match(j.error, /免费额度用完了/);
    assert.equal(recsFrom(at).length, 0, '额度不足不写记账');
  } finally { FULL = false; process.env.AI_TOOLS = ''; }
});

// ============================================================================
// C. 五类能力正常路径
// ============================================================================

test('C23 asr：multipart 上行、不带 language、按秒记账', async () => {
  process.env.AI_TOOLS = 'asr';
  UP.asr = (req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"request_id":"r1","text":"你好世界","duration_ms":2345}');
  };
  try {
    const w = wav({ rate: 16000, ch: 1, seconds: 1 });
    const mp = multipart([filePart(w)]);
    const at = calls.length;
    const r = await postMp('/?action=asr', mp);
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { request_id: 'r1', text: '你好世界', duration_ms: 2345 }, '响应原样透传');
    const up = calls.slice(at).filter(c => c.url === '/v1/tools/asr').pop();
    assert.ok(up, '上游收到 /v1/tools/asr');
    assert.match(up.ct, /multipart\/form-data/);
    const parsed = L.parseMultipart(up.body, up.ct);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.files.length, 1);
    assert.equal(parsed.files[0].data.equals(w), true, '音频字节原样到上游');
    assert.equal('language' in parsed.fields, false, '官方无 language 参数，多传会 400');
    await settle();
    const rec = recsFrom(at).filter(x => x.p_refund === false).pop();
    assert.equal(rec.p_feat, 'asr'); assert.equal(rec.p_in, 3, '2345ms → 3 秒'); assert.equal(rec.p_cost, 97);
  } finally { delete UP.asr; process.env.AI_TOOLS = ''; }
});

test('C24 tts：音频原样、头信息齐全、按计费字符记账', async () => {
  process.env.AI_TOOLS = 'tts';
  const audio = wav({ rate: 24000, ch: 1, seconds: 0.5 });
  UP.tts = (req, res) => { res.writeHead(200, { 'content-type': 'audio/wav', 'content-length': String(audio.length) }); res.end(audio); };
  try {
    const at = calls.length;
    const r = await toolCall('tts', { text: '你好' });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'audio/wav', 'content-type 透传');
    assert.equal(r.headers.get('x-ai-tool'), 'tts');
    assert.equal(r.headers.get('x-ai-billed-chars'), '4');
    assert.equal(r.headers.get('content-length'), String(audio.length), '等于上游声明且等于实收');
    assert.equal(Buffer.from(await r.arrayBuffer()).equals(audio), true, '音频字节不被改写');
    const up = calls.slice(at).filter(c => c.url === '/v1/tools/tts').pop();
    assert.deepEqual(JSON.parse(up.body), { text: '你好', voice_id: 'stella', format: 'wav', filter_markdown: true });
    await settle();
    const rec = recsFrom(at).filter(x => x.p_refund === false).pop();
    assert.equal(rec.p_feat, 'tts'); assert.equal(rec.p_in, 4); assert.equal(rec.p_cost, 180);
  } finally { delete UP.tts; process.env.AI_TOOLS = ''; }
});

// 无法证伪的边界：PCM 没有容器结构，上游不给 content-length 时服务端无法区分「完整」与「截断」，
// 只能接受。该分支的正确性由上游保证，我们不做也无法做完整性校验（见 README 诚实边界）。
test('C24b tts + format=pcm 且上游无 content-length → 接受（承认的能力边界）', async () => {
  process.env.AI_TOOLS = 'tts';
  const pcm = Buffer.alloc(3200, 3);
  UP.tts = (req, res) => { res.writeHead(200, { 'content-type': 'audio/pcm' }); res.end(pcm); };  // 不设 content-length → chunked
  try {
    const at = calls.length;
    const r = await toolCall('tts', { text: '你好', format: 'pcm' });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('x-ai-tool'), 'tts');
    assert.equal(Buffer.from(await r.arrayBuffer()).equals(pcm), true, '音频原样');
    const up = calls.slice(at).filter(c => c.url === '/v1/tools/tts').pop();
    assert.equal(JSON.parse(up.body).format, 'pcm');
    await settle();
    assert.equal(recsFrom(at).filter(x => x.p_refund === false).length, 1, '仍然正常记账');
  } finally { delete UP.tts; process.env.AI_TOOLS = ''; }
});

test('C25 search：只出站白名单字段，results 原样（url 不改写）', async () => {
  process.env.AI_TOOLS = 'search';
  const results = [{ url: 'https://news.example/a?x=1', title: 'T', snippet: 'S', rerank_score: 0.91, authority: 'high' }];
  UP.search = (req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ results })); };
  try {
    const at = calls.length;
    const r = await toolCall('search', { query: '新闻', count: 5, image: 'x', image_url: 'y', secret: 'z' });
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { results }, '原样透传');
    const up = calls.slice(at).filter(c => c.url === '/v1/tools/search').pop();
    assert.deepEqual(JSON.parse(up.body), { query: '新闻', count: 5, need_content: false }, '未知字段没有被透传');
    await settle();
    const rec = recsFrom(at).filter(x => x.p_refund === false).pop();
    assert.equal(rec.p_feat, 'search'); assert.equal(rec.p_in, 1); assert.equal(rec.p_cost, 750);
  } finally { delete UP.search; process.env.AI_TOOLS = ''; }
});

test('C26 fetch：title/content 原样，按次记账', async () => {
  process.env.AI_TOOLS = 'fetch';
  UP.fetch = (req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"title":"标题","content":"正文","extra":"丢弃"}'); };
  try {
    const at = calls.length;
    const r = await toolCall('fetch', { url: 'https://ex.example/a' });
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { title: '标题', content: '正文' });
    const up = calls.slice(at).filter(c => c.url === '/v1/tools/fetch').pop();
    assert.deepEqual(JSON.parse(up.body), { url: 'https://ex.example/a' });
    await settle();
    const rec = recsFrom(at).filter(x => x.p_refund === false).pop();
    assert.equal(rec.p_feat, 'fetch'); assert.equal(rec.p_in, 1); assert.equal(rec.p_cost, 750);
  } finally { delete UP.fetch; process.env.AI_TOOLS = ''; }
});

test('C27 ocr：按页数记账', async () => {
  process.env.AI_TOOLS = 'ocr';
  const pages = [{ index: 0, markdown: '# 一' }, { index: 1, markdown: '# 二' }];
  UP.ocr = (req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ pages, page_count: 2 })); };
  try {
    const pdf = Buffer.from('%PDF-1.7\n假装是 PDF 正文', 'latin1');
    const mp = multipart([filePart(pdf, 'a.pdf', 'application/pdf'), fieldPart('purpose', 'text_recognition')]);
    const at = calls.length;
    const r = await postMp('/?action=ocr', mp);
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { pages, page_count: 2 });
    const up = calls.slice(at).filter(c => c.url === '/v1/tools/ocr').pop();
    const parsed = L.parseMultipart(up.body, up.ct);
    assert.equal(parsed.fields.purpose, 'text_recognition');
    assert.equal(parsed.files[0].data.equals(pdf), true);
    await settle();
    const rec = recsFrom(at).filter(x => x.p_refund === false).pop();
    assert.equal(rec.p_feat, 'ocr'); assert.equal(rec.p_in, 2); assert.equal(rec.p_cost, 450, '2 页 × 225 微元');
  } finally { delete UP.ocr; process.env.AI_TOOLS = ''; }
});

// ============================================================================
// D. 失败与退款
// ============================================================================

test('D28 asr 时长超限 → 400 asr_too_long，未扣额', async () => {
  process.env.AI_TOOLS = 'asr';
  const t0 = takes();
  const long = wav({ rate: 8000, ch: 1, seconds: 121 });
  const r = await postMp('/?action=asr', multipart([filePart(long)]));
  assert.equal(r.status, 400);
  assert.equal((await r.json()).code, 'asr_too_long');
  assert.equal(takes(), t0, 'ai_take 未被调用');
  process.env.AI_TOOLS = '';
});

test('D29 asr 采样率 12345 Hz → 400 asr_bad_format，未扣额', async () => {
  process.env.AI_TOOLS = 'asr';
  const t0 = takes();
  const r = await postMp('/?action=asr', multipart([filePart(wav({ rate: 12345 }))]));
  assert.equal(r.status, 400);
  assert.equal((await r.json()).code, 'asr_bad_format');
  assert.equal(takes(), t0);
  process.env.AI_TOOLS = '';
});

test('D30 tts 计费字符超 AI_TTS_MAX_CHARS → 413，未扣额', async () => {
  process.env.AI_TOOLS = 'tts';
  process.env.AI_TTS_MAX_CHARS = '10';
  const t0 = takes();
  try {
    const r = await toolCall('tts', { text: '你好世界你好世界' });   // 16 个计费字符
    assert.equal(r.status, 413);
    assert.equal((await r.json()).code, 'tts_text_too_long');
    assert.equal(takes(), t0);
  } finally { process.env.AI_TTS_MAX_CHARS = ''; process.env.AI_TOOLS = ''; }
});

test('D31 tts 上游 400 含 Content Exists Risk → 400 tts_content_risk + refund', async () => {
  process.env.AI_TOOLS = 'tts';
  UP.tts = (req, res) => { res.writeHead(400, { 'content-type': 'application/json' }); res.end('{"error":{"message":"Content Exists Risk"}}'); };
  try {
    const at = calls.length;
    const r = await toolCall('tts', { text: '你好' });
    assert.equal(r.status, 400);
    assert.equal((await r.json()).code, 'tts_content_risk');
    await settle();
    const rs = recsFrom(at);
    assert.equal(rs.filter(x => x.p_refund === true).length, 1, '退回这一次');
    assert.equal(rs.filter(x => x.p_refund === false).length, 0, '没有成功的记账');
  } finally { delete UP.tts; process.env.AI_TOOLS = ''; }
});

test('D32 tts 截断（声明 1000 只发 500）→ 502 tts_truncated + refund，响应不是音频', async () => {
  process.env.AI_TOOLS = 'tts';
  // 先 flush 头再发 500 字节，最后断开：让 undici 在「已拿到 200 + 半截正文」处抛错，
  // 这样命中的是读流失败路径（tts_truncated），而不是「连不上服务」（upstream_unreachable）。
  UP.tts = (req, res) => {
    try {
      res.writeHead(200, { 'content-type': 'audio/wav', 'content-length': '1000' });
      res.flushHeaders();
      res.write(Buffer.alloc(500, 1));
      setTimeout(() => { try { res.destroy(); } catch (e) { /* 已断开 */ } }, 60);
    } catch (e) { /* 客户端已取消 */ }
  };
  try {
    const at = calls.length;
    const r = await toolCall('tts', { text: '你好' });
    assert.equal(r.status, 502);
    assert.equal(r.headers.get('x-ai-tool'), 'tts');
    assert.match(r.headers.get('content-type'), /application\/json/);
    assert.equal((await r.json()).code, 'tts_truncated');
    await settle();
    const rs = recsFrom(at);
    assert.equal(rs.filter(x => x.p_refund === true).length, 1);
    assert.equal(rs.filter(x => x.p_refund === false).length, 0);
  } finally { delete UP.tts; process.env.AI_TOOLS = ''; }
});

test('D32b tts 收齐越界必须显式拒绝，不得静默截断', async () => {
  process.env.AI_TOOLS = 'tts';
  process.env.AI_TTS_MAX_BYTES = '1048576';        // 1 MiB
  const big = Buffer.alloc(2 * 1024 * 1024, 7);    // 上游声明并实发 2 MiB
  UP.tts = (req, res) => {
    try { res.writeHead(200, { 'content-type': 'audio/wav', 'content-length': String(big.length) }); res.end(big); }
    catch (e) { /* 客户端已取消 */ }
  };
  try {
    const at = calls.length;
    const r = await toolCall('tts', { text: '你好' });
    assert.equal(r.status, 502);
    assert.equal(r.headers.get('x-ai-tool'), 'tts');
    assert.match(r.headers.get('content-type'), /application\/json/, '响应体是 JSON 错误，不是音频');
    assert.equal((await r.json()).code, 'tts_too_large');
    const bodyLen = Number(r.headers.get('content-length'));
    assert.notEqual(bodyLen, big.length, '反例：content-length 不等于 2 MiB');
    await settle();
    const rs = recsFrom(at);
    assert.equal(rs.filter(x => x.p_refund === true).length, 1);
    assert.equal(rs.filter(x => x.p_refund === false).length, 0, '没有成功的记账');
  } finally { delete UP.tts; process.env.AI_TTS_MAX_BYTES = ''; process.env.AI_TOOLS = ''; }
});

test('D33 search 上游 429 带 retry-after → 429 + 透出 retry-after + refund', async () => {
  process.env.AI_TOOLS = 'search';
  UP.search = (req, res) => { res.writeHead(429, { 'content-type': 'application/json', 'retry-after': '3' }); res.end('{"error":"slow down"}'); };
  try {
    const at = calls.length;
    const r = await toolCall('search', { query: 'x' });
    assert.equal(r.status, 429);
    assert.equal(r.headers.get('retry-after'), '3');
    assert.equal((await r.json()).code, 'upstream_rate_limited');
    await settle();
    const rs = recsFrom(at);
    assert.equal(rs.filter(x => x.p_refund === true).length, 1);
    assert.equal(rs.filter(x => x.p_refund === false).length, 0);
  } finally { delete UP.search; process.env.AI_TOOLS = ''; }
});

test('D34 search 空结果 → 200、不计费但计次、无 refund', async () => {
  process.env.AI_TOOLS = 'search';
  UP.search = (req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"results":[]}'); };
  try {
    const at = calls.length;
    const r = await toolCall('search', { query: '没有结果' });
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { results: [] });
    await settle();
    const rs = recsFrom(at);
    assert.equal(rs.filter(x => x.p_refund === true).length, 0, '空结果不是失败，不退款');
    const ok = rs.filter(x => x.p_refund === false).pop();
    assert.equal(ok.p_cost, 0);
    assert.equal(ok.p_feat, 'search');
  } finally { delete UP.search; process.env.AI_TOOLS = ''; }
});

test('D35 fetch 上游 403 → 422 fetch_forbidden；404 → 422 fetch_no_content，均 refund', async () => {
  process.env.AI_TOOLS = 'fetch';
  try {
    for (const [status, code] of [[403, 'fetch_forbidden'], [404, 'fetch_no_content']]) {
      UP.fetch = (req, res) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end('{"error":"nope"}'); };
      const at = calls.length;
      const r = await toolCall('fetch', { url: 'https://ex.example/a' });
      assert.equal(r.status, 422, `${status} 不该被一律映射成 502`);
      assert.equal((await r.json()).code, code);
      await settle();
      const rs = recsFrom(at);
      assert.equal(rs.filter(x => x.p_refund === true).length, 1, `${code} 必须退款`);
      assert.equal(rs.filter(x => x.p_refund === false).length, 0);
    }
  } finally { delete UP.fetch; process.env.AI_TOOLS = ''; }
});

test('D36 fetch 入参带账号密码 → 400 fetch_bad_url，未扣额', async () => {
  process.env.AI_TOOLS = 'fetch';
  const t0 = takes();
  const r = await toolCall('fetch', { url: 'https://u:p@h.example/' });
  assert.equal(r.status, 400);
  assert.equal((await r.json()).code, 'fetch_bad_url');
  assert.equal(takes(), t0);
  process.env.AI_TOOLS = '';
});

test('D37 ocr 200 但正文是 error → 502 ocr_failed + refund，响应里没有 pages', async () => {
  process.env.AI_TOOLS = 'ocr';
  UP.ocr = (req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"error":{"message":"bad"}}'); };
  try {
    const at = calls.length;
    const mp = multipart([filePart(Buffer.from('%PDF-1.7\n', 'latin1'), 'a.pdf', 'application/pdf')]);
    const r = await postMp('/?action=ocr', mp);
    assert.equal(r.status, 502);
    const j = await r.json();
    assert.equal(j.code, 'ocr_failed');
    assert.equal('pages' in j, false, '绝不能把 error 当成功返回');
    await settle();
    const rs = recsFrom(at);
    assert.equal(rs.filter(x => x.p_refund === true).length, 1);
    assert.equal(rs.filter(x => x.p_refund === false).length, 0);
  } finally { delete UP.ocr; process.env.AI_TOOLS = ''; }
});

test('D38 ocr 文件魔数不认识 → 400 ocr_bad_input，未扣额', async () => {
  process.env.AI_TOOLS = 'ocr';
  const t0 = takes();
  const r = await postMp('/?action=ocr', multipart([filePart(Buffer.from('这是纯文本，不是文档', 'utf8'), 'a.txt', 'text/plain')]));
  assert.equal(r.status, 400);
  assert.equal((await r.json()).code, 'ocr_bad_input');
  assert.equal(takes(), t0);
  process.env.AI_TOOLS = '';
});

test('D39 上游挂起 + AI_TOOL_TIMEOUT_MS=5000 → 504 upstream_timeout + refund（timedOut 标志位）', { timeout: 20000 }, async () => {
  process.env.AI_TOOLS = 'search';
  process.env.AI_TOOL_TIMEOUT_MS = '5000';   // 规格区间下限就是 5000，写更小的值会被夹到 5000，假装「快速触发」是假的
  UP.search = () => { /* 永不响应 */ };
  try {
    const t0 = takes(), at = calls.length, started = Date.now();
    const r = await toolCall('search', { query: 'x' });
    const ms = Date.now() - started;
    assert.equal(r.status, 504, '确实是超时，而不是客户端取消导致的空响应');
    assert.equal((await r.json()).code, 'upstream_timeout');
    assert.ok(ms >= 4500, `真的等了约 5 秒（实际 ${ms}ms）`);
    assert.equal(takes() - t0, 1, '只发生一次 ai_take');
    await settle();
    const rs = recsFrom(at);
    assert.equal(rs.filter(x => x.p_refund === true).length, 1);
    assert.equal(rs.filter(x => x.p_refund === false).length, 0);
  } finally { delete UP.search; process.env.AI_TOOL_TIMEOUT_MS = ''; process.env.AI_TOOLS = ''; }
});

test('D40 asr 超过 AI_ASR_MAX_BYTES → 413 too_large，用 content-length 直接拒', async () => {
  process.env.AI_TOOLS = 'asr';
  process.env.AI_ASR_MAX_BYTES = '1048576';   // 下限
  const t0 = takes();
  try {
    // bodyCap(asr) = 1048576 + 65536；声明超出一个多出 64 KiB 的体量，读体前就被拒
    const bulk = Buffer.alloc(1200000, 0);
    const r = await F('/?action=asr', { method: 'POST', headers: { ...AUTH, 'content-type': 'multipart/form-data; boundary=' + B }, body: bulk });
    assert.equal(r.status, 413);
    const j = await r.json();
    assert.equal(j.code, 'too_large');
    assert.equal(takes(), t0, '未扣额');
  } finally { process.env.AI_ASR_MAX_BYTES = ''; process.env.AI_TOOLS = ''; }
});

// ============================================================================
// E. 兼容性收尾
// ============================================================================

test('E41 跑完 A–D 后同一进程里 chat 仍 200（工具分支没污染缓存与读体状态）', async () => {
  process.env.AI_TOOLS = 'all';
  try {
    const at = calls.length;
    const r = await postJson('/', { messages: [{ role: 'user', content: 'hi' }] });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('x-ai-format'), 'openai');
    assert.equal(r.headers.get('x-ai-tool'), null, 'chat 不带工具归因头');
    assert.match(await r.text(), /你好/);
    const up = JSON.parse(calls.slice(at).filter(c => c.url === '/v1/chat/completions').pop().body);
    assert.equal(up.action, undefined);
    assert.equal((await F('/', { headers: AUTH })).status, 200, 'GET 仍正常');
  } finally { process.env.AI_TOOLS = ''; }
});
