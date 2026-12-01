# t6 正式发布报告（runbook 章节 0 / C1–C5）

- 任务：t6；执行成员：exec-a；attempt_id：`89a60be2-d90c-4eda-8b90-049734faf764`（attempt 1 `f925eeca-426e-499d-a804-121aa16e3707` 在中途被中止后重新分配；C1/C2 的实际动作已由 attempt 1 落地并保留，未回滚、未重做、未新建分支）
- 时间：本地 2026-12-01 14:06–14:26 CST / UTC 2026-12-01T06:06Z–06:26Z
- 工具：git 2.54.0 (Apple Git-157)；gh（pawsey0319）；node v24.20.0；Python 3.11.16（仓库 .venv）；`~/Library/Android/sdk/build-tools/37.0.0/apksigner`
- 工作区：`/Users/pawsey/Desktop/学习/learning-hub`
- 前置：t5 结论「放行 t6 执行发布」；进入时 `release/v3.2` HEAD = `2c006c3ab8d6a5c55aee08b2271b702806abfa3d` = t2 发布候选 SHA

## 0. 关键 SHA / ID 速查

| 项 | 值 |
|---|---|
| 发布候选 SHA（t2，唯一有效值） | `2c006c3ab8d6a5c55aee08b2271b702806abfa3d` |
| 发布后 main（C5 证据提交） | `0c001ee1a421a43d1b3c9948ed7864e263f14229` |
| 发布后 main（C5 汇总提交，当前 HEAD） | `a9c8377710592c72b1f89e4ee9bc403ccd2586ec` |
| tag 名 / tag 对象 SHA / 指向提交 | `v3.2.0` / `a0b6bd85727c34f8ec228d03223d0acc4d9db9c6` / `2c006c3ab8d6a5c55aee08b2271b702806abfa3d` |
| Pages run（发布） | **#72** `46587908517`，headSha `2c006c3…`，success |
| Pages run（C5 证据提交） | **#73** `46588850524`，headSha `0c001ee…`，success |
| Pages run（C5 汇总提交） | **#74** `46589996082`，headSha `a9c8377…`，success |
| Android run | **#7** `46588020381`，ref `v3.2.0`，success |
| APK | `learning-hub-3.2.7.apk`，4,765,873 B，SHA256 `3f0337dda29cc97fe197bde0d2b183ca046d7eaa3c6921a8ca7fbb35f713d383` |
| version.json | 603 B，SHA256 `b3d4a3e11fa3d0584a3be109b9d6a934d09bab5a84ad6e21f26f801df4e0eeb1` |
| 证书 SHA-256 | `2eba62ea437c8ae35a11c87c0d2a04b8d70f7a1645017e95a8d53defa8af478b` |

> **关于「多次 Pages 部署」的如实说明**：截至定稿提交 `a9c8377`，本次发布共产生 **三次** Pages 部署：#72 由发布提交 `2c006c3` 触发，#73 由 C5 证据提交 `0c001ee` 触发，#74 由 C5 汇总提交 `a9c8377` 触发。后两次**都不是异常、也不需要回退**：`0c001ee` 与 `a9c8377` 只改 `docs/release/` 下的文档，不涉及任何 `src/`、`index.html`、`sw.js`、`config.json`，因此部署出的站点内容与 #72 完全等价。每次部署后均已复验线上仍为 `boot=20261201v32`、`sw.js:3 const VER = 'lh-v3-17';`、`src/core/pc-tools.js` 200、`config.json` 200。
> 一般性说明：`pages.yml` 的 `on.push.branches` 为 `[main]`，因此**此后任何提交到 main 的变更（含文档提交）都会各自再触发一次 Pages 部署**；这是仓库既有行为，不是本次发布引入的缺陷。定稿后若仍新增文档提交，部署次数会继续增加，但站点内容不变，不应据此判定发布异常。

## 1. C1 合并到 main｜通过

C1 全部动作在 attempt 1 落地；attempt 2 接手后重核全部事实一致，未重复执行写操作。

