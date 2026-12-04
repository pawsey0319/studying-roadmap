# t2 报告：R19 工具条点击不再整行滑动 + R21 工作台精简为五项（v3.5）

基线 `539b56b`（v3.4.1）。规格 `docs/release/v3.5-ui-design.md` §A / §B / §E。
提交 `3df8610 v3.5 R19/R21：工具条点击不再整行滑动，工作台精简为五项`。

只动了 in-scope 的四个文件，未碰 `index.html`、`sw.js`、`src/ui/home.js`、`src/css/mobile.css`、
`src/css/pages.css`、`docs/PRD.md`、`README.md` 以及任何既有 `tests/*.js`。

## 1 改动文件

| 文件 | 变化 | 说明 |
|---|---|---|
| `learning-hub/src/ui/deskbar.js` | +108 / −24（重写 126 行） | 横条不再用 `scrollIntoView`，只改自身 `scrollLeft`；见 §2 |
| `learning-hub/src/main.js` | +35 / −11 | `DESK_TABS` 十项→五项、新增 `DESK_CONTEXT` 与 `moduleLinks()`；见 §3 |
| `learning-hub/src/css/shell.css` | +28 / −6 | `.deskbar` 滚动契约、44px 触控目标、`.module-links`、手机断点隐藏 `.dk-t` |
| `learning-hub/tests/v35-deskbar.test.js` | 新建 269 行 / 20 条用例 | 几何裁决 + 结构约定；见 §5 |
| `learning-hub/docs/release/reports/t2-deskbar.md` | 新建（本文件） | 逐项命令与实测值 |

`git diff --stat -- src/` → `3 files changed, 140 insertions(+), 31 deletions(-)`。

## 2 R19：根因与修法

### 2.1 根因（两层，第二层是决定性的）

**第一层：`scrollIntoView` 会滚祖先容器。**
基线 `deskbar.js` 的点击监听排了一次 `requestAnimationFrame(() => centerTab(nav, tab))`，
`centerTab` 调 `tab.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' })`。
横向 flex 横条的唯一可滚祖先就是 `.deskbar` 本身，`inline: 'center'` 要把它滚到中间，
`nav.scrollLeft` 必然变化 —— **flex 行内任何横向滚动都是整行平移**，不存在"只动这一项"的可能。
目标页渲染完（`main.js` 的 `#view` 重建）后 `afterDeskBar` 在 rAF 里先 `nav.scrollLeft = saved`
再因 `pendingCenter === page` 又居中一次，两条指令同帧竞争，用户看到的就是"点一下，整行滑走"。

**第二层（基线实测的关键，日志级别证据）：浏览器原生 focus 滚动。**
把 `scrollLeft` 的 setter 包上打点后重放一次点击：

```
before {"left":0,"sw":499,"cw":390,"x":[14,88,135,209,270]}
after  {"hash":"#/method","left":0,"x":[14,88,135,209,270],"log":[]}
```

`log` 是空的 —— 本次会话里 `.deskbar` 的 `scrollLeft` setter **一次都没被触发**，
但基线同一操作实测 `left 0 → 168`。也就是说，基线那个 168px 有很大一部分不是 JS 滚的，
而是点中 `<a>` 时 UA 执行 **元素滚入视野（scroll-into-view on focus）**，由浏览器引擎完成、
不经过任何我们写的 setter。这解释了为什么"把 `behavior` 改成 `auto`"这种改法压不住它。
（设计 §A1 里把"浏览器 focus 自动滚动"列为待实测项，这里补上实测结论：它确实存在，且是主要来源之一。）

### 2.2 修法（三条，缺一不可）

1. **不再调用 `scrollIntoView`**：`centerTab()` 只读 `getBoundingClientRect()` 算几何，只赋 `nav.scrollLeft`。
   没有 `scrollIntoView` 就没有"滚祖先"，也没有 focus 滚动那个通道之外的第二条路径。
2. **点击的可见性修正同步做，不再排 rAF**：click 监听里直接 `centerTab(nav, tab)`，
   在同一事件内把最终位置定死；随后的 UA focus 滚动看到元素已在视野内，不会再有位移。
