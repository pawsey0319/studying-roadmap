# t4 回退演练报告（B 组 + E1/E2 回退可行性）

- 任务：t4（runbook 章节 B；含 captain 追加的 E1/E2）
- 执行成员：exec-e；attempt_id：1b51fe51-2ad2-4d46-99d1-07419ac66ea3
- 执行时间：2026-12-01T13:07–13:10 +0800
- 环境：node v24.20.0；Python 3.11.16（`learning-hub/.venv/bin/python`，未新建 venv）；git worktree（macOS，`/tmp` 解析为 `/private/tmp`）
- 主仓库：`/Users/pawsey/Desktop/学习/learning-hub`，分支 `release/v3.2`

## 三个 SHA

| 角色 | SHA | 说明 |
|---|---|---|
| v3.1.1 基线 | `1dba7c3d8fad613fa37e13f76f49f4be068aa684` | **annotated tag 对象** |
| v3.1.1 指向的提交 | `56811f5815f757250f897b8d25dde0761635fced` | worktree 实际检出此提交，`git describe --tags --exact-match` = `v3.1.1` |
| 发布候选 | `2c006c3ab8d6a5c55aee08b2271b702806abfa3d` | 分支 `release/v3.2`，父提交 `1361d6a` |
| 候选父提交 | `1361d6a5ebc54cdbb4e3fbd55cb3c8dd8f6c43f3` | origin/main |
| **revert commit** | **`90f360ac109d02296f6fbfef7e633081fc91dfad`** | `Revert "大版本更新：PC/Android 安全边界与评测 readiness"`，26 files +17/−1283 |

> ⚠️ 上游判读提醒：`ls-remote`/`rev-parse v3.1.1` 返回的是 tag 对象 `1dba7c3`，**不是提交**。任何"回退到 v3.1.1"的操作都必须写 `v3.1.1^{commit}` 或直接用 `56811f5`，否则 `worktree add --detach v3.1.1` 会先解引用（本次即如此，结果正确），但脚本里若把 tag 对象当作提交 SHA 拼进 API/比较会出错。

## 前置核对（共享约定 1）

```
$ git rev-parse HEAD        → 2c006c3ab8d6a5c55aee08b2271b702806abfa3d   ✅ 等于 captain 冻结的候选 SHA
$ git rev-parse --abbrev-ref HEAD → release/v3.2
$ git status --short        → ?? docs/release/reports/   （工作区实质干净）
$ git worktree list         → 仅主仓库
$ git log --oneline 1dba7c3..2c006c3
  2c006c3 大版本更新：PC/Android 安全边界与评测 readiness
  1361d6a 每周自动更新 2026-11-30
  75ac2e3 每周自动更新 2026-11-23
  03562ef 每周自动更新 2026-11-16
```

**谱系结论**：`v3.1.1` 是 `1361d6a` 的祖先（`git merge-base --is-ancestor` 成立），候选只有一个提交 `2c006c3` 位于 `1361d6a` 之上，因此 `git revert 2c006c3` 即可精确抵消本次改动。

## 逐项结果

### B1 创建两个临时 worktree

| 编号 | 命令 | 实际值 | 阈值 | 判定 |
|---|---|---|---|---|
| B1 | `git -C "$REPO" worktree add --detach /tmp/lh-t4-old v3.1.1` | `HEAD is now at 56811f5`，exit=0 | 干净 worktree | ✅ 通过 |
| B1 | `git -C "$REPO" worktree add --detach /tmp/lh-t4-new 2c006c3…` | `HEAD is now at 2c006c3`，exit=0 | 干净 worktree | ✅ 通过 |
| B1 | `git -C /tmp/lh-t4-{old,new} status --porcelain` | 两者均**零输出** | 干净 | ✅ 通过 |
| B1 | 主仓库未切换 | `git -C "$REPO" rev-parse HEAD` 仍为 `2c006c3`，分支仍 `release/v3.2` | 不切换、不改状态 | ✅ 通过 |