| 步 | 命令 | 实际输出/退出码 | 判定 |
|---|---|---|---|
| C1.0 | `git rev-parse --abbrev-ref HEAD`、`git rev-parse HEAD` | `release/v3.2`；`2c006c3ab8d6a5c55aee08b2271b702806abfa3d`（= t5 审核的候选 SHA，t5-review.md 中该全 SHA 出现 3 行） | 通过 |
| C1.1 | `git switch main` | exit 0（提示本地 main 落后 origin/main 3 个提交，可快进） | 通过 |
| C1.2 | `git pull --ff-only origin main` | exit 0；`Updating 56811f5..1361d6a` Fast-forward；`data/community.json`、`data/weekly-candidates.json`，`2 files changed, 252 insertions(+), 276 deletions(-)`。main HEAD=`1361d6a5ebc54cdbb4e3fbd55cb3c8dd8f6c43f3` | 通过 |
| C1.3 | `git merge --ff-only release/v3.2` | exit 0；`Updating 1361d6a..2c006c3` Fast-forward；**26 files changed, 1283 insertions(+), 17 deletions(-)**（与 t2 候选完全一致）；**无 merge commit**，main HEAD=`2c006c3ab8d6a5c55aee08b2271b702806abfa3d` | 通过 |
| C1.4a | `node --test tests/*.test.js` | exit 0；tests 256 / pass 256 / fail 0 / cancelled 0 / skipped 0 / todo 0 | 通过 |
| C1.4b | `.venv/bin/python -m unittest discover -s tests -p 'test*.py'` | exit 0；`Ran 68 tests` → `OK` | 通过 |
| C1.5 | `git push origin main` | exit 0；`1361d6a..2c006c3  main -> main` | 通过 |

说明：C1.2 的 `--ff-only` 之所以成立，是 captain 裁定 R1 让 t2 先 rebase 到 `origin/main`（1361d6a）；未使用 merge commit、未使用 `--force`、未改任何 git 配置。

## 2. C2 打 tag 并推送｜通过

| 步 | 命令 | 实际输出/退出码 | 判定 |
|---|---|---|---|
| C2.0 | `git tag -l 'v3.2.0'`、`git rev-parse -q --verify refs/tags/v3.2.0` | 均无输出（tag 不存在，不会重复创建同名 tag） | 通过 |
| C2.1 | `git tag -a v3.2.0 -m '大版本更新：PC/Android 安全边界与评测 readiness' -m '回退入口：Pages 用 git revert <候选SHA> 后 push 恢复 v3.1.1 代码；Android 需以相同 applicationId 与原签名证书重打新 tag 出包（versionCode 只能递增，不能回退旧包），v3.1.1 资产保留不删。'` | exit 0 | 通过 |
| C2.2 | `git rev-parse v3.2.0^{commit}` | `2c006c3ab8d6a5c55aee08b2271b702806abfa3d`（= 候选，tag 确实指向发布提交） | 通过 |
| C2.3 | `git tag -l --format='%(contents)' v3.2.0 \| sed '/^-----BEGIN/,$d'`（与 android.yml 同款截断） | 两段完整保留，空行分段；截断点 `-----BEGIN` 不在文本中，故两段都进入 notes | 通过 |
| C2.4 | `grep -c '大版本更新'` / `grep -c '回退入口'` | `1` / `1` | 通过 |
| C2.5 | `git push origin v3.2.0` | exit 0；`* [new tag]  v3.2.0 -> v3.2.0` | 通过 |
| C2.6 | `git ls-remote --tags origin v3.2.0` | `a0b6bd85727c34f8ec228d03223d0acc4d9db9c6 refs/tags/v3.2.0`（这是 **tag 对象** SHA；其 `^{}` 解引用才是提交 `2c006c3`） | 通过 |

## 3. C3 等待双工作流｜通过

| 工作流 | run | 事件 / ref | headSha | 时间（UTC） | 结论 |
|---|---|---|---|---|---|
| 部署网站并刷新快照 | `46587908517`（**#72**） | push / `main` | `2c006c3ab8…` | 06:06:32 → 06:08:11 | **success** |
| 安卓安装包 | `46588020381`（**#7**） | push / `v3.2.0` | `2c006c3ab8…` | 06:07:24 → 06:11:12 | **success** |
| 部署网站并刷新快照 | `46588850524`（**#73**） | push / `main`（C5 证据提交） | `0c001ee1a4…` | 06:14:02 → 06:15:07 | **success** |
| 部署网站并刷新快照 | `46589996082`（**#74**） | push / `main`（C5 汇总提交） | `a9c8377710…` | 06:23:01 → 06:24:20 | **success** |

