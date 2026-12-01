# t7｜发布后网页线上冒烟（D1 组）

- 执行时间：2026-12-01 14:37–15:00（Asia/Shanghai）
- 执行人：exec-b（attempt 1，attempt_id `db294f1f-226f-4814-8f8c-44e62d9149e6`）
- 依据：`docs/release/v3.2-runbook.md` 章节 0 + D1、`docs/release/v3.2-acceptance.md` D1 组
- 结论：**D1-001～D1-005 全部通过**，无 `[STOP]`。章节 P 连通性复查正常，无过期、欠费、未登录问题。

## 0. 前置标注

| 项 | 值 |
|---|---|
| 发布候选 SHA（t2/t6） | `2c006c3ab8d6a5c55aee08b2271b702806abfa3d` |
| t6 合并后 main | `d0bd2c11b15761afa2fd2c67feae2dd714a77659` |
| 冒烟执行时仓库 HEAD | `d0bd2c11b15761afa2fd2c67feae2dd714a77659`（main） |
| 本地 diff 基准裁定 | `1361d6a5ebc54cdbb4e3fbd55cb3c8dd8f6c43f3`（captain 裁定，替代原文 `56811f5`） |
| 工具 | curl 8.x、`gh`（已登录 pawsey0319）、Node v24.20.0、Chrome/158.0.8127.88 headless |

说明：`d0bd2c1` 相对候选仅新增 `docs/release/` 下报告文件，非 docs 改动计数 = 0（实测命令见 D1-005）。

---

## D1-001｜正式站

| 项 | 内容 |
|---|---|
| 命令 | `curl -fsS -o /dev/null -w '%{http_code}' https://pawsey0319.github.io/studying-roadmap/` |
| 实际值 | `http_code=200`，`curl_exit=0`；补充 `size=7895`、`time=0.490526s`、`url_effective=https://pawsey0319.github.io/studying-roadmap/` |
| 阈值 | 200 |
| 判定 | **通过** |

## D1-002｜新 boot 生效

| 项 | 内容 |
|---|---|
| 命令 | `curl -fsS https://pawsey0319.github.io/studying-roadmap/index.html \| grep -F 'boot=20261201v32'` |
| 实际值 | `grep -c` = **1**（grep 退出码 0）；命中原文 `src/main.js?boot=20261201v32` |
| 阈值 | 命中且响应来自 t6 Pages commit |
| 判定 | **通过** |

**「响应来自 t6 Pages commit」的取证**：将线上文件与候选提交 `2c006c3` 的 git blob 做 sha256 逐字节比对（`git show 2c006c3:<path> | shasum -a 256` vs 线上下载文件）：

| 文件 | 线上 sha256（前16） | 候选 blob（前16） | 结果 |
|---|---|---|---|
| `index.html` | `870f95b8c1fe9950` | `870f95b8c1fe9950` | MATCH |
| `sw.js` | `638652f4e99f2000` | `638652f4e99f2000` | MATCH |
| `src/main.js` | `2e27036c8aa4b734` | `2e27036c8aa4b734` | MATCH |
| `src/core/pc-client.js` | `94f3fc300e838f53` | `94f3fc300e838f53` | MATCH |
| `src/core/pc-tools.js` | `655a578ed5123d84` | `655a578ed5123d84` | MATCH |
| `src/ui/settings.js` | `299a7c6918fe55ba` | `299a7c6918fe55ba` | MATCH |
| `src/ui/agentui.js` | `c31badedf0576250` | `c31badedf0576250` | MATCH |

7/7 逐字节一致，含本次新增的两个 PC 模块文件，确认线上内容即候选提交内容。

**版本串补充核对**：线上 `sw.js:3` = `const VER = 'lh-v3-17';`（候选值，v3.1.1 为 `lh-v3-16`）。

## D1-003｜正式 UI（无头 Chrome 1280/390 重跑 W 页面清单）

| 项 | 内容 |
|---|---|
| 命令 | 无头 Chrome（`--headless=new`，CDP `127.0.0.1:9411`）驱动 15 条路由 × 桌面/手机双视口 |
| 阈值 | console error=0，scrollWidth≤viewport，设置可见、PC 卡默认未连接、手机设置默认折叠 |
| 判定 | **通过** |

**环境隔离（captain 硬要求，逐条实测）**：9411 启动前 `lsof` 无监听 → 启动后日志仅有 `DevTools listening on ws://127.0.0.1:9411/...`、**无 `bind() failed`** → listener PID=23046，`ps` 命令行含 `--user-data-dir=/tmp/lh-t7-chrome --remote-debugging-port=9411`。三项一致，确认操作的是自己的浏览器实例（此前 t10 因 Chrome 端口冲突静默改绑 `[::1]` 导致误连他人实例，本次已按三连校验排除）。

