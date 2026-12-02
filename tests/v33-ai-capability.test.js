// R7 / R18 平台能力判断：纯函数契约测试（无 DOM、无网络、无副作用）。
// 覆盖「可用 / 不可用 / 字段缺失 / 字段异常 / 注入替身」五类输入，
// 并锁定统一文案常量与「能力只由云端声明决定」这一事实。
// R18 变更：音频不再恒不可用，改由云端 tools.asr / tools.tts 逐项声明；
//           图片结论不变（visionModels ∩ models），只是原因文案不再把音频拖进同一句。
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TRIAL_MODEL, MEDIA_DISABLED_REASON, TOOL_DISABLED_REASON, AUDIO_DISABLED_REASON,
  PLATFORM_AI_COPY, TEXT_DISABLED_REASON, TOOL_REASON, TOOL_ACTIONS,
  textCapability, imageCapability, audioCapability, asrCapability, ttsCapability, toolCaps,
  __setAudioCapabilityForTest, platformModel
} from '../src/core/ai-capability.js';

const HOSTED = { models: ['deepseek-v4-flash'], visionModels: [], day: 1, dayLimit: 5, month: 2, monthLimit: 30 };
const WITH_TOOLS = {
  ...HOSTED,
  tools: {
    asr: { ok: true, maxSeconds: 120, maxBytes: 8388608, formats: ['wav', 'ogg'] },
    tts: { ok: true, maxChars: 10000, voices: ['stella', 'tide'], formats: ['wav', 'pcm'] },
    search: { ok: true, maxCount: 50 },
    fetch: { ok: true },
    ocr: { ok: true, maxPages: 1000, purposes: ['text_recognition', 'rich_layout_recognition'] }
  }
};

test('textCapability 只认 models[0]：有模型即可用，缺失/空/非数组一律不可用', () => {
  assert.deepEqual(textCapability(HOSTED), { ok: true, reason: '' });
  assert.deepEqual(textCapability(), { ok: false, reason: TEXT_DISABLED_REASON });
  assert.deepEqual(textCapability({}), { ok: false, reason: TEXT_DISABLED_REASON });
  assert.deepEqual(textCapability({ models: [] }), { ok: false, reason: TEXT_DISABLED_REASON });
  assert.deepEqual(textCapability({ models: 'deepseek-v4-flash' }), { ok: false, reason: TEXT_DISABLED_REASON });
  assert.deepEqual(textCapability({ models: ['', null, 0] }), { ok: false, reason: TEXT_DISABLED_REASON });
  assert.deepEqual(textCapability(null, { audioBase: 'https://x/v1' }), { ok: false, reason: TEXT_DISABLED_REASON });
});

test('imageCapability 用 visionModels ∩ models 判定，不看模型名、不看本机配置（R18 结论不变）', () => {
  // 云函数明确声明了视觉模型，且它确实在 models 里 → 可用
  assert.deepEqual(imageCapability({ models: ['m1', 'm2'], visionModels: ['m2'] }), { ok: true, reason: '' });
  // visionModels 为空：本轮的事实，必须不可用
  assert.deepEqual(imageCapability(HOSTED), { ok: false, reason: MEDIA_DISABLED_REASON });
  // visionModels 缺失 / 非数组 / 空串
  assert.deepEqual(imageCapability({ models: ['m1'] }), { ok: false, reason: MEDIA_DISABLED_REASON });
  assert.deepEqual(imageCapability({ models: ['m1'], visionModels: 'm1' }), { ok: false, reason: MEDIA_DISABLED_REASON });
  assert.deepEqual(imageCapability({ models: ['m1'], visionModels: [] }), { ok: false, reason: MEDIA_DISABLED_REASON });
  // 有 visionModels 但与 models 无交集 → 不可用（不做名字猜测）
  assert.deepEqual(imageCapability({ models: ['m1'], visionModels: ['gpt-4o'] }), { ok: false, reason: MEDIA_DISABLED_REASON });
  // 本机旧配置不能打开平台图片能力
  assert.deepEqual(imageCapability(HOSTED, { audioModel: 'qwen-audio', vision: true }), { ok: false, reason: MEDIA_DISABLED_REASON });
  assert.deepEqual(imageCapability(), { ok: false, reason: MEDIA_DISABLED_REASON });
  // R18：即便云端把五项工具全开，图片也不因此解禁（两套判据互不影响）
  assert.deepEqual(imageCapability(WITH_TOOLS), { ok: false, reason: MEDIA_DISABLED_REASON });
});

