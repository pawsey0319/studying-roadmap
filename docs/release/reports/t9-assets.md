# t9 线上 v3.1.1 资产备份与部署状态（A2 组）

- 任务：t9 备份线上 v3.1.1 资产与部署状态
- 执行成员：exec-d（attempt 7a24100f-6cf2-4ba6-a45b-e5edfe4cb171）
- 依据：`docs/release/v3.2-runbook.md` 章节 0 共享约定 + 章节 A2（4 步）
- 执行时间：2026-12-01 12:58–13:01 CST（2026-12-01 04:58–05:01 UTC，Asia/Shanghai）
- 工具版本：`gh 2.100.0 (2026-09-03)`、`shasum 6.02 (perl)`、macOS `stat -f`
- 操作性质：只读与下载。未执行任何 checkout/pull/reset/merge/push/tag，未修改任何已跟踪文件。
- 报告路径：`docs/release/reports/t9-assets.md`（本次唯一写入的文件）
- 临时资源：`/tmp/lh-t9-live-index.html`、`/tmp/lh-t9-live-sw.js`（已核对为本任务自建路径并删除）

## 0 共享约定 · 第 1 条 候选 SHA 核对

| 编号 | 命令 | 实际值/输出摘要 | 阈值 | 通过/失败 |
|---|---|---|---|---|
| 0-1 | `cd $REPO && git rev-parse HEAD` | `56811f5815f757250f897b8d25dde0761635fced`（执行时 HEAD 指向 main，分支现为 `release/v3.2`，SHA 未变） | 必须与 t2 报告候选 SHA 完全相等 | **待复核（见下）** |
| 0-2 | `ls docs/release/reports/` | 目录为空，t2 的 `t2-baseline.md` 在本任务完成时尚未生成（t2 状态 in_progress） | 需以 t2 报告 SHA 比对 | **待复核** |
| 0-3 | `git rev-parse main` / `git rev-parse origin/main` | 两者均为 `56811f5815f757250f897b8d25dde0761635fced` | A1.1 期望 `56811f5...` | 通过 |

说明：t2 报告尚未落盘，故无法执行“完全相等”比对。本任务内 HEAD 全程为 `56811f5...` 且未发生任何 git 状态变更；A2 各步骤本身不依赖候选提交，结论不受影响。t3/t4/t7/t8/t10/t11/t12 仍需按约定在拿到 t2 报告后复核。**注意：远端 main 实际已前进到 `1361d6a`，见第 5 节阻塞风险 R1。**

## A2.1 备份目录创建与权限

| 编号 | 命令 | 实际值/输出摘要 | 阈值 | 通过/失败 |
|---|---|---|---|---|
| A2.1-1 | `mkdir -p ~/.config/learning-hub/release-backup-v3.1.1` | 目录原不存在，已创建；`realpath` = `/Users/pawsey/.config/learning-hub/release-backup-v3.1.1` | 固定备份目录 | 通过 |
| A2.1-2 | `chmod 700 <备份>; stat -f %Lp <备份>` | 修改前父目录 `~/.config/learning-hub` = `755`；目标目录 `perm=700` | 必须 = 700 | 通过 |

权限终态：`drwx------`（700）。备份文件下载后追加 `chmod 600`，实测 `-rw-------`。

## A2.2 下载旧资产并记录 SHA256/大小

下载命令（exit=0）：

```bash
gh release download v3.1.1 --repo pawsey0319/studying-roadmap \
  --pattern '*.apk' --pattern 'version.json' \
  --dir ~/.config/learning-hub/release-backup-v3.1.1
```

| 编号 | 命令 | 实际值/输出摘要 | 阈值 | 通过/失败 |
|---|---|---|---|---|
| A2.2-1 | `gh release view v3.1.1 --json assets` | Release `v3.1.1`（name=`学习路线 v3.1.1`）存在，Assets 2 个：`learning-hub-3.1.6.apk`、`version.json` | 资产齐全 | 通过 |
| A2.2-2 | `gh release download ...` | exit=0，两文件落盘 | 两者存在且非空 | 通过 |
| A2.2-3 | `test -s <APK>` / `test -s <version.json>` | `APK_NONEMPTY`、`VJSON_NONEMPTY` | 非空 | 通过 |
| A2.2-4 | `shasum -a 256 <APK> <version.json>` | 见下表 | 记录完整 SHA | 通过 |

**备份路径与校验值（正式备份基线）**

| 资产 | 绝对路径 | 字节数 | SHA256 |
|---|---|---|---|
| APK | `/Users/pawsey/.config/learning-hub/release-backup-v3.1.1/learning-hub-3.1.6.apk` | 4,771,851 | `f3b3cbe8015bbb3309d0b8f96e016daf0f1eaadf24ded35fb3b95140fec9f377` |
| version.json | `/Users/pawsey/.config/learning-hub/release-backup-v3.1.1/version.json` | 428 | `8b5ab27746fc7e187db9a397422c9d8c35e2f849a4629bc5bb17d846b0a2854d` |

