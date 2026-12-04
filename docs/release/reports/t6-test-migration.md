# t6 报告：迁移 v33-mobile 旧规格断言，补 R19/R21 新契约断言（v3.5）

基线 `539b56b`（v3.4.1）。规格 `docs/release/v3.5-ui-design.md` §A（R19）/ §B（R21）/ §C4（迁移表）。
只改了 `tests/v33-mobile.test.js` 一个测试文件并新增本文档；`tests/v35-deskbar.test.js`（t2 产出）与
`tests/v35-home.test.js`（t3 产出）都原样保留、未改一字。未碰 `src/`、`index.html`、`sw.js`、`README.md`、`docs/PRD.md`。

## 0 结论先说

`learning-hub/tests/v33-mobile.test.js` 里被 v3.5 取代的断言**全部替换、无一条删除**：

### 0.1 行号对照总表（文件:行 → 文件:行）

旧行号取自 `git show HEAD:tests/v33-mobile.test.js`，新行号取自当前工作树。

| 旧断言（tests/v33-mobile.test.js） | 新断言（tests/v33-mobile.test.js） | C4 依据 |
|---|---|---|
| `:391` 首次访问必须居中当前项 | `:437` R19 no saved position and fully visible…<br>` :454` R19 first visit with a clipped current tab… | `v3.5-ui-design.md:277` |
| `:452` 点击居中 + 目标页再居中 | `:543` R19 clicking a tab that is already fully visible…<br>`:563` R19 cross-page click inherits the source position…<br>`:586` R19 modifier-key and non-primary clicks… | `:280` |
| `:539` `afterDeskBar(page)` 字面接线 | `:705` wiring: main.js composes the five-item bar…<br>`:727` wiring: sub-page renders its parent bar… | `:281` |
| `:593` 必须存在半屏 `::after` spacer | `:781` css: the half-screen deskbar spacer is gone… | `:282` |
| `:603` touch-action 与 spacer 同在手机断点 | `:794` css: touch-action stays inside the 820px query… | `:283` |
| `:618` 注释保留旧豁免与 spacer 义务 | `:806` css: the first-tab exemption comment is replaced… | `:284` |
| （无对应旧用例） | `:474` R21 the bar always renders the five workbench items…<br>`:662` R19 a disconnected nav from the previous render…<br>`:685` R19 a scroll event fired on a detached nav… | `:281` / `:279` |

保留不动（语义未变，C4 `:285`）：`:345` clampScroll、`:356` centerBehavior、`:362` deskBar 缺 tabs、
`:367` deskBar 渲染、`:497` 恢复历史、`:511` 越界夹取、`:524` rAF 节流、`:608` 重渲染、
`:623` 存储降级、`:651` 缺 nav no-op、`:757` edge hint、`:767` touch-action、以及全部 22 条 R5 用例。

`337` 等其余 30 条 R5/R3 用例**一字未改**，语义保持。全量：见 §5 实测。

## 1 为什么必须替换而不是删除

用户投诉的正是被旧测试固化的行为。删掉只是让红灯消失，等于把规格回退成"没人管"；
必须把它翻成反向断言，才能让回归被测试挡住。

- `:391` 断言"首次访问调用一次 `scrollIntoView({inline:'center',behavior:'smooth'})`"——
  `scrollIntoView` 滚的是横条唯一的可滚祖先 `.deskbar` 自身，横条一动整行必然平移，
  这就是 R19 投诉的**第一层**来源（t2 报告 §2.1）。
- `:452` 断言"跳到目标页后即使有历史位置 300 也要再居中一次"——
  这是**第二层**竞争：目标页渲染后先恢复位置、再被居中覆盖，用户看到"点一下，整行又滑一次"。
- `:593/:603/:618` 断言"必须存在 `width:calc(50% - 40px)` 的尾部 spacer"并冻结其注释——
  spacer 是给"任意项都能滚到正中"补的假空间，正是 R19 过度滚动的放大器。

## 2 逐条迁移对照（旧断言原文 → 作废理由 → 新断言对应需求）

设计依据：`docs/release/v3.5-ui-design.md:277`（391–403 行）、`:280`（452–478 行）、
`:281`（539–551 行）、`:282`（593–601 行）、`:283`（603–616 行）、`:284`（618–628 行）。

### 2.1 `:391` → 两条

