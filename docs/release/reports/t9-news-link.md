# t9 报告：R11 资讯点击绝不外跳（v3.4）

基线 `7622f7d`。本任务只动 `src/ui/reader.js` + 新建测试，未碰 `index.html`/`sw.js`/`settings.js`/三个 CSS 文件。

## 1 改动文件（仅 in-scope）

| 文件 | 变化 | 说明 |
|---|---|---|
| `learning-hub/src/ui/reader.js` | +26 / −3 | 三条改动，见 §2 |
| `learning-hub/tests/v34-news-link.test.js` | 新建 21 条用例 | 见 §5 |
| `learning-hub/docs/release/reports/t9-news-link.md` | 新建（本文件） | 逐点处置表 + P1 证据 |

`git diff --stat src/ui/reader.js` → `1 file changed, 26 insertions(+), 3 deletions(-)`。

## 2 三处改动

### 2.1 抽出共享判定内核 + 新增两个导出（`reader.js:106-123`）

```js
function rdDecide({ modified, button, found }) {
  if (modified || button === 1) return 'native';
  return found ? 'panel' : 'blocked-missing';
}
export function readerClickDecision({ found, modified = false, button = 0 }) {
  return rdDecide({ modified, button, found });
}
export function readerLinkDecision({ modified = false, button = 0, found = false }) {
  return rdDecide({ modified, button, found });
}
export const RD_GUARD_SEL = 'a[data-act="rd-open"],a[data-act="rd-link"],a[data-act="rd-go"]';
export function shouldInterceptInCapture({ act, modified = false, button = 0 }) {
  if (act !== 'rd-open' && act !== 'rd-link' && act !== 'rd-go') return false;
  return rdDecide({ modified, button, found: true }) !== 'native';
}
```

- 命中验收 ④：两个既有纯函数**复用了同一个内核** `rdDecide`，没有重复实现；返回值集合仍是 `'native' | 'panel' | 'blocked-missing'`，`tests/v33-news.test.js` 的相关断言（17/17）继续通过。
- `found: true` 表示「这条链接本身可读」，于是 `'panel'` 与 `'blocked-missing'` 都归结为「要拦」，只有 `'native'`（修饰键/中键）放行——捕获层与冒泡层因此不会出现两套矛盾规则。
- `rd-source` 不在 `RD_GUARD_SEL` 里：它是唯一合法外跳。

### 2.2 新增第二个捕获块（`reader.js:148-155`）

```js
document.addEventListener('click', e => {
  const a = e.target.closest && e.target.closest(RD_GUARD_SEL);
  if (!a) return;
  if (shouldInterceptInCapture({ act: a.dataset.act, modified: !!(e.metaKey || e.ctrlKey || e.shiftKey), button: e.button || 0 })) e.preventDefault();
}, true);
```

**严格遵守 captain 与规格 §3.5 的两条位置约束**：
- 新块在**原块之后**（原块 `reader.js:144-147`）；
- 原块文本**一字未改**——`git diff` 中该段零变化，`tests/v33-news.test.js:125` 的惰性正则仍只命中第一个块，`:128`/`:129` 的 `doesNotMatch(block[0], /rd-link/ | /rd-source/)` 继续为真。

这是**新增**而非扩展，符合 captain 重申的约束。

### 2.3 `openReader()` 对称收起 Agent 抽屉（P1，`reader.js:34-35`）

```js
if (!x) { console.warn('[reader] missing item', id); return false; }
// 阅读面板与 Agent 抽屉同侧同宽，z-index 39 < 40；开面板前先收起 Agent，
// 与 agentui.js:610「开 Agent 时先收阅读面板」互为镜像。用 .click() 走 act('agent-close')
// → closeAgent()，不新增第二条关闭路径。放在确认能打开之后再关，避免条目缺失时白关一次。
if (document.body.classList.contains('dw-open')) document.querySelector('[data-act=agent-close]')?.click();
```

