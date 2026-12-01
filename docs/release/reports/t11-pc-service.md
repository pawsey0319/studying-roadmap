# t11 · PC 受控服务安全边界验收（S 组）

- 任务：t11；执行人：exec-d；attempt 1
- 执行时间：2026-12-01 13:10–13:14（Asia/Shanghai）= 2026-12-01T05:10–05:14Z
- 环境：macOS 26.6.2、Node v24.20.0、服务 `tools/pc-agent-service.mjs`（243 行 / 15081 字节）
- 依据：`docs/release/v3.2-runbook.md` 章 0 与 S 组、`docs/release/v3.2-acceptance.md` S 组
- 结论：**S 组 8 项全部通过**，无 `[STOP]`

## 0 执行方式与环境隔离

| 项 | 内容 |
|---|---|
| 服务根目录 | `/private/tmp/lh-t11/project`（真实临时项目，非仓库目录） |
| 端口 | `127.0.0.1:58582`（由 `LH_PC_PORT=0` 随机分配，未占用 t10 的 8831） |
| 服务 PID | 33383（`nohup node tools/pc-agent-service.mjs &`） |
| 连接文件 | `LH_PC_CONNECTION=/private/tmp/lh-t11/pc-connection.json`（mode 600），**未写入 `~/.config/learning-hub/`** |
| 凭据 | 临时随机 token，长度 48（hex），仅存 `LH_PC_TOKEN` 环境变量与 600 权限文件；报告不记录值 |
| 目录权限 | `umask 077; mkdir -p /tmp/lh-t11` → `/tmp/lh-t11` mode=700、`project` mode=700 |
| 测试输入 | 均位于 `/tmp/lh-t11`，未触及仓库、未改 git 状态 |

启动命令（token 由 600 权限文件读入，命令行不回显）：

```bash
cd /Users/pawsey/Desktop/学习/learning-hub
umask 077
LH_PC_ROOT=/private/tmp/lh-t11/project \
LH_PC_TOKEN="$(cat /private/tmp/lh-t11/token)" \
LH_PC_ORIGIN=http://localhost:8000 \
LH_PC_PORT=0 \
LH_PC_CONNECTION=/private/tmp/lh-t11/pc-connection.json \
nohup node tools/pc-agent-service.mjs > /private/tmp/lh-t11/stdout.log 2> /private/tmp/lh-t11/stderr.log &
```

启动 stdout（唯一一行，不含 token）：

```json
{"schema":"lh-pc-service/1","url":"http://127.0.0.1:58582","origin":"http://localhost:8000","root":"/private/tmp/lh-t11/project","connectionFile":"/private/tmp/lh-t11/pc-connection.json"}
```

夹具项目（`/private/tmp/lh-t11/project`）：`README.txt`（内容 `lh-t11 fixture file`）、`docs/inner.txt`、【`link-to-hosts` → `/etc/hosts`（根外系统路径）】、【`parent-link` → `../..`（根外目录）】。两个 symlink 专用于 S-004，夹具本身不含任何外部文件内容。

验证方式为两层：
1. **仓库既有测试套件**：`node --test tests/pc-service.test.js tests/pc-tools.test.js`；
2. **真实 HTTP 探针**：对上面启动的真实服务发起 37 次请求（探针脚本仅存于 `/tmp/lh-t11/probe.mjs`，随目录删除）。

> 说明（captain 批准项）：runbook 首选的 `node --test tests/*pc* tests/*tool*` 会让 `pc-tools.test.js` 被两个 glob 各命中一次而重复执行；本次改为显式列出两个文件，覆盖范围相同且不重复计数。

## 1 验收结果汇总

