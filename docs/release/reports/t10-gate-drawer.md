# t10 报告：R10 登录门禁 + R12 抽屉点外关闭 + R13 抽屉尺寸 + R11 两处外跳处置（v3.4）

基线 `7622f7d`。本任务**只动** `src/main.js`、`src/ui/agentui.js`、`src/css/{base,shell,mobile}.css`，新建两个测试文件与本报告。
**未碰** `index.html`、`sw.js`（归 t11）、`src/ui/reader.js`（归 t9）、`settings.js`、`src/core/**`、`cloudbase/**`。
`agentui.js` 里涉及 t8 的能力接线（`refreshToolCap` / 平台朗读）是随 R12 的 `closeAgent()` 资源释放一起落的最小集合，函数与数据仍由 t8 的 `src/core/ai-tools.js` 提供，本任务不重复实现。

## 1 改动文件

| 文件 | 变化 | 说明 |
|---|---|---|
| `learning-hub/src/main.js` | +48 / −1 | `gateDecision` 纯函数 + `render()` 门禁早退 + `renderGate()` + offline 说明条 + 引导弹窗遮挡 |
| `learning-hub/src/ui/agentui.js` | +110 / −8 | R12 三种触发 + `closeAgent()` 资源释放 + R11 两条链接 + 能力接线 |
| `learning-hub/src/css/base.css` | +31 / −2 | `--agent-w` 解耦 + R10 门禁样式段 |
| `learning-hub/src/css/shell.css` | +13 / −8 | `.dw` 与三条联动改用 `--agent-w` + `.inb` / `#agentIn` 尺寸 |
| `learning-hub/src/css/mobile.css` | +15 / −2 | 手机高度 `dvh` 双声明 + 上滑高度 + IME 候选框 |
| `learning-hub/tests/v34-gate.test.js` | 新建 142 行 / 18 条 | R10 |
| `learning-hub/tests/v34-drawer.test.js` | 新建 229 行 / 18 条 | R12 + R13 |
| `learning-hub/docs/release/reports/t10-gate-drawer.md` | 新建（本文件） | 逐点证据 + 实测数值 + 诚实边界 |

`git diff --stat` → `5 files changed, 199 insertions(+), 26 deletions(-)`。

## 2 R10 登录门禁

### 2.1 判定（纯函数，零自由变量）

```js
export function gateDecision({ page, available, signedIn }) {
  if (!available) return 'offline';
  if (signedIn) return 'pass';
  return page === 'legal' ? 'pass' : 'login';
}
```

优先级顺序**不可调换**，理由逐条：

1. `!available` 必须最先判。没接云端的自建站点永远登录不了（`cloud.sendCode()` 首行就 throw「这个网站还没有接云端」），放在后面会把它永久锁死在门外。
2. `signedIn` 早于 legal：已登录用户没有任何必要再看一次登录页。
3. `page === 'legal'` 放行：登录卡要求勾选《用户协议》《隐私政策》，拦了就等于要求用户同意一份打不开的文件。
4. 其余一律 `'login'`，包括 `#/public`。公共区域由 `public.js` 内部的两道判断兜底，门禁不替它做例外。

### 2.2 接进 `render()`

```js
const page = seg[0] || 'home';
const gate = gateDecision({ page, available: cloud.available(), signedIn: cloud.signedIn() });
if (gate === 'login') { renderGate(); return; }
```

门禁位于 `renderHome()` 与 `await renderSettings()` **之前**（G7/G8 断言），所以未登录时不会白跑任何私有页面的数据读取。**不改写 `location.hash`、不重定向**：登录成功后原路由天然还在，`refresh()` 重渲染即回到原页面。全仓 `location.replace(` 仍只有 `#/tree` 那一次（G9）。

### 2.3 `renderGate()`

顺序（任一环节缺失都会露出上一位用户的痕迹）：

1. 收浮层：`dw-open` → `closeAgent()`；`rd-open` → `[data-act="rd-close"]`；`qn-open` → `[data-act="qn-close"]`；`#obDlg[open]` → `.close()`。
2. 打标记：`body.dataset.page='gate'`、`body.dataset.gate='login'`（CSS 靠这两个属性把侧栏/导航/悬浮按钮全部收掉）。
3. 清空 `#side` / `#mtop` / `#mnav`（不暴露方向列表与「公共区域」）。
4. `#view` 写 `<div class="gate" data-gate-page="login">`：标题 + 一句解释 + `${homeAccountHtml()}` + 条款入口。
5. `pickBar(); scrollTo(0, 0);`

