# t2 git 回退基线报告（runbook 0 / A1 / C0）

- 任务：t2；执行成员：exec-a；attempt_id：`b1b82497-9b16-4d70-8e94-fc4b522aeb04`
- 时间：本地 2026-12-01 13:05 CST / UTC 2026-12-01T05:05Z
- 工具：git 2.54.0 (Apple Git-157)；node v24.20.0；macOS `shasum -a 256`
- 工作区：`/Users/pawsey/Desktop/学习/learning-hub`；结束分支 `release/v3.2`

## 发布候选 SHA

```
2c006c3ab8d6a5c55aee08b2271b702806abfa3d
```

**这是唯一有效值。** 分支：`release/v3.2`（由 `main` 创建后 rebase 对齐 `origin/main`；未合并回 main、未 push、未打 tag）。

- 提交说明首行：`大版本更新：PC/Android 安全边界与评测 readiness`
- 变更规模：26 files changed, 1283 insertions(+), 17 deletions(-)（rebase 前后完全一致）
- 父提交：`1361d6a 每周自动更新 2026-11-30`
- committer：`Pawsey <pawsey@PawseydeMacBook-Pro.local>`（git 按主机名自动推断；**未修改任何 git 配置**）

> 后续任务（t3/t4/t7/t8/t9/t10/t11/t12）首步 `git rev-parse HEAD` 必须等于上述 SHA。

### 基线变更记录

`A1.1 实施时 origin/main 已前进至 1361d6a（3 个 data-only 周更提交），经 captain 裁定以 rebase onto origin/main 对齐；中间值 996d82b 作废`

- `origin/main` = `1361d6a5ebc54cdbb4e3fbd55cb3c8dd8f6c43f3`，领先本地 `main`(`56811f5`) 3 个提交：`03562ef 每周自动更新 2026-11-16`、`75ac2e3 每周自动更新 2026-11-23`、`1361d6a 每周自动更新 2026-11-30`。
- `git diff --name-only 56811f5..origin/main` 仅 `data/community.json`、`data/weekly-candidates.json`，不触碰应用外壳与我们改动的任何文件。
- 采用 `git fetch origin --quiet` + `git rebase origin/main`，**未重建分支、未 reset 回 main、未新增提交**；`Rebasing (1/1) Successfully rebased`，**0 冲突**，未触发 `rebase --abort`。
- 本地 `main` 分支**未移动**（仍为 `56811f5815f757250f897b8d25dde0761635fced`）；t6 执行 C1 时需 `git switch main && git pull --ff-only origin main` 才能取得 1361d6a。

### diff 基准替换

`本手册 U3/U4/U5 与验收清单 U-003/004/005 中出现的 56811f5，一律以 1361d6a5ebc54cdbb4e3fbd55cb3c8dd8f6c43f3 为基准`

> 影响说明：候选提交的父提交已是 1361d6a，故 `56811f5..HEAD` 会把 3 个 data-only 周更提交一并计入 diff 范围。U5 密钥扫描与 U3 的 `--name-only` 若沿用 56811f5，会多出 `data/community.json`、`data/weekly-candidates.json` 两个文件（不含 JS，不影响 `node --check`），但仍应按上述基准替换以保持口径一致。

## A1.1 基线只读确认｜通过

| 项 | 命令 | 实际值 | 阈值 | 结果 |
|---|---|---|---|---|
| A1.1a | `git rev-parse main` | `56811f5815f757250f897b8d25dde0761635fced` | 前缀 `56811f5` | 通过 |
| A1.1b | `git rev-parse v3.1.1` | `1dba7c3d8fad613fa37e13f76f49f4be068aa684` | 既有 v3.1.1 引用 | 通过 |
| A1.1c | `git rev-list -n1 v3.1.1` | `56811f5815f757250f897b8d25dde0761635fced` | 指向既有 v3.1.1 提交 | 通过 |

说明：`v3.1.1` 是**附注标签**（tag 对象 `1dba7c3…`，解引用后提交 `56811f5…`），与当时的 `main` 指向同一提交，符合 runbook 预期。既有标签 `v3.0.0 / v3.0.1 / v3.0.2 / v3.1.0 / v3.1.1` 未被改动。

## A1.2 未提交改动备份｜通过

- 备份目录：`/Users/pawsey/.config/learning-hub/release-backup-v3.1.1`（`realpath` 已核对；权限 `700`）
- 补丁路径：`/Users/pawsey/.config/learning-hub/release-backup-v3.1.1/local-uncommitted.patch`（权限 `600`，40,184 字节）

