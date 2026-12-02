# t8 执行报告：R15–R18 平台能力客户端与文案更正

- 任务：t8（implementation）
- 基线：`7622f7d`
- 规格：`docs/release/v3.4-spec-capability.md`（v1.1）、`docs/release/v3.4-spec-gateway.md`（t4）、`docs/release/v3.4-plan.md`（t1）
- 执行：exec-b / DeepSeek-V4.1-Flash-内部
- 结论：**代码与本地测试已完成，云函数未部署、能力未开通，五项平台能力在线上处于「未开放」状态（这是正确初始状态，不是缺陷）。**

## 0. 一句话结论

新增 `src/core/ai-tools.js`（五个平台能力的唯一客户端入口，全部走云函数、只带用户令牌、无内置密钥），并把 `src/core/ai-capability.js` 的能力真相从「音频恒不可用」更正为「按云端 `tools` 字段逐项声明、缺字段即禁用（fail-closed）」，同步更新统一文案与两处过期测试断言。本地：`v34-ai-tools` 43/43、`v33-ai-capability` 10/10、`v33-agentui` 15/15；t8 相关 5 个文件合跑 83/83。全量 469 个测试 468 通过，唯一失败是 `tests/n9.test.js` 要求新增模块进 `index.html` 的 modulepreload，该文件归 t11 独占（见 §6）。

## 1. 交付清单

| 文件 | 类型 | 说明 |
| --- | --- | --- |
| `src/core/ai-tools.js` | 新增 | 五能力客户端：`actionUrl`/`billedChars`/`toolErrorText`/`toolResultError` + `asr`/`tts`/`search`/`fetchPage`/`ocr`；纯能力函数，无 DOM、无 toast |
| `src/core/ai-capability.js` | 重写 | 新增 `TOOL_DISABLED_REASON`/`AUDIO_DISABLED_REASON`/`TOOL_REASON`/`toolCaps`/`asrCapability`/`ttsCapability`；`MEDIA_DISABLED_REASON` 收窄为图片专用；`PLATFORM_AI_COPY` 更正 |
| `tests/v34-ai-tools.test.js` | 新增 | 43 条契约用例（能力判定 / 请求构造 / 前置校验 / 响应与错误映射 / 取消） |
| `tests/v33-ai-capability.test.js` | 修订 | 从「音频恒不可用」改为「按云端声明判定」，10 条 |
| `tests/v33-agentui.test.js` | 修订 | 两处过期字面量改为引用 `TOOL_REASON.asr` |
| `src/ai/providers.js`、`src/ai/capabilities.js` | **未改** | 理由见 §7 |

## 2. 三条验证命令与实测输出

```
$ cd learning-hub && node --test tests/v34-ai-tools.test.js
ℹ tests 43
ℹ pass 43
ℹ fail 0

$ cd learning-hub && node --test tests/*.test.js
ℹ tests 469
ℹ pass 468
ℹ fail 1
✖ index.html 预取了 src 下全部脚本模块   (AssertionError: src/core/ai-tools.js)

$ cd learning-hub && git diff --check
（无输出）
```

t8 自有与相邻的 5 个文件合跑（`v34-ai-tools` + `v33-ai-capability` + `v33-agentui` + `voice-provider` + `n12`）：

```
ℹ tests 83
ℹ pass 83
ℹ fail 0
```

> 全量剩下的 1 项失败**不在 t8 范围内**，也不是 t8 能修的：`tests/n9.test.js` 要求 `src/` 下每个模块都在 `index.html` 里有 modulepreload，而新增 `src/core/ai-tools.js` 的补行权归 t11（plan §4：`index.html` 与 `sw.js` 只归 t11）。见 §6。
>
> 备注：在本轮较早的一次全量运行中（t10 的 `agentui.js` 改动尚未落盘时），`tests/v34-news-link.test.js` 的「R11 资讯链接保留 target="_blank" 是有意的降级策略」也曾红过 —— t9 的用例断言 `src/ui/agentui.js` 的两处资讯链接仍带 `target="_blank"`，而 t10 一度改成不带 `target` 的 `data-act="rd-link"`。该分歧现已由 t10 侧对齐（`agentui.js:173`/`:749` 保留 `target="_blank"`），当前全量已不再出现该失败。全程 t8 未触碰这两个文件。

## 3. 能力判定的 fail-closed 语义（验收判据 ②）
判据是「GET 响应里**有没有 `tools` 字段**」，不是看值是否为空：

