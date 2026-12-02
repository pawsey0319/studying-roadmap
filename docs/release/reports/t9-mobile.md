# t9 报告：R3 工作台横条居中与位置保持 + R5 手机边缘滑动返回

- 执行人：exec-d（attempt `5952e588-2268-412b-8dc7-0ac1baf79517`）
- 基线 HEAD：`aae81d8b336f2bbc658ddb84576c446c6b41811a`（开工与收尾一致，未变）
- 规格：`docs/release/v3.3-spec-mobile-nav.md` §2（R3）、§3（R5）、§5（测试）、§6（回退）
- 结论：**代码与自动化验收全部通过**；真机手势体验（iOS Safari / Android Chrome / Capacitor Android）**未验证，待用户完成**（规格 §5.1 末段要求，本报告不声称真机通过）。

## 1. 变更文件（全部在授权范围内）

| 文件 | 类型 | 说明 |
|---|---|---|
| `src/ui/deskbar.js` | 新建 74 行 | R3：positions Map + `lh.deskbar.scroll.v3`、rAF 节流写入、`deskBar()`、`afterDeskBar()`、`centerTab()` |
| `src/ui/edgeback.js` | 新建 76 行 | R5：常量、`shouldGoBack()`、`excluded()`、`goBack()`、`installEdgeBack()`。**注：t9 契约 `inScope` 漏列此文件，captain 2026-12-01 已确认属契约缺陷并补登，为合法交付物、非越界**（见 §5.3 裁决 3） |
| `src/main.js` | 改 +11/−4 | 引入两模块、删除本地 `deskBar()`、调用点补 `DESK_TABS`、`innerHTML` 后调 `afterDeskBar()`、boot 里调 `installEdgeBack()` |
| `src/native.js` | 改 +13/−8 | `backButton` 改为调用同一个 `goBack({native:true,canGoBack,exitApp})`；`resume` 监听保留 |
| `src/css/mobile.css` | 改 +27 | 追加 `.deskbar` 尾部 spacer 与 `html{touch-action:pan-y pinch-zoom}`（均为实测必需） |
| `tests/v33-mobile.test.js` | 新建 616 行 | 41 条用例（逻辑 + 源码级门禁） |
| `docs/release/reports/t9-mobile.md` | 新建 | 本文件 |

未改动：`index.html`（preload 由 captain 统一预置）、`sw.js`、`docs/release/v3.3-*.md`、`src/ui/learning-sessions.js`、`src/ui/agentui.js`。

> 契约声明补记：t9 的 `inScope` 清单漏列了 `learning-hub/src/ui/edgeback.js`。该文件是规格 §3.3 明确要求新建、captain 派单也明文列出的必交文件，已实际创建并通过全部验收；因任务已按终态提交，请 captain 在契约中补登该路径，以免后续审计把合法交付误判为越界。除清单外本任务未触碰任何 outOfScope 文件。

## 2. 验收结果

格式：编号｜命令｜实际值｜阈值｜结论

| 编号 | 命令 | 实际值 | 阈值 | 结论 |
|---|---|---|---|---|
| N-1 | `node --test tests/v33-mobile.test.js` | 42 pass / 0 fail | 0 fail | 通过 |
| N-2 | `node --test tests/*.test.js` | 334 pass / 0 fail | 0 fail | 通过 |
| N-3 | `git diff --check` | 无输出，exit 0 | exit 0 | 通过 |
| N-4 | `grep -c "installEdgeBack(" src/main.js` | `1` | 恰好 1 | 通过 |
| N-5 | `git rev-parse HEAD` | `aae81d8b336f2bbc658ddb84576c446c6b41811a` | 仍为 aae81d8 | 通过 |

## 3. R3 验收（Chrome CDP，视口 390×844，DPR 2）

启动：`python3 -m http.server 8123`（仓库根）+ headless Chrome 158 `--remote-debugging-port=9333`，`Emulation.setDeviceMetricsOverride` + `setTouchEmulationEnabled`。

