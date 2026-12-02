// v3.4 平台能力客户端契约测试（R15–R17 客户端 + R18 fail-closed）。
// 覆盖：能力判定 12 条、请求构造 10 条、前置校验 5 条、响应与错误映射 9 条、取消 1 条 = 37 条。
// 全部用 mockFetch / 注入 ep，不发真实网络请求；ai-tools.js 不碰 DOM，测试也不需要 DOM 壳子。
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TOOL_ACTIONS, HARD_LIMITS, actionUrl, billedChars, toolErrorText, toolResultError, toolDisabledReason,
  asr, tts, search, fetchPage, ocr
} from '../src/core/ai-tools.js';
import {
  toolCaps, asrCapability, ttsCapability, audioCapability, __setAudioCapabilityForTest,
  TOOL_DISABLED_REASON, TOOL_REASON, AUDIO_DISABLED_REASON
} from '../src/core/ai-capability.js';

const EP = { url: 'https://x.test/lh-ai', headers: { authorization: 'Bearer tok', 'x-user-token': 'tok' } };
const INFO = {
  tools: {
    asr: { ok: true, maxSeconds: 120, maxBytes: 8388608, formats: ['wav', 'ogg'] },
    tts: { ok: true, maxChars: 10000, maxBytes: 25165824, voices: ['stella', 'tide'], formats: ['wav', 'pcm'] },
    search: { ok: true, maxCount: 50 },
    fetch: { ok: true },
    ocr: { ok: true, maxPages: 1000, maxBytes: 20971520, purposes: ['text_recognition', 'rich_layout_recognition'] }
  }
};
const ALL = toolCaps(INFO);
const NONE = toolCaps({});

function mockFetch(t, fn) {
  const old = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => { calls.push({ url, init }); return fn(url, init); };
  t.after(() => { globalThis.fetch = old; });
  return calls;
}
const json = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...extra } });
const wavBlob = (bytes = 8) => new Blob([new Uint8Array(bytes)], { type: 'audio/wav' });

/* ================= A. 能力判定（纯函数，12 条） ================= */

test('1 无参 / null / 空对象：五项全不可用，且原因非空、两两不同', () => {
  for (const info of [undefined, null, {}]) {
    const caps = toolCaps(info);
    for (const name of TOOL_ACTIONS) {
      assert.equal(caps[name].ok, false, `${name} 必须 fail-closed`);
      assert.equal(typeof caps[name].reason, 'string');
      assert.ok(caps[name].reason.length > 0, `${name} 必须给出原因`);
    }
    const reasons = TOOL_ACTIONS.map(n => caps[n].reason);
    assert.equal(new Set(reasons).size, 5, '五项原因必须两两不同，用户才能分辨是哪一项没开');
  }
});

test('2 tools 为 null / 数组 / 字符串：五项全不可用', () => {
  for (const tools of [null, [], 'x', 0, false]) {
    const caps = toolCaps({ tools });
    for (const name of TOOL_ACTIONS) assert.equal(caps[name].ok, false, `${JSON.stringify(tools)} → ${name} 必须不可用`);
  }
});

test('3 tools 为空对象：五项全不可用', () => {
  const caps = toolCaps({ tools: {} });
  for (const name of TOOL_ACTIONS) assert.equal(caps[name].ok, false);
});

test('4 tools.asr 为 {}（缺 ok）：asr 不可用', () => {
  assert.equal(toolCaps({ tools: { asr: {} } }).asr.ok, false);
});

test('5 tools.asr.ok 为字符串 "true"：不算可用（严格比较）', () => {
  assert.equal(toolCaps({ tools: { asr: { ok: 'true' } } }).asr.ok, false);
});

test('6 tools.asr.ok 为 1 / "yes"：不算可用', () => {
  assert.equal(toolCaps({ tools: { asr: { ok: 1 } } }).asr.ok, false);
  assert.equal(toolCaps({ tools: { asr: { ok: 'yes' } } }).asr.ok, false);
});

test('7 完整声明：asr 可用，三个上限原样带出', () => {
  const caps = toolCaps({ tools: { asr: { ok: true, maxSeconds: 120, maxBytes: 8388608, formats: ['wav', 'ogg'] } } });
  assert.equal(caps.asr.ok, true);
  assert.equal(caps.asr.reason, '');
  assert.equal(caps.asr.maxSeconds, 120);
  assert.equal(caps.asr.maxBytes, 8388608);
  assert.deepEqual(caps.asr.formats, ['wav', 'ogg']);
});

