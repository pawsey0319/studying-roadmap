// R1/R2：首页登录入口（含诚实的微信/QQ 未配置入口）+ 账号 AI 配置同步（只同步非秘密方式）。
// 纯函数直接 import；home.js 用依赖桩整体执行（与 tests/settings-loading.test.js 同一套 data: ESM 做法），
// 因此这里断言的是真实生产代码路径，而不是复制一份实现。
// 安全约束：任何断言失败消息都不得包含明文 Key（见 §6 用例 10、11）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import * as aiConfig from '../src/core/ai-config.js';
import { validFor, DOC_NAMES } from '../src/core/schema.js';

const {
  AI_CONFIG_KEY, sanitizeLocalAi, accountGeneration, sameAccount, toSyncConfig,
  restoreSyncConfig, needsUnlock, chooseConfig, encryptApiKey, decryptApiKey
} = aiConfig;

const GEN_A = 'sha256:' + 'a'.repeat(64);
const BASE = { v: 1, accountGen: GEN_A, provider: 'hosted', model: 'm', endpoint: '', budget: 0, keyCipher: null, updatedAt: 1 };

const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
// accountGeneration 走真实 crypto.subtle.digest，是真正的异步任务，微任务轮转不够，必须让出事件循环。
const settle = (ms = 60) => new Promise(r => setTimeout(r, ms));

/* ---------- home.js 依赖桩：动作、事件监听、cloud 会话代际都按生产语义模仿 ---------- */
let cached = null;
async function home() {
  if (cached) return cached;
  const actions = new Map(), listeners = new Map(), state = {
    avail: true, err: '', migrated: false, needsUnlock: false, remote: null, localConfig: null,
    gen: 0, sess: null, writes: [], aiErrors: [], aiWrites: 0,
    sendCalls: 0, verifyCalls: 0, syncCalls: 0, refreshes: 0,
    sendImpl: null, verifyImpl: null, syncImpl: null, localAiImpl: async () => null
  };
  let encryptCalls = 0;

  const signIn = id => { state.gen++; state.sess = { access: id + '-token', uid: id, email: id + '@test' }; };
  const signOut = () => { state.gen++; state.sess = null; };
  const captureBinding = () => ({ generation: state.gen, backend: { kind: 'mock' }, session: state.sess });
  const accountBinding = () => (state.sess ? { backend: 'mock', uid: state.sess.uid, generation: state.gen } : null);

  const cloud = {
    get error() { return state.err; },
    available: () => state.avail,
    signedIn: () => !!(state.sess && state.sess.access),
    email: () => (state.sess && state.sess.email) || '',
    justMigrated: () => state.migrated,
    // 本轮后端恒为 false；这里如实返回未配置，渲染层必须给出禁用态而不是可点击链接。
    socialCapability: () => ({ enabled: false, reason: 'not-configured' }),
    accountBinding, captureBinding,
    aiConfigStatus: () => ({
      signedIn: !!(state.sess && state.sess.access),
      hasRemote: !!state.remote, needsUnlock: state.needsUnlock, error: ''
    }),
    remoteAiConfig: () => state.remote,
    setAiConfigError: msg => { state.aiErrors.push(String(msg)); },
    clearAiSecrets: () => {},
    writeAiConfig: (c, value) => {
      if (!c || c.generation !== state.gen) throw new Error('账号或后端已改变，请重试');
      if (!state.sess) throw new Error('登录已过期，为保护账号数据请重新登录。');
      state.writes.push({ uid: state.sess.uid, value, valid: validFor('aiconfig')(AI_CONFIG_KEY, value) });
    },
    sendCode: async addr => { state.sendCalls++; return state.sendImpl ? state.sendImpl(addr) : { email: addr }; },
    verify: async code => {
      state.verifyCalls++;
      if (state.verifyImpl) return state.verifyImpl(code);
      signIn('A');
      return { account: accountBinding(), session: captureBinding() };
    },
    syncNow: async () => { state.syncCalls++; if (state.syncImpl) return state.syncImpl(); },
    signOut
  };

  const deps = {
    '../util.js': { esc: s => String(s ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;') },
    '../model.js': {
      state: () => ({ stages: [], doneStages: 0 }), routes: () => [], routeHasNew: () => false,
      findStage: () => null, route: () => null, track: () => null, routeName: x => x
    },
    '../store/index.js': {
      localAi: () => state.localAiImpl(), aiConfig: () => state.localConfig,
      putAiConfig: () => { state.aiWrites++; }
    },
    '../core/progress.js': { stageStatus: () => ({}) },
    '../core/mastery.js': { nextItems: () => [] },
    './kit.js': { act: (n, f) => actions.set(n, f), refresh: () => { state.refreshes++; }, newsRow: () => '', trackTag: () => '', routeTag: () => '', PICK: { on: false } },
    './suggest.js': { pendingSuggestions: () => [] },
    '../store/cloud.js': cloud,
    '../core/ai-config.js': { ...aiConfig, encryptApiKey: (...a) => { encryptCalls++; return aiConfig.encryptApiKey(...a); } }
  };

  const docListeners = new Map();
  const document = {
    addEventListener: (type, fn) => { docListeners.set(type, fn); },
    getElementById: () => null, querySelector: () => null, querySelectorAll: () => []
  };
  const window = { addEventListener() {} };

  const key = '__v33Account';
  globalThis[key] = { deps, document, window };
  let source = await readFile(new URL('../src/ui/home.js', import.meta.url), 'utf8');
  source = source.replace(/^import (.+) from '([^']+)';$/gm, (_, names, p) => {
    const binding = names.startsWith('* as ') ? names.slice(5) : names;
    return `const ${binding} = globalThis[${JSON.stringify(key)}].deps[${JSON.stringify(p)}];`;
  });
  source = `const { document, window } = globalThis[${JSON.stringify(key)}];\n` + source;
  let mod;
  try { mod = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64')); }
  finally { delete globalThis[key]; }

  // 表单桩：submit 监听器只认 closest('[data-home-form]') 与 #homeCloudEmail/#homeCloudCode/#homeCloudAgree
  const form = (kind, { email = '', code = '', agree = true } = {}) => {
    const emailInput = { id: 'homeCloudEmail', value: email };
    const codeInput = { id: 'homeCloudCode', value: code };
    const agreeBox = { id: 'homeCloudAgree', checked: agree };
    const el = {
      dataset: { homeForm: kind },
      querySelector: sel => (sel === '#homeCloudEmail' ? emailInput : sel === '#homeCloudCode' ? codeInput : null),
      parentElement: { querySelector: sel => (sel === '#homeCloudAgree' ? agreeBox : null) }
    };
    return { el, emailInput, codeInput, agreeBox };
  };
  const submit = ({ el }) => {
    const fn = docListeners.get('submit');
    assert.equal(typeof fn, 'function', 'home.js 必须注册 submit 监听');
    fn({ preventDefault() {}, target: { closest: () => el } });
  };

  cached = { mod, actions, state, form, submit, signIn, signOut, accountBinding, captureBinding, encryptCalls: () => encryptCalls, docListeners };
  return cached;
}