3. **不为了居中而整行平移**：`centerTab` 的裁决顺序是
   - 已经完整可见 → 一次都不滚（返回 `true`，`scrollLeft` 不变）；
   - 被遮挡 → 先算"刚好完整可见"的区间与**最小必要位移**；
   - 居中只在"不会把任何此刻完整可见的同级项整体推出视口"时才采用，否则退回最小必要位移；
   - 端点（末项）因此永远只做右缘对齐，不会制造半屏空白。

CSS 侧配套：`.deskbar{scroll-behavior:auto;overflow-anchor:none}`，
防止浏览器把程序化赋值也变成平滑滚动、以及内容插入时的滚动锚定再挪一次。

### 2.3 实测（captain 提供的 CDP 探针 `/tmp/v35probe/accept.mjs`，服务 8891，CDP 9631）

```
PASS  R19-1  手机点击末项不产生整行位移  dxMax=0 leftBefore=0 leftAfter=0 navs=1
PASS  R19-D  桌面逐项点击零位移 ≤1px     worst=0px
PASS  UX-2   一级 tab 命中 ≥44×44
             [{"最新资讯",72×44},{"笔记",45×44},{"公共区域",72×44},{"路线库",59×44},{"学习方法",72×44}]
```

基线同一条判据是 `FAIL R19-1 dxMax=168 leftBefore=0 leftAfter=168`。

窄屏逐项点击（`/tmp/v35probe/ovf.mjs`，含 `pointerdown` + `focus()` + `click()` 完整路径）：

| 视口 | 内容宽/可视宽 | 逐项点击最大位移 |
|---|---|---|
| 390 | 499 / 390 | `dx=0`，`left 0→0`（五项全部） |
| 375 | 491 / 375 | `dx=0` |
| 360 | 484 / 360 | `dx=0` |
| 320 | 464 / 320 | 末项 `dx=22`，`left 0→22`（**最小必要**；修前为 144 整行位移） |

320px 那 22px 是"末项右缘被切掉 22px"的物理下限，不是新的整行平移：
只把最后一项补齐到可见，前四项仍在原位（`dx` 由 144 降到 22 是 `centerTab` 的
"居中会推出邻项就退回最小必要位移"这条规则生效的直接证据）。

### 2.4 已有的"记忆滚动位置"能力：保留

保留，且是这次修复能成立的前提之一（否则每次重渲染都回到 0，等于重新引入跳动）：

- 存储键 `lh.deskbar.scroll.v3` 不变、page key 语义不变（现在存的是**一级导航 key**，见 §3.2）；
- `sessionStorage` 损坏/不可用时降级到内存，`clampScroll` 依旧只接受有限非负值并夹进 `[0, max]`；
- 滚动写入仍用 rAF 节流（`scheduleSave`），新增 `nav.isConnected === false` 守卫，
  避免被替换掉的旧 nav 的延迟回调覆盖新页面位置；
- 恢复分支只赋值、**不再二次居中**；只有"确实没有历史值"时才做一次可见性检查。

## 3 R21：工作台精简为五项

### 3.1 五项与路由

| # | 工具条文案 | key | 路由 | 说明 |
|---|---|---|---|---|
| 1 | 最新资讯 | `home` | `#/` | 不新增 `#/news`：`#/` 仍是首页（内含资讯），`#/t/<id>/news` 保留为方向内资讯 |
| 2 | 笔记 | `notes` | `#/notes` | 原样 |
| 3 | 公共区域 | `public` | `#/public` | 原本不在 `DESK_TABS`，本次进入工具条 |
| 4 | 路线库 | `library` | `#/library` | 原样 |
| 5 | 学习方法 | `method` | `#/method` | 原样 |

`const DESK_TABS = [['home', '最新资讯'], ['notes', '笔记'], ['public', '公共区域'], ['library', '路线库'], ['method', '学习方法']];`

### 3.2 为什么需要 `DESK_CONTEXT`

「公共区域」进入工具条后，六项被移出的页面仍然存在（用户只要求"收进模块内部"，不是删除页面）。
如果横条还按 `DESK_PAGES.includes(page)` 决定渲染，子页就一根横条都没有、也失去位置记忆。
所以新增一层映射，横条按**所属一级项**渲染：

```js
const DESK_CONTEXT = Object.assign(Object.create(null), {
  home: 'home', later: 'home', channels: 'home',
  notes: 'notes', public: 'public',
  library: 'library', import: 'library', suggestions: 'library', biz: 'library',
  method: 'method', sessions: 'method',
});
```

