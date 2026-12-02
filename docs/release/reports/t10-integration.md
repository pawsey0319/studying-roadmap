# t10 集成与双端验收报告（v3.3）

- 任务：t10 — 集成与双端验收：九项需求共存、全量回归、双端浏览器实测、README 统一收口
- 执行：exec-b（attempt 3，attempt_id `38f8db59-3ba2-429a-b5d1-20f9935b2031`）
- 日期：2026-12-02
- 结论：**集成通过，R2 部分通过**。Node 全量 357 pass / 0 fail，`git diff --check` 无输出，桌面与手机双端关键路由横向溢出 0、console error 0。R1/R3/R4/R5/R6/R7/R8/R9 通过；**R2 判定「部分通过」**（登录时迁移与恢复已通，登录后修改不同步，缺口已派生 t23 由 exec-a 修复，见 §3）。真机手势、震动、微信/QQ 真实登录、CloudBase 控制台配置**未验证，留给用户**（见 §7）。

> **证据来源与分工（必读）**
> - **浏览器双端实测数据全部来自 captain 独立复现，2026-12-02 12:20–12:55**，本报告未重跑浏览器全矩阵（captain 明确要求不重跑）。
> - 本席位（exec-b，attempt 3）独立重跑的是**不涉及浏览器的部分**：Node 全量回归、`git diff --check`、版本串、README 关键字核对，以及 R1/R4/R6/R7 的**源码静态核验**（见 §5）。
> - §6 的 INT-01/INT-02/OBS 条目来自 attempt 2（exec-e）记录，本席位对每一条做了**静态复核**并标注复核状态。
> - 凡本席位未亲自观测的数字，均标注「captain 实测」，不冒充本席位观测值。

## 1. 基线信息

| 项 | 实际值 | 校验方式 | 来源 |
| --- | --- | --- | --- |
| 候选基线 | `aae81d8` | `git rev-parse --short HEAD` | 本席位复核 |
| 工作树状态 | **未提交工作树**：`git diff --stat` = `20 files changed, 815 insertions(+), 88 deletions(-)`，另有 **28 个未跟踪文件**（含 `src/core/ai-capability.js`、`src/core/ai-config.js`、`src/css/sessions.css`、`src/ui/deskbar.js`、`src/ui/edgeback.js`、6 个 `tests/v33-*.test.js`、6 份 `docs/release/reports/*.md`、8 份 `docs/release/v3.3-*.md`） | `git diff --stat` / `git status --porcelain` | 本席位复核 |
| **发布候选的实际形态** | **`aae81d8` + 未提交工作树**（本轮 v3.3 全部改动均未 commit，不存在只含 `aae81d8` 的可发布候选） | 同上 | 本席位复核 |
| Node 全量用例 | **357 tests / 357 pass / 0 fail** | `cd learning-hub && node --test tests/*.test.js` | 本席位复跑 |
| v3.3 专项用例 | **101 tests / 101 pass / 0 fail** | `cd learning-hub && node --test tests/v33-*.test.js` | 本席位复跑 |
| 空白检查 | 无输出，exit 0 | `git diff --check` | 本席位复跑 |
| Service Worker 版本 | `sw.js:3` `const VER = 'lh-v3-17';`（未变） | `sed -n '3p' sw.js` | 本席位复核 |
| 启动串 | `src/main.js?boot=20261201v32`，出现 1 处（未变） | `grep -c 'boot=20261201v32' index.html` = 1 | 本席位复核 |
| 英文词典格式 | `src/i18n-en.json` 单行紧凑（`wc -l` = 0） | `wc -l src/i18n-en.json` | 本席位复核 |
| preload 覆盖 | `src` 下全部脚本模块均在 `index.html` 有 `modulepreload` | `node --test tests/n9.test.js` → 1 pass / 0 fail | 本席位复跑 |
| 双端路由溢出 | 桌面 1280×900：全部 `over=false / wide=0 / errs=[]`；手机 390×844：全部 `scrollWidth===clientWidth===390`，console error 全 0（共 15 条路由） | captain 独立复现 | captain 实测 |
| 明文密钥扫描 | 0 命中 | captain 独立复现 | captain 实测 |

## 2. R1–R9 逐项结论