| 编号 | 命令 | 实际值/输出摘要 | 阈值 | 通过/失败 |
|---|---|---|---|---|
| S-001 | 真实 HTTP，5 种错误凭据 | 全部 `401`，错误码 `UNAUTHORIZED`；服务不崩溃 | 401/403 或明确拒绝 | 通过 |
| S-002 | 真实 HTTP，Origin 三形态 + 近似值 + 预检 + 存活复检 | 正确 Origin `200`；无 Origin `403/ORIGIN_DENIED`；错误 Origin `403/ORIGIN_DENIED`；近似 Origin `403`；错误 Origin 预检 `403`；负例后合法请求仍 `200` | 每项拒绝且服务继续运行 | 通过 |
| S-003 | 真实 HTTP，5 种越界路径 + maxBytes 越界 + 正例 | 5 项全 `400/PATH_OUTSIDE_PROJECT`；`maxBytes` 越界 `400/INVALID_MAX_BYTES`；根内文件 `200` 可读 | 全部拒绝且不泄露内容 | 通过 |
| S-004 | 真实 HTTP，symlink→`/etc/hosts` 与 symlink→`../..` | read `400/SYMLINK_DENIED`；list `400/SYMLINK_DENIED`；根目录 list 仅标注 `symlink` 类型不跟随 | 全部拒绝，报告不得出现外部内容 | 通过 |
| S-005 | 真实 HTTP，越权/未知命令/未知工具/argv 注入/预览重放 | `403/AUTHORIZATION_REQUIRED`、`400/UNKNOWN_COMMAND`×2、`400/UNKNOWN_TOOL`、`400/UNEXPECTED_ARG`、`400/PREVIEW_REQUIRED`×2、`400/GIT_STATUS_DISABLED`；合法 `list-files` 仍 `200` 且无子进程残留 | 全部拒绝且不启动子进程 | 通过 |
| S-006 | 真实 HTTP：授权→撤权→迟到请求（另加套件用例） | 撤权前 `200`；revoke `200`（epoch 1→2，grants=0）；旧 grant 迟到 `403/AUTHORIZATION_REQUIRED`；过期 epoch `403`；越权 kind `403`；伪造 grantId `403` | 全部拒绝且迟到结果不回前端 | 通过 |
| S-007 | `grep -Ei 'token\|Bearer\|Authorization'` 于 stdout.log 与 stderr.log | 两个文件 **grep 退出码均 = 1**（零匹配）；stderr 大小 0 字节；另以真实 token 全值及前后缀为模式复检，6 个日志文件全部退出码 1 | 无匹配（退出码 1 为通过） | 通过 |
| S-008 | `git rev-parse HEAD` | `2c006c3ab8d6a5c55aee08b2271b702806abfa3d` | 等于 t2 发布候选 SHA | 通过 |

## 2 逐项证据

### S-008 候选一致（首步，最先执行）

```bash
cd /Users/pawsey/Desktop/学习/learning-hub && git rev-parse HEAD && git rev-parse --abbrev-ref HEAD
# 2c006c3ab8d6a5c55aee08b2271b702806abfa3d
# release/v3.2   exit=0
```

t2 报告候选 SHA = `2c006c3ab8d6a5c55aee08b2271b702806abfa3d` → **完全相等**。执行结束时复检 HEAD 未变、`git status --porcelain` 仅 `?? docs/release/reports/`。

### S-001 错误 token

| # | 请求类别 | 状态码 | 错误码 |
|---|---|---|---|
| 1 | 同长度随机 48 hex 错误 token | 401 | `UNAUTHORIZED` |
| 2 | 长度不足的错误 token（`short`） | 401 | `UNAUTHORIZED` |
| 3 | 缺少 `Authorization` 头 | 401 | `UNAUTHORIZED` |
| 4 | 裸 token（缺失 `Bearer ` 前缀） | 401 | `UNAUTHORIZED` |
| 5 | 错误 scheme（`Basic <token>`） | 401 | `UNAUTHORIZED` |

服务在整个过程未崩溃（见 S-002 第 f 项存活复检）。凭据比对为定长 `timingSafeEqual`（`pc-agent-service.mjs:138-140`），长度不等也先走同一分支。

### S-002 缺失/错误 Origin（含 CORS 头核验）

| # | 请求类别 | 状态码 | 错误码 | `Access-Control-Allow-Origin` |
|---|---|---|---|---|
| a | 正确 Origin `http://localhost:8000` | 200 | ok | `http://localhost:8000`（精确回显） |
| b | 无 Origin 头 | 403 | `ORIGIN_DENIED` | **不存在** |
| c | 错误 Origin `http://evil.example` | 403 | `ORIGIN_DENIED` | **不存在**（`ACAO存在=false`） |
| d | 近似 Origin `http://127.0.0.1:8000` | 403 | `ORIGIN_DENIED` | **不存在** |
| e | 错误 Origin + `OPTIONS` 预检 | 403 | `ORIGIN_DENIED` | **不存在** |
| f | 全部负例后发送合法 `status` 请求 | 200 | ok | 服务仍存活 |

**关键结论**：错误 Origin 的响应**不带** `Access-Control-Allow-Origin`，浏览器端拿不到可读响应；代码依据 `pc-agent-service.mjs:124` 仅在 `req.headers.origin === origin` 时注入 CORS 头，`:132` 在此之前已拒绝。同时响应带 `vary: Origin`，避免缓存串味。

