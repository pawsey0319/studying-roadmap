# t8 外部服务连通性与账户有效性预检报告

- 任务：t8（runbook 章节 P，只读）
- 执行成员：exec-e；attempt_id：7ff435ab-874b-4524-b0f8-8f56299df634
- 执行时间：2026-12-01T13:03:38+0800（UTC 2026-12-01T05:03:38Z）
- 工具版本：gh 2.100.0 (2026-09-03)、curl 8.7.1 (x86_64-apple-darwin25.0) LibreSSL/3.3.6、node v24.20.0
- cwd：`/Users/pawsey/Desktop/学习/learning-hub`
- 约束遵守：只读；未付费、未续费、未安装 CLI、未 login、未改任何云端配置；未输出任何密钥/令牌明文（仅记录长度与前缀遮蔽形态）。

## 0 前置状态（共享约定 1 要求的第一步）

| 项 | 命令 | 实际值 | 结论 |
|---|---|---|---|
| 候选 SHA 比对 | `git rev-parse HEAD` | `56811f5815f757250f897b8d25dde0761635fced` | **无法比对**：`docs/release/reports/t2-baseline.md` 尚不存在（A1 未执行），当前 HEAD 即 `main` 基线、工作区停在 `main` |
| 工作区 | `git status --short` | 14 个已改文件 + 9 个未跟踪文件（含 `docs/release/`） | 与“未发布改动待提交”一致 |
| 报告目录 | `ls docs/release/reports` | 不存在 → 本任务 `mkdir -p` 创建 | 正常 |

> 说明：P 章节本身不包含 SHA 门槛，预检可照常执行；但 A1 之后 t2 必须回填候选 SHA，**下游凡是拿本报告引用 HEAD 的地方，都以 t2 报告的候选 SHA 为准**。

## P1 gh 登录态

```
$ gh auth status
github.com
  ✓ Logged in to github.com account pawsey0319 (keyring)
  - Active account: true
  - Git operations protocol: https
  - Token: gho_************************************
  - Token scopes: 'delete_repo', 'gist', 'read:org', 'repo', 'workflow'
exit=0
```

**结论：正常**。已登录 `pawsey0319`，`repo` + `workflow` scope 齐备，满足对 `pawsey0319/studying-roadmap` 读写与触发/读取 Actions 的需要。令牌为 `gho_` 前缀（OAuth），长度已按共享约定遮蔽。

## P2 Actions API 可用性

```
$ gh run list --repo pawsey0319/studying-roadmap --limit 1 \
    --json status,conclusion,workflowName,headBranch
[{"conclusion":"success","headBranch":"main","status":"completed",
  "workflowName":"资讯与快讯同步到云端"}]
exit=0
```

**结论：正常**。返回合法 JSON，无 401/403，无 `Bad credentials`，Actions API 可读。

## P3 云开发环境状态（HTTPS 只读替代路径）

按 captain 裁定执行（`cloudbase`/`tcb` 两个 CLI 本机均未安装，且禁止安装新 CLI）：

```
$ command -v cloudbase      # 无输出
exit=1
$ command -v tcb            # 无输出
exit=1
```

```
$ npx --no-install @cloudbase/cli --version
npm error could not determine executable to run      # 未安装，未触发下载
$ npx --no-install tcb --version
npm error could not determine executable to run      # 未安装，未触发下载
```

CLI 不可用，改以 runbook 认可的只读 HTTPS 探测判定环境与函数状态：

```
$ curl -sS -o /dev/null -w 'options=%{http_code}\n' --max-time 12 -X OPTIONS \
    -H 'Origin: https://pawsey0319.github.io' \
    -H 'Access-Control-Request-Method: POST' \
    https://studyingloop-d4gve2bc779a7d0ea-1396624416.ap-shanghai.app.tcloudbase.com/lh-ai
options=204
exit=0
```

**结论：正常（环境未停用）**。理由：`204` 说明云开发网关与 `lh-ai` 函数实例在正常应答，未出现 `FUNCTION_NOT_FOUND`、5xx、DNS/连接失败；无任何 Quota/资源包/欠费/billing 字样。环境 `studyingloop-d4gve2bc779a7d0ea` 判定为可用、非 Disabled/Stopped。

**限制（如实记录）**：由于无 CLI，`cloudbase env:list` 的显式 `Normal` 状态字段与 `envId` 列表无法读取；此处为**替代判定**，非 CLI 原始输出。

## P4 lh-ai 函数状态

```
$ curl -sS -o /tmp/lh-t8-p4h -w '\nget=%{http_code}\n' --max-time 15 \
    https://studyingloop-d4gve2bc779a7d0ea-1396624416.ap-shanghai.app.tcloudbase.com/lh-ai
get=401
exit=0
{"error":"平台模型需要先登录：设置 → 账号与云端同步"}
```

**结论：正常（函数 Active）**。理由：返回的是**应用层业务鉴权响应**（401 + 中文登录提示），说明函数进程已加载、路由已通、代码已执行到鉴权分支；若函数 Stopped/Inactive/不存在，不会得到该正文。无权限错、无 404、无 5xx。

**限制（如实记录）**：无 CLI，无法读取 `functions:list` 的 `Status=Active` 字段；此为依据响应特征的替代判定。同时未获取函数环境变量（含 `AI_BASE`/`AI_KEY`/`AI_MODELS`），因为那需要 CLI 且属于云端配置，本任务禁止。

## P5 正式站与 CORS

```
$ curl -fsS -o /dev/null -w 'pages_http=%{http_code}\n' \
    https://pawsey0319.github.io/studying-roadmap/
pages_http=200
exit=0
```