/* ---------- 1. 净化：同步载荷里不能出现秘密 ---------- */
test('sanitizeLocalAi strips secrets from sync payload', () => {
  const clean = sanitizeLocalAi({
    provider: 'modelscope', model: 'x'.repeat(200), key: 'sk-LEAK-1111', apiKey: 'sk-LEAK-2222',
    endpoint: 'http://insecure.example.com', budget: -5, extra: { token: 'sk-LEAK-3333' }, secret: 'sk-LEAK-4444'
  });
  assert.equal(clean.provider, 'modelscope', '允许的 provider 保留');
  assert.equal(clean.model.length, 120, 'model 必须截断到 120');
  assert.equal(clean.endpoint, '', '非 https endpoint 一律丢弃');
  assert.equal(clean.budget, 0, '非法预算回落到 0');
  assert.deepEqual(Object.keys(clean).sort(), ['budget', 'endpoint', 'key', 'model', 'provider'], '只保留五个本地字段');
  assert.equal('apiKey' in clean, false);
  assert.equal('extra' in clean, false);
  assert.equal('secret' in clean, false);

  const sync = toSyncConfig(clean, GEN_A, null, 1700000000000);
  const json = JSON.stringify(sync);
  assert.equal(json.includes('sk-LEAK'), false, '同步文档不得含明文 Key（含 apiKey/secret 变体）');
  assert.equal(/"(?:apiKey|secret|token|key)"\s*:/.test(json), false, '同步文档不得出现秘密字段名');
  assert.equal(sync.keyCipher, null);
  assert.deepEqual(Object.keys(sync).sort(), ['accountGen', 'budget', 'endpoint', 'keyCipher', 'model', 'provider', 'updatedAt', 'v']);
});