**旧断言原文**（基线 `tests/v33-mobile.test.js:399-401`）：
```js
assert.equal(calls.length, 0, '必须等一帧再居中');
dom.flushRaf();
assert.equal(calls.length, 1);
assert.deepEqual(calls[0], { block: 'nearest', inline: 'center', behavior: 'smooth' });
```

**作废理由**：它把"首次进入就居中当前项"写成必须达成的结果。当前项本来就完整可见时，
居中只会让整行平移，用户第一眼就看到工具条自己滑走。C4 `:277` 判定失效。

**新断言 → 需求 R19**：
- `R19 no saved position and fully visible: first visit does not scroll the bar at all`
  —— 无历史且当前项完整可见时 `writes.length === 0`（一次赋值都没有）、`nav.scrollLeft === 0`、
  `calls` 为空（永不调用 `scrollIntoView`）、`dom.timers.length === 0`（不靠 setTimeout 猜布局）。
- `R19 first visit with a clipped current tab only fixes visibility on the nav itself, once`
  —— 七项超宽、末项被右缘裁切时，只做**一次**最小必要修正，
  断言 `nav.scrollLeft === NAV_PAD + 6*(NAV_ITEM_W+NAV_ITEM_GAP) + NAV_ITEM_W - 390`（右缘对齐），
  并显式说明"取最小必要距离，而不是居中"（居中会把已可见的首项整块推出屏外）。

### 2.2 `:452` → 三条

**旧断言原文**（基线 `:460-477`）：
```js
assert.equal(calls.length, 1, '首次进入先居中当前项');
nav.listeners.click({ target: { closest: () => clicked } });
assert.equal(calls.length, 2, '点击后当前页横条把被点的 tab 居中');
assert.deepEqual(calls[1], { block: 'nearest', inline: 'center', behavior: 'smooth' });
assert.equal(calls.length, 3);
assert.equal(next.nav.scrollLeft, 300, '先恢复保存的位置');
assert.equal(next.calls.length, 1, '再居中当前项，符合点击语义');
```

**作废理由**：这条把"点击后居中"和"目标页再居中一次"两件事同时固化了，
而它们正是 R19 的两层来源。C4 `:280` 明确写"**旧缺陷被测试固化，必须替代**"。

**新断言 → 需求 R19**：
- `R19 clicking a tab that is already fully visible does not move the bar`
  —— 被点项完整可见时点击前后 `scrollLeft` 相同、`writes` 增量为 0、`calls` 为空。
- `R19 cross-page click inherits the source position instead of the target page saved position`
  —— store 预置 `{notes:120, library:300}`；从 `notes`(120) 点"路线库"，
  目标页得到 **120**（继承源位置）而不是自己的历史 300，且只赋值一次（不第二次居中）。
- `R19 modifier-key and non-primary clicks do not record navigation intent`
  —— Ctrl+点击与中键点击不写意图，目标页回退到自己的历史位置 300。

### 2.3 `:539` → 两条

**旧断言原文**（基线 `:546-550`）：
```js
const inner = main.indexOf("$('#view').innerHTML = html;");
const afterAt = main.indexOf('afterDeskBar(page)');
assert.ok(inner > 0 && afterAt > inner, ...);
assert.match(main, /deskBar\(page, DESK_TABS\)/);
```

**作废理由**：t2 为支持"子页归属父级横条"引入 `DESK_CONTEXT`，调用点变成
`if (deskPage) afterDeskBar(deskPage);`，字面量 `afterDeskBar(page)` 不存在了。
**但这条用例不能删**：它守的是"横条先插入 DOM，再绑定"这个顺序契约。C4 `:281`。

**新断言 → 需求 R21**（`wiring: main.js composes the five-item bar, inserts it, then calls afterDeskBar with the parent key`）：
保留 `installEdgeBack(` 恰好一次、`inner > 0`、`afterAt > inner`、`afterAt < boardAt` 三条原有骨架；
新增 `/const deskPage = DESK_CONTEXT\[page\];/`、`/if \(deskPage\) html = deskBar\(deskPage, DESK_TABS\)/`、
`/if \(deskPage\) afterDeskBar\(deskPage\);/`，并用**反向断言**堵住旧形态回潮：
`deskBar(page, DESK_TABS)` 出现 0 次、`afterDeskBar(page)` 出现 0 次、`function deskBar(` 0 次（不存在本地重复实现）。

