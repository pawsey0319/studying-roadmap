# t6 报告：R1 首页登录入口 + R2 模型配置随账号同步

- 任务：t6（v3.3 R1、R2）
- 执行成员：exec-a；attempt_id：`f9348ef1-0f38-4c1f-9e9e-05a8c4dcd1df`
- 时间：2026-12-01 21:24 CST
- 依据：`docs/release/v3.3-spec-account.md`（§2–§9、§11）、`docs/release/v3.3-plan.md` §4 所有权矩阵、`docs/release/v3.3-review-1.md` 阻塞项
- 工具：node v24.20.0（`globalThis.crypto.subtle` 可用）、`node --test`
- 工作区：`/Users/pawsey/Desktop/学习/learning-hub`，HEAD `aae81d8`（**未 commit、未 push**）

## 1 改动文件（严格 in-scope）

| 文件 | 类型 | 改动量 | 说明 |
|---|---|---|---|
| `src/ui/home.js` | 改 | +236/−3 | 首页账号卡 `homeAccountHtml()`、三态渲染、内联两步表单（发码/验证码）、`migrateAiConfig()`、`restoreAiConfigFromRemote()`、9 个 `data-act` 绑定、capture 阶段 `submit`/`input` 监听 |
| `src/store/cloud.js` | 改 | +61/−2 | 新增 `captureBinding/accountBinding/clearAiSecrets/socialCapability/aiConfigStatus/remoteAiConfig/aiConfigError/writeAiConfig/noteRemoteAiConfig/aiConfigSynced/setAiConfigError/stashAiSecret/hasAiSecret`；`verify()` 返回 `{account,session}`；`signOut()` 清内存密钥；`syncNow()` 记录远端 `aiConfig` |
| `src/store/backend.js` | 改 | +6/−0 | `cloudbase()`、`supabase()` 返回值新增常量 `socialCapabilities: { wechat: false, qq: false }`；**不拼接任何 wechat/oauth 端点** |
| `src/store/index.js` | 改 | +11/−0 | `localAi()`、`aiConfig()`、`putAiConfig()`（写入前用 schema 校验，非法抛 `AI 配置格式不合法`） |
| `src/core/schema.js` | 改 | +18/−0 | 新增 `aiConfig` 文档校验规则（字段白名单 + 长度/大小上限） |
| `src/core/ai-config.js` | **新增** | 131 行 | 纯模块：`sanitizeLocalAi/accountGeneration/sameAccount/toSyncConfig/restoreSyncConfig/needsUnlock/chooseConfig` + `encryptApiKey/decryptApiKey` |
| `tests/v33-account.test.js` | **新增** | 471 行 / 11 用例 | 覆盖规格 §6 的 11 个用例名 |
| `docs/release/reports/t6-account.md` | **新增** | 本报告 | — |

`git diff --numstat -- src/ui/home.js src/store/cloud.js src/store/backend.js src/store/index.js src/core/schema.js`：

```
18	0	src/core/schema.js
6	0	src/store/backend.js
61	2	src/store/cloud.js
11	0	src/store/index.js
236	3	src/ui/home.js
```

**未触碰**（逐项核对）：`src/main.js`、`src/ui/settings.js`、`src/ai/providers.js`、`src/ui/agentui.js`、`src/ui/learning-sessions.js`、`README.md`、`index.html`（其 modulepreload 4 行由 captain 预置；boot 串未动）、`sw.js`（缓存号未动）、`data/`、`content/`、`app/`、`cloudbase/`、`.github/`、`docs/PRD.md`。

`git diff --check -- src/ui/home.js src/store/cloud.js src/store/backend.js src/store/index.js src/core/schema.js` → 退出码 `0`，无输出。

## 2 R1：首页登录入口（逐条对照规格 §2）

### 2.1 首屏位置

`renderHome()`（`src/ui/home.js:79`）与 `emptyHome()`（`:49`）的返回串都以 `homeAccountHtml() +` 开头，故账号卡是 `#view` 内的**第一个** `<section data-account-card>`，未登录、已登录、云端未配置三种状态都在首屏可见。空路线（`if (!T.length)`）分支同样带卡片。

### 2.2 三态渲染（`homeAccountHtml()`，`src/ui/home.js:176-205`）

