// R2 接线（t23）：已登录状态下在设置页保存 AI 配置，也要写进账号同步文档；未登录只写本机。
// 这里不联网：cloud 全部用桩，同步文档的真实校验走 store/schema 的同一份规则由 writeAiConfig 桩体现。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as aiConfig from '../src/core/ai-config.js';
import * as aiCapability from '../src/core/ai-capability.js';

const { sanitizeLocalAi, accountGeneration, localSaveToSync, toSyncConfig, restoreSyncConfig } = aiConfig;
const GEN_A = 'sha256:' + 'a'.repeat(64);
const GEN_B = 'sha256:' + 'b'.repeat(64);
const KEY = 'sk-LIVE-should-never-leave-this-device';

/* ---------- 生产模块加载：只替换 import 与最小 DOM 壳，函数体原样执行 ---------- */
let instance = 0;
async function loadAgentUI(t, overrides = {}) {
  const localWrites = [], syncWrites = [];
  const state = {
    signedIn: true,
    binding: { backend: 'cloudbase', uid: 'uid-A', generation: 1 },
    throwOnWrite: null,
    local: { provider: 'hosted', model: '', key: '', budget: 0 },
    doc: null
  };
  const cloud = {
    hostedAI: () => true,
    aiEndpoint: async () => ({ url: 'https://example.test/ai', headers: {} }),
    aiInfo: async () => ({ models: ['flash'], visionModels: ['flash'] }),
    signedIn: () => state.signedIn,
    accountBinding: () => (state.signedIn ? { ...state.binding } : null),
    captureBinding: () => ({ generation: state.binding.generation, backend: {}, session: {} }),
    writeAiConfig: (snap, value) => {
      if (state.throwOnWrite) throw new Error(state.throwOnWrite);
      syncWrites.push(value);
    }
  };
  const store = {
    localGet: async key => (key === 'ai' ? state.local : null),
    localSet: async (key, value) => { localWrites.push([key, value]); return true; },
    aiConfig: () => state.doc,
    get: () => null, all: () => ({}), done: () => ({}), ui: () => ({}), saveUi: () => {}, setDone: () => {}
  };
  const bindings = {
    ...aiConfig, ...aiCapability, cloud, store,
    $: () => null, esc: v => String(v ?? ''), safeUrl: v => String(v ?? ''),
    M: { tracks: () => [], findStage: () => null, route: () => null, doing: () => [] },
    md: () => '', uid: () => 'x', hash: () => 'h', cost: () => 0,
    PROVIDERS: { modelscope: { model: 'ms' }, custom: { model: '', fmt: 'openai' } },
    transcribe: async () => '', understandAudio: async () => '', audioBudget: () => ({}),
    createVoiceController: () => ({ busy: false, cancel() {}, start: async () => {} }),
    recordingToWav: async () => ({}), updateSessionLog: () => ({}),
    withSessionLock: fn => fn(), createIntentBoundary: () => ({ invalidate() {} }),
    chatSnapshot: () => ({}), screenConsultHtml: () => '', takeScreenAttachment: async () => null,
    stopScreenConsult: () => {}, stageContext: () => null, extractBlocks: () => ({ blocks: [] }),
    cleanPlan: x => x, digestPrompt: () => '', digestText: () => '',
    AGENT_SPEC: { maxSteps: 2 }, buildSystem: () => '', promptStamp: () => '', trace: () => {},
    recordFeedback: () => {}, REASONS: [], applyMethodOps: () => {}, activeMethod: () => [],
    methodView: () => {}, addAttempt: () => {}, isMastered: () => false, mastery: () => ({}),
    masteryLines: () => [], suggestMastered: () => [], QKINDS: {},
    indexDigest: async () => {}, searchDigests: async () => [],
    act: () => {}, refresh: () => {}, toast: () => {}, PICK: 0, MAX_PICK: 0, pickBar: () => '',
    planCard: () => '', registerPlan: () => {}, stageLabel: () => '', openExport: () => {},
    searchPublic: async () => ({}), publicText: () => '', channelsText: () => '', channelCard: () => '',
    srcItem: x => x, mergeSources: () => [], backgroundSources: () => [], SRC_LABEL: {},
    stat: () => {}, currentPcGrant: () => null, pcList: async () => ({}), pcRead: async () => ({}),
    chat: async () => ({ text: '', usage: { in: 0, out: 0 } }),
    ...overrides
  };
  const key = `__r2Wiring${++instance}`;
  globalThis[key] = bindings;
  t.after(() => { delete globalThis[key]; });
  let source = await readFile(new URL('../src/ui/agentui.js', import.meta.url), 'utf8');
  source = 'const window = globalThis.window || { addEventListener() {}, speechSynthesis: null };\n'
    + 'const document = globalThis.document || { addEventListener() {}, hidden: false };\n'
    + 'const navigator = globalThis.navigator || { mediaDevices: null, vibrate() {} };\n' + source;
  source = source.replace(/^import (.+) from '[^']+';$/gm, (_, clause) => {
    if (clause.startsWith('* as ')) return `const ${clause.slice(5)} = globalThis[${JSON.stringify(key)}][${JSON.stringify(clause.slice(5))}] || {};`;
    // clause 已带花括号（如 `{ $, esc }`），只把 `as` 换成 `:`，别再自己拼花括号。
    return `const ${clause.replace(/ as /g, ': ')} = new Proxy(globalThis[${JSON.stringify(key)}], { get: (o, k) => o[k] ?? (() => {}) });`;
  });
  const mod = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
  return { mod, state, localWrites, syncWrites };
}

