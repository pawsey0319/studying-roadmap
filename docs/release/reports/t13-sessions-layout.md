# t13 学习记录页排版重构报告（R9）

- 任务：t13（R9 学习记录页分区与折叠）
- 执行成员：exec-c；attempt_id：`aa427af4-11fb-4a96-aa43-66f729be2234`
- 规格依据：`docs/release/v3.3-spec-ai-records.md` §2（R9）、`docs/release/v3.3-plan.md` §4 文件所有权矩阵
- 工作区：`/Users/pawsey/Desktop/学习/learning-hub`；基线 HEAD `aae81d8`
- 时间：本地 2026-12-01 约 22:10 CST
- 工具：node v24.20.0、Chrome headless + CDP（Node 内置 WebSocket）、`python3 -m http.server`

结论：**通过**。学习记录页由「6 块面板平铺」改为「学习记录 / 我的反馈 / 质量反馈预览 / 我已提交的质量反馈 / 管理员审核」分区结构；手机 390×844 下三个次要分区为 `<details>` 且默认全部收起（实测 open=0），桌面 ≥821px 自动展开（实测 open=2）；390 与 1280 两侧横向溢出均为 0；19 个 `data-act`、全部表单字段 id、权限与提交契约零改动；全量测试 357 pass / 0 fail。

## 1. 改动文件

| 文件 | 类型 | 说明 |
| --- | --- | --- |
| `src/ui/learning-sessions.js` | 修改（+32 / −6，234 行） | 主渲染改为分区骨架；卡片与面板加 `ls-` class；新增断点同步函数 `syncZoneFolds()` |
| `src/css/sessions.css` | 新增（59 行） | R9 分区、折叠箭头、栅格与 820/821px 断点；只作用于 `.ls-` 作用域 |
| `tests/v33-sessions-layout.test.js` | 新增（139 行，9 个用例） | 结构、折叠默认值、动作清单、字段 id、样式作用域、index.html 接线 |
| `docs/release/reports/t13-sessions-layout.md` | 新增 | 本报告 |

未触碰：`index.html`、`sw.js`、`src/main.js`、`src/css/shell.css`、`src/css/mobile.css`、`src/ui/agentui.js`、`data/`、`content/`。`git diff --check` 退出码 0、无输出。

## 2. 改前 / 改后结构对比

改前（HEAD `aae81d8`，`renderLearningSessions` 单层平铺）：

```
<section id="learning-sessions">
  <h1>学习会话与反馈</h1> + 说明段落
  sessionCards(...)                        ← <article class="card"> 直接平铺
  sessionDetails(...)                      ← 选中时平铺
  feedbackForm(...)                        ← 选中并"自愿分享"时平铺（自带 <h3> 标题）
  submittedPanel(configured)               ← 无条件平铺（自带 <h2> 标题）
  adminPanel(configured)                   ← 无条件平铺（自带 <h2> 标题）
</section>
```

改后（分区骨架，`#learning-sessions.ls-page`）：

```
<section id="learning-sessions" class="ls-page">
  <header class="ls-head"><h1>学习会话与反馈</h1><p>…</p></header>
  [p.ls-notice]                                        ← 操作提示（原样保留）
  <section class="ls-zone ls-records">                 ← ① 学习记录（始终展开）
    <h2 id="ls-records-title">学习记录</h2>
    <div class="ls-grid"> sessionCards(...) </div>      ← 卡片带 .card.ls-card
    [div.ls-detail > sessionDetails(...)]               ← 详情带 .card.ls-card.ls-detail-card
  </section>
  [section.ls-zone.ls-feedback]                         ← ② 我的反馈（仅"自愿分享"后出现，始终展开）
    <h2 id="ls-feedback-title">我的反馈</h2> + feedbackForm(...)（.card.ls-form）
  <details class="ls-zone ls-quality">                  ← ③ 质量反馈预览（手机收起 / 桌面展开）
    <summary><h2 id="ls-quality-title">质量反馈预览</h2><span>提示</span></summary>
  <details class="ls-zone ls-submitted">                ← ④ 我已提交的质量反馈（手机收起 / 桌面展开）
    <summary><h2 id="ls-submitted-title">…</h2><span>仅请求当前账号</span></summary>
  <details class="ls-zone ls-admin">                    ← ⑤ 管理员审核（任何情形都默认收起）
    <summary><h2 id="ls-admin-title">管理员审核</h2><span>默认折叠；需服务端验证身份</span></summary>
</section>
```