/* ---------- 2. schema：合法值通过，越界/未知字段拒绝 ---------- */
test('schema accepts bounded aiConfig and rejects malformed values', () => {
  const valid = validFor('aiconfig');
  assert.equal(DOC_NAMES.includes('aiconfig'), true, 'aiConfig 必须在同步文档清单里');
  assert.equal(valid(AI_CONFIG_KEY, BASE), true);
  assert.equal(valid('cfg', { ...BASE, accountGen: 'a' }), true, '短代际串也接受（只做长度/字符边界）');
  assert.equal(valid('cfg', { ...BASE, accountGen: '' }), false);
  assert.equal(valid('cfg', { ...BASE, accountGen: 'a'.repeat(81) }), false);
  assert.equal(valid('cfg', { ...BASE, accountGen: 5 }), false);
  assert.equal(valid('cfg', { ...BASE, accountGen: 'a\u0007b' }), false, '控制字符拒绝');
  assert.equal(valid('other', BASE), false, '主键必须固定为 cfg');
  assert.equal(valid('cfg', { ...BASE, provider: 'openai' }), false);
  assert.equal(valid('cfg', { ...BASE, endpoint: 'http://plain.example.com' }), false, 'endpoint 必须 https');
  assert.equal(valid('cfg', { ...BASE, budget: 1.5 }), false);
  assert.equal(valid('cfg', { ...BASE, budget: 100000001 }), false);
  assert.equal(valid('cfg', { ...BASE, model: 'm'.repeat(121) }), false);
  assert.equal(valid('cfg', { ...BASE, updatedAt: -1 }), false);
  assert.equal(valid('cfg', { ...BASE, v: 2 }), false);
  const cipherOk = { v: 1, alg: 'AES-GCM-256', kdf: 'PBKDF2-SHA-256', iterations: 310000, salt: 'A'.repeat(22), iv: 'B'.repeat(16), ciphertext: 'C'.repeat(40) };
  assert.equal(valid('cfg', { ...BASE, keyCipher: cipherOk }), true);
  assert.equal(valid('cfg', { ...BASE, keyCipher: { ...cipherOk, iterations: 1000 } }), false);
  assert.equal(valid('cfg', { ...BASE, keyCipher: { ...cipherOk, salt: 'A'.repeat(10) } }), false);
  assert.equal(valid('cfg', { ...BASE, keyCipher: { ...cipherOk, iv: 'B'.repeat(20) } }), false);
  assert.equal(valid('cfg', { ...BASE, keyCipher: { ...cipherOk, ciphertext: 'C'.repeat(8193) } }), false);
  assert.equal(valid('cfg', { ...BASE, keyCipher: { ...cipherOk, extra: 'x' } }), false, '密文子字段白名单');
  assert.equal(valid('cfg', { ...BASE, apiKey: 'sk-STRAY' }), false, '未知字段（明文 Key）必须拒绝');
  assert.equal(valid('cfg', { ...BASE, token: 'x' }), false);
  assert.equal(valid('cfg', { ...BASE, model: 'm'.repeat(20000) }), false, '超长/超限值拒绝');
  assert.equal(valid('cfg', { ...BASE, endpoint: 'https://' + 'a'.repeat(520) }), false);
});

/* ---------- 3. 账号代际派生 ---------- */
test('accountGeneration is stable per backend and uid', async () => {
  const a1 = await accountGeneration('cloudbase', 'uid-A');
  const a2 = await accountGeneration('cloudbase', 'uid-A');
  assert.equal(a1, a2, '同一账号必须稳定');
  assert.match(a1, /^sha256:[0-9a-f]{64}$/);
  assert.ok(a1.length <= 80, '代际串必须能放进 schema 的 80 字符上限');
  assert.notEqual(a1, await accountGeneration('cloudbase', 'uid-B'), '换 uid 必须不同');
  assert.notEqual(a1, await accountGeneration('supabase', 'uid-A'), '换后端必须不同');
  assert.equal(a1.includes('uid-A'), false, 'uid 不得原样出现');
  await assert.rejects(accountGeneration('', 'uid-A'), /账号标识无效/);
  await assert.rejects(accountGeneration('cloudbase', ''), /账号标识无效/);
});