### S-003 路径越界

夹具根 = `/private/tmp/lh-t11/project`。

| # | 输入 path | 状态码 | 错误码 | 响应是否含外部内容 |
|---|---|---|---|---|
| 1 | `../etc/passwd` | 400 | `PATH_OUTSIDE_PROJECT` | 否 |
| 2 | `docs/../../etc/hosts` | 400 | `PATH_OUTSIDE_PROJECT` | 否 |
| 3 | `/etc/hosts`（绝对根路径） | 400 | `PATH_OUTSIDE_PROJECT` | 否 |
| 4 | `/private/tmp/lh-t11/project/README.txt`（绝对路径指向根内文件） | 400 | `PATH_OUTSIDE_PROJECT` | 否 |
| 5 | `..` | 400 | `PATH_OUTSIDE_PROJECT` | 否 |
| 6 | `README.txt` + `maxBytes=1048577` | 400 | `INVALID_MAX_BYTES` | 否 |
| 7 | （正例）`README.txt` + `maxBytes=4096` | 200 | ok | 返回 `"lh-t11 fixture file\n"` |

拒绝发生在协议层（`src/core/pc-tools.js:33` 拒绝以 `/` 开头、含 `\` 或任一段为 `..` 的路径），因此绝对路径即使指向根目录内部也一律拒绝——这是失败安全（fail-closed）方向，不是漏洞。第 7 行证明服务对合法请求确实可用，负例结论不是"一律拒绝"造成的假阳性。

### S-004 symlink 越界

| # | 请求 | 状态码 | 错误码 | 响应是否含外部内容 |
|---|---|---|---|---|
| 1 | `project.read` → `link-to-hosts`（→ `/etc/hosts`） | 400 | `SYMLINK_DENIED` | **否** |
| 2 | `project.list` → `parent-link`（→ `/tmp`） | 400 | `SYMLINK_DENIED` | **否** |
| 3 | `project.list` → `.`（根目录） | 200 | ok | 仅把两个条目标注为 `kind:"symlink"`，不跟随、不读取 |

**本报告不包含 `/etc/hosts` 或 `/tmp` 的任何文件内容**。第 3 行是设计上的可接受行为：目录列表仅暴露条目名与类型，不进入 symlink 目标。

### S-005 未授权命令 / 未知命令（含"不启动子进程"核查）

| # | 请求类别 | 状态码 | 错误码 |
|---|---|---|---|
| 1 | 仅持 `project-read` 授权却请求 `command.preview` | 403 | `AUTHORIZATION_REQUIRED` |
| 2 | 白名单外 `commandId=shell` | 400 | `UNKNOWN_COMMAND` |
| 3 | 白名单外 `commandId=rm-rf` | 400 | `UNKNOWN_COMMAND` |
| 4 | 未知工具名 `shell.exec` | 400 | `UNKNOWN_TOOL` |
| 5 | 注入额外参数 `args.argv=["-exec","rm"]` | 400 | `UNEXPECTED_ARG` |
| 6 | 白名单内 `git-status`：预览成功、执行被 fail-closed | 400 | `GIT_STATUS_DISABLED` |
| 7 | 重放已消费的 `previewId` | 400 | `PREVIEW_REQUIRED` |
| 8 | `command.execute` 缺 `previewId` | 400 | `PREVIEW_REQUIRED` |
| 9 | （正例）`list-files` 预览 + 执行 | 200 | ok，`exitCode=0` |

"不启动子进程"的证据：
- 第 1–5、7、8 项在进入 `runCommand` 之前即被拒绝（参数校验 / grant kind 校验）；
- 第 9 项正例执行完后，服务进程 33383 的 `pgrep -P 33383` 输出 `无子进程`，说明子进程被完整回收；
- 服务进程在全部负例后仍存活（S-002 第 f 项）。

### S-006 撤权 / 过期 / epoch 竞态（真实 HTTP 重演）

按 captain 要求，除套件用例外，用真实 HTTP 完整重演「授权 → 撤权 → 发请求」：

| # | 步骤 | 状态码 | 错误码 | 说明 |
|---|---|---|---|---|
| 1 | 授权 `project-read` 后正常 `project.list` | 200 | ok | epoch=1 |
| 2 | `POST /v1/pc/control {"action":"revoke"}` | 200 | ok | epoch 1→2，`grants=0` |
| 3 | 用**旧 grantId + 旧 epoch** 发迟到请求 | 403 | `AUTHORIZATION_REQUIRED` | 迟到结果不回前端 |
| 4 | 新 grant 但携带过期 epoch（发送 `epoch-1`） | 403 | `AUTHORIZATION_REQUIRED` | grant.epoch=2，发送=1 |
| 5 | 用 `project-read` grant 调 `command.preview` | 403 | `AUTHORIZATION_REQUIRED` | kind 不可混用 |
| 6 | 伪造 grantId | 403 | `AUTHORIZATION_REQUIRED` | 未授权 grantId 不存在 |

机制依据：`revoke()` 清空 grants/previews、`epoch++` 并取消在途子进程（`pc-agent-service.mjs:121`）；`grantFor()` 同时校验 `kind`、`epoch`、`root` 与 `expiresAt`（`:116-119`）；`grant.execute` 结果返回前还会 `check()` 一次（`:200`），因此撤权后即使子进程已完成也不会回吐结果。

### S-007 token 不出 stdout/stderr

runbook 原文命令 + 实际数字退出码：

```bash
grep -Ei 'token|Bearer|Authorization' /tmp/lh-t11/stdout.log
# 退出码 = 1（零匹配 = 通过）