**三方一致性交叉校验（全部通过）**

| 编号 | 校验 | 值 | 通过/失败 |
|---|---|---|---|
| A2.2-5 | GitHub Release asset digest 元数据 vs 本地实算 APK SHA256 | 两者均为 `f3b3cbe8...fec9f377` | 通过 |
| A2.2-6 | `version.json.sha256` vs 本地实算 APK SHA256 | `f3b3cbe8...fec9f377` = 同值 | 通过 |
| A2.2-7 | `version.json.size` vs `stat -f %z` APK | `4771851` = `4771851` | 通过 |

`version.json` 内容（无敏感字段，供后续 D2 比对基线）：

```json
{"versionCode":6,"versionName":"3.1.6","tag":"v3.1.1",
 "url":"https://github.com/pawsey0319/studying-roadmap/releases/download/v3.1.1/learning-hub-3.1.6.apk",
 "sha256":"f3b3cbe8015bbb3309d0b8f96e016daf0f1eaadf24ded35fb3b95140fec9f377",
 "size":4771851,
 "notes":"学习Agent双端更新：路线编辑、图片输入、语音入口、学习记录；修复PC加载缓存及设置阻塞。",
 "date":"2026-11-10"}
```

基线值：`versionCode=6`、`versionName=3.1.6`、`tag=v3.1.1`。与 C0 的“新构建只接受 versionCode > 6”一致。

## A2.3 Pages 当前部署 commit

| 编号 | 命令 | 实际值/输出摘要 | 阈值 | 通过/失败 |
|---|---|---|---|---|
| A2.3-1 | `gh api repos/pawsey0319/studying-roadmap/pages --jq '.source.branch+" "+.status'` | 输出 `main `（exit=0）。原始对象：`build_type=workflow`、`source.branch=main`、`source.path=/`、`html_url=https://pawsey0319.github.io/studying-roadmap/`、`https_enforced=true`、`status` 为 `null` | 返回 commit 或明确无权限 | 通过（该端点不含 commit，采用回退命令） |
| A2.3-2 | `gh api repos/pawsey0319/studying-roadmap/pages/builds --jq '.[0].commit'` | 返回空 `[]`（exit=0）。因 `build_type=workflow`，传统 Pages builds 端点无记录 | 同上 | 通过（端点无记录，改用 deployments） |
| A2.3-3 | `gh api 'repos/.../deployments?environment=github-pages&per_page=3'` | 最新部署 `id=8161863886`、`sha=1361d6a5ebc54cdbb4e3fbd55cb3c8dd8f6c43f3`、`ref=main`、`created_at=2026-11-30T09:29:41Z` | 取得 commit | 通过 |
| A2.3-4 | `gh api repos/.../deployments/8161863886/statuses --jq '.[0]'` | `state=success`、`created_at=2026-11-30T09:31:49Z`、`environment_url=https://pawsey0319.github.io/studying-roadmap/` | — | 通过 |
| A2.3-5 | `gh run list --workflow pages.yml --limit 3 --json ...` | 最新 run `databaseId=46391027607`、`headSha=1361d6a5e...`、`conclusion=success`、`createdAt=2026-11-30T09:29:39Z` | — | 通过 |
| A2.3-6 | `curl -fsS https://pawsey0319.github.io/studying-roadmap/` | `pages_http=200` | 站点可访问 | 通过 |
| A2.3-7 | `curl .../sw.js` 后 `grep -oE 'lh-v3-[0-9]+'` | `sw_http=200`，`VER = lh-v3-16` | 记录当前线上 cache 号 | 通过 |
| A2.3-8 | `grep -o 'boot=[A-Za-z0-9._-]*'` 线上 index | `boot=20261111b` | 记录当前线上入口串 | 通过 |

**结论：Pages 当前部署 commit = `1361d6a5ebc54cdbb4e3fbd55cb3c8dd8f6c43f3`**（ref `main`，部署时间 2026-11-30T09:29:41Z / 状态 success 于 09:31:49Z，对应 workflow run `46391027607`）。部署内容为 v3.1.1 应用外壳：线上 `sw.js` 的 `VER=lh-v3-16`、线上 `index.html` 的 `boot=20261111b`，与本地基线提交 `56811f5` 中 `sw.js` 的 `const VER = 'lh-v3-16';` 及 `index.html` 的 `boot=20261111b` 完全一致。这正是 C0 计划改动的两个值（→ `lh-v3-17`、→ `20261201v32`），可作为 A1.4 改动前的线上对照基线。

## A2.4 CloudBase 备份目录