test('8 服务端把上限调大：夹回本地硬上限（产品承诺 ≤ 实际执行）', () => {
  const caps = toolCaps({ tools: { asr: { ok: true, maxSeconds: 99999, maxBytes: 1e12 } } });
  assert.equal(caps.asr.maxSeconds, HARD_LIMITS.asrMaxSeconds);
  assert.equal(caps.asr.maxBytes, HARD_LIMITS.asrMaxBytes);
  const big = toolCaps({ tools: { ocr: { ok: true, maxPages: 1e9, maxBytes: 1e15 } } });
  assert.equal(big.ocr.maxPages, HARD_LIMITS.ocrMaxPages);
  assert.equal(big.ocr.maxBytes, HARD_LIMITS.ocrMaxBytes);
  const many = toolCaps({ tools: { search: { ok: true, maxCount: 999 } } });
  assert.equal(many.search.maxCount, HARD_LIMITS.searchMaxCount);
});

test('9 非数字 / null / 字符串形式的枚举：全部回落硬上限', () => {
  const caps = toolCaps({ tools: { asr: { ok: true, maxSeconds: '120', maxBytes: null, formats: 'wav' } } });
  assert.equal(caps.asr.maxSeconds, HARD_LIMITS.asrMaxSeconds);
  assert.equal(caps.asr.maxBytes, HARD_LIMITS.asrMaxBytes);
  assert.deepEqual(caps.asr.formats, ['wav', 'ogg']);
  const t2 = toolCaps({ tools: { tts: { ok: true, voices: ['nope'], formats: [] } } });
  assert.deepEqual(t2.tts.voices, ['stella', 'tide']);
  assert.deepEqual(t2.tts.formats, ['wav', 'pcm']);
});

test('10 只开 asr：其余四项仍不可用', () => {
  const caps = toolCaps({ tools: { asr: { ok: true } } });
  assert.equal(caps.asr.ok, true);
  for (const name of ['tts', 'search', 'fetch', 'ocr']) assert.equal(caps[name].ok, false, name);
});

test('11 tools 里混入未知键：不抛错、被忽略', () => {
  const caps = toolCaps({ tools: { asr: { ok: true }, foo: { ok: true } } });
  assert.equal(caps.asr.ok, true);
  assert.equal(Object.prototype.hasOwnProperty.call(caps, 'foo'), false);
  assert.deepEqual(Object.keys(caps).sort(), ['asr', 'fetch', 'ocr', 'search', 'tts']);
});

test('12 五项 ok:false 时 reason 两两不同，且都不是通用兜底句', () => {
  const caps = toolCaps({ tools: {} });
  const reasons = TOOL_ACTIONS.map(n => caps[n].reason);
  assert.equal(new Set(reasons).size, 5);
  for (const name of TOOL_ACTIONS) {
    assert.equal(caps[name].reason, TOOL_REASON[name], `${name} 必须用专属原因`);
    assert.notEqual(caps[name].reason, TOOL_DISABLED_REASON);
  }
  // 聚合能力与细分能力同源
  assert.deepEqual(asrCapability({ tools: {} }), { ok: false, reason: TOOL_REASON.asr });
  assert.deepEqual(ttsCapability({ tools: {} }), { ok: false, reason: TOOL_REASON.tts });
  assert.deepEqual(audioCapability({ tools: {} }), { ok: false, reason: AUDIO_DISABLED_REASON });
  // 服务端自定义 reason 优先
  assert.deepEqual(asrCapability({ tools: { asr: { ok: false, reason: '管理员临时关闭了语音转写' } } }),
    { ok: false, reason: '管理员临时关闭了语音转写' });
});

/* ================= B. 请求构造（10 条） ================= */

test('13 actionUrl 对裸地址只加一个 ?action=', () => {
  assert.equal(actionUrl('https://x.test/y/lh-ai', 'asr'), 'https://x.test/y/lh-ai?action=asr');
});

test('14 actionUrl 保留已有的 ?webfn=true，且只有一个 ?', () => {
  const got = actionUrl('https://x.test/v1/functions/lh-ai?webfn=true', 'tts');
  assert.equal(got, 'https://x.test/v1/functions/lh-ai?webfn=true&action=tts');
  assert.equal((got.match(/\?/g) || []).length, 1, '派生分支自带 query，绝不能拼出第二个 ?');
  assert.ok(got.includes('webfn=true'), '原有参数不能被吃掉');
});

