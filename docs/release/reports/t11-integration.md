# t11 集成收口报告

**任务**：v3.4 集成收口与文档（preload、缓存号、boot 串、README、PRD、验收报告、双端 CDP 实测）
**执行**：exec-d　**日期**：2026-12-02　**基线**：`7622f7d`，集成前 HEAD `b86fdd0`
**结论**：唯一红灯（`tests/n9.test.js`）已修，全量 **514 tests / 514 pass / 0 fail**；`git diff --check` 干净；双端 15 路由 30 条实测**横向溢出 0、console error 0**。云函数未部署、Key 权限待确认、真机三项未验，三条边界已写进验收报告。

---

## 1. 改动清单

| 文件 | 改动 | 性质 |
|---|---|---|
| `index.html` | 插入 `<link rel="modulepreload" href="src/core/ai-tools.js">`（:56）；boot 串 `20261202v33` → `20261202v34`（:143） | 必做，修 n9 红灯 |
| `sw.js` | `VER` `lh-v3-18` → `lh-v3-19`（:3） | 发布动作 |
| `tests/v33-sessions-layout.test.js` | 两处版本钉死同步递增（:136/:138，消息改「v3.4 发布值」） | 发布动作的连带必改项 |
| `README.md` | 五处更新（见 §3） | 文档 |
| `docs/PRD.md` | 追加 `## v3.4 交付记录（2026-12-02）`（+235 / −0） | 文档 |
| `docs/release/v3.4-acceptance.md` | 新建 | 交付物 |
| `docs/release/reports/t11-integration.md` | 新建（本文件） | 交付物 |

**未触碰**：`src/**`（除 README 描述外零改动）、`cloudbase/**`、其它测试文件。逐项确认见 §5。

---

## 2. preload 与构建契约

### 2.1 为什么必红

`tests/n9.test.js` 对 `src/` 下每个 `.js` 断言 `index.html` 里有对应的 `modulepreload`。t8 新增 `src/core/ai-tools.js` 但 `index.html` 归 t11，故 `b86fdd0` 之后必红。

实测（改前）：
```
src 下 .js 文件数  = 89
index.html preload = 88
MISSING = ['src/core/ai-tools.js']
EXTRA   = []
```

### 2.2 落点选择

插在 `src/core/ai-capability.js`（:55）与 `src/core/ai-config.js`（原 :56）之间，成为新的 :56。理由：`ai-tools.js` 是 `ai-capability.js` 的**下游消费方**（capability 判定能力、ai-tools 执行调用），紧邻放置能让阅读顺序与依赖方向一致。

### 2.3 修后

```
tests/n9.test.js  → 1 pass / 0 fail
全量              → 514 tests / 514 pass / 0 fail
```

---

## 3. README 五处更新（逐处说明改了什么、为什么）

| # | 位置 | 改动 | 依据 |
|---|---|---|---|
| 1 | 功能列表·账号 | 新增「未登录时只显示登录页……站点没接云端时不会锁死，仍可本地使用并在页面顶部说明原因，条款页不受门禁影响」 | R10 的用户可见行为，含 offline 放行与 legal 放行两个易被误解的分支 |
| 2 | 功能列表·阅读面板 | 补「Agent 回复里的资讯来源、原文链接也走这个面板，不会把整页带走」 | R11 的站内闭环；t10 把 `agentui.js:173`/`:749` 改成 `rd-link` |
| 3 | 功能列表·Agent | 新增「Agent 抽屉：桌面宽度 440–600px 自适应、手机最高 78dvh 且可上滑到 720px；点抽屉外面、在抽屉外面滚动、或者换页都会关掉它」 | R12/R13 的用户可见行为 |
| 4 | 功能列表·平台 AI | 「仅 DeepSeek V4.1 Flash 文本能力」→「DeepSeek V4.1 Flash 文本能力 + 五项可选能力：语音识别、语音合成、联网搜索、网页抓取、文档 OCR」 | R14/R18 的能力口径 |
| 5 | §平台 AI 服务 | 整段重写：五项默认全关由 `AI_TOOLS` 决定；真实单次限制；**两项管理员操作本轮均未完成**；图像理解本轮仍不提供 | 见 §3.1 |

### 3.1 为什么 §平台 AI 服务 必须整段重写