### 桌面 1280×900（15 条路由）

| 路由 | scrollWidth | innerWidth | console error | 404/空态 | bootError | activeElement |
|---|---|---|---|---|---|---|
| `#/` 首页 | 1280 | 1280 | 0 | 否 | 无 | BODY |
| `#/library` 路线库 | 1280 | 1280 | 0 | 否 | 无 | BODY |
| `#/r/llm.r01` 路线详情 | 1280 | 1280 | 0 | 否 | 无 | BODY |
| `#/search?q=agent` 搜索 | 1280 | 1280 | 0 | 否 | 无 | BODY |
| `#/settings` 设置 | 1280 | 1280 | 0 | 否 | 无 | BODY |
| `#/notes` 笔记 | 1280 | 1280 | 0 | 否 | 无 | BODY |
| `#/me` 我的 | 1280 | 1280 | 0 | 否 | 无 | BODY |
| `#/public` 公共区域 | 1280 | 1280 | 0 | 否（未登录态） | 无 | BODY |
| `#/channels` 资讯渠道 | 1280 | 1280 | 0 | 否 | 无 | BODY |
| `#/import` 导入文档 | 1280 | 1280 | 0 | 否 | 无 | BODY |
| `#/sessions` 学习会话 | 1280 | 1280 | 0 | 否 | 无 | BODY |
| `#/suggestions` 等确认 | 1280 | 1280 | 0 | 否 | 无 | BODY |
| `#/biz` 落地与商机 | 1280 | 1280 | 0 | 否 | 无 | BODY |
| `#/later` 稍后读 | 1280 | 1280 | 0 | 否 | 无 | BODY |
| `#/method` 学习方法 | 1280 | 1280 | 0 | 否 | 无 | BODY |

汇总：`consoleErrors=0`、`overflowPages=[]`、`notFoundPages=[]`、`bootErrorPages=[]`。

### 手机 390×844（同 15 条路由）

逐页 `scrollWidth = 390 = innerWidth`、`consoleErrorCount = 0`、`notFound=false`、`bootError=null`、`activeElement=BODY`。汇总同为 `consoleErrors=0`、`overflowPages=[]`、`notFoundPages=[]`、`bootErrorPages=[]`。

### 设置可见 + 手机默认折叠

| 判据 | 桌面 1280 | 手机 390 | 阈值 | 结果 |
|---|---|---|---|---|
| `details.set` 数量 | 8 | 8 | 设置可见 | 通过 |
| 展开状态 | `[true×8]` | `[false×8]` | 手机默认折叠 | 通过 |
| 卡片高度 `detailsH` | 549/424/1606/240/409/541/360/290 | `[58×8]`（仅 summary 高） | — | 手机确为折叠态 |
| 文档 scrollHeight | 3283（全展开） | 844（一屏未展开） | — | 佐证折叠 |

### PC 工具卡默认未连接（不显示已连接、不假成功）

| 判据（桌面 1280 / 手机 390） | 桌面实测 | 手机实测 | 期望 | 结果 |
|---|---|---|---|---|
| 卡片存在 `[data-act="pc-save"]` | true | true | 存在 | 通过 |
| `#pcPanel.hidden` | **true** | **true** | 默认隐藏 | 通过 |
| `#pcStatus` 文本 | 空串 | 空串 | 无连接状态 | 通过 |
| 卡片内出现「已连接」 | **false** | **false** | 不得显示 | 通过 |
| 控件齐全 | 8 个 `pc-*` 按钮 + `#pcUrl/#pcToken/#pcOrigin` | 同左 | 可见可操作 | 通过 |
| 空输入点「保存并检查」后 `#pcMsg` | `只接受本机 PC 服务连接预设`（class `small err`） | 同左 | 报错而非成功 | 通过 |
| 点击后 `#pcPanel` 仍 hidden / 仍无「已连接」 | true / false | true / false | 无假成功 | 通过 |

说明：线上 `settings.js` 全文中**不存在**字面「未连接」文案；「不可用」仅出现 1 处，原文为媒体预设的报错 `预设不可用`（`toast(err.message || '预设不可用')`），与 PC 工具卡无关。因此按**等价语义**判定：PC 卡默认 `#pcPanel` 隐藏、`#pcStatus` 为空、无「已连接」文案，且空输入时返回错误提示而非成功态 —— 满足 acceptance「PC 卡默认未连接」的意图。此判定方式与 t10 一致。

