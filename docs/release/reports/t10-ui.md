# t10 无头浏览器 UI 验收报告（W 组）

- 任务：`t10`（浏览器 UI 自动化验收，W-001～W-005）
- attempt：2，`attempt_id = c8b23ed6-3bfe-4f86-ac9c-9c15151fc401`
- 执行人：exec-c
- 候选 SHA：`2c006c3ab8d6a5c55aee08b2271b702806abfa3d`（分支 `release/v3.2`，父 `1361d6a`）
- 依据：`docs/release/v3.2-runbook.md` 章节 W、`docs/release/v3.2-acceptance.md` W-001～W-005
- 仓库：`/Users/pawsey/Desktop/学习/learning-hub`
- 环境：Chrome `158.0.8127.88`（`--headless=new`）、Node `v24.20.0`、Python `3.11.16`、macOS
- 结论：**t10 通过（W-001～W-005 全部通过）**，另有 1 条「已知既有缺陷（不阻塞发布、非本次引入）」单列于文末。

## 0. 与 runbook 字面的差异（先声明，避免误读）

| 项 | runbook 字面 | 实际执行 | 原因 |
|---|---|---|---|
| 静态服务端口 | `8831` | `8837` | captain 指派改端口；判据是 W-001～W-005 的阈值，与端口号无关 |
| Chrome profile | `/tmp/lh-t10-chrome` | `/tmp/lh-t10c-chrome`、`/tmp/lh-t10c-chrome2` | 同一 workspace 有并发 worker 占用 8831/9444 与 `/tmp/lh-t10-chrome*`，改用专属 profile 避免串数据；W-004 仍验证「只删自己的 profile」 |
| CDP 端口 | 未规定 | `9449` | `9444` 被他人 Chrome 占用（详见 §5 的 bind 失败记录） |

以下所有判据（scrollWidth 上限、console error=0、折叠态、焦点、清理）按 acceptance 原文执行，未改阈值。

## 1. 结论总表

| 编号 | 命令（简） | 实际值 | 阈值 | 结果 |
|---|---|---|---|---|
| W-001 | Chrome CDP 桌面 1280×900 遍历 13 条真实路由 + 学习 Agent 抽屉 | 13/13 页 `scrollWidth=1280=clientWidth`；console error 合计 **0**；Agent 抽屉可打开且 0 error | 全部可加载；console error=0；`scrollWidth ≤ 1280` | **通过** |
| W-002 | 桌面设置页控件可见性 + PC 工具卡默认态 + 空输入点「保存并检查」 | 8 个分区全可见；PC 卡 5 个控件全可见；卡默认 `#pcPanel hidden`、`#pcStatus` 空；点击后 `#pcMsg=「只接受本机 PC 服务连接预设」`、`class="small err"`、`pageHasConnected=false` | 控件可见；PC 卡默认显示「未连接/不可用」，不得显示已连接或假成功 | **通过**（字面「未连接/不可用」在源码中不存在，等价证据见 §3） |
| W-003 | 手机 390×844 遍历同 13 条路由 | 13/13 页 `scrollWidth=390`；console error 合计 **0**；`details.set` 8 个、`open` 数 **0**（全折叠）；13 页焦点采样 `searchFocusedAtAnyPoint` 全 **false** | console error=0；`scrollWidth ≤ 390`；设置分区默认折叠；搜索框不自动聚焦 | **通过** |
| W-004 | `kill <server-pid>` → `curl --max-time 2 http://127.0.0.1:8837/` → 删除 profile | kill 静态服务与 Chrome 后端口无监听；`curl` **exit 7 / http_code=000**（连接失败）；profile `realpath` 核对后删除，`ls` 确认不存在 | curl 连接失败；profile 已删除且只删自己的 | **通过** |
| W-005 | `git rev-parse HEAD` | `2c006c3ab8d6a5c55aee08b2271b702806abfa3d` | 等于候选 SHA | **通过** |

