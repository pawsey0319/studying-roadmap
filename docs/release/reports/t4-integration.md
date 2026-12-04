# t4 报告：v3.5 集成收口（index.html / sw.js / README / PRD / 全量回归）

- 执行人：exec-c（attempt `48f05c0d-fcc1-43d0-8b1c-dd815134ae61`）
- 开工基线 HEAD：`70e65e1`（v3.5 R20 提交 + t3 报告 amend）；需求基线 `539b56b`（v3.4.1）
- 设计依据：`docs/release/v3.5-ui-design.md`；契约：t4 任务书（inScope 仅 5 个文件 + 1 个新建文档）
- 结论：**集成与全量回归全部通过**。全量 `node --test tests/*.test.js` **554/554 / 0 fail / 0 skipped**（基线 520/520），`git diff --check` 干净，探针 18/18。**未 push、未发布。**

## 0 一句话说清我改了什么

只动了四个文件、新建两个文档，**没有一行 `src/**`、没有一行 `tests/**`**：

| 文件 | 变更量 | 内容 |
|---|---|---|
| `sw.js` | +1 / −1 | `const VER = 'lh-v3-20'` → `'lh-v3-21'` |
| `index.html` | +1 / −1 | `src/main.js?boot=20261203v341` → `?boot=20261204v351` |
| `README.md` | +4 / −2 | 删「点击项会自动居中」旧描述，改为五项导航 + 「不移动整行」；公共区域条目补「上提为首页第二块」；追加 v3.5 更新说明并**显式声明未做视觉验收、未发布** |
| `docs/PRD.md` | +82 / −0 | 纯追加「v3.5 交付记录（2026-12-04）」一节 |
| `docs/release/v3.5-acceptance.md` | 新建 232 行 | 逐项判据、复现命令、实测值、reviewer 待填表、未验证项、已知缺陷、回退路径 |
| `docs/release/reports/t4-integration.md` | 新建 | 本文件 |

## 1 发布位点

### 1.1 `sw.js:3`

```diff
-const VER = 'lh-v3-20';
+const VER = 'lh-v3-21';
```

### 1.2 `index.html:144`

```diff
-<script type="module" src="src/main.js?boot=20261203v341"></script>
+<script type="module" src="src/main.js?boot=20261204v351"></script>
```

两条都符合 `tests/v33-sessions-layout.test.js` 的**形态断言**（不锁具体值）：

- `:138` `/src\/main\.js\?boot=(\d{8}v\d+)/` 在 `index.html` 中**恰 1 处**
- `:141` `/const VER = 'lh-v3-(\d+)';/` 在 `sw.js` 中**恰 1 处**

因此递增版本号本身不会让测试变红，也无需改测试期望值（v3.4 时 `tests/v33-sessions-layout.test.js:136/138` 曾钉死字面值、必须手动改；本轮已是形态断言）。

### 1.3 modulepreload 未变（89 条 → 89 条）

```
$ grep -c 'rel="modulepreload"' index.html   → 89
$ find src -name '*.js' | wc -l              → 89
$ node --test tests/n9.test.js               → 1/1 pass
```

**关键判断**：`git diff --name-only 539b56b..HEAD -- src/` 全部是 **M**（修改），没有任何 **A**（新增）的 `.js`。所以不存在「新模块漏 preload」的 v3.4 式缺口，本轮**不需要也不应该**动 `<link rel="modulepreload">`。

> 完整的 v3.5 受控文件清单（相对 `539b56b`，含未提交）：`README.md`、`docs/PRD.md`、`docs/release/reports/t2-deskbar.md`(新)、`docs/release/reports/t3-home.md`(新)、`docs/release/reports/t6-test-migration.md`(新)、`docs/release/v3.5-ui-design.md`(新)、`docs/release/v3.5-acceptance.md`(新)、`docs/release/reports/t4-integration.md`(新)、`index.html`、`src/css/mobile.css`、`src/css/pages.css`、`src/css/shell.css`、`src/main.js`、`src/ui/deskbar.js`、`src/ui/home.js`、`sw.js`、`tests/v33-mobile.test.js`、`tests/v35-deskbar.test.js`(新)、`tests/v35-home.test.js`(新)。合计 15 个改动 + 6 个新增 = 21 个路径。