- `gh run watch 46588020381 --exit-status` → `WATCH_EXIT=0`，job `apk` 全部 17 个 step 均 ✓（含「单元测试」「打包并签名」「发布到 Releases」）。
- `gh run watch 46588850524 --exit-status` → `WATCH_EXIT=0`；`gh run watch 46589996082 --exit-status` → `WATCH_EXIT=0`（仅有 Node.js 20 弃用的既有 annotation，不影响结论）。
- 推送前 `gh run list --limit 6` 确认无 in-flight run；发布期间无 stale 分支、无 cancel。
- Pages 部署内容证据（每次 run 的 `actions/deploy-pages@v4` 步骤）：#72 `"pages_build_version": "2c006c3ab8d6a5c55aee08b2271b702806abfa3d"`；#73 `"pages_build_version": "0c001ee1a421a43d1b3c9948ed7864e263f14229"`；#74 `"pages_build_version": "a9c8377710592c72b1f89e4ee9bc403ccd2586ec"`。三次均以 `Reported success!` 结束。

### 3.1 线上站点实测（run #72 / #73 / #74 之后三次采样结果一致）

| 检查 | 命令 | 实际值 |
|---|---|---|
| 首页 | `curl -o /dev/null -w '%{http_code}' https://pawsey0319.github.io/studying-roadmap/` | `200` |
| 新缓存号 | `curl -sS …/sw.js \| head -5` | 第 3 行 `const VER = 'lh-v3-17';` |
| 新 boot | `curl -sS …/index.html \| grep boot=` | 第 137 行 `<script type="module" src="src/main.js?boot=20261201v32"></script>`（命中 1 次） |
| 新增 PC 模块可访问 | 逐个 curl | `src/core/pc-evidence.js` 200、`pc-permissions.js` 200、`pc-tools.js` 200、`pc-client.js` 200、`src/main.js` 200、`config.json` 200 |

（正文 D1 组的完整 UI 冒烟由 t7 执行；此处只做发布负责人的发布后即时核对。）

## 4. C4 Android 实测证据｜通过

全部取自 run #7 的实际日志与 Release API，非推断：

| # | 检查项 | 实测输出 | 阈值 | 判定 |
|---|---|---|---|---|
| C4.1 | `patch-android.py` 入参 | `python3 patch-android.py "7" "3.2.7"`（日志行 1912，step「生成安卓工程」） | run_number=7、versionName=`3.2.<n>` | 通过 |
| C4.2 | 签名证书 SHA-256 | step「打包并签名」：`V2 Signer: certificate SHA-256 digest: 2eba62ea437c8ae35a11c87c0d2a04b8d70f7a1645017e95a8d53defa8af478b`（另有 SHA-1 `fb2f35b2…`、DN 全 Unknown） | 逐字等于 `2eba62ea…8af478b` | 通过 |
| C4.2b | 本地复验（补充） | 下载 APK 后 `~/Library/Android/sdk/build-tools/37.0.0/apksigner verify --print-certs lh-t6-apk.apk` → exit 0，输出同一 SHA-256 | 同上 | 通过 |
| C4.3 | versionCode | version.json `"versionCode": 7` | 整数且 >6 | 通过 |
| C4.4 | versionName | version.json `"versionName": "3.2.7"` | `3.2.<run_number>`（7） | 通过 |
| C4.5 | tag 字段 | version.json `"tag": "v3.2.0"` | = v3.2.0 | 通过 |
| C4.6 | sha256 / size 自洽 | version.json `sha256` = `3f0337dda29cc97fe197bde0d2b183ca046d7eaa3c6921a8ca7fbb35f713d383`、`size` = 4765873；本地下载后 `shasum -a 256` 同值、`ls -l` 同为 4,765,873 B；GitHub asset `digest` 亦同值 → **三方一致** | 完全一致 | 通过 |
| C4.7 | APK 下载 URL 可达 | `curl -o /dev/null -w '%{http_code} size=%{size_download}'` → `200`，`size=4765873` | 200 且大小一致 | 通过 |
| C4.8 | Release 标题 | `gh release view v3.2.0 --json name` → `学习路线 v3.2.0`（不含“大版本更新”，按 captain 裁定以正文体现为达标） | 标题或正文含 | 通过（正文命中） |
| C4.9 | **「大版本更新」三处** | ① tag 说明：`git tag -l --format='%(contents)' v3.2.0` 首段 `大版本更新：PC/Android 安全边界与评测 readiness`；② Release body 首行同文；③ version.json `notes` 首行同文 | 三处齐备 | 通过 |
| C4.10 | 「回退入口」三处 | tag 第二段 / Release body 第二段 / version.json notes 第二段，均以「回退入口：」开头并写明 Pages 用 `git revert <候选SHA>`、Android 用同签名新 tag 新 versionCode 出包、v3.1.1 资产保留不删 | 齐备 | 通过 |
| C4.11 | Release 状态 | `isDraft=false`、`isPrerelease=false`、`publishedAt=2026-12-01T06:11:08Z` | 已发布、非草稿 | 通过 |
| C4.12 | `--latest` 行为与旧资产 | `gh release list` → `学习路线 v3.2.0  Latest`；`学习路线 v3.1.1` 仍在列表第 2 位，`gh release view v3.1.1 --json assets` → `learning-hub-3.1.6.apk` 4,771,851 B `sha256:f3b3cbe8…fec9f377`、`version.json` 428 B `sha256:8b5ab277…0a2854d`，**两个资产均 uploaded、未删除** | v3.1.1 Release 与 APK/version.json 资产未删 | 通过 |
| C4.13 | 更新通道切到 v3.2.0 | `curl -sSL https://github.com/pawsey0319/studying-roadmap/releases/latest/download/version.json` → HTTP 200，正文即上面 version.json（versionCode 7 / 3.2.7 / tag v3.2.0） | latest 指针指向 v3.2.0 | 通过 |
| C4.14 | 远端 tag 未被改写 | `git ls-remote --tags origin`：v3.0.0/3.0.1/3.0.2/3.1.0/3.1.1/3.2.0 全在，v3.1.1 `^{}` = `56811f5`（原样），v3.2.0 `^{}` = `2c006c3` | 旧 tag 未动 | 通过 |