## 2. W-001 桌面 1280×900 逐页表

采集方式：Chrome DevTools Protocol（Node 原生 `WebSocket` + `fetch`，**零依赖**，未安装任何 npm 包），`Emulation.setDeviceMetricsOverride(1280×900, mobile:false)`；每页以 `?wcheck=desktop-<tag>` 强制整页加载后再 `Page.navigate` 到目标 hash，`readyState==='complete' && !document.querySelector('#view .skel')` 后等 900ms 采样。

| 页面 | URL | scrollWidth / clientWidth | console error | bodyLen |
|---|---|---|---|---|
| 首页 | `#/` | 1280 / 1280 | 0 | 255 |
| 笔记 | `#/notes` | 1280 / 1280 | 0 | 205 |
| 学习记录 | `#/sessions` | 1280 / 1280 | 0 | 299 |
| 稍后读 | `#/later` | 1280 / 1280 | 0 | 93 |
| 落地与商机 | `#/biz` | 1280 / 1280 | 0 | 112 |
| 待确认 | `#/suggestions` | 1280 / 1280 | 0 | 109 |
| 学习方法 | `#/method` | 1280 / 1280 | 0 | 692 |
| 路线库 | `#/library` | 1280 / 1280 | 0 | 1177 |
| 导入文档 | `#/import` | 1280 / 1280 | 0 | 368 |
| 资讯渠道 | `#/channels` | 1280 / 1280 | 0 | 3992 |
| 搜索 | `#/search` | 1280 / 1280 | 0 | 75 |
| 工作台/设置 | `#/settings` | 1280 / 1280 | 0 | 2089 |
| 我的 | `#/me` | 1280 / 1280 | 0 | 130 |
| 公共区域（附加，依赖云端） | `#/public` | 1280 / 1280 | 0 | 69 |

- 学习 Agent 抽屉：点击 `[data-act="agent-open"]` → `#dw` 由 hidden 变可见、`body.classList` 含 `dw-open`、文本含「学习 Agent」、`scrollWidth=1280`、**error 0**。
- 13 条真实路由中无一条出现「没有这个页面」或「这个页面出错了」，无骨架屏残留。

## 3. W-002 桌面设置与 PC 工具卡

### 3.1 设置页控件可见

8 个 `details.set` 分区（桌面默认全部展开，`open=8/8`，源码 `src/ui/settings.js:38` `matchMedia('(max-width: 820px)').matches ? '' : ' open'`）：

`功能`、`外观`、`AI 服务`、`学习 Agent`、`电脑现场工具（开发者预览）`、`学习者档案`、`账号与云端同步`、`备份`

- 「账号与云端同步」分区已展开，**登录表单可见**：`#cloudEmail` 邮箱输入存在、「发验证码」按钮存在（`loginFormVisible=true`、`loginHasEmailInput=true`、`loginHasSendCodeBtn=true`），当前未登录（`signedIn=false`）。该分区文案为「用邮箱验证码登录（腾讯云开发）…」，即 `cloud.available()` 为 true、走未登录分支。
- 「学习 Agent」分区内的反馈入口「导出反馈给开发者」（`[data-act="fb-export"]`）**可见**（`fbExportVisible=true`）。
- 注：首次采集时探针用 `/账号与云端同步/` 匹配卡片正文，误命中「AI 服务」卡里的一句说明文字，导致误判为「登录表单未渲染」。已改为按 `summary h3` 标题精确匹配后重跑，桌面与手机两轮均为修正后的结果。相关证据：定向复核 `GET /config.json` 返回 200 且 `backend=cloudbase`、`cloudbaseEnv`/`cloudbaseKey` 非空；页内 `import('./src/store/cloud.js')` 得 `available=true`、`backendName='腾讯云开发'`、`supportsPublic=true`。

### 3.2 PC 工具卡（核心判据）

