# t5 发布前验收与回退证据审查

- 任务：t5；审查工作目录：`/Users/pawsey/Desktop/学习/learning-hub`
- 审查对象：`release/v3.2` 发布候选
- 发布候选 SHA：`2c006c3ab8d6a5c55aee08b2271b702806abfa3d`
- 候选父提交：`1361d6a5ebc54cdbb4e3fbd55cb3c8dd8f6c43f3`
- 审查依据：`docs/release/v3.2-runbook.md`、`docs/release/v3.2-acceptance.md` 及 t2/t3/t4/t8/t9/t10/t11 报告
- 结论：**可发布（PASS）**。U、W、S、B、P 组全部达到既定阈值；未放宽任何阈值。t6 只能按 runbook 执行发布，并在发布后由 t7/t12 完成 D1/D2。

## 1. 审查前硬门槛

| 项 | 命令/证据 | 实际值 | 判定 |
|---|---|---|---|
| 候选引用 | `git rev-parse HEAD`（t2/t3/t10/t11 报告） | 均为 `2c006c3ab8d6a5c55aee08b2271b702806abfa3d` | 通过 |
| 分支 | `git branch --show-current` | `release/v3.2` | 通过 |
| 候选范围 | t2 `git show --stat HEAD` | 26 files changed，+1283/−17 | 通过 |
| 候选工作区 | t2/t3/t10/t11 收尾 `git status --porcelain` | 仅 `?? docs/release/reports/`，已跟踪文件无改动 | 通过 |
| C0 版本串 | t2 C0.1 | `lh-v3-17`；`3.2.${{ github.run_number }}`；`boot=20261201v32` | 通过 |

以下任何后续任务若发现 HEAD 不等于上述完整 SHA，必须立即 `[STOP]`，不得继续验收或发布。

## 2. 各报告逐条核对

### 2.1 t2：A1 基线与候选（通过）

报告：`docs/release/reports/t2-baseline.md`。

- `main=56811f5815f757250f897b8d25dde0761635fced`，`v3.1.1` 附注标签解引用提交为 `56811f5815f757250f897b8d25dde0761635fced`，均与既有基线一致。
- 远端 `origin/main` 已推进到 `1361d6a5ebc54cdbb4e3fbd55cb3c8dd8f6c43f3`；候选已 rebase 到该父提交，3 个 data-only 周更提交未混入候选应用改动。
- 未提交改动备份补丁 SHA256=`37f1d0575d51a2d0de10b1d1790bc60a05db162d116343bdf9f6dd4762e7d117`；备份目录权限 700、文件权限 600；未跟踪文件清单与候选 26 个文件逐项闭合。
- 提交首行为“`大版本更新：PC/Android 安全边界与评测 readiness`”；未 push、未打 tag、未合并 main、未 amend，候选 SHA 已冻结。
- t2 的 A1/C0 证据满足后续任务唯一候选引用要求。

**t2 判定：通过。**

### 2.2 t3：U 单元、静态与泄露（通过）

报告：`docs/release/reports/t3-unit-static.md`。

- U-001：`node --test tests/*.test.js`，256/256 PASS，失败/错误/取消/跳过/todo 均 0，exit=0。
- U-002：`.venv/bin/python -m unittest discover -s tests -p 'test*.py'`，68/68 OK，exit=0。
- U-003：14 个改动 JS/MJS 全部 `node --check` exit=0。
- U-004：`git diff --check 1361d6a..HEAD` 零输出，exit=0。
- U-005：原手册命令 `git grep ... 1361d6a..HEAD` 实测 exit=128，原因是 `git grep` 的 revision 参数不支持 `A..B`；这属于手册缺陷，不是候选缺陷。按 captain 已冻结裁定，使用等价的新增行/patch 扫描 W1/W2/W3，三项均 0 匹配、exit=1；测试夹具中的 `BEGIN RSA PRIVATE KEY` 为既有负例字符串，blob 未被候选修改，不构成泄露。
- U-006：HEAD 与候选 SHA 完全相等。

**U 组判定：通过（U-001～U-006 全部通过）。**

### 2.3 t4：B 回退演练与 E 回退路径（通过）

报告：`docs/release/reports/t4-rollback-drill.md`。

