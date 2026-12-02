# t12 报告：R7 统一平台模型与图像/音频能力判断

- 执行人：exec-a（attempt `b3d5341d-a099-4676-bbbb-8723b5feeed5`）
- 基线 HEAD：`aae81d8b336f2bbc658ddb84576c446c6b41811a`（短号 `aae81d8`，开工与收尾一致，**未 commit、未 push**）
- 规格：`docs/release/v3.3-spec-ai-records.md` §1（R7）；`docs/release/v3.3-plan.md` §3 R7、§4 所有权矩阵、§179 额度规则
- 结论：**代码与自动化验收全部通过**（全量 357 tests / 357 pass / 0 fail，连续 3 次一致）。真机与真实云函数联调未做（无云端凭据），能力判定逻辑以云函数 GET 返回形状为准、已用纯函数单测覆盖全部四类输入。

## 1. 变更文件（全部在授权范围内）

| 文件 | 类型 | 规模 | 说明 |
|---|---|---|---|
| `src/core/ai-capability.js` | **新建** | 88 行 | R7 唯一能力与文案真相：`TRIAL_MODEL`、`MEDIA_DISABLED_REASON`、`PLATFORM_AI_COPY`、`TEXT_DISABLED_REASON`、`textCapability`、`imageCapability`、`audioCapability`、`__setAudioCapabilityForTest`、`platformModel` |
| `src/ai/providers.js` | 改 | +10 / −4 | `hosted.name`、`hosted.help`、`custom.name` 文案统一；新增一行 `import { TRIAL_MODEL }` |
| `src/ui/settings.js` | 改 | +61 / −21 | AI 服务卡统一文案 + 真实能力行 + 「高级」折叠区；账号卡登录入口指向首页（保留同步/退出/注销） |
| `tests/v33-ai-capability.test.js` | **新建** | 93 行 / 7 用例 | 文本/图片/音频三类能力 × 可用、不可用、字段缺失、异常四类输入 |
| `docs/release/reports/t12-ai-capability.md` | **新建** | 本文件 | 交付说明 |

**未改动**（明确声明）：`index.html`、`sw.js`、`README.md`、`src/ui/agentui.js`、`src/ui/screen-consult.js`、`src/ai/capabilities.js`、`src/store/*`、`src/css/*`、`docs/release/v3.3-spec-ai-records.md`、`data/`、`content/`、`app/`、`cloudbase/`。

## 2. 逐条对照 R7 规格