原文最后一句是「**图像与音频能力暂不可用**，相关入口已禁用，恢复时间以项目方公告为准」。这句话在 v3.4 之后**同时错两处**：
- 音频不再是「暂不可用」，而是「由 `AI_TOOLS` 决定、默认关闭」；
- 「恢复时间以公告为准」暗示有过一次故障，实际是从未开放过。

新段落把三件事分开写清：① 五项是**可选**、默认全关（fail-closed）；② 真实限制照抄实现（≤120 秒/≤8 MiB、≤10000 计费字符汉字按 2 计、≤50 条、≤1000 页）；③ **能力是否可用取决于两项管理员操作，本轮均未完成** —— 手动部署 + 确认 Key 端点权限，并明写「不得视为已开通」。第三点是 captain 明确要求的口径，也是本报告最容易写错的地方。

### 3.2 关键字门禁实测

```
必经关键字：v3.4=1  试验阶段=3  'DeepSeek V4.1 Flash'=2  AI_TOOLS=1  微信=2  QQ=2
禁用词：    图像与音频=0  图像与音频能力暂不可用=0  已生效=0  已上线=0  已部署=0
           已开通=1  ← 仅出现在「不得视为已开通」这一否定句
```

---

## 4. 发布动作

### 4.1 两处版本号

| 位置 | 旧值 | 新值 | 作用 |
|---|---|---|---|
| `index.html:143` | `?boot=20261202v33` | `?boot=20261202v34` | 强制刷新 `main.js` 的模块缓存（`?boot=` 是唯一会变的查询串） |
| `sw.js:3` | `'lh-v3-18'` | `'lh-v3-19'` | Service Worker 缓存版本，触发旧缓存清理 |

### 4.2 一处未预告的连带必改

`tests/v33-sessions-layout.test.js:136` 与 `:138` 把这两个值**钉死成 v3.3 的发布值**：

```js
assert.ok(html.includes('?boot=20261202v33'), 'boot 串应为 v3.3 发布值');
assert.ok(sw.includes("'lh-v3-18'"), 'sw.js 的 VER 应为 v3.3 发布值');
```

这不是缺陷，是上一个版本的发布契约测试 —— 发布动作天然要求它递增。处理方式：**改期望值为 `20261202v34` / `lh-v3-19`，消息改为「v3.4 发布值」，未删断言、未放宽语义**。全库 `grep -rn 'lh-v3-\|20261202v3\|boot=' tests/` 确认只有这两处是版本钉死，其余命中都是普通字符串。

### 4.3 SHELL 未改的理由

`sw.js` 的 `SHELL` 数组需要列出所有 CSS 以便离线打开。实测 `src/css/` 下正好 **6 个** css（`base`/`mobile`/`pages`/`sessions`/`shell`/`theme`），SHELL 已全部包含，**本轮没有新增 CSS 文件**（R10 的样式追加进 `base.css`、R13 改动在既有三个 css 内），故 SHELL 一个不需要加。

---

## 5. 集成期核对的六条交接边界

| # | 边界 | 核实结果 |
|---|---|---|
| 1 | t8 的 `ai-tools.js` 与 t10 的 `stopPlatformSpeak` 无重复实现 | `stopPlatformSpeak` 定义 `src/ui/agentui.js:716`、`closeAgent()` `:670` 调用、另 `:838`/`:847` 使用；能力函数全在 `ai-tools.js`。**成立** |
| 2 | R13 没有连带加宽阅读面板 | `src/css/shell.css:237` `.rd` 仍为 `width:var(--drawer-w)`，`--drawer-w` 仍为 `min(440px,42vw)`（`base.css:14`）。**成立** |
| 3 | R11 两处仍保留 `target="_blank"` | `grep -c 'target="_blank"' src/ui/agentui.js` = **3**（:173 / :749 / :811）。**成立** |
| 4 | R10 未新增 auth 订阅 | `grep -c 'cloud.onStatus(' src/main.js` = **1**（`setSyncStatus`，既有）。**成立** |
| 5 | 门禁早于渲染 | `main.js:76-77` 在 `:81` `renderHome()` 与 `:95` `await renderSettings()` 之前。**成立** |
| 6 | 没有新增 `src/**/*.js` 文件（除 t8 的 `ai-tools.js`） | `git status` 的 `??` 里 `src/` 下只有 `src/core/ai-tools.js`。**成立** |

---

## 6. 双端 CDP 实测

