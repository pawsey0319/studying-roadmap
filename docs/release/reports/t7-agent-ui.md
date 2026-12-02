# t7 报告：R4 Agent 输入区化简 + 长按发送即语音

- 任务：t7（v3.3 R4）
- 执行成员：exec-b；attempt_id：`e6240117-3a09-41b6-9f3c-11a39c42b583`
- 时间：2026-12-01 22:05 CST
- 依据：`docs/release/v3.3-spec-agent-news.md` §2.1/§2.2/§2.3/§4.1/§4.2/§6.1/§6.3/§7.1/§7.2；`docs/release/v3.3-spec-ai-records.md` §1（R7 契约与交接）
- 工具：node v24.20.0、Chrome（headless，真实 PointerEvent）、`python3 -m http.server`
- 工作区：`/Users/pawsey/Desktop/学习/learning-hub`，HEAD `aae81d8`（未 commit、未 push）

## 1 改动文件（仅 in-scope）

| 文件 | 类型 | 改动 |
|---|---|---|
| `src/ui/agentui.js` | 改（+218/−26） | `:9` 门禁改源为 R7 契约；新增纯函数 `holdDecision` 与可测工厂 `createHoldMachine` + 图片能力块；`renderDrawer()` 输入区 DOM 与绑定整体替换 |
| `src/css/shell.css` | 改（+6/−3） | 仅替换「Agent 图片 / 语音输入」段 3 行 → 5 行 |
| `tests/v33-agentui.test.js` | 新增（180 行 / 15 用例） | 8 条 `holdDecision` 纯函数 + 7 条 `createHoldMachine` 真实定时器时序用例 |
| `docs/release/reports/t7-agent-ui.md` | 新增 | 本报告 |

`git diff --stat -- src/ui/agentui.js src/css/shell.css`：

```
 src/css/shell.css  |   6 +-
 src/ui/agentui.js  | 218 ++++++++++++++++++++++++++++++++++++++++++++++++------
 2 files changed, 198 insertions(+), 26 deletions(-)
```

未触碰：`index.html`、`sw.js`、`src/main.js`、`src/ui/settings.js`、`src/core/ai-capability.js`（t12 独占，只读引用）、`src/ai/capabilities.js`（provider 层纯函数，保留）、`src/css/mobile.css`、`src/core/voice.js`、`data/`、`content/`、`README.md`。

## 2 行为契约（落地形态）

### 2.1 输入区 DOM

```html
<div class="inb-tools"><label class="btn sm gh{dis}" for="agentImg" aria-label="添加图片（试验阶段按能力启用）"{aria-disabled}>附件</label><input id="agentImg" type="file" accept="image/*" hidden></div>
<textarea id="agentIn" rows="2" aria-label="给学习 Agent 的问题" autocomplete="off"{disabled}></textarea>
<div class="inb-r"><span class="fnt small" id="agentStatus" role="status"></span>
<button type="submit" class="btn pri" id="agentSend"{disabled}>发送|停止</button></div>
```

- 单一主发送按钮 `#agentSend`；图片降级为收起式「附件」label；`#agentIn` **已删除 `placeholder`，保留 `aria-label`**。
- 删除 `#voiceHold`、`#voiceAccessible`、`#voiceCancel`、`#voiceStatus` 与 `act('voice-mode')` 按钮；未新增 `act('agent-voice')`。
- 删除原 `.inb-r` 里的常驻提示文字「需要时会自己去查你的笔记和资讯」。
- `act('voice-mode')` 在 `src/main.js` 注册的 action **仍保留**（规格 §2.3 允许），只是 R4 UI 不再渲染触发点。

### 2.2 音频双真相

| 项 | 落地 |
|---|---|
| UI 门禁唯一真相 | `src/core/ai-capability.js`（t12），`audioCapability()` **无参**调用 |
| 旧门禁 | `src/ui/agentui.js:284` 的 `audioCapabilities(cfg)[...]` 已删除（含依赖它的 `cap.limits.audioMaxSeconds` toast） |
| provider 层 | `src/ai/capabilities.js` 保留不动，仍供 `tests/voice-provider.test.js`（9 pass） |
| 两模块互相 import | 无 |
| 生产返回值 | 恒 `{ ok: false, reason: '试验阶段仅 DeepSeek V4.1 Flash，图片与音频暂不可用' }` |
| 能力不可用时的动作 | `toast(cap.reason)` → 立刻回 `IDLE`；**不调 `getUserMedia`、不建 `MediaRecorder`、不调 `voice.start`、不发音频请求** |