| 状态 | 判定 | 渲染 |
|---|---|---|
| 云端未配置 | `!cloud.available()` | 标题「账号与云端同步」；正文「当前版本还没有接入云端，学习数据和 AI 配置只保存在这台设备上。」；`<a class="btn gh" href="#/settings">查看设置</a>`；**不渲染任何社交按钮** |
| 已接入 · 未登录 | `!cloud.signedIn()` | 标题「登录后同步你的学习进度」；正文「邮箱验证码登录后，进度、笔记和非秘密 AI 配置可在其他设备恢复。API Key 只在本设备保存，不会上传。」；`<button data-act="home-login">邮箱登录</button>`；微信/QQ 禁用按钮 + 两段未配置说明；`cloud.justMigrated()` 时追加「云端服务已更换，请使用同一邮箱登录；本机数据会在确认后同步。」 |
| 已登录 | `cloud.signedIn()` | 标题「已登录并同步」；「当前账号：<邮箱>。配置和学习数据按账号隔离。」；`立即同步`/`退出登录`；`cloud.error` 非空时「同步失败：<原因>。本机数据仍保留，点击‘立即重试’。」+「立即重试」；`aiConfigStatus().needsUnlock` 时「已恢复模型方式；输入同步口令后才能解锁 API Key。」+「解锁 AI 配置」；本次采用云端配置时「已采用云端较新的模型方式。」 |

### 2.3 内联两步表单（`emailFormHtml()` `:159`、`codeFormHtml()` `:167`）

- 第一步：`#homeCloudEmail`（`type=email`）+ `发验证码`；同卡 `#homeCloudAgree` 复选框 + 协议链接 `#/legal/terms`、`#/legal/privacy`。
- 第二步：提示「验证码已发到该邮箱，通常几分钟内到达。」+ `#homeCloudCode`（`maxlength=6`、`inputmode=numeric`）+ `登录` + `换一个邮箱`（`data-act="home-email"`）。
- 文案逐字落实：邮箱无效「请输入有效邮箱地址」；未勾选「请先阅读并同意用户协议和隐私政策」；请求中「正在发送验证码…」/「正在登录并准备同步…」；发送失败「发送失败：<原因>。检查邮箱或网络后重试。」；验证失败「验证码不对或已过期，请重新发送验证码。」；离线「当前无法连接云端，本机学习数据仍可用；恢复网络后点击‘立即同步’。」；过期「登录已过期，为保护账号数据请重新登录。」；换号确认「将退出当前账号并切换到新账号？本机数据不会删除」。
- 重复提交防护：`HOME_ACCOUNT.busy` 在 promise 期间置真，按钮同时 `disabled`，`submitEmail/submitCode` 入口再拦一次。
- 表单事件用 `document.addEventListener('submit', …, true)` + `closest('[data-home-form]')` 限定，不碰 settings 的 `#cloudForm`/`#cloudVerify`（规格 §7 约束）。

### 2.4 微信 / QQ：诚实未配置

- `cloud.socialCapability(kind)`（`src/store/cloud.js:72`）只读后端给出的 `socialCapabilities[kind] === true`；缺失或 false 一律 `{enabled:false, reason:'not-configured'}`。
- `src/store/backend.js:35,75` 两个后端均写死 `{ wechat: false, qq: false }` —— 与实测一致：`/auth/v1/wechat`、`/auth/v1/oauth/wechat`、`/auth/v1/signin/wechat` 全部 404，`/auth/v1/signin/custom` 404 `provider not found`，手机号与匿名 `LOGIN_TYPE_DISABLED` #4045。
- UI：按钮渲染 `disabled aria-disabled="true"` + 「（待配置）」；`bindActs` 对 `el.disabled` 直接 return，点击天然无响应；下方固定说明「微信登录暂未配置：请管理员在云开发控制台和微信开放平台完成配置；当前可用邮箱验证码登录。」（QQ 为「QQ 登录暂未配置：请管理员在云开发控制台和QQ 互联完成配置；…」）。
- `act('home-social')` 只 setMsg 同一段说明，**不发任何请求、不改会话、不伪造成功**；即便后端哪天误报 `enabled:true`，也只会提示「尚未接入，请联系管理员」。
- 未硬编码任何 AppID/Secret，未新增 OAuth 端点。

### 2.5 退出登录

`act('home-out')` → `cloud.signOut()` + `cloud.clearAiSecrets()` + `AI_MERGED=''` + `resetHomeAccount()` + `refresh()`。`signOut()` 内部先 `invalidate()`（代际 +1、清 refresh 在途）再清内存密钥再写会话，首页立即回到未登录态，不残留邮箱、验证码步骤或「已登录」卡片。