位置在 `if (!x) return false;` **之后**、`STACK.push` 之前，与 captain 指定的位置逐字一致。复用 `.click()` → `act('agent-close')` → `closeAgent()`，**没有新增第二条关闭路径**。

## 3 逐点处置表

基线 `7622f7d` 上共 **16 行 / 17 处** `target="_blank"`（`export.js:97` 单行内三元两支各一个，按出现次数计 2）。t10 并发落地后，`agentui.js:170`/`:673` 两处已改为 `rd-link` 并去掉 `target`，所以**当前工作区是 14 行 / 15 处**。下表按基线列出全部处置，最后一列标出当前状态。

| # | 文件:行 | 类别 | 处置 | 理由 |
|---|---|---|---|---|
| 1 | `src/ui/reader.js:69` | 读原文 | **保留** | 唯一合法外跳，`data-act="rd-source"`，不在兜底选择器内 |
| 2 | `src/ui/kit.js:92` | 资讯标题 | **保留标签，靠捕获层兜住** | `data-act="rd-open"`，属 `RD_GUARD_SEL` |
| 3 | `src/ui/pages.js:102` | 资讯（稍后读） | **保留标签，靠捕获层兜住** | `data-act="rd-open"` |
| 4 | `src/ui/pages.js:110` | 资讯（最新） | **保留标签，靠捕获层兜住** | `data-act="rd-link"`，`data-t`/`data-src` 保真 |
| 5 | `src/util.js:8` `rlink()` | 资讯（实时/财经） | **保留标签，靠捕获层兜住** | 已带 `data-act="rd-link"`；消费者 `track.js:137`、`live.js:186`，两个文件均不在 inScope 且无需改 |
| 6 | `src/ui/pages.js:41` | 学习清单 `i.url` | **保留** | 非资讯：用户自己录入的清单条目链接 |
| 7 | `src/ui/pages.js:55` | 商机 `x.links[]` | **保留** | 非资讯：商机资料链接 |
| 8 | `src/util.js:9` `link()` | 通用 | **保留** | 通用工具函数，消费者 `kit.js:121 resLink()`（公共路线资源），非资讯 |
| 9 | `src/core/md.js:9` | Markdown 链接 | **保留** | `md()` 拿不到 news id，凭空造 id 会污染 ADOM 表；法务页链接塞进面板是功能倒退 |
| 10 | `src/core/md.js:13` | 裸链接 | **保留** | 同上 |
| 11 | `src/ui/public.js:76` | 公共路线资源 | **保留** | 非资讯 |
| 12 | `src/ui/export.js:97` | 导出工具跳转 | **保留** | `data-act="ex-open"`，非资讯 |
| 13 | `src/ui/export.js:97` | 同上（三元另一支） | **保留** | 同上 |
| 14 | `src/ui/settings.js:129` | GitHub 令牌帮助 | **保留（只登记）** | 非资讯；`settings.js` 归 t10，本任务不改 |
| 15 | `src/ui/agentui.js:170` | Agent 回复来源 chip | **已由 t10 改为 `rd-link`** ✅ | t10 已落地：改走站内面板并省略 `data-src`（P5 落实） |
| 16 | `src/ui/agentui.js:673` | `.dsrc` 来源 chip | **已由 t10 改为 `rd-link`** ✅ | t10 已落地（当前工作区 `:728`） |
| 17 | `src/ui/agentui.js:734` | 用户上传的附件 | **保留（只登记）** | 用户自己贴的附件，非资讯；总纲「13 处必须处置」已作废（`v3.4-plan.md` §12.3） |

> **行号说明**：上表 `agentui.js` 三处用的是**基线 `7622f7d`** 的行号。t10 并发编辑该文件后行号已漂移（`:673`→`:725`、`:734`→`:786`，`:170` 未动），交接请按**基线行号 / 代码内容**定位，不要按当前工作区行号 grep。

**结论**：真正改代码的只有 `reader.js`（本任务）与 `agentui.js:170`/`:673`（t10）。其余 13 处明确保留并给出理由，符合规格 §3.2 与 t12 门禁 N-1。

## 4 P1 证据（captain 指定的验收新增项）