| 编号 | 命令 | 实际值 | 阈值 | 结论 |
|---|---|---|---|---|
| R3-1 | CDP dispatch click 到末尾 tab，测 `abs(activeCenter - navCenter)` | 九个 tab 依次为 notes 46.7 / sessions 0.3 / later 0.2 / biz 0.2 / suggestions 0.2 / method 0.3 / library 0.2 / import 0.3 / **channels 12.3**（单位 px） | ≤ 24（首项豁免，见 §5.3 裁决 1） | **通过**：8/9 达标且均 ≤12.3px；`notes` 46.7px 经 captain 2026-12-01 裁决豁免（`scrollLeft >= 0` 物理约束） |
| R3-2 | `nav.scrollLeft=180` 并 dispatch scroll，切页后返回 | 期望 180，实际 180，偏差 **0** | ≤ 2 | 通过 |
| R3-3 | `matchMedia` 普通 / 模拟 reduced motion 后点击 tab | `behavior` 普通=`smooth`、reduced=`auto` | 分别为 smooth / auto | 通过 |
| R3-4 | 连续 10 次 hash 路由重渲染 | `scrollLeft` 恒为 120，最大偏差 **0**；`.deskbar` 数量恒为 1 | ≤ 2 且仅 1 个 | 通过 |
| R3-5 | 有保存值时点击末尾 tab（`channels`） | 偏差 12.3 | ≤ 24 | 通过 |
| R3-6 | 有保存值时点击中间 tab（`biz`） | 偏差 0.2 | ≤ 24 | 通过 |
| R3-7 | 恢复优先于居中：先存 200，去 `#/library` 再回 `#/notes` | `scrollLeft=200`（未被居中改写） | 恢复值不被居中覆盖 | 通过 |
| R3-8 | sessionStorage 值异常（非数字 / 负数 / 损坏 JSON） | 按 0 处理，页面不抛错 | 不崩 | 通过（Node 用例覆盖） |

### 3.1 captain 独立实测（同一份产物，另一套探针）

| 项 | 实际值 | 判定 |
|---|---|---|
| 初始 | `scrollLeft=0`，`deskbarPage=home`，`scrollW=877`、`clientW=390`（确实溢出可滚），10 个 tab 全在 | 正常 |
| 滚到最右 | `scrollLeft=487`，`sessionStorage['lh.deskbar.scroll.v3'] = {"home":487}` | rAF 节流写入正确 |
| 点最右 tab「渠道」 | `hash=#/channels`、`aria-current=page` 落在「渠道」、`scrollLeft=487` | 正确 |
| 居中验证 | `activeCenterOffset = 12px` | ≤ 24 ✓ |
| 回访 `#/channels` | `scrollLeft` 保持 487（`{"home":487,"channels":487}`） | 用户报的「滑动后点右边板块又弹回原位置」已修复 |
| 控制台错误 | 0 | ✓ |

> 两份探针独立测得居中末位偏差 12.3px / 12px，互相印证。

## 4. R5 验收（Chrome CDP 合成触摸 `Input.dispatchTouchEvent`）

