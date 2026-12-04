# t3 报告：R20 首页去掉概览板块，最新资讯上提为首屏，公共区域上提

- 执行人：exec-b（attempt `c5a1b887-c6c7-45e1-8c65-3c7c59b604d0`）
- 开工基线 HEAD：`539b56b`（v3.4.1）；收尾时 HEAD：`0d0aa0a`（R19/R21 提交与报告已由 exec-a 落地，未触碰）
- 设计依据：`docs/release/v3.5-ui-design.md` C 节（R20）+ D 节（视觉方案）+ F 节 exec-b 分工
- 结论：**实现与自动化验收全部通过**。CDP 实测手机 13/13、桌面 5/5；全量单测 **553 项 / 553 通过 / 0 失败**（exec-d 的 t6 迁移落地后；我提交时点的 547/541/6 中间态见 §3.3，已逐条归因，非合并后状态）。

## 1. 变更文件（全部在 t3 授权范围内）

| 文件 | 变更 | 说明 |
|---|---|---|
| `src/ui/home.js` | +80 / −53 | 删除 `PANES` / `mobileHome()` 横滑面板、`act('h-go',…)` 与 `#hstrip` 滚动监听；新增 `newsSection/publicSection/notesSection/sugsSection/doingSection/metroSection/startBlock`；`renderHome()` 改为「资讯 → 公共区域 → 笔记 → 待确认 → 折叠在学」纵向流；资讯排序改为日期优先；新增 `home-news-more`（模块内存 `NEWS_MORE`，不写存储） |
| `src/css/mobile.css` | +35 / −22 | 删除 `.hseg/.hstrip/.hpane/.pane-f/.hpane .nlist>li`（横滑面板样式）；新增 `.home-*` 竖向区块样式（44px 触控目标、390 无溢出）；**按设计 A1/F `:373` 与 exec-d 请求删除 `.deskbar::after` 半屏 spacer 及失效冻结注释（原 :260–271）**；`.rgs/.rg/.rg-t/.rg-k` 原样保留 |
| `src/css/pages.css` | +29 / −0 | 新增桌面 `.home-*` 版式（区块间距 18px、公共区域卡 112–136px、折叠摘要 44px、长标题 `overflow-wrap:anywhere`） |
| `tests/v35-home.test.js` | 新建 192 行 | 7 条用例：区块顺序、概览位消失、既有能力保留、无方向分支、横滑机制移除、日期优先排序、显示更多不写存储 |
| `docs/release/reports/t3-home.md` | 新建 | 本文件 |

未改动（确认）：`src/main.js`、`src/ui/deskbar.js`、`src/css/shell.css`、`index.html`、`sw.js`、`docs/PRD.md`、`README.md`、任何既有 `tests/*.js`、`src/css/base.css`。

## 2. 实现要点

### 2.1 手机（≤820px）
`homeAccountHtml()` 之后第一块产品内容是资讯（账号卡不计入区块序列，见 §5 决策 1）：

```
账号卡 → news(3 条) → public(公共区域卡) → notes(最近笔记 2) → suggestions(待你确认 2) → doing(折叠「目前在学 · N 项」)
```

- 资讯行沿用 `kit.newsRow(n,{showTrack:true,compact:true})`，不改 `newsRow`/`reader`/`model`。
- 资讯区底部固定一行内部入口：方向资讯 chips + `稍后读` + `管理渠道`；有未读时另有「多选解析 / 全部标为已读」。
- 「目前在学」能力完整保留：折叠摘要下是原来的 `.rgs` + `ring()` 圆环（实测 5 个环、`href="#/t/llm?s=llm.s01"` 等阶段深链不变）。

### 2.2 桌面（>820px）
```
账号卡 → news(5 条) → public → [笔记 | 待确认] .g2 → doing(折叠) → metro(折叠「学习线路图 · N 个方向」)
```
- 顶部 `.ph h1 现在学什么` 与 metro 概览整体移除；`metroSvg()` 与 `ringsHtml()` 均未删除，metro 收进页面底部折叠区（实测展开后 479px 高、89 个 SVG 节点、legend 齐全）。
- DOM 顺序即视觉顺序，未使用 CSS `order`。
- 无方向（`T.length === 0`）**不再 early-return `emptyHome()`**：仍先渲染资讯（诚实空状态）+ 公共区域，再接三种开始方式（`data-home-section="start"`）。