| 需求 | 结论 | 证据（captain 实测为主，标注处为本席位静态复核） |
| --- | --- | --- |
| **R1** 账号/云端同步搬到首页登录 | **通过**（微信/QQ 真实登录未验证） | captain：首页 `[data-account-card]` 存在；未登录四按钮 = 翻译(enabled)、邮箱登录(enabled)、微信登录（待配置）(disabled)、QQ 登录（待配置）(disabled)；点邮箱登录出现 `#homeCloudEmail`(type=email) + 「发验证码」；卡内文案「API Key 只在本设备保存，不会上传。」；设置页 `#cloudForm` 计数 0。<br>本席位静态复核：`src/ui/home.js:140-141` 社交按钮 `disabled aria-disabled="true"` + `（待配置）` 后缀；`src/ui/home.js:162` `#homeCloudEmail` `type="email"`；`src/ui/home.js:188` 含「API Key 只在本设备保存，不会上传。」；`src/store/backend.js:35,75` `socialCapabilities: { wechat: false, qq: false }` |
| **R2** AI 模型 API 配置随账号走 | **部分通过**（见 §3） | captain：登录时迁移与恢复通路可用。<br>**缺口**：登录后修改配置不回写云端（`src/ui/agentui.js:40` `saveCfg` 只写 `local.ai`；`cloud.writeAiConfig` 全仓仅 `src/ui/home.js:221,238` 两处调用）。缺口已派生 **t23** 由 exec-a 修复 |
| **R3** 工作台横条点击项自动居中 + 重渲染保持 | **通过** | captain：`#/channels` 末端 tab 中心偏差 **12px**（阈值 ≤24，通过）；`#/notes` 首项偏差 **−47px**（首项豁免，见 `v3.3-spec-mobile-nav.md` §5.1 第 3 条）；往返 2 轮 scrollLeft 稳定（channels 487 ↔ notes 23）；`sessionStorage['lh.deskbar.scroll.v3']` 正确累积 |
| **R4** Agent 输入区化简 + 长按发送即语音 | **通过**（真机长按手感未验证） | captain：`#agentIn` **placeholder 属性不存在**、`aria-label="给学习 Agent 的问题"`；`.inb-tools` 只剩「附件」；`[data-act*="voice"]` = 0；`#agentSend` 文本「发送」；`#voiceHold/#voiceAccessible/#voiceCancel/#voiceStatus` 四节点已删。<br>本席位静态复核：`src/ui/agentui.js:658-660` 为目标 DOM（附件 label + `#agentIn` + `#agentStatus` + `#agentSend`）；四个旧 id 源内 0 命中；`data-act="voice*"` 全 `src/` 0 命中 |
| **R5** 手机端边缘滑动返回 | **通过**（真机未验证） | captain：**CDP 真实触摸管道**（`Input.dispatchTouchEvent`）378→278 → `#/later` 变 `#/`，`wentBack=true`，error 0。<br>**方法学必读**：用 `new PointerEvent()` 合成的指针事件**测不出**边缘返回，必须走 CDP 真实触摸管道（`Input.dispatchTouchEvent`），否则会误判为「功能未生效」 |
| **R6** 资讯标题点击不再跳原文 | **通过** | captain：`src/ui/pages.js:110` 已是 `data-act="rd-link"`；全页 `a[data-act="read"]` = **0**；播种 later 条目（**字段必须是 `{t,u,at,src}`，用 `title/url` 不会渲染**）后点标题 → `urlSame=true`，面板出现 `[data-act="rd-source"]`（href 保留、`target=_blank`）。<br>本席位静态复核：`src/ui/pages.js:110` 为 `data-act="rd-link"` 且带 `data-id/data-t/data-src`；`grep -rn 'data-act="read"' src/` = 0 命中 |
| **R7** 统一平台模型 / 能力标注 | **通过** | captain：手机 `details.set` 8 个、展开 0 个；`details.advanced-ai` 默认关；`#aiCaps` = 「图片：暂不可用——试验阶段仅 DeepSeek V4.1 Flash，图片与音频暂不可用。 音频：暂不可用——…」；`#audioGate` 含「下列字段仅供自带 Key 的音频服务使用，平台不会读取它们。」；未登录 `#aiProv` 只有 `["hosted"]`。<br>本席位静态复核：`src/ui/settings.js:66,87` 渲染结构与上述文案一致；`src/core/ai-capability.js:11` `MEDIA_DISABLED_REASON` 为统一真相 |
| **R8** README 统一收口 | **通过**（3 条待 captain 裁决的措辞差异，见 §4） | 见 §4 逐条核对表 |
| **R9** 学习记录页排版重构 | **通过** | captain：`#learning-sessions` 高 **414.72px**、`overflowX=false`、**4 分区**（records 恒展开 + quality/submitted/admin 全 closed） |