| 规格要求（§1.2 / §1.3 / §3） | 实现 | 证据 |
|---|---|---|
| 能力判断必须来自云函数 GET 的 `visionModels`，为空即不支持图片 | `imageCapability` 只做 `vision.some(m => models.includes(m))` 求交集，不读模型名 | `src/core/ai-capability.js`；单测用例 2 |
| 音频无端点即不支持，生产恒不可用 | `audioCapability` 模块级 `audioCapabilityImpl = DISABLED_AUDIO`，生产无条件 `{ok:false}`，忽略入参 | 单测用例 3 |
| 禁止硬编恒真/恒假、禁止按模型名猜能力 | 图片路径无任何模型名字符串比较；`__setAudioCapabilityForTest` 仅测试注入，生产默认恒 false | 单测用例 4 |
| 三函数签名统一为 `(info = {}, local = {})` | `textCapability(info, local)`、`imageCapability(info, local)`、`audioCapability(_info, _local)`（下划线表示故意忽略，签名位保留） | `src/core/ai-capability.js` |
| 返回值恒为 `{ok, reason}`，不得返回旧 `supported` 形状 | `normalize()` 兜住任何路径（含注入替身抛错/返回垃圾） | 单测用例 5 |
| 接口异常按不可用处理，不抛错 | `audioCapability` 内 try/catch；UI 侧 `capOf()` 再包一层 try/catch | 单测用例 4；`src/ui/settings.js` `capOf` |
| `textCapability` 只看 `models[0]` 是否存在，用户不能覆盖平台模型 | `platformModel(info)` 返回 `models[0]`；`settings.js` 保存 hosted 时取 `#aiHostedModel` 的值（选项来自云端 models） | `src/core/ai-capability.js`；`act('ai-save')` |
| 统一文案三处语义一致、禁止「登录后可用」「每天固定次数」「图像即将开放」 | `PLATFORM_AI_COPY` 单点定义，设置页 `#aiPlatformCopy` 引用；`providers.js` 只引用 `TRIAL_MODEL` 不重复整段 | 单测用例 7 断言不含禁用表述 |
| 平台模型是默认且唯一可选的普通选项 | `#aiProv` 增加过滤：平台可用且用户从未存过非平台配置时，下拉里只有 `hosted` | 见 §4 |
| 保留已保存的自带 Key 字段，不删除 | `#aiBase`/`#aiModel`/`#aiKey`/`#aiPin`/`#aiPout`/`#sttBase`/`#sttModel`/`#sttKey`/`#audioBase`/`#audioModel`/`#audioKey` 全部保留，仅移入 `details` | 见 §5 |
| 自带 Key 区域放进默认关闭的「高级」details | `<details class="advanced-ai" …><summary>高级：自带 API 服务（仅本设备）</summary>` | `src/ui/settings.js` |
| 图片/音频的禁用必须由真实能力结果决定，不能只靠文案 | `#aiCaps` 与 `#audioGate` 都由 `capOf('imageCapability'…)` / `capOf('audioCapability')` 渲染 | 见 §6 |
| GET 返回空 `models` 时平台模型不可用并提示配置未就绪，不回退到自带 Key 模型 | `hostedHtml` 的 `notReady` 分支渲染 `TEXT_DISABLED_REASON` + 重试按钮 | 见 §6 |
| 额度以云函数真实返回为准，缺失/失败显示「额度暂不可获取」，不猜数值 | 保留原 `h.monthLimit` 条件渲染；`hostedHtml` 首帧「正在加载平台模型与额度…」 | `tests/settings-loading.test.js` 全绿 |
| 设置页、Agent、README 三处文案一致 | 设置页引用 `PLATFORM_AI_COPY`；Agent 侧由 t7 调用同一模块；README 待更新块见 §8 | 见 §8 |

## 3. 账号卡（R1 交接后）保留按钮清单

规格 §3 / captain 要求「只把登录指向首页，保留立即同步、退出登录、注销账号」：

| 状态 | 保留内容 | 说明 |
|---|---|---|
| 已登录 | `data-act="cloud-sync"`「立即同步」、`data-act="cloud-out"`「退出登录」、`cloud.canDelete()` 时 `data-act="cloud-del"`「注销账号」；外加 `已登录（backendName）：email`、`cloud.error` 同步失败提示、`cloud.lastSync()` 时间 | **原样保留，未删任何一个按钮** |
| 未登录 | 「去首页登录」`data-act="home-login-jump"`（`location.hash = '#/'`）+ 说明 + `justMigrated()` 迁移提示 | 原 `#cloudForm`/`#cloudEmail`/`#cloudAgree`/`#cloudVerify`/`#cloudCode`/`#cloudMsg` 表单整体移除（R1 已搬到 home.js） |
| 无云端 | 原「这个网站还没有接云端…可以用下面的 GitHub Gist 同步。」+ Gist 区 | 原样保留 |

`afterSettings()` 里 `#cloudForm` / `#cloudVerify` 的绑定代码**保留未删**（现在恒为 `null`、安全空转），避免 `tests/settings-loading.test.js` 因缺节点崩溃，也方便回退。

## 4. 「默认且仅默认可选平台模型」的证据

`src/ui/settings.js` 新增：

```js
// R7：试验阶段默认且仅默认可选平台模型。自带 Key 的服务商只在「用户已经存过非平台配置」时才出现在下拉里，
// 保证已保存的 Key 仍可读取/使用，同时不诱导新用户去填自己的 Key。
const advancedAi = !hosted || !!(c.key || c.base || c.sttKey || c.audioKey || c.audioBase || c.audioModel);
```

下拉渲染加一层过滤：

```js
.filter(([k]) => k === 'hosted' || advancedAi || c.provider !== 'hosted')
```