关键实现（`src/ui/learning-sessions.js:64-81`）：

```js
const WIDE_QUERY = '(min-width:821px)';            // 与 sessions.css 的 820/821px 断点一致
const FOLDABLE = '.ls-zone.ls-quality,.ls-zone.ls-submitted';
let foldWide = null, foldBound = false;
function syncZoneFolds() {                          // 视口跨越断点时同步展开态；手动展开不被反复覆盖
  if (typeof document === 'undefined' || typeof matchMedia !== 'function') return;
  const mq = matchMedia(WIDE_QUERY);
  const apply = () => { if (foldWide === mq.matches) return; foldWide = mq.matches;
    for (const el of document.querySelectorAll(FOLDABLE)) if (el.tagName === 'DETAILS') el.open = mq.matches; };
  apply();
  if (foldBound || typeof mq.addEventListener !== 'function') return;
  foldBound = true; mq.addEventListener('change', apply);
}
```

渲染时用同一个断点决定初始 `open`（`const wide = typeof matchMedia === 'function' && matchMedia(WIDE_QUERY).matches;`），`afterLearningSessions()` 首行调用 `syncZoneFolds()` 负责后续跨断点同步。纯 CSS 无法开关 `<details>`，所以「手机折叠 / 桌面展开」由渲染期断点 + `matchMedia` 变更监听共同实现，这是本任务唯一的实现决策，已写入报告备查。

### 与规格的两处明确偏差（均为兼容既有约束，非临时妥协）

1. **管理员区无条件渲染**。规格写的是 `configured && state.admin ? … : signedIn() ? … : ''`，但 `tests/session-ui.test.js:75-81` 要求 node 环境（`signedIn()` 恒为 `false`）下页面必须含 `服务未配置` 且存在 `data-act="ls-admin"` 且 `disabled`；改前实现也是无条件渲染该区。故保留无条件渲染 `<details class="ls-zone ls-admin">`（永不 `open`），未登录时只展示 disabled 的「服务未配置」按钮与「默认折叠；需服务端验证身份」提示——既满足规格的"无权限时入口保留但禁用"，又保住既有用例与旧行为。
2. **「质量反馈预览」区在未选中会话时只显示占位说明**（规格原文如此），实际表单在 ②「我的反馈」区渲染（`sharing` 判定不变）。这是规格 §2.2 的既定结构，此处仅作说明避免误读。

## 3. 实测数值（Chrome + CDP）

测量方式：`python3 -m http.server 8124` 提供静态服务；Chrome headless 独立 profile；`window.__seed(n)` 直接写入 IndexedDB `kv` 的 `local.learningSessions`（4 条会话，含事件与检查点）；视口 390×844（dsf 3, mobile）与 1280×900（desktop）；`Page.navigate` 到 `#/sessions`，home↔sessions 往返触发重渲染后再测量。改前数据用 `git show HEAD:src/ui/learning-sessions.js` 临时换入测得，测完已还原（`shasum -a 256` 校验一致）。`overflowX = max(documentElement.scrollWidth - clientWidth, body.scrollWidth - body.clientWidth)`。

| 场景 | 改前 rootHeight | 改后 rootHeight | 改前 details/open | 改后 details/open | 改前/后 overflowX |
| --- | --- | --- | --- | --- | --- |
| 手机列表（4 条会话） | 857 px | **1030 px** | 0 / 0 | **3 / 0** | 0 / **0** |
| 手机选中 1 条 | 1379 px | 1613 px | 1 / 0 | 4 / 0 | 0 / 0 |
| 手机「自愿分享」后 | 1759 px | 2115 px | 1 / 0 | 4 / 0 | 0 / 0 |
| 手机点「生成独立预览」 | 2256 px | 2564 px | 1 / 0 | 4 / 0 | 0 / 0 |
| 桌面 1280（含预览） | 1753 px | 2179 px | 1 / 0 | **4 / 2** | 0 / **0** |