`render()` 里：

```js
const deskPage = DESK_CONTEXT[page];
if (deskPage) html = deskBar(deskPage, DESK_TABS) + moduleLinks(deskPage, page) + html;
$('#view').innerHTML = html;
if (deskPage) afterDeskBar(deskPage);
```

好处：`#/import` 显示的横条与 `#/library` 是同一根（高亮「路线库」），位置记忆也共用 `library` 这个 key ——
用户从路线库点进导入文档，横条不会突然跳回起点。

### 3.3 六项的去处（可点击落点 + 文案）

| 移出项 | 路由 | 新入口位置 | 文案 |
|---|---|---|---|
| 学习记录 | `#/sessions` | 学习方法模块内部导航（`#/method`、`#/sessions` 页都常驻） | 学习记录 |
| 稍后读 | `#/later` | 资讯模块内部导航（`#/later`、`#/channels`、`#/biz` 等资讯页） | 稍后读 |
| 落地与商机 | `#/biz` | 路线库模块内部导航 | 落地与商机 |
| 待确认 | `#/suggestions` | 路线库模块内部导航 | 待确认 |
| 导入 | `#/import` | 路线库模块内部导航 | 导入文档 |
| 渠道 | `#/channels` | 资讯模块内部导航 | 管理渠道 |

**`#/sessions` 是硬要求**：它此前全站 0 个入口（只能靠工具条进入），移出工具条后不可达。
本次在「学习方法」模块内部常驻「学习记录」链接，`v35-deskbar.test.js` 里有专门一条用例守住它。

渲染方式（`main.js` 新增 `moduleLinks()`）：

```js
const MODULE_LINKS = {
  home: [['home', '资讯', '#/'], ['later', '稍后读', '#/later'], ['channels', '管理渠道', '#/channels']],
  library: [['library', '路线库', '#/library'], ['import', '导入文档', '#/import'], ['suggestions', '待确认', '#/suggestions'], ['biz', '落地与商机', '#/biz']],
  method: [['method', '学习方法', '#/method'], ['sessions', '学习记录', '#/sessions']],
};
```

- 是**普通链接行**（`<nav class="module-links">` + `<a>` + `aria-current="page"`），不是第二根 sticky 横条，
  也不用 `role="tab"` 冒充同页选项（测试里两条断言守住"不冒充"）。
- 首页不渲染这行（`page === 'home'` 直接返回空串）：首页的资讯内链（各方向资讯 chips）由首页模块自己渲染，
  避免同一个入口在一屏出现两次。

### 3.4 与侧栏/底部导航的关系

- 侧栏仍是「工作台 / 我的 / 搜索 / 公共区域（`cloud.supportsPublic()` 时）/ 方向列表 / 添加方向 / 设置」，
  没有新增一级项，也没删。
- 侧栏「工作台」的高亮从 `['home', ...DESK_PAGES].includes(page)` 改成 `DESK_CONTEXT[page] === 'home'`，
  这样 `#/later`、`#/channels` 这类资讯子页仍然正确点亮「工作台」。
- 底部导航 5 项未变。**唯一重叠**是「公共区域」在 `supportsPublic()` 为真时同时出现在侧栏和工具条：
  桌面侧栏是模块级导航、工具条是页内一级项，语义不同；这是设计 §B1 的既定取舍（用户明确要求公共区域留在五项里）。
- 手机顶部标题补齐 `public: '公共区域'`、`sessions: '学习记录'`，并把 `home` 从「工作台」改为「最新资讯」。

## 4 CSS（`shell.css`）

```css
.deskbar{display:flex;align-items:center;gap:4px;overflow-x:auto;scrollbar-width:none;margin:0 0 14px;padding:0 0 8px;
  border-bottom:1px solid var(--line);position:sticky;top:0;z-index:12;background:var(--paper);
  scroll-behavior:auto;overflow-anchor:none;overscroll-behavior-x:contain}
.deskbar a.dk{flex:none;display:inline-flex;align-items:center;justify-content:center;min-width:44px;min-height:44px;
  padding:0 9px;border-radius:999px;color:var(--muted);text-decoration:none;font:500 13.5px/1.65 var(--font);white-space:nowrap}
```