| 输入 | 结果 |
| --- | --- |
| 无 `tools` 键（旧部署 / `AI_TOOLS` 为空） | 五项全 `ok:false`，各自专属原因 |
| `tools: null` / `[]` / `'x'` / `{}` | 同上 |
| `tools.asr` 缺失 | `asr.ok:false` |
| `tools.asr = {}` / `{ok:false}` / `{ok:1}` / `{ok:'true'}` | 一律 `ok:false`（严格 `=== true`） |
| `tools.asr = {ok:true}` | `ok:true`，上限取 `min(服务端, 本地硬上限)` |

对应用例：`toolCaps` 4 条（1–12）、`asrCapability`/`ttsCapability` 聚合关系 2 条。

`audioCapability()` 是**聚合**（转写或合成任一可用即可用），但录音门禁必须用 `asrCapability()`——只有合成开通时 `audioCapability()` 返回可用而 `asrCapability()` 仍不可用，两条已用测试钉死，避免 t10 用聚合函数误开录音。

## 4. 文案更正（验收判据 ③）

旧（R7）：
- `MEDIA_DISABLED_REASON = '试验阶段仅 DeepSeek V4.1 Flash，图片与音频暂不可用'`
- `PLATFORM_AI_COPY` 含「本试验阶段仅提供 DeepSeek V4.1 Flash 文本能力」「图像与音频能力暂不可用」

新（R18）：
- `MEDIA_DISABLED_REASON = '平台还没有声明可用的图片模型，图片入口暂不可用'`（图片专用，不再把音频拖进同一句）
- `TOOL_DISABLED_REASON = '平台还没有开放这个能力，入口已禁用'`
- `AUDIO_DISABLED_REASON = '平台还没有开放语音能力，录音入口已禁用'`
- `TOOL_REASON` 五项各自专属：转写 / 合成 / 搜索 / 抓取 / 文件识别，两两不同（用例 12 断言）
- `PLATFORM_AI_COPY` 改为「文字对话由 DeepSeek V4.1 Flash 提供 …… 语音转写与合成、联网搜索、网页抓取、文件识别是可选能力，由项目方在云端逐项开启，未开启时入口显示为禁用并说明原因；开启后的单次限制为：语音转写不超过 120 秒且不超过 8 MiB，语音合成不超过 10000 计费字符（一个汉字按 2 计），搜索每次不超过 50 条，文件识别不超过 1000 页。图片理解本轮仍不提供，相关入口保持禁用。」

验证：`grep -rn "图像与音频" src/ tests/` 在 `src/` 下**零命中**（`tests/` 仅剩 `tests/v33-ai-capability.test.js:181` 的反向断言 `gone` 列表，用来防止这句话被写回来）。R7 时代仍然成立的四条（`平台 AI 服务（试验阶段）`/`无需自带 API Key`/额度口径/四个禁词）继续被断言。

`imageCapability` 逻辑**一字未改**，只换常量值；R18 不翻案 vision，且有专门用例断言「五项工具全开也不能解禁图片」。

## 5. 中文 TTS 计费口径（验收判据 ⑤）

`billedChars(text)` 与网关 `cloudbase/functions/ai/lib.mjs` 逐字同口径：汉字 `/[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/u` 计 2，其余每码点计 1。

- `billedChars('你好abc')` = 2+2+1+1+1 = **7**
- `billedChars('，。！')` = **3**（全角标点不按汉字算）
- `tts()` 用 `billedChars` 与 `maxChars`（硬上限 10000）比较，超限 → `tts_text_too_long`，**不发起 fetch**
- 服务端返回的 `x-ai-billed-chars` 若为有效数字则采用，否则回落本地计算

## 6. ⚠️ 给 t11 的强制要求（否则全量测试不绿）

**t11 必须在 `learning-hub/index.html` 补一行：**

```html
<link rel="modulepreload" href="src/core/ai-tools.js">
```

位置：与其它 `src/core/*.js` 的 modulepreload 行放在一起（`index.html:15`–`:102` 区间，按现有排序插入即可）。不补这一行，`node --test tests/n9.test.js`（以及全量 `tests/*.test.js`）会失败：

```
AssertionError [ERR_ASSERTION]: src/core/ai-tools.js
actual: false
expected: true
```

t8 不修改 `index.html`（plan §4 文件所有权：`index.html` 与 `sw.js` 只归 t11）。

## 7. 为什么 `providers.js` / `capabilities.js` 不改

- `src/ai/providers.js:4` 只 import `TRIAL_MODEL`（名字未变），`:9` 的 help 文案仍是「当前由项目方提供的平台模型：DeepSeek V4.1 Flash（实际模型名以云端返回为准）」，与新事实一致。
- `src/ai/capabilities.js` 是**自带 Key** 的能力面（`audioCapabilities()` 里 `MAX_AUDIO_BYTES = 25 MiB` 等），与平台能力（云函数 + 平台额度）是两条并行的通道；合并会破坏 `tests/voice-provider.test.js` 的既有契约，且规格 §8.2 明确不做。
- 副作用检查：`tests/voice-provider.test.js` 未改、仍通过。