第二条 `wiring: sub-page renders its parent bar with the parent item marked current` 是新覆盖面：
逐条校验 `later→home`、`channels→home`、`import→library`、`suggestions→library`、`biz→library`、`sessions→method`
以及五项自映射，保证六个移出项的父级高亮正确——这正是 R21"其余收进模块内部"的导航前提。

### 2.4 `:593` / `:603` / `:618` → 三条

**旧断言原文（节选）**：
```js
assert.match(css, /@media \(max-width:820px\)\{\s*\.deskbar::after\{content:"";flex:none;width:calc\(50% - 40px\);height:1px\}\s*\}/);
assert.match(comment, /首项豁免（受 scrollLeft >= 0 物理约束）/);
```

**作废理由**：v3.5 删除了尾部 spacer（`src/css/mobile.css`），断言它必须存在会让删除无法合入；
而冻结其注释的断言会把"已经不存在的东西的解释"永久留在代码库里误导后人。C4 `:282`/`:283`/`:284`。

**新断言 → 需求 R19**：
- `css: the half-screen deskbar spacer is gone, so the bar cannot over-scroll`
  —— `.deskbar::after` / `.deskbar::before` / `calc(50% - 40px)` 三者均不存在（后者防止换个写法复活）；
  保留模板半边：`deskBar()` 仍不产生 `dk-spacer` DOM、仍以 `<span class="dk-t">工作台</span>${tabs.map` 开头。
- `css: touch-action stays inside the 820px query and no spacer rule lingers anywhere`
  —— 保留 `html{touch-action:pan-y pinch-zoom}` 必须在 `@media (max-width:820px)` 的原断言（手势依赖它），
  删掉 spacer 那一半义务，另加全文件不得残留 `.deskbar::after`。
- `css: the first-tab exemption comment is replaced instead of describing a spacer that no longer exists`
  —— 反向断言：`'补首部只会让静止状态多出空白'`、`'宽度补出'`、`'补上后实测全部达标'`、`/任意 tab 居中偏差/`
  四段文案均不得存在。

同时 `:569` 那条"edge back hint 只在手机断点"里嵌着的 `.deskbar{margin:0 -14px 10px;padding:0 14px 6px;top:0}`
字面规则**原样保留**（C4 `:285` 要求），它属于布局不是 spacer，exec-b 的改动没有动它。

## 3 新增覆盖面（旧测试完全没有，属于新增而非替换）

- **R21 五项**：`R21 the bar always renders the five workbench items in product order`
  —— 从 `src/main.js` 源码取真实 `DESK_TABS`（不复制一份清单），断言键序
  `['home','notes','public','library','method']`、文案序
  `['最新资讯','笔记','公共区域','路线库','学习方法']`、六个移出项不在其中，
  并实际渲染 `deskBar('library', DESK_TABS)` 校验五条链接、`href="#/"`、当前项 `aria-current="page"`。
- **R19 断连守卫**：`R19 a disconnected nav from the previous render never writes the saved position`
  —— 旧 nav 在 rAF 前被移出文档（`isConnected = false`）时不得回写，否则会把新页面位置覆盖成旧值。
  对应 `src/ui/deskbar.js:26` 的 `if (!nav || nav.isConnected === false) return;`。
  这条断言压的是 rAF 回调开头的守卫（旧 nav 排好的那一帧）。
- **R19 断连后的滚动事件**：`R19 a scroll event fired on a detached nav is never persisted`
  —— 旧 nav 断连后浏览器仍可能把排队中的 scroll 事件派发给它，若此时仍写存储，
  就会污染下一次恢复。对应 `src/ui/deskbar.js:26` `remember()` 开头的
  `if (!nav || nav.isConnected === false) return;`。

  两处 `isConnected` 守卫原本只有前一处被覆盖；变异 M8（单独删掉 `remember()` 的守卫）
  一开始是**绿的**，说明存在覆盖空洞。补上第二条用例后 M8 转红，两个守卫各有一条用例守着。
  这里如实记录：先发现空洞、再补测、再用变异证明补上了。

## 4 测试桩的升级（不是改产品，是让桩有几何）

旧 `makeNav` 只有 `scrollLeft` 数字和 `scrollIntoView` 记录，无法表达"是否完整可见"。
新版用内容坐标 + 视口映射：每项 `getBoundingClientRect()` 返回内容坐标减当前 `scrollLeft`，
`scrollLeft` 是带 clamp 的 getter/setter 并把每次赋值记进 `writes`——
**"一次都没滚"就是用 `writes.length === 0` 断言的**，比数 `calls` 更贴近用户看到的位移。
`scrollIntoView` 仍保留在桩上（记录到 `calls`），但所有新用例都断言 `calls` 为空，用来抓"偷偷用回 scrollIntoView"。

