// R7 / R18 平台 AI 服务的能力真相：纯函数、无副作用、不依赖任何其它模块。
// 能力只来自云函数 GET 返回的 models / visionModels / tools；禁止按模型名字符串猜测能力，
// 也禁止用本机旧配置（audioBase / audioModel / 旧 provider）打开平台能力。
// R18：音频不再是「暂不可用」，改由云端 GET 的 tools.asr / tools.tts 逐项声明；
//      图片结论不变（visionModels ∩ models），只是原因文案不再把音频拖进同一句话。
// 唯一文案来源：docs/release/v3.4-spec-capability.md §6。
// 变更顺序：先改规格/PRD，再改本文件与 UI/README，三处语义必须一致。

/** 试验阶段唯一提供的文本模型（仅用于文案展示，实际模型名以云函数 models[0] 为准）。 */
export const TRIAL_MODEL = 'DeepSeek V4.1 Flash';

/**
 * 图片不可用的统一原因。
 * R18：结论不变（图片本轮不翻案），只把原因改成「云端未声明可用的图片模型」，
 * 不再把音频拖进同一句话 —— 音频现在有独立的能力字段与独立的文案。
 */
export const MEDIA_DISABLED_REASON = '平台还没有声明可用的图片模型，图片入口暂不可用';

/** 某项平台工具未启用时的通用兜底原因（具体项优先用 TOOL_REASON 里的专属说法）。 */
export const TOOL_DISABLED_REASON = '平台还没有开放这个能力，入口已禁用';

/** 平台语音（转写 / 合成）整体未启用时的原因（设置页的「平台音频」聚合用它）。 */
export const AUDIO_DISABLED_REASON = '平台还没有开放语音能力，录音入口已禁用';

/**
 * 平台 AI 服务的统一说明段落（纯文本，去掉 Markdown 粗体标记的原句）。
 * R18：不再声称「图像与音频暂不可用」，改为「图片仍不提供 + 其余能力按云端逐项开启 + 给出真实单次限制」。
 */
export const PLATFORM_AI_COPY = '平台 AI 服务（试验阶段）：由项目方统一提供模型服务，用户无需自带 API Key。'
  + '文字对话由 DeepSeek V4.1 Flash 提供；额度按项目方账户和云端实时规则分配，以页面显示为准，'
  + '额度不足或服务异常时请稍后重试。'
  + '语音转写与合成、联网搜索、网页抓取、文件识别是可选能力，由项目方在云端逐项开启，未开启时入口显示为禁用并说明原因；'
  + '开启后的单次限制为：语音转写不超过 120 秒且不超过 8 MiB，语音合成不超过 10000 计费字符（一个汉字按 2 计），'
  + '搜索每次不超过 50 条，文件识别不超过 1000 页。'
  + '图片理解本轮仍不提供，相关入口保持禁用。';

/** 平台模型不可用（GET 返回空 models 或配置未就绪）时的原因。 */
export const TEXT_DISABLED_REASON = '平台模型暂未配置，请稍后重试';

/* ---------- 平台工具的动作名、本地硬上限与枚举（与云函数 lib.mjs 逐字同口径） ---------- */

/** 五个平台工具动作，与网关 ?action= 的取值一致。 */
export const TOOL_ACTIONS = Object.freeze(['asr', 'tts', 'search', 'fetch', 'ocr']);

/**
 * 前端产品承诺的硬上限（PRD R15–R18 写死的数字）。
 * 服务端声明的值只可能把它调小，绝不可能调大：生效值 = min(服务端, 硬上限)。
 */
export const HARD_LIMITS = Object.freeze({
  asrMaxSeconds: 120,
  asrMaxBytes: 8 * 1024 * 1024,        // 8388608
  ttsMaxChars: 10000,                  // 计费字符（汉字按 2 计）
  searchMaxCount: 50,
  ocrMaxPages: 1000,
  ocrMaxBytes: 20 * 1024 * 1024        // 20971520
});

/**
 * TTS 的**响应侧**上限（收齐音频字节），只用于前端提示「文字太长导致音频过大」的兜底文案，
 * 不是请求体上限；请求体上限由 maxChars 事前约束。与网关 AI_TTS_MAX_BYTES 默认值一致。
 */