test('audioCapability 是无参 fail-closed 的聚合：云端没声明 tools 就不可用', () => {
  __setAudioCapabilityForTest(null);
  for (const args of [[], [HOSTED], [HOSTED, { audioBase: 'https://x/v1', audioModel: 'qwen-audio' }], [undefined, undefined]]) {
    assert.deepEqual(audioCapability(...args), { ok: false, reason: AUDIO_DISABLED_REASON });
  }
  // 云端只开 search / fetch / ocr：音频聚合仍是不可用
  assert.deepEqual(audioCapability({ tools: { search: { ok: true }, fetch: { ok: true }, ocr: { ok: true } } }),
    { ok: false, reason: AUDIO_DISABLED_REASON });
});

test('audioCapability 是「转写或合成任一可用」的聚合，但录音门禁必须用 asrCapability', () => {
  __setAudioCapabilityForTest(null);
  assert.deepEqual(audioCapability(WITH_TOOLS), { ok: true, reason: '' });
  // 只有合成可用：聚合显示可用，但转写仍不可用 —— 这两条不能混
  const ttsOnly = { tools: { tts: { ok: true } } };
  assert.deepEqual(audioCapability(ttsOnly), { ok: true, reason: '' });
  assert.deepEqual(asrCapability(ttsOnly), { ok: false, reason: TOOL_REASON.asr });
  assert.deepEqual(ttsCapability(ttsOnly), { ok: true, reason: '' });
  // 反过来：只有转写可用
  const asrOnly = { tools: { asr: { ok: true } } };
  assert.deepEqual(audioCapability(asrOnly), { ok: true, reason: '' });
  assert.deepEqual(asrCapability(asrOnly), { ok: true, reason: '' });
  assert.deepEqual(ttsCapability(asrOnly), { ok: false, reason: TOOL_REASON.tts });
  // 细项不可用时，原因必须是该项专属说法，不能是图片文案
  assert.notEqual(asrCapability({}).reason, MEDIA_DISABLED_REASON);
  assert.notEqual(ttsCapability({}).reason, MEDIA_DISABLED_REASON);
});

test('__setAudioCapabilityForTest 只影响测试路径，复位后按云端声明判定', () => {
  try {
    __setAudioCapabilityForTest(() => ({ ok: true, reason: '' }));
    assert.deepEqual(audioCapability(), { ok: true, reason: '' });
    // 注入替身抛错时也不得抛到调用方（Agent 录音前调用不能被异常打断），且文案不能串成图片
    __setAudioCapabilityForTest(() => { throw new Error('boom'); });
    assert.deepEqual(audioCapability(), { ok: false, reason: AUDIO_DISABLED_REASON });
    // 非法返回值同样收敛成不可用
    __setAudioCapabilityForTest(() => undefined);
    assert.deepEqual(audioCapability(), { ok: false, reason: AUDIO_DISABLED_REASON });
    __setAudioCapabilityForTest(() => ({ ok: false }));
    assert.deepEqual(audioCapability(), { ok: false, reason: AUDIO_DISABLED_REASON });
  } finally {
    __setAudioCapabilityForTest(null);
  }
  // 复位后语义立即恢复：无参仍不可用，带云端声明则按声明
  assert.deepEqual(audioCapability(), { ok: false, reason: AUDIO_DISABLED_REASON });
  assert.deepEqual(audioCapability(WITH_TOOLS), { ok: true, reason: '' });
});

test('toolCaps 是 fail-closed 的唯一判据：缺 tools 字段即五项全不可用', () => {
  for (const info of [undefined, null, {}, { tools: null }, { tools: [] }, { tools: 'x' }, HOSTED]) {
    const caps = toolCaps(info);
    for (const name of TOOL_ACTIONS) {
      assert.equal(caps[name].ok, false, `${JSON.stringify(info)} → ${name}`);
      assert.equal(typeof caps[name].reason, 'string');
      assert.ok(caps[name].reason.length > 0);
    }
  }
  // 只有严格 ok === true 才算可用
  for (const bad of [{}, { ok: false }, { ok: 1 }, { ok: 'true' }, { ok: 'yes' }, null, []]) {
    assert.equal(toolCaps({ tools: { asr: bad } }).asr.ok, false, JSON.stringify(bad));
  }
  // 全开时五项都可用，且 reason 为空
  const caps = toolCaps(WITH_TOOLS);
  for (const name of TOOL_ACTIONS) {
    assert.equal(caps[name].ok, true, name);
    assert.equal(caps[name].reason, '', name);
  }
});