```
SHA256  37f1d0575d51a2d0de10b1d1790bc60a05db162d116343bdf9f6dd4762e7d117  local-uncommitted.patch
SHA256  98e855f537305561dabc684fff04217ea6705c4a57f48650fa8c690af021c051  pre-commit-status.txt
```

- 补丁内容：`git diff --binary` + `git diff --cached --binary`，覆盖 **14 个已跟踪改动**。
- **重要说明**：`git diff` 不包含未跟踪文件，而本次发布含 7 个新增未跟踪源码（`src/core/pc-*.js`×4、`tests/pc-*.test.js`×2、`tools/pc-agent-service.mjs`）与 3 个未跟踪文档。为可完整回退，另存 `pre-commit-status.txt`（A1.2 时刻的完整 `git status --porcelain` 清单）。**完整回退以候选提交 `2c006c3` 的 revert 为准**（t4 B4 演练路径），补丁仅作辅助留档。

### A1.2 备份目录实存证据（`ls -l` 原始输出）

```
$ ls -l /Users/pawsey/.config/learning-hub/release-backup-v3.1.1
total 9904
-rw-------@ 1 pawsey  staff  4771851 Dec  1 12:58 learning-hub-3.1.6.apk
-rw-------@ 1 pawsey  staff    40184 Dec  1 12:59 local-uncommitted.patch
-rw-------@ 1 pawsey  staff      663 Dec  1 12:59 pre-commit-status.txt
-rw-------@ 1 pawsey  staff      428 Dec  1 12:58 version.json
```

- `pre-commit-status.txt` **实存**：663 字节、23 行、mode `600`，SHA256 与上表一致（`98e855f5…21c051`）。
- `learning-hub-3.1.6.apk`（4,771,851B）、`version.json`（428B）为 t9 线上资产备份，非本次创建，未改动。

### A1.2 备份清单 → 候选提交 26 文件 逐项对账（供 t4 演练核对“改动清单与候选一致”）

`pre-commit-status.txt` 原始 23 条 = 14 个已跟踪改动（`M`）+ 9 条未跟踪（`??`，其中 `?? docs/release/` 为目录条目，展开后含 2 个文件）。

| 类别 | 备份清单条目 | 展开文件数 | 是否全部进入候选提交 |
|---|---|---|---|
| 已跟踪改动 `M` | 14 条 | 14 | ✅ 全部在 |
| 未跟踪 `?? src/core/pc-*.js` | 4 条 | 4 | ✅ 全部在 |
| 未跟踪 `?? tests/pc-*.test.js` | 2 条 | 2 | ✅ 全部在 |
| 未跟踪 `?? tools/pc-agent-service.mjs` | 1 条 | 1 | ✅ 在 |
| 未跟踪 `?? docs/release/`（目录） | 1 条 | 2（`v3.2-runbook.md`、`v3.2-acceptance.md`） | ✅ 全部在 |
| 未跟踪 `?? docs/产品总览.md` | 1 条 | 1 | ✅ 在 |
| **小计** | **23** | **24** | — |
| A1.4 步骤新增改动 | 不在备份清单（A1.2 之后产生） | 2（`sw.js`、`.github/workflows/android.yml`） | ✅ 在 |
| **合计** | — | **24 + 2 = 26** | ✅ 与 `26 files changed` 完全闭合 |

**7 个新增源码文件专项核对**：`src/core/pc-client.js`、`src/core/pc-evidence.js`、`src/core/pc-permissions.js`、`src/core/pc-tools.js`、`tests/pc-service.test.js`、`tests/pc-tools.test.js`、`tools/pc-agent-service.mjs` —— 逐个 `grep -qx` 命中备份清单，且逐个 `git diff --name-only HEAD~1..HEAD | grep -qx` 命中候选提交，**7/7 双向一致**。

- 说明：`pre-commit-status.txt` 中 `docs/产品总览.md` 因 git 默认 `core.quotepath=true` 以八进制转义呈现（`"docs/\344\272\247..."`），属 git 正常行为、非清单缺失；对账时已还原为 UTF-8 全名比对。
- 结论：备份清单与候选提交之间**无遗漏、无多余**，t4 可直接以本表核对“改动清单与候选一致”。
- 既有备份目录内另有历史文件 `learning-hub-3.1.6.apk`、`version.json`（非本次创建，未改动）。

