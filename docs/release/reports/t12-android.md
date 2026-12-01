# t12 发布后 Android Release 与更新通道核验（runbook 章节 0 / D2 组）

- 任务：t12；执行成员：exec-e；attempt_id：`aabebb42-5451-4abe-9001-6e790c0c333d`
- 时间：本地 2026-12-01 14:37–14:46 CST / UTC 2026-12-01T06:37Z–06:46Z
- 工作区：`/Users/pawsey/Desktop/学习/learning-hub`（进入时 HEAD=`d0bd2c1`，main，`git status --porcelain` 零输出）
- 工具：git 2.54.0 (Apple Git-157)；gh（账号 pawsey0319）；`~/Library/Android/sdk/build-tools/37.0.0/apksigner`（**apksigner 0.9**，wrapper sha256 `b47549e373b895ce6ca620d0c7887e674d9615ffa837a86ac601dcfd04adb0f0`，build-tools `Pkg.Revision=37.0.0`）；`java` = Temurin OpenJDK 25.0.5+8；`aapt2`、`unzip`、`shasum`、`curl`
- 前置：t6 已发布完成（C1–C5 通过）；本任务依据 acceptance.md D2 组与 runbook D2.1–D2.3 执行，**只读**，未回退、未改任何云端配置、未 push、未打 tag、未改任何已跟踪文件。

> **口径说明（重要）**：`apksigner` 不在 `PATH`，必须用绝对路径调用；`--print-certs` 对单个 APK 输出 4 行（DN / SHA-256 / SHA-1 / MD5），且 **build-tools 36 输出前缀为 `Signer #1`、37 为 `V2 Signer`**。本报告统一固定 37.0.0，取值时只锚 `certificate SHA-256 digest`（不锚 `V2 Signer` 前缀），先用 `grep -c .` 判命中行数再取值，以确保「签名不符」与「取值/工具异常」在记录里可区分。stderr 的 `WARNING: A restricted method in java.lang.System has been called` 等 4 行为 Java 25 对 `apksigner.jar` 的原生访问告警，`verify_exit=0`，**非失败**。

## 0. 关键标识速查

| 项 | 值 | 来源 |
|---|---|---|
| 发布候选 SHA（t2/T6） | `2c006c3ab8d6a5c55aee08b2271b702806abfa3d` | t6 报告 |
| tag 名 / tag 对象 / 指向提交 | `v3.2.0` / `a0b6bd85727c34f8ec228d03223d0acc4d9db9c6` / `2c006c3ab8d6a5c55aee08b2271b702806abfa3d` | `git rev-parse`、`git ls-remote` |
| v3.1.1 tag 指向提交 | `56811f5815f757250f897b8d25dde0761635fced` | `git rev-parse v3.1.1^{commit}` |
| 发布后 main（当前 HEAD） | `d0bd2c11b15761afa2fd2c67feae2dd714a77659` | `git rev-parse HEAD` |
| Android run | **#7** `46588020381`，ref `v3.2.0`，success | `gh run list/view` |
| APK | `learning-hub-3.2.7.apk`，**4,765,873 B**，SHA256 `3f0337dda29cc97fe197bde0d2b183ca046d7eaa3c6921a8ca7fbb35f713d383` | 本地重下实测 |
| version.json | **603 B**，SHA256 `b3d4a3e11fa3d0584a3be109b9d6a934d09bab5a84ad6e21f26f801df4e0eeb1` | 本地重下实测 |
| 证书 SHA-256 | `2eba62ea437c8ae35a11c87c0d2a04b8d70f7a1645017e95a8d53defa8af478b` | 本任务**对 v3.2.0 新 APK 重跑** |

## 1. D2-001 签名｜通过

对**重新下载的 v3.2.0 新 APK**（非 v3.1.1 备份件）执行：

