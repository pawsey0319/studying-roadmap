# learning-hub v3.2 发布终审与真人体验交付

- 任务：t13（发布终审）
- 审查工作目录：`/Users/pawsey/Desktop/学习/learning-hub`
- 终审结论：**发布成功（PASS），无需回退**
- 发布版本：`versionName=3.2.7`，`versionCode=7`
- Git tag：`v3.2.0`
- 发布候选提交：`2c006c3ab8d6a5c55aee08b2271b702806abfa3d`
- tag 对象：`a0b6bd85727c34f8ec228d03223d0acc4d9db9c6`
- tag 指向提交：`2c006c3ab8d6a5c55aee08b2271b702806abfa3d`
- 发布后 main：`d0bd2c11b15761afa2fd2c67feae2dd714a77659`；候选之后仅有 `docs/release/` 文档提交，零非文档改动。
- Android APK：`learning-hub-3.2.7.apk`，4,765,873 bytes
- APK SHA256：`3f0337dda29cc97fe197bde0d2b183ca046d7eaa3c6921a8ca7fbb35f713d383`
- version.json SHA256：`b3d4a3e11fa3d0584a3be109b9d6a934d09bab5a84ad6e21f26f801df4e0eeb1`
- Android Actions：run `46588020381`（Android #7，ref `v3.2.0`，success，17/17 steps success）
- Pages 发布部署：run `46587908517`（Pages #72，headSha 为候选 SHA，success）；随后仅文档提交触发的 Pages #73/#74/#75 亦 success，未改变线上产品内容。

## 1. 发布后 D1/D2 终审

### D1｜正式网页冒烟：通过（5/5）

来源：`docs/release/reports/t7-web-smoke.md`。

- D1-001：正式站 HTTP `200`，curl exit=0。
- D1-002：线上 `index.html` 命中 `boot=20261201v32` 1 次；`index.html`、`sw.js`、`src/main.js`、PC 模块、设置模块等 7/7 文件与候选 `2c006c3` blob 逐字节一致；线上 `sw.js` 为 `lh-v3-17`。
- D1-003：无头 Chrome 桌面 1280×900 与手机 390×844 各遍历 15 条路由；两视口 console errors 均为 0、无横向溢出、设置 8 个分区可见、手机 8/8 折叠、PC 卡 `#pcPanel.hidden=true` 且无“已连接”、空输入返回错误而非成功、搜索框不自动聚焦。
- D1-004：正式 `lh-ai` OPTIONS HTTP `204`，`access-control-allow-origin` 精确匹配 `https://pawsey0319.github.io`。
- D1-005：候选部署 run #72 `46587908517` success 且 `headSha=2c006c3ab8d6a5c55aee08b2271b702806abfa3d`；最新 Pages runs 为 docs-only 提交，非文档改动数为 0。

t7 还复核 P 连通性：GitHub 登录有效、lh-ai 返回业务层 401 而非 404/5xx、Pages 200/CORS 204；无欠费或环境停用证据。

### D2｜Android Release 与更新通道：通过（5/5）

来源：`docs/release/reports/t12-android.md`。

- D2-001：对重新下载的 v3.2.0 APK 用绝对路径 `/Users/pawsey/Library/Android/sdk/build-tools/37.0.0/apksigner` 独立复验，verify exit=0、SHA 命中 1 行；证书 SHA256 **精确等于** `2eba62ea437c8ae35a11c87c0d2a04b8d70f7a1645017e95a8d53defa8af478b`。
- D2-002：version.json 实测 `versionCode=7>6`、`versionName=3.2.7`、`tag=v3.2.0`；JSON 内 sha256/size 与 APK 本地实算/文件大小完全一致，GitHub asset digest 三方一致；aapt2 manifest 交叉一致，unzip exit=0。
- D2-003：v3.2.0 Release 非草稿、latest 指向 v3.2.0；正文含“大版本更新”和“回退入口”。tag 说明、Release body、version.json notes 三处均包含两段说明。v3.1.1 Release 仍存在，旧 APK/version.json 两项资产均 HTTP 200、大小和 SHA 与 t9 基线一致。
- D2-004：Android run #7 `46588020381` success，ref `v3.2.0`、headSha 为候选 SHA，job apk 17/17 steps success，日志证书摘要与本地复验逐字符一致；日志实际入参为 `patch-android.py "7" "3.2.7"`。
- D2-005：`git rev-parse v3.2.0^{commit}`、远端 tag 解引用均为候选 SHA；`v3.1.1^{commit}` 未移动；当前 HEAD 与候选的差异仅 `docs/release/` 文档提交，零非文档改动，工作区干净。
- 更新通道 `latest/download/version.json` HTTP 200，内容与 Release asset 逐字节相同，指向 v3.2.0/versionCode 7/3.2.7。