实测三种状态（data:URL 方式真实调用 `renderSettings()`）：

| 场景 | `#aiProv` 选项 |
|---|---|
| 已登录、平台可用、本机无任何自带 Key | `hosted`（唯一） |
| 未登录 | `hosted`（唯一） |
| 本机已存 `custom` + `sk-…` | `hosted,modelscope,siliconflow,deepseek,dashscope,moonshot,openrouter,openai,anthropic,custom`（10 个，历史配置仍可选可编辑） |

→ 新用户看不到任何「必须填自带 Key」的入口；老用户的自带 Key 配置不会被删除或强制重置。

## 5. 「已保存的 Key 不删、只折叠」的证据

折叠区完整保留全部历史字段（顺序与原实现一致）：

- 服务商私有区：`#aiBase`（仅 custom 显示）、`#aiModel` + `<datalist id="aiModels">`、`#aiKey`（`type="password"`）、`#aiPin` / `#aiPout`
- 花费：`#aiBudget`
- 语音转文字：`#sttBase`、`#sttModel`、`#sttKey`
- 直接音频理解：`#audioBase`、`#audioModel`、`#audioKey`

折叠区外仍保留：向量模型 `#emBase`/`#emModel`/`#emKey`、本机媒体服务 `#mediaPreset`。

保存逻辑 `act('ai-save')` / `act('ai-test')` / `act('stt-save')` / `act('em-save')` **一行未改**，读取路径不变，因此折叠不改变任何读写语义。

CSS 说明：`src/css/shell.css` 只有 `details.set` 系列样式，`advanced-ai` 没有对应规则；CSS 不在本任务 inScope，故使用规格指定的 `class="advanced-ai"` + 内联样式（`border-top`、`padding-top`、`font-size`、`color`），不新增 CSS 文件依赖。

## 6. 真实能力驱动的禁用态（不是只写文案）

```js
// src/ui/settings.js
const capOf = (name, ...args) => {
  try {
    const fn = caps && typeof caps[name] === 'function' ? caps[name] : null;
    const r = fn ? fn(...args) : null;
    return { ok: !!(r && r.ok === true), reason: (r && typeof r.reason === 'string' && r.reason) || '' };
  } catch (e) { return { ok: false, reason: '' }; }
};
```

- 能力行 `#aiCaps`：图片用 `capOf('imageCapability', hostedInfo || {})`、音频用 `capOf('audioCapability')`；可用才显示「可用」，否则显示「暂不可用——<原因>」。
- 音频门禁 `#audioGate`：在自带音频配置上方，明确「平台音频：暂不可用——…。下列字段仅供自带 Key 的音频服务使用，平台不会读取它们。」
- **额度/模型加载完成后就地刷新**：`loadHosted()` 在 `container.innerHTML = hostedHtml(...)` 之后调用 `syncCapsRow()`，避免「先渲染时 `visionModels` 还没到 → 一直显示不可用」的假禁用。
- **fail-closed**：`caps` 为 `undefined`（测试环境 mock 未提供）或函数抛错时，`capOf` 返回 `{ok:false}` —— 宁可禁用也不静默放行。
- 空 `models`（云函数配置未就绪）：`hostedHtml` 渲染 `TEXT_DISABLED_REASON`（「平台模型暂未配置，请稍后重试」）+ 重试按钮，且**不回退**到自带 Key 模型；同一分支里若云端仍给了 `monthLimit`，额度信息照常显示（不因能力缺失而吞掉额度）。

## 7. 给 t7（Agent 输入区）的直接调用示例

```js
// src/ui/agentui.js 顶部
import { audioCapability, imageCapability, MEDIA_DISABLED_REASON } from '../core/ai-capability.js';

// 录音前（无参调用即可，签名位保留只是为了与另外两个函数统一）
const cap = audioCapability();
if (!cap.ok) {
  toast(cap.reason);          // → 「试验阶段仅 DeepSeek V4.1 Flash，图片与音频暂不可用」
  setVoiceState('idle');
  return false;
}

// 发送图片前
const img = imageCapability(await cloud.aiInfo().catch(() => ({})));
if (!img.ok) {
  toast(img.reason);
  return false;
}
```