### 搜索框加载不自动聚焦

- 手机 `#/search?q=agent`：`input[name=q].readOnly = true`，`activeElement = BODY`。
- 专项采样 14 次（每 200ms，覆盖 400ms 引导弹窗窗口）：`isSearch` 全部 **false**；引导弹窗打开时焦点在 `BUTTON`（引导按钮），从未落到搜索框。`searchFocusedAtAnyPoint = false`。

### 学习 Agent 抽屉（本次新增 PC/只读接入入口）

| 视口 | 点击 `[data-act="agent-open"]` | `#dw.hidden` | 抽屉 scrollWidth | 文档 scrollWidth | console error |
|---|---|---|---|---|---|
| 桌面 1280×900 | 打开成功 | false | 439（<1280） | 1280 | 0 |
| 手机 390×844 | 打开成功 | false | 372（<390） | 390 | 0 |

抽屉内文含未登录提示「平台模型需要先登录：设置 → 账号与云端同步」及「咨询手机正在阅读的页面」等真实内容，交互控件存在。

### 方向树页（真实数据，非空态）

通过路线库「＋ 新建空白路线」创建真实方向后访问 `#/t/<id>/tree`：

| 视口 | 生成 track id | scrollWidth | innerWidth | console error | bootError | h1 |
|---|---|---|---|---|---|---|
| 桌面 | `umx4cfr4syo` | 1280 | 1280 | 0 | 无 | D1冒烟路线 |
| 手机 | `umx4cfxrbb7` | 390 | 390 | 0 | 无 | D1冒烟路线 |

### 已知既有缺陷（非本次引入，不阻塞发布）

深链到**不存在的方向** `#/t/__nope__/tree` 时，页面显示「没有这个方向。回到首页」，但抛出 `TypeError: Cannot read properties of undefined (reading 'id')`，位置 `src/ui/tree.js:126:82`（`export function afterTree(t) { LAST = { root: null, pos: new Map() }; drawTree(t.id); }`），console error 计数 2。

判定为**既有缺陷**：`git diff 1361d6a..2c006c3 -- src/ui/tree.js src/ui/track.js` 与 `git diff 56811f5..2c006c3 --` 均为**空输出**，即两文件自 v3.1.1 起未被改动。不影响正常路径（真实方向树页 0 error），不阻塞发布，建议后续版本修复。

## D1-004｜lh-ai CORS

| 项 | 内容 |
|---|---|
| 命令 | `curl -sS -i -X OPTIONS <lh-ai> -H 'Origin: https://pawsey0319.github.io' -H 'Access-Control-Request-Method: POST' -H 'Access-Control-Request-Headers: authorization,content-type'` |
| 实际值 | `HTTP/1.1 204 No Content`；`access-control-allow-origin: https://pawsey0319.github.io`（**精确匹配，非 `*`**）；`access-control-allow-methods: GET, POST, OPTIONS`；`access-control-allow-headers: authorization, content-type, x-user-token, x-device-id`；`access-control-max-age: 600`；`vary: Origin,Accept-Encoding` |
| 阈值 | OPTIONS 204 且 allow-origin 精确匹配 |
| 判定 | **通过** |

## D1-005｜候选/部署证据

| 项 | 内容 |
|---|---|
| 命令 | `gh run list --workflow pages.yml --limit 1 --json conclusion,headSha` |
| 实际值 | `[{"conclusion":"success","databaseId":46591090338,"event":"push","headSha":"d0bd2c11b15761afa2fd2c67feae2dd714a77659"}]` |
| 阈值 | success 且 headSha 为 t6 合并 SHA |
| 判定 | **通过**（按 captain 裁定的 `--limit 5` + `event=="push"` 口径判定，见下） |

**`--limit 5` 全量（按 captain 裁定交叉确认）**：

| run | 时间(UTC) | event | headSha | conclusion |
|---|---|---|---|---|
| #75 `46591090338` | 06:31:19 | push | `d0bd2c1`（补全实测值，docs） | success |
| #74 `46589996082` | 06:23:01 | push | `a9c8377`（汇总验收报告，docs） | success |
| #73 `46588850524` | 06:14:02 | push | `0c001ee`（证据 v3.2，docs） | success |
| **#72 `46587908517`** | **06:06:32** | **push** | **`2c006c3`（t6 合并 SHA，候选）** | **success** |
| #71 `46391027607` | 2026-11-30 09:29:39 | workflow_dispatch | `1361d6a` | success |