**问题**：`shell.css:4` `.dw{z-index:40}` 与 `shell.css:235` `.rd{z-index:39}` 矩形完全相同（都是 `position:fixed;top:0;right:0;bottom:0;width:var(--drawer-w)`）。R12 规定点抽屉内部 ignore 不关抽屉，于是抽屉里点来源 chip 打开的面板被 100% 盖住，用户看到「点了没反应」——比基线（新标签打开原文）更差。

**修法**：`openReader()` 内对称收起抽屉（§2.3）。

**证据形式**：这是行为属性，静态 grep 证不了，需要 DevTools 实测。测试用可执行的 DOM 桩驱动真实代码验证同一不变量：

```
tests/v34-news-link.test.js:104  ✔ R11 抽屉开着时打开阅读面板，先收起抽屉再开面板（P1）
tests/v34-news-link.test.js:116  ✔ R11 条目缺失时不得白关抽屉（关抽屉必须发生在确认能打开之后）
tests/v34-news-link.test.js:127  ✔ R11 抽屉没开时不做多余动作
```

用例驱动的是 `reader.js` 里**真实注册的**捕获监听与真实 `openReader()`，断言：

| 场景 | `agent-close` 点击次数 | `#rd.hidden` | `body.dw-open` |
|---|---|---|---|
| 抽屉开着 → `openReader('nfound')` | 1 | `false` | `true`→ 关抽屉后 `false` |
| 抽屉开着 → `openReader('nmissing')` | **0** | `true` | `true`（保持打开） |
| 抽屉没开 → `openReader('nfound')` | 0 | `false` | — |

中间行是位置约束的直接证据：把收起抽屉提到 `if (!x) return false` 之前，这条用例立刻变红。

**待人工复核的 DevTools 实测**（我无法在此环境启动浏览器；这条留给 t11 集成收口，或用户按 `v3.4-spec-gate-news.md` §11.1 复验）：

```js
// 1. 打开 Agent 抽屉 → 发一条带资讯来源的消息 → 点消息下方的来源 chip
// 2. 立即在控制台执行：
document.body.classList.contains('dw-open')   // 期望 false
document.getElementById('rd').hidden          // 期望 false
```

## 5 测试清单（`tests/v34-news-link.test.js`，21 条全绿）

| 分组 | 条数 | 覆盖 |
|---|---|---|
| §1 纯函数 | 6 | 三动作拦截、`rd-source` 等放行、修饰键/中键放行、捕获层与冒泡层结论一致、既有返回值集合不变、`RD_GUARD_SEL` 逐字冻结 |
| §2 捕获阶段真实拦截 | 3 | 驱动 `reader.js` 注册的真实监听器，断言 `e.defaultPrevented` |
| §3 P1 | 3 | 上表三行 |
| §4 静态 | 3 | 两个捕获块并存且第二个在后、原块不含 `rd-link`/`rd-source`、`reader.js` 无 `window.open(`/`location.href =`、收起抽屉位置在 `!x` 之后 |
| §5 全仓处置 | 5 | 17 处 `target="_blank"` 分布 deepEqual、资讯链接必须带非 hash 的 `href`、捕获兜底只在 `reader.js`（`native.js`/`tabsort.js` 白名单冻结）、`bindActs` 策略不变、`RD_MISSING` 话术不变 |

测试脚手架比 v33 那份更强：`addEventListener(type, fn, capture)` **真收集**捕获阶段处理器，`fireClick()` 用 `Object.assign(e, {target})` 传入**同一个**事件对象（否则 `preventDefault()` 记在副本上、断言假绿——初版踩过这个坑），`anchor(act)` 的 `closest(sel)` 按选择器里的 `data-act` 列表还原命中。

## 6 验证结果

| 命令 | 结果 |
|---|---|
| `cd learning-hub && node --test tests/v34-news-link.test.js` | **21 / 21 pass**，exit 0 |
| `cd learning-hub && node --test tests/v33-news.test.js`（不可改的那份） | **17 / 17 pass**，exit 0 |
| `cd learning-hub && node --test tests/*.test.js` | **433 tests / 432 pass / 1 fail** |
| `cd learning-hub && git diff --check` | 无输出（clean） |

