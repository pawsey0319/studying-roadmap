# t23 · R2 接线：登录后保存 AI 配置也写进账号同步文档

- 任务：t23（exec-a，attempt `7338f78e-3911-4141-ad88-b2bb17baae94`）
- 依据：`docs/release/v3.3-plan.md` §3 R2、`docs/release/v3.3-spec-account.md` §3–§4、t6 报告 `docs/release/reports/t6-account.md` §6 交接说明
- 基线提交：`aae81d8`（本轮未 commit、未 push）
- 结论：**已实现并通过验证**；没有真实 CloudBase 双设备联调，只做模块级与本地桩验证，真机双账号验证留给用户。

## 1. 问题取证（为什么必须做这一轮）

t6 把「AI 配置随账号同步」做到了登录那一刻：`learning-hub/src/ui/home.js:214-243` 的 `migrateAiConfig(login)` 在 `verify()` 成功后把 `store.localAi()` 的**非秘密**字段写成同步文档 `aiConfig/cfg`。但用户在设置页里改服务商 / 模型 / 预算走的是另一条路径：

| 位置 | 原实现 | 后果 |
| --- | --- | --- |
| `learning-hub/src/ui/agentui.js:40`（改前） | `export const saveCfg = c => { const { endpoint, ...rest } = c; return store.localSet('ai', rest); };` | 只写 IndexedDB 的 `local.ai`，**永远不进同步文档** |
| `learning-hub/src/ui/settings.js` `act('ai-save')` | 调 `saveCfg` 后一律写 `已保存` | 用户以为同步了，换设备后看不到 |
| `learning-hub/src/ui/home.js:226-231` | 仅在登录成功那一次调用 `migrateAiConfig` | 之后的修改不再上传 |

因此「换浏览器 / 清本地数据后重新登录同一账号，仍可直接使用平台模型」只对**登录那一刻的配置**成立；用户登录后再切换模型就丢了。这是 R2 验收项「换浏览器后重新登录仍可直接使用平台模型」的实际缺口。

另一处必须处理的事实：设置页把自带 Key 服务商的地址放在 `base` 字段（`learning-hub/src/ui/settings.js` 的 `#aiBase`，`act('ai-save')` 传 `base:`），而同步文档与 `sanitizeLocalAi` 用的字段名是 `endpoint`（`learning-hub/src/core/ai-config.js` 的 `sanitizeLocalAi`）。直接 `toSyncConfig(sanitizeLocalAi(rest))` 会让自定义接口的地址丢失，同步到新设备后 `endpoint` 为空、请求发不出去。

## 2. 改动清单

### 2.1 `learning-hub/src/core/ai-config.js`：新增纯函数 `localSaveToSync`

```js
export function localSaveToSync({ clean, gen, prev, now } = {}) {
  if (typeof gen !== 'string' || !gen) throw new Error('账号标识无效');
  const keep = prev && prev.accountGen === gen ? prev.keyCipher : null;
  return toSyncConfig(clean, gen, keep, Number.isInteger(now) ? now : Date.now());
}
```

- 与登录迁移（`home.js` 里的 `toSyncConfig(clean, gen, prevSame ? prevSame.keyCipher : null, Date.now())`）唯一区别：把「同代际沿用已有密文」的判断收进纯函数，两处调用点不会再各写一遍。
- **绝不新建明文**：`keyCipher` 只能来自 `prev`，而 `prev` 是已经过 `src/core/schema.js` 的 `aiConfig` 校验的同步文档；`clean` 里的 `key` 字段在 `toSyncConfig` 内被 `sanitizeLocalAi` 丢掉，不会进入返回值。
- **绝不因本机没 Key 就清空**：换设备 / 清了 IndexedDB 时本机没有 Key，但 `prev` 里别的设备加密上传的密文仍然原样保留。
- **跨账号不继承**：`prev.accountGen === gen` 才保留，否则置 `null`（与 `restoreSyncConfig` 的归属判定口径一致）。
- 传入非法 `gen` 抛错，由调用方 `saveCfg` 的 try/catch 兜住。

### 2.2 `learning-hub/src/ui/agentui.js`：`saveCfg` 变成「先本机、再尽力同步」

新增 import：`import { sanitizeLocalAi, accountGeneration, localSaveToSync } from '../core/ai-config.js';`

