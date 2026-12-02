# t7 实现报告：R14 云函数多能力网关（ASR/TTS/OCR/Search/Fetch）

- 需求：R14（v3.4）
- 规格依据：`docs/release/v3.4-spec-gateway.md`（1002 行，t12 门禁评审 `verdict: pass`）
- 基线提交：`7622f7d`
- 执行者：exec-a（t7，attempt 1）
- 状态：**代码与测试已完成；云函数未部署，本轮未上线生产。**

> **部署边界（原句，必须保留）**：云函数需要用户手动部署，本轮未上线生产。仓库内没有任何部署 `cloudbase/functions` 的 GitHub Actions workflow（现有 `android.yml`/`android-check.yml`/`news.yml`/`pages.yml`/`weekly.yml` 均不涉及云函数），改这些文件**不会**自动发布；生产环境仍是旧版云函数，直到管理员在云开发控制台上传四个文件并配好环境变量。

---

## 1. 改了什么（全部在 `learning-hub/cloudbase/functions/ai/`）

| 文件 | 变化 | 说明 |
|---|---|---|
| `cloudbase/functions/ai/lib.mjs` | 113 → 355 行 | 新增纯函数工具层：环境变量取值、能力开关、上游基址、单价、计费字符、成本换算、错误映射、multipart 解析、音频/文档魔数判定、五类入参清洗；`FEATS` 追加 `asr/tts/search/fetch/ocr` |
| `cloudbase/functions/ai/index.mjs` | 147 → 474 行 | `handle()` 改为 14 步分派骨架；原 chat 逻辑整体下沉为 `chat()` 且逐字保留；新增 `readRaw`/`readCapped`/`callUpstream`/`toolCaps`/`tool()`；新增 `wavIntact` |
| `cloudbase/functions/ai/README.md` | 82 → 125 行 | 新增 12 个环境变量、工具能力网关章节（action 表、计费口径、错误码、OCR error 字段、响应头）、部署边界五条、本地回归命令 |
| `tests/v34-gateway.test.js` | 新建，45 条用例 | 对齐规格 §14.3 的 A/B/C/D/E 五组 |

`package.json`、`scf_bootstrap` 未改（仍为零依赖、Node 20）。

**未触碰**：`index.html`、`sw.js`、`src/**`、`docs/PRD.md`、`docs/release/v3.4-*.md`。数据库 schema 未改。

---

## 2. 逐条对齐 §15 验收判据

| # | 判据 | 结果 | 证据 |
|---|---|---|---|
| 1 | 五类能力各有独立分支且正常路径跑通 | **通过** | 用例 23（asr）/24（tts）/25（search）/26（fetch）/27（ocr），各自断言「上游收到了什么」+「记了什么账」 |
| 2 | 原 chat 与 GET 额度行为不变 | **通过** | `tests/n12.test.js` **一行未改**且全绿；另有本套用例 13/14/17b/41 兜住回归 |
| 3 | 无令牌一律 401 且不消耗额度 | **通过** | 用例 19：`?action=asr` 无令牌 → 401（不是 400），`ai_take` 计数不变。代码走查：配置校验（503）→ 取 token（401）→ whoami（401/403）→ 邀请制（403）→ 之后才碰 action |
| 4 | 额度不足 429，文案沿用 `quotaMessage` | **通过** | 用例 22：429 + `code:'quota_exhausted'` + `/免费额度用完了/` + 无 `ai_record` |
| 5 | 上游 4xx 映射可区分，不得一律 502 | **通过** | 用例 12（12 种状态逐一断言）、31、32、32b、35、37。重点三条已覆盖：上游 401→502、403+search→502、403+fetch→422 |
| 6 | OCR 的「200 + error 对象」按失败处理 | **通过** | 用例 37：502 `ocr_failed` + refund，响应里**没有** `pages` |
| 7 | 新增环境变量都有默认值与上限，非法不抛错 | **通过** | 用例 1–5；`envInt` 永不抛错（`doesNotThrow` 断言）；README 变量表列出 12 项默认值与区间 |
| 8 | 响应缓冲有闸，无上限缓冲 | **通过** | 走查确认**全文件无 `up.arrayBuffer()`**；`readCapped` 逐块累加，超限 `reader.cancel()` + `ctl.abort()`。上限：asr/search/fetch/ocr 各 4 MiB，tts `AI_TTS_MAX_BYTES`。证据：用例 32b |
| 8b | TTS 收齐越界显式拒绝且退款，绝不静默截断 | **通过** | 用例 32b：1 MiB 上限 + 上游实发 2 MiB → 502 `tts_too_large`、JSON 响应体、`content-type` 非音频、`x-ai-tool: tts`、`p_refund:true`、无成功记账；反例断言 `content-length ≠ 2 MiB` |
| 8c | `format=pcm` + 无 `content-length` 的接受分支显式声明为边界 | **通过** | 用例 24b（标题即写明「接受（承认的能力边界）」+ 三段注释）；README「部署这一部分时的边界」第 4 条保留对应一行 |
| 9 | 全仓测试绿 + `git diff --check` | **部分通过（见 §4 阻塞）** | `git diff --check` 无输出（通过）。`node --test tests/*.test.js` = 513 pass / **1 fail**，失败项是 `tests/n9.test.js`，原因见 §4 |
| 10 | 账目可对 | **通过** | 用例 23–27 的 `deepEqual`：asr `p_in:3`/`p_cost:97`；tts `p_in:4`/`p_cost:180`；search `p_in:1`/`p_cost:750`；fetch `p_in:1`/`p_cost:750`；ocr `p_in:2`/`p_cost:450`。全部与 §4.3/§4.4 一致 |
| 11 | 部署边界如实声明 | **通过** | 本文档开头原句；README「部署这一部分时的边界」第 5 条 |
| 12 | `AI_KEY` 端点权限标注为待确认 | **通过** | §5 未决第 1 条保持「待确认」；`AI_TOOLS` 默认空；用例 14 断言未填时 GET **不带** `tools` 字段 |

