# 平台模型代理 lh-ai（腾讯云开发 HTTP 云函数）

学习 Agent 选“平台模型”时，网页把请求发到这里；这里核对登录和额度，再转发给模型服务，原样流式返回。
模型 Key、数据库服务端 Key、调用口令只放在云函数的环境变量里。不依赖任何 npm 包，Node 20。

## 部署（第一次，约 20 分钟）

1. 数据库：控制台 → 数据库 → PostgreSQL → SQL 编辑器，执行 `cloudbase/schema.sql` 第 11 段。
   执行前把第 11 段里 `insert into public.ai_secret` 那一行的注释去掉，`<调用口令>` 换成 32 位以上的随机串
   （终端运行 `openssl rand -hex 24` 得到一串），执行后**不要**把这串字符提交到仓库。
2. 云函数：控制台 → 云函数 → 新建 → 选“HTTP 云函数”，名字 `lh-ai`，运行环境 Node.js 20，
   上传本目录的 4 个文件（`index.mjs`、`lib.mjs`、`package.json`、`scf_bootstrap`）。`scf_bootstrap` 要有可执行权限。
   执行超时时间设为 120 秒（长回答需要时间），内存 256 MB。
3. 环境变量（云函数 → 函数配置 → 环境变量）：

| 变量 | 必填 | 说明 |
|---|---|---|
| `CB_ENV` | 是 | 环境 ID，例如 `studyingloop-d4gve2bc779a7d0ea` |
| `CB_SERVICE_KEY` | 是 | 服务端 API Key（和 GitHub Secrets 里的 `CLOUDBASE_API_KEY` 可以是同一个） |
| `AI_DB_SECRET` | 是 | 第 1 步那串随机字符 |
| `AI_BASE` | 是 | 模型接口地址，填到 `/v1` 为止 |
| `AI_KEY` | 是 | 模型接口的 Key |
| `AI_MODELS` | 是 | 允许的模型，逗号分隔，第一个是默认 |
| `AI_VISION_MODELS` | 否 | 显式允许图片的模型，逗号分隔，**默认空（拒图）**。必须同时出现在 `AI_MODELS` 且 `AI_FORMAT` 为 OpenAI 格式；例如 `deepseek-flash`，不能按模型名称猜测能力 |
| `AI_FORMAT` | 否 | 接口是 Anthropic 格式时填 `anthropic` |
| `AI_PRICES` | 否 | 成本单价，JSON，单位“元 / 百万 token”，例如 `{"deepseek-chat":[2,8]}`；不填按 0 记 |
| `AI_FREE_DAY` / `AI_FREE_MONTH` | 否 | 免费额度，默认每天 30 次、每月 300 次 |
| `AI_SUB_DAY` / `AI_SUB_MONTH` | 否 | 订阅额度，默认每天 200 次、每月 4000 次（第一版没有支付，只给手动开通的人） |
| `AI_LIGHT_DAY` | 否 | 自动总结和翻译每天的次数，默认 60，不占主额度 |
| `AI_MAX_TOKENS` | 否 | 单次最多输出，默认 4000 |
| `AI_ALLOW_ORIGIN` | 否 | 允许的来源，逗号分隔，例如 `https://pawsey0319.github.io,https://localhost`；不填时只靠云开发的“安全来源” |
| `AI_INVITE_ONLY` | 否 | 填 `1` 时只有 `ai_entitlements` 里有记录的人能用（内测用） |
| `AI_USAGE_OPT` | 否 | 默认 `1`：请求里带 `stream_options.include_usage`。接口不认这个参数时填 `0` |
| `AI_TOOLS` | 否 | 工具能力开关，逗号分隔，可选 `asr,tts,search,fetch,ocr` 或 `all`。**默认空 = 五项全关（fail-closed）**，见下方「工具能力网关」 |
| `AI_TOOLS_BASE` | 否 | 工具接口基址。不填时由 `AI_BASE` 派生为 `${AI_BASE}/tools`；只接受 `http://` 或 `https://` 开头，非法则回落派生值 |
| `AI_TOOL_PRICES` | 否 | 工具成本单价，JSON，单位见下表，例如 `{"asr":0.116,"tts":0.45,"search":0.75,"fetch":0.75,"ocr":0.225}`；不填按 0 记 |
| `AI_ASR_MAX_SECONDS` | 否 | 语音识别时长上限，默认 `120`，区间 1–120（按 WAV 头判定，Ogg 无法在服务端算时长） |
| `AI_ASR_MAX_BYTES` | 否 | 语音识别文件上限，默认 `8388608`（8 MiB），区间 1048576–8388608 |
| `AI_TTS_MAX_CHARS` | 否 | 语音合成计费字符上限，默认 `10000`，区间 1–10000 |
| `AI_TTS_MAX_BYTES` | 否 | 语音合成**响应**收齐上限，默认 `25165824`（24 MiB），区间 1048576–67108864。超限显式报错并退款，不静默截断 |
| `AI_OCR_MAX_PAGES` | 否 | 文字识别页数上限，默认 `1000`，区间 1–1000（用于给前端声明预算） |
| `AI_OCR_MAX_BYTES` | 否 | 文字识别文件上限，默认 `20971520`（20 MiB），区间 1048576–104857600。**与函数内存耦合**，见下方说明 |
| `AI_SEARCH_MAX_COUNT` | 否 | 搜索条数上限，默认 `50`，区间 1–50 |
| `AI_TOOL_TIMEOUT_MS` | 否 | `search`/`fetch`/`tts` 上游超时，默认 `30000`，区间 5000–110000 |
| `AI_TOOL_LONG_TIMEOUT_MS` | 否 | `asr`/`ocr` 上游超时，默认 `100000`，区间 5000–110000 |