`homeAccountHtml()` 直接复用 `home.js` 的三态账号卡（未接云端 / 未登录 / 已登录），**没有另写一套登录表单**；`home.js` 一行未改（G16）。

### 2.4 offline 说明条与状态摘除

```js
if (gate === 'offline') {
  document.body.dataset.gate = 'offline';
  html = `<p class="note" data-gate-note="offline">当前版本还没有接入云端，…</p>` + html;
} else if (document.body.dataset.gate) {
  delete document.body.dataset.gate;
}
```

`else if` 分支是必须的：从 `login` / `offline` 回到正常态时若不摘标记，CSS 会继续按门禁态排版（`body[data-gate=login] .side{display:none}` 会留下一个没有侧栏的页面）。G18 断言这三件事同时成立。

### 2.5 零 auth 订阅（硬要求）

`render()` 是 `async`，两次并发调用会让 `#view.innerHTML` 乱序写入。而 `store/index.js:15-16` 的 emit 只在 put/del 触发，`cloud.verify()` 只写 localStorage 的 `'learning-hub.cloud'` 键，两者正交 —— 订阅 auth 既收不到「登录成功」事件，还会引入并发渲染。现有 6 条登录/登出路径（`home.js:274`、`home.js:283`、设置的退出、切换账号、外部链接登录、`initNative`）都已在各自末尾调 `refresh()`。

判据：`grep -c 'cloud.onStatus(' src/main.js` == **1**（只剩 `setSyncStatus` 那一处）。G14 断言成立。

### 2.6 引导弹窗

```js
if (document.body.dataset.gate !== 'login' && !store.get('meta', 'onboarded') && …) setTimeout(() => openOnboard(), 400);
```

登录页上只有一个任务（登录），弹开局规划会把它盖住；而且未登录时规划生成也没有云端可用。

## 3 R12 抽屉点外关闭

### 3.1 三种触发，一个收敛点

`pointerdown`（capture）、`wheel` + `touchmove`（capture + passive）、`hashchange` —— 最终**全部**调用既有的 `closeAgent()`，没有第二条关闭路径。断言：`agentui.js` 里 `hidden = true` 全文件只出现 **1 次**（R12-9）。

### 3.2 判定纯函数

```js
export function drawerDismissDecision({ inside = false, dialogOpen = false, opener = false, open = false } = {}) {
  if (!open) return 'ignore';
  if (inside) return 'ignore';
  if (dialogOpen) return 'ignore';
  if (opener) return 'ignore';
  return 'close';
}
```

四个 `ignore` 的来由：

| 入参 | 为什么必须 ignore |
|---|---|
| `open === false` | 抽屉已经关着，外部点击不该产生任何副作用（例如把阅读面板也带关）。 |
| `inside === true` | 抽屉内拖选文字、点按钮、滚动消息区都在这里。用 `closest('#dw')` 判定，不能用 `e.target === dw()`（目标几乎永远是子节点）。 |
| `dialogOpen === true` | 原生 `<dialog>` 的遮罩负责关闭自己；此时关抽屉会连对话框一起失去上下文。 |
| `opener === true` | 点的是打开抽屉的按钮（`.fab` 的 `agent-open` 等）。不排除就会出现「先关后开」的一次闪烁。清单 `DRAWER_OPENER_ACTIONS` 已冻结：`agent-open`/`agent-free`/`agent-news`/`agent-route`/`agent-track`。 |

### 3.3 为什么必须 capture

`kit.js` 的 `bindActs` 在**冒泡阶段**对按钮做 `preventDefault()`。等到冒泡阶段再判，外层内容区的点击可能已经被别的处理器消费或改写过状态。capture 保证判定先于任何业务处理器。

`wheel` / `touchmove` 必须 `passive: true`，否则滚动会被拖慢，Chrome 还会打干预警告。

### 3.4 已知行为（如实记录）

- **一次外部触摸会触发两次判定**：`pointerdown` 先关闭抽屉，随后的 `touchmove` 因 `drawerOpen()` 已为 `false` 而 `ignore`。结果正确（不会重复关闭），但顺序如此，别误以为是 bug。
- 手机上抽屉打开后背景只剩顶部约 22%（`100dvh - min(78dvh,720px)`）+ 底部 96px 的窄带，这是 R13 刻意换来的「可点外部」面积。
- `window.addEventListener('hashchange', …)` 与 `reader.js` 自己的 hashchange 处理器并存，两者互不依赖。

### 3.5 R16 资源释放