图片能力同样来自 t12：渲染前 `refreshImageCap()` 调 `imageCapability(info, local)`（`info` 来自 `cloud.aiInfo()`，`local` 来自 `store.localGet('ai')`），`ok:false` 时 label 加 `aria-disabled="true"` + `.dis` 并把 reason 写进 `#agentStatus`，点击时 `preventDefault()` 只 toast，不读文件、不发请求。没有硬编恒真，也没有自创第二份文案。

### 2.3 状态机

`HOLD_MS = 300`、`MOVE_CANCEL_PX = 12`（PENDING）、`SLIDE_CANCEL_PX = 80`（RECORDING），与规格 §2.2/§4.1 一致。

| 阶段 | 事件 | 出口 |
|---|---|---|
| IDLE | pointerdown / keydown(Enter,Space) | → PENDING（记录 `pointerId`、起点、`at`；不发文本、不申请麦克风） |
| PENDING | 300ms 定时到 + 位移 ≤12px + `audioCapability().ok` | → RECORDING（`data-state=recording`、vibrate(10)、`voice.start()`） |
| PENDING | 300ms 定时到 + `ok===false` | → BLOCKED 出口（toast reason + `cancelVoice()` + 复位 IDLE） |
| PENDING | 松手且 `elapsed < 300` | → 提交一次表单（`form.requestSubmit()`） |
| PENDING | `abs(dx)>12` 或 `abs(dy)>12` | → CANCELLED（不录音、不提交） |
| RECORDING | `abs(dx)>80` 或 `dy<-80` | → CANCELLED（`voice.cancel()`） |
| RECORDING | 松手 | → `VOICE_HELD=false; voice.release()` |
| 任意 | pointercancel / blur / visibilitychange / pagehide | → `cancelVoice()` + 复位 |

规格评审第 5 条阻塞的顺序 bug 已按要求落地：`end()` 内**先** `const elapsed = now() - hold.at;` **再** `const state = hold.state;` **再** `clearTimeout`，最后才分支。

### 2.4 本次修复的短按 bug

captain 实测（m00584）报告「短按发文本无反应（按 60ms 松手，`submit=0`、textarea 文字仍在）」。根因与修法：

- 根因：blocked 分支在 `resetHold()` 之后又写 `hold.state = 'BLOCKED'`，而 `begin()` 用 `active()`（PENDING/RECORDING）做守卫；一旦 `hold.at === 0` 的残留状态把 `elapsed` 算成巨大值，`end()` 的 `'text'` 分支就永远走不到，两条路（原生 click 已被 `pointerdown` 的 `preventDefault()` 关掉、`requestSubmit()` 又被跳过）一起断掉。
- 修法：①删除 `hold.state='BLOCKED'` 死代码，blocked 出口一律复归 IDLE；②`begin()` 开头无条件 `resetHold()` 清掉上一条手势的残留终态；③`end()` 无条件按 `holdDecision` 判定后再 `resetHold()`；④新增 `CLICK_GUARD_MS=400` 的 click 闸门，短按提交后吞掉浏览器补发的 `click`，避免鼠标端发两条；⑤把状态机抽成模块级工厂 `createHoldMachine()`，`renderDrawer()` 只做接线，从而可以用真实定时器写回归用例。

## 3 验收（格式：编号｜命令｜实际值｜阈值｜通过/失败）