### 2.3 资讯排序
`un.slice().sort((a,b) => a.d < b.d ? 1 : a.d > b.d ? -1 : M.related(b)-M.related(a))` —— 日期为主、`related` 只在同一天内做次序，且排序在副本上做，不修改 `M.unread()` 返回的缓存数组。

## 3. 验收（CDP 实测）

### 3.1 手机 390×844（`node /tmp/v35probe/accept.mjs mobile` → 13/13）

| 项 | 结果 | 证据 |
|---|---|---|
| R20-1 首屏 news→public 在前 | PASS | 可见区块 `["news","public","notes","suggestions","doing"]` |
| R20-2 第一条资讯在首屏视口内 | PASS | `{"top":440,"visible":true}`；`.home-news .nlist [data-nid]` 共 8 条，视口内 3 条全文可见 |
| UX-1 无横向溢出 | PASS | `{doc:390, win:390, body:390}` |
| R19-1 点击末项零位移 | PASS | `dxMax=0`（exec-a 范围，我的改动未破坏） |
| R19-1 补充：该宽度根本不需要滚动 | PASS | 删除 `.deskbar::after` spacer 后 390 / 375 / 360 三档均 `scrollWidth === clientWidth`、`maxScroll = 0`、五项全部 `cut:false`（末项完整可见） |
| UX-2 一级 tab ≥44×44 | PASS | 五项 72/45/72/59/72 × 44 |
| R21-1 / R21-2 / ERR-1 | PASS | 五项严格一致；六个移出路由均可达；console error `[]` |

区块坐标（390×844，滚动位 0）：`news:350 → public:1016 → notes:1229 → suggestions:1342 → doing:1490`，即**公共区域在资讯之后、笔记之前**。
公共区域卡：高 199px，主链接 `#/settings`（`supportsPublic()` 为 false 时诚实降级），链接高 44px。
触控目标：19 个可见交互元素，最小高度 44px，无小于 44×44 的项。

### 3.2 桌面 1280×900（`node /tmp/v35probe/accept.mjs desktop` → 5/5）

| 项 | 结果 | 证据 |
|---|---|---|
| R20-D 区块顺序 | PASS | `["news","public","notes","suggestions","doing","metro"]` |
| R19-D / UX-D / ERR-D | PASS | `worst=0px`；`{doc:1280,win:1280}`；`[]` |

- 全文 `document.body.innerText` **不含「现在学什么」**，`.main h1` 数量为 0。
- metro 仍可找到：`details.home-fold.home-metro[data-home-section="metro"]`，摘要「学习线路图 · 5 个方向」，默认折叠、展开后含完整 SVG 与图例。
- 在学信息仍可找到：`details[data-home-section="doing"]` 摘要「目前在学 · 5 项」，展开后 5 张 `.dc` 在学卡片（含 `#/t/llm?s=llm.s01` 深链）。

### 3.3 单元测试

- `node --test tests/v35-home.test.js` → **7/7 通过**。
- `node --test tests/*.test.js`（收尾最终态，exec-d 的 t6 迁移落地后）→ **553 项 / 553 通过 / 0 失败**。
- 中间态记录（**exec-d 迁移前的历史快照，不代表合并后状态**）：547 项 / 541 通过 / 6 失败，归属如下。
  ⚠️ 这份快照产生于我提交 `7233f7b` 的时点，早于 exec-d 的 t6 迁移落地；**合并后的最终状态是上面的 553/553 全绿，仓库没有任何红灯**。

失败归属：

| 失败用例（全在 `tests/v33-mobile.test.js`） | 归属 | 依据 |
|---|---|---|
| `R3 no saved position…`、`R3 clicking a tab centers it…`、`wiring: main.js calls installEdgeBack…` | **改前就红**，属 R19/R21 改动（exec-a） | 在 `git worktree add /tmp/lh-head2 0d0aa0a` 的干净 HEAD 上同样 3 项失败（537/540）；`539b56b` 上 42/42 全绿 |
| `css: deskbar trailing spacer…`、`css: touch-action and spacer rules…`、`css: spacer comment records…` | **应红**，旧断言已被本版替代 | 设计 C4 `:282–284` 授权迁移；exec-d 已明确「你只要删掉 mobile.css:258-271，我这边立刻转绿」，由 t6 改写这三条 |