const TTS_MAX_RESPONSE_BYTES = 24 * 1024 * 1024;   // 25165824

export const ASR_FORMATS = Object.freeze(['wav', 'ogg']);
export const TTS_VOICES = Object.freeze(['stella', 'tide']);
export const TTS_FORMATS = Object.freeze(['wav', 'pcm']);
export const OCR_PURPOSES = Object.freeze(['text_recognition', 'rich_layout_recognition']);

/** 五个能力各自「云端没声明」时的专属原因（两两不同，便于用户区分是哪一项没开）。 */
export const TOOL_REASON = Object.freeze({
  asr: '平台还没有开放语音转写，录音入口已禁用',
  tts: '平台还没有开放语音合成，可继续使用本机朗读',
  search: '平台还没有开放联网搜索',
  fetch: '平台还没有开放网页抓取，暂时只能看来源摘要',
  ocr: '平台还没有开放文件识别'
});

/* ---------- 判定用的小工具（全部纯函数、永不抛错） ---------- */

// 任何输入都必须返回 { ok, reason }，不能抛错中断页面渲染。
const asObject = value => (value && typeof value === 'object' ? value : {});
const names = value => (Array.isArray(value) ? value.filter(item => typeof item === 'string' && item.length > 0) : []);

/**
 * R18：兜底常量必须参数化。
 * MEDIA_DISABLED_REASON 收窄成「图片专用」以后，如果 normalize 的兜底仍写死它，
 * 音频的抛错路径（audioCapability catch）与 __setAudioCapabilityForTest(() => undefined)
 * 都会显示图片文案。默认值保持不变，所以图片 / 文本两条路径行为零变化。
 */
const normalize = (result, fallback = MEDIA_DISABLED_REASON) => {
  const ok = !!(result && result.ok === true);
  const reason = result && typeof result.reason === 'string' ? result.reason : '';
  return { ok, reason: ok ? reason : (reason || fallback) };
};

// 服务端值可能是数字、字符串数字、null、负数、Infinity、NaN —— 只有「有限正数」才认。
// 必须用 Number.isNaN 判断，不能写 `n === NaN`（NaN 与自身永不相等，会把 NaN 一路带进上限）。
const num = value => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : NaN);
const pick = (server, hard) => (Number.isNaN(num(server)) ? hard : Math.min(num(server), hard));
const list = (server, hard) => {
  const got = Array.isArray(server) ? server.filter(item => typeof item === 'string' && hard.includes(item)) : [];
  return got.length ? got : hard.slice();
};
// 严格 === true：'true' / 1 / 'yes' 一律不算可用。
const flag = value => !!(value && typeof value === 'object' && !Array.isArray(value) && value.ok === true);
const entry = (tools, name) => {
  const raw = tools[name];
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null;
};
const reasonOf = (raw, name) => {
  const said = raw && typeof raw.reason === 'string' ? raw.reason.trim() : '';
  return said || TOOL_REASON[name] || TOOL_DISABLED_REASON;
};

/**
 * 平台工具能力：唯一判据是「GET 返回里有没有 tools 字段」以及「tools.<action>.ok === true」。
 * 缺字段一律不可用（fail-closed）：AI_TOOLS 默认为空时服务端根本不返回 tools，
 * 这是上线后的正常初始状态，不是错误。
 * @param {object} info 云函数 GET 返回对象（可省略，缺失即五项全不可用）
 * @returns {{asr: object, tts: object, search: object, fetch: object, ocr: object}}
 */