- 选择器用 `a.dk`（而不是 `.dk`）是为了拿到 0,1,2 的优先级，压过 `mobile.css:214` 里既有的
  `.deskbar .dk{min-height:36px}` —— 那个文件不在我的 in-scope 里，改用优先级解决，避免跨文件冲突。
- 只复用 `base.css` 既有变量（`--paper/--card/--muted/--line/--soft/--faint/--r-sm/--font/--font-head`），未新增 token。
- 手机断点新增：

```css
@media (max-width:820px){
  .deskbar .dk-t{display:none}
  .deskbar{gap:2px}
}
```

理由是实测：留着装饰性的「工作台」三字，五项自然宽仍是 499px、可视宽 390px，
横向溢出 109px —— 这正是 R19 的复现土壤。隐藏后 `sw=499 → 可见区首屏就能放下前四项`，
`centerTab` 在 390/375/360 三档都能做到零位移。`nav` 仍有 `aria-label="工作台工具"`，可访问名称不丢。

## 5 测试

### 5.1 新增 `tests/v35-deskbar.test.js`（20 条，全绿）

```
node --test tests/v35-deskbar.test.js
ℹ tests 20   ℹ pass 20   ℹ fail 0
```

分两层：

- **静态源码层**（10 条）：五项清单与顺序、五项 `href`、六项不在 `DESK_TABS`、
  `DESK_CONTEXT` 归属与自我映射、`#/sessions` 必须有新入口、其余五项都有链接落点、
  模块内链不冒充一级横条、首页不重复渲染内链。
- **几何/行为层**（10 条）：全部容纳不滚、已完整可见不滚、右侧被切只滚最小必要距离（精确断言 649 而非 814）、
  居中会推出邻项时退回最小必要、左缘被切向左补齐、不调用 `scrollIntoView`、`scroll-behavior:auto`、
  44×44、`clampScroll`/`centerBehavior` 契约、重渲染只恢复一次位置不二次居中。

`constFromMain()` 用括号配平从 `main.js` 原文抠出 `DESK_TABS`/`DESK_CONTEXT`/`MODULE_LINKS`/`MODULE_LABEL`
并在测试进程求值（与 `v34-gate.test.js` 同一手法），所以断言的是真实配置而不是复制品。

### 5.2 全量

```
node --test tests/*.test.js
ℹ tests 540   ℹ pass 537   ℹ fail 3
```

基线对照（同一命令跑在 `539b56b` 的干净 worktree `/tmp/lhbase`）：`520 pass / 0 fail`。
所以 3 条红是我这次行为变更导致的，逐条归因：

| 失败用例 | 断言 | 为什么必然红 | 归属 |
|---|---|---|---|
| `v33-mobile.test.js:391 R3 no saved position: first visit centers the current tab` | `calls.length === 1` 且 `deepEqual(calls[0], {block:'nearest',inline:'center',behavior:'smooth'})` | 这条断言正是把"首次进入用 smooth `scrollIntoView` 居中"这个**被用户投诉的行为**固化成了规格；现在改成直接赋 `scrollLeft`，且旧 DOM stub 的 nav 没有 `getBoundingClientRect`，`centerTab` 走 early-return | t6 |
| `v33-mobile.test.js:452 R3 clicking a tab centers it, and the target page centers its own current tab` | 点击后 `calls.length +1`、目标页恢复后**再**居中一次 | 同上，且"目标页第二次居中"就是要删掉的竞争 | t6 |
| `v33-mobile.test.js:539 wiring: main.js ... afterDeskBar after innerHTML` | `main.indexOf('afterDeskBar(page)') > main.indexOf("$('#view').innerHTML = html;")` | `afterDeskBar` 现在收的是 `deskPage` 不是 `page`，字面量搜索返回 `-1` | t6 |

`v33-mobile.test.js` 属于他人文件（任务书明确不可碰），留给 t6 迁移。
t6 任务书已写明"t2 改为 parent context 后该字面断言需更新为语义等价形式"。

## 6 浏览器实测（CDP，`config.json` 屏蔽绕过登录门禁，`?nostart=1`）

`python3 tools/check_layout.py` 未运行：本机 `import playwright` 报 `ModuleNotFoundError`，
`~/Library/Caches/ms-playwright` 下也没有可用 chromium。改用 captain 提供的零依赖 CDP 探针。