test('15 actionUrl 覆盖已有的 action，不重复', () => {
  const got = actionUrl('https://x.test/y?action=chat', 'search');
  assert.equal(got, 'https://x.test/y?action=search');
  assert.equal((got.match(/action=/g) || []).length, 1);
});

test('16 asr：FormData 含 file，且不手写 content-type（boundary 由浏览器生成）', async t => {
  const calls = mockFetch(t, () => json({ request_id: 'r', text: '你好', duration_ms: 1200 }));
  const r = await asr(wavBlob(), { ep: EP, caps: ALL });
  assert.equal(r.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://x.test/lh-ai?action=asr');
  assert.equal(calls[0].init.method, 'POST');
  assert.ok(calls[0].init.body instanceof FormData, 'asr 必须用 multipart');
  assert.ok(calls[0].init.body.has('file'));
  const keys = Object.keys(calls[0].init.headers).map(k => k.toLowerCase());
  assert.ok(!keys.includes('content-type'), '手写 content-type 会破坏 multipart boundary');
  assert.equal(calls[0].init.headers.authorization, 'Bearer tok', '必须带用户令牌');
  assert.equal(calls[0].init.headers['x-user-token'], 'tok');
});

test('17 tts：JSON 体的键集合恰为四个字段，filter_markdown 为 true', async t => {
  const calls = mockFetch(t, () => new Response(new Uint8Array([1, 2, 3, 4]), { headers: { 'content-type': 'audio/wav', 'content-length': '4' } }));
  const r = await tts('你好', { ep: EP, caps: ALL });
  assert.equal(r.ok, true);
  const body = JSON.parse(calls[0].init.body);
  assert.deepEqual(Object.keys(body).sort(), ['filter_markdown', 'format', 'text', 'voice_id']);
  assert.equal(body.filter_markdown, true);
  assert.equal(body.voice_id, 'stella');
  assert.equal(body.format, 'wav');
  assert.match(calls[0].init.headers['content-type'], /application\/json/);
});

test('18 tts 传非法 voiceId / format：回落第一个合法值，请求里不是非法值', async t => {
  const calls = mockFetch(t, () => new Response(new Uint8Array([1]), { headers: { 'content-type': 'audio/wav', 'content-length': '1' } }));
  await tts('你好', { ep: EP, caps: ALL, voiceId: 'x', format: 'mp3' });
  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.voice_id, 'stella');
  assert.equal(body.format, 'wav');
  assert.notEqual(body.voice_id, 'x');
  assert.notEqual(body.format, 'mp3');
});

test('19 search：body 为 {query, count:10, need_content:false}', async t => {
  const calls = mockFetch(t, () => json({ results: [] }));
  await search('q', { ep: EP, caps: ALL });
  assert.deepEqual(JSON.parse(calls[0].init.body), { query: 'q', count: 10, need_content: false });
});

test('20 fetchPage：body 恰为 {url}', async t => {
  const calls = mockFetch(t, () => json({ title: 't', content: '正文' }));
  const r = await fetchPage('https://a.test/b', { ep: EP, caps: ALL });
  assert.equal(r.ok, true);
  assert.deepEqual(JSON.parse(calls[0].init.body), { url: 'https://a.test/b' });
});

test('21 ocr：FormData 含 file 与指定 purpose', async t => {
  const calls = mockFetch(t, () => json({ page_count: 1, pages: [{ text: '甲' }] }));
  const file = new Blob([new Uint8Array([0x25, 0x50, 0x44, 0x46])], { type: 'application/pdf' });
  const r = await ocr(file, { ep: EP, caps: ALL, purpose: 'rich_layout_recognition' });
  assert.equal(r.ok, true);
  assert.ok(calls[0].init.body instanceof FormData);
  assert.equal(calls[0].init.body.get('purpose'), 'rich_layout_recognition');
  assert.ok(calls[0].init.body.has('file'));
  assert.ok(!Object.keys(calls[0].init.headers).map(k => k.toLowerCase()).includes('content-type'));
});