export function toolCaps(info = {}) {
  const data = asObject(info);
  const rawTools = data.tools;
  const tools = rawTools && typeof rawTools === 'object' && !Array.isArray(rawTools) ? rawTools : {};

  const asr = entry(tools, 'asr');
  const tts = entry(tools, 'tts');
  const search = entry(tools, 'search');
  const fetchTool = entry(tools, 'fetch');
  const ocr = entry(tools, 'ocr');

  return {
    asr: flag(asr)
      ? {
          ok: true, reason: '',
          maxSeconds: pick(asr.maxSeconds, HARD_LIMITS.asrMaxSeconds),
          maxBytes: pick(asr.maxBytes, HARD_LIMITS.asrMaxBytes),
          formats: list(asr.formats, ASR_FORMATS)
        }
      : { ok: false, reason: reasonOf(asr, 'asr') },
    tts: flag(tts)
      ? {
          ok: true, reason: '',
          maxChars: pick(tts.maxChars, HARD_LIMITS.ttsMaxChars),
          maxBytes: pick(tts.maxBytes, TTS_MAX_RESPONSE_BYTES),
          voices: list(tts.voices, TTS_VOICES),
          formats: list(tts.formats, TTS_FORMATS)
        }
      : { ok: false, reason: reasonOf(tts, 'tts') },
    search: flag(search)
      ? { ok: true, reason: '', maxCount: pick(search.maxCount, HARD_LIMITS.searchMaxCount) }
      : { ok: false, reason: reasonOf(search, 'search') },
    fetch: flag(fetchTool) ? { ok: true, reason: '' } : { ok: false, reason: reasonOf(fetchTool, 'fetch') },
    ocr: flag(ocr)
      ? {
          ok: true, reason: '',
          maxPages: pick(ocr.maxPages, HARD_LIMITS.ocrMaxPages),
          maxBytes: pick(ocr.maxBytes, HARD_LIMITS.ocrMaxBytes),
          purposes: list(ocr.purposes, OCR_PURPOSES)
        }
      : { ok: false, reason: reasonOf(ocr, 'ocr') }
  };
}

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
 * R18 只换原因文案，判定逻辑一字未改（图片本轮不翻案）。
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

/**
 * 语音转写（ASR）：tools.asr 声明可用即可用。录音门禁必须用它，不要用 audioCapability。
 * @param {object} info 云函数 GET 返回对象
 * @returns {{ok: boolean, reason: string}}
 */
export function asrCapability(info = {}) {
  try {
    const cap = toolCaps(info).asr;
    return normalize(cap, TOOL_REASON.asr);
  } catch (e) { return { ok: false, reason: TOOL_REASON.asr }; }
}

/**
 * 语音合成（TTS）：tools.tts 声明可用即可用。
 * @param {object} info 云函数 GET 返回对象
 * @returns {{ok: boolean, reason: string}}
 */
export function ttsCapability(info = {}) {
  try {
    const cap = toolCaps(info).tts;
    return normalize(cap, TOOL_REASON.tts);
  } catch (e) { return { ok: false, reason: TOOL_REASON.tts }; }
}

const DEFAULT_AUDIO = info => {
  const caps = toolCaps(info);
  return caps.asr.ok || caps.tts.ok
    ? { ok: true, reason: '' }
    : { ok: false, reason: AUDIO_DISABLED_REASON };
};
let audioCapabilityImpl = DEFAULT_AUDIO;

/**
 * 平台「音频」聚合：转写或合成任一可用即可用（设置页的「平台音频」展示用）。
 * 注意：它是**设置页的聚合展示**，不是录音门禁 —— 录音门禁用 asrCapability。
 * 这一条搞错会出现「只有 TTS、却按住麦克风」的错误状态。
 * @param {object} info 云函数 GET 返回对象（缺失即不可用）
 * @param {object} local 本机媒体配置（保留参数位；不得用来打开平台音频能力）
 * @returns {{ok: boolean, reason: string}}
 */
export function audioCapability(info = {}, local = {}) {
  try { return normalize(audioCapabilityImpl(info, local), AUDIO_DISABLED_REASON); }
  catch (e) { return { ok: false, reason: AUDIO_DISABLED_REASON }; }
}

/**
 * 仅测试注入：模拟可用/异常路径。生产代码不得调用。
 * 传非函数即恢复默认（按云端 tools 声明判定，缺失即不可用）。
 * 替身可以不接参数：多传两个实参对 `() => ({ok:true})` 无害。
 * @param {Function|null} fn
 */
export function __setAudioCapabilityForTest(fn) {
  audioCapabilityImpl = typeof fn === 'function' ? fn : DEFAULT_AUDIO;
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