/* ---------- 1. 纯函数：本机保存 → 同步文档 ---------- */
test('localSaveToSync 把 provider/model/endpoint/budget 原样带进同步文档，updatedAt 用传入时间', () => {
  const now = 1767225600000;
  const clean = sanitizeLocalAi({ provider: 'custom', model: 'my-model', endpoint: 'https://api.example.com/v1', budget: 42, key: KEY });
  const cfg = localSaveToSync({ clean, gen: GEN_A, prev: null, now });
  assert.equal(cfg.v, 1);
  assert.equal(cfg.accountGen, GEN_A);
  assert.equal(cfg.provider, 'custom');
  assert.equal(cfg.model, 'my-model');
  assert.equal(cfg.endpoint, 'https://api.example.com/v1');
  assert.equal(cfg.budget, 42);
  assert.equal(cfg.updatedAt, now, 'updatedAt 必须是本次保存时间，而不是 Date.now() 的抖动值');
  assert.equal(cfg.keyCipher, null, '本机没有密文时同步文档只能是 null');
});

/* ---------- 2. 绝不含明文 Key ---------- */
test('同步文档序列化后不含明文 Key，也没有 key/apiKey/secret 等字段', () => {
  const clean = sanitizeLocalAi({ provider: 'custom', model: 'm', endpoint: 'https://api.example.com', budget: 1, key: KEY });
  const cfg = localSaveToSync({ clean, gen: GEN_A, prev: null, now: 1 });
  const text = JSON.stringify(cfg);
  assert.equal(text.includes(KEY), false, '同步文档不得出现明文 Key');
  assert.equal(text.includes('sk-'), false);
  assert.deepEqual(Object.keys(cfg).sort(), ['accountGen', 'budget', 'endpoint', 'keyCipher', 'model', 'provider', 'updatedAt', 'v'].sort());
  assert.equal('key' in cfg, false);
});

/* ---------- 3. 同一代际的已有密文原样保留 ---------- */
test('同账号同代际保存时沿用已有 keyCipher，不因为本机没填 Key 就清空', () => {
  const cipher = { v: 1, alg: 'AES-GCM-256', kdf: 'PBKDF2-SHA-256', iterations: 310000, salt: 'a'.repeat(22), iv: 'b'.repeat(16), ciphertext: 'c'.repeat(24) };
  const prev = { ...toSyncConfig(sanitizeLocalAi({ provider: 'custom' }), GEN_A, cipher, 5) };
  const cfg = localSaveToSync({ clean: sanitizeLocalAi({ provider: 'custom', model: 'new' }), gen: GEN_A, prev, now: 9 });
  assert.deepEqual(cfg.keyCipher, cipher, '密文必须原样保留');
  assert.equal(cfg.model, 'new', '其它字段仍按本次保存更新');
  assert.equal(JSON.stringify(cfg).includes(KEY), false);
});

/* ---------- 4. 不同代际不继承密文 ---------- */
test('换账号（代际不同）时不得继承上一个账号的 keyCipher', () => {
  const cipher = { v: 1, alg: 'AES-GCM-256', kdf: 'PBKDF2-SHA-256', iterations: 310000, salt: 'a'.repeat(22), iv: 'b'.repeat(16), ciphertext: 'c'.repeat(24) };
  const prevA = toSyncConfig(sanitizeLocalAi({ provider: 'custom' }), GEN_A, cipher, 5);
  const cfg = localSaveToSync({ clean: sanitizeLocalAi({ provider: 'custom' }), gen: GEN_B, prev: prevA, now: 9 });
  assert.equal(cfg.keyCipher, null, 'B 账号不能拿到 A 账号的密文');
  assert.equal(cfg.accountGen, GEN_B);
});