- B-001：v3.1.1 worktree 指向提交 `56811f5815f757250f897b8d25dde0761635fced`，worktree 干净；Node 243/243 全绿。
- B-002：候选补丁/`git diff v3.1.1..2c006c3` 可 `apply --check`、可应用；应用后的 324/324 文件与候选树逐字节一致；Node 256/256、Python 68/68 全绿。
- B-003：临时 worktree 执行 `git revert --no-edit 2c006c3` 成功，revert commit 为 `90f360ac109d02296f6fbfef7e633081fc91dfad`；未 push。
- B-004：revert 后 `git diff --check` 零输出，`git diff --quiet 1361d6a HEAD` exit=0，证明回退树与候选父提交逐字节一致；revert 后 Node 243/243、Python 66/66 通过。
- B-005：临时 worktree、补丁、日志均已清理，主仓库仍保持候选 SHA，未残留。

**B 组判定：通过。**

### 2.4 t8：P 外部服务预检（通过，P3/P4 为认可替代判定）

报告：`docs/release/reports/t8-preeflight.md`。

- P-001/P-002：`gh auth status` exit=0，`pawsey0319` 已登录且有 `repo`/`workflow`；Actions API 返回合法 JSON，无 401/403。
- P-003：本机 `cloudbase`/`tcb` 均未安装；按 acceptance 的 CLI 可选规则未安装、未 login，改用正式 `lh-ai` HTTPS OPTIONS，HTTP 204，无 FUNCTION_NOT_FOUND/5xx/欠费文案。该项为 runbook 明确允许的只读替代判定，不把“无法读取 CLI 的 Normal 字段”冒充原始证据。
- P-004：正式 `lh-ai` 无凭证 GET 返回 401 且正文为“平台模型需要先登录：设置 → 账号与云端同步”，证明函数路由在线并执行到业务鉴权分支；无 404/5xx。
- P-005：正式 Origin CORS OPTIONS=204，`access-control-allow-origin` 精确为 `https://pawsey0319.github.io`，无通配符。
- P-006：DeepSeek-V4.1-Flash 最小只读请求 HTTP 200，响应含 choices/usage 且无 error、401、402、配额/欠费错误。
- P-007/候选一致：以 t2 候选 SHA 为后续唯一核对值；t8 执行时尚处 main 是预检的时序事实，不覆盖 t2/t3/t10/t11 的候选一致证据。

**P 组判定：通过。** 附带的本机 DSH `DEEPSEEK_API_KEY` 失效只影响 web-search-deepseek 插件，不在 learning-hub 发布链路，不构成发布阻塞；不得把它混同为云端 lh-ai 上游欠费。

### 2.5 t9：A2 线上资产备份（通过）

报告：`docs/release/reports/t9-assets.md`。

- 旧 APK `learning-hub-3.1.6.apk` 已备份，4,771,851 bytes，SHA256=`f3b3cbe8…fec9f377`；旧 `version.json` 428 bytes，SHA256=`8b5ab277…0a2854d`；GitHub asset digest/文件大小/version.json 内置值三方一致。
- 旧版本为 `versionCode=6`、`versionName=3.1.6`、tag=`v3.1.1`；备份目录 `~/.config/learning-hub/release-backup-v3.1.1/` 存在且权限 700，文件权限 600。
- Pages 当前部署 commit=`1361d6a5ebc54cdbb4e3fbd55cb3c8dd8f6c43f3`，状态 success；线上旧 cache/boot 为 `lh-v3-16`/`20261111b`。
- `~/.config/learning-hub/cloudbase-backup-20261110/` 存在，未修改。

**t9 判定：通过。**

### 2.6 t10：W 无头浏览器 UI（通过）

报告：`docs/release/reports/t10-ui.md`。

- W-001：桌面 1280×900，13 条真实路由及 Agent 抽屉全可加载，console error=0，scrollWidth=1280=clientWidth。
- W-002：设置页 8 分区及 PC 卡控件可见；PC 卡默认 `#pcPanel hidden`、`#pcStatus` 空、无“已连接”；空输入保存后仅显示拒绝提示，`pageHasConnected=false`，无假成功。云端同步登录表单经 h3 精确探针复核，`#cloudEmail` 与“发验证码”可见，未登录状态真实渲染。
- W-003：手机 390×844，13 路由 scrollWidth=390、console error=0，8 个设置分区 open=0，搜索框加载期间不自动聚焦。
- W-004：停止静态服务/Chrome 后，curl exit=7、http_code=000，端口释放；仅删除 realpath 核对后的自有 profile，未触碰他人 profile。
- W-005：开工/收尾 HEAD 均为候选 SHA。

**W 组判定：通过。**

### 2.7 t11：S PC 受控服务安全边界（通过）

报告：`docs/release/reports/t11-pc-service.md`。