`git worktree list` 中途态：
```
主仓库                                 2c006c3 [release/v3.2]
/private/tmp/lh-t4-new                 2c006c3 (detached HEAD)
/private/tmp/lh-t4-old                 56811f5 (detached HEAD)
```

### B2 v3.1.1 基线测试

| 编号 | 命令 | 实际值 | 阈值 | 判定 |
|---|---|---|---|---|
| B2 | `cd /tmp/lh-t4-old && node --test tests/*.test.js` | exit=0；`tests 243 / pass 243 / fail 0 / cancelled 0 / skipped 0 / todo 0`，1964.9ms | 全绿、无 skip | ✅ 通过 |

**套件总数（旧版基线）= 243。**

### B3 补丁应用与双语言全量

B3 的**基准存在两种口径**，两者都做了，结论一致：

- **captain 口径**：`git diff 1361d6a..2c006c3`（本次发布真正新增的改动）
- **runbook 字面口径**：`git diff v3.1.1..2c006c3`（跨越了 3 次每周自动更新）

| 编号 | 命令 | 实际值 | 阈值 | 判定 |
|---|---|---|---|---|
| B3-a | `git diff 1361d6a..2c006c3 > /tmp/lh-t4-diff-1361.patch` | exit=0，1656 行；`--stat` = **26 files, +1283/−17** | 与候选 `--stat` 一致 | ✅ 通过 |
| B3-b | `git show --stat 2c006c3` | **26 files, +1283/−17** | 与上一致 | ✅ 通过 |
| B3-c | `git -C /tmp/lh-t4-clean apply --check …1361.patch` | exit=0 | 可干净应用 | ✅ 通过 |
| B3-d | `git -C /tmp/lh-t4-clean apply …1361.patch` | exit=0，`diff -rq` 对 v3.1.1 纯净副本改动 **26 个文件** | 26 | ✅ 通过 |
| B3-e | `git diff v3.1.1..2c006c3 > /tmp/lh-t4-diff.patch` | exit=0，2505 行；`--stat` = 28 files, +1535/−293 | — | ✅ 通过 |
| B3-f | `git -C /tmp/lh-t4-clean2 apply --check` + `apply`（v3.1.1 纯净副本） | `CHECK_EXIT=0`、`APPLY_EXIT=0` | 可干净应用 | ✅ 通过 |
| B3-g | 应用后与候选树逐文件 `cmp -z` 比对 | **324/324 文件一致，content_diffs=0** | 完全一致 | ✅ 通过 |
| B3-h | Node 全量（=/tmp/lh-t4-clean2） | exit=0；**tests 256 / pass 256 / fail 0 / skipped 0**，1129ms | 全绿 | ✅ 通过 |
| B3-i | Python 全量 `.venv/bin/python -m unittest discover -s tests -p 'test*.py'` | exit=0；**Ran 68 tests, OK** | 全通过 | ✅ 通过 |

**口径差异说明（必须记录）**：`1361d6a` 相对 `v3.1.1` 还包含 3 次每周自动更新，落在 2 个数据文件上：
```
data/community.json        526 +++++++++++++-------------
data/weekly-candidates.json  2 +-
2 files changed, 252 insertions(+), 276 deletions(-)
```
这 2 个文件与候选提交改动的 **26 个文件零重叠**（`comm -12` 结果为空）。因此：
- 用 1361d6a 基准打补丁 → 得到"候选改动 + 旧数据"，
- 用 v3.1.1 基准打补丁 → 得到**逐字节等于候选树**。

只有后者能证明"从 v3.1.1 出发能重建出候选版本"，runbook 的字面口径（B3-g 的 324/324）成立。前者虽 `--check` 通过，但**不能**独立证明这一点。报告以 v3.1.1 口径为准，1361d6a 口径作为"本次改动纯净度"的佐证。