test('22 ocr 不传 purpose：缺省 text_recognition', async t => {
  const calls = mockFetch(t, () => json({ page_count: 1, pages: [] }));
  await ocr(new Blob([new Uint8Array([1])]), { ep: EP, caps: ALL });
  assert.equal(calls[0].init.body.get('purpose'), 'text_recognition');
});

/* ================= C. 前置校验（不发请求，5 条） ================= */

test('23 asr 传 9 MiB：too_large，fetch 未被调用', async t => {
  const calls = mockFetch(t, () => json({}));
  const r = await asr(new Blob([new Uint8Array(9 * 1024 * 1024)]), { ep: EP, caps: ALL });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'too_large');
  assert.equal(calls.length, 0, '超限必须在发请求之前拦下');
});

test('24 tts 传 6000 个汉字（12000 计费字符）：tts_text_too_long，fetch 未被调用', async t => {
  const calls = mockFetch(t, () => json({}));
  const text = '汉'.repeat(6000);
  assert.equal(billedChars(text), 12000);
  const r = await tts(text, { ep: EP, caps: ALL });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'tts_text_too_long');
  assert.match(r.error, /10000/);
  assert.equal(calls.length, 0);
});

test('25 tts 空文本 / 纯空白：bad_request', async t => {
  const calls = mockFetch(t, () => json({}));
  for (const text of ['', '   ', null, undefined]) {
    const r = await tts(text, { ep: EP, caps: ALL });
    assert.equal(r.ok, false, JSON.stringify(text));
    assert.equal(r.code, 'bad_request');
  }
  assert.equal(calls.length, 0);
});

test('26 search 空 query：search_bad_query，fetch 未被调用', async t => {
  const calls = mockFetch(t, () => json({}));
  const r = await search('   ', { ep: EP, caps: ALL });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'search_bad_query');
  assert.equal(calls.length, 0);
});

test('27 能力未开时五个动作都返回 tool_disabled，且一次 fetch 都不发', async t => {
  const calls = mockFetch(t, () => json({}));
  const file = new Blob([new Uint8Array([1])]);
  const results = [
    await asr(wavBlob(), { ep: EP, caps: NONE }),
    await tts('你好', { ep: EP, caps: NONE }),
    await search('q', { ep: EP, caps: NONE }),
    await fetchPage('https://a.test/b', { ep: EP, caps: NONE }),
    await ocr(file, { ep: EP, caps: NONE })
  ];
  for (const r of results) {
    assert.equal(r.ok, false);
    assert.equal(r.code, 'tool_disabled');
  }
  assert.equal(calls.length, 0, '能力未开时绝不能发出任何网络请求');
  assert.equal(results[0].error, TOOL_REASON.asr, 'tool_disabled 的文案必须说明是哪一项没开');
  assert.equal(results[1].error, TOOL_REASON.tts);
});

/* ================= D. 响应与错误映射（9 条） ================= */

test('28 asr 返回空 text：仍是成功（空文本合法，不判错）', async t => {
  mockFetch(t, () => json({ request_id: 'r', text: '', duration_ms: 1200 }));
  const r = await asr(wavBlob(), { ep: EP, caps: ALL });
  assert.equal(r.ok, true);
  assert.equal(r.text, '');
  assert.equal(r.durationMs, 1200);
});

test('29 search 返回空数组：成功，results 长度为 0（空结果不计费）', async t => {
  mockFetch(t, () => json({ results: [] }));
  const r = await search('q', { ep: EP, caps: ALL });
  assert.equal(r.ok, true);
  assert.equal(r.results.length, 0);
});

test('30 tts 返回音频且 content-length 与 body 一致：成功', async t => {
  const bytes = new Uint8Array([82, 73, 70, 70, 1, 2, 3, 4]);
  mockFetch(t, () => new Response(bytes, { headers: { 'content-type': 'audio/wav', 'content-length': String(bytes.length), 'x-ai-billed-chars': '4' } }));
  const r = await tts('你好', { ep: EP, caps: ALL });
  assert.equal(r.ok, true);
  assert.equal(r.blob.size, bytes.length);
  assert.equal(r.billedChars, 4, '服务端给了计费字符就用它');
});

test('31 tts 的 content-length 与实收不一致：判 tts_truncated（截断即失败）', async t => {
  mockFetch(t, () => new Response(new Uint8Array(50), { headers: { 'content-type': 'audio/wav', 'content-length': '100' } }));
  const r = await tts('你好', { ep: EP, caps: ALL });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'tts_truncated');
});