---

## 3. 实现要点（供 t8/t9/t10 与 t12 复核）

1. **14 步分派骨架**（`handle`）：cors → OPTIONS 204 → 配置校验 503 → 取 token 401 → whoami 401 → 实名 403 → 邀请制 403 → `limitsFor` → GET（九键，`AI_TOOLS` 非空才追加 `tools`）→ 405 → `?action` 白名单 400/403 → `content-length` 预判 413 → `readRaw` → 体内 action → 冲突判定 400 → 分支。
2. **`?action=chat` 是唯一不判 `action_conflict` 的例外**，保护现网 chat 不新增 400（用例 17b）。
3. **`readRaw` 返回 Buffer**，不是字符串——原 `readBody` 的 `.toString('utf8')` 会破坏 WAV/PDF 二进制。这是新建函数而非复用旧函数的原因。
4. **`readCapped` 逐块累加**，超限 `cancel()` + `abort()`；**不用 `up.arrayBuffer()`**（无上限，异常上游可在检查前打爆 256 MB 堆）。
5. **超时用 `timedOut` 标志位**区分「我们超时」与「客户端断开」——两条路径都会让 `ctl.signal.aborted === true`（用例 39 验证 5 秒后确实返回 504，不是空响应）。
6. **`toolMaxResponse` 每次调用现算**，不能提成模块常量：常量会在 import 时把 `AI_TTS_MAX_BYTES` 固化，测试逐例改环境变量就读不到新值。
7. **入参清洗全部在 `ai_take` 之前**：`parseMultipart`/`audioMeta`/`docKind`/`cleanTts`/`cleanSearch`/`cleanFetchUrl`/`cleanOcr` 任何一个失败都直接返回，不扣次数。
8. **`ai_usage.feat` 复用既有约束**：`asr/tts/search/fetch/ocr` 都是 3–6 个小写字母，落在 `^[a-z]{2,12}$` 内，**不需要数据库迁移**。
9. **ASR 出站不追加 `language`**：官方契约没有该参数，多传会 400（用例 23 断言上游收到的 fields 里没有它）。
10. **ASR 时长来源三级回退**：上游 `duration_ms` → WAV 头 `seconds` → 兜底 1 秒；日志里用 `durSrc` 标记，不假装精确。
11. **Search 空结果不计费但计次**（`p_cost:0`，仍写 `ai_record`，**不** refund）——空结果是成功而非失败（用例 34）。
12. **日志纪律与 chat 一致**：只记匿名 `u`、`feat`、用量、成本、耗时、状态，不记文本、URL 或文件内容。

---

## 4. 唯一失败项：`tests/n9.test.js`（**不属于 t7 范围，需 t11 收口**）