### 1.4 CSS 加载顺序未改动（并更正一处错误理由）

`index.html:104-110` 保持 `base → pages → shell → sessions → account → theme → mobile`。

captain 在 m00201 中**撤回了**「不要动 CSS 顺序，否则 44px 触控目标失效」这条约束 —— 该理由不成立。实际情况：`mobile.css` 本来就最后加载，而 44px 生效靠的是 `src/css/shell.css:315` `.deskbar a.dk{min-height:44px}` 的**权重 `0,0,2,1`** 压过 `src/css/mobile.css:240` `.deskbar .dk{min-height:36px}` 的 `0,0,2,0`，与加载顺序无关。本轮既然没有需要调整顺序的理由，就保持原样；若后续有人要调，改完复跑探针 `UX-2` 即可。

## 2 全量回归

```
$ node --test tests/*.test.js
ℹ tests 554
ℹ pass 554
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ duration_ms 7729.239416

$ git diff --check
（无输出，exit 0）
```

### 2.1 与基线对照

|时点|tests|pass|fail|skipped|
|---|---|---|---|---|
|`539b56b` 干净快照（`git archive`）|520|520|0|0|
|当前工作树|554|554|0|0|
|差值|+34|+34|0|0|

新增 34 条来源：`tests/v35-deskbar.test.js` 20 条（t2）+ `tests/v35-home.test.js` 7 条（t3）+ `tests/v33-mobile.test.js` 迁移净增 7 条（42→49，t6）。**无一条被删除、`skip`、`todo` 或写成 `assert.ok(true)`。**

### 2.2 分套件

|测试文件|条数|结果|
|---|---|---|
|`tests/v35-deskbar.test.js`|20|20 pass|
|`tests/v35-home.test.js`|7|7 pass|
|`tests/v33-mobile.test.js`|49|49 pass|
|`tests/n9.test.js`|1|1 pass|
|`tests/v33-sessions-layout.test.js`|10|10 pass|

### 2.3 关于「旧断言预期红」的实际结局

captain 在 m00001 中预告 `tests/v33-mobile.test.js` 的旧断言（半屏 spacer 必须存在、点击调用一次 smooth 居中、注释保留旧中心豁免、`deskBar(page, DESK_TABS)` 字面接线）会红，并明确「**你不要改这个文件**」。

我按此执行，未触碰该文件。实际结果是：**在 t6（exec-d）完成迁移后，这四组断言已全部按设计 C4 表被替换，该文件现在 49/49 全绿，全量回归里没有任何失败。** 也就是说全量里**不存在需要归因给 t6 的红项** —— 这一点与 captain 的预期不同，如实记录：不是「失败被豁免」，而是「失败已由 t6 消除」。

## 3 探针实测（我在本轮独立复跑，非引用他人结论）

```
$ node /tmp/v35probe/accept.mjs
===== 18/18 通过 =====
```

明细与两个必要前提（IndexedDB 播种、屏蔽 `config.json`）已完整抄录在 `docs/release/v3.5-acceptance.md` §3，此处不重复。

其中最直接回应三条用户投诉的三行：

```
PASS  R19-1  手机点击末项不产生整行位移  dxMax=0 leftBefore=0 leftAfter=0 navs=1
PASS  R20-1  首屏 news→public 在前  ["news","public","notes","suggestions","doing"]
PASS  R21-1  一级五项严格一致  ["最新资讯","笔记","公共区域","路线库","学习方法"]
```

## 4 文档工作

### 4.1 PRD（`docs/PRD.md` 533 → 575 行）

captain 已在 `:443` 起登记完整一章（文档信息 `:447`、需求索引 `:458`、R19 `:466`、R20 `:481`、R21 `:495`、依赖风险 `:518`、变更记录 `:526`）。我**只核对、不重复登记**：

- 章节齐全、R19-R21 三条含背景/目标/设计/验收/边界。
- **历史零破坏**：与追加前快照 `diff` 结果为 `533a534,575`（纯追加），删除/修改行数 **0**；`git diff --numstat docs/PRD.md` 从 `94 0`（captain）变为 `136 0`（含我的 +42）。
- LH-001~007、R10–R18 全部保留在第 1–526 行未动。

