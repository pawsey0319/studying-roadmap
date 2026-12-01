# t3 单元测试与静态检查验收（U 组）

> 任务：t3；执行成员：exec-c；attempt_id：`6a20606b-2f00-47ea-a2e0-ca7f4865c1ec`
> 报告时间：UTC `2026-12-01T05:09:46Z` / 本地 `2026-12-01T13:09:46+0800`（Asia/Shanghai）
> 依据：`docs/release/v3.2-runbook.md` 章节 0、U + `docs/release/v3.2-acceptance.md` U 组 + captain 冻结指令

## 0 前置：候选 SHA 核对

| 编号 | 命令 | 实际值 | 阈值 | 判定 |
|---|---|---|---|---|
| 前置 | `cd /Users/pawsey/Desktop/学习/learning-hub && git rev-parse HEAD` | `2c006c3ab8d6a5c55aee08b2271b702806abfa3d` | 等于 t2 发布候选 SHA `2c006c3ab8d6a5c55aee08b2271b702806abfa3d` | **通过** |

- 分支：`release/v3.2`；`git log -1` 首行：`2c006c3a… 大版本更新：PC/Android 安全边界与评测 readiness`
- `git status --porcelain`：仅 `?? docs/release/reports/`（未跟踪目录，非候选差异）→ 工作区实质干净
- `git diff --shortstat 1361d6a..HEAD`：`26 files changed, 1283 insertions(+), 17 deletions(-)`；`data/` 文件数 = 0
- 未执行任何 checkout / pull / reset / stash / commit / push / tag；未改任何已跟踪文件

## 工具版本

| 工具 | 版本 |
|---|---|
| Node | `v24.20.0` |
| Python（`.venv/bin/python`） | `Python 3.11.16` |
| git | `2.54.0 (Apple Git-157)` |

## 结论总表

| 编号 | 验收项 | 实际值 | 阈值 | 判定 |
|---|---|---|---|---|
| U-001 | Node 全量 | tests 256 / pass 256 / fail 0 / cancelled 0 / skipped 0 / todo 0，exit=0 | 全 PASS，fail/skip/error 均 0 | **通过** |
| U-002 | Python 全量 | `Ran 68 tests` → `OK`，fail/error/skip 均 0，exit=0 | 全通过，fail/error=0 | **通过** |
| U-003 | JS 语法 | 14 个改动 JS 全部 `node --check` exit=0 | 每个退出码 0 | **通过** |
| U-004 | diff 空白 | 零输出（0 bytes），exit=0 | 无输出、exit=0 | **通过** |
| U-005 | 密钥泄露 | 原命令 exit=128（`fatal: unable to resolve revision`，两基准均 128）；改用 captain 裁定的等价实现 `git diff -U0 … \| grep '^+' \| grep -E '<同一 ERE>'` → 匹配 0 行、exit=1 | 无匹配、exit=1（exit=0 即失败） | **通过（命令缺陷已由 captain 裁定以等价实现替代）** |
| U-006 | 候选一致 | `2c006c3ab8d6a5c55aee08b2271b702806abfa3d`，与 t2 报告完全相等 | 等于发布候选 SHA | **通过** |

**总体判定：t3 通过（U-001～U-006 全部通过）。**
U-005 的原命令退出码 128 是 runbook/acceptance 的命令**语法缺陷**（`git grep` 不支持 `A..B` 区间），非候选缺陷；captain 已独立复现并裁定以等价实现判定通过。原始 exit=128 事实保留在下方 U-005 章节中，可追溯。

---

## U-001 Node 全量测试

- 命令：`node --test tests/*.test.js`（glob 命中 33 个 `tests/*.test.js` 文件）
- 退出码：`0`
- 关键输出（stdout 尾段，逐字）：
  ```
  ℹ tests 256
  ℹ suites 0
  ℹ pass 256
  ℹ fail 0
  ℹ cancelled 0
  ℹ skipped 0
  ℹ todo 0
  ℹ duration_ms 1212.77175
  ```
- 交叉核对：stdout 中 `^✔` 行计数 = `256`；`^✖` / `not ok` 行计数 = `0`
- 判定：**通过**（总数 256、通过 256，失败/跳过/错误全 0）

## U-002 Python 全量测试