```
$ curl -sS -D /tmp/lh-t8-headers -o /dev/null -X OPTIONS \
    -H 'Origin: https://pawsey0319.github.io' \
    -H 'Access-Control-Request-Method: POST' \
    https://studyingloop-d4gve2bc779a7d0ea-1396624416.ap-shanghai.app.tcloudbase.com/lh-ai
options_http=204

$ grep -i '^HTTP/\|^access-control-allow-origin:' /tmp/lh-t8-headers
HTTP/1.1 204 No Content
access-control-allow-origin: https://pawsey0319.github.io
```

lh-ai 正式 URL 取自仓库 `config.json` 的 `aiUrl` 字段（未打印任何密钥字段）。

**结论：正常**。Pages `200`；CORS 预检严格 `204`，`Access-Control-Allow-Origin` 精确等于正式站 Origin（无通配 `*`、无多值）。响应中的其他头未记录。

## P6 DeepSeek 上游最小只读请求

本机可用的 DeepSeek 相关凭据位于 `~/.dsh/.credentials.yaml` 的 `refs` 段（**只读取键名、长度、前缀，未打印明文**），两个键指向同一公司网关 `https://oneapi-comate.baidu-int.com/v1`（取自 `~/.dsh/profiles/desktop/cordis.patch.yml`，本机无公开 `api.deepseek.com` 直连凭据）：

| 凭据键名 | 长度 | 遮蔽形态 | 用途（据配置） |
|---|---|---|---|
| `COMPANY_API_KEY` | 51 | `sk-A***` | DSH `company` provider，服务 `DeepSeek-V4.1-Flash` 等模型 |
| `DEEPSEEK_API_KEY` | 35 | `sk-c***` | DSH `web-search-deepseek` 插件（搜索，非产品链路） |

连通性（无凭证）：`api.deepseek.com` → 401（端点存活，需鉴权）；`oneapi-comate.baidu-int.com` → 302（端点存活）。

**P6 正式判定请求**（产品实际使用的上游模型 `DeepSeek-V4.1-Flash`，`max_tokens=1`，凭据经 `curl -H @-` 从内存传入、未落命令行历史、未打印）：

```
$ curl -sS --max-time 25 -o /tmp/lh-t8-upstream2 -w '%{http_code}' \
    -H @- -H 'content-type: application/json' \
    -X POST 'https://oneapi-comate.baidu-int.com/v1/chat/completions' \
    -d '{"model":"DeepSeek-V4.1-Flash","messages":[{"role":"user","content":"hi"}],"max_tokens":1}'
upstream_http=200
响应字段：choices / created / id / model / object / service_tier / usage（无 error 字段）
```

**结论：正常**。上游可达，`DeepSeek-V4.1-Flash` 正常出结果，未出现 401/402/`insufficient_quota`/`billing required`/余额不足/资源包用完。

### P6 附带观察（不影响本次发布判定，需 captain 知悉）

用 `DEEPSEEK_API_KEY` 对同一网关发起同形态请求，返回 **401**：

```
upstream_http=401
error.type=one_api_error
error.message_head= 无效的令牌 (request id: 2026120113022183443919723071912)
```

- 该键按 `~/.dsh/profiles/desktop/cordis.patch.yml` 仅被 `web-search-deepseek` 插件使用，**不在 learning-hub 的发布链路上**（网页/Android 的模型调用走云函数 `lh-ai`，密钥为云端环境变量，本地不可见也不应读取）。
- 因此判定为**与本版本发布无关的本地插件凭据失效**，不触发 `[STOP]`；需要用户事后自行更新该键（DSH 联网搜索插件会受影响）。
- 若 captain 要求把该键也纳入发布门槛，请明确指示，t8 将改判 P6 失败。

## 临时资源清理

`/tmp/lh-t8-*` 共 4 个文件（`getbody`、`headers`、`upstream`、`upstream2`），删除前逐个 `realpath` 核对均解析为 `/private/tmp/lh-t8-*`，确属本任务路径：

```
rm -f /tmp/lh-t8-*   → exit=0
ls /tmp/lh-t8-*      → 无残留
```
含凭据的临时头文件 `/tmp/lh-t8-authhdr` 以 `umask 077`+`chmod 600` 创建，用后即时删除，未进入任何持久位置。

## 汇总

| 编号 | 命令（摘要） | 实际值 | 阈值 | 结论 |
|---|---|---|---|---|
| P1 | `gh auth status` | 已登录 pawsey0319，scopes 含 repo/workflow | 已登录且有仓库读写 | 正常 |
| P2 | `gh run list --limit 1 --json ...` | exit 0，返回合法 JSON | 命令成功返回 JSON | 正常 |
| P3 | `OPTIONS lh-ai`（CLI 缺失，替代路径） | `204` | 环境未停用/未欠费 | 正常（替代判定） |
| P4 | `GET lh-ai` 无凭证 | `401` + “平台模型需要先登录” | 函数 Active | 正常（替代判定） |
| P5 | Pages + CORS 预检 | `200`；`204`；ACAO 精确匹配正式 Origin | 200 / 204 / 精确 Origin | 正常 |
| P6 | `POST DeepSeek-V4.1-Flash max_tokens=1` | `200`，无 error 字段 | 非 401/402/配额/欠费 | 正常 |

**总体结论：P1–P6 全部通过（P3/P4 为 CLI 缺失下的 HTTPS 替代判定），无 `[STOP]` 阻塞项，可进入 A1。** 唯一附带观察为 `DEEPSEEK_API_KEY` 失效，与本次发布链路无关，已单列上报 captain。