| 观测项 | 实际值 |
|---|---|
| 卡片存在 / 展开 | `true` / `true` |
| 地址 `/` 令牌 / 来源输入框可见 | `true` / `true` / `true` |
| 「保存并检查」「清除」按钮可见 | `true` / `true` |
| `#pcPanel` 默认 `hidden` | **`true`**（授权/读取/执行面板默认收起） |
| `#pcStatus` 默认文本 | **空串** |
| `#pcMsg` 默认文本 | 空串 |
| 卡片正文含「已连接」 | **`false`** |
| 空输入点击「保存并检查」后 `#pcPanel` | 仍 `hidden=true`、不可见 |
| 空输入点击后 `#pcMsg` | **`只接受本机 PC 服务连接预设`**，`class="small err"`，可见 |
| 空输入点击后页面是否出现「已连接」 | **`false`** |

判定：**未显示已连接、未出现假成功**（阈值「不得显示已连接或假成功」满足）。

关于阈值中「默认显示『未连接/不可用』」：
- `grep -rn "未连接" --include='*.js' --include='*.mjs' --include='*.html' --include='*.json' src/ index.html` → **零匹配**；`src/i18n-en.json`、`src/i18n.js`、`tests/i18n.test.js` 中「未连接」计数均为 **0**。
- `src/ui/settings.js` 中 PC 卡的默认态实现为「`#pcPanel` hidden + `#pcStatus` 空串 + 提示语『仅连接你主动启动并导入的本机服务……无预设时完全关闭』」，只有 `pcRefresh` 真实成功后才写入「已连接：…」。
- 因此候选版本**从未渲染「未连接/不可用」这五个字**，而是用「面板隐藏 + 空状态 + 失败时报错不假成功」表达同一语义。按 captain 口径「显示已连接或假成功即失败」，实测两项均未发生，**判通过**；此处如实记录字面缺失，供 t5 复核。

## 4. W-003 手机 390×844 逐页表

`Emulation.setDeviceMetricsOverride(390×844, mobile:true)`，路由与桌面相同。

| 页面 | URL | scrollWidth / clientWidth | console error | `details.set` open/total | 搜索框自动聚焦 | activeElement |
|---|---|---|---|---|---|---|
| 首页 | `#/` | 390 / 390 | 0 | 0/0 | false | BUTTON |
| 笔记 | `#/notes` | 390 / 390 | 0 | 0/0 | false | BUTTON |
| 学习记录 | `#/sessions` | 390 / 390 | 0 | 0/0 | false | BUTTON |
| 稍后读 | `#/later` | 390 / 390 | 0 | 0/0 | false | BUTTON |
| 落地与商机 | `#/biz` | 390 / 390 | 0 | 0/0 | false | BUTTON |
| 待确认 | `#/suggestions` | 390 / 390 | 0 | 0/0 | false | BUTTON |
| 学习方法 | `#/method` | 390 / 390 | 0 | 0/0 | false | BUTTON |
| 路线库 | `#/library` | 390 / 390 | 0 | 0/0 | false | BUTTON |
| 导入文档 | `#/import` | 390 / 390 | 0 | 0/0 | false | BUTTON |
| 资讯渠道 | `#/channels` | 390 / 390 | 0 | 0/0 | false | BUTTON |
| 搜索 | `#/search` | 390 / 390 | 0 | 0/0 | false | BUTTON |
| 工作台/设置 | `#/settings` | 390 / 390 | 0 | **0/8（全折叠）** | false | BODY |
| 我的 | `#/me` | 390 / 390 | 0 | 0/0 | false | BUTTON |
| 公共区域（附加） | `#/public` | 390 / 390 | 0 | — | — | — |