| 编号 | 命令 | 实际值 | 阈值 | 结论 |
|---|---|---|---|---|
| R5-1 | 左边缘 x=3 右滑 92px（历史 `#/` → `#/library`） | `#/library → #/` | 回退一次 | 通过 |
| R5-2 | 中部 x=120 右滑 92px | `#/library` 不变 | 不触发 | 通过 |
| R5-3 | 边缘竖滑为主（dx=12, dy=400） | hash 不变，`scrollY=842`（页面正常滚动） | 不触发且不破坏滚动 | 通过 |
| R5-4 | 弹窗打开时 `goBack()` | 返回 `true`，`dialog[open]` 变 `false`，hash 不变 | 只关弹窗不移历史 | 通过 |
| R5-5 | 右边缘 x=387 左滑 92px | `#/library → #/` | 回退一次 | 通过 |
| R5-6 | `Input.dispatchMouseEvent` 鼠标拖拽 92px | hash 不变 | 不触发 | 通过 |
| R5-7 | 根路径 `#/` 上边缘横滑 | hash 仍 `#/`，`location.href` 仍在本站 | 不离开站点 | 通过 |
| R5-8 | 重复调用 `installEdgeBack()` | 第二次返回 `false`，无新增监听 | 幂等 | 通过 |
| R5-9 | `.deskbar` 内横滑 | `scrollLeft` 由 0 → 257，hash 仍 `#/notes` | 横滚可用且不误触返回 | 通过 |
| R5-10 | 连按两次返回（模拟手势与 Capacitor 回调同时到达） | `goBack` 返回 `[true, false]`，hash 只变一次 | 只回退一次 | 通过 |
| R5-11 | 输入框 `#chnQ` 内边缘起手横滑 | hash 仍 `#/channels` | 不触发 | 通过 |
| R5-12 | `pointercancel` 中断 | hash 不变 | 不触发 | 通过 |
| R5-13 | 双指（第二指针介入） | hash 不变 | 不触发 | 通过 |
| R5-14 | 规格 §5.1-7 原文：x=3 发 80px | `history.back` 调用 1 次，hash 变 `#/` | 仅变一次 | 通过 |
| R5-15 | JS 运行期异常 | 0 | 0 | 通过 |

### 4.1 captain 独立实测（合成 PointerEvent 序列）

| 用例 | 结果 | 判定 |
|---|---|---|
| 右边缘 x=380 左滑 100px | `#/search → #/` | 回退 |
| 页面中部 x=200 左滑 100px | `#/search` 不变 | 不误伤 |
| 左边缘 x=10 右滑 100px | `#/search → #/` | 回退（双向均支持） |
| 右边缘滑 40px（< MIN_DX 64） | `#/search` 不变 | 阈值生效 |
| 边缘纵向滑（dx=10, dy=300） | `#/search` 不变 | 纵向不误伤 |
| console error | 0 | ✓ |

## 5. 与规格的两处偏差及裁决（记录事实，未自行修改规格文件）

### 5.1 R3：冻结 HTML 片段与 §5.1 的 24px 断言在首尾项上物理冲突

- 规格 §2.3 冻结了 `deskBar()` 的 HTML 片段（无前后 spacer），§5.1 第 3 条要求**任意**被点 tab 居中偏差 ≤ 24px。
- 未加 spacer 时实测：`nav.scrollWidth=732`、`clientWidth=390`、`max scrollLeft=342`。要让末尾 tab 居中需 `scrollLeft≈500 > 342`，物理不可达，实测末尾三项偏差 46.8 / 105.3 / 157.3px。
- 规格 §2.2 自己写的是「`inline:'center'` 使当前 tab **尽量**处于可视区中间，空间不足时由浏览器取可视边界」，即承认 best-effort；§5.1 却写成硬断言 —— 两处措辞不一致。
- **处理方式（未改规格文案，只补 CSS）**：在 `src/css/mobile.css` 的手机查询内追加
  `@media (max-width:820px){.deskbar::after{content:"";flex:none;width:calc(50% - 40px);height:1px}}`，
  为横条补出「半个横条 − 半个 tab」的尾部可滚余量。**不改 `deskbar.js` 的 HTML 字符串**，不动 `shell.css`。
- 实测对照（三变体）：
  | 变体 | max scrollLeft | 超阈值项 |
  |---|---|---|
  | A 无 spacer | 342 | notes 46.7 / library 46.8 / import 105.3 / channels 157.3 |
  | B 尾部 `calc(50% - 40px)`（已采用） | 487 | 仅 notes 46.7 |
  | C 尾部 20px | 366 | notes 46.7 / import 81.3 / channels 133.3 |
- **已知残留：第一个 tab `notes` 仍为 46.7px。** 原因：`scrollLeft` 不能为负，首项在 `scrollLeft=0` 时本身距左边界仅 14px，无法进入可视区中心。若在首部也加 spacer，静止状态会留下空白且不改变「停在 scrollLeft=0」的物理约束，故**只补尾部**。这一项建议由 captain 决定是调阈值（首个 tab 豁免）还是接受现状。