- 手机首屏标题（改后）：4 条会话时 `学习会话与反馈 | 学习记录 | 把 v3.3 手机端返回手势 | 学习会话示例 1 | 学习会话示例 2 | 学习会话示例 3`——记录列表本身占满首屏属正常；按 captain 基线的 2 条会话复测，首屏标题为 `学习记录 | 质量反馈预览 | 我已提交的质量反馈 | 管理员审核`，**4 个分区标题全部在首屏可见且三者处于折叠态**（rootHeight 693 px、`details` 3、open 0），即规格 §2.4 要求的「首屏出现学习记录与质量反馈预览标题」成立，折叠没有把分区标题挤出首屏。
- 手机折叠态明细串实测：`ls-quality:closed,ls-submitted:closed,ls-admin:closed` → **手机默认展开数 = 0**（captain 硬性要求）。
- 桌面栅格实测 `getComputedStyle('.ls-grid').gridTemplateColumns = "320.656px 320.672px"` → 两列成立；桌面折叠态串 `ls-quality:open,ls-submitted:open,ls-admin:closed` → **桌面展开数 = 2**，管理员仍收起。
- 断点同步实测三段：1280（`open,open,closed`）→ 缩到 390（`closed,closed,closed`）→ 回到 1280（`open,open,closed`）；`matchMedia('(min-width:821px)')` 的 `change` 事件确认触发。用户手动展开后再跨越断点不会被立刻覆盖（`foldWide` 记录上次断点值）。
- 手机手动展开「质量反馈预览」：该区高度 122 px，整页 rootHeight 1688 px，overflowX 仍 0。
- 空状态复现 captain 基线：改前 2 张卡时 `#learning-sessions` 高 **404 px**、`.card` 2、`details` 0、overflowX 0 —— 与 captain 观测完全一致，确认基线可信、根因确为"缺少分区与折叠"。
- `.card` 计数口径：改前手机列表态 6 = 4 张会话卡 + 「我已提交」卡 + 「管理者审核」卡（详情/反馈/预览另计）；改后手机列表态 5 = 4 张会话卡 + 「我已提交」容器（`.card.ls-form`，位于折叠区内）——管理员面板改为 `.ls-admin-body` 不再作为独立 `.card` 参与堆叠。桌面含预览时 8 → 7，差额同样是管理员面板不再单列成卡。

## 4. 业务语义零改动证据

1. **`data-act` 集合逐一比对**：改前 HEAD 版与改后均为同一 19 个动作，无增无减：
   `ls-admin, ls-admin-action, ls-approve, ls-canary, ls-candidate-submit, ls-delete, ls-evaluate, ls-feedback, ls-feedback-cancel, ls-feedback-review, ls-personal-save, ls-preview, ls-release, ls-resume, ls-rollback, ls-select, ls-submit, ls-submitted, ls-submitted-delete`（`ls-evaluate` 仍为无注册的 disabled 占位）。
2. **act 注册清单**：`act('…')` 字面量 13 个 + for 循环批量注册 5 个（`ls-admin-action/ls-approve/ls-canary/ls-release/ls-rollback`），共 18 个注册 + 1 个占位，与改前一致（`tests/v33-sessions-layout.test.js` 用例 1 断言）。
3. **表单字段 id 全保留**（act 处理器按 id 取值）：`#ls-personal`、`#ls-consent`、`#ls-reason`、`#ls-note`、`#ls-share-title`、`#ls-candidate-id`、`#ls-candidate-spec`、`#ls-candidate-model`、`#ls-candidate-summary`，以及 `data-ls-previous` / `data-ls-rollout`；`#ls-quality` 仍挂在质量反馈表单容器上。新增的只有 4 个分区标题 id（`ls-records-title`、`ls-feedback-title`、`ls-quality-title`、`ls-submitted-title`、`ls-admin-title`）供 `aria-labelledby` 使用。
4. **权限与提交契约**：`authorizeQualityFeedback`、`createQualityPreview`、`deleteSession`、`withSessionLock` 的调用点与参数未变；`configured` 禁用逻辑未变（实测未配置时 `[data-act=ls-submit]` disabled，文案「未配置质量服务，不能提交」；勾选 `#ls-consent` 后依旧 disabled）；`state.busy` 分支未变；`ls-consent` 逐项同意流程未变。
5. **账号切换清理**：`createAccountBoundary` / `onStatus` / `cleanupSessionLocal(Locked)` 代码未触碰（`git diff` 中零改动）。
6. **文案保留**：空状态「还没有保存的学习会话。与 Agent 对话后可在这里回看；完成任务不等于已掌握。」、未配置「未配置质量服务；可在本地预览，不会发送。」、管理员「前端不能授予自己管理员身份」「服务未配置」、详情「任务完成不会自动更改掌握度…不会重放旧命令」「重新授权」全部原样。