4. HTTP 路由：在控制台的独立「HTTP 网关 → 路由管理」页面添加路由，触发路径 `/lh-ai`，关联 HTTP 云函数 `lh-ai`。本环境已使用默认域名，路由指向 `$LATEST`。
   - 函数已通过 `AI_ALLOW_ORIGIN` 处理跨域，**此路由的网关跨域设置关闭**，否则可能返回重复的 `Access-Control-Allow-Origin`，导致浏览器拒绝响应。不要因此关闭整个环境的鉴权或放宽数据库权限。
5. 网站：`config.json` 同时配置 `"aiFunction": "lh-ai"` 与 `"aiUrl": "https://完整域名/lh-ai"`。本环境使用：
   `https://studyingloop-d4gve2bc779a7d0ea-1396624416.ap-shanghai.app.tcloudbase.com/lh-ai`。
   配置随网页发布后，“AI 服务”才会出现“平台模型”；现有用户选择的自带 Key 服务商不会自动切换。
   原 `/v1/functions/lh-ai?webfn=true` 入口在此次公开 Key 探测中被网关拒绝，不能据此假设 HTTP 函数代码不可用，应以配置后的 HTTP 路由实测为准。

### 图片能力与部署边界

- 额度查询的同一个 GET 入口返回 `visionModels`，内容为 `AI_VISION_MODELS` 与 `AI_MODELS` 的交集；Anthropic 格式始终返回空数组。前端应以该字段判断平台图片能力，旧部署缺失字段也视为不支持。
- DeepSeek 图片接入需管理员确认上游实际能力后，手动设置 `AI_MODELS=deepseek-flash`、`AI_VISION_MODELS=deepseek-flash`、`AI_FORMAT=openai` 及既有 `AI_BASE`/`AI_KEY`。只改源码或 README **不会自动发布云函数或更新生产变量**；本次不执行部署、不改凭据、不自动扩大测试费用。
- 只允许白名单模型的 `user.content` 为 `text` / `image_url` 数组。图片 URL 只能是内联 `data:image/png|jpeg|webp|gif;base64,...`，严格校验规范 base64、MIME 对应魔数/基础头部（非完整图像解码）。拒绝远程 URL、音频、未知块/字段及非 user 图片，不静默丢弃附件。可选 `image_url.detail` 仅允许 `auto`/`low`/`high`。
- 图片每张最多 2MiB，所有消息共最多 4 张、总计 6MiB。文字预算仍为全部字符串及 text 块合计 200000 字符，**不含 base64**；超过时整次拒绝，不截断。启用视觉时 HTTP 读取上限约 9.3MiB（6MiB 媒体的 base64 + 文字最坏 JSON 转义 + 64KiB 包装），未配置时维持原 1000000 字节。部署网关也须允许对应请求体，否则网关会提前拒绝，不能仅放大函数额度或文字限制来解决。
- 登录/邀请校验不变，所有正文/媒体校验在 `ai_take` 扣额前；上游失败仍退款。原有纯文本 OpenAI/Anthropic 请求保持兼容；图片原始内容不写日志或落盘。缺少上游 token 用量时仅估算文字 token，图片成本不能据此宣称准确。
- 本地协议回归：`node --test tests/n12.test.js`（假上游验证完整内联图片转发、拒绝不扣额、旧文本与退款，不代表真实 API 能力/质量验收）。