## 3 R2：模型配置随账号（逐条对照规格 §3/§4）

### 3.1 同步文档形状与校验

- 主键固定 `cfg`（`AI_CONFIG_KEY`），值 `{v:1, accountGen, provider, model, endpoint, budget, keyCipher, updatedAt}`。
- `src/core/schema.js:67` 起新增规则：字段白名单（只允许上述 8 个键，出现 `key`/`apiKey`/`secret`/`token` 等未知字段直接判非法）+ `accountGen` 非空且 ≤80 字符无控制字符 + `provider` ∈ `['hosted','modelscope','custom','']` + `model` ≤120 + `endpoint` 空或 `https://` 且 ≤500 + `budget` 为 0–100000000 整数 + `keyCipher` 为 null 或 v1/AES-GCM-256/PBKDF2-SHA-256/iterations=310000 且 salt `/^[A-Za-z0-9_-]{22,64}$/`、iv `/^[A-Za-z0-9_-]{16}$/`、ciphertext `/^[A-Za-z0-9_-]{1,8192}$/` + `updatedAt` 非负整数 + `size(v) < 12000`。
- `store.putAiConfig()` 写入前复用同一份规则，非法即抛错，不会把脏数据落盘或上传。

### 3.2 只同步非秘密选择

`src/core/ai-config.js`：

- `sanitizeLocalAi(raw)`：从本机 `local.ai` 只挑 `provider/model/endpoint/budget` + `key`（key 仅用于本机解密/记忆，最长 4096，超长置 null）。
- `toSyncConfig(clean, accountGen, keyCipher, updatedAt)`：**永不读 `clean.key`**，只拼四字段 + `keyCipher`（默认 null）+ `accountGen` + `updatedAt`。
- `accountGeneration(backend, uid)`：`'sha256:' + SHA-256('learning-hub:v3.3:' + backend + ':' + uid)`，非法入参抛 `账号标识无效`。
- `restoreSyncConfig(remote, accountGen)`：`v !== 1` 或 `remote.accountGen !== accountGen` → `null`；**账号归属判定只在此一处**，未写进 schema（规格 §4.3 硬约束）。
- `chooseConfig(local, remote)`：`remote.updatedAt >= local.updatedAt` → `'remote'`，否则 `'local'`；任一为空返回 `'remote'`/`'local'`/`'equal'`。
- `needsUnlock(remote)`：`keyCipher.ciphertext` 非空。
- 可选增强：`encryptApiKey/decryptApiKey`（AES-GCM-256 + PBKDF2-SHA-256 310000 次、salt 16B、iv 12B、b64url），本轮**不接 UI**，登录流程不出现口令输入。

### 3.3 迁移与恢复时序（规格 §4.4）

- 登录成功（`doVerify`）：`cloud.verify()` 内部先 `invalidate()`、`check(c)`、写 `S`、`save()` → 返回 `{account, session}` → `migrateAiConfig(login)` 用 `login.account` 算 `accountGen`，把本机非秘密方式写成 `aiConfig`（`keyCipher` 继承同账号旧密文或 null）→ `cloud.syncNow()` → `restoreAiConfigFromRemote()`。
- `migrateAiConfig()` 每次 `await` 之后只把 `login.session` 快照交回 `cloud.writeAiConfig(c, …)`，由 `check(c)` 判定代际；登出/换号后的迟到写入抛 `账号或后端已改变，请重试`。
- `restoreAiConfigFromRemote()`：**先同步取** `snap = cloud.captureBinding()` 与 `bind = cloud.accountBinding()`，再 `await accountGeneration(...)`；`restoreSyncConfig(remote, gen)` 判归属，`chooseConfig(local, same) === 'remote'` 才 `cloud.writeAiConfig(snap, …)`。（早期实现是 `await` 之后才取绑定，会把 A 的云端配置写进 B —— 已修正，`tests/v33-account.test.js` 的 `late migration cannot write after signOut or account switch` 守住。）
- `cloud.signOut()`：`invalidate()` → `clearAiSecrets()` → `S = {kind}` → `save()` → `status()`；清内存密钥与远端缓存，**保留 `local.ai`**（未登录继续用本机配置）。
- `syncNow()` 失败只写 `error`，不清本机文档、不写 `lastSync`；`noteRemoteAiConfig()` 仅在拉取成功后记录远端原文。