约定：t7 不要 `import` 除 `audioCapability` / `imageCapability` / `MEDIA_DISABLED_REASON` 之外的实现细节，不要自己再写一份文案；`src/ai/capabilities.js`（provider 层 `audioCapabilities(cfg)`）**保留不动**，供 `tests/voice-provider.test.js` 与未来自带 Key 场景使用，两个模块互不 import。

## 8. README 可直接粘贴的试验阶段说明（待 t10 合并）

`README.md` 原文（实测行号）：

- `README.md:13`：`- 个人数据存在浏览器里（IndexedDB）；登录腾讯云开发（邮箱验证码）后多设备同步，备用 Gist`
- `README.md:14`：`- 学习 Agent：自测与掌握度、学习方法档案、对话纪要、学习日志、导出 Anki；“导出给 AI”把背景整理成 ChatGPT、Claude Code（CLAUDE.md / AGENTS.md / SKILL.md）、v0、Lovable、秒哒等工具能用的格式`

建议改为：

```markdown
- 个人数据存在浏览器里（IndexedDB）；在首页用邮箱验证码登录腾讯云开发后多设备同步，备用 Gist。模型方式等非秘密 AI 配置随账号同步，API Key 只留在本设备
- 学习 Agent：自测与掌握度、学习方法档案、对话纪要、学习日志、导出 Anki；“导出给 AI”把背景整理成 ChatGPT、Claude Code（CLAUDE.md / AGENTS.md / SKILL.md）、v0、Lovable、秒哒等工具能用的格式
- 平台 AI 服务（试验阶段）由项目方统一提供，当前仅提供 DeepSeek V4.1 Flash 文本能力；额度以云端实时规则为准，用户无需自带 API Key；图像与音频暂不可用，相关入口已禁用
```

**待 t10 合并：是。**

## 9. 给 t10 / 词典维护者的交接项

1. **`src/i18n-en.json` 未同步（不在 t12 inScope）**。以下中文键已不再出现在 UI，英文词典里的旧条目成为死条目，无害但可清理：
   - `平台模型（登录后可用，有免费额度）`
   - `由本站提供模型，不用自己注册 Key。需要先在下面“账号与云端同步”里用邮箱登录；每人每天和每月有免费次数，用完后可以换成自己的 Key。`
   - `学习 Agent 用本站提供的模型，登录后就能用，不需要自己的 Key。每天和每月有免费次数，用完后可以换成自己的服务商。`
2. **新增文案尚无英文译条目**，英文界面下会回落到中文（`src/i18n.js` 的 `t()` 对缺失键返回原串，不报错、不空白）。需要补译的原始串：
   - `PLATFORM_AI_COPY` 整段
   - `平台 AI 服务（试验阶段）`
   - `高级：自带 API 服务（仅本设备）`
   - `高级：自定义接口（自带 Key，仅本设备）`
   - `图片：可用（云端已声明当前模型支持图片）。` / `图片：暂不可用——{}。`
   - `音频：可用。` / `音频：暂不可用——{}。`
   - `平台音频：可用。` / `平台音频：暂不可用——{}。下列字段仅供自带 Key 的音频服务使用，平台不会读取它们。`
   - `当前由项目方提供的平台模型：{}（实际模型名以云端返回为准）。`
   - `邮箱验证码登录已经搬到首页。……` 整段、`去首页登录`、`平台模型暂未配置，请稍后重试`
3. **`index.html` 无需 t10 补预取**：`src/core/ai-capability.js` 的 `<link rel="modulepreload" href="src/core/ai-capability.js">` 由 captain 于本轮开工前预置，`node --test tests/n9.test.js` → 1 pass / 0 fail 已验证。
4. 保留仍在使用的英文键：`先在“账号与云端同步”里用邮箱登录，才能用平台模型。`（`hostedHtml` 未登录分支仍逐字使用，`tests/settings-loading.test.js` 断言依赖）。

## 10. 测试结果