B3-i 中 Python 输出有一条非错误噪声：`curl: (33) HTTP server doesn't seem to support byte ranges. Cannot resume.` 来自某个用例内部的 mock/真实 curl 调用，`unittest` 结果仍为 `OK`、exit=0，不构成失败。

### B4 revert 演练（只在临时 worktree）

| 编号 | 命令 | 实际值 | 阈值 | 判定 |
|---|---|---|---|---|
| B4-a | `cd /tmp/lh-t4-new && git revert --no-edit 2c006c3` | exit=0，生成 `90f360a`；`26 files changed, 17 insertions(+), 1283 deletions(-)` | revert 成功 | ✅ 通过 |
| B4-b | `git diff --check`（工作区） | **零输出**，exit=0 | 无空白错误 | ✅ 通过 |
| B4-c | `git diff --check HEAD^ HEAD` | **零输出**，exit=0 | 无空白错误 | ✅ 通过 |
| B4-d | revert 后树 vs `1361d6a` | `git diff --quiet 1361d6a HEAD` → exit=0（**逐字节相同**） | 精确抵消 | ✅ 通过 |
| B4-e | revert 后树 vs `v3.1.1` | 仅剩 `data/community.json` + `data/weekly-candidates.json` 两个每周数据文件差异 | 只剩数据差异 | ✅ 通过 |
| B4-f | Node 全量（revert 后） | exit=0；**tests 243 / pass 243 / fail 0** | 全绿 | ✅ 通过 |
| B4-g | Python 全量（revert 后） | exit=0；**Ran 66 tests, OK** | 全通过 | ✅ 通过 |
| B4-h | 未 push | 全程无 `git push`；主仓库 HEAD 未变 | 不 push | ✅ 通过 |

**关键结论**：revert 后代码树与候选父提交 `1361d6a` **逐字节相同**（不只是"看起来回去了"），且旧版全量测试在回退态下同样全绿。这是"能回退到 v3.1.1"最硬的证据。

### B5 清理

| 编号 | 命令 | 实际值 | 阈值 | 判定 |
|---|---|---|---|---|
| B5-a | `realpath /tmp/lh-t4-old /tmp/lh-t4-new` | `/private/tmp/lh-t4-old`、`/private/tmp/lh-t4-new` | 确为本任务路径 | ✅ 通过 |
| B5-b | `git -C "$REPO" worktree remove --force /tmp/lh-t4-old` | exit=0 | 成功移除 | ✅ 通过 |
| B5-c | `git -C "$REPO" worktree remove --force /tmp/lh-t4-new` | exit=0 | 成功移除 | ✅ 通过 |
| B5-d | `git -C "$REPO" worktree list` | **只剩主仓库** `…/learning-hub 2c006c3 [release/v3.2]` | 无残留 | ✅ 通过 |
| B5-e | 清理临时 scratch | `/tmp/lh-t4-{clean,clean2,base}` 已删；`/tmp/lh-t4-diff*.patch`、日志、`/tmp/lh-cand-files.*` 已删；`ls -d /tmp/lh-t4-*` → `No such file or directory` | 无残留 | ✅ 通过 |
| B5-f | 主仓库终态 | `HEAD=2c006c3`、分支 `release/v3.2`、`status --porcelain` = `?? docs/release/reports/`（与开始前一致） | 与开始前一致 | ✅ 通过 |

## E1 网页回退可行性（revert 后实际值）

| 位置 | 候选 `2c006c3` | revert 后 `90f360a` | v3.1.1 基线 | 判定 |
|---|---|---|---|---|
| `sw.js:3` `const VER` | `'lh-v3-17'` | **`'lh-v3-16'`** | `'lh-v3-16'` | ✅ 回到基线值 |
| `index.html` boot 参数 | `src/main.js?boot=20261201v32`（第 137 行） | **`src/main.js?boot=20261111b`**（第 133 行） | `?boot=20261111b`（第 133 行） | ✅ 回到基线值 |

**"旧 client 能清掉新 cache"的前提成立**，机制在 `sw.js` 第 11 行：

