# t8 报告：R6 资讯标题点击只开阅读面板，仅「读原文」外跳

- 任务：t8（v3.3 R6）
- 执行成员：exec-c；attempt_id：`41fe3e49-cf42-4f8d-98bd-6ca1c6c0a922`
- 时间：2026-12-01 21:20 CST
- 依据：`docs/release/v3.3-spec-agent-news.md` §3.1/§3.2/§3.3/§5.1/§5.2/§6/§7/§8
- 工具：node v24.20.0、Chrome 143（headless + CDP）、`python3 -m http.server 8123`
- 工作区：`/Users/pawsey/Desktop/学习/learning-hub`，HEAD `aae81d8`（未 commit、未 push）

## 1 改动文件（仅 in-scope）

| 文件 | 类型 | 改动 |
|---|---|---|
| `src/ui/reader.js` | 改（+29/−11） | 新增 `RD_MISSING` 常量与 `readerClickDecision`/`readerLinkDecision` 纯函数；`openReader` 缺失分支加 `console.warn('[reader] missing item', id)`；`rd-open`/`rd-link` 改为先决策后 `preventDefault`；捕获兜底选择器收窄为 `a[data-act="rd-open"]`；面板「读原文」加 `data-act="rd-source"` |
| `src/ui/pages.js` | 改（1 行） | `renderLater()` 稍后读链接由三元 `data-act="${M.findItem(id) ? 'rd-open' : 'read'}"` 改为固定 `data-act="rd-link"` 并补 `data-t`/`data-src` |
| `src/ui/kit.js` | 未改 | `:92` 标题已是 `rd-open` + `data-id` + 原 href，符合 §3.3，只做断言不修改 |
| `tests/v33-news.test.js` | 新增（291 行 / 17 用例） | 纯函数决策、真实 action（DOM 桩驱动）、渲染字符串静态断言、全仓库静态扫描 |
| `docs/release/reports/t8-news-link.md` | 新增 | 本报告 |

`git diff --stat -- src/ui/reader.js src/ui/pages.js src/ui/kit.js`：

```
 src/ui/pages.js  |  2 +-
 src/ui/reader.js | 38 ++++++++++++++++++++++++++++----------
 2 files changed, 29 insertions(+), 11 deletions(-)
```

未触碰：`src/main.js`（`act('read')` 注册原样保留，属 t9）、`index.html`、`sw.js`、`src/ui/agentui.js`、`settings.js`、`learning-sessions.js`、`README.md`、`data/`、`content/`。

## 2 行为契约（落地形态）

三处渲染点与两个 action 的责任边界：

| 生成位置 | data-act | 普通左键 | Ctrl/⌘/Shift/中键 |
|---|---|---|---|
| `src/ui/kit.js:92`（`newsRow`，工作台/资讯/搜索/知识树共用） | `rd-open` + `data-id` + 原 href | 打开 `#rd` 面板，`preventDefault()` | 不拦截，浏览器默认新标签 |
| `src/ui/pages.js:102`（前沿路线 `tlist`） | `rd-open` + `data-id` | 同上 | 同上 |
| `src/ui/pages.js:110`（`renderLater` 稍后读） | `rd-link` + `data-id`/`data-t`/`data-src` | 先 `M.addAdhoc` 再开面板，`preventDefault()` | 不拦截，浏览器默认新标签 |
| `src/util.js:8` `rlink()`（实时动态 `src/live.js:186`、财经 `src/ui/track.js:137`） | `rd-link` + `data-t`/`data-src` | 同上 | 同上 |
| `src/ui/reader.js:65` 面板「读原文」 | `rd-source` | **故意不注册 action** → `bindActs` 对未知 act 直接 return → 原生新标签 + `rel=noopener` | 同左 |

关键实现点：

```js
export const RD_MISSING = '这条资讯暂时找不到，已阻止跳转；请刷新资讯后重试。';

export function openReader(id, { push = true } = {}) {
  const x = M.findItem(id);
  if (!x) { console.warn('[reader] missing item', id); return false; }
  ...
}

export function readerClickDecision({ found, modified = false, button = 0 }) {
  if (modified || button === 1) return 'native';
  return found ? 'panel' : 'blocked-missing';
}
export function readerLinkDecision({ modified = false, button = 0, found = false }) {
  if (modified || button === 1) return 'native';
  return found ? 'panel' : 'blocked-missing';
}
act('rd-open', (el, e) => {
  const decision = readerClickDecision({ found: !!M.findItem(el.dataset.id), modified: !!(e?.metaKey || e?.ctrlKey || e?.shiftKey), button: e?.button || 0 });
  if (decision === 'native') return;
  e?.preventDefault();                       // 找到 or 找不到，普通左键都先拦
  if (!openReader(el.dataset.id)) toast(RD_MISSING);
});
act('rd-link', (el, e) => {
  const u = el.getAttribute('href') || '', id = newsId(u);
  const found = !!M.findItem(id);
  const decision = readerLinkDecision({ modified: !!(e?.metaKey || e?.ctrlKey || e?.shiftKey), button: e?.button || 0, found });
  if (decision === 'native') return;
  e?.preventDefault();                       // 成功或缺失都阻止外跳
  if (!found) M.addAdhoc({ id, t: el.dataset.t || u, src: el.dataset.src || '', u, d: '', s: '', k: [], r: [], via: '' });
  if (!openReader(id)) toast(RD_MISSING);
});
document.addEventListener('click', e => {  // 捕获阶段兜底
  const a = e.target.closest && e.target.closest('a[data-act="rd-open"]');
  if (a && !(e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1)) e.preventDefault();
}, true);
```