```js
export function closeAgent() {
  drawerIntents.invalidate();
  cancelVoice();
  stopPlatformSpeak();     // ← 新增
  window.speechSynthesis?.cancel();
  void stopScreenConsult().catch(() => {});
  document.body.classList.remove('dw-open');
  if (dw()) dw().hidden = true;
}
```

R12 让「点外部」变成高频关闭路径。平台朗读的音频放在 `ObjectURL` 里，原实现只在下一次播放时 revoke，每次关闭都会漏一个可达数 MB 的 Blob。`stopPlatformSpeak()` 先 `pause()` 再 `revokeObjectURL()`（顺序不能反，否则正在播放的 `Audio` 会读到已失效的地址）。

## 4 R13 抽屉尺寸

### 4.1 `--agent-w` 与 `--drawer-w` 解耦（**关键**）

`--drawer-w` 是全局宽度，实测有 8 处引用：`.dw`、`body.dw-open .pickbar/.fab/.qn`、`body.dw-open .app`，以及 `.rd`、`body.rd-open .app`、`body.rd-open .fab`。直接放大它会把阅读面板也加宽到 600px。需求只说 Agent 抽屉加大，所以新增独立变量：

```css
/* base.css */
--drawer-w:min(440px,42vw);        /* 原值不动，.rd 继续吃它 */
--agent-w:clamp(440px,42vw,600px); /* 新增，只给 .dw 与它的三条联动 */
```

`body.rd-open .app` / `.rd` / `body.rd-open .fab` **保持 `var(--drawer-w)` 不变**（R13-11 双向断言）。手机断点里两个变量都归一到 `100vw`，避免 `.pickbar` 的偏移算出负值。

### 4.2 手机高度：`dvh` 优先 + `vh` 回退

```css
height:min(78vh,720px);max-height:calc(100vh - 96px);
height:min(78dvh,720px);max-height:calc(100dvh - 96px);
```

**为什么必须双声明**：`vh` 在 iOS Safari 按「大视口」（含会收起的地址栏）计算，抽屉会顶出屏幕上沿。那时「点抽屉外部关闭」只剩底部 96px 窄带，R12 等于半失效。支持 `dvh` 的浏览器吃后两行，不支持的吃前两行，顺序不能反。96px = 底部导航 78px + 安全区余量 18px。

`shell.css` 里 `@media (max-width:820px){.dw{…height:86vh}}` 那条是死规则（被 `mobile.css` 后加载覆盖），按修订稿**本轮不改**。

### 4.3 输入区与 IME

```css
.inb{padding:6px 12px 8px;margin-top:4px}   /* 原 8/14/12 + 6 */
.inb-r{…;margin-top:4px}                     /* 原 6 */
.inb-tools{…;margin:0 0 4px}                 /* 原 0 0 6px */
#agentIn{min-width:0;width:100%;resize:vertical;height:46px;min-height:40px;max-height:32vh;overflow-y:auto}
```

- 不写死 `resize:none`（原来也没有），保留用户可拖高；`max-height:32vh` 防止把工具条挤出屏幕。
- **没有改 `rows="2"`** —— 那是标签属性，改它会让静态断言出现无关 diff。
- `mobile.css` 里 `.dw` 的 `overflow:hidden` → `overflow:visible`：`hidden` 会裁掉输入法候选框。圆角改由 `.dw-h{border-radius:18px 18px 0 0}` 与 `.dw>.inb:last-of-type{border-radius:0 0 18px 18px}` 补齐。

## 5 R11 两处处置

| 位置 | 改动 | 理由 |
|---|---|---|
| `agentui.js:173`（`srcHtml` 的 news 分支） | 加 `data-act="rd-link" data-t`，**保留** `target="_blank" rel="noopener"` | 点资讯来源改为打开站内阅读面板。`target` 是降级保险：万一两层 `preventDefault()` 都失效，也只是多开一个标签页，用户仍在原页面。 |
| `agentui.js:749`（`.dsrc` 原文链接） | 同上，另带 `data-src` | `rd-link` 在 `found` 为假时用 `dataset.t` / `dataset.src` 调 `M.addAdhoc()`，缺了会把 URL 当标题。 |
| `agentui.js:173` 的 news 分支 | **省略** `data-src` | `rd-link` 会把它当「来源」写进资讯记录；这里没有真实来源可填，硬编码一个中文串会污染数据（P5 裁定）。 |
| `agentui.js:789`（用户消息附件） | **零改动** | 非资讯条目，用户自己贴的链接，按设计保留。 |
| `src/ui/settings.js:129` | **零改动** | 非资讯条目（GitHub 令牌创建页），按设计保留。 |