```js
export const saveCfg = async c => {
  const { endpoint, ...rest } = c;
  const saved = await store.localSet('ai', rest);
  let synced = false, error = '';
  try {
    const bind = typeof cloud.accountBinding === 'function' ? cloud.accountBinding() : null;
    if (bind && cloud.signedIn()) {
      // 快照必须在任何 await 之前取：await 之后账号可能已经登出/换人，凭这份快照交给 writeAiConfig 的 check() 拦下。
      const snap = cloud.captureBinding();
      const gen = await accountGeneration(bind.backend, bind.uid);
      const endpointStr = rest.endpoint || rest.base || (typeof endpoint === 'string' ? endpoint : '');
      const clean = sanitizeLocalAi({ ...rest, endpoint: endpointStr });
      const prev = typeof store.aiConfig === 'function' ? store.aiConfig() : null;
      cloud.writeAiConfig(snap, localSaveToSync({ clean, gen, prev, now: Date.now() }));
      synced = true;
    }
  } catch (e) { error = (e && e.message) || String(e) || '同步失败'; }
  return { saved, synced, error };
};
```

要点：
1. **本机优先**：`store.localSet('ai', rest)` 在任何云端动作之前完成，离线 / 未登录 / 云端报错都不影响本机保存结果。
2. **返回 `{saved, synced, error}`**：向后兼容——`learning-hub/src/ui/settings.js` 的 `importDOM`、媒体预设导入、`stt-save`、`prov.onchange` 四处调用都忽略返回值，未受影响。
3. **代际安全**：`captureBinding()` 在第一个 `await` 之前取快照；`cloud.writeAiConfig(c, value)` 内部先 `check(c)`（`generation` 变了就抛「账号或后端已改变，请重试」），再由 `store.putAiConfig` 走 schema 校验。A 账号的配置不可能在换到 B 之后落到 B 的文档里。
4. **`base` → `endpoint` 映射**：`rest.endpoint || rest.base || (字符串形式的 endpoint)`。hosted 的 `endpoint` 是取令牌的函数（`learning-hub/src/ai/providers.js` 的 hosted 分支），非字符串会被丢弃，避免把函数塞进同步文档。
5. **抛出全部吞掉**：云端失败只进 `error`，`saveCfg` 永不 reject——保存动作不会因为网络问题变成页面错误。
6. **不新增 cloud API 调用面**：只用到 t6 已导出的 `accountBinding()` / `captureBinding()` / `writeAiConfig()` / `signedIn()`，`tests/settings-loading.test.js` 对 settings.js 的 cloud mock 不受影响（同步逻辑全在本文件内）。

### 2.3 `learning-hub/src/ui/settings.js`：`act('ai-save')` 如实反馈同步结果

```js
const saveMsg = r => (!r || typeof r !== 'object') ? '已保存'
  : r.synced ? '已保存，并已同步到账号'
    : r.error ? `已保存到本机，云端同步失败：${r.error}`
      : '已保存（仅本机）';
```

hosted 分支与自带 Key 分支都改成 `const r = await saveCfg(...); $('#aiMsg').textContent = saveMsg(r);`。

- 三种文案对应三种真实状态：已同步 / 未登录或云端未配置（仅本机）/ 云端失败（附原因）。
- 对 `undefined` 返回值（`tests/settings-loading.test.js:32` 的 `saveCfg: async c => { config = c; }`）回落到「已保存」，该测试不受影响。

### 2.4 `learning-hub/src/store/cloud.js`

**未改动**。t6 已导出本轮需要的全部 API（`accountBinding` / `captureBinding` / `writeAiConfig` / `signedIn`），另起炉灶只会增加重复实现的风险。

### 2.5 新增 `learning-hub/tests/v33-r2-wiring.test.js`（9 个用例）

用 `readFile` + import 替换 + `data:` URL 加载**真实的 `src/ui/agentui.js`**（函数体原样执行，只把 import 换成桩、补充最小 DOM 壳），并对 `cloud` 用可注入失败的桩：

1. `localSaveToSync 把 provider/model/endpoint/budget 原样带进同步文档，updatedAt 用传入时间`
2. `同步文档序列化后不含明文 Key，也没有 key/apiKey/secret 等字段`（键集合固定为 8 个）
3. `同账号同代际保存时沿用已有 keyCipher，不因为本机没填 Key 就清空`
4. `换账号（代际不同）时不得继承上一个账号的 keyCipher`
5. `未登录时 saveCfg 只写 local.ai，不调用任何云端写入`（断言 `syncWrites.length === 0`、`endpoint` 不入本机存储）
6. `已登录时 saveCfg 把非秘密配置写进同步文档，base 映射成 endpoint`（并断言 `accountGen === accountGeneration('cloudbase','uid-A')`、序列化不含 KEY）
7. `await 之后账号已变（writeAiConfig 抛错）时 saveCfg 不抛，返回 synced:false 并带原因`（本机仍已保存）
8. `A 账号保存的同步文档在 B 账号下 restoreSyncConfig 返回 null`
9. `保存结果提示覆盖“已同步 / 仅本机 / 云端失败”三种情况`

## 3. 验收对照