### 3.4 明文 Key 的边界

- 同步文档结构里没有存放明文的字段（schema 白名单直接拒绝未知键）。
- `cloud.js` 的 `stashAiSecret()/hasAiSecret()` 只在内存保留口令解出的 Key，绝不写 storage、文档、`console`、`status`、`error`、反馈、导出。
- 本机 Key 仍走既有 `local.ai`（`store.localAi()`），与规格 §4.3「未登录继续用 `store.localGet('ai')`」一致。
- 测试 `sync never logs or exports API key` 断言：迁移/恢复全程不调用 `console.*`、`store.exportData()`、云端写入 payload 中不含 Key 字符串。

## 4 实现落点差异（已获 captain 裁决，单列说明）

1. **`cloud.js` 不 `import` `ai-config.js`**。原因：`tests/cloud-auth-race.test.js:35-38` 把 `cloud.js` 源码用字符串替换剥掉 4 个 import 后塞进 `data:text/javascript;base64,...` 执行，data: URL 无相对路径基准，第 5 个相对 import 会让这个 16 用例的既有竞态回归整体失败。故 `cloud.js` 只提供「会话绑定快照 + 代际守卫 + 远端暂存 + 状态查询」，不引用任何 ai-config 逻辑；`ai-config.js` 的纯函数在 `home.js` 侧接线（登录迁移、按 `accountGen` 恢复）。行为符合规格 §3/§4，`cloud-auth-race.test.js` 未修改且全绿。
2. **账号卡事件监听在 `home.js` 模块顶层注册**（`document.addEventListener('submit'/'input', …, true)`）。`home.js` 原本在 `:357` 就有同类的 `document.addEventListener('scroll', …, true)`，模式一致；测试需先 stub `document` 再 import（`tests/v33-account.test.js` 已如此）。
3. **`index.html` 的 `src/core/ai-config.js` modulepreload 行由 captain 预置**，t6 未修改 `index.html`（避免四人并发写同一文件）。

## 5 测试

```
$ node --test tests/v33-account.test.js
✔ sanitizeLocalAi strips secrets from sync payload
✔ schema accepts bounded aiConfig and rejects malformed values
✔ accountGeneration is stable per backend and uid
✔ sameAccount distinguishes session generation
✔ restoreSyncConfig rejects wrong account generation
✔ chooseConfig uses newest updatedAt and remote wins ties
✔ homeAccountHtml exposes visible login and disabled social states
✔ email flow guards duplicate send and verify errors
✔ late migration cannot write after signOut or account switch
✔ sync never logs or exports API key
✔ optional API key encryption is opt-in and never part of login
ℹ tests 11  ℹ pass 11  ℹ fail 0
```

```
$ node --test tests/n9.test.js
✔ index.html 预取了 src 下全部脚本模块
ℹ tests 1  ℹ pass 1  ℹ fail 0
```

```
$ node --test tests/*.test.js
ℹ tests 322  ℹ pass 322  ℹ fail 0
```

回归重点（均为既有文件、未修改）：`tests/cloud-auth-race.test.js`（16 用例）与 `tests/settings-loading.test.js` 全部通过，说明 `verify()` 返回值扩展、`signOut()` 行为调整与新增导出未破坏既有语义。

新增用例与验收项对应：三态渲染 → 用例 7；发码/验证重复与错误文案 → 用例 8；A 登出/切号后迟到迁移不写 → 用例 9；明文 Key 不出本机 → 用例 10；可选口令加密只做函数与单测、登录流程不含口令 → 用例 11；同步文档形状与上限 → 用例 2；账号代际 → 用例 3/4/5/6。全部为离线纯测试（`node --test`，无网络）。实际微信/QQ 登录**未验证、不报告为已通过**。

## 6 给 t12 的交接（settings / providers / R7）

