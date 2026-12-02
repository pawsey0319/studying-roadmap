// R4（t7）：Agent 输入区化简 + 发送按钮短按发文本 / 长按发语音。
// 这里只测从状态机抽出的纯函数 holdDecision；DOM 与真机手感由 CDP / 用户补证。
import test from 'node:test';
import assert from 'node:assert/strict';

// agentui.js 在模块顶层挂了 window/document 监听，裸 Node 下必须先给最小 DOM 壳子再 import。
// 用 defineProperty：globalThis.navigator 只有 getter，直接赋值会抛 TypeError。
const noop = () => {};
const def = (k, v) => Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
if (typeof globalThis.window === 'undefined') {
  const win = new EventTarget();
  win.matchMedia = () => ({ matches: false, addEventListener: noop, removeEventListener: noop, addListener: noop, removeListener: noop, onchange: null });
  win.location = { href: 'http://localhost/', origin: 'http://localhost', hostname: 'localhost', pathname: '/', hash: '', search: '' };
  win.localStorage = { getItem: () => null, setItem: noop, removeItem: noop, clear: noop };
  win.speechSynthesis = undefined;
  def('window', win);
}
if (typeof globalThis.document === 'undefined') {
  const doc = new EventTarget();
  doc.hidden = false;
  doc.visibilityState = 'visible';
  doc.querySelector = () => null;
  doc.querySelectorAll = () => [];
  doc.getElementById = () => null;
  doc.createElement = () => ({ style: {}, classList: { add: noop, remove: noop }, setAttribute: noop, removeAttribute: noop, appendChild: noop });
  doc.body = { classList: { add: noop, remove: noop, contains: () => false } };
  doc.documentElement = doc.createElement();
  def('document', doc);
}
if (typeof globalThis.navigator === 'undefined') def('navigator', { userAgent: 'node', language: 'zh-CN', vibrate: noop });
if (typeof globalThis.location === 'undefined') def('location', globalThis.window.location);
if (typeof globalThis.localStorage === 'undefined') def('localStorage', globalThis.window.localStorage);
if (typeof globalThis.matchMedia === 'undefined') def('matchMedia', globalThis.window.matchMedia);
if (typeof globalThis.requestAnimationFrame === 'undefined') def('requestAnimationFrame', cb => setTimeout(cb, 0));
if (typeof globalThis.getComputedStyle === 'undefined') def('getComputedStyle', () => ({ getPropertyValue: () => '' }));

const { holdDecision, createHoldMachine } = await import('../src/ui/agentui.js');
// R18：能力不可用的原因改为「语音转写未开放」的专属文案，不再复用图片文案；
// 这里直接引用生产常量，避免测试里留一份会过期的字符串副本。
const { TOOL_REASON } = await import('../src/core/ai-capability.js');

test('R4 短按（<300ms）只发文本', () => {
  assert.equal(holdDecision({ elapsed: 299, moved: false, state: 'PENDING' }), 'text');
});

test('R4 正好 300ms 且能力可用时开始录音', () => {
  assert.equal(holdDecision({ elapsed: 300, moved: false, state: 'PENDING', audioOk: true }), 'voice');
});

test('R4 能力不可用时拦在麦克风之前', () => {
  assert.equal(holdDecision({ elapsed: 300, moved: false, state: 'PENDING', audioOk: false }), 'blocked');
});

test('R4 PENDING 阶段位移超阈值即取消', () => {
  assert.equal(holdDecision({ elapsed: 100, moved: true, state: 'PENDING' }), 'cancel');
});

test('R4 RECORDING 阶段上滑/横滑取消', () => {
  assert.equal(holdDecision({ elapsed: 700, moved: true, state: 'RECORDING' }), 'cancel');
});

test('R4 RECORDING 阶段未触发取消时保持录音（松手释放由调用方处理）', () => {
  assert.equal(holdDecision({ elapsed: 700, moved: false, state: 'RECORDING' }), 'voice');
});

test('R4 IDLE 不产生任何动作', () => {
  assert.equal(holdDecision({ elapsed: 0, moved: false, state: 'IDLE' }), 'ignore');
  assert.equal(holdDecision({ elapsed: 5000, moved: false, state: 'IDLE', audioOk: true }), 'ignore');
});

test('R4 阈值常量按规格固定为 300/12/80', () => {
  // 300ms 是状态机分界：299 发文本，300 才允许进入录音判定。
  assert.equal(holdDecision({ elapsed: 299, moved: false, state: 'PENDING', audioOk: true }), 'text');
  assert.equal(holdDecision({ elapsed: 300, moved: false, state: 'PENDING', audioOk: true }), 'voice');
});