### 5.2 R5：仅靠 `pointermove` 里 `preventDefault()` 无法阻止浏览器抢占手势

- 规格 §3.3 冻结片段的 `pointermove` 只做 `preventDefault()`。
- 隔离页实测（`data:text/html`，全屏 div）：`touch-action:auto` 时事件序列为 `pointerdown@3 → pointermove@20 → pointercancel@0`，**约 20px 就被浏览器取消**；鼠标对照始终完整。
- 真实应用页四变体实测（x=3, y=500，右滑 92px）：
  | 变体 | 事件序列 | hash | 判定 |
  |---|---|---|---|
  | A 现状（无 touch-action） | `pointerdown@3, pointermove@27, pointercancel@0` | 不变 | **R5 失效** |
  | B `html{touch-action:pan-y}` | 完整到 `pointerup@95` | → `#/` | 生效但**禁掉双指缩放** |
  | C `html{touch-action:pan-y pinch-zoom}`（已采用） | 完整到 `pointerup@95` | → `#/` | 生效且保缩放 |
  | D `manipulation` | `pointercancel@0` | 不变 | 失效 |
- **处理方式**：在 `src/css/mobile.css` 手机查询内追加 `html{touch-action:pan-y pinch-zoom}`。这是让 R5 在真机上真正可用的必要条件，否则手势永远在 ~20px 被取消。
- 副作用核验：`.deskbar`（`overflow-x:auto`，`scrollWidth 732 / clientWidth 390`）横滑仍可滚（OFF=317 / ON=305），因为自身即滚动容器的元素其祖先 `touch-action` 交集在该元素处终止；页面纵向滚动正常（`scrollY=842`）。
- 该规则严格置于 `@media (max-width:820px)` 内，桌面端鼠标滚轮/触控板行为不受影响。

### 5.3 已裁决事项（captain 2026-12-01 裁决，两条均被采纳并已写回规格）

captain 已独立复现并裁决，**两条勘误已由 captain 亲自写入 `docs/release/v3.3-spec-mobile-nav.md`**（现 325 行），自本轮起为**权威规格**：

| 裁决 | 权威条款位置（规格文件内） | 对应本任务的产物 |
|---|---|---|
| 1. R3 首项豁免 | **§5.1 第 3 条**追加「首项豁免（2026-12-01 captain 裁决）」，并写明末尾 tab 居中依赖 `.deskbar::after{width:calc(50% - 40px)}`、**不得为首项补首部 spacer** | `src/css/mobile.css` 尾部 spacer 注释 + `tests/v33-mobile.test.js` 裁决留痕断言 |
| 2. `touch-action` 必补 | **新增 §3.6「必须追加的 `touch-action`」**（2026-12-01 captain 裁决，原规格遗漏） | `src/css/mobile.css` 的 `@media (max-width:820px){html{touch-action:pan-y pinch-zoom}}` |
| 3. `src/ui/edgeback.js` inScope 漏列 | captain 确认为契约缺陷并补登（§4 文件清单同步） | 本报告 §1 文件表已标注 |

captain 用**真实 touch 事件管道**（`Input.dispatchTouchEvent`，非合成 PointerEvent）独立复测所得证据：`html.touchAction="pan-y pinch-zoom"`、`body.touchAction="auto"`（未污染 body）、右边缘 380→280 左滑 `#/search`→回首页、中部 200→100 不误伤、`.deskbar` 横滑 `scrollLeft 0→255` 仍可滚、页面纵滚 700→320 时 `scrollY 0→184` 正常、`desktopMedia=false` 证明桌面不受影响。论证过程以规格 §3.6 为准，本报告不再重述。