关于 `--latest`：该参数只把 `latest` 指针移到 `v3.2.0`，**不删除、不改写** v3.1.1 的 Release 与资产；v3.1.1 仍可被 `releases/tags/v3.1.1/download/...` 直接访问，回退入口保留。

## 5. C5 证据提交与汇总｜通过

| 步 | 命令 | 实际输出 | 判定 |
|---|---|---|---|
| C5.0 | 8 份报告就位 | `docs/release/reports/`：t2-baseline.md 14238B、t3-unit-static.md 14388B、t4-rollback-drill.md 12258B、t5-review.md 11470B、t8-preeflight.md 9339B、t9-assets.md 11207B、t10-ui.md 15707B、t11-pc-service.md 17372B | 通过 |
| C5.1 | `git add docs/release/reports/*.md docs/release/v3.2-runbook.md docs/release/v3.2-acceptance.md` | 10 项 staged：8 个 `A` + 2 个 `M` | 通过 |
| C5.2 | `git diff --cached --check` | 无输出，exit 0 | 通过 |
| C5.3 | 越界自检 | `git diff --cached --name-only \| grep -vE '^(docs/release/reports/\|docs/release/v3\.2-(runbook\|acceptance)\.md$)'` → 无输出；`NON_DOC_COUNT=0` | **未改任何代码文件** | 通过 |
| C5.4 | `git commit -m '发布验收证据 v3.2' -m '<文档修正说明>'` | `[main 0c001ee]`，`10 files changed, 1484 insertions(+), 2 deletions(-)`；SHA=`0c001ee1a421a43d1b3c9948ed7864e263f14229` | 通过 |
| C5.5 | `git push origin main` | `2c006c3..0c001ee  main -> main`；`git ls-remote origin refs/heads/main` = `0c001ee1a421a43d1b3c9948ed7864e263f14229` | 通过 |
| C5.6 | 提交后工作区 | `git status --porcelain` 无输出（完全干净） | 通过 |
| C5.7 | 证据提交未改代码 | `git diff --stat 2c006c3..HEAD` 仅 `docs/release/reports/*`（8 个）+ `v3.2-acceptance.md`(2 行) + `v3.2-runbook.md`(4 行) | 通过 |
| C5.8 | 追加式证据补充（证据提交已在 attempt 2 push 前存在，captain 复核**已验收**；本次仅按 captain 指示把 C3/C4/C5 实测值与 run #73/#74 写入报告，属新增文档，不改动既有证据） | 见右 | 补充 |
| C5.9 | `git add docs/release/reports/t6-release.md docs/release/v3.2-acceptance-report.md` → `git commit -m '汇总 v3.2 验收报告'` | 2 files changed, 249 insertions(+)，0 deletions；SHA=`a9c8377710592c72b1f89e4ee9bc403ccd2586ec`；`git status --porcelain` 空 | 通过 |
| C5.10 | `git push origin main` | `0c001ee..a9c8377  main -> main`；`git ls-remote origin refs/heads/main` = `a9c8377710592c72b1f89e4ee9bc403ccd2586ec` | 通过 |
| C5.11 | 汇总提交未越界 | 仅新增 `reports/t6-release.md` 与 `v3.2-acceptance-report.md` 两个文档，`OUT_OF_SCOPE_COUNT=0`，无任何代码/配置/阈值改动 | 通过 |
| C5.12 | 汇总提交触发的 Pages | run **#74** `46589996082`，headSha `a9c8377…`，06:23:01Z→06:24:20Z，**success**；`"pages_build_version": "a9c8377710592c72b1f89e4ee9bc403ccd2586ec"`、`Reported success!` | 通过 |