## A1.3 建立 release/v3.2 分支｜通过

| 项 | 命令 | 实际值 | 阈值 | 结果 |
|---|---|---|---|---|
| A1.3a | `git rev-parse --verify --quiet release/v3.2` | 无输出 | 分支不存在 | 通过 |
| A1.3b | `git switch -c release/v3.2 main` | exit 0 | exit 0 | 通过 |
| A1.3c | `git branch --show-current` | `release/v3.2` | `release/v3.2` | 通过 |
| A1.3d | `git rev-parse HEAD` | `56811f5815f757250f897b8d25dde0761635fced` | 与 main 一致 | 通过 |

## A1.4 版本号最小改动（按 C0）｜通过

| 文件 | 改动 | 结果 |
|---|---|---|
| `.github/workflows/android.yml` | `3.1.${{ github.run_number }}` → `3.2.${{ github.run_number }}`（3 处：patch-android 参数、APK 输出名、version.json versionName） | 通过 |
| `sw.js` | `const VER = 'lh-v3-16'` → `'lh-v3-17'` | 通过 |
| `index.html` | `src/main.js?boot=20261111b` → `boot=20261201v32` | 通过 |

- **未改动** `versionCode` 生成逻辑（仍为 `int("${{ github.run_number }}")`）、未改签名配置、未改 Agent spec 版本 `2026.11.1`。
- 已核实 `index.html` 中 4 条 `pc-*` modulepreload 属**既有未提交改动**（存在于 A1.2 备份补丁，`grep -c 'pc-evidence' = 1`），非 A1.4 新增；`boot=` 行为 A1.4 唯一新增（备份补丁中 `grep -c '20261201v32' = 0`）。
- `git diff -- .github/workflows/android.yml sw.js index.html` 复核：仅上述三类改动（另含上述既有 `pc-*` preload 块）。

### C0.1 版本字符串落地核对（候选提交前门禁；rebase 后已复核）

| 命令 | 实际输出 | 阈值 | 结果 |
|---|---|---|---|
| `grep -n "lh-v3-" sw.js` | `3:const VER = 'lh-v3-17';` | 含 `lh-v3-17` | 通过 |
| `grep -n "versionName" .github/workflows/android.yml` | `87: "versionCode": int("${{ github.run_number }}"), "versionName": "3.2.${{ github.run_number }}", ...` | 含 `3.2.${{ github.run_number }}` | 通过 |
| `grep -n "boot=" index.html` | `137:<script type="module" src="src/main.js?boot=20261201v32"></script>` | 含 `boot=20261201v32` | 通过 |

rebase onto `origin/main` 之后已重新执行上述三条，三值不变。

## A1.5 纳入分支并提交｜通过（含一次经裁定的纯空白修正）

| 项 | 命令 | 实际值 | 阈值 | 结果 |
|---|---|---|---|---|
| A1.5a | `git add -A ':!docs/release/reports'` | exit 0 | exit 0 | 通过 |
| A1.5b | `git status --short` | 26 项（见下） | 仅应发布文件、无密钥文件 | 通过 |
| A1.5c | `git diff --cached --check` | 首次 exit=2（1 处）；修正后 **exit=0，零输出** | 无输出 | 通过（见下） |
| A1.5d | `git commit -m …` | exit 0 | commit 成功 | 通过 |
| A1.5e | `git status --porcelain` | 仅 `?? docs/release/reports/` | 允许（runbook 明确） | 通过 |

暂存/提交内容（26 项）：`.github/workflows/android.yml`、`app/native/AppUpdatePlugin.java`、`docs/PRD.md`、`docs/agent-improvement-runner.md`、`docs/project-eval.md`、`docs/release/v3.2-acceptance.md`（新增）、`docs/release/v3.2-runbook.md`（新增）、`docs/superpowers/specs/2026-11-10-integrated-acceptance-status.md`、`docs/产品总览.md`（新增）、`index.html`、`src/ai/harness.js`、`src/core/pc-client.js`、`src/core/pc-evidence.js`、`src/core/pc-permissions.js`、`src/core/pc-tools.js`（以上 4 个 pc 文件新增）、`src/native.js`、`src/ui/agentui.js`、`src/ui/settings.js`、`sw.js`、`tests/pc-service.test.js`、`tests/pc-tools.test.js`（新增）、`tests/screencontext.test.js`、`tests/settings-loading.test.js`、`tests/test_eval_project.py`、`tools/eval_project.py`、`tools/pc-agent-service.mjs`（新增）。