## 5 实测

落到本仓库后实测（基线 `99df6e9`，已含 t2 `3df8610` 与 t3 `99df6e9`）：

| 命令 | 结果 |
|---|---|
| `cd learning-hub && node --test tests/v33-mobile.test.js` | 49 tests / 49 pass / 0 fail / 0 skipped |
| `cd learning-hub && node --test tests/v35-deskbar.test.js` | 20 tests / 20 pass / 0 fail |
| `cd learning-hub && node --test tests/v35-home.test.js` | 7 tests / 7 pass / 0 fail |
| `cd learning-hub && node --test tests/*.test.js` | **554 tests / 554 pass / 0 fail / 0 skipped** |
| `git diff --check` | 无空白错误 |

迁移前同一仓库为 547 tests / 541 pass / 6 fail；迁移后 **554 tests / 554 pass / 0 fail**。
比快照副本预测的 553 多 1 条，差异来源已定位：§6 变异验证中发现 `remember()` 的
`isConnected` 守卫存在覆盖空洞，据此新增了 `R19 a scroll event fired on a detached nav…`，
不是数字对不上，是补测让覆盖更完整。

## 5.1 「无一条删除」的机械核对

不靠人工声明，直接比对新旧用例名集合（`git show HEAD:tests/v33-mobile.test.js` vs 工作树）：

```
old=42  new=49
移出 6 条  ← 正好是 §2 列出的六条
新增 13 条
42 - 6 + 13 = 49  ✓
```

移出的六条与新增十三条逐一对应关系见 §2；**其余 36 条用例名一字未变**，
说明没有顺带删掉任何仍然成立的历史覆盖（R5 手势 22 条、R3 记忆 10 条、wiring/css 4 条）。

## 6 变异验证：新断言确实挡得住回归

只让旧红灯转绿不算数——还得证明新断言在对应缺陷回来后**会红**。在一份工作树副本上逐条注入缺陷，
每条都在 `tests/v33-mobile.test.js` 上跑，注入后立刻还原：

| # | 注入的缺陷 | 变红的用例 | 结论 |
|---|---|---|---|
| M1 | 把 `calc(50% - 40px)` 的 `.deskbar::after` spacer 加回 `mobile.css` | `css: the half-screen deskbar spacer is gone…`、`css: touch-action stays inside the 820px query…` | spacer 复活必被挡 |
| M2 | 在"已完整可见"分支里重新调用 `scrollIntoView({inline:'center',behavior:'smooth'})` | `R19 no saved position and fully visible…`、`R19 clicking a tab that is already fully visible…` | 中央居中回潮必被挡 |
| M3 | 让 rAF 忽略 `intent`、改回 `savedScrollFor(page)` | `R19 cross-page click inherits the source position…` | 跨页不回退到目标页历史值 |
| M4 | 删掉 rAF 里的 `if (nav.isConnected === false) return;` | `R19 a disconnected nav from the previous render…` | 切页竞态守卫有效 |
| M5 | `DESK_TABS` 砍到四项 | `R21 the bar always renders the five workbench items…` | 五项数量被锁 |
| M6 | 把 `afterDeskBar(deskPage)` 改回 `afterDeskBar(page)` | `wiring: main.js composes the five-item bar…` | 新接线形态被锁，旧形态回归即红 |
| M7 | 把 `sessions` 塞回横条（六项） | `R21 the bar always renders the five workbench items…` | 移出项回潮被挡 |
| M8 | 单独删掉 `remember()` 的 `isConnected` 守卫 | `R19 a scroll event fired on a detached nav is never persisted` | 补测后有效（未补测时该变异为绿，见 §3） |

八条中有七条一次命中；M8 首次为绿，据此补了一条用例后转红（§3 有记录）。
还原后全量恢复全绿。**仓库内没有被注入过任何缺陷**——
变异只在工作树副本上做，仓库 `git diff HEAD -- src/ index.html sw.js README.md` 为空。

迁移前基线红灯 6 条（`:391`/`:452`/`:539` 三条为 t2 改变的既定影响，`:593`/`:603`/`:618` 三条因 t3 删除 spacer 转红），
迁移后全部转绿且**没有跳过任何整文件或单条用例**。