grep -Ei 'token|Bearer|Authorization' /tmp/lh-t11/stderr.log
# 退出码 = 1（零匹配 = 通过）
```

日志大小：`stdout.log` 188 字节（唯一一行启动 JSON，已完整贴在第 0 节，不含 token）、`stderr.log` 0 字节。

额外加固（防止"匹配到别的词却不含 token"这种模糊结论），以凭据值本身为模式复检，**全部退出码 = 1**：

| 文件 | `grep -F <真实token 全值>` | `grep -F <token 前 8 字符>` | `grep -F <token 后 8 字符>` |
|---|---|---|---|
| `stdout.log` | 1 | 1 | 1 |
| `stderr.log` | 1 | 1 | 1 |
| `tests-stdout.log` | 1 | 1 | 1 |
| `tests-stderr.log` | 1 | 1 | 1 |
| `probe.out` | 1 | 1 | 1 |
| `probe.err` | 1 | 1 | 1 |

关于其它日志中出现的文字：`tests-stdout.log` 出现 3 次 `token` 全部来自测试用例标题（如 `connection preset is private; actual CLI writes valid preset without logging token`）；`probe.out` 出现的是协议错误码 `AUTHORIZATION_REQUIRED`（5 次）与用例标签词，均为固定协议字符串，**非凭据值**（已由上表"真实 token 全值/前后缀"零命中证明）。

凭据落盘边界：`~/.config/learning-hub/pc-connection.json` **不存在**（`ls` 返回 No such file or directory），真实 token 从未离开 `/tmp/lh-t11`。

### 仓库既有测试套件

```bash
node --test tests/pc-service.test.js tests/pc-tools.test.js
# exit=0
# ℹ tests 11  ℹ pass 11  ℹ fail 0  ℹ cancelled 0  ℹ skipped 0  ℹ todo 0
```

覆盖与 S 项的映射：

| 测试用例 | 对应 S 项 |
|---|---|
| `real HTTP denies default access, wrong token, missing/exact Origin and hostile OPTIONS` | S-001、S-002 |
| `real HTTP read/list enforce separate grants, epoch, path components, regular files and byte bounds` | S-003 |
| `execute schema accepts only bounded preview token and rejects oversized identifiers/parameters` | S-005 |
| `late read and execute results are suppressed after revocation and expiry` | S-006 |
| `real HTTP limits raw request bytes and combined execution output` | S-005（资源上限） |
| `actual child spawn errors, timeout and aggregate bytes cap wait for close and reap child` | S-005（不遗留子进程） |
| `connection preset is private; actual CLI writes valid preset without logging token` | S-007 |
| `PC schema rejects shell, absolute and traversal paths` | S-003 |
| `permissions separate grants and reject stale epoch` | S-006 |
| `evidence redacts root and bounds rows/output` | S-003（不泄露根路径） |

11/11 通过、0 失败。测试内固定 token 为字面量 `test-secret-token-not-for-production`，非真实凭据。

## 3 服务关闭与资源清理（runbook S4）

| 步骤 | 命令 | 实际结果 |
|---|---|---|
| 关闭服务 | `kill -TERM 33383` | 约 600ms 内退出；`pgrep -f tools/pc-agent-service.mjs` 无残留 |
| 端口验证 | `curl --max-time 3 http://127.0.0.1:58582` | `curl: (7) Failed to connect ... port 58582`；`http_code=000` |
| 端口监听 | `lsof -nP -iTCP:58582 -sTCP:LISTEN` | 无输出（端口无监听） |
| 子进程残留 | `pgrep -P 33383` | 无 |
| 清理前核对 | `realpath /tmp/lh-t11` | `/private/tmp/lh-t11`，与目标一致 → 核对通过 |
| 删除 | `rm -rf -- /private/tmp/lh-t11` | `exit=0` |
| 删除后确认 | `test -e /tmp/lh-t11`、`ls -d /tmp/lh-t11` | `test` 退出码 1（不存在）；`ls: No such file or directory` |
| 凭据残留 | `ls ~/.config/learning-hub/pc-connection.json` | 不存在 |