| # | 验收项 | 证据 |
| --- | --- | --- |
| 1 | 已登录保存后同步文档 provider/model/endpoint/budget 与输入一致、`updatedAt` 等于传入 now | 用例 1、6 |
| 2 | 序列化不含用户 Key；无旧密文时 `keyCipher` 为 `null` | 用例 2、6（断言 `text.includes(KEY) === false` 且 `JSON.stringify` 不含 `sk-`） |
| 3 | 有旧密文且同代际时原样保留 | 用例 3（`assert.deepEqual(cfg.keyCipher, cipher)`） |
| 4 | 未登录时 `saveCfg` 不触发任何 cloud 写入 | 用例 5（`state.signedIn = false`，`syncWrites.length === 0`） |
| 5 | A 的同步文档对 B 不可用 | 用例 4、8 |
| 6 | await 后代际已变时不抛出、返回 `synced:false` | 用例 7（桩 `writeAiConfig` 抛「账号或后端已改变，请重试」） |

硬约束核对：
- 只改了 inScope 路径（见 §5），未触碰 `sw.js` / `index.html` / `home.js` / `PRD.md` / `README.md` / `src/core/schema.js`。
- 不上传、不打印任何明文 Key：`saveCfg` 只把 `sanitizeLocalAi` 的结果交给同步文档；`test` 里断言失败信息也不含 Key。
- `git diff --check` 干净；全量 366 pass / 0 fail。

## 4. 未覆盖项（如实说明）

1. **没有真实 CloudBase 双设备联调**。本轮验证是模块级（真实 `agentui.js` 源码 + 云函数桩）与纯函数级。真实的两台设备 / 两个浏览器登录同一账号，需要用户在有 `config.json` 的环境里手工验证：设备 A 登录 → 改模型 → 设备 B 登录同账号 → 检查设置页模型是否为 A 的选择。
2. **换账号 B 不串用 A 的额度**：属于云函数侧（`cloudbase/functions/ai`）按 uid 计费，本轮只保证前端文档不串（`restoreSyncConfig` + schema 的 `accountGen` 校验）。前端不再有第二条写入路径。
3. **同步口令解锁 UI 仍未接**（t6 已说明属可选增强）。`keyCipher` 目前只会由 T12 的 `encryptApiKey` 在用户显式设置口令时产生；本轮 `localSaveToSync` 只负责「沿用已有密文」，不会自己造密文。
4. `saveCfg` 返回对象新增字段 `saved/synced/error`；现有 4 个调用点忽略返回值，行为不变，但**未来调用方若依赖 Promise 的 truthy 值需注意**（原实现返回 `store.localSet` 的布尔结果）。

## 5. 实际改动路径

- `learning-hub/src/core/ai-config.js`（新增 `localSaveToSync`，+13 行；文件本身是 t6 新增的未跟踪文件）
- `learning-hub/src/ui/agentui.js`（新增 import + `saveCfg` 重写）
- `learning-hub/src/ui/settings.js`（`saveMsg` + `act('ai-save')` 两分支）
- `learning-hub/tests/v33-r2-wiring.test.js`（新建，189 行 / 9 用例）
- `learning-hub/docs/release/reports/t23-r2-wiring.md`（本文件）

## 6. 验证命令与结果

```
$ cd learning-hub && node --test tests/v33-r2-wiring.test.js
ℹ tests 9
ℹ pass 9
ℹ fail 0

$ cd learning-hub && node --test tests/*.test.js
ℹ tests 366
ℹ pass 366
ℹ fail 0

$ cd learning-hub && git diff --check
（无输出，exit 0）

$ cd learning-hub && grep -n "const VER" sw.js
3:const VER = 'lh-v3-17';

$ cd learning-hub && grep -c 'boot=20261201v32' index.html
1
```

回归重点：`tests/settings-loading.test.js`（10 pass）、`tests/v33-account.test.js`（11 pass）、`tests/cloud-auth-race.test.js` 全部通过，说明 `saveCfg` 的返回形状变更与 `#aiMsg` 文案变更没有破坏既有断言。

## 7. 给后续任务 / 用户的交接

- **给 t10（README）**：R2 的用户可见行为从「登录时同步一次」变成「已登录时每次保存都会同步非秘密配置」。README 里「AI 配置随账号同步」的表述无需再改（t12 报告已给出待合并语句），但如果写了「登录后同步一次」这类措辞，请改为「登录后自动同步」。
- **给用户（外部控制台 / 真机）**：
  1. 在 `learning-hub/cloudbase` 部署后的环境里，用两台设备或两个浏览器验证 §4.1。
  2. 若要验证密文保留：设备 A 设同步口令（当前 UI 未接，需手工调 `encryptApiKey`）→ 设备 B 登录同账号改模型 → 回到 A 检查密文仍在。
- **给 t12 后续**：若将来把 `keyCipher` 的生成接进 `saveCfg`，请直接在 `localSaveToSync` 的 `prev` 与 `clean` 之间加入「口令解锁后重新加密」分支，不要另写一份代际判断。