### 工具能力网关（v3.4 R14）

同一个 HTTP 函数在 chat 之外多出五类工具能力，靠 `?action=` 查询串或 JSON 体的 `action` 字段分派；
两者都没给时≡`chat`，**现网 chat 行为逐字不变**（同样的 9 键 GET、同样的流式转发、同样的退款）。

| action | 上游接口 | 入参 | 成功响应 | 计费口径（`AI_TOOL_PRICES`） |
|---|---|---|---|---|
| `asr` | `POST {toolsBase}/asr` | `multipart/form-data`，单个 `file` 段 | JSON 原样透传 | `asr` = 元/小时，按音频秒数折算 |
| `tts` | `POST {toolsBase}/tts` | JSON `{text,voice_id,format,filter_markdown}` | **二进制音频**，`content-type` 透传 | `tts` = 元/万计费字符 |
| `search` | `POST {toolsBase}/search` | JSON `{query,count,need_content,ori_question,localization}` | JSON 原样透传（**不改写 `url`**） | `search` = 元/千次成功 |
| `fetch` | `POST {toolsBase}/fetch` | JSON `{url}` | JSON `{title,content}` | `fetch` = 元/千次成功 |
| `ocr` | `POST {toolsBase}/ocr` | `multipart/form-data`，`file` + `purpose` | JSON 原样透传 | `ocr` = 元/千页 |

- **`?action=` 优先**。`multipart` 的 `asr`/`ocr` **必须**走查询串（体里没有 JSON 可解析）。查询串与体内都给且不一致时报 400 `action_conflict`；唯一例外是 `?action=chat`——它恒走 chat，不会因为体内写了别的 action 就新增 400。
- **额度**：工具与 chat 共用 `ai_usage` 的日/月次数，每次调用扣 1 次（`feat` 就是 action 名，落在既有 `^[a-z]{2,12}$` 约束内，**不需要改数据库**）。成本另按上表单价记 `p_cost`。入参不合格一律在 `ai_take` 之前拒绝，不扣次数。
- **GET 的能力声明**：`AI_TOOLS` 为空时 GET 仍是原来那 9 个键；非空时**追加** `tools`，只列已启用项，数值是夹取后实际生效的上限（不是环境变量原文）。前端必须按 `tools` 判断能力，旧部署缺这个字段一律当作不支持。
- **错误码**：上游 4xx **不**一律 502。`400`→400 `upstream_bad_request`（含 `Content Exists Risk` 时是 400 `tts_content_risk`）、`401/402`→502 `upstream_bad_request`、`403`→`fetch` 时 422 `fetch_forbidden` 否则 502、`404`→`fetch` 时 422 `fetch_no_content` 否则 502、`408`→504 `asr_upload_timeout`、`413`→413 `too_large`、`429`→429 `upstream_rate_limited`（带 `retry-after`）、`503/504`→503 `upstream_unavailable`。所有失败路径都退款。
- **OCR 的 `error` 字段**：官方行为是「开始识别就 200，失败时正文里放 `error` 对象」。云函数显式判这个字段并返回 502 `ocr_failed`，**绝不把 `error` 当成功结果透传**。
- **响应头**：工具分支的响应（含错误）都带 `x-ai-tool: <action>`，成功时另带 `x-ai-plan`，TTS 另带 `x-ai-billed-chars`。

#### 部署这一部分时的边界（必读）