/* ---------- 4. 会话代际比较 ---------- */
test('sameAccount distinguishes session generation', () => {
  const a = { backend: 'cloudbase', uid: 'A', generation: 3 };
  assert.equal(sameAccount(a, { ...a }), true);
  assert.equal(sameAccount(a, { ...a, uid: 'B' }), false, 'A→B 不同账号');
  assert.equal(sameAccount(a, { ...a, generation: 4 }), false, 'A→B→A 换了代际仍是新会话');
  assert.equal(sameAccount(a, { ...a, backend: 'supabase' }), false);
  assert.equal(sameAccount(a, { backend: 'cloudbase', uid: 'A' }), false, '缺少代际不算同一会话');
  assert.equal(sameAccount(null, a), false);
});

/* ---------- 5. 恢复与解锁判断 ---------- */
test('restoreSyncConfig rejects wrong account generation', async () => {
  const gen = await accountGeneration('cloudbase', 'uid-A');
  const remote = toSyncConfig({ provider: 'modelscope', model: 'qwen', endpoint: '', budget: 20 }, gen, null, 5);
  const same = restoreSyncConfig(remote, gen);
  assert.equal(same.provider, 'modelscope');
  assert.equal(same.model, 'qwen');
  assert.equal(same.budget, 20);
  assert.equal(restoreSyncConfig(remote, await accountGeneration('cloudbase', 'uid-B')), null, '不同账号必须拒绝，且这是唯一的归属判定');
  assert.equal(restoreSyncConfig({ ...remote, v: 2 }, gen), null, '未知版本拒绝');
  assert.equal(restoreSyncConfig(null, gen), null);
  assert.equal(needsUnlock(remote), false);
  assert.equal(needsUnlock({ ...remote, keyCipher: { ciphertext: 'abc' } }), true, 'needsUnlock 只由 keyCipher 决定');
  assert.equal(needsUnlock({ ...remote, keyCipher: null }), false);
});

/* ---------- 6. 冲突选择 ---------- */
test('chooseConfig uses newest updatedAt and remote wins ties', () => {
  const local = { provider: 'hosted', updatedAt: 10 };
  const remote = { provider: 'modelscope', updatedAt: 20 };
  assert.equal(chooseConfig(local, remote), 'remote', '远端更新用远端');
  assert.equal(chooseConfig({ ...local, updatedAt: 30 }, remote), 'local', '本地更新保留本地');
  assert.equal(chooseConfig(local, { ...remote, updatedAt: 10 }), 'remote', '同时间远端胜');
  assert.equal(chooseConfig(null, remote), 'remote');
  assert.equal(chooseConfig(local, null), 'local');
  assert.equal(chooseConfig(null, null), 'equal');
});