```
✖ index.html 预取了 src 下全部脚本模块
  AssertionError: src/core/ai-tools.js
```

`tests/n9.test.js` 遍历 `src/**/*.js`，逐个断言 `index.html` 里有对应的 `<link rel="modulepreload" href="...">`。t8 新建了 `src/core/ai-tools.js`，但补 preload 是 **t11 的职责**（plan §4 矩阵：`index.html` 唯一 owner 是 t11；t12 评审非阻塞建议 N-4 也明确写了「新增 `src/**/*.js` 须标注 t11 必须补 modulepreload」）。

**证明与 t7 无关**：
- `git status --porcelain index.html` 为空 —— t7 没碰 `index.html`；
- 在 `git archive HEAD` 的纯净副本里跑 `node --test tests/n9.test.js` → **pass 1 / fail 0**；
- 该失败在 t7 之前就已存在（t8 落地 `ai-tools.js` 的那一刻产生），t7 的实现不改变它的任何输入。

**结论**：这是**并行任务造成的一过性红灯，由 t11 补 `index.html` 的 modulepreload 消解**；不是 t7 的实现缺陷。t7 范围内（`tests/v34-gateway.test.js` 45/45 + `tests/n12.test.js` 全绿 + `git diff --check`）全部通过。按 inScope 纪律，t7 **不越界改 `index.html`**。

---

## 5. 未决与待确认

1. **`AI_KEY` 是否已开通五个工具端点：待确认。** 无凭据可测，本轮**未验证**。能力已实现，但端到端可用性取决于管理员是否在云开发控制台配置 `AI_TOOLS` **且**该 Key 是否具备对应端点权限。**在两者都确认之前不得声称「已开通」「已生效」「已可用」。**
2. **网关请求体上限的准确值**：README 未记录，需用户在控制台确认 ≥ `AI_OCR_MAX_BYTES + 64 KiB`。
3. **`AI_TOOLS_BASE` 的派生是否对所有部署成立**：若 `AI_BASE` 指向非 DeepSeek 服务商，派生的 `/tools` 不存在 → 404 → `upstream_bad_gateway`。这类部署应保持 `AI_TOOLS` 为空。
4. **`AI_ASR_MAX_SECONDS` 对 Ogg Opus 不生效**：Ogg 页头不含时长，只能靠上游 120 s 兜底（超限 → 上游 400 → `upstream_bad_request`）。能力边界如实记录。
5. **TTS `pcm` 格式的截断无法证伪**：无容器结构可校验。默认 `wav` 是有意选择。

---

## 6. 错误码清单（实际实现，与 §6.2/§6.3 一致）

**自建 19 个**：`bad_request`、`unknown_action`、`tool_disabled`、`action_conflict`、`cors_denied`、`unauthorized`、`not_real_user`、`invite_only`、`not_configured`、`method_not_allowed`、`too_large`、`quota_exhausted`、`asr_bad_format`、`asr_too_long`、`tts_bad_format`、`tts_text_too_long`、`tts_content_risk`、`tts_truncated`、`tts_too_large`、`search_bad_query`、`fetch_bad_url`、`fetch_forbidden`、`fetch_no_content`、`ocr_bad_input`、`ocr_failed`。

**上游映射 17 个**：`upstream_bad_request`、`upstream_bad_gateway`、`upstream_unreachable`、`upstream_timeout`、`upstream_rate_limited`、`upstream_unavailable`、`asr_upload_timeout`、`too_large`、`fetch_forbidden`、`fetch_no_content`、`tts_content_risk`。

> 注：captain 早前口述的 `asr_bad_file`/`asr_too_large`/`ocr_too_large`/`tts_bad_text`/`ocr_bad_file`/`ocr_error_pages` 在规格 §6.2/§6.3 中 grep 命中为 0，**未实现**；`refund_failed` **不实现**（退款失败走 `.catch(() => {})` 静默，不改变用户已收到的响应）。

---

## 7. 复现方式

```bash
cd learning-hub
node --test tests/v34-gateway.test.js      # 45/45 pass
node --test tests/n12.test.js              # 原 chat 回归，全绿
node --test tests/*.test.js                # 513 pass / 1 fail（n9，见 §4）
git diff --check                           # 无输出
```

D39 是整套测试里最慢的一条（真实等待约 5 秒，用于验证超时与 `timedOut` 标志位），不是挂死。