- **`AI_KEY` 是否具备 `/v1/tools/*` 端点权限，本仓库无法验证。** 因此 `AI_TOOLS` 默认是空字符串：能力已实现，但**默认全部关闭**。管理员确认该 Key 对五类端点确有权限后，在云函数环境变量里填 `AI_TOOLS=asr,tts,search,fetch,ocr`（或子集）并重新部署，GET 才会出现 `tools`，前端才会解锁入口。**在填之前，前端看到的就是「平台未开放」，这是正确行为，不是故障。**
- **OCR 默认上限只有 20 MiB，是内存决定的。** 本函数把请求体整体读进内存再复制一份出站 `FormData`，同一时刻有两份文件；现有部署是 256 MB 内存。要放开到上游的 100 MiB，**必须同时把函数内存提到 512 MB**，否则会 OOM。
- **超时上限 110 秒**：函数执行超时是 120 秒，工具超时必须留出登录、额度、记账与响应收尾的时间，否则会先被平台杀掉，用户拿到的是网关 5xx 而不是可退款、可解释的错误。
- **TTS 的完整性校验有一个承认的盲区**：`wav` 在上游没给 `content-length` 时靠 RIFF 容器结构自证完整；**`pcm` 没有任何容器结构，没有 `content-length` 时服务端无法区分「完整」与「截断」，只能接受**。这一段由上游保证，我们不做也无法做完整性校验（`tests/v34-gateway.test.js` 用例 24b 显式标注了这条边界）。
- **本轮没有部署上线。** 仓库里没有任何云函数部署 workflow，改这些文件不会自动发布；生产环境仍是旧版云函数，直到管理员手动上传 `index.mjs`、`lib.mjs`、`package.json`、`scf_bootstrap` 四个文件并配好环境变量。



### 两类 Key 与故障定位

- 自带 Key：保存在本机设置中，浏览器直接访问服务商。
- 平台 Key：环境变量 `AI_KEY`，由云函数访问服务商。修改其中一处不会同步到另一处；换 Key 不需要新建函数。
- 数据库 `forbidden`：优先核对同一环境中的 `ai_secret.secret` 与 `AI_DB_SECRET` 是否完全一致，不要放开权限绕过。
- 上游 401 `invalid key`：核对 `AI_KEY` 是否为真实的模型 API Key，不是请求编号、登录密码或其他平台凭据。不要在聊天、日志或仓库中输出 Key。
- 已验证：2026-11-09 真实账号额度 GET 返回 200；模型 POST 返回 200；两次模型测试后日/月计数为 2；自带 Key 直连经用户更正 Key 后恢复。最终 Agent 页面正文与上线验收仍需另做。

### 内部测试注销后的数据清理

账号删除接口会删除账号及应用数据，但 `ai_usage` / `ai_entitlements` 没有开放给浏览器删除权限。内部测试期间由管理员在 PostgreSQL 控制台按已注销用户 ID 清理：

```sql
-- 先确认，再执行；不要把结果或用户 ID 发到公开聊天
select * from public.ai_usage where user_id = '<已注销用户 ID>';
select * from public.ai_entitlements where user_id = '<已注销用户 ID>';
delete from public.ai_usage where user_id = '<已注销用户 ID>';
delete from public.ai_entitlements where user_id = '<已注销用户 ID>';
```

正式公开前应将这项清理做成服务端注销事务/后台保留期限任务，并由法务确定保存期限；当前版本不把管理员权限放进网页。

## 自测

```bash
# 本地协议回归（不连真实上游，全部用假服务）：chat 与五类工具的分派、错误映射、计费与退款
node --test tests/v34-gateway.test.js

# 换成你自己登录后的 access_token（浏览器开发者工具 → Application → Local Storage → learning-hub.cloud 里的 access）
curl -s "https://studyingloop-d4gve2bc779a7d0ea-1396624416.ap-shanghai.app.tcloudbase.com/lh-ai" -H "x-user-token: <access_token>" -H "authorization: Bearer <access_token>"
# 应该返回 {"models":[...],"plan":"free","day":0,...}
```

## 看用量和成本

在 SQL 编辑器里执行第 11 段末尾注释里的查询语句。日志里只有匿名编号、功能、token 数和耗时，没有对话内容。