根因修复对应关系：`src/ui/reader.js:27` 原来 `if (!x) return false;` 之后 `act('rd-open')` 里 `if (openReader(...)) e.preventDefault()` 不执行，而 `:132-135` 的捕获器只拦 `rd-open`（当时含 rd-link），条目不在库的条目走 `data-act="read"`（无捕获器）→ 裸跳原文。现在：缺失也先 `preventDefault`，`data-act="read"` 已从全部 `<a href>` 消灭。

## 3 受影响链接清单（全仓库 `data-act` + `target=_blank` 普查）

被 R6 改道的（页面内点击后不再外跳）：

1. `src/ui/kit.js:92` `newsRow` 标题 `<a>` —— 覆盖工作台未读（`src/ui/home.js:93/113`）、资讯页（`src/ui/track.js:156`）、搜索页（`src/ui/search.js:37`）、知识树、渠道聚合的全部资讯标题。
2. `src/ui/pages.js:102` 前沿路线标题 `<a>` —— 未改代码，行为经捕获器兜底生效。
3. `src/ui/pages.js:110` 稍后读条目 `<a>` —— 由 `data-act="read"`（裸跳）改为 `rd-link`。
4. `src/util.js:8` `rlink()` 生成的所有临时资讯链接 —— `src/live.js:186`（实时动态）、`src/ui/track.js:137`（财经快讯）。未改代码，`rd-link` action 收紧后行为一致（普通左键改为「先拦后开」，缺失时不再裸跳）。

唯一保留外跳的站内控件：`src/ui/reader.js:65` 面板「读原文」`data-act="rd-source"`。

## 4 拦截范围边界（什么不会被拦）

捕获器选择器只有 `a[data-act="rd-open"]` 一条，`bindActs` 只处理 `[data-act]` 元素，因此下列链接**完全不受影响**，已逐一确认仍在正常默认外跳：

- 面板内站内链接：`#/settings`、`#/r/llm.r03`（CDP 实测 href 与 target 原样，无 `target=_blank`）；
- `src/ui/pages.js` 学习清单 / 链接块、`src/ui/public.js` 公共区域资源、`src/ui/export.js:97`（`ex-open`）、`src/ui/agentui.js:146/501/540`（Agent 引用与附件）、`src/ui/settings.js:112`（GitHub token 帮助）；
- 任何没有 `data-act` 的普通 `<a target="_blank">`：CDP 注入 `#plain-ext` 实测 `prevented=false`；
- 中键/修饰键：`rd-open`、`rd-link` 都返回 `native`，捕获器也按修饰键跳过。

prototype 说明：`rd-source` 是**有意的未注册 action**。`kit.js` 的 `bindActs` 里 `if (!fn) return;` 且不会 `preventDefault`，所以它保持纯原生导航 —— 这是「只有读原文外跳」的最小实现，且不依赖 `window.open`。

## 5 误拦回归验证

单元层（`tests/v33-news.test.js`）覆盖：

- 缺失条目普通左键：`defaultPrevented === true` 且 toast 文案逐字等于 `这条资讯暂时找不到，已阻止跳转；请刷新资讯后重试。`
- 存在条目普通左键：`defaultPrevented === true`、`#rd.hidden === false`、`body.classList` 含 `rd-open`；
- 4 组修饰键（ctrl/meta/shift/button=1）对 `rd-open` 与 `rd-link` 均断言 `defaultPrevented === false`，且不打开面板、不登记 adhoc；
- 静态断言捕获选择器不含 `rd-link`/`rd-source`；`reader.js` 不含 `window.open(` / `location.href =`。

浏览器层（Chrome headless + CDP，390×844，`http://127.0.0.1:8123`，1411 条真实资讯）：