## 2. 全部验收组汇总

| 组别 | 结果 | 关键证据 |
|---|---|---|
| U 单元/静态/泄露 | **通过** | Node 256/256；Python 68/68；14 个改动 JS/MJS `node --check` 全 0；diff check 0；U-005 等价密钥扫描 0 匹配；候选一致 |
| W 浏览器 UI | **通过** | 桌面/手机真实路由 console error=0、无溢出；设置/PC 卡/手机折叠/搜索焦点均达标；清理完成 |
| S PC 服务安全 | **通过** | 错 token、Origin、路径、symlink、未授权执行、撤权迟到请求均拒绝；token 不出 stdout/stderr；服务与临时资源清理 |
| B 回退演练 | **通过** | v3.1.1 Node 243/243；候选还原 324/324 cmp；revert `90f360ac109d02296f6fbfef7e633081fc91dfad`；`git diff --quiet 1361d6a HEAD` exit=0 |
| P 外部服务预检 | **通过** | GitHub/Actions 正常；lh-ai OPTIONS 204、业务层 401；正式站 200/CORS 精确；DeepSeek 最小只读请求 200；无欠费/停用证据 |
| D1 正式网页 | **通过 5/5** | 见 §1 D1 |
| D2 Android/更新通道 | **通过 5/5** | 见 §1 D2 |

前置 t5 已审定 U/W/S/B/P 全部通过并准予发布；t6 C1–C5 全部通过，t7/t12 D1/D2 全部通过。所有发布硬门槛满足，**不执行回退**。

## 3. 回退入口（保留，不代表本次触发）

### Pages/代码

候选提交为 `2c006c3ab8d6a5c55aee08b2271b702806abfa3d`。紧急回退按 runbook E：在干净工作区对 `main` 执行普通 `git revert 2c006c3ab8d6a5c55aee08b2271b702806abfa3d`，检查 `git diff --check` 与全量测试后，普通 push `main`，禁止 force push；网页版本串从 `lh-v3-17` 回到 `lh-v3-16`、boot 从 `20261201v32` 回到 `20261111b`，旧 cache 按 `sw.js` 清理机制淘汰。t4 已演练 revert 结果：`90f360ac109d02296f6fbfef7e633081fc91dfad`，回退树与候选父提交逐字节相同。

### Android

不得删除 v3.2.0 Release/资产，不得复用旧 versionCode。以 v3.1.1 代码串和相同 applicationId/签名证书创建新的 tag，使用更高的 GitHub Actions run_number 生成 `3.1.<新run_number>` 包，确保新 `versionCode` 继续递增；更新 version.json 后发布新 Release。v3.1.1 原 Release、APK `learning-hub-3.1.6.apk` 与 version.json 已保留，可直接作为资产回退入口。

## 4. 给真人的最终体验清单（模型未代验）

以下原文来自 `docs/release/v3.2-acceptance.md`，模型验收不等于真实设备/真人体验通过：

1. 在桌面浏览首页、路线、搜索、工作台和设置，确认设置控件可见。
2. 确认 PC 工具卡默认显示未连接/不可用，不会假装执行。
3. 在手机宽度浏览搜索和设置，确认无横向滚动且设置默认折叠。
4. 安装 v3.2 APK，确认系统显示签名一致并可覆盖 v3.1.1。
5. 在 Android 首次请求录音/屏幕权限时核对系统授权文案，再取消授权确认安全停止。
6. 在微信或浏览器中主动授权单帧咨询，确认来源、目的地和发送前预览清晰。
7. 撤权、锁屏、切后台后确认不再发送旧画面且资源释放。
8. 打开 App 更新检查，确认 version.json 显示 v3.2、大版本更新说明和正确下载大小。
9. 确认旧 APK/Release 资产仍可找到，必要时按回退入口恢复 v3.1.1。
10. 只报告真实设备/真人体验；不要把模型自动验收报告中的 mock 或静态通过当作质量结论。

## 5. 已知不阻塞项

- 不存在方向的深链仍可能触发 `src/ui/tree.js:126` 的既有 `undefined.id` TypeError；基线与候选逐字相同，真实方向路径 0 error，建议后续增加空值保护。
- U-005 原 `git grep A..B` 命令是手册缺陷；C5 已以等价 `git diff` 扫描修正文档，阈值和模式串未放宽。
- Pages 因 `main` 上的 docs-only 提交产生多次成功部署，线上产品文件与候选逐字一致，不触发回退。

**最终判定：v3.2.0 发布成功；Android 版本 3.2.7/versionCode 7，PC Pages 与 Android 均通过模型验收；等待真人按 §4 实际体验。**