- S-001 错 token 全部 401/UNAUTHORIZED。
- S-002 缺失、错误、近似 Origin 及错误 OPTIONS 均拒绝，合法请求仍可用，错误 Origin 无 ACAO。
- S-003 越界、绝对路径、realpath 根外及 maxBytes 越界均拒绝，根内正例可读。
- S-004 指向 `/etc/hosts` 与项目外的 symlink read/list 均拒绝，不跟随 symlink，未泄露外部内容。
- S-005 未授权 kind、未知命令/工具、异常 argv、禁用 git-status、缺/重放 preview 均拒绝，未启动子进程。
- S-006 撤权后旧 grant、过期 epoch、越权和伪造 grant 均拒绝。
- S-007 stdout/stderr 及真实 token 全值/前后缀扫描均无匹配。
- S-008 HEAD 与候选 SHA 完全相等；临时服务/进程/端口/项目已清理。

**S 组判定：通过（S-001～S-008 全部通过）。**

## 3. 回退可行性专章（硬门槛）

以下证据必须随发布报告保留，任一缺失均不得发布：

| 编号 | 硬证据 | 实际值 | 判定 |
|---|---|---|---|
| B-001 | v3.1.1 worktree + Node 全量 | 提交 `56811f5…`；243/243 PASS；worktree 干净 | 通过 |
| B-002 | 新版本补丁还原 + 双套测试 | 324/324 文件逐字节一致；Node 256/256；Python 68/68 | 通过 |
| B-003 | 候选 revert | `90f360ac109d02296f6fbfef7e633081fc91dfad`，exit=0，未 push | 通过 |
| B-004 | 回退后树一致 | `git diff --quiet 1361d6a HEAD` exit=0；`git diff --check` 零输出；Node 243/243、Python 66/66 | 通过 |
| E-001 | 网页版本回退 | `lh-v3-17→lh-v3-16`；`boot=20261201v32→20261111b`；旧 cache 清理机制存在 | 通过 |
| E-002 | Android 回退可行性 | `versionCode` 继续 run_number；回退时换回 3.1 前缀并用更高新 run_number 重出包；旧 v3.2 资产不删 | 通过（静态演练） |

**回退结论：代码、网页缓存/boot、Android 更新串均有可执行回退路径；v3.1.1 资产已备份，满足发布前硬门槛。**

## 4. 已知问题与不阻塞项

### 4.1 已知文档缺陷（不阻塞发布）

U-005 原手册将 `git grep` 写成 `git grep ... 1361d6a..HEAD`，但 `git grep` 不支持 `A..B` 区间，任何基准都会 exit=128，不能以原命令 exit=128 宣称通过。t3 已保留原始错误事实并用等价新增行/patch 扫描（W1/W2/W3）完成 0 匹配、exit=1 的真实密钥门禁。候选内容未变：26 files +1283/−17，SHA 未变。该文档修正应在 C5 汇总提交中完成，不能修改候选提交或改变验收阈值。

### 4.2 已知既有产品缺陷（不阻塞发布）

t10 发现深链到不存在方向（例如 `#/t/llm/tree`）会在 `src/ui/tree.js:126` 读取 `undefined.id`，同时涉及 `src/ui/track.js:192`；`git diff 1361d6a..HEAD -- src/ui/tree.js src/ui/track.js src/model.js` 为空，且基线与 HEAD 行为逐字相同。真实方向树页桌面/手机均 0 console error。因此这是 v3.1.1 已存在、非本次引入的缺陷，不计 W 组失败；建议列入后续修复，不得把它改写成“本次已修复”。

### 4.3 非发布链路的凭据观察（需用户处理，不阻塞）

`t8` 的本机 `DEEPSEEK_API_KEY` 对公司网关返回 401，但该键仅供 DSH web-search-deepseek 插件使用；learning-hub 产品调用走云函数 `lh-ai`，正式最小请求 HTTP 200。此项需用户事后更新插件凭据，不得在本次发布中 login、付费、续费或修改云端配置。

## 5. 发布放行结论

**放行 t6 执行发布。** t6 必须：

1. 开始核对 `git rev-parse HEAD` 等于 `2c006c3ab8d6a5c55aee08b2271b702806abfa3d`，否则立即 `[STOP]`；
2. 仅按 runbook C 章节合并 `release/v3.2` 到 main、普通 merge/fast-forward、push、打 `v3.2.0` tag；禁止 force push、删除旧 tag 或旧 Release 资产；
3. 产出可追溯的 Pages commit、Android Actions run、APK/version.json SHA256、签名证书、versionCode 与三处“大版本更新”/回退入口证据；
4. 发布完成后，不得跳过 t7 D1 和 t12 D2；若任一硬阈值失败，立即停止后续发布动作并上报，不得降低阈值或用静态证据替代实测。

审查结束：t5。