密钥类文件名扫描：`git diff --cached --name-only | grep -Ei '\.deploy-token|\.env$|llm\.env|\.jks|keystore|id_rsa|\.pem$'` → 无匹配。

**红线遵守**：未使用 `git commit --amend`；未追加第二个提交；`docs/release/reports/**` **未**进入候选提交（`git diff --name-only HEAD~1..HEAD | grep '^docs/release/reports/'` → 无输出）；未 push、未打 tag、未动 main。

### A1.5 后置纯空白修正（经 captain 裁定 (A) 授权）

`A1.5 后置纯空白修正：docs/产品总览.md:4 '> ' → '>'（既有未跟踪文档，零语义变化）`

- 首次 `git diff --cached --check` 输出：`docs/产品总览.md:4: trailing whitespace.` + `+> `（exit=2），全量仅此 1 处。
- 该文件为本次新增未跟踪文件（A1.2 备份 status 中即为 `??`），mtime `2026-11-11 17:04:11`，**非本次执行引入**；第 4 行为 blockquote 空行 `> `。
- 经 `[STOP]` 上报并获裁定后，仅删除该 1 个尾随空格，逐字节校验 `b'> '` → `b'>'`，其余未动。
- 修正后 `git diff --cached --check` → exit=0、零输出。

## 候选人提交前的文档修正（随候选提交一同入库）

在同一候选提交内完成 6 处发布文档修正（captain 裁定，均属发布流程文档，非产品代码）：

| 文档 | 位置 | 修正 |
|---|---|---|
| runbook | L71–L73 A1.5 | 整条替换：删除原“允许一次 `--amend`”自指条款，改为“候选 SHA 一经记录即冻结”，新增“禁止自指硬约束”段 |
| runbook | L93 C0.1（新增） | 新增版本字符串落地核对门禁（sw.js / versionName / boot 三条 grep） |
| runbook | L105 U5 | 追加：`git grep` 无匹配退出码 `1` 是手册唯一允许的非零退出码，退出码 `0` 即失败 |
| runbook | L27 P3、L29 P4 | 整条替换为“CLI 可选”分支；新增 `P3H`（L31，OPTIONS 期望 `options=204`）、`P4H`（L40，期望 `get=401` 且含 `平台模型需要先登录`） |
| acceptance | L11 U-005 | 追加退出码 `1`/`0` 消歧 |
| acceptance | L43 P-002、L44 P-003 | 替换为“CloudBase CLI 可选”+ HTTPS 只读替代路径，明确不得安装 CLI/login |

- 修正后 runbook 共 174 行、acceptance 共 77 行（均为新增文件）。
- 修正动机：①原 A1.5 要求“提交报告后 `--amend`”，会使候选 SHA 自指、后续任务基线必然失配；②本机 `cloudbase`/`tcb` 均未安装（`command -v` 无输出），原 P3/P4 会卡死或被诱使安装 CLI。

## rebase 后核验（6 项全过）

| # | 检查 | 结果 |
|---|---|---|
| 1 | `git branch --show-current` | `release/v3.2` ✅ |
| 2 | `git log --oneline -2` | `2c006c3 大版本更新…` / `1361d6a 每周自动更新 2026-11-30` ✅ |
| 3 | `git show --stat HEAD` | `26 files changed, 1283 insertions(+), 17 deletions(-)` ✅ 与 rebase 前完全一致 |
| 4 | `git status --porcelain` | 仅 `?? docs/release/reports/` ✅ |
| 5 | `git diff --name-only HEAD~1..HEAD \| grep '^data/'` | 无匹配 ✅ |
| 6 | `git diff --check HEAD~1..HEAD` | 零输出，exit=0 ✅ |

## 结束状态

| 项 | 值 |
|---|---|
| 当前分支 | `release/v3.2` |
| HEAD / 发布候选 SHA | `2c006c3ab8d6a5c55aee08b2271b702806abfa3d` |
| 提交说明首行 | `大版本更新：PC/Android 安全边界与评测 readiness` |
| `git status --porcelain` | 仅 `?? docs/release/reports/`（本报告目录，预期内，**工作区实质干净**） |
| 作废中间值 | `996d82b`（rebase 前，已失效，勿用于任何后续任务） |
| 未执行（按范围） | 合并 main、push、打 tag、改 git 配置、force push、`--amend`、追加提交 |