```bash
APKSIGNER="$HOME/Library/Android/sdk/build-tools/37.0.0/apksigner"
APK=/tmp/lh-t12/learning-hub-3.2.7.apk
OUT=$("$APKSIGNER" verify --print-certs "$APK" 2>/dev/null | grep -i "certificate SHA-256 digest")
MATCHES=$(printf '%s\n' "$OUT" | grep -c .)
GOT=$(printf '%s\n' "$OUT" | awk '{print $NF}' | head -1)
```

| 项 | 实际值 |
|---|---|
| `apksigner version` | `0.9`（exit=0） |
| `verify --print-certs` 退出码 | **0** |
| `matches`（SHA-256 digest 命中行数） | **1**（无多签名） |
| `got` | `2eba62ea437c8ae35a11c87c0d2a04b8d70f7a1645017e95a8d53defa8af478b` |
| 阈值（exactly） | `2eba62ea437c8ae35a11c87c0d2a04b8d70f7a1645017e95a8d53defa8af478b` |
| **判定** | **MATCH（逐字符相等）** |

`--print-certs` 完整 stdout 4 行：

```
V2 Signer: certificate DN: CN=Unknown, OU=Unknown, O=Unknown, L=Unknown, ST=Unknown, C=Unknown
V2 Signer: certificate SHA-256 digest: 2eba62ea437c8ae35a11c87c0d2a04b8d70f7a1645017e95a8d53defa8af478b
V2 Signer: certificate SHA-1 digest: fb2f35b276bdfbd53f382a31ddd76e4338308df1
V2 Signer: certificate MD5 digest: 2c9d4d2eacb25187cdcd46eacf676b55
```

stderr（仅警告，`verify_exit=0`）：

```
WARNING: A restricted method in java.lang.System has been called
WARNING: java.lang.System::loadLibrary has been called by org.conscrypt.NativeLibraryUtil in an unnamed module (file:/Users/pawsey/Library/Android/sdk/build-tools/37.0.0/lib/apksigner.jar)
WARNING: Use --enable-native-access=ALL-UNNAMED to avoid a warning for callers in this module
WARNING: Restricted methods will be blocked in a future release unless native access is enabled
```

**权责边界**：v3.1.1 备份件（`~/.config/learning-hub/release-backup-v3.1.1/learning-hub-3.1.6.apk`）同步复跑亦为同一值 `2eba62ea…f478b`，但那只是**基线自证**，不作为本次验收证据；上述判定完全来自对 v3.2.0 新 APK 的重新计算。

## 2. D2-002 version.json 一致｜通过

下载方式：`gh release download v3.2.0 --dir /tmp/lh-t12 --pattern learning-hub-3.2.7.apk --pattern version.json`（exit=0）。

| # | 字段 | 实际值 | 阈值 | 判定 |
|---|---|---|---|---|
| 1 | `versionCode` | `7`（JSON 类型 int，非 bool） | 整数且 `>6` | 通过 |
| 2 | `versionName` | `"3.2.7"`，匹配 `3.2.<n>` 且 `<n>`=7 = `versionCode` | `3.2.<同一 run_number>` | 通过 |
| 3 | `tag` | `"v3.2.0"` | `=v3.2.0` | 通过 |
| 4 | `sha256` | `3f0337dda29cc97fe197bde0d2b183ca046d7eaa3c6921a8ca7fbb35f713d383`（64 位 hex）；APK 实算 `3f0337dda29cc97fe197bde0d2b183ca046d7eaa3c6921a8ca7fbb35f713d383` | 与 APK 实算一致 | 通过 |
| 5 | `size` | `4765873`；APK 实测 `4765873` B | 与文件大小一致 | 通过 |

`version.json` 全文（603 B）：