test('toolCaps 的生效上限 = min(服务端, 本地硬上限)，服务端调大无效', () => {
  const big = toolCaps({ tools: { asr: { ok: true, maxSeconds: 99999, maxBytes: 1e12 }, search: { ok: true, maxCount: 999 }, tts: { ok: true, maxChars: 1e9 } } });
  assert.equal(big.asr.maxSeconds, 120);
  assert.equal(big.asr.maxBytes, 8 * 1024 * 1024);
  assert.equal(big.search.maxCount, 50);
  assert.equal(big.tts.maxChars, 10000);
  // 服务端调小时以服务端为准
  const small = toolCaps({ tools: { asr: { ok: true, maxSeconds: 30 }, search: { ok: true, maxCount: 5 } } });
  assert.equal(small.asr.maxSeconds, 30);
  assert.equal(small.search.maxCount, 5);
  // 非法值回落硬上限
  const bad = toolCaps({ tools: { asr: { ok: true, maxSeconds: '120', maxBytes: null }, ocr: { ok: true, maxPages: NaN } } });
  assert.equal(bad.asr.maxSeconds, 120);
  assert.equal(bad.asr.maxBytes, 8 * 1024 * 1024);
  assert.equal(bad.ocr.maxPages, 1000);
});

test('三个能力函数恒返回 {ok, reason} 形状，不返回旧 supported 字段', () => {
  for (const result of [textCapability(HOSTED), textCapability(), imageCapability(HOSTED), audioCapability(), asrCapability(WITH_TOOLS), ttsCapability({})]) {
    assert.deepEqual(Object.keys(result).sort(), ['ok', 'reason']);
    assert.equal(typeof result.ok, 'boolean');
    assert.equal(typeof result.reason, 'string');
    assert.ok(!('supported' in result));
  }
});

test('platformModel 取 models[0]，缺失返回空串', () => {
  assert.equal(platformModel(HOSTED), 'deepseek-v4-flash');
  assert.equal(platformModel({ models: ['a', 'b'] }), 'a');
  assert.equal(platformModel({}), '');
  assert.equal(platformModel(), '');
  assert.equal(platformModel(null), '');
});

test('统一文案：三处常量逐字锁定 R18 事实，且不含被禁止的模糊表述', () => {
  assert.equal(TRIAL_MODEL, 'DeepSeek V4.1 Flash');
  assert.equal(MEDIA_DISABLED_REASON, '平台还没有声明可用的图片模型，图片入口暂不可用');
  assert.equal(TOOL_DISABLED_REASON, '平台还没有开放这个能力，入口已禁用');
  assert.equal(AUDIO_DISABLED_REASON, '平台还没有开放语音能力，录音入口已禁用');
  assert.equal(TEXT_DISABLED_REASON, '平台模型暂未配置，请稍后重试');
  // R7 时代仍然成立的四条
  assert.ok(PLATFORM_AI_COPY.includes('平台 AI 服务（试验阶段）'));
  assert.ok(PLATFORM_AI_COPY.includes('无需自带 API Key'));
  assert.ok(PLATFORM_AI_COPY.includes('额度按项目方账户和云端实时规则分配'));
  // R18 更正：不再声称「仅文本」，也不再声称「图像与音频暂不可用」
  assert.ok(PLATFORM_AI_COPY.includes('文字对话由 DeepSeek V4.1 Flash 提供'));
  assert.ok(PLATFORM_AI_COPY.includes('以页面显示为准'));
  assert.ok(PLATFORM_AI_COPY.includes('可选能力'));
  assert.ok(PLATFORM_AI_COPY.includes('未开启时入口显示为禁用并说明原因'));
  assert.ok(PLATFORM_AI_COPY.includes('120 秒'));
  assert.ok(PLATFORM_AI_COPY.includes('8 MiB'));
  assert.ok(PLATFORM_AI_COPY.includes('10000 计费字符'));
  assert.ok(PLATFORM_AI_COPY.includes('一个汉字按 2 计'));
  assert.ok(PLATFORM_AI_COPY.includes('50 条'));
  assert.ok(PLATFORM_AI_COPY.includes('1000 页'));
  assert.ok(PLATFORM_AI_COPY.includes('图片理解本轮仍不提供'));
  // R18 的核心更正：旧结论必须消失
  for (const gone of ['图像与音频', '仅提供 DeepSeek V4.1 Flash 文本能力', '仅 DeepSeek V4.1 Flash']) {
    assert.ok(!PLATFORM_AI_COPY.includes(gone), `统一文案不得再包含「${gone}」`);
  }
  for (const banned of ['登录后可用', '每天固定', '即将开放', '免费次数']) {
    assert.ok(!PLATFORM_AI_COPY.includes(banned), `统一文案不得包含「${banned}」`);
  }
});