## 8. 与 captain 口述错误码的差异（诚实说明）
captain 早前口述的 `asr_bad_file` / `asr_too_large` / `ocr_too_large` / `tts_bad_text` / `ocr_bad_file` / `ocr_error_pages` / `refund_failed`，在 `docs/release/v3.4-spec-gateway.md` 全文 grep **命中数均为 0**。唯一权威来源是网关规格 §6.2/§6.3 的冻结表，实际实现用：

| 场景 | 实际码 |
| --- | --- |
| ASR 格式不支持 | `asr_bad_format` |
| ASR / OCR 体积超限 | `too_large`（OCR 前端换成 20 MiB 文案） |
| TTS 文本超长 | `tts_text_too_long` |
| OCR 入参非法 | `ocr_bad_input` |
| OCR 上游失败（HTTP 200 但正文带 error） | `ocr_failed` |
| 退款失败 | **不实现**（网关无此码） |

前端 `toolErrorText` 对未知码一律兜底为「平台能力暂时不可用，请稍后再试」，并把服务端 `error` 原样带回 `toolResultError` 的 `error` 字段，供上层决定是否展示。

## 9. 诚实边界（不得据此宣称已上线）

| 事项 | 现状 | 需要谁做 |
| --- | --- | --- |
| `cloudbase/functions/ai` 网关部署 | **未部署**（t7 只改了仓库代码） | 用户在云开发控制台部署 `lh-ai` |
| `AI_TOOLS` 环境变量 | **未设置** → GET 不返回 `tools` → 前端五项全禁用 | 用户在云开发控制台逐项开启 |
| 上游 Key / 端点的 ASR·TTS·Search·Fetch·OCR 权限 | **未开通** | 用户在项目方账户侧申请与配置 |
| `index.html` modulepreload | **缺一行**（见 §6） | t11 |
| 真机录音 / 朗读 / 识别 | **未验证** | 用户 |
| 线上效果 | **未生效** | 部署 + 发布后 |

前端在以上全部未就绪时的行为是**正确的降级**：`GET` 无 `tools` → `toolCaps()` 五项 `ok:false` → 各入口显示对应禁用原因，不报错、不弹异常、不发请求。

## 10. 关键实现片段

`actionUrl` 处理 `cloud.aiEndpoint()` 的两种 URL 形状（裸地址 vs 自带 `?webfn=true` 的派生地址），避免拼出两个 `?`：

```js
export function actionUrl(url, action) {
  const base = globalThis.location && globalThis.location.href ? globalThis.location.href : 'http://localhost/';
  const u = new URL(String(url || ''), base);
  u.searchParams.set('action', action);
  return u.toString();
}
```

`readJson` 把非 JSON 一律收敛为 `upstream_bad_gateway`，不让 `SyntaxError` 冒到界面：

```js
async function readJson(res) {
  const ct = String(res.headers.get('content-type') || '');
  if (!ct.includes('json')) { const t = await res.text().catch(() => ''); return { ok: false, raw: t.slice(0, 300), json: null }; }
  try { return { ok: true, json: await res.json() }; } catch (e) { return { ok: false, raw: '', json: null }; }
}
```

`ocr` 的「HTTP 200 但正文 error」必须显式判错（网关 §9.5）：

```js
if (j.error) return { ok: false, code: 'ocr_failed', error: `文字识别失败：${clip(j.error)}` };
if (!Array.isArray(j.pages)) return { ok: false, code: 'upstream_bad_gateway', error: toolErrorText('upstream_bad_gateway') };
```

## 11. 未做与不做（与规格 §8 一致）

- 不注册 Agent 工具（`src/ai/harness.js`/`agent.js` 无 owner，接在 t10）
- `src/ui/*` 一行未改（`agentui.js` 的 `stopPlatformSpeak()`、`refreshToolCap()` 归 t10）
- 不做流式音频、不自动重试、不做本地缓存、不改 `reader.js` 的 fetchPage
- 不加 OCR 的 UI 入口
- 不为 vision 翻案

## 12. 已知限制

1. ASR 时长不做前端校验（WebM 容器算不出时长；`voice.js` 的 `maxMs:60000` 比网关 120 秒更严，天然覆盖）。
2. `tts` 的 `content-length` 缺失时按「无法证伪」接受（PCM 流场景），已在用例 30/31 覆盖两种分支。
3. `tests/n9.test.js` 在 t11 补 preload 前保持失败，属跨任务联调项，不是 t8 的回归。
4. 本报告所有「通过」均指 `node --test` 本地结果，不代表线上已生效。