```json
{
 "versionCode": 7,
 "versionName": "3.2.7",
 "tag": "v3.2.0",
 "url": "https://github.com/pawsey0319/studying-roadmap/releases/download/v3.2.0/learning-hub-3.2.7.apk",
 "sha256": "3f0337dda29cc97fe197bde0d2b183ca046d7eaa3c6921a8ca7fbb35f713d383",
 "size": 4765873,
 "notes": "大版本更新：PC/Android 安全边界与评测 readiness\n\n回退入口：Pages 用 git revert <候选SHA> 后 push 恢复 v3.1.1 代码；Android 需以相同 applicationId 与原签名证书重打新 tag 出包（versionCode 只能递增，不能回退旧包），v3.1.1 资产保留不删。",
 "date": "2026-12-01"
}
```

补充交叉核验（非阈值要求，仅加固）：

- APK 内 `AndroidManifest`（`aapt2 dump badging`）：`package: name='io.github.pawsey0319.learninghub' versionCode='7' versionName='3.2.7'`——与 version.json 一致，证明 version.json 未写错。
- `unzip -t learning-hub-3.2.7.apk` exit=0，`No errors detected`——APK 传输/存储完整，非截断包。
- 三方一致：GitHub asset digest `sha256:3f0337dd…d383` = 本地实算 = version.json 内置值。

## 3. D2-003 Release 说明与旧资产｜通过

### 3.1 v3.2.0

| 项 | 实际值 | 判定 |
|---|---|---|
| `name` | `学习路线 v3.2.0` | 与 android.yml:102 `--title "学习路线 ${{ github.ref_name }}"` 一致 |
| `tagName` | `v3.2.0` | 通过 |
| `isDraft` / `isPrerelease` | `False` / `False` | 通过 |
| `publishedAt` | `2026-12-01T06:11:08Z` | 通过 |
| `body` 含「大版本更新」 | **True** | 通过 |
| `body` 含「回退入口」 | **True** | 通过 |
| `assets` | 2 个：`learning-hub-3.2.7.apk`（4,765,873 B，state=uploaded）、`version.json`（603 B，state=uploaded） | 通过 |
| `latest` 指针 | `gh api repos/.../releases/latest` → `v3.2.0` / `学习路线 v3.2.0` | 通过（`--latest` 已指向 v3.2.0） |

**判据细节（按 captain 指示核实）**：「大版本更新」出现在 **body 正文**，标题 `学习路线 v3.2.0` 本身不含该词——这与 android.yml:102 的 `--title` 模板一致，属预期行为，非缺陷。body 全文：

```
大版本更新：PC/Android 安全边界与评测 readiness

回退入口：Pages 用 git revert <候选SHA> 后 push 恢复 v3.1.1 代码；Android 需以相同 applicationId 与原签名证书重打新 tag 出包（versionCode 只能递增，不能回退旧包），v3.1.1 资产保留不删。

---
已经装了旧版的：打开 App 会提示更新，点“立即更新”即可。第一次安装：下载 APK 后在手机上打开，允许“安装未知应用”。
```

### 3.2 v3.1.1（旧版本必须仍在）

| 项 | 实际值 | 判定 |
|---|---|---|
| `name` | `学习路线 v3.1.1` | 通过 |
| `tagName` / `isDraft` | `v3.1.1` / `False` | 通过 |
| `assetCount` | **2**（与 exec-b 记录的基线一致，未删改） | 通过 |
| `learning-hub-3.1.6.apk` | 4,771,851 B，state=uploaded，digest `sha256:f3b3cbe8015bbb3309d0b8f96e016daf0f1eaadf24ded35fb3b95140fec9f377` | 通过 |
| `version.json` | 428 B，state=uploaded，digest `sha256:8b5ab27746fc7e187db9a397422c9d8c35e2f849a4629bc5bb17d846b0a2854d` | 通过 |

两资产的 size 与 digest 与 t9 备份基线（`4,771,851 B` / `f3b3cbe8…fec9f377`；`428 B` / `8b5ab277…0a2854d`）**逐项相同**，未被删除或替换。

### 3.3 资产可下载性（HTTP 实测，非仅元数据）