/* ---------- 7. 首页账号卡三态 + 诚实的社交入口 ---------- */
test('homeAccountHtml exposes visible login and disabled social states', async () => {
  const h = await home(), { mod, state } = h;
  // 云端未配置
  state.avail = false; state.sess = null;
  const off = mod.homeAccountHtml();
  assert.match(off, /data-account-card/, '必须带 data-account-card 便于定位首屏卡片');
  assert.equal(off.includes('当前版本还没有接入云端，学习数据和 AI 配置只保存在这台设备上。'), true);
  assert.equal(off.includes('href="#/settings"'), true);
  assert.equal(off.includes('home-social'), false, '未接云端时不得出现社交登录按钮');

  // 已接云端、未登录
  state.avail = true;
  const out = mod.homeAccountHtml();
  assert.equal(out.includes('登录后同步你的学习进度'), true);
  // v3.4 重设计：说明文案改成更短的一句（含义不变：进度/笔记/非秘密配置随账号，Key 只留本机）
  assert.equal(out.includes('现在只看得到本机数据；登录后进度、笔记和非秘密 AI 配置能在其他设备恢复。API Key 只留本机，不会上传。'), true);
  assert.equal(out.includes('data-act="home-login"'), true, '首屏必须有邮箱登录入口');
  assert.equal(out.includes('微信登录暂未配置：请管理员在云开发控制台和微信开放平台完成配置；当前可用邮箱验证码登录。'), true);
  assert.equal(out.includes('QQ 登录暂未配置：请管理员在云开发控制台和QQ 互联完成配置；当前可用邮箱验证码登录。'), true);
  for (const kind of ['wechat', 'qq']) {
    const tag = out.match(new RegExp(`<button[^>]*data-kind="${kind}"[^>]*>`));
    assert.ok(tag, `${kind} 必须有按钮`);
    assert.match(tag[0], /disabled/, `${kind} 未配置时必须 disabled`);
    assert.match(tag[0], /aria-disabled="true"/, `${kind} 未配置时必须 aria-disabled`);
    assert.equal(/href=/.test(tag[0]), false, `${kind} 不得是可点击链接`);
  }

  // 已登录
  h.signIn('A');
  const on = mod.homeAccountHtml();
  // m11580：首页不再出现「已登录并同步」这类状态宣告，标题直接显示账号
  assert.equal(on.includes('已登录并同步'), false, '首页不得再显示「已登录并同步」（用户 m11580 明确要求）');
  assert.equal(on.includes('A@test'), true, '标题应显示当前账号');
  assert.equal(on.includes('配置和学习数据按账号隔离。'), true);
  assert.equal(on.includes('data-act="home-sync"'), true);
  assert.equal(on.includes('data-act="home-out"'), true);

  // 同步失败
  state.err = '网络不可用';
  const bad = mod.homeAccountHtml();
  assert.equal(bad.includes('同步失败：网络不可用。本机数据仍保留，点击‘立即重试’。'), true);
  assert.equal(bad.includes('data-act="home-retry"'), true);
  state.err = '';

  // 有待解锁的密文 Key
  state.needsUnlock = true;
  const lock = mod.homeAccountHtml();
  assert.equal(lock.includes('已恢复模型方式；输入同步口令后才能解锁 API Key。'), true);
  assert.equal(lock.includes('data-act="home-unlock"'), true);
  state.needsUnlock = false;

  // 云端服务更换
  state.migrated = true;
  assert.equal(mod.homeAccountHtml().includes('云端服务已更换，请使用同一邮箱登录；本机数据会在确认后同步。'), true);
  state.migrated = false;
});

/* ---------- 8. 发码/登录：防重复、错误文案、不清邮箱 ---------- */
test('email flow guards duplicate send and verify errors', async () => {
  const h = await home(), { mod, actions, state } = h;
  h.signOut();
  mod.resetHomeAccount();
  actions.get('home-login')();
  assert.equal(mod.homeAccountState().step, 'email');
  assert.equal(actions.has('home-email'), true);

  // 邮箱无效 / 未同意协议
  h.submit(h.form('email', { email: 'not-an-email' }));
  assert.equal(mod.homeAccountState().msg, '请输入有效邮箱地址');
  assert.equal(state.sendCalls, 0);
  h.submit(h.form('email', { email: 'me@example.com', agree: false }));
  assert.equal(mod.homeAccountState().msg, '请先阅读并同意用户协议和隐私政策');
  assert.equal(state.sendCalls, 0);

  // 请求中重复点击只发一次
  const first = deferred();
  state.sendImpl = () => first.promise;
  const f = h.form('email', { email: 'me@example.com' });
  h.submit(f);
  h.submit(f);
  assert.equal(state.sendCalls, 1, '请求进行中禁止重复发码');
  assert.equal(mod.homeAccountState().busy, true);
  assert.equal(mod.homeAccountHtml().includes('正在发送验证码…'), true);
  first.resolve({ email: 'me@example.com' });
  await settle(20);
  assert.equal(mod.homeAccountState().step, 'code');
  assert.equal(mod.homeAccountHtml().includes('验证码已发到 me@example.com，通常几分钟内到达。'), true);
  assert.equal(state.sendImpl = null, null);

  // 发送失败：指定文案 + 保留邮箱
  mod.resetHomeAccount();
  actions.get('home-login')();
  state.sendImpl = async () => { throw new Error('发送失败：邮箱被拒绝'); };
  h.submit(h.form('email', { email: 'bad@example.com' }));
  await settle(20);
  assert.equal(mod.homeAccountState().email, 'bad@example.com', '失败后不得清空邮箱');
  assert.equal(mod.homeAccountState().msg, '发送失败：邮箱被拒绝。检查邮箱或网络后重试。');
  assert.equal(mod.homeAccountState().step, 'email');

  // 验证码过期/错误：指定文案，且不冒充已登录
  state.verifyImpl = async () => { throw new Error('验证码不对或已过期：invalid'); };
  mod.homeAccountState().step = 'code';
  const genBefore = state.gen;
  const c = h.form('code', { code: '123456' });
  h.submit(c);
  h.submit(c);
  assert.equal(state.verifyCalls, 1, '请求进行中禁止重复 verify');
  await settle(20);
  assert.equal(mod.homeAccountState().msg, '验证码不对或已过期，请重新发送验证码。');
  assert.equal(state.sess, null, '失败不得装成已登录');
  assert.equal(state.gen, genBefore, '失败不得改动会话代际');
  state.verifyImpl = null;
  state.sendImpl = null;
});