/* ---------- 5. 未登录：只写本机，不发任何云端写入 ---------- */
test('未登录时 saveCfg 只写 local.ai，不调用任何云端写入', async t => {
  const { mod, state, localWrites, syncWrites } = await loadAgentUI(t);
  state.signedIn = false;
  const r = await mod.saveCfg({ provider: 'custom', model: 'm', key: KEY, base: 'https://api.example.com', budget: 3 });
  assert.equal(localWrites.length, 1);
  assert.equal(localWrites[0][0], 'ai');
  assert.equal(localWrites[0][1].key, KEY, 'Key 仍只存本机');
  assert.equal('endpoint' in localWrites[0][1], false, 'endpoint 不入本机存储');
  assert.equal(syncWrites.length, 0, '未登录不得产生同步文档写入');
  assert.equal(r.synced, false);
  assert.equal(r.error, '');
});

/* ---------- 6. 已登录：写入同步文档且字段与界面一致 ---------- */
test('已登录时 saveCfg 把非秘密配置写进同步文档，base 映射成 endpoint', async t => {
  const { mod, state, localWrites, syncWrites } = await loadAgentUI(t);
  const r = await mod.saveCfg({ provider: 'custom', model: 'my-model', key: KEY, base: 'https://api.example.com/v1', budget: 7 });
  assert.equal(syncWrites.length, 1, '已登录必须写入同步文档');
  const cfg = syncWrites[0];
  assert.equal(cfg.provider, 'custom');
  assert.equal(cfg.model, 'my-model');
  assert.equal(cfg.endpoint, 'https://api.example.com/v1', '本机的 base 要落成同步文档的 endpoint');
  assert.equal(cfg.budget, 7);
  assert.equal(cfg.accountGen, await accountGeneration('cloudbase', 'uid-A'));
  assert.equal(JSON.stringify(cfg).includes(KEY), false, '同步文档不得含明文 Key');
  assert.equal(localWrites[0][1].key, KEY);
  assert.equal(r.synced, true);
  assert.equal(r.error, '');
  assert.ok(state.doc === null, '测试桩不改动 store 状态');
});

/* ---------- 7. 迟到的写入被代际守卫拒绝且不抛 ---------- */
test('await 之后账号已变（writeAiConfig 抛错）时 saveCfg 不抛，返回 synced:false 并带原因', async t => {
  const { mod, state, localWrites } = await loadAgentUI(t);
  state.throwOnWrite = '账号或后端已改变，请重试';
  const r = await mod.saveCfg({ provider: 'hosted', model: 'flash', key: '', budget: 0 });
  assert.equal(r.synced, false);
  assert.match(r.error, /账号或后端已改变/);
  assert.equal(localWrites.length, 1, '本机保存不受云端失败影响');
  assert.equal(localWrites[0][1].model, 'flash');
});

/* ---------- 8. A 账号的同步文档对 B 不可用 ---------- */
test('A 账号保存的同步文档在 B 账号下 restoreSyncConfig 返回 null', async t => {
  const { mod, syncWrites } = await loadAgentUI(t);
  await mod.saveCfg({ provider: 'custom', model: 'a-only', key: KEY, base: 'https://api.example.com', budget: 1 });
  const remote = syncWrites[0];
  assert.equal(restoreSyncConfig(remote, await accountGeneration('cloudbase', 'uid-B')), null, 'B 不能恢复 A 的配置');
  assert.deepEqual(restoreSyncConfig(remote, await accountGeneration('cloudbase', 'uid-A')).model, 'a-only');
});

/* ---------- 9. 设置页提示文案覆盖三种结果 ---------- */
test('保存结果提示覆盖“已同步 / 仅本机 / 云端失败”三种情况', async () => {
  const source = await readFile(new URL('../src/ui/settings.js', import.meta.url), 'utf8');
  assert.match(source, /已保存，并已同步到账号/);
  assert.match(source, /已保存（仅本机）/);
  assert.match(source, /已保存到本机，云端同步失败：/);
  assert.match(source, /const saveMsg = r =>/, '提示文案必须由保存结果推导，而不是固定“已保存”');
});