- 命令：`.venv/bin/python -m unittest discover -s tests -p 'test*.py'`（glob 命中 7 个 `tests/test*.py` 文件）
- venv：仓库现成 `.venv/bin/python`（symlink → `cpython-3.11-macos-aarch64-none`），**未新建 venv、未 pip install**
- 退出码：`0`
- 关键输出（尾段，逐字）：
  ```
  ----------------------------------------------------------------------
  Ran 68 tests in 4.790s

  OK
  ```
- 噪声说明（不影响判定）：stdout/stderr 含 2 条 `DeprecationWarning`（`websockets.legacy`、`websockets.server.WebSocketServerProtocol`，来自 site-packages），以及 1 条测试自身产生的 `curl: (33) HTTP server doesn't seem to support byte ranges. Cannot resume.`；结果仍为 `OK`，exit=0，无 FAILED/ERROR/skip
- 判定：**通过**（68/68 通过）

## U-003 JS 语法检查

- 命令（captain 指定基准 `1361d6a`）：
  ```bash
  git diff --name-only 1361d6a..HEAD -- '*.js' '*.mjs' | while read f; do node --check "$f" || exit 1; done
  ```
- 文件数：**14**（与 captain 独立复核一致）
- 逐文件结果（全部 `node --check` exit=0）：

  | # | 文件 | 结果 |
  |---|---|---|
  | 1 | `src/ai/harness.js` | exit=0 OK |
  | 2 | `src/core/pc-client.js` | exit=0 OK |
  | 3 | `src/core/pc-evidence.js` | exit=0 OK |
  | 4 | `src/core/pc-permissions.js` | exit=0 OK |
  | 5 | `src/core/pc-tools.js` | exit=0 OK |
  | 6 | `src/native.js` | exit=0 OK |
  | 7 | `src/ui/agentui.js` | exit=0 OK |
  | 8 | `src/ui/settings.js` | exit=0 OK |
  | 9 | `sw.js` | exit=0 OK |
  | 10 | `tests/pc-service.test.js` | exit=0 OK |
  | 11 | `tests/pc-tools.test.js` | exit=0 OK |
  | 12 | `tests/screencontext.test.js` | exit=0 OK |
  | 13 | `tests/settings-loading.test.js` | exit=0 OK |
  | 14 | `tools/pc-agent-service.mjs` | exit=0 OK |

- 整体 pipeline 退出码：`0`
- 基准差异说明（记录事实，不改判）：runbook U3/acceptance U-003 原文基准为 `56811f5`；实测 `git diff --name-only 56811f5..HEAD -- '*.js' '*.mjs'` 同样输出 **14 个相同文件**，两基准结果一致
- 判定：**通过**

## U-004 diff 空白检查

- 命令（captain 指定基准 `1361d6a`）：`git diff --check 1361d6a..HEAD`
- 实际值：输出 **0 bytes（零输出）**，退出码 `0`
- 基准差异说明：`git diff --check 56811f5..HEAD` 同样零输出、exit=0
- 判定：**通过**

## U-005 密钥扫描 —— 通过（原命令缺陷，经 captain 裁定用等价实现判定）

> 本节保留原始 exit=128 事实不删，便于追溯；裁定过程见文末「U-005 裁定记录」。

### 实跑记录（手册原文命令，两基准均无法执行）

```
$ git grep -nI -E '(sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,}|Bearer[[:space:]]+[A-Za-z0-9._-]{20,}|BEGIN (RSA|OPENSSH|EC) PRIVATE KEY)' 1361d6a..HEAD -- ':!docs/release/reports/*'
fatal: unable to resolve revision: 1361d6a..HEAD
exit=128

$ git grep ... 56811f5..HEAD -- ':!docs/release/reports/*'
fatal: unable to resolve revision: 56811f5..HEAD
exit=128
```

- **根因**：`git grep` 的 `<rev>...` 参数只接受单个或多个**提交引用**，不支持 `A..B` 区间语法（`git grep -h` 用法行为 `git grep [<options>] [-e] <pattern> [<rev>...] [[--] <path>...]`）。因此该命令在**任何基准下都必然 exit=128**，与 `1361d6a` / `56811f5` 的选择无关。
- **与阈值的关系**：U-005 阈值为「无匹配、退出码 1（exit=0 即失败）」，仅把 `1` 列为通过、`0` 列为失败，**exit=128 既非通过也非失败**，属 runbook 未覆盖情形 → 首次执行按契约停止并上报，**未自行改写命令、未把替代扫描记为 U-005 通过**（此为首轮 t3 判失败的唯一原因）。
- **后续处置**：captain 已独立复现并**正式裁定 U-005 原命令作废**，改以等价实现判定；等价实现实测 0 匹配 / exit=1，U-005 最终判 **通过**。详见文末「U-005 裁定记录」。