```js
e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VER).map(k => caches.delete(k)))).then(() => self.clients.claim()));
```

`VER` 常量直接作为 cacheKey 前缀，activate 时删除**所有不等于当前 VER** 的 cache。回退后新 client 的 `VER='lh-v3-16'`，会把残留的 `lh-v3-17` 整个删掉，不会出现"新旧 cache 并存导致页面混搭"。同时 `index.html` 的 `?boot=` 变化会强制重新拉取 `src/main.js`，绕开 `lh-v3-17` 里缓存的旧模块图。

**结论：网页回退可行，且回归到与 v3.1.1 完全一致的版本串。**

## E2 Android 回退可行性（静态核对，未产包）

| 编号 | 核对项 | 实际值（含行号） | 判定 |
|---|---|---|---|
| E2-a | `versionName` 已改为 3.2 前缀 | `.github/workflows/android.yml:87` → `"versionCode": int("${{ github.run_number }}"), "versionName": "3.2.${{ github.run_number }}", "tag": ...` | ✅ 已改 |
| E2-b | `versionCode` 仍是 run_number | 同一行 `int("${{ github.run_number }}")`，**未加偏移、未乘系数** | ✅ 未改 |
| E2-c | 三处 3.2 前缀改动点 | `android.yml:42` `patch-android.py "${{ github.run_number }}" "3.2.…"`；`:61` 输出名 `learning-hub-3.2.…apk`；`:87` version.json 的 versionName | ✅ 全部为字符串前缀替换 |
| E2-d | `src/update.js` 未被候选修改 | `git diff 1361d6a..2c006c3 -- src/update.js` 空；`git log` 该范围 0 提交；与 v3.1.1 的 `src/update.js` **完全一致**（`cmp` = IDENTICAL） | ✅ 无需改动 |
| E2-e | 比较只按整数 versionCode | `src/update.js:17`：`Number.isInteger(info.versionCode) && info.versionCode > (current || 0) && …` | ✅ 仅整数比较 |
| E2-f | versionName 不参与比较 | `src/update.js` 全文仅第 52 行把 `versionName` 用于**展示标题**（`esc(info.versionName || '')`），无任何比较逻辑 | ✅ 仅展示 |

**结论：回退只需把 `android.yml` 里的 3.2 前缀换回 3.1（3 处字符串），`versionCode` 继续用 `github.run_number`**。由于 run_number 单调递增，回退后的 3.1.x 包 versionCode 必然大于已发布的 3.2 包，`src/update.js:17` 的整数比较会正常判定为可升级，因此 Android 端也能"回退且能装"。签名配置（`ANDROID_KEYSTORE_BASE64`）在本次候选中零改动，回退不涉及重新签名。

## 汇总

| 编号 | 判定 |
|---|---|
| B1 两个临时 worktree、主仓库不切换 | ✅ 通过 |
| B2 v3.1.1 基线 243 测试全绿 | ✅ 通过 |
| B3 补丁可应用 + 重建树与候选 324/324 一致 + Node 256/Python 68 全绿 | ✅ 通过 |
| B4 revert 成功、`git diff --check` 零输出、树 == `1361d6a`、版本串回基线、Node 243/Python 66 全绿 | ✅ 通过 |
| B5 清理无残留、主仓库状态与开始前一致 | ✅ 通过 |
| E1 网页回退：`lh-v3-17`→`lh-v3-16`、`boot=20261201v32`→`boot=20261111b` | ✅ 通过 |
| E2 Android 回退：仅需换回 3.1 前缀，versionCode 说明单增，比较逻辑不变 | ✅ 通过 |

**B 组 5 项与 E1/E2 全部通过，无 `[STOP]`。回退路径可用：`git revert 2c006c3` 可把代码树精确还原到 `1361d6a`（相对 v3.1.1 仅剩每周数据文件差异），网页与 Android 两条分发链路均可回到 v3.1.1 基线版本串。**