| 场景 | 结果 |
|---|---|
| `#/search?q=agent` 点标题（60 个 rd-open） | `urlSame=true`、面板打开、`newTabs=0`、`prevented=true` |
| 工作台/面板渲染的 `newsRow` 标题 | 同上，`rd-source` 的 `href/target/rel` 正确（`_blank` / `noopener`） |
| `data-id` 改成 `n-not-in-library-xyz` 后点击 | `urlSame=true`、`prevented=true`、toast 文案逐字命中、面板保持隐藏、console 出现 `[reader] missing item n-not-in-library-xyz` |
| Ctrl/⌘/Shift/中键点标题 | 四组均 `prevented=false`、面板未打开 |
| `#/later` 两个条目 | `act` 全为 `rd-link`，`data-t` 有值、`data-src=''`（`main.js:149` 写入 later 时无 src 字段）；无 `act==='read'`；点击后 `urlSame=true`、面板打开、标题正确、条目已登记 |
| 面板「读原文」 | `prevented=false`，新标签计数 +1（真的外跳） |
| 无 `data-act` 的普通外链 | `prevented=false` |
| 面板内「接着读」`rd-go` | `urlSame=true`，只换面板内容 |
| 键盘激活标题（`detail:0` 的 click，等价 Enter） | `urlSame=true`、面板打开、`newTabs=0` |

**已知行为差异（按规格，非缺陷）**：旧 `rd-open` 在修饰键分支里会调用 `markRead(...)`，规格 §5.1 冻结代码里没有这一步（`native` 直接 return）。因此 ⌘/Ctrl/中键点标题不再本地标记已读，已读标记统一由真正打开面板触发。如果要恢复，需要在规格里补一行；本任务按冻结代码执行。

## 6 静态门禁

```
$ grep -rn 'data-act="read"' src/                # 无输出，exit=1
$ grep -rEn '<a[^>]+data-act="read"' src/        # 无输出，exit=1
$ grep -n "'rd-open'.*'read'" src/ui/pages.js    # 无输出，exit=1
$ grep -nE 'data-act="rd-link".*data-t|data-act="rd-link".*data-src' src/ui/pages.js
110: ... data-act="rd-link" data-id="${id}" data-t="${esc(x.t)}" data-src="${esc(x.src || '')}"> ...   # exit=0
$ git diff --check                               # 无输出，exit=0
```

## 7 测试结果

```
$ cd /Users/pawsey/Desktop/学习/learning-hub && node --test tests/v33-news.test.js
ℹ tests 17  ℹ pass 17  ℹ fail 0

$ node --test tests/*.test.js
ℹ tests 311  ℹ pass 311  ℹ fail 0  ℹ cancelled 0  ℹ skipped 0  ℹ todo 0
ℹ duration_ms 1294.55475
```

基线对照：改动前全量 `256 pass / 0 fail`；改动后 `311 pass / 0 fail`（+55，含本人的 17 条与同期其它任务新增用例）。

## 8 README 待更新（交 t10，本任务不改 README.md）

| 原始位置 | 操作 | 目标语句 | 关联需求 |
|---|---|---|---|
| `README.md:17` | 修改 | 阅读面板：资讯标题首次点击只在站内打开阅读面板（Ctrl/⌘/Shift/中键仍是浏览器新标签），只有面板里的「读原文」按钮才跳转外部来源；下面是“接着读”的相关文章和论文，资讯列表分成未读和已读两块 | R6 |
| `README.md:17`（同段落收尾追加） | 追加一句 | 条目暂时不在本地资讯库时（实时动态、稍后读里的临时链接）会给出“暂时找不到”的提示，不会静默外跳 | R6 |
| `README.md:14` | 修改（与 R4 合并一次改） | 学习 Agent：……；“导出给 AI”……；Agent 输入区不再平铺语音按钮，发送按钮短按发送文字、长按录音，输入框不显示 placeholder | R4、R6 |

> 规格 §8 给出的合并句（供 t10 直接粘贴）：「Agent 输入区不再平铺语音按钮，发送按钮短按发送文字、长按录音（能力不可用时明确提示），输入框不显示 placeholder；资讯标题首击只打开站内阅读面板，只有面板中的‘读原文’按钮跳转外部来源。」

## 9 回退

按 `v3.3-plan.md` §7：R6 回退只需 revert `src/ui/reader.js`、`src/ui/pages.js` 两个文件，删除 `tests/v33-news.test.js` 与 `docs/release/reports/t8-news-link.md`；`src/ui/kit.js` 未改，无回退动作。R6 与其他需求无共享代码，回退不影响 R1–R9 其余项。

## 10 遗留与交接

- 真实手势/鼠标验证仅覆盖 headless Chrome（`button:1` 中键用合成事件）；真机手测项（触控板中键、系统级新窗口策略）列入 t10 的用户验收。
- 规格停用 `data-act="read"` 但保留 `src/main.js:133-139` 的 `act('read')` 注册（t9 地盘），它是「未来非链接控件」的保留注册，当前无任何渲染点使用。