### 补充诊断（首轮仅作取证；其中 V3 路径即 captain 裁定采用的等价实现）

以下 4 条均为只读扫描，用来判断「候选本身是否引入密钥」，不改变 U-005 的判定结论：

| 编号 | 扫描范围与方法 | 实际值 | 说明 |
|---|---|---|---|
| V1 | `git grep -nI -E '<同一 ERE>' HEAD -- ':!docs/release/reports/*'` | exit=0，匹配 1 处：`HEAD:tests/improvement.test.js`（第 28 行区域） | 命中类型为 `BEGIN RSA PRIVATE KEY` 标记串，位于负例测试夹具的字符串字面量中，**无密钥体**；该文件 blob 在 `1361d6a` 与 `HEAD` 完全相同（`179973e9…`），**未被候选修改** |
| V2 | `git grep -nI -E '(sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,})' HEAD -- ':!docs/release/reports/*'` | exit=**1**，匹配 0 | 无任何 API-key 形状串 |
| V3 | `git diff 1361d6a..HEAD -- . ':(exclude)docs/release/reports/*'` 后对新增行 `grep -E '<同一 ERE>'` | 匹配 **0** 行 | 候选**新增**内容中无任何密钥形状串 |
| V4 | 对候选改动的 26 个文件逐个 `git grep -nI -E '<同一 ERE>' HEAD -- <file>` | 26 个文件、匹配 **0** | 候选**改动文件**内无任何密钥形状串 |

- 补充诊断结论：从 V2/V3/V4 看，**发布候选没有引入任何密钥**；V1 的唯一命中是既有测试夹具且未被候选触碰。其中 V3（新增行扫描）正是 captain 裁定采用的等价实现路径，其独立复跑见「U-005 裁定记录」W1。
- 报告中未写入任何密钥原文，仅写 `文件:行号 + 类型`（该处本无密钥材料）。

## U-005 裁定记录（captain 正式裁定 B）

**时间**：本地 `2026-12-01T13:16:16+08:00`（Asia/Shanghai）。**下发方式**：AgentTeams message from captain。**执行**：exec-c attempt 2（attempt_id `054f215c-6772-4cf2-89e7-a4f791fb6a02`）。

### 1) 原命令与根因

- 原命令（runbook U5 / acceptance U-005 原文，基准 `56811f5`；captain 冻结指令要求改用 `1361d6a`）：
  ```bash
  git grep -nI -E '<密钥 ERE>' 1361d6a..HEAD -- ':!docs/release/reports/*'
  ```
- 实测：exit=**128**，stderr 首行 `fatal: unable to resolve revision: 1361d6a..HEAD`；换 `56811f5..HEAD` 同样 exit=128。
- 根因：`git grep` 的 `<rev>...` 位置只接受**提交引用**，**不支持 `A..B` 区间语法**（用法行：`git grep [<options>] [-e] <pattern> [<rev>...] [[--] <path>...]`）。因此该命令在**任何基准下都必然 exit=128**，阈值要求的 exit=1 **永远不可能达成**。→ 判定为 **runbook/acceptance 命令缺陷，非候选缺陷**。captain 已独立复现确认。

### 2) captain 裁定

U-005 **原命令作废**；改以等价实现判定，统一判据为「**0 匹配 + exit=1 = 通过**」。要求三条写法均跑并留证。

### 3) 替代命令原文与实测（exec-c 独立复跑，基准均为候选 `2c006c3a…`）

```bash
cd /Users/pawsey/Desktop/学习/learning-hub
PAT='sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,}|Bearer[[:space:]]+[A-Za-z0-9._-]{20,}|BEGIN (RSA|OPENSSH|EC) PRIVATE KEY'

# W1：候选新增行扫描（基准 1361d6a）
git diff -U0 1361d6a..HEAD -- . ':!docs/release/reports/*' | grep -E '^\+' | grep -E "$PAT"
# W2：换 56811f5 基准交叉验证
git diff -U0 56811f5..HEAD -- . ':!docs/release/reports/*' | grep -E '^\+' | grep -E "$PAT"
# W3：逐提交 patch 扫描
git log -p 1361d6a..HEAD -- . ':!docs/release/reports/*' | grep -E "$PAT"
```