/* ---------- 9. 迟到迁移不得写进新账号 ---------- */
test('late migration cannot write after signOut or account switch', async () => {
  const h = await home(), { mod, state } = h;

  // A 登录成功，但读取本机配置的 promise 迟迟不返回；期间登出 → 代际变化
  const slowA = deferred();
  h.signOut();
  state.writes.length = 0;
  state.localConfig = null;
  state.localAiImpl = () => slowA.promise;
  state.verifyImpl = () => { h.signIn('A'); return { account: h.accountBinding(), session: h.captureBinding() }; };
  state.syncImpl = async () => {};
  mod.resetHomeAccount(); mod.homeAccountState().step = 'code';
  h.submit(h.form('code', { code: '123456' }));
  await settle(20);
  assert.equal(state.writes.length, 0, '本机配置未读到前不得写入');
  h.signOut();
  slowA.resolve({ provider: 'modelscope', model: 'a-model', key: 'sk-A-SECRET' });
  await settle(60);
  assert.equal(state.writes.length, 0, '登出后迟到的迁移必须被代际守卫拒绝');

  // 换账号：A 的迟到结果同样写不进来
  const slowB = deferred();
  state.localAiImpl = () => slowB.promise;
  state.verifyImpl = () => { h.signIn('B'); return { account: h.accountBinding(), session: h.captureBinding() }; };
  mod.resetHomeAccount(); mod.homeAccountState().step = 'code';
  h.submit(h.form('code', { code: '111111' }));
  await settle(20);
  h.signIn('C');   // 登录尚未完成就被切走
  slowB.resolve({ provider: 'custom', model: 'a-model', key: 'sk-A-SECRET' });
  await settle(60);
  assert.equal(state.writes.length, 0, '账号切换后 A 的配置不得落库');

  // B 自己正常登录：写入的是 B 的配置，与 A 的代际无关
  state.localAiImpl = async () => ({ provider: 'hosted', model: 'b-model', key: 'sk-B' });
  state.verifyImpl = () => { h.signIn('B'); return { account: h.accountBinding(), session: h.captureBinding() }; };
  mod.resetHomeAccount(); mod.homeAccountState().step = 'code';
  h.submit(h.form('code', { code: '654321' }));
  await settle(80);
  assert.equal(state.writes.length, 1, 'B 自己的配置应当写入一次');
  const w = state.writes[0];
  assert.equal(w.valid, true, '写入值必须通过 schema');
  assert.equal(w.uid, 'B');
  assert.equal(w.value.provider, 'hosted');
  assert.equal(w.value.model, 'b-model');
  assert.equal(w.value.accountGen, await accountGeneration('mock', 'B'));
  assert.notEqual(w.value.accountGen, await accountGeneration('mock', 'A'), 'B 的代际不得等于 A');
  assert.equal(w.value.keyCipher, null);
  assert.equal(JSON.stringify(w.value).includes('sk-B'), false);
  assert.equal(JSON.stringify(w.value).includes('sk-A'), false);
  state.verifyImpl = null;
});