1. `src/ui/settings.js:99-107` 的账号卡（`#cloudForm`/`#cloudVerify`/`#cloudAgree`/`#cloudMsg`）现仍在设置页；首页已可完成登录。t12 接手后请把它改成「去首页登录」入口（保留已登录状态的只读摘要），不要重复实现一套表单。
2. 读取 AI 配置状态请用 `cloud.aiConfigStatus()` → `{signedIn, hasRemote, needsUnlock, error}`（不含 Key）与 `cloud.accountBinding()` → `{backend, uid, generation}`；写入用 `cloud.writeAiConfig(cloud.captureBinding(), value)`（内部已做代际守卫）+ `store.putAiConfig()`（schema 校验）。**不要自行实现第二套同步/代际逻辑**，也不要读 `cloud.stashAiSecret()` 的内容去打日志。
3. R7 的「试验阶段：仅 DeepSeek V4.1 Flash，图片与音频暂不可用」文案与「仅默认可选平台模型」的 provider 过滤在 `settings.js`/`providers.js`，属 t12 独占（`docs/release/v3.3-spec-ai-records.md`、review-1 阻塞 2）。t6 侧已保证：`ai-config.js` 的 `provider` 白名单只允许 `hosted/modelscope/custom/''`，同步文档拒绝任何明文 Key 字段，首页不存在任何要求用户填写自带 Key 的入口（界面与文案里没有任何必填 Key 的说法）。
4. 若 t12 要接同步口令解锁 UI：`encryptApiKey()/decryptApiKey()` 已在 `src/core/ai-config.js:112,124` 实现并有单测；`cloud.stashAiSecret(v)` 只存内存。首页 `act('home-unlock')` 当前如实回复「同步口令解锁尚未开放：API Key 仍只在本设备保存，不会上传。」，t12 接入后请同步替换该提示。

## 7 外部控制台待办（需人工完成，代码侧已就绪）

1. **腾讯云开发控制台**：开启身份源（邮箱验证码需配置邮件模板；微信/QQ 身份源需在「登录授权」中启用并填写 AppID/Secret）。完成后把后端 `socialCapabilities` 的对应位改为 `true`（`src/store/backend.js:35,75`），首页按钮会自动从禁用态变为可点。
2. **微信开放平台**：创建网站应用、配置授权回调域、绑定云开发环境；资质审核通过前不要置 `wechat: true`。
3. **QQ 互联**：申请开发者资质、创建网站应用、配置回调地址；未通过前 `qq` 保持 `false`。
4. 邮箱发信域名/模板若被云开发拒发，错误会走 `sendCode()` 的 `发送失败：…` 文案落到首页卡内，不需要改前端。
5. 云端需存在 `aiConfig` 文档集合（与既有 `docs` 同一 REST 通道，`name='aiConfig'`），无需额外建表脚本；首次同步会自动写入。

## 8 README 待更新

以下段落原样交给 t10 合并，t6 **未修改** `README.md`：

```markdown
### README 待更新
- 原始位置：README 的“公司内网模型/平台模型/设置”相关段，保留原句并标明标题。
- 新增：v3.3 首页提供邮箱验证码登录；微信/QQ 仅显示未配置禁用入口，完成云开发控制台和开放平台配置后才能验证。
- 修改：模型方式随账号同步；默认只同步非秘密配置，API Key 只在本设备保存；可选同步口令路径生成加密密文且不明文上传；用户无需自带 Key 的 R7 平台模型文案由 t12 提供。
- 删除/禁止：删除“登录后可用”但未说明试验阶段的模糊表述；不得写成微信/QQ 已打通。
- 待 t10 合并：是。
```

## 9 门禁自查

| 项 | 命令 | 结果 |
|---|---|---|
| 账号规格锚点仍在 | `grep -nE 'R1\|R2\|accountGen\|restoreSyncConfig\|keyCipher\|微信\|QQ' docs/release/v3.3-spec-account.md` | 命中（规格未改） |
| t6 范围内空白错误 | `git diff --check -- src/ui/home.js src/store/cloud.js src/store/backend.js src/store/index.js src/core/schema.js` | 退出 0，无输出 |
| 未越界改 main/settings | `git status --porcelain -- src/main.js src/ui/settings.js src/ai/providers.js src/ui/agentui.js` | 仅其它任务产生的 `src/main.js` 变更（t9），t6 未写入 |
| 全量测试 | `node --test tests/*.test.js` | 322 pass / 0 fail |
| 提交状态 | `git rev-parse --short HEAD` | `aae81d8`（未 commit、未 push） |

实现任务 t6 的额外声明（规格 §9）：无网络的纯测试通过；真实微信/QQ 未验证、不报告为已通过；未改 `main.js`/`settings.js`/`providers.js`/`agentui.js`/`README.md`、`index.html` boot 串与 `sw.js` 缓存号。