`grep -c 'target="_blank"' src/ui/agentui.js` = **3**（news chip / `.dsrc` / 用户附件），与基线一致。

## 6 测试

### 6.1 新建 `tests/v34-gate.test.js`（18 条，全绿）

| 编号 | 断言 |
|---|---|
| G1 | `gateDecision` 可从 `main.js` 原文切片求值（不是复制一份副本） |
| G2 | 没接云端 → `'offline'`（三个路由） |
| G3 | 没接云端 + `signedIn` 为真 → 仍 `'offline'`（优先级可证） |
| G4 | 已登录四个路由（home/me/settings/public）全 `'pass'` |
| G5 | 未登录四个路由全 `'login'` |
| G6 | 未登录 + `legal` → `'pass'`；`'terms'`/`'privacy'` 不因 seg[1] 放行 |
| G7 | 门禁早于 `#view` 写入与导航渲染 |
| G8 | 门禁早于 `renderHome()` / `await renderSettings()` / `renderMe()` |
| G9 | 早退分支存在；`location.replace(` 计数 = 1；无 `location.assign(` / `location.href =` |
| G10 | `renderGate` 清空 `#side`/`#mtop`/`#mnav` |
| G11 | `renderGate` 收起四类浮层 |
| G12 | import 行含 `homeAccountHtml`；`renderGate` 嵌 `${homeAccountHtml()}` |
| G13 | 引导弹窗带 `dataset.gate !== 'login'` 前缀 |
| G14 | 无 `cloud.onAuth`；`cloud.onStatus(` 计数 = 1 |
| G15 | base.css 四条门禁选择器齐全 |
| G16 | `home.js` 不含 `gateDecision` / `data-gate` |
| G17 | `cloud.js` 不含 `gateDecision` / `renderGate` |
| G18 | offline 说明条带 `data-gate-note`；`pass` 分支删 `dataset.gate` |

### 6.2 新建 `tests/v34-drawer.test.js`（18 条，全绿）

纯函数层 R12-1～R12-7（六种入参组合 + 清单冻结）、注册层 R12-8（capture / passive 参数逐字）、收敛层 R12-9～R12-10、**监听实跑层** R12-15～R12-18（把三个监听从最小 DOM 壳子里抓出来，喂假事件看 `dw-open` 是否真被移除）、尺寸层 R13-11～R13-14。

R12-15～R12-18 不是「只看注册参数」的形式断言：测试里给 `document.querySelector('#dw')` 与 `body.classList.contains` 做了可切换的桩，`ui.open = true` 后调真实监听，断言 `dw-open` 被移除；`inside` / `opener` / `dialogOpen` 三种情况断言数组为空。

### 6.3 既有测试影响

`node --test tests/*.test.js` → **514 tests / 513 pass / 1 fail**（全量数字随 t9/t11 并行落盘在增长，此数为最终一次运行结果）。

唯一红项：`tests/n9.test.js:13`「index.html 预取了 src 下全部脚本模块」，`AssertionError: src/core/ai-tools.js`（`grep -c 'ai-tools' index.html` = 0）。
**这是 t11 的活**（`index.html` 归 t11，本任务不得触碰）。t8 新增 `src/core/ai-tools.js` 时没有同步 `index.html` 的 modulepreload，与本任务的五个文件无关 —— 把 `agentui.js` 的改动临时 stash 掉，这条依然红。

其余相关文件全绿：`v34-news-link`（20）、`v33-agentui`（15）、`v33-news`、`v33-r2-wiring`、`agentui-vision`、`v33-mobile`、`n12` 等。

## 7 CDP 实测（1280×900 / 390×844，headless Chrome 158）

用 Node 原生 WebSocket 直连 `--remote-debugging-port`，`/json/new?about:blank` 开新 target，`?nostart=1` 避引导弹窗。

| # | 视口 | 操作 | 实测 | 阈值 | 结论 |
|---|---|---|---|---|---|
| A1 | 1280×900 | 打开 Agent，取 `.dw` 矩形 | `width 537`、`height 900`、`top 0`、`left 742` | `530 ≤ w ≤ 620`、`h = 900` | 通过（`clamp(440,42vw=537.6,600)` → 537） |
| A2 | 1280×900 | `.msgs` 高度 | `588` | `≥ 480` | 通过 |
| A3 | 1280×900 | 点左侧内容区 `(60,400)` | `hidden true`、`dw-open false` | 关闭 | 通过 |
| A4 | 390×844 | 打开 Agent，取矩形 | `w 374`、`h 658`、`top 108`、`scrollWidth === clientWidth`（372/372） | `h ≥ 640`、`w ≥ 370`、无横向溢出 | 通过（`min(78dvh=658,720)`） |
| A5 | 390×844 | 点 `.msgs` 中心 | `hidden false` | 不关 | 通过 |
| A6 | 390×844 | 点上方空白 `(195,40)` | `hidden true` | 关闭 | 通过 |
| A7 | 1280×900 | 抽屉内 `.msgs` 滚动 | `hidden false` | 不关 | 通过 |
| A8 | 1280×900 | `.main` 上 `wheel deltaY 300` | `hidden true` | 关闭 | 通过 |