> 说明：这三条红是预期中的中间态，不是我的实现缺陷，也不是我该改的文件（`tests/v33-mobile.test.js` 不在 t3 授权内）。

## 4. 数据说明（R20-2 首轮 `{"none":true}` 的原因）

首轮验收 R20-2 报 `{"none":true}` 并非实现问题：探针 profile 是全新库，没有采纳任何公共方向，`M.unread()` 的 `n.k.some(k => mine.has(k))` 永远匹配不上；同时 `content/feed.json` 最新日期为 `2026-10-18`、`data/sources.json` 为 `2026-11-03`，全部超出 `isFresh()` 的 30 天窗口，因此**内置数据在真实 `readBase` 下不可能有任何一条「新鲜」资讯**。

处置：只往探针 profile 里播种测试数据（写入 IndexedDB 的 `meta.e.adopted` 与一个 `u*` 渠道 + `chnNews` 缓存），\*\*没有改任何产品代码、没有造假数据进仓库\*\*。播种后 `adopted:["llm"]`、首页渲染 8 个 `[data-nid]`。captain 独立复验（采纳四个公共方向）结论一致，18/18 全绿。

## 5. 决策与遗留（需 captain 知悉）

1. **账号卡位置**：设计 C1-7/C3 要求账号卡排最后、且「不存在身份卡在资讯之前」；t3 契约写的是「账号卡之下第一块内容就是最新资讯」。两者冲突时按 t3 契约执行——保留账号卡在首位（延续既有 R1/R2「登录入口在首页首屏」的验收），资讯仍是**第一个带 `data-home-section` 的产品区块**。若后续要求按设计把账号卡下移，只需在 `renderHome()` 拼接顺序里挪一处，不影响其它断言。
2. **`.home-news-card` DOM 出现 2 份**：`.m-only`/`.pc-only` 二选一的既有模式，不可见那份 `height === 0`；验收一律按「可见区块」过滤（captain 已确认不是重复渲染缺陷）。
3. **`mobile.css` 的 `.deskbar .dk{min-height:36px}` —— 回归风险，不要动代码但要记住机制**：设计与 exec-b 清单提到「手机 dk 44px/13px」，但 R19 归 exec-a，按 t3 契约「不碰 deskbar」我未改这条。当前五项实测 `h=44`、`getComputedStyle(a).minHeight === "44px"`，真正生效的是 `shell.css` 的 `.deskbar a.dk{min-height:44px}`（选择器权重 `0,0,2,1` 高于 `.deskbar .dk` 的 `0,0,2,0`），**不是**后加载覆盖——`index.html` 的样式表顺序是 `:104 base → :105 pages → :106 shell → :107 sessions → :108 account → :109 theme → :110 mobile`，`mobile.css` 本身最后加载但也压不过更高权重的那条。
   ⚠️ **回归风险**：这条 44px 依赖 `shell.css` 里 `.deskbar a.dk` 这条规则**同时存在且权重更高**。后来者若（a）在 `mobile.css` 里把选择器写成 `.deskbar a.dk` 同级或更高权重，(b) 删改 `shell.css` 的 `.deskbar a.dk`，(c) 调整 `index.html:104-110` 的加载顺序并配合权重变化，都会让手机一级 tab 退回 36px，跌破 44px 触控底线。改桌面/手机 CSS 后请务必复跑 `accept.mjs mobile` 的 `UX-2` 项。
4. **`.deskbar::after` spacer**：设计 A1/F `:373` 列为 exec-b 的 mobile.css 清单，但 shard 上属 R19。exec-d 直接请求删除（否则其新断言恒红），我按设计文档执行删除，并实测删除后 390/375/360 三项无溢出（`maxScroll:0`）、末项不被裁切；320px 才出现 36px 自然滚动，属预期 stress 行为。
5. `tools/check_layout.py:14` 的 SKIP 列表仍含 `.hstrip,.hseg`（已无对应元素，无害），该文件不在授权范围，未改。

## 6. 回退

单一提交 `feat(v3.5-R20)`，只含本文 §1 的四个源文件 + 本报告；`git revert <sha>` 即可整体回退，不牵连 exec-a / exec-c 的改动。