| URL | http |
|---|---|
| `releases/download/v3.1.1/learning-hub-3.1.6.apk` | **200** |
| `releases/download/v3.1.1/version.json` | **200** |
| `releases/download/v3.2.0/learning-hub-3.2.7.apk` | **200** |

### 3.4 App 更新通道（`latest/download/version.json`）

App 打开时读取的稳定 URL `https://github.com/pawsey0319/studying-roadmap/releases/latest/download/version.json`：

- `http=200`，`size_download=603`，最终重定向到 `release-assets.githubusercontent.com/...filename=version.json`（正常 CDN 跳转）
- 内容 SHA256 = `b3d4a3e11fa3d0584a3be109b9d6a934d09bab5a84ad6e21f26f801df4e0eeb1`
- 与 Release 内 `version.json` asset **`cmp` 逐字节相同**（IDENTICAL）
- 内容为 v3.2.0 / versionCode 7 / versionName 3.2.7

**结论：更新通道已指向 v3.2.0，App 打开即会提示升级到 3.2.7。**

## 4. D2-004 Actions 成功｜通过

`gh run list --workflow android.yml --limit 5 --json databaseId,conclusion,headSha,headBranch,createdAt,displayTitle`（exit=0）：

| run | conclusion | ref | headSha | createdAt |
|---|---|---|---|---|
| **46588020381** | **success** | **v3.2.0** | `2c006c3ab` | 2026-12-01T06:07:24Z |
| 42870185659 | success | v3.1.1 | `56811f581` | 2026-11-10T17:57:19Z |
| 42747596882 | success | v3.1.0 | `b95772ede` | 2026-11-10T03:09:42Z |
| 42026277747 | success | v3.0.2 | `f9cfc961a` | 2026-11-05T12:20:21Z |
| 42012460078 | success | v3.0.1 | `226543ee3` | 2026-11-05T10:38:59Z |

对应 tag run `46588020381` 详情：`number=7`、`attempt=1`、`status=completed`、`conclusion=success`、`event=push`、`workflowName=安卓安装包`、`headBranch=v3.2.0`、`headSha=2c006c3ab8d6a5c55aee08b2271b702806abfa3d`、`updatedAt=2026-12-01T06:11:12Z`；job `apk` conclusion=success，**17 个 step 全部 success，非成功 step 数 = 0**。

**证书打印成功**（run 日志原文，脱敏无关，仅证书摘要）：

```
apk  打包并签名  apksigner verify --print-certs "$APK" | head -3
apk  打包并签名  V2 Signer: certificate SHA-256 digest: 2eba62ea437c8ae35a11c87c0d2a04b8d70f7a1645017e95a8d53defa8af478b
```

CI 打印值与本地对下载 APK 重算值 **逐字符相同**，两条独立路径互证。

run 日志中版本入参亦实测确认（非推断）：`python3 patch-android.py "7" "3.2.7"`，生成的 `version.json` 为 `"versionCode": int("7"), "versionName": "3.2.7", "tag": "v3.2.0"` → 实测 versionCode=7，**不是假定为 7**。

## 5. D2-005 候选一致｜通过

| 项 | 实际值 | 阈值 | 判定 |
|---|---|---|---|
| `git rev-parse HEAD` | `d0bd2c11b15761afa2fd2c67feae2dd714a77659` | 与 t6 报告的发布后 main 一致 | 通过 |
| `git rev-parse --abbrev-ref HEAD` | `main` | — | — |
| `git rev-parse v3.2.0^{commit}` | `2c006c3ab8d6a5c55aee08b2271b702806abfa3d` | = t6 发布候选 SHA | **通过** |
| `git rev-parse v3.2.0`（tag 对象） | `a0b6bd85727c34f8ec228d03223d0acc4d9db9c6` | = t6 记录 | 通过 |
| `git ls-remote --tags origin v3.2.0 v3.2.0^{}` | `a0b6bd8…  refs/tags/v3.2.0` / `2c006c3…  refs/tags/v3.2.0^{}` | 远端与本地一致 | 通过 |
| `git rev-parse v3.1.1^{commit}` | `56811f5815f757250f897b8d25dde0761635fced` | 旧版本 tag 未被移动 | 通过 |
| `git status --porcelain` | 零输出 | 工作区干净 | 通过 |