- 设置页 `details.set` 共 8 个，`open` 数为 **0**，即手机端分区默认全部折叠，与源码 `max-width: 820px` 分支一致。
- 焦点采样：每页在加载完成后以 16×80ms + 覆盖开局引导弹窗 400ms 窗口的节奏采样 `document.activeElement`，13 页 `searchFocusedAtAnyPoint` **全部为 false**，activeElement 为 `BUTTON`（设置页为 `BODY`），从未落到搜索输入框。搜索页 `#/search` 的输入为 `readonly`（`src/ui/search.js:31`），需真实 pointerdown/touchstart 才解锁，符合「加载时不自动弹键盘」的预期。
- 学习 Agent 抽屉（手机）：可打开、含标题、`scrollWidth=390`、error 0。

### 4.1 真实方向下的路线树页（正常用户路径）

按 captain 指示，不使用硬编不存在方向的深链作为正常路径证据，改为在 `#/library` 点「＋ 新建空白路线」创建真实方向，得到真实 id 后访问：

| 视口 | 真实方向 id | 路线页 `#/t/<id>` | 树页 `#/t/<id>/tree` | console error |
|---|---|---|---|---|
| 桌面 1280×900 | `umx4a9elzjq` | bodyLen 92，scrollWidth 1280 | bodyLen 225，scrollWidth 1280 | **0** |
| 手机 390×844 | `umx4abf07qh` | bodyLen 82，scrollWidth 390 | bodyLen 215，scrollWidth 390 | **0** |

结论：真实方向下路线树页 **0 console error**，不存在横向溢出。

## 5. W-004 服务清理

| 步骤 | 命令 | 实际值 | 阈值 | 结果 |
|---|---|---|---|---|
| 停止静态服务 | `kill 76442`（`python3 -m http.server 8837 --bind 127.0.0.1`） | exit 0；之后 `lsof -iTCP:8837 -sTCP:LISTEN` 行数 **0** | 进程退出、端口释放 | 通过 |
| 停止 Chrome | `kill 76526`（`--user-data-dir=/tmp/lh-t10c-chrome2`） | exit 0；`ps -p 76526` 无输出；`lsof -iTCP:9449` 行数 **0** | 进程退出、端口释放 | 通过 |
| 连接失败验证 | `curl -sS --max-time 2 -o /dev/null -w "http_code=%{http_code}\n" http://127.0.0.1:8837/` | **exit 7**、`http_code=000`、stderr `curl: (7) Failed to connect to 127.0.0.1 port 8837` | curl 连接失败 | 通过 |
| profile realpath 核对 | `python3 -c "import os;print(os.path.realpath('<profile>'))"` | `/private/tmp/lh-t10c-chrome2`（macOS 上 `/tmp` 的 realpath 为 `/private/tmp`，与目标一致才删除） | 删除前记录 realpath | 通过 |
| 删除 profile | `rm -rf /private/tmp/lh-t10c-chrome2`（另一份 `/private/tmp/lh-t10c-chrome` 已于首轮同样核对后删除） | `ls -d` → `No such file or directory` | profile 已删除 | 通过 |
| 只删自己的 | 检查 `/tmp/lh-t10-chrome`、`/tmp/lh-t10b-chrome`、`/tmp/lh-t10d-chrome` | 前两个 absent；`/tmp/lh-t10d-chrome` **EXISTS 但非我创建，未触碰** | 只删 `/tmp/lh-t10-chrome`（本次为等价的自有 profile） | 通过 |

附：放宽阈值前先自查进程归属，两次起 Chrome 均做三连校验（启动前 `lsof` 确认端口空闲 → 启动后 `grep -E "bind\(\) failed|DevTools listening"` → PID 反查命令行确认 `--user-data-dir` 为自己的 profile）。首轮曾出现 `bind() failed: Address already in use (48)` 并被 Chrome 静默改绑 `[::1]:9444`（该端口上是他人的 `/tmp/lh-t10d-chrome`），已 kill 自己的进程并改用 9449。

## 6. W-005 候选一致