test('32 tts 返回 JSON 错误（内容审核）：透传 code 与 error', async t => {
  mockFetch(t, () => json({ code: 'tts_content_risk', error: '这段文字没有通过内容审核，换一种说法再试' }, 400));
  const r = await tts('你好', { ep: EP, caps: ALL });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'tts_content_risk');
  assert.equal(r.error, '这段文字没有通过内容审核，换一种说法再试');
});

test('33 响应体是 HTML（网关前挂了错误页）：归 upstream_bad_gateway，不抛 SyntaxError', async t => {
  mockFetch(t, () => new Response('<html>502 Bad Gateway</html>', { status: 502, headers: { 'content-type': 'text/html' } }));
  const r = await search('q', { ep: EP, caps: ALL });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'upstream_bad_gateway');
  assert.equal(r.error, '上游服务暂时不可用，请稍后再试');
});

test('34 ocr 上游 200 但正文带 error：必须判 ocr_failed，不能当成功', async t => {
  mockFetch(t, () => json({ error: '文档已加密', pages: [] }));
  const r = await ocr(new Blob([new Uint8Array([1])]), { ep: EP, caps: ALL });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'ocr_failed');
  assert.match(r.error, /文档已加密/);
});

test('35 ocr 缺 pages 数组：upstream_bad_gateway；空文本页仍是成功', async t => {
  mockFetch(t, () => json({ page_count: 1, pages: 'nope' }));
  const bad = await ocr(new Blob([new Uint8Array([1])]), { ep: EP, caps: ALL });
  assert.equal(bad.ok, false);
  assert.equal(bad.code, 'upstream_bad_gateway');

  mockFetch(t, () => json({ object: 'pdf', page_count: 2, pages: [{ text: '' }, { text: '' }] }));
  const ok = await ocr(new Blob([new Uint8Array([1])]), { ep: EP, caps: ALL });
  assert.equal(ok.ok, true);
  assert.equal(ok.text, '');
  assert.equal(ok.pageCount, 2);
});

test('36 错误码 → 用户文案逐条映射（tool_disabled / upstream_* / quota / 未知码）', () => {
  // tool_disabled 不是「上游故障」，也不能提示用户重试
  assert.equal(toolErrorText('tool_disabled'), '平台还没有开放这个能力');
  assert.doesNotMatch(toolErrorText('tool_disabled'), /重试/);
  // 上游四条合并成同一句（用户不需要分辨）
  for (const code of ['upstream_bad_gateway', 'upstream_timeout', 'upstream_unreachable', 'upstream_unavailable']) {
    assert.equal(toolErrorText(code), '上游服务暂时不可用，请稍后再试', code);
  }
  // 上游鉴权/额度是我们的问题，不能让用户重试
  assert.match(toolErrorText('upstream_bad_request'), /需要管理员处理/);
  assert.doesNotMatch(toolErrorText('upstream_bad_request'), /请稍后再试/);
  // 额度耗尽：服务端文案是唯一来源，必须逐字透传
  const quota = '今天的 30 次免费额度用完了，明天再来；也可以在设置里换成自己的 Key。';
  assert.equal(toolErrorText('quota_exhausted', quota), quota);
  // A 类但服务端没给中文 → 兜底，不得返回空串
  assert.equal(toolErrorText('asr_bad_format', ''), '平台能力暂时不可用，请稍后再试');
  // 未知 code → 兜底 + 不抛错
  assert.equal(toolErrorText('some_future_code'), '平台能力暂时不可用，请稍后再试');
  assert.equal(toolErrorText(''), '平台能力暂时不可用，请稍后再试');
  // 取消静默
  assert.equal(toolErrorText('aborted'), '');
  // 展示长度上限 200 字
  assert.equal(toolErrorText('quota_exhausted', 'x'.repeat(500)).length, 200);
  // toolResultError 对非 JSON 载荷也要给出 code + 文案
  assert.deepEqual(toolResultError(502, '<html>oops</html>'), { ok: false, code: 'upstream_bad_gateway', error: '上游服务暂时不可用，请稍后再试' });
  assert.equal(toolResultError(400, { code: 'fetch_forbidden', error: '这个地址被安全策略拦截，换一个来源' }).error, '这个地址被安全策略拦截，换一个来源');
  assert.equal(toolDisabledReason('search'), TOOL_REASON.search);
});