## 5. 三种边界情形

| 情形 | 实测结果 |
| --- | --- |
| 空状态（无会话） | 渲染 `.ls-grid` 内空态段落；`details` 3 个全部收起；页面高 415 px；无异常（`Runtime.exceptionThrown` 为空） |
| 服务未配置（本机默认） | 「我已提交的质量反馈」查询按钮 disabled；质量反馈预览可见但提交按钮 disabled 并提示「未配置质量服务，不能提交」；无报错 |
| 无管理员权限 / 未登录 | 管理员区始终渲染且恒为折叠 `<details>`（无 `open`），按钮 disabled 文案「服务未配置」，说明文字「默认折叠；需服务端验证身份」；点开 summary 也不会发起未授权请求 |

全流程 CDP 监听 `Runtime.exceptionThrown` 与 `console.error`：**零异常**。

## 6. t10 需要的接线（交接项）

```
index.html 待插入：<link rel="stylesheet" href="src/css/sessions.css">
```

**该行已由 captain 于 `index.html:106` 插入完成**（位于 `shell.css` 之后、`theme.css` 之前），`sessions.css` 权限 644。本任务未改 `index.html`；`?boot=20261201v32` 与 `sw.js` 的 `VER='lh-v3-17'` 均未变动，并已由 `tests/v33-sessions-layout.test.js` 用例 9 断言守护。

其余交接：无需再改 `src/main.js`（`src/main.js:72` 的 `renderLearningSessions/afterLearningSessions` 调用未变）；README 待更新见 §7。

## 7. README 待更新（t10 合并，t13 不改 README）

| 原始位置 | 操作 | 目标语句 | 关联需求 |
| --- | --- | --- | --- |
| `README.md:13-14` | 修改 | 学习记录页面按「学习记录 / 我的反馈 / 质量反馈预览 / 管理员审核」分区，手机端次要分区默认折叠、桌面自动展开，权限与提交契约不变。 | R7、R9 |

## 8. 测试结果

```
$ cd /Users/pawsey/Desktop/学习/learning-hub && node --test tests/v33-sessions-layout.test.js
✔ 9 tests, pass 9, fail 0

$ cd /Users/pawsey/Desktop/学习/learning-hub && node --test tests/*.test.js
ℹ tests 357   ℹ pass 357   ℹ fail 0   ℹ duration_ms 2568   (exit 0)

$ git diff --check -- src/ui/learning-sessions.js src/css/sessions.css tests/v33-sessions-layout.test.js
(无输出，exit 0)
```

9 个新用例覆盖：`data-act` 清单一致、字段/权限 id 全保留、卡片 class 与转义/墓碑过滤、分区骨架、管理员默认折叠且未登录保留 disabled 入口、手机次要分区默认折叠（3 个 `<details>` 无 `open`，首屏可见分区 ≤ 2）、未选中不渲染反馈表单、`sessions.css` 仅 `.ls-` 作用域且含两个断点、`index.html` 接线与 boot/VER 契约。

## 9. 回退

单独 revert `src/ui/learning-sessions.js` + 删除 `src/css/sessions.css` 即可完全回到改前版式；`tests/v33-sessions-layout.test.js` 与 `index.html:106` 的 `<link>` 一并移除。不涉及数据、缓存与 Service Worker 版本。