**关于 HEAD 与候选 SHA 的关系（如实说明）**：当前 `HEAD=d0bd2c1` 不等于发布候选 `2c006c3`，原因是发布后另有 3 个**仅改文档**的提交：

```
d0bd2c1 补全 v3.2 发布与验收报告实测值
a9c8377 汇总 v3.2 验收报告
0c001ee 发布验收证据 v3.2
```

核验：`git log --format='%H' 2c006c3..HEAD -- . ':(exclude)docs/release/'` → **0 个提交**；`git diff --stat 2c006c3..HEAD` → 12 个文件全部位于 `docs/release/` 下（t2/t3/t4/t5/t6/t8/t9/t10/t11 报告 + acceptance-report + acceptance.md/runbook.md 两处命令勘误），**零非文档改动**。因此候选一致性以 **tag `v3.2.0^{commit}` = `2c006c3`** 为准，该值精确等于 t6 发布候选 SHA；HEAD 的差异为发布后纯文档提交，不影响发布内容一致性。

## 6. D2 组总判定

| 验收项 | 结论 |
|---|---|
| D2-001 签名（exactly 基线值） | **通过**（对新 APK 重跑，matches=1，MATCH） |
| D2-002 version.json 一致（5 字段） | **通过** |
| D2-003 Release 说明与旧资产 | **通过**（body 含两段、v3.1.1 两资产未删、latest 指向 v3.2.0） |
| D2-004 Actions 成功 | **通过**（run #7 success，17/17 step，证书打印成功） |
| D2-005 候选一致 | **通过**（`v3.2.0^{commit}`=`2c006c3`=发布候选） |

**D2 组 5/5 通过，无 `[STOP]`。**

## 7. 留给真人的验证项（模型未验证，不得视为已通过）

以下为 acceptance.md「给真人的最终体验清单」中与 Android/Release 直接相关者。**本报告不对其作任何通过声明**，模型仅完成只读的发布物与通道核验：

1. 在 Android 真机安装 `learning-hub-3.2.7.apk`，确认系统安装器显示签名指纹正常、并能**覆盖安装**在 v3.1.1 之上（versionCode 7 > 6 是覆盖的**必要条件**，非充分条件；实际覆盖结果须真机确认）。
2. 首次请求录音/屏幕权限时核对系统授权文案，再取消授权，确认安全停止。
3. 在微信或浏览器中主动授权单帧咨询，确认来源、目的地与发送前预览清晰。
4. 撤权、锁屏、切后台后确认不再发送旧画面且资源释放。
5. 打开 App 的「更新检查」，确认真机显示的版本号/更新说明/下载大小与 version.json 相符并可实际下载安装。
6. 必要时按回退入口恢复 v3.1.1（Pages 用 `git revert <候选SHA>`；Android 需同签名新 run_number 出包，versionCode 只能递增）。

## 8. 约束遵守与清理

- 全程**只读**：未 push、未打 tag、未删/改任何 Release 与资产、未改云端配置、未 checkout/reset/stash/commit、未改任何已跟踪文件（唯一写入为本报告 `docs/release/reports/t12-android.md`）。
- 未打印任何密钥/令牌/keystore 密码；签名部分仅输出公开的证书摘要。
- 临时目录 `/tmp/lh-t12/`（APK、version.json、upd.json、签名 stdout/stderr、run 日志）由 `realpath` 核对为 `/private/tmp/lh-t12` 后 `rm -rf` 删除，`test -e` 退出码 1 确认已清除。
- 任务结束时 `git status --porcelain` 仅含本报告（未跟踪），仓库 HEAD 与分支未变。