/* ---------- 状态机时序（真实 setTimeout + 假元素）：证明短按真的会提交、长按真的不进麦克风 ---------- */
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fakeBtn = () => ({
  dataset: {}, attrs: {},
  setAttribute(k, v) { this.attrs[k] = v; },
  removeAttribute(k) { delete this.attrs[k]; if (k.startsWith('data-')) delete this.dataset[k.slice(5)]; },
  setPointerCapture() {},
  addEventListener() {}
});
const ev = (over = {}) => ({ isPrimary: true, pointerType: 'touch', pointerId: 7, clientX: 100, clientY: 100, preventDefault() {}, ...over });
function rig({ audioOk = false, reason = TOOL_REASON.asr } = {}) {
  const calls = { submit: 0, start: 0, cancel: 0, release: 0, arm: 0, notify: [] };
  const btn = fakeBtn();
  const m = createHoldMachine({
    sendBtn: btn,
    form: { requestSubmit() { calls.submit++; } },
    audioCap: () => ({ ok: audioOk, reason }),
    start: () => { calls.start++; },
    cancel: () => { calls.cancel++; },
    release: () => { calls.release++; },
    notify: r => calls.notify.push(r),
    arm: () => { calls.arm++; btn.dataset.state = 'recording'; }
  });
  return { m, btn, calls };
}

test('R4 时序：短按 60ms 只提交一次，不申请麦克风', async () => {
  const { m, btn, calls } = rig({ audioOk: true });
  assert.equal(m.begin(ev()), true);
  await sleep(60);
  assert.equal(m.end(ev()), 'text');
  assert.equal(calls.submit, 1, '短按必须提交一次表单（这是 captain 实测发现的真 bug）');
  assert.equal(calls.start, 0, '短按绝不能开始录音');
  assert.equal(m.state, 'IDLE');
  assert.equal(btn.dataset.state, undefined);
});

test('R4 时序：长按 340ms 且能力不可用 → 提示 + 回 IDLE + 零麦克风', async () => {
  const { m, btn, calls } = rig({ audioOk: false });
  m.begin(ev());
  await sleep(340);
  assert.equal(calls.start, 0, 'ok:false 时不得调用 voice.start（即不调 getUserMedia）');
  assert.deepEqual(calls.notify, [TOOL_REASON.asr]);
  assert.equal(m.state, 'IDLE', '能力不可用后必须回到 IDLE，不能卡在 BLOCKED 之类的非 IDLE 终态');
  assert.equal(btn.dataset.state, undefined);
  assert.equal(m.end(ev()), 'idle');
  assert.equal(calls.submit, 0, '长按松手不得再补发一条文本');
});

test('R4 时序：长按 340ms 且能力可用 → 进录音；松手走 release 而非提交', async () => {
  const { m, btn, calls } = rig({ audioOk: true });
  m.begin(ev());
  await sleep(340);
  assert.equal(calls.start, 1);
  assert.equal(calls.arm, 1);
  assert.equal(btn.dataset.state, 'recording');
  assert.equal(m.state, 'RECORDING');
  assert.equal(m.end(ev()), 'voice');
  assert.equal(calls.release, 1);
  assert.equal(calls.submit, 0);
  assert.equal(m.state, 'IDLE');
  assert.equal(btn.dataset.state, undefined, '松手后必须复位 data-state');
});

test('R4 时序：长按一次之后，短按仍然能发文本（回归：终态卡死导致短按失灵）', async () => {
  const { m, calls } = rig({ audioOk: false });
  m.begin(ev());
  await sleep(340);            // 走一次 blocked 出口
  assert.equal(m.state, 'IDLE');
  m.begin(ev({ pointerId: 11 }));
  await sleep(50);
  assert.equal(m.end(ev({ pointerId: 11 })), 'text');
  assert.equal(calls.submit, 1, '第二次按下必须能正常短按发送');
});

test('R4 时序：PENDING 阶段位移 >12px 取消，不提交也不录音', async () => {
  const { m, calls } = rig({ audioOk: true });
  m.begin(ev());
  assert.equal(m.move(ev({ clientX: 100 + 13 })), 'cancel');
  assert.equal(m.state, 'IDLE');
  assert.equal(calls.submit, 0);
  assert.equal(calls.start, 0);
});

test('R4 时序：RECORDING 阶段上滑 >80px 取消录音', async () => {
  const { m, calls } = rig({ audioOk: true });
  m.begin(ev());
  await sleep(340);
  assert.equal(m.state, 'RECORDING');
  assert.equal(m.move(ev({ clientY: 100 - 81 })), 'cancel');
  assert.equal(calls.cancel, 1);
  assert.ok(calls.start >= 1);
  assert.equal(m.state, 'IDLE');
});

test('R4 时序：浏览器补发的 click 只吞一次，不会误伤下一次点按', async () => {
  const { m, calls } = rig({ audioOk: true });
  m.begin(ev());
  await sleep(40);
  m.end(ev());
  assert.equal(calls.submit, 1);
  let prevented = 0;
  assert.equal(m.onClick({ preventDefault() { prevented++; }, stopPropagation() {} }), true);
  assert.equal(prevented, 1, '补发的 click 必须被吞掉，否则会重复发送');
  await sleep(450);
  assert.equal(m.onClick({ preventDefault() { prevented++; }, stopPropagation() {} }), false, '闸门过期后不能继续吞 click');
});