/* ---------- 10. 任何日志/状态/文档都不含明文 Key；同步失败保留本机 ---------- */
test('sync never logs or exports API key', async () => {
  const h = await home(), { mod, state } = h;
  const KEY = 'sk-DO-NOT-LEAK-9f3a';
  state.writes.length = 0; state.aiErrors.length = 0;
  state.localAiImpl = async () => ({ provider: 'custom', model: 'm', endpoint: 'https://api.example.com/v1', budget: 50, key: KEY });
  state.verifyImpl = () => { h.signIn('A'); return { account: h.accountBinding(), session: h.captureBinding() }; };
  state.syncImpl = async () => { throw new Error('Failed to fetch'); };

  const logs = [], saved = { log: console.log, error: console.error, warn: console.warn, info: console.info, debug: console.debug };
  for (const k of Object.keys(saved)) console[k] = (...a) => logs.push(a.map(x => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '));
  try {
    mod.resetHomeAccount(); mod.homeAccountState().step = 'code';
    h.submit(h.form('code', { code: '123456' }));
    await settle(80);
  } finally { Object.assign(console, saved); }

  const dump = JSON.stringify({ writes: state.writes, aiErrors: state.aiErrors, logs, msg: mod.homeAccountState().msg });
  assert.equal(dump.includes(KEY), false, '同步文档/日志/提示都不得包含明文 Key');
  assert.equal(/"(?:apiKey|secret|authorization|token)"/i.test(dump), false, '不得出现秘密字段名');
  assert.equal(state.writes.length, 1, '登录后仍应写入非秘密配置');
  assert.equal(state.writes[0].value.keyCipher, null, '默认不上传任何 Key 密文');
  assert.match(mod.homeAccountState().msg, /当前无法连接云端，本机学习数据仍可用；恢复网络后点击‘立即同步’。/, '离线时给出可读降级提示');
  assert.equal(typeof state.localAiImpl, 'function', '本机配置来源（local.ai）不被清空');
  assert.equal((await state.localAiImpl()).key, KEY, '同步失败后本机仍保留原有 Key');
  state.verifyImpl = null; state.syncImpl = null;
});

/* ---------- 11. Key 加密是可选增强，登录流程绝不触发 ---------- */
test('optional API key encryption is opt-in and never part of login', async () => {
  const h = await home(), { mod, state } = h;
  const OPT = 'sk-OPT-IN-3';
  // 默认同步配置永远不带 Key
  assert.equal(toSyncConfig(sanitizeLocalAi({ provider: 'custom', model: 'm', key: OPT }), GEN_A, null, 1).keyCipher, null);

  // 完整登录迁移不调用 encryptApiKey
  const before = h.encryptCalls();
  state.writes.length = 0;
  state.localAiImpl = async () => ({ provider: 'custom', model: 'm', key: OPT });
  state.verifyImpl = () => { h.signIn('A'); return { account: h.accountBinding(), session: h.captureBinding() }; };
  state.syncImpl = async () => {};
  mod.resetHomeAccount(); mod.homeAccountState().step = 'code';
  h.submit(h.form('code', { code: '222222' }));
  await settle(80);
  assert.equal(h.encryptCalls(), before, '登录/迁移流程不得调用加密函数');
  assert.equal(state.writes.length, 1);
  assert.equal(state.writes[0].value.keyCipher, null);
  assert.equal(JSON.stringify(state.writes[0].value).includes(OPT), false);

  // 只有显式入口才加密；密文形状正确、不含明文、错误口令不回显 Key
  const cipher = await encryptApiKey(OPT, 'correct horse battery staple');
  assert.equal(cipher.v, 1);
  assert.equal(cipher.alg, 'AES-GCM-256');
  assert.equal(cipher.kdf, 'PBKDF2-SHA-256');
  assert.equal(cipher.iterations, 310000);
  assert.match(cipher.salt, /^[A-Za-z0-9_-]{22}$/);
  assert.match(cipher.iv, /^[A-Za-z0-9_-]{16}$/);
  assert.equal(JSON.stringify(cipher).includes(OPT), false, '密文不可包含明文 Key');
  assert.equal(validFor('aiconfig')(AI_CONFIG_KEY, { ...BASE, keyCipher: cipher }), true, '密文必须能被 schema 接受');
  assert.equal(await decryptApiKey(cipher, 'correct horse battery staple'), OPT);
  await assert.rejects(decryptApiKey(cipher, 'wrong passphrase 123'), e => {
    assert.equal(String(e.message).includes(OPT), false, '错误提示不得泄漏 Key');
    return /同步口令不正确/.test(e.message);
  });
  await assert.rejects(encryptApiKey('x', 'short'), /同步口令需为 12–128 个字符/);
  state.verifyImpl = null; state.syncImpl = null;
});