> C5 的说明：runbook C5 步骤是「提交验收证据 + 生成汇总报告」两次提交。attempt 2 实际完成的是**三次提交**——`0c001ee`（8 份报告 + U-005 勘误，captain 已独立复核）、`a9c8377`（t6 报告与汇总报告）。第三次是为响应 captain「补齐 t6 报告 + 生成汇总 + commit/push」的明确指示，未 amend、未 force push、未新分支。

### 5.1 U-005 命令勘误（captain 裁定，随 C5 一并提交）

| 项 | 内容 |
|---|---|
| 缺陷 | runbook U5 / acceptance U-005 原命令 `git grep -nI -E '…' 56811f5..HEAD -- …`：`git grep` 的 `<rev>` 只接受**单个提交引用**，不支持 `A..B` 区间 → 任何基准下必然 `exit=128`（`fatal: unable to resolve revision`），阈值 `exit=1` 永不可达。captain 已独立复现。 |
| 修正 | 改为 `git diff -U0 1361d6a5ebc54cdbb4e3fbd55cb3c8dd8f6c43f3..HEAD -- ':!docs/release/reports/*' \| grep -E '^\+' \| grep -E '<原模式串>'`，并在两文档各加「勘误（2026-12-01，captain 裁定）」说明。 |
| 未改动 | 扫描 ERE 模式串、阈值（0 匹配 + 末条 grep exit=1）、基准口径之外的任何指标均未改动；未改任何代码文件。 |
| 复跑验证 | 修正后命令实测 `U5_EXIT=1`（0 匹配）——通过。 |
| 定性 | **证据按 captain 裁定等价实现采集，文档事后修正**（t3 报告 §U-005 已记录原始 exit=128 与根因）。 |

## 6. 是否需要回退｜否

E 章节回退**未触发**：双 workflow success、证书/SHA/版本号/资产全部达标。回退能力已在 t4 演练验证可用（revert `90f360ac` + `git diff --quiet 1361d6a HEAD` exit=0 + 324/324 文件 cmp 一致 + E1/E2 版本串核对），本次发布未削弱该能力：v3.1.1 tag `^{}` 仍指向 `56811f5`，v3.1.1 Release 与两个资产完整保留。

## 7. 红线自检

| 红线 | 是否触碰 |
|---|---|
| force push（`--force`/`-f`/`+` refspec） | 未使用 |
| 删除旧 tag / 旧 Release 资产 | 未删除（6 个 tag、2 个 release 全在） |
| 修改验收阈值 / 跳过用例 | 未修改（U-005 仅修命令语法，阈值与模式串原样，已如实记录） |
| 修改代码文件 | 未修改（C5 越界自检 `NON_DOC_COUNT=0`） |
| 改 git 配置（含 user.name/email） | 未修改（committer 由主机名自动推断，git 已提示） |
| `git commit --amend` | 未使用 |
| 安装 CloudBase CLI / `login` / 充值 | 未执行 |
| 打印密钥 | 未打印（日志中仅有 `GH_TOKEN: ***`） |

## 8. 遗留与下游

- **t7（D1 正式网页冒烟）**：线上已就位（boot=20261201v32 / lh-v3-17 / pc-* 模块 200），待 t7 做完整无头 Chrome 冒烟与 lh-ai CORS 复验。
- **t12（D2 Android 核验）**：本报告 C4 已给出证书——但按 runbook D2-001/D2-002 要求，t12 需**独立重下 APK 并以 `apksigner` 亲验**（本报告 §4 C4.2b 的本地复验仅作 t6 侧补充证据，不能替代 t12 判定）。
- **真机体验**：安装、系统授权文案、覆盖升级、网络联调由真人按 acceptance 末尾 10 条清单完成，模型不代劳、不声称通过。