我追加的是 `## v3.5 交付记录（2026-12-04）`（`:537`），格式对齐 v3.4 交付记录（`:397`），含：交付状态总览表、**与登记时的差异（5 条如实记录）**、事实边界、交付变更记录。其中最重要的是差异 1：

> 「严格居中」判据**被替换，不是被满足** —— 登记原文含「任一被点击项中心偏差 ≤24px」，实现改为「完整可见即零位移；被遮挡才最小必要位移」。原因是单一 overflow 容器内「横条可滚」与「每项无条件严格居中」物理互斥，后者必然要求整行移动，正是用户投诉的现象。

按 AGENTS.md「不得直接抹掉原始诉求和历史决策」，登记原文原样保留在 `:466-480`，替换理由写在交付记录里，没有回头改写需求正文。

### 4.2 验收文档（新建 `docs/release/v3.5-acceptance.md`，232 行）

结构：结论与范围 / R19-R21 逐项判据（含机制解释）/ 无头实测 18/18 / **reviewer 待填表 15 行** / **未验证项 8 条** / 既有缺陷与决策 5 条 / 回退路径。

刻意做了三件事：

1. **把「已实测」和「未验证」分开写**。第 4 节列明真实视觉验收、真实登录态首屏、真机手势、iOS 安全区、字体放大 200%、`check_layout.py`、发布、APK 共 8 项未做，并写明「任何文档不得把它们写成已通过」。
2. **reviewer 待填表留空**，标注「由 reviewer-anth 用自己的独立浏览器会话填写，不得直接抄录本节 18/18 的结果」——避免验收退化成抄我的数字。
3. **写明探针的两个前提**：不播种 IndexedDB 则 `R20-2` 假失败；不屏蔽 `config.json` 则无法在不登录时遍历全部页面。换人复跑必须照做，否则会得出错误结论。

### 4.3 README

删掉的旧句（原文 `:11`）：「手机工作台横条点击项会自动居中；页面重渲染后按工作台页面恢复横向滚动位置。」—— 前半句正是本次要推翻的行为。

替换为两句，分别描述 R21 五项结构与 R19 点击行为，并说明六个移出项各自的归属模块。另在公共区域条目补「首页把公共区域摘要卡上提到最新资讯之后，是首页第二块内容」，在版本列表追加 v3.5 条目，其中加粗声明：**只有自动化测试与无头探针证据，真实视觉与可用性验收、真机手势与账号登录态仍未完成，也未发布上线**。

## 5 需要 captain / reviewer 知悉

1. **`#/t/agent/news` 的 `track.js:190` 报错属基线既有**（`539b56b` 可复现），非本轮引入，不在任何任务 inScope，本轮未修。因此「console error 0」不能写成全站零错误，验收文档 §4 已列为已知例外。
2. **账号卡位置与设计不一致**（t3 决策 1）：设计要求排最后，实际按 t3 契约保留首位。资讯仍是第一个 `data-home-section` 区块，R20-1 按此口径通过。若 captain 决定按设计下移，只需在 `renderHome()` 拼接顺序挪一处，不影响其它断言 —— 但**那会是一次新的实现变更，不应算在本次交付内**。
3. **44px 的真实依赖是权重不是顺序**（呼应 m00201）：`shell.css:315` 这条规则若被删改，或在 `mobile.css` 写成同级/更高权重，手机一级 tab 会退回 36px。已在验收文档 §5 与 PRD 交付记录中双重记录。
4. **`tools/check_layout.py` 未运行**：本机无 Playwright（`ModuleNotFoundError: No module named 'playwright'`）。该脚本即使可跑也不足以替代验收（`PAGES` 漏 5 个路由、`SKIP` 含已废弃的 `.hstrip,.hseg`）。我没有为了让它「看起来绿」而去改 `SKIP`。

## 6 回退

集成改动单独一个提交，可独立回退：

```bash
git revert <chore(v3.5-integration) 提交>
```

回退只影响 `sw.js`、`index.html`、`README.md`、`docs/PRD.md` 与两个文档，不触碰 R19/R20/R21 的任何实现。若要整版回退：`git revert 3df8610 70e65e1` 再回退集成提交。`content/` 下的学习内容与浏览器 IndexedDB 中的个人数据不受影响。