### 6.1 `/tmp/v35probe/accept.mjs mobile`（390×844）

```
PASS  R21-1  一级五项严格一致  ["最新资讯","笔记","公共区域","路线库","学习方法"]
FAIL  R20-1  首屏 news→public 在前  []                        ← exec-b / t3 范围
FAIL  R20-2  第一条资讯在首屏视口内  {"none":true}             ← exec-b / t3 范围
PASS  UX-1   手机无横向溢出  {"doc":390,"win":390}
PASS  R19-1  手机点击末项不产生整行位移  dxMax=0 leftBefore=0 leftAfter=0 navs=1
PASS  UX-2   一级 tab 命中 ≥44×44
PASS  R21-2#/later      移出项可达  稍后读
PASS  R21-2#/channels   移出项可达  资讯渠道
PASS  R21-2#/import     移出项可达  导入文档
PASS  R21-2#/suggestions 移出项可达 等你确认
PASS  R21-2#/biz        移出项可达  落地与商机
PASS  R21-2#/sessions   移出项可达  学习会话与反馈
PASS  ERR-1  手机 console error 0  []
===== 11/13 通过 =====
```

R20 两条不属于本任务（首页布局是 exec-b），预期红。

### 6.2 `/tmp/v35probe/accept.mjs desktop`（1280×900）

```
PASS  R21-D  桌面五项严格一致  ["最新资讯","笔记","公共区域","路线库","学习方法"]
FAIL  R20-D  桌面 news→public 在前  []                          ← exec-b / t3 范围
PASS  R19-D  桌面逐项点击零位移 ≤1px  worst=0px
PASS  UX-D   桌面无横向溢出  {"doc":1280,"win":1280}
PASS  ERR-D  桌面 console error 0  []
===== 4/5 通过 =====
```

### 6.3 模块内部入口逐页核对（`/tmp/v35probe/links.mjs`）

| 路由 | `.module-links` | 横条高亮 |
|---|---|---|
| `#/library` | 路线库(当前,44px) / 导入文档(#/import,44) / 待确认(#/suggestions,44) / 落地与商机(#/biz,44) | 路线库 |
| `#/method` | 学习方法(当前) / 学习记录(#/sessions) | 学习方法 |
| `#/import` | 同上 4 项，导入文档为当前项 | 路线库 |
| `#/notes`、`#/public`、`#/` | 空（无子页 / 首页留给 exec-b） | 各自正确 |

### 6.4 全路由巡检（`/tmp/v35probe/sweep.mjs`，16 条路由 × 双端）

390×844 与 1280×900 下遍历 `#/ #/notes #/public #/library #/method #/sessions #/later #/biz
#/suggestions #/import #/channels #/search #/me #/settings #/t/agent #/t/agent/news`：

- 16/16 无横向溢出（`scrollWidth <= innerWidth`）；
- 11 个工具条页面全部 `dk=5`（同一根五项横条），模块内链数 0/2/3/4 与预期一致；
- 唯一 console error 出现在 `#/t/agent/news`：`Uncaught (in promise)` at `src/ui/track.js:190`
  （`afterTrack` 里 `M.track(id).live` 为空）。**已用基线 worktree `/tmp/lhbase`（`539b56b`）复现，同样报错**，
  属既有缺陷、与本次改动无关，不在 in-scope。

## 7 未做 / 需下游接手

1. **首页布局（R20）**：`home.js` / `mobile.css` / `pages.css` 属 exec-b，本任务未动。
   `R20-1`/`R20-2`/`R20-D` 三条红全部在这一块。
2. **`mobile.css:247` 的 `.deskbar::after{width:calc(50% - 40px)}` 半屏 spacer**：设计 §A3 判定五项之后应移除
   （它会放大过滚），但该文件不在我的 in-scope，留给 exec-b / t6 一并处理；当前它在 390px 下未造成可见问题
   （`R19-1 dxMax=0` 已实测通过），但移除后横条末端空白会更自然。
3. **`v33-mobile.test.js` 三条旧规格断言**：见 §5.2，归 t6。
4. **`index.html` preload / `sw.js` 缓存号 / README / PRD 文案**：归 exec-c（t4）。
   注意 `README.md:11` 现在写的"点击项会自动居中"已与实现不符，需要改成"点击不会移动整行"。