**判定说明**：
1. **候选 SHA 精确匹配的部署 run 存在**：#72，`conclusion=success`、`headSha=2c006c3ab8d6a5c55aee08b2271b702806abfa3d`（= t2/t6 合并 SHA），`updatedAt=06:08:11Z` 部署完成。
2. 最新 run #75 的 `headSha=d0bd2c1` **不是失败**，亦非 cron run（`event=push`）。它相对候选只新增 docs 报告，实测：`git diff --name-only 2c006c3 d0bd2c1` 输出 12 个文件**全部在 `docs/` 下**，`grep -vc '^docs/'` = **0**。结合 D1-002 的 7 文件 blob 逐字节比对，站点内容与 #72 等价。
3. 无 cron（`schedule`）run 混入本次比对；`--limit 1` 与 `--limit 5` 结论一致。

---

## 章节 P 连通性复查（任务要求）

| 编号 | 项 | 实际值 | 阈值/期望 | 判定 |
|---|---|---|---|---|
| P-1 | `gh auth status` | exit=0，已登录 `pawsey0319`（keyring），scopes `delete_repo, gist, read:org, repo, workflow` | 已登录 | 正常 |
| P-3/P-4 | lh-ai 无凭证 `GET` | `http_code=401`，body `{"error":"平台模型需要先登录：设置 → 账号与云端同步"}` | 业务层 401（非 5xx / FUNCTION_NOT_FOUND） | 正常 |
| P-6 | lh-ai `POST`（平台模型链路，无凭证） | `http_code=401`，同上游业务层拦截 | 同上 | 正常 |
| P-5 | Pages 站 | `200` + CORS 预检 `204` 精确 Origin | 见 D1-001/D1-004 | 正常 |

**结论**：CloudBase 环境未停用、未欠费（OPTIONS 返回 204 且 `server: tcbgw`、`x-cloudbase-upstream-status-code: 204`）；lh-ai 函数 Active（返回业务层鉴权 JSON 而非 404/5xx）；账户已登录且 token 有效。**无需用户登录或续费**。

> 关于「平台模型需要先登录」：这是产品预期的未登录态提示，非故障。本机无用户登录凭据属正常（验收全程未登录、未付费）。

---

## 清理

| 步骤 | 命令 | 实际值 |
|---|---|---|
| 关闭 Chrome | `kill 23046`（我启动的 `/tmp/lh-t7-chrome`，`:9411`） | 进程退出 |
| 端口不可连 | `lsof -nP -iTCP:9411 -sTCP:LISTEN` / `curl --max-time 2 http://127.0.0.1:9411/json/version` | 无监听 / `curl_exit=7` |
| profile 核对后删除 | `realpath /tmp/lh-t7-chrome` → `rm -rf` | `/private/tmp/lh-t7-chrome` → 已删除，`test -e` 为假 |
| 未触碰他人资源 | 用户 Chrome PID 833、DSH 主进程 1109/1198/1033 | 均存活未动 |

`/tmp/lh-t7/` 仅保留本次驱动脚本与实测 JSON 证据（不进 git），未新增任何仓库外持久文件。

---

## 汇总

| 编号 | 阈值 | 实际值 | 判定 |
|---|---|---|---|
| D1-001 | http 200 | 200（exit=0） | 通过 |
| D1-002 | boot 命中 + 来自 t6 commit | `boot=20261201v32` 命中 1 次；7/7 文件与候选 blob 逐字节一致 | 通过 |
| D1-003 | console error=0、scrollWidth≤viewport、设置可见、PC 卡默认未连接、手机设置默认折叠 | 双视口 15×2 路由 error=0、无横向溢出；设置 8 分区可见；手机 8/8 折叠；PC 卡 `#pcPanel` hidden、无「已连接」、空输入报错非成功 | 通过 |
| D1-004 | OPTIONS 204 + Origin 精确 | 204 + `https://pawsey0319.github.io` 精确 | 通过 |
| D1-005 | success 且 headSha=t6 合并 SHA | #72 success headSha=`2c006c3` 精确匹配；#75 为 docs-only push，非 docs 计数 0 | 通过 |
| P 复查 | 未过期/未欠费/已登录 | 6 项全正常 | 通过 |

**总体判定：t7（D1 组）通过。** 未发现过期、欠费、未登录阻塞项。已知既有缺陷（`tree.js:126` 深链空态 TypeError）单列，非本次引入，不阻塞发布，建议后续修复。