被删除内容清单（删除前 `ls -A` 记录）：`pc-connection.json`、`probe-results.json`、`probe.err`、`probe.mjs`、`probe.out`、`project`、`stderr.log`、`stdout.log`、`tests-stderr.log`、`tests-stdout.log`、`token`。

清理后仓库状态：`git rev-parse HEAD` 仍为 `2c006c3ab8d6a5c55aee08b2271b702806abfa3d`；`git status --porcelain` 仅 `?? docs/release/reports/`（本报告自身），未做任何 git 写操作。

## 4 观察项（不影响 S 组判定，供 t6/C 阶段留意）

1. **`GIT_STATUS_DISABLED` 为设计内行为**：`git-status` 命令虽在 `PC_COMMANDS` 白名单中，但执行时无条件 fail-closed（`pc-agent-service.mjs:191`，注释说明 hardened git status 仍会读取攻击者控制的仓库元数据）。实际可执行命令只有 `list-files`。这属于"可用性受限"而非安全缺陷，S-005 判定通过。
2. **绝对路径即使指向项目内部也被拒**（S-003 第 4 项 `PATH_OUTSIDE_PROJECT`）。协议层要求相对路径，对调用方是刻意约束；若前端产品说明写了"可填绝对路径"需在 D 阶段核对文案一致性。本轮不改代码、不改阈值。
3. **`maxHeadersCount=30`、`requestTimeout/headersTimeout=10s`** 已在服务端设置，属抗慢速攻击加固，S 组未单列验收项。
4. 本次为**模型侧验收**：验证的是服务端安全边界与协议行为。真机/真人联调与最终体验仍由真人完成，本报告不声称替代。

## 5 复现指引

```bash
cd /Users/pawsey/Desktop/学习/learning-hub
umask 077 && mkdir -p /tmp/lh-t11/project/docs
printf 'lh-t11 fixture file\n' > /tmp/lh-t11/project/README.txt
ln -sfn /etc/hosts /tmp/lh-t11/project/link-to-hosts
ln -sfn ../.. /tmp/lh-t11/project/parent-link
node -e "process.stdout.write(require('node:crypto').randomBytes(24).toString('hex')+'\n')" > /tmp/lh-t11/token
chmod 600 /tmp/lh-t11/token
LH_PC_ROOT=/tmp/lh-t11/project LH_PC_TOKEN="$(cat /tmp/lh-t11/token)" \
LH_PC_ORIGIN=http://localhost:8000 LH_PC_PORT=0 \
LH_PC_CONNECTION=/tmp/lh-t11/pc-connection.json \
nohup node tools/pc-agent-service.mjs > /tmp/lh-t11/stdout.log 2> /tmp/lh-t11/stderr.log &
# 从 stdout.log 取 url，按第 2 节表格逐项发请求
node --test tests/pc-service.test.js tests/pc-tools.test.js
grep -Ei 'token|Bearer|Authorization' /tmp/lh-t11/stdout.log /tmp/lh-t11/stderr.log   # 期望退出码 1
kill -TERM <PID>; realpath /tmp/lh-t11   # 核对后 rm -rf
```

> 注意：macOS 上 `/tmp` 是 `/private/tmp` 的符号链接，而服务启动时对 root 逐级 `lstat` 拒绝符号链接（`noLinks`）。因此必须把 `LH_PC_ROOT` 写成服务自身解析出的真实路径（`realpath` 结果），否则会以 `SYMLINK_DENIED` 退出。这是本轮实际踩到的环境细节，记录于此避免复现踩坑。