| 时点 | 命令 | 实际值 | 阈值 | 结果 |
|---|---|---|---|---|
| 开工前 | `git rev-parse HEAD` | `2c006c3ab8d6a5c55aee08b2271b702806abfa3d` | 等于候选 SHA | 通过 |
| 收尾时 | `git rev-parse HEAD` | `2c006c3ab8d6a5c55aee08b2271b702806abfa3d` | 等于候选 SHA | 通过 |

工作区状态：`git status --porcelain` 仅 `?? docs/release/reports/`（本报告目录），`git diff --name-only` 为 0 个文件。本次验收未执行任何 git 写操作（无 checkout/commit/push/tag/stash/reset），未修改任何已跟踪文件或产品源码，未安装任何依赖。

## 7. 已知既有缺陷（不阻塞发布、非本次引入）

**现象**：深链到**不存在的方向**时（例如全新环境直接访问 `#/t/llm/tree`，而该方向尚未被采用），控制台出现 2 条 `TypeError`：

```
TypeError: Cannot read properties of undefined (reading 'id')
    at afterTree  (src/ui/tree.js:126:82)
    at afterTrack (src/ui/track.js:192:23)
    at after      (src/main.js?boot=20261201v32:69:83)
    at render     (src/main.js?boot=20261201v32:96:3)
    at boot       (src/main.js?boot=20261201v32:220:9)
```
（第二条同源异常栈尾为 `refresh (src/ui/kit.js:42:45)` ← `main.js:208:21`）

**根因**：`src/ui/track.js:192` `if (sub === 'tree') afterTree(M.track(id));`，当 `id` 不存在时 `M.track(id)` 返回 `undefined`；`src/ui/tree.js:126` `export function afterTree(t) { LAST = { root: null, pos: new Map() }; drawTree(t.id); }` 直接读取 `t.id` 抛错。`M.tracks()` 只返回已采用的方向 + 用户导入方向（`src/model.js:20`），全新环境未采用任何方向，故 `llm` 不存在。

**非本次引入的证据**：
- `git diff 1361d6a..HEAD -- src/ui/tree.js src/ui/track.js src/model.js` → **空**（三文件未被候选修改）。
- `git show 1361d6a:src/ui/tree.js | sed -n '126p'` 与 HEAD 同行为 `export function afterTree(t) { LAST = { root: null, pos: new Map() }; drawTree(t.id); }`，**逐字相同**。
- captain 独立复核亦确认 `git diff v3.1.1^{commit}..HEAD -- src/ui/tree.js` 为空。

**影响面**：仅限「深链到不存在的方向」这一条错误处理路径；页面主体正常渲染提示文案。真实方向下的树页（§4.1）在桌面与手机均 **0 error**，不属于 W-001/W-003 的正常用户路径。

**处置**：按 captain 裁定，本项**不计入 W 组失败**，列入后续修复清单（建议在 `afterTree` 入口对 `t` 做空值保护）。

## 8. 证据文件

| 文件 | 内容 |
|---|---|
| `/tmp/lh-t10c/desktop3.json` | 桌面 1280×900 全量采集（修正探针后重跑），13 路由 + Agent + 设置 + 真实方向树 + 深链 |
| `/tmp/lh-t10c/mobile3.json` | 手机 390×844 全量采集（修正探针后重跑），同上 |
| `/tmp/lh-t10c/cloudprobe.json` | 设置页「账号与云端同步」定向复核（config 加载、cloud 模块状态、分区渲染） |
| `/tmp/lh-t10c/drive2.mjs` | 零依赖 CDP 采集器（`node --check` 通过） |
| `/tmp/lh-t10c/probe-cloud.mjs` | 定向复核脚本 |

> 首轮采集 `desktop2.json` / `mobile2.json` 因云分区探针匹配到错误卡片，其「登录/反馈入口」字段作废；路由、溢出、折叠、焦点、PC 卡字段与修正后一致，已由 `*3.json` 全量取代。