| 编号 | 命令 | 实际值 | 阈值 | 结果 |
|---|---|---|---|---|
| A1 | `node --check src/ui/agentui.js` | `SYNTAX_OK`，exit 0 | exit 0 | 通过 |
| A2 | `node --test tests/v33-agentui.test.js` | `tests 15 / pass 15 / fail 0` | fail 0 且 ≥8 用例 | 通过 |
| A3 | `node --test tests/voice-provider.test.js` | `tests 9 / pass 9 / fail 0` | 9 pass / 0 fail | 通过 |
| A4 | `node --test tests/*.test.js` | `tests 357 / pass 357 / fail 0`，exit 0 | fail 0 | 通过 |
| A5 | `git diff --check` | 无输出，exit 0 | 无空白错误 | 通过 |
| A6 | `grep -c 'audioCapabilities' src/ui/agentui.js` | `0` | 0 | 通过 |
| A7 | `grep -cE 'voiceHold\|voiceAccessible\|voiceCancel\|voiceStatus' src/ui/agentui.js` | `0` | 0 | 通过 |
| A8 | `grep -c 'id="agentIn".*placeholder' src/ui/agentui.js` | `0` | 0 | 通过 |
| A9 | `grep -c 'aria-label="给学习 Agent 的问题"' src/ui/agentui.js` | `1`（`:659`） | ≥1 | 通过 |
| A10 | 真实 PointerEvent 短按 60ms（headless Chrome，`pointerType:'touch'`） | `submit=1 start=0`，未发音频、未申请麦克风 | submit=1 且 start=0 | 通过 |
| A11 | 真实 PointerEvent 长按 400ms + `ok:false` | `state=IDLE start=0 dataState=""`，`notify:R7-BLOCKED`，松手 `submit=0` | 零麦克风 + 回 IDLE + 不补发文本 | 通过 |
| A12 | 长按一次后再短按（回归） | `submit=1` | submit=1 | 通过 |
| A13 | 真实 PointerEvent 长按 350ms + `ok:true` | `state=RECORDING start=1 dataState="recording"`；松手 `release=1 submit=0 dataState=""` | 进录音 + 松手 release + 复位 | 通过 |
| A14 | 鼠标端短按 + 浏览器补发 click | `submit=1`（不重复） | submit=1 | 通过 |
| A15 | 390 宽输入区高度对比（headless Chrome 探针页） | `.inb` 192.6px → 170.8px（**−21.8px**）；`.inb-tools` 55.4px → 24.6px（约 2.31 行 → 1.03 行） | 高度明显下降 | 通过 |
| A16 | 390 宽横向溢出 | 探针 `scrollWidth=388 === clientWidth=388`，`overflow=false` | 无横向溢出 | 通过 |
| A17 | 390 宽旧控件存在性 | `voiceHold=false voiceAccessible=false voiceCancel=false voiceStatus=false` | 全部 false | 通过 |
| A18 | 控制台报错（headless Chrome 挂 `error`/`unhandledrejection`/`console.error`/`console.warn` 四路钩子后 import 模块 + 跑一次短按） | `import ok, exports=15`、`submit=1`，四路钩子**零捕获** | 0 条 | 通过 |
| A19 | `git diff --stat` 归属 | 仅 `src/css/shell.css`(+6/−3)、`src/ui/agentui.js`(+218/−26)、新增 `tests/v33-agentui.test.js` | 只碰 in-scope | 通过 |

### 3.1 未覆盖项（明确不由本报告声称）

- **真机长按手感（iOS Safari / Android Chrome 的震动、按住选词抑制、手指滑动跟手度）由用户最后验证**，本报告只证明状态机时序与 DOM 结构，**不声称真机通过**。
- CDP 端到端 6 步（规格 §6.2）是 **t10** 的验收项；本报告用 headless Chrome + 真实 `PointerEvent` 复现了其中 ②③④⑤ 的核心断言，但没有在真实抽屉全链路（登录态、真实平台模型）里跑，不作为 t10 的替代。
- A15/A16 的视口：headless Chrome 忽略 `--window-size=390`（`innerWidth` 恒为 500），故改用固定 `width:390px` 的探针容器承载真实 `shell.css` 测量，测的是样式表在 390 内容宽度下的真实表现，不是模拟器。

## 4 与其它任务的边界

- 依赖：t21（评审 pass）、t6（exec-a，首页登录 + `ai-config.js`）已完成；t12 的 `src/core/ai-capability.js` 已落盘且导出与本任务 import 一致（`audioCapability`/`imageCapability`/`MEDIA_DISABLED_REASON`）。captain 于 21:41 用 `edit_plan` 将 t7 deps 调整为 `["t21","t6"]` 后解锁。
- 未改动 t12 剩余工作会碰的 `src/ai/providers.js`、`src/ui/settings.js`；未改动 exec-c 的 `src/ui/reader.js`/`pages.js`/`learning-sessions.js`；未改动 exec-d 的 `src/ui/deskbar.js`/`edgeback.js`/`src/css/mobile.css`。
- `index.html` 的 4 行 modulepreload 由 captain 预置，本任务未改；`?boot=20261201v32` 与 `sw.js` 的 `lh-v3-17` 均未变。
- 回退：R4 只需 revert `src/ui/agentui.js` 与 `src/css/shell.css` 两个文件并删除 `tests/v33-agentui.test.js`。

## 5 已知遗留

- `holdDecision` 的 `state !== PENDING && state !== RECORDING` 分支返回 `'ignore'`（原设计为 `'text'`）。这是为了让「已复位/未知终态」不再触发提交，语义与规格 §6.1 五条断言不冲突（五条断言里没有该分支），但属于对规格的一处收敛，若评审希望严格返回 `'text'` 请指出。
- 图片能力结果有 30s 进程内缓存（`IMAGE_RECHECK_MS`），登录态变化后最长 30s 才刷新；能力为 false 时点击 label 会强制 `refreshImageCap()` 之前先 toast，不阻塞交互。