## 3. R2 未闭环（单独列节）

**判定：R2 = 部分通过。** 登录时把本机非秘密配置迁移进账号、以及换设备后恢复配置，这两条通路已通；**登录后再次修改配置不会同步到云端**，尚未闭环。

| 项 | 现状 | 证据 |
| --- | --- | --- |
| 缺口 | 设置页保存 AI 配置只写本机，不回写账号 | `src/ui/agentui.js:40`：`export const saveCfg = c => { const { endpoint, ...rest } = c; return store.localSet('ai', rest); };` —— 仅 `store.localSet('ai', …)`，无云端写入 |
| 缺口 | `cloud.writeAiConfig` 只在首页登录流程被调用 | `grep -rn 'writeAiConfig(' src/` → 仅 `src/ui/home.js:221`、`src/ui/home.js:238`（另 2 处为注释） |
| 影响 | 登录后改模型/服务商/预算，另一台设备恢复不到最新值；换号时旧账号云端仍是登录时的快照 | 逻辑推导，未做双设备实测（见 §7） |
| 处置 | **已派生 t23，由 exec-a 修复**（本报告记录缺口，不在 t10 范围内修复） | captain 裁定 |

> 保存链路本身**没有安全回退**：`saveCfg` 会剥掉 `endpoint` 再落盘，API Key 仍只存本机；`src/core/schema.js:66` 明确「只允许下列字段；出现 key/apiKey/secret/token/authorization 等未知字段一律拒绝」，同步侧只有 `keyCipher` 密文位，无明文 `apiKey` 字段。即缺口是**同步时机**问题，不是**密钥上传**问题。

## 4. README（R8）逐条核对

改后文件 `learning-hub/README.md`（30 行）。核对方式：逐行读原文 + `grep -c` 关键字（见 §5 命令）。

| 需求 | README 行号 | 原文要点 | 结论 |
| --- | --- | --- | --- |
| R1 | `:14` | 「首页可用邮箱验证码登录腾讯云开发并在多设备同步，备用 Gist；微信/QQ 入口目前仅显示待配置说明，未配置前不会发起登录请求」 | **符合**：明确微信/QQ 是待配置入口，未宣称已接通；`微信`=1、`QQ`=1 |
| R2 | `:16` | 「模型配置随账号同步非秘密的服务方式/选择；API Key 仍只保存在本设备，不上传云端；退出或换号不会复用上一账号配置」 | **与实现存在偏差 → 见 ISSUE-1**（同步时机未闭环，见 §3） |
| R3 | `:11` | 「手机工作台横条点击项会自动居中；页面重渲染后按工作台页面恢复横向滚动位置」 | **符合** |
| R4 | `:15` | 「Agent 输入区已收起图片/语音平铺入口；发送按钮短按发送文字、长按进入语音（能力不可用时明确提示），输入框不显示 placeholder 提示」 | **符合**：与 `agentui.js:658-660` 实现一致；`placeholder`=1、`长按`=1 |
| R5 | `:22` | 「触摸设备可从屏幕左/右边缘滑动返回上一页；输入框、弹窗和横向滚动条内不拦截（真机手势待你验证，自动化已验证事件逻辑）」 | **符合**且已标注真机待验证 |
| R6 | `:19` | 「点资讯标题先在站内旁边打开摘要和相关内容；只有面板中的『读原文』按钮跳到外部来源，标题首击不会直接离站」 | **符合**；`读原文`=1 |
| R7 | `:23` + `:28–:30` | `:23`「平台 AI 服务由项目方统一提供（试验阶段仅 DeepSeek V4.1 Flash 文本能力），登录即可用，无需自带 Key；高级用户仍可在设置里折叠的自带 Key 区域接入自己的接口，Key 只存在本设备」；`:28–:30` 独立小节「平台 AI 服务（试验阶段）」完整展开 | **符合语义**；见 ISSUE-2 的措辞差异 |
| R9 | `:24` | 「学习记录页面按『学习记录、我的反馈（勾选分享后出现）、质量反馈预览、我已提交的反馈、管理员审核』分区；管理员内容默认折叠并由服务端权限校验，原有提交/同意契约不变」 | **符合**（比 spec 多写了「我已提交的反馈」，与实际 4+1 分区一致） |
| R8 自身 | `:25`–`:26` | `:25`「v3.3 更新说明与验收以 `docs/release/v3.3-plan.md` 为准；功能未完成或需用户外部操作的部分会明确标注『进行中/待用户完成』」；`:26`「维护、手动补跑和换电脑：见 [UPDATE.md](UPDATE.md)」 | **符合**：更新协议指向保留，未删维护入口；`v3.3`=1 |