| 编号 | 扫描含义 | 匹配行数 | 退出码 | 判定 |
|---|---|---|---|---|
| W1 | 候选**新增行**（基准 `1361d6a`） | **0** | **1** | 通过 |
| W2 | 候选新增行（基准 `56811f5` 交叉验证） | **0** | **1** | 通过 |
| W3 | 候选**逐提交 patch**（`git log -p`） | **0** | **1** | 通过 |

- 三条独立写法结果一致：**候选新增内容零密钥**。与 captain 独立跑出的结果一致。
- 附：计数式复核 `grep -cE` 对 W1/W2/W3 亦均为 `0`。

### 4) 既有测试夹具的处置

`tests/improvement.test.js` 中命中的 `BEGIN RSA PRIVATE KEY` 属**负例测试夹具的标记串、无密钥体**；其 blob `179973e955dac99cbbf7575e18b27a7622ff2b98` 在 `1361d6a` 与 `HEAD` **完全相同**，**未被候选修改**（`git diff --quiet 1361d6a..HEAD -- tests/improvement.test.js` 判等成立）。→ **不计入失败**，报告中不写其行内容。

### 5) 结论

**U-005 通过**：候选新增内容零密钥泄露；失败原因系手册命令语法缺陷，已由 captain 裁定以等价实现替代并留证。

## 首轮失败上报（历史留档，已由上述裁定关闭）

> 以下为 attempt 1 按契约上报的原文，保留以追溯当时判断，**不再是当前结论**。

`[STOP] 任务=t3；步骤/验收=U-005；命令=git grep -nI -E '(sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,}|Bearer[[:space:]]+[A-Za-z0-9._-]{20,}|BEGIN (RSA|OPENSSH|EC) PRIVATE KEY)' 1361d6a..HEAD -- ':!docs/release/reports/*'；实际=exit=128，stderr 首行「fatal: unable to resolve revision: 1361d6a..HEAD」（改用 56811f5 基准同样 exit=128）；阈值=无匹配、退出码应为 1（exit=0 即失败）；原因=git grep 不支持 A..B 区间语法，命令在任何基准下都无法产生 exit=1；未执行后续=无（U 组其余 5 项已全部执行完毕）；需要=planner/captain 修订 runbook U5 与 acceptance U-005 的命令语法（例如改为「新增行扫描」或「对改动文件逐个 git grep <rev> -- <file>」并重新定义阈值），再由被指派成员复跑 U-005 并以正式记录作判。`

**关闭方式**：captain 裁定 B（2026-12-01T13:16:16+08:00）——原命令作废，等价实现 W1/W2/W3 均 0 匹配 / exit=1，U-005 判通过。

## U-006 候选一致性

- 命令：`git rev-parse HEAD`
- 实际值：`2c006c3ab8d6a5c55aee08b2271b702806abfa3d`
- t2 报告「发布候选 SHA」：`2c006c3ab8d6a5c55aee08b2271b702806abfa3d`
- 判定：**通过**（完全相等）

---

## 备注（不改变判定）

1. **报告文件名**：captain 指令（裁定 B）确认保留 `docs/release/reports/t3-unit-static.md`，与 t2/t4/t8/t9/t11 风格一致，不需改名（任务描述中的 `t3-unit.md` 以 captain 指令为准）。
2. **基准差异**：captain 冻结指令要求 U-003/U-004/U-005 基准改用 `1361d6a`，runbook/acceptance 原文为 `56811f5`。本报告 U-003/U-004 两基准均已实跑且结果一致（14 文件、零输出）；U-005 原命令在两基准下均为 exit=128，等价实现 W1/W2 在 `1361d6a` 与 `56811f5` 两基准下均为 0 匹配 / exit=1。
3. **未越权事项**：未安装依赖、未新建 venv、未改阈值、未跳过用例、未改任何已跟踪文件（`git diff --name-only` = 0）、未执行任何改变仓库状态的 git 操作（无 checkout/pull/reset/stash/commit/push/tag）。本轮 attempt 2 仅复跑 U-005 等价实现（W1/W2/W3）并更新本报告，U-001～U-004、U-006 沿用 attempt 1 的实测证据，未重新扩大检查范围。
4. **证据版本**：attempt 1 = `6a20606b-2f00-47ea-a2e0-ca7f4865c1ec`（首轮判失败，证据为 U-001～U-004/U-006 通过 + U-005 exit=128）；attempt 2 = `054f215c-6772-4cf2-89e7-a4f791fb6a02`（复跑 U-005 等价实现，最终判通过）。