输入框与安全边界：

| 视口 | `#agentIn` 高度 | `getComputedStyle().resize` | `#agentSend` 底边 vs `.dw` 底边 |
|---|---|---|---|
| 1280×900 | `46` | `vertical` | `869 < 900` |
| 390×844 | `46` | `vertical` | `753 < 766` |

**阅读面板未被连带加宽**（这是 `--agent-w` 解耦的核心证据）：

```
.rd 宽度 = 440        （期望 440，未变）
--drawer-w = min(440px,42vw)      （原值）
--agent-w  = clamp(440px,42vw,600px)
小屏 .rd 打开时 body.rd-open 仍然生效
```

**R10 实测**（清掉 localStorage 登录态后刷新 `?nostart=1#/`）：

```
cloud.available() = true, cloud.signedIn() = false
body.dataset.page = 'gate'
body.dataset.gate = 'login'
存在 [data-gate-page="login"]
存在 [data-act="home-login"]
#side.innerHTML = ''（空串）
#view 文本 = 「我的学习路线 / 这个版本需要先登录，学习进度、笔记和 AI 配置才能跟着账号走。 / 登录后同步你的…」
```

**Console error 数：0**（`Runtime.exceptionThrown` 与 `Runtime.consoleAPICalled` 里 `type === 'error'` 双路采集，桌面与手机两轮均为空）。

## 8 诚实边界（本任务没做到 / 不能证明的）

1. **没有真机**。A4/A5/A6 是 Chrome headless 的移动视口模拟，不是 iOS Safari 或 Android 实机。`dvh` 行为在 headless 下走的是桌面实现 —— 双声明是照着规范写的，`100dvh` 在 iOS 上的实际收放**只能由用户真机确认**。
2. **IME 候选框没有被真正测过**。`overflow:hidden → visible` 是修法，但 headless 里没有输入法，无法渲染候选框。若真机上仍被裁，回退方案是 `.dw{overflow:clip}`（clip 不影响圆角，但同样可能裁），两种都要用户在真机上看一眼。
3. **没有真实登录态**。R10 的「登录后回到原路由」是逻辑推断（门禁不改 hash + 现有 6 条路径都调 `refresh()`），没有真的走一遍短信验证码 —— 那需要真实手机号与云端额度。
4. **`#/public` 未登录时被门禁挡住**，只验证了它返回 `'login'`，没有验证 public.js 内部两道兜底的实际表现。
5. **`--agent-w` 在 820px～1280px 之间**没有逐档实测，只验证了 390 与 1280 两个端点。`clamp(440px, 42vw, 600px)` 在 1050px 视口下是 440px（42vw=441 才刚过 440），中间档是否「够大」是主观判断。
6. **`touchmove` 关闭路径**在 headless 里只用合成事件测了判定，没有真实手指触摸。
7. `tests/n9.test.js` 的红项（缺 `ai-tools.js` 的 modulepreload）**未修**，归 t11。

## 9 回退

两个需求可以独立回退（文件不重叠）：

- **R10**：`git revert` 该提交 → `main.js` 与 `base.css` 回到无门禁态（`base.css` 里 R10 段与 R13 段是不同的两块，互不包含）。
- **R12+R13**：`git revert` → `agentui.js` 与三个 CSS 回到原状。注意 `closeAgent()` 里的 `stopPlatformSpeak()` 会一起被撤掉，那时平台朗读的 Blob 泄漏会回来 —— 若只回退 R12 的监听而保留资源释放，需要手工拆。

`git revert` 只回退仓库，**不是线上回退**。线上是 GitHub Pages，需要重新构建发布才生效。

## 10 待用户在真机确认的三件事

1. iOS Safari 打开 Agent 抽屉，确认它没有被地址栏顶出屏幕上沿（`dvh` 生效），且上方能点到内容区。
2. Android Chrome 打开抽屉后点输入框，看候选框是否被裁（`overflow:visible` 是否够）。
3. 输入框右下角拖拽手柄是否可见可拖（`resize:vertical`）。