| 编号 | 命令 | 实际值/输出摘要 | 阈值 | 通过/失败 |
|---|---|---|---|---|
| A2.4-1 | `test -d ~/.config/learning-hub/cloudbase-backup-20261110/` | `DIR_EXISTS` | 必须存在 | 通过 |
| A2.4-2 | `stat -f '%N type=%HT perms=%Sp size=%z birth=%SB'` | `type=Directory`、`perms=drwx------`、`size=448`、`birth=Nov 10 23:57:52 2026` | 目录确实存在 | 通过 |
| A2.4-3 | `ls -la`（仅列名与大小） | 13 项：`after-detail.txt`(5506)、`cloudbaserc.json`(1668)、`code/`、`code-update-output.txt`(291)、`code-update-output2.txt`(427)、`config-update-output.txt`(589)、`config-update-output2.txt`(797)、`deployed-code/`、`deployed-download.txt`(169)、`detail-output.txt`(5506)、`download-output.txt`(160)、`verified-detail.txt`(5689) | 仅核查存在性 | 通过 |

未对该目录执行复制、删除或修改（runbook A2.4 明确禁止）。

## 5 未覆盖情况 / 阻塞风险（需 captain 或 planner 决定）

### R1（高）远端 `main` 已前进 3 个提交，与 A1.3 / C1 的 `--ff-only` 不兼容

runbook 章节 0 与 A1 只按本地 `main = 56811f5` 编排，未覆盖远端已前进的情况。实测证据：

| 项 | 值 |
|---|---|
| 本地 `main` / `origin/main`（远程跟踪引用，陈旧） | `56811f5815f757250f897b8d25dde0761635fced` |
| 远端 `main`（`gh api git/ref/heads/main`） | `1361d6a5ebc54cdbb4e3fbd55cb3c8dd8f6c43f3` |
| `compare 56811f5...1361d6a` | `status=ahead`、`ahead_by=3`、`behind_by=0` |
| 远端领先的 3 个提交 | `03562efad` 每周自动更新 2026-11-16 / `75ac2e36c` 每周自动更新 2026-11-23 / `1361d6a5e` 每周自动更新 2026-11-30 |
| 3 个提交的改动文件 | 仅 2 个数据文件：`data/community.json`(+251/-275)、`data/weekly-candidates.json`(+1/-1) |
| 是否触及应用外壳 | 否。线上 `sw.js` 仍为 `lh-v3-16`、`index.html` 仍为 `boot=20261111b`，与 `56811f5` 基线一致 |

影响推演（按 runbook C1 原文执行时）：

1. A1.3 `git switch -c release/v3.2 main` 会从本地的 `56811f5` 拉出候选分支，因此候选提交**不含**上述 3 个数据提交。
2. C1 `git switch main && git pull --ff-only origin main` 可成功（`56811f5` 是 `1361d6a` 的祖先），本地 `main` 变为 `1361d6a`。
3. 紧接着 `git merge --ff-only release/v3.2` 会**失败**：`1361d6a` 不是 `release/v3.2` 的祖先，不满足 fast-forward 条件（预期报 `fatal: Not possible to fast-forward, aborting.`）。
4. 因而 C2 的 tag、C3 的 workflow 均无法按原样推进。

可选处置（执行方不自行选择，交 captain/planner 决定后另开任务或修订 runbook）：

- 方案甲：t2 在 fetch 后以远端 `1361d6a` 为基线重建 `release/v3.2`（等同把 3 个数据提交纳入候选），C1 的 `--ff-only` 即可成立。
- 方案乙：修订 C1，允许 `git merge --no-ff release/v3.2`（需 planner 明确同意，因为属于改指标/改步骤）。
- 方案丙：t6 在 pull 前先 `git merge --ff-only rise...` 之类的方式把远端 3 提交先合入候选分支，再走原 C1。

本任务未执行任何 git 写操作，A2 全部 4 步的结论不受 R1 影响。

### R2（低）候选 SHA 比对暂缺

`docs/release/reports/` 在本任务完成时为空，t2 尚未产出 `t2-baseline.md`，故“HEAD 与候选 SHA 完全相等”无法在此刻完成比对（详见第 0 节）。A2 不依赖该值。

## 6 汇总

| A2 步骤 | 结论 |
|---|---|
| A2.1 备份目录 + 700 权限 | 通过 |
| A2.2 下载 APK/version.json + SHA256/大小 | 通过（三方校验一致） |
| A2.3 Pages 当前部署 commit | 通过（`1361d6a5ebc54cdbb4e3fbd55cb3c8dd8f6c43f3`） |
| A2.4 CloudBase 备份目录存在 | 通过 |

**t9 结论：A2 组 4 步全部通过，v3.1.1 资产备份可用作回退基线。** 另报 R1（远端 main 领先 3 提交，将导致 C1 的 `--ff-only` 失败）与 R2（候选 SHA 比对待 t2 报告），需 captain/planner 决定后再进入 C。