**唯一失败项与 t9 无关**：`tests/n9.test.js` 断言 `index.html` 预取 `src/` 下全部 `.js`，失败信息 `AssertionError: src/core/ai-tools.js` —— 这是 **t8 新建的 `src/core/ai-tools.js`**（未跟踪文件，21:28 落盘）尚未进 `index.html` 的 modulepreload 清单。`index.html` 归 **t11** 独占，t9 不得触碰。**t11 必须补这一行**：

```html
<link rel="modulepreload" href="src/core/ai-tools.js">
```

（基线 366 + t8/t9/t10 新增用例 = 433。）

## 7 交 t10 的待办（本任务只登记，不改）

1. ~~`agentui.js:170` 改 `rd-link` 并省略 `data-src`~~ —— **t10 已完成** ✅（P5 落实）
2. ~~`agentui.js:673`（现 `:728`）改 `rd-link`~~ —— **t10 已完成** ✅（但见 §10 的 `target` 问题）
3. `src/ui/agentui.js:734`（基线行号，当前工作区 `:789`；用户附件）：**保留 `target="_blank"` 不动**。
4. `src/ui/settings.js:129`：非资讯条目，按设计保留外跳。

## 8 回退

单提交 `feat(v3.4-R11)`，`git revert` 即可完全回退：三处改动彼此独立于其它需求，`RD_GUARD_SEL`/`shouldInterceptInCapture`/`rdDecide` 均为新增符号，`openReader()` 的收起抽屉是单行插入。回退后 `tests/v34-news-link.test.js` 需一并删除（它是新增文件，revert 会自动处理）。

## 9 遗留与开放项

- **P1 的 DevTools 实测**留待 t11 集成收口或用户复验（§4 给了两行可粘贴的控制台断言）。
- **`tests/n9.test.js` 需要 t11 补 preload**（§6），不是 t9 的 inScope。
- `src/native.js:24` 的 `externalLinks()` 在 Capacitor App 内把所有外站 `a[href]` 改走系统浏览器，注册条件是 `initNative()` 里的 `if (!isNative()) return`，网页版不生效；`src/ui/tabsort.js:47` 只作用于 `#ttabs`。两者都与资讯无关，本轮不动，已在测试里白名单冻结。

## 10 一条留给 captain 的登记（非阻塞）

t10 在 `src/ui/agentui.js:170` / `:728` 把来源 chip 改成 `data-act="rd-link"` 时，**同时去掉了 `target="_blank"`**。R11 的主保证不受影响（捕获块 + 冒泡层两层拦截都在），但这改变了**降级形态**：

- 保留 `target="_blank"`：万一两层都失效，结果是「多开一个标签页」。
- 去掉 `target="_blank"`：同样的失效会变成「当前标签页整页跳走到外站」，用户丢掉正在读的东西。

按 `v3.4-spec-gate-news.md` §3.2 的处置表，`agentui.js:170`/`:673` 的处置是「改 `rd-link`」，**并未要求删 `target`**；`kit.js:92`、`pages.js:102`/`:110`、`util.js:8` 这几处同类的资讯链接至今都仍保留 `target="_blank"`。所以现在是**同类链接两种写法**。

我的判断：**建议保留 `target="_blank"`**（与其余资讯链接一致，且降级更安全），但这在 t10 的文件里，不属 t9 的 inScope，我没有改。请 captain 裁定后转 t10。**这不是阻塞项**：两种写法在捕获层与冒泡层都正常时行为完全一致。

## 11 并发说明

t9 与 t10 并发修改同一批文件。开工时 `src/ui/agentui.js` 的行号为基线 `7622f7d` 的 `:170`/`:673`/`:734`；t10 落地后变为 `:170`/`:728`/`:789`。本报告 §3 表格统一使用**基线行号**并在旁边标注当前值，交接时请按代码内容定位。