| 编号 | 命令 | 实际值 | 阈值 | 结论 |
|---|---|---|---|---|
| T-1 | `cd learning-hub && node --test tests/v33-ai-capability.test.js` | 7 pass / 0 fail | 0 fail | 通过 |
| T-2 | `cd learning-hub && node --test tests/settings-loading.test.js` | 10 pass / 0 fail | 0 fail | 通过 |
| T-3 | `cd learning-hub && node --test tests/n9.test.js` | 1 pass / 0 fail | 0 fail | 通过 |
| T-4 | `cd learning-hub && node --test tests/i18n.test.js` | pass / 0 fail | 0 fail | 通过 |
| T-5 | `cd learning-hub && node --test tests/*.test.js` | **357 tests / 357 pass / 0 fail**（连续 3 次一致） | 0 fail | 通过 |
| T-6 | `cd learning-hub && git diff --check -- src/ai/providers.js src/ui/settings.js src/core/ai-capability.js` | 无输出，exit 0 | exit 0 | 通过 |
| T-7 | `cd learning-hub && git rev-parse HEAD` | `aae81d8b336f2bbc658ddb84576c446c6b41811a` | 与基线一致 | 通过（未 commit、未 push） |

新增用例覆盖（`tests/v33-ai-capability.test.js`，7 条）：

1. `textCapability 只认 models[0]：有模型即可用，缺失/空/非数组一律不可用`
2. `imageCapability 用 visionModels ∩ models 判定，不看模型名、不看本机配置`
3. `audioCapability 生产恒不可用，带实参也只返回 {ok:false, reason}`
4. `__setAudioCapabilityForTest 只影响测试路径，复位后生产语义立即恢复`（含替身抛错不外泄、非法返回值收敛）
5. `三个能力函数恒返回 {ok, reason} 形状，不返回旧 supported 字段`
6. `platformModel 取 models[0]，缺失返回空串`
7. `统一文案：三处常量逐字锁定 R7 事实，且不含被禁止的模糊表述`（断言不含「登录后可用」「每天固定」「即将开放」「免费次数」）

**已知非回归**：调试期间一次全量跑出现 `tests/v33-agentui.test.js` 的 7 条 R4 时序用例失败（`长按 340ms` 类计时断言），单跑该文件 15 pass / 0 fail、重跑全量恢复 357 pass。属并发计时抖动，与本任务改动无关（该文件未被 t12 修改）。

## 11. 回退方案

1. `git checkout -- src/ai/providers.js src/ui/settings.js && rm src/core/ai-capability.js tests/v33-ai-capability.test.js docs/release/reports/t12-ai-capability.md` —— 回到 `aae81d8` 的 R7 前状态。注意 `index.html` 的 preload 行是 captain 预置、`tests/n9.test.js` 依赖它，回退时**不要**删除 `src/core/ai-capability.js` 那行 preload，或同时回退 index.html（由 captain 决定）。
2. 若只想关掉能力门禁、保留文案：把 `settings.js` 里 `capOf` 的返回值改成常量 `{ok:true, reason:''}` 即可（不建议，会违反 R7 诚实性要求）。
3. `src/ai/capabilities.js` 与 `src/ai/providers.js` 的语音转写路径本轮未动，回退不影响自带 Key 的语音功能。

## 12. 外部控制台待办（非代码，需项目方手动）

1. 云函数 `ai` 的环境变量 `AI_MODELS` 第一个必须就是 `DeepSeek V4.1 Flash` 对应的真实模型 id（`models[0]` 直接展示给用户）。
2. 试验阶段**不要**设置 `AI_VISION_MODELS`（留空 → `visionModels: []` → 前端图片能力保持禁用，与文案一致）。若将来开放图片，必须先改 `ai-capability.js` 的 `MEDIA_DISABLED_REASON` 与 `PLATFORM_AI_COPY`，再同步 README 与 Agent 文案。
3. 音频端点未实现，无需配置；如未来新增，需同步 `audioCapability` 的注入通道与本文档。
4. 额度（`dayLimit` / `monthLimit` / `lightLimit`）按项目方账户与云端实时规则配置，前端不写死任何数值。
