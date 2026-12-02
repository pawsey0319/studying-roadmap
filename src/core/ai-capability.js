// R7 平台 AI 服务的能力真相：纯函数、无副作用、不依赖任何其它模块。
// 能力只来自云函数 GET 返回的 models / visionModels；禁止按模型名字符串猜测能力，
// 也禁止用本机旧配置（audioBase / audioModel / 旧 provider）打开平台能力。
// 唯一文案来源：docs/release/v3.3-plan.md §3 R7「可直接粘贴的统一文案」。
// 变更顺序：先改总纲/PRD，再改本文件与 UI/README，三处语义必须一致。

/** 试验阶段唯一提供的文本模型（仅用于文案展示，实际模型名以云函数 models[0] 为准）。 */
export const TRIAL_MODEL = 'DeepSeek V4.1 Flash';

/** 图片/音频不可用的统一原因，必须逐字出现在所有禁用态。 */
export const MEDIA_DISABLED_REASON = '试验阶段仅 DeepSeek V4.1 Flash，图片与音频暂不可用';

/** 平台 AI 服务的统一说明段落（纯文本，去掉 Markdown 粗体标记的原句）。 */
export const PLATFORM_AI_COPY = '平台 AI 服务（试验阶段）：由项目方统一提供模型服务，用户无需自带 API Key。'
  + '本试验阶段仅提供 DeepSeek V4.1 Flash 文本能力；额度按项目方账户和云端实时规则分配，以页面显示为准，'
  + '额度不足或服务异常时请稍后重试。图像与音频能力暂不可用，相关入口已禁用，恢复时间以项目方公告为准。';

/** 平台模型不可用（GET 返回空 models 或配置未就绪）时的原因。 */
export const TEXT_DISABLED_REASON = '平台模型暂未配置，请稍后重试';

// 任何输入都必须返回 { ok, reason }，不能抛错中断页面渲染。
const asObject = value => (value && typeof value === 'object' ? value : {});
const names = value => (Array.isArray(value) ? value.filter(item => typeof item === 'string' && item.length > 0) : []);
const normalize = result => {
  const ok = !!(result && result.ok === true);
  const reason = result && typeof result.reason === 'string' ? result.reason : '';
  return { ok, reason: ok ? reason : (reason || MEDIA_DISABLED_REASON) };
};

/**
 * 文本能力：只看云函数 GET 的 models 是否至少有一个可用模型。
 * @param {object} info 云函数 GET 返回对象（可省略，缺失即不可用）
 * @param {object} local 本机媒体配置（保留参数位；文本能力与它无关）
 * @returns {{ok: boolean, reason: string}}
 */
export function textCapability(info = {}, local = {}) {
  const models = names(asObject(info).models);
  return models.length > 0 ? { ok: true, reason: '' } : { ok: false, reason: TEXT_DISABLED_REASON };
}

/**
 * 图片能力：visionModels 必须非空，且至少一个出现在 models 里（交集）。
 * 字段缺失、非数组、空数组、无交集一律判不可用；不按模型名猜测。
 * @param {object} info 云函数 GET 返回对象
 * @param {object} local 本机媒体配置（保留参数位；不得用来打开平台图片能力）
 * @returns {{ok: boolean, reason: string}}
 */
export function imageCapability(info = {}, local = {}) {
  const data = asObject(info);
  const models = names(data.models);
  const vision = names(data.visionModels);
  const ok = vision.some(model => models.includes(model));
  return ok ? { ok: true, reason: '' } : { ok: false, reason: MEDIA_DISABLED_REASON };
}

const DISABLED_AUDIO = () => ({ ok: false, reason: MEDIA_DISABLED_REASON });
let audioCapabilityImpl = DISABLED_AUDIO;

/**
 * 音频能力：生产实现无条件返回不可用，且忽略任何本机配置。
 * 平台没有任何音频端点，试验阶段也不评估模型名。
 * 参数位保留以与 textCapability/imageCapability 签名统一（故意忽略，下划线前缀）。
 * @param {object} _info 云函数 GET 返回对象（故意忽略）
 * @param {object} _local 本机媒体配置（故意忽略）
 * @returns {{ok: boolean, reason: string}}
 */
export function audioCapability(_info = {}, _local = {}) {
  try { return normalize(audioCapabilityImpl()); } catch (e) { return { ok: false, reason: MEDIA_DISABLED_REASON }; }
}

/**
 * 仅测试注入：模拟可用/异常路径。生产代码不得调用。
 * 传非函数即恢复默认（恒定不可用）。
 * @param {Function|null} fn
 */
export function __setAudioCapabilityForTest(fn) {
  audioCapabilityImpl = typeof fn === 'function' ? fn : DISABLED_AUDIO;
}

/**
 * 当前平台模型名：云函数 models[0]；缺失返回空串（调用方据此显示不可用）。
 * @param {object} info
 * @returns {string}
 */
export function platformModel(info = {}) {
  const models = names(asObject(info).models);
  return models.length ? models[0] : '';
}