**旧句删除核对**：`grep -n '魔搭\|ModelScope' README.md` → **0 命中（exit 1）**。旧句「学习 Agent 的模型 Key 只存在本设备，推荐免费的魔搭 ModelScope」已彻底删除，无残留。

**规格 checklist 核对**（`docs/release/v3.3-spec-readme.md:54, 67-70`）：`for kw in v3.3 试验阶段 'DeepSeek V4.1 Flash' '图像与音频能力暂不可用' 微信 QQ` → **无 MISSING，exit 0**；各词命中数：`v3.3`=1、`试验阶段`=3、`DeepSeek V4.1 Flash`=2、`图像与音频能力暂不可用`=1、`微信`=1、`QQ`=1。

### 需 captain 裁决的问题（本席位不改 README）

| 编号 | 行号 | 问题 | 建议 |
| --- | --- | --- | --- |
| **ISSUE-1** | `README.md:16` | R2 行称「模型配置随账号同步」，但 R2 现实为「部分通过」（登录后修改不同步，t23 未完成）。属「文案超前于实现」，违反 `v3.3-spec-readme.md:15`「不得把未完成部分写成已上线」 | 二选一：①等 t23 合入后再保持原文；②现在改为「模型配置在登录时随账号同步（登录后修改的同步正在补齐）」 |
| **ISSUE-2** | `README.md:23`、`:30` | captain 口径中的两个字面串**未逐字出现**：`试验阶段仅 DeepSeek V4.1 Flash，图像与音频暂不可用` = **0 命中**；`AI 服务由项目方统一提供，登录即可用` = **0 命中**。README 实际写作「平台 AI 服务由项目方统一提供（试验阶段仅 DeepSeek V4.1 Flash 文本能力），登录即可用，无需自带 Key」（`:23`）与「**图像与音频能力暂不可用**」（`:30`） | 非缺陷：规格 `v3.3-spec-readme.md:33` 允许换行拆分，且要求不改动「试验阶段」「DeepSeek V4.1 Flash」「图像与音频能力暂不可用」三个词——三者均在。**仅提示 captain：若以那两个长串做 grep 门禁会误报，应改用 §4 的六个关键字门禁** |
| **ISSUE-3** | 全文 | 未发现「已上线」「所有设备」「任何浏览器」之类超范围承诺；微信/QQ 标「待配置」，真机手势标「待你验证」 | 无需处置 |

## 5. 本席位独立复现的最小验证（非浏览器矩阵）

```
$ cd /Users/pawsey/Desktop/学习/learning-hub
$ node --test tests/*.test.js
ℹ tests 357   ℹ pass 357   ℹ fail 0

$ node --test tests/v33-*.test.js
ℹ tests 101   ℹ pass 101   ℹ fail 0

$ node --test tests/n9.test.js
ℹ tests 1     ℹ pass 1     ℹ fail 0        # 用例：index.html 预取了 src 下全部脚本模块

$ git diff --check
（无输出，exit 0）

$ git rev-parse --short HEAD
aae81d8
$ git diff --stat | tail -1
20 files changed, 815 insertions(+), 88 deletions(-)
$ git status --porcelain | grep -c '^??'
28

$ sed -n '3p' sw.js
const VER = 'lh-v3-17';
$ grep -c 'boot=20261201v32' index.html
1
$ wc -l src/i18n-en.json
0

$ grep -rn 'data-act="read"' src/ | wc -l
0
$ grep -c 'id="voiceHold"\|id="voiceAccessible"\|id="voiceCancel"\|id="voiceStatus"' src/ui/agentui.js
0
$ grep -c '魔搭\|ModelScope' README.md
0（exit 1，即无命中）

$ for kw in v3.3 试验阶段 'DeepSeek V4.1 Flash' '图像与音频能力暂不可用' 微信 QQ; do grep -F -q "$kw" README.md || { echo "MISSING: $kw"; exit 1; }; done
（无输出，exit 0）
```

## 6. 集成期发现（attempt 2 记录 + 本席位静态复核）

