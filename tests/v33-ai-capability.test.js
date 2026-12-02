// R7 平台能力判断：纯函数契约测试（无 DOM、无网络、无副作用）。
// 覆盖「可用 / 不可用 / 字段缺失 / 字段异常 / 注入替身」五类输入，
// 并锁定统一文案常量与「生产音频恒不可用」这一事实。
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TRIAL_MODEL, MEDIA_DISABLED_REASON, PLATFORM_AI_COPY, TEXT_DISABLED_REASON,
  textCapability, imageCapability, audioCapability, __setAudioCapabilityForTest, platformModel
} from '../src/core/ai-capability.js';

const HOSTED = { models: ['deepseek-v4-flash'], visionModels: [], day: 1, dayLimit: 5, month: 2, monthLimit: 30 };

test('textCapability 只认 models[0]：有模型即可用，缺失/空/非数组一律不可用', () => {
  assert.deepEqual(textCapability(HOSTED), { ok: true, reason: '' });
  assert.deepEqual(textCapability(), { ok: false, reason: TEXT_DISABLED_REASON });
  assert.deepEqual(textCapability({}), { ok: false, reason: TEXT_DISABLED_REASON });
  assert.deepEqual(textCapability({ models: [] }), { ok: false, reason: TEXT_DISABLED_REASON });
  assert.deepEqual(textCapability({ models: 'deepseek-v4-flash' }), { ok: false, reason: TEXT_DISABLED_REASON });
  assert.deepEqual(textCapability({ models: ['', null, 0] }), { ok: false, reason: TEXT_DISABLED_REASON });
  assert.deepEqual(textCapability(null, { audioBase: 'https://x/v1' }), { ok: false, reason: TEXT_DISABLED_REASON });
});

test('imageCapability 用 visionModels ∩ models 判定，不看模型名、不看本机配置', () => {
  // 云函数明确声明了视觉模型，且它确实在 models 里 → 可用
  assert.deepEqual(imageCapability({ models: ['m1', 'm2'], visionModels: ['m2'] }), { ok: true, reason: '' });
  // visionModels 为空：试验阶段的事实，必须不可用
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
});

test('audioCapability 生产恒不可用，带实参也只返回 {ok:false, reason}', () => {
  __setAudioCapabilityForTest(null);
  for (const args of [[], [HOSTED], [HOSTED, { audioBase: 'https://x/v1', audioModel: 'qwen-audio' }], [undefined, undefined]]) {
    assert.deepEqual(audioCapability(...args), { ok: false, reason: MEDIA_DISABLED_REASON });
  }
});

test('__setAudioCapabilityForTest 只影响测试路径，复位后生产语义立即恢复', () => {
  try {
    __setAudioCapabilityForTest(() => ({ ok: true, reason: '' }));
    assert.deepEqual(audioCapability(), { ok: true, reason: '' });
    // 注入替身抛错时也不得抛到调用方（Agent 录音前调用不能被异常打断）
    __setAudioCapabilityForTest(() => { throw new Error('boom'); });
    assert.deepEqual(audioCapability(), { ok: false, reason: MEDIA_DISABLED_REASON });
    // 非法返回值同样收敛成不可用
    __setAudioCapabilityForTest(() => undefined);
    assert.deepEqual(audioCapability(), { ok: false, reason: MEDIA_DISABLED_REASON });
    __setAudioCapabilityForTest(() => ({ ok: false }));
    assert.deepEqual(audioCapability(), { ok: false, reason: MEDIA_DISABLED_REASON });
  } finally {
    __setAudioCapabilityForTest(null);
  }
  assert.deepEqual(audioCapability(), { ok: false, reason: MEDIA_DISABLED_REASON });
});

test('三个能力函数恒返回 {ok, reason} 形状，不返回旧 supported 字段', () => {
  for (const result of [textCapability(HOSTED), textCapability(), imageCapability(HOSTED), audioCapability()]) {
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

test('统一文案：三处常量逐字锁定 R7 事实，且不含被禁止的模糊表述', () => {
  assert.equal(TRIAL_MODEL, 'DeepSeek V4.1 Flash');
  assert.equal(MEDIA_DISABLED_REASON, '试验阶段仅 DeepSeek V4.1 Flash，图片与音频暂不可用');
  assert.equal(TEXT_DISABLED_REASON, '平台模型暂未配置，请稍后重试');
  assert.ok(PLATFORM_AI_COPY.includes('平台 AI 服务（试验阶段）'));
  assert.ok(PLATFORM_AI_COPY.includes('无需自带 API Key'));
  assert.ok(PLATFORM_AI_COPY.includes('仅提供 DeepSeek V4.1 Flash 文本能力'));
  assert.ok(PLATFORM_AI_COPY.includes('额度按项目方账户和云端实时规则分配'));
  assert.ok(PLATFORM_AI_COPY.includes('图像与音频能力暂不可用'));
  for (const banned of ['登录后可用', '每天固定', '即将开放', '免费次数']) {
    assert.ok(!PLATFORM_AI_COPY.includes(banned), `统一文案不得包含「${banned}」`);
  }
});