/* ================= E. 取消（1 条） ================= */

test('37 传入已 abort 的 signal：立即返回 aborted，fetch 未被调用', async t => {
  const calls = mockFetch(t, () => json({}));
  const ctl = new AbortController();
  ctl.abort();
  const file = new Blob([new Uint8Array([1])]);
  const results = [
    await asr(wavBlob(), { ep: EP, caps: ALL, signal: ctl.signal }),
    await tts('你好', { ep: EP, caps: ALL, signal: ctl.signal }),
    await search('q', { ep: EP, caps: ALL, signal: ctl.signal }),
    await fetchPage('https://a.test/b', { ep: EP, caps: ALL, signal: ctl.signal }),
    await ocr(file, { ep: EP, caps: ALL, signal: ctl.signal })
  ];
  for (const r of results) {
    assert.equal(r.ok, false);
    assert.equal(r.code, 'aborted');
    assert.equal(r.error, '', '取消不弹提示');
  }
  assert.equal(calls.length, 0);
});

/* ================= 补充：端点获取失败与真实取消 ================= */

test('38 未登录 / 站点没接平台模型时：不抛错，返回服务端中文原因', async t => {
  const calls = mockFetch(t, () => json({}));
  // 不传 ep → 走 cloud.aiEndpoint()；本测试环境 HOSTED=false，必然抛「这个网站没有提供平台模型」
  const r = await search('q', { caps: ALL });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'not_configured');
  assert.ok(r.error.length > 0, '必须把服务端的中文原因给用户，不能是空串');
  assert.equal(calls.length, 0);
});

test('39 请求中途 abort：返回 aborted，不抛 AbortError', async t => {
  const ctl = new AbortController();
  mockFetch(t, () => { ctl.abort(); const e = new Error('aborted'); e.name = 'AbortError'; throw e; });
  const r = await search('q', { ep: EP, caps: ALL, signal: ctl.signal });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'aborted');
});

test('40 网络异常（非 abort）：归 upstream_unreachable，不抛', async t => {
  mockFetch(t, () => { throw new TypeError('Failed to fetch'); });
  const r = await search('q', { ep: EP, caps: ALL });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'upstream_unreachable');
  assert.equal(r.error, '上游服务暂时不可用，请稍后再试');
});

test('41 fetchPage 的 URL 前置校验：非 http(s) / 带用户名密码 / 超长 一律 fetch_bad_url', async t => {
  const calls = mockFetch(t, () => json({}));
  for (const url of ['file:///etc/passwd', 'javascript:alert(1)', 'ftp://x/y', 'https://user:pa@a.test/b', `https://a.test/${'x'.repeat(9000)}`, '']) {
    const r = await fetchPage(url, { ep: EP, caps: ALL });
    assert.equal(r.ok, false, url);
    assert.equal(r.code, 'fetch_bad_url', url);
  }
  assert.equal(calls.length, 0);
});

test('42 计费字符与官方口径一致：汉字×2、其它×1', () => {
  assert.equal(billedChars(''), 0);
  assert.equal(billedChars('ab'), 2);
  assert.equal(billedChars('你好'), 4);
  assert.equal(billedChars('你好abc'), 7);
  assert.equal(billedChars('，。！'), 3, '中文标点不在汉字区间，按 1 计');
  assert.equal(billedChars(null), 0);
  assert.equal(billedChars(123), 3, '非字符串也要能算，不能抛');
});

test('43 能力全开时，__setAudioCapabilityForTest 的复位态仍按云端声明判定', () => {
  __setAudioCapabilityForTest(null);
  assert.deepEqual(audioCapability(INFO), { ok: true, reason: '' });
  assert.deepEqual(audioCapability({ tools: { asr: { ok: true } } }), { ok: true, reason: '' });
  assert.deepEqual(audioCapability({ tools: { tts: { ok: true } } }), { ok: true, reason: '' });
  assert.deepEqual(audioCapability({ tools: { search: { ok: true } } }), { ok: false, reason: AUDIO_DISABLED_REASON });
  // 无参（agentui.js:457 的现有调用形态）必须仍是不可用：fail-closed
  assert.deepEqual(audioCapability(), { ok: false, reason: AUDIO_DISABLED_REASON });
});