| 编号 | 描述 | 性质 | 处置与复核状态 |
| --- | --- | --- | --- |
| INT-01 | `src/ui/settings.js` 未登录分支原指路「账号与云端同步」，与 R1（登录已搬首页）冲突 | t6 与 t12 交界处的集成缺口 | **已修**。复核：`src/ui/settings.js:158` 现为「先在首页用邮箱登录，才能用平台模型。去首页登录」；旧文案 `grep '账号与云端同步里用邮箱登录' src/ui/settings.js` = **0 命中** |
| INT-02 | `src/ui/track.js:191` `if (sub === 'news' && M.track(id).live)` 在 `M.track(id)` 为 `undefined` 时抛 `TypeError: Cannot read properties of undefined (reading 'live')` | **v3.3 之前既有缺陷**（非本轮引入） | **未修**，超出 t10 inScope，移交后续版本。复核：`git status --porcelain src/ui/track.js` 无输出 → 工作树未修改该文件，缺陷为既有。触发条件：浏览器里没有任何已采用方向时直接访问 `#/t/<id>/news`；正常使用路径不触发 |
| OBS-01 | 全新浏览器配置下未采用任何方向 → 首页未读资讯列表为空、`#/t/<id>/news` 显示「没有这个方向。」 | 既有产品行为 | 非缺陷。R6 验收时需先在页面上下文播种（`store.setAdopted`），否则会误判「首页没有资讯」 |
| OBS-02 | webview 首个访问弹出首次引导遮罩 `DIV.ob-b`，全屏触摸被吞 | 既有产品行为 | 移动手势测试统一带 `?nostart=1`；如实记录该参数用途，不视为缺陷 |
| OBS-03 | `#/search`、`#/settings`、`#/me`、`#/public` 无 `.deskbar` | 设计如此（`DESK_PAGES` 仅 10 项，非工作台页） | 不声称「每页都有工作台横条」 |

## 7. 未覆盖项（明确未验证，留给用户，**不得视为通过**）

| 项 | 状态 | 说明 |
| --- | --- | --- |
| ① 真机（iOS / Android 边缘返回手势、长按震动、微信/QQ 一键登录） | **未验证** | 无头环境只能验证事件绑定与判定逻辑：CDP 触摸管道可验边缘返回，但真机的系统级返回手势竞争、回弹动画、振动马达、长按选词抑制必须真机看 |
| ② CloudBase 控制台开启手机号/微信登录与短信服务商 | **未验证** | 需用户外部操作：创建环境、开启邮箱验证码登录、配置短信服务商、在微信开放平台/QQ 互联创建应用并开启登录方式；代码侧 `socialCapabilities` 恒为 `{wechat:false, qq:false}`，按钮保持 disabled +（待配置） |
| ③ 真实双设备 AI 配置同步 | **未验证** | R2 的「换设备恢复」方向仅有单机逻辑与单元测试覆盖；且登录后修改不同步（§3）在 t23 修复前无法端到端成立 |
| ④ 正式发布 | **未完成** | 本轮 v3.3 全部改动**均未 commit**（候选形态 = `aae81d8` + 未提交工作树）；`sw.js` 仍 `lh-v3-17`、`boot` 仍 `20261201v32`，发布动作与版本号提升留给发布流程 |

## 8. 进程与端口

本席位本轮**未启动任何监听进程**，仅做 Node 测试与静态核对。captain 的两个服务**未触碰、仍在监听**：

| 端口 | 进程 | 归属 | 处置 |
| --- | --- | --- | --- |
| 8871 | `python3.1`（pid 28309） | captain | **未触碰**，复查仍在监听 |
| 9588 | Google Chrome（pid 82207） | captain | **未触碰**，复查仍在监听 |

## 9. 结论

九项需求（R1–R9）在同一工作树内共存且互不覆盖：Node 全量 **357/357** 通过、v3.3 专项 **101/101** 通过、`git diff --check` 干净；双端 15 条路由横向溢出 0、console error 0（captain 实测）。R1/R3/R4/R5/R6/R7/R8/R9 通过；**R2 部分通过**（登录时迁移与恢复已通，登录后修改同步未通，已派生 t23）。集成期两处实质问题：INT-01 已修，INT-02 为既有缺陷、已移交。README 有三条待 captain 裁决的措辞问题（ISSUE-1 与实现偏差，ISSUE-2 为 grep 门禁误报风险，ISSUE-3 无需处置）。

**未覆盖的四项（真机、CloudBase 控制台、真实双设备同步、正式发布）全部留给用户，本报告不声称通过。**