> **对后续维护的提醒（captain 特别指定）**：这两条现在是权威规格，若 t10 或将来任何人重写 R3/R5，必须同时包含它们；遗漏 `touch-action` 会让 R5 在真机上静默失效，是本轮最容易被回归的点。本任务已加一条 Node 断言钉住该 CSS 规则，可作第一道防线。

### 5.4 终验时观察到的并行冲突（已由 captain 裁定为窗口期现象，非本任务文件）

本报告 §2 的 N-2 记录的是 t9 收尾时刻的全量结果（334 pass / 0 fail）。在**报告成文之后**复跑全量，发现 2 条失败，全部落在 `tests/v33-sessions-layout.test.js`，**与本任务 7 个文件无关**（该测试文件不读取 `deskbar.js` / `edgeback.js` / `v33-mobile.test.js`，grep 命中 0 次）：

| # | 失败用例 | 观察到的直接原因 | captain 裁定后归属 |
|---|---|---|---|
| 1 | `data-act 清单与改前完全一致` | `src/ui/learning-sessions.js` 被并行修改（`card`→`card ls-card`、`section.card`→`ls-form`/`ls-admin-body` 等），渲染出的 `data-act` 少了 `ls-admin-action`/`ls-approve`/`ls-canary`/`ls-release`/`ls-rollback`，与测试内置基线不符 | t13 会话页布局任务 |
| 2 | `index.html 未被本任务改动：sessions.css 的 link 交给 t10 接入` | `index.html` 新增了 `<link rel="stylesheet" href="src/css/sessions.css">`，而该用例的断言恰好禁止这一行 | `index.html` 改动方与 t13 测试预期冲突 |

> **captain 2026-12-01 裁定：两条均为并行编辑窗口期现象；`index.html` 的 link 由 captain 统一接入，t13 断言已改为正向校验。**

裁定明细（captain 复核）：

1. 第 1 条确为编辑窗口期：复核时 `src/ui/learning-sessions.js` 的 mtime 为 21:56:22，**仍在被 exec-c 改写**（分区+折叠，把 admin 区拆进 `<details>`），五个 `ls-admin-*` 按钮一度不在文件中故断言变红；captain 直接 `grep` 当前文件，19 个 `data-act` 全部在位。**归属 t13，由 captain 跟踪。**
2. 第 2 条不是冲突而是指挥链产物：captain 在 t13 之前就**亲手**把 `<link rel="stylesheet" href="src/css/sessions.css">` 写进 `index.html`（第 106 行），原因是 `index.html` 由 captain 统一维护以避免多方覆盖（派单时已群发「禁止再动 index.html」）。t13 那条「不得包含 sessions.css」属**过期断言**，captain 已让 exec-c 改为**正向断言**（必须包含 sessions.css，且 `?boot=20261201v32` 与 `sw.js` 的 `VER='lh-v3-17'` 不变）。**终审按改后的断言判。**

**t9 自身验收不受影响**：`node --test tests/v33-mobile.test.js` → **42 pass / 0 fail**；`git diff --check` exit 0；`grep -c "installEdgeBack(" src/main.js` = 1；HEAD 仍 `aae81d8`。

按 captain 事先的并行约定（不得改他人文件），**本任务未触碰上述两个文件**，此后亦无需再处置。t9 已 completed，等 t10 集成。

## 6. 实现要点（与规格一致的关键约束）