### 6.1 方法

Chrome DevTools Protocol 直连（端口 9701，Chrome 158），`Emulation.setDeviceMetricsOverride` 分别设 1280×900 / 390×844，`Runtime.evaluate` 读几何量，`Runtime.exceptionThrown` + `console.error` + `Log.entryAdded` 三路收错误。

### 6.2 踩到的两个坑（都影响结论可信度，必须记录）

1. **只有 hash 不同的 `Page.navigate` 不会真正重载** —— 第一次跑时登录态没生效，四条路由显示成登录页。修法：每次导航都带唯一查询串（`&r=N`）。
2. **未采用方向时 `#/t/*` 会渲染成「没有这个方向」并抛 `TypeError`** —— 第一版跑出 2 条 error（`afterTree (src/ui/tree.js:126:82)`）。用 `git archive HEAD` 在 `/tmp/lh-base`（v3.3 基线，端口 8911）跑同一探针，**基线报完全相同的错**，确认与 v3.4 无关。根因是探针没写 `meta.adopted`/`meta.onboarded`，`M.tracks()` 为空是**新用户的正确表现**。修法：导航前写入 `localStorage['learning-hub.cloud']` 与 adopted 列表。

> 这两个坑不记录的话，「0 error」这个结论就是不可复现的。

### 6.3 结果

**30 条（15 路由 × 2 视口）：横向溢出 0、console error 0。**
`scrollWidth/clientWidth` 桌面恒 `1280/1280`、手机恒 `390/390`。

完整路由表与逐条渲染标题见 `docs/release/v3.4-acceptance.md` §3（不在本报告重复）。

### 6.4 额外实测的四组数

| 项 | 结果 |
|---|---|
| R10 门禁（未登录 4 条路由） | `page=gate`、`gate=login`、三个导航容器长度均 0、`[data-gate-page=login]` 与 `[data-act=home-login]` 存在、error 0 |
| R10 offline（阻断 `config.json`） | `page=home`、`gate=offline`、说明条存在、`#side` 1230、`#view` 29378、error 0 → **不锁死** |
| R12/R13 桌面 | `.dw` 538×900；点外 (200,400) → `hidden=true`；`#agentIn` 46px、`resize=vertical` |
| R12/R13 手机 390×844 | `.dw` 374×658、`top=108`、距底 78；`#agentIn` 46px |
| R11 资讯点击 | `#/search?q=AI` 60 个 `rd-open`；真鼠标点第一个 → URL hash 不变、`rd-open=true`、`#rd.hidden=false` |

---

## 7. 未做与做不到

1. **真实触摸手势**：CDP 的 `Input.dispatchTouchEvent` 能派发事件但不经过真实的滚动/惯性链路，`touchmove` 关闭抽屉只能真机验。未伪造成「已验」。
2. **真实输入法**：候选框是否被裁剪取决于 IME 实现，CDP 无法模拟。
3. **能力端到端**：云函数未部署，五项能力在本地 100% 不可用，无法验「点了能出声/能识别」。
4. **发布**：只递增了版本号，**没有推送**。`git push` 与 GitHub Pages 部署都不在本任务范围。

---

## 8. 可复制的复核命令

```bash
cd learning-hub
node --test tests/*.test.js          # 期望 514 tests / 514 pass / 0 fail
git diff --check                     # 期望无输出
grep -c 'cloud.onStatus(' src/main.js            # 期望 1
grep -c 'target="_blank"' src/ui/agentui.js      # 期望 3
grep -n 'width:var(--drawer-w)' src/css/shell.css # 期望命中 .rd 那一行
grep -n 'height:min(78dvh,720px)' src/css/mobile.css # 期望命中 :139
```

---

## 9. 交付边界声明

本报告证明的是「**仓库内的 v3.4 代码满足 R10–R18 的自动化验收门槛，且双端渲染无横向溢出、无控制台错误**」。它**不**证明：

- 云函数已经在生产运行（仓库内无部署 workflow，需用户手动上传）；
- `AI_KEY` 已被授予 `/v1/tools/*` 权限（无凭据实测，保持待确认）；
- 真机交互与输入法表现（iOS `dvh`、Android IME、拖拽手柄）；
- 网站已发布（版本号只在仓库内递增，未推送）。

四类边界在 `docs/release/v3.4-acceptance.md` §5 有完整说明。