- **R3 顺序**：`requestAnimationFrame(() => { nav.scrollLeft = saved; if (shouldCenter) centerTab(nav, active) })`，全程无 `setTimeout` 猜布局。
- **R3 节流**：`scroll` 事件经模块级 rAF 合并后写 `positions[page]` 与 `sessionStorage`；`sessionStorage` 抛错只保留内存 Map。
- **R3 居中**：`scrollIntoView({ block:'nearest', inline:'center', behavior })`，`behavior` 由 `matchMedia('(prefers-reduced-motion: reduce)')` 决定 `'auto'` / `'smooth'`；恢复已保存位置一律直接赋值、不用 smooth。
- **R3 恢复优先级**：有保存值时恢复位置、不再居中；`pendingCenter` 仅在点击 tab 时置位，确保「点谁居中谁」而「纯数据刷新不动用户位置」。
- **R5 事件**：只注册 `pointerdown / pointermove / pointerup / pointercancel`，**无任何 `touchstart/touchmove/touchend`**（Node 用例断言监听类型白名单）。
- **R5 过滤**：`pointerType === 'touch' && isPrimary`；起点在 `EDGE_PX=24` 内；`|dx| >= 64` 且 `|dx| >= |dy| * 1.25` 且 `elapsed <= 500` 且 `moved === true`。
- **R5 排除**：`closest('textarea,input,[contenteditable],dialog[open],.deskbar')` + 自身可横滚（`overflowX` 为 `auto|scroll` 且 `scrollWidth > clientWidth`）的祖先。
- **R5 单一 `goBack`**：`dialog[open]` → Agent 抽屉（`body.dw-open` + `[data-act=agent-close]`）→ quick-note（`#qn` + `[data-act=qn-close]`）→ `history.back()` / `location.hash='#/'` / 原生 `exitApp()`。`backInFlight` 一次性锁由 `hashchange` 或 700ms 超时释放。`src/native.js` 的 `backButton` 改为调用同一个 `goBack`，`resume` 监听保留，无第二套关闭逻辑。

## 7. 真机待验证（用户执行，本报告不声称通过）

规格 §5.1 末段要求：iOS Safari、Android Chrome、Capacitor Android 各至少记录一次成功、一次纵向取消、一次输入框/横条排除。

自动化只能证明事件绑定与路由逻辑正确；`touch-action` 的真实抢占时机、滚动阻尼、系统侧滑返回冲突等仍需真机确认。

特别建议真机重点看两项：
1. **iOS Safari**：系统自带「边缘右滑前进/后退」可能与 R5 冲突，需确认不出现双重返回。
2. **Capacitor Android**：确认手势与系统返回键不会各回退一次（`backInFlight` 锁已覆盖，但需真机见证）。

### 回退路径（规格 §6）

若真机发现 WebView 不支持 Pointer Events：关闭 `installEdgeBack()`（`src/main.js` 该行注释即可），保留 Capacitor `backButton` 兜底；R3 可仅保留 `sessionStorage` 恢复并把 `behavior` 固定为 `'auto'`。

## 8. 测试覆盖说明

`tests/v33-mobile.test.js`（42 条）用最小 DOM stub 驱动**真实生产模块**（不复制逻辑）：

- 纯函数：`shouldGoBack` 六个规格用例逐条对应 §5.1-1..6；常量 `EDGE_PX/MIN_DX/RATIO/MAX_MS` 断言与规格一致。
- 手势判定边界：dx=64/63、dy=81、elapsed=501、`moved:false`、负 dx（右边缘）。
- 事件绑定：幂等（第二次返回 `false`）、事件类型白名单（含断言源码不含 `touchstart`）、鼠标/触控笔忽略、排除元素与可横滚祖先。
- `goBack`：四段关闭顺序、两种锁释放路径、不离开站点。
- R3：`clamp`、`behavior` 分支、居中调用、恢复优先、rAF 节流、损坏存储降级。
- 源码级门禁：`installEdgeBack` 调用点恰好 1 处、`afterDeskBar` 位于 `innerHTML` 之后、`native.js` 不含 `dialog[open]`、CSS 规则位于 820px 查询内且不改冻结 HTML 片段。
- 裁决留痕（captain 2026-12-01 裁决 1）：断言 `mobile.css` 注释保留了首项豁免理由与裁决日期，且**不得出现 `.deskbar::before`** —— 防止后来者为「让首项也能居中」加首部 spacer 而破坏静止态排版。

CDP 脚本（临时，未入库）：`/tmp/t9-acc.mjs`、`/tmp/t9-r5.mjs`、`/tmp/t9-r5b.mjs`、`/tmp/t9-r3b.mjs`、`/tmp/t9-pc.mjs`。
