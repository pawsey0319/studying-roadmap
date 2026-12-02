// R12 抽屉点外关闭 + R13 抽屉尺寸。
//
// 分三层：
//   纯函数层   —— drawerDismissDecision 的五种入参组合，直接 import 跑。
//   源码静态层 —— 关闭路径的收敛点、监听的注册参数（capture / passive）、尺寸数值，
//                 这些“改一个字符就静默失效”的约定只能对着源码与 CSS 断言。
//   监听实跑层 —— 用最小 DOM 壳子把三个监听抓下来，喂假事件看它是否真的关了抽屉。
// 视觉结果（是否真的被遮住、候选框是否被裁）必须在浏览器里看，见报告 §4。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const noop = () => {};
const def = (k, v) => Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });

// 记录 document / window 上的监听，供后面直接调用。
const docListeners = [];
const winListeners = [];
const bodyClassRemoved = [];

if (typeof globalThis.window === 'undefined') {
  const win = new EventTarget();
  win.matchMedia = () => ({ matches: false, addEventListener: noop, removeEventListener: noop, addListener: noop, removeListener: noop, onchange: null });
  win.location = { href: 'http://localhost/', origin: 'http://localhost', hostname: 'localhost', pathname: '/', hash: '', search: '' };
  win.localStorage = { getItem: () => null, setItem: noop, removeItem: noop, clear: noop };
  win.speechSynthesis = undefined;
  win.addEventListener = (type, fn, opts) => { winListeners.push([type, fn, opts]); };
  def('window', win);
}
// 抽屉的开合状态：让 dw()/drawerOpen() 在运行时可切换，才能真的驱动监听。
const ui = { open: false, dialogOpen: false, el: { hidden: false } };
if (typeof globalThis.document === 'undefined') {
  const doc = new EventTarget();
  doc.hidden = false;
  doc.visibilityState = 'visible';
  doc.querySelector = sel => {
    if (sel === '#dw') return ui.el;
    if (sel === 'dialog[open]') return ui.dialogOpen ? { close: noop } : null;
    return null;
  };
  doc.querySelectorAll = () => [];
  doc.getElementById = () => null;
  doc.createElement = () => ({ style: {}, classList: { add: noop, remove: noop }, setAttribute: noop, removeAttribute: noop, appendChild: noop });
  doc.body = { classList: { add: noop, remove: t => { bodyClassRemoved.push(t); if (t === 'dw-open') ui.open = false; }, contains: t => (t === 'dw-open' ? ui.open : false) } };
  doc.documentElement = doc.createElement();
  doc.addEventListener = (type, fn, opts) => { docListeners.push([type, fn, opts]); };
  def('document', doc);
}
if (typeof globalThis.navigator === 'undefined') def('navigator', { userAgent: 'node', language: 'zh-CN', vibrate: noop });
if (typeof globalThis.location === 'undefined') def('location', globalThis.window.location);
if (typeof globalThis.localStorage === 'undefined') def('localStorage', globalThis.window.localStorage);
if (typeof globalThis.matchMedia === 'undefined') def('matchMedia', globalThis.window.matchMedia);
if (typeof globalThis.requestAnimationFrame === 'undefined') def('requestAnimationFrame', cb => setTimeout(cb, 0));
if (typeof globalThis.getComputedStyle === 'undefined') def('getComputedStyle', () => ({ getPropertyValue: () => '' }));
if (typeof globalThis.URL.createObjectURL === 'undefined') {
  globalThis.URL.createObjectURL = () => 'blob:test';
  globalThis.URL.revokeObjectURL = noop;
}

const { drawerDismissDecision, DRAWER_OPENER_ACTIONS } = await import('../src/ui/agentui.js');

const read = rel => readFileSync(new URL(rel, import.meta.url), 'utf8');
const agentui = read('../src/ui/agentui.js');
const base = read('../src/css/base.css');
const shell = read('../src/css/shell.css');
const mobile = read('../src/css/mobile.css');

/* ---------- R12：判定纯函数 ---------- */

test('R12-1 抽屉没开时一律 ignore（不产生的多余动作）', () => {
  assert.equal(drawerDismissDecision({ open: false, inside: false }), 'ignore');
  assert.equal(drawerDismissDecision(), 'ignore');
});

test('R12-2 点在抽屉内部 ignore（拖选文字、点按钮都不该关）', () => {
  assert.equal(drawerDismissDecision({ open: true, inside: true }), 'ignore');
});

test('R12-3 点在抽屉外部 close', () => {
  assert.equal(drawerDismissDecision({ open: true, inside: false }), 'close');
});

test('R12-4 原生对话框开着时 ignore（对话框自己的遮罩负责关闭）', () => {
  assert.equal(drawerDismissDecision({ open: true, inside: false, dialogOpen: true }), 'ignore');
});

test('R12-5 点的是打开抽屉的那个按钮时 ignore（否则会先关后开闪一下）', () => {
  assert.equal(drawerDismissDecision({ open: true, inside: false, opener: true }), 'ignore');
  // 打开按钮 + 对话框同时命中，仍然是 ignore。
  assert.equal(drawerDismissDecision({ open: true, inside: false, opener: true, dialogOpen: true }), 'ignore');
});

test('R12-6 inside 与 opener 的优先级：inside 先于 opener', () => {
  // 抽屉内的 data-act 按钮（例如抽屉里的“新会话”）既 inside 又 opener，两个都返回 ignore，不冲突。
  assert.equal(drawerDismissDecision({ open: true, inside: true, opener: true }), 'ignore');
  // 抽屉外、非 opener、非对话框 —— 唯一返回 close 的组合。
  assert.equal(drawerDismissDecision({ open: true, inside: false, opener: false, dialogOpen: false }), 'close');
});

test('R12-7 打开动作清单被冻结，且含 agent-open', () => {
  assert.ok(Object.isFrozen(DRAWER_OPENER_ACTIONS), '清单必须是冻结的，防止运行时被改写');
  assert.ok(DRAWER_OPENER_ACTIONS.includes('agent-open'));
  for (const a of ['agent-free', 'agent-news', 'agent-route', 'agent-track']) {
    assert.ok(DRAWER_OPENER_ACTIONS.includes(a), `清单应含 ${a}`);
  }
});

/* ---------- R12：监听注册方式 ---------- */

const listeners = type => docListeners.filter(([t]) => t === type);

test('R12-8 三种触发都已注册，且 capture / passive 参数正确', () => {
  const pd = listeners('pointerdown');
  assert.equal(pd.length, 1, 'pointerdown 应只注册一次');
  assert.equal(pd[0][2], true, 'pointerdown 必须用捕获阶段（冒泡阶段会被 kit.js 的 bindActs preventDefault 抢先）');

  const wheel = listeners('wheel');
  assert.equal(wheel.length, 1);
  assert.deepEqual(wheel[0][2], { capture: true, passive: true }, 'wheel 必须 passive，否则拖慢滚动并触发干预警告');

  const touch = listeners('touchmove');
  assert.equal(touch.length, 1);
  assert.deepEqual(touch[0][2], { capture: true, passive: true });

  const hash = winListeners.filter(([t]) => t === 'hashchange');
  assert.equal(hash.length, 1, '路由切换要关抽屉');
});

test('R12-9 关闭路径收敛：直接改 dw().hidden 的地方只有 closeAgent 一处', () => {
  // 规格的不变量：不新增第二条关闭路径。写成 hidden = false 的地方允许（打开），
  // hidden = true 只允许出现在 closeAgent 里。
  const setHiddenTrue = agentui.match(/hidden = true/g) || [];
  assert.equal(setHiddenTrue.length, 1, `hidden = true 只应出现在 closeAgent 里，实际 ${setHiddenTrue.length} 处`);
});

test('R12-10 closeAgent 会释放平台朗读的 Blob（R16 资源）', () => {
  const fn = agentui.slice(agentui.indexOf('export function closeAgent()'), agentui.indexOf('export const DRAWER_OPENER_ACTIONS'));
  assert.match(fn, /stopPlatformSpeak\(\)/);
  // 顺序：先停播放、再撤 URL，否则正在播放的 Audio 会读到已撤销的地址。
  assert.ok(fn.indexOf('cancelVoice()') < fn.indexOf('stopPlatformSpeak()'));
});

/* ---------- R13：尺寸与间距 ---------- */

test('R13-11 Agent 抽屉用 --agent-w，阅读面板仍用 --drawer-w（互不影响）', () => {
  assert.match(base, /--agent-w:clamp\(440px,42vw,600px\)/, 'base.css 应定义 --agent-w');
  assert.match(base, /--drawer-w:min\(440px,42vw\)/, '--drawer-w 必须保持原值，否则阅读面板会一起变宽');
  assert.match(shell, /\.dw\{[^}]*width:var\(--agent-w\)/, '.dw 应吃 --agent-w');
  assert.match(shell, /\.rd\{[^}]*width:var\(--drawer-w\)/, '.rd 必须仍吃 --drawer-w');
  // 三处浮窗联动跟着抽屉走。
  for (const sel of ['body.dw-open .pickbar', 'body.dw-open .fab', 'body.dw-open .qn']) {
    const line = shell.split('\n').find(l => l.startsWith(sel));
    assert.ok(line && line.includes('var(--agent-w)'), `${sel} 应改用 --agent-w`);
  }
  // .rd 的联动不能跟着改。
  for (const sel of ['body.rd-open .app', 'body.rd-open .fab']) {
    const line = shell.split('\n').find(l => l.startsWith(sel));
    assert.ok(line && line.includes('var(--drawer-w)'), `${sel} 必须仍用 --drawer-w`);
  }
});

test('R13-12 手机抽屉高度 dvh 优先、vh 回退，顺序不可反', () => {
  const idx = mobile.indexOf('height:min(78vh,720px)');
  const idxD = mobile.indexOf('height:min(78dvh,720px)');
  assert.ok(idx > -1, 'mobile.css 应有 vh 回退');
  assert.ok(idxD > -1, 'mobile.css 应有 dvh 优先');
  assert.ok(idx < idxD, 'vh 必须写在 dvh 之前：不支持的浏览器吃前一行，支持的吃后一行');
  assert.match(mobile, /max-height:calc\(100vh - 96px\)/);
  assert.match(mobile, /max-height:calc\(100dvh - 96px\)/);
  assert.doesNotMatch(mobile, /height:min\(56vh,500px\)/, '旧的 56vh 应已被替换');
});

test('R13-13 输入框可拖高但不再写死 resize:none，且没改 rows', () => {
  const line = shell.split('\n').find(l => l.startsWith('#agentIn{'));
  assert.ok(line, 'shell.css 应有 #agentIn 规则');
  assert.ok(line.includes('resize:vertical'));
  assert.doesNotMatch(line, /resize:none/);
  assert.ok(line.includes('max-height:32vh'), '拖高要有上限，否则会把工具条挤出屏幕');
  // rows="2" 是既有标签属性，改它会让 v33-agentui 的静态断言出现无关 diff。
  assert.match(agentui, /<textarea id="agentIn" rows="2"/);
});

test('R13-14 输入区收紧后可拖动区域变大；IME 候选框不再被裁', () => {
  const inb = shell.split('\n').find(l => l.startsWith('.inb{'));
  assert.ok(inb.includes('padding:6px 12px 8px'), '内边距应收紧到 6/12/8');
  assert.ok(inb.includes('margin-top:4px'));
  // overflow:visible 是为了 InputMethod 候选框；圆角改由 .dw-h 与 .inb 自己补。
  const dwLine = mobile.slice(mobile.indexOf('.dw{top:auto'), mobile.indexOf('.dw.moving'));
  assert.ok(dwLine.includes('overflow:visible'), 'IME 候选框会被 overflow:hidden 裁掉');
  assert.match(mobile, /\.dw-h\{[^}]*border-radius:18px 18px 0 0/);
  assert.match(mobile, /\.dw>\.inb:last-of-type\{border-radius:0 0 18px 18px\}/);
});

/* ---------- R12：监听实跑（不是只看注册参数）---------- */

const fire = (type, target) => {
  const [, fn] = docListeners.find(([t]) => t === type);
  assert.ok(fn, `${type} 监听未注册`);
  // 只给判定用得到的形状：closest 决定 inside / opener，target 自身即可。
  fn({ target });
};

test('R12-15 点在抽屉外真的会收起（走真实监听，不只看注册参数）', () => {
  ui.open = true; ui.el.hidden = false; bodyClassRemoved.length = 0;
  fire('pointerdown', { closest: sel => (sel === '#dw' ? null : null) });
  assert.ok(bodyClassRemoved.includes('dw-open'), '外部按下应移除 dw-open');
});

test('R12-16 点在抽屉内不收起', () => {
  ui.open = true; ui.el.hidden = false; bodyClassRemoved.length = 0;
  const inside = { closest: sel => (sel === '#dw' ? { id: 'dw' } : null) };
  fire('pointerdown', inside);
  assert.deepEqual(bodyClassRemoved, [], '抽屉内部点击不得关闭');
});

test('R12-17 点的是打开按钮（agent-open）不收起，先关后开的闪烁被挡住', () => {
  ui.open = true; ui.el.hidden = false; bodyClassRemoved.length = 0;
  const fab = { closest: sel => (sel === '#dw' ? null : sel === '[data-act]' ? { dataset: { act: 'agent-open' } } : null) };
  fire('pointerdown', fab);
  assert.deepEqual(bodyClassRemoved, [], '点悬浮按钮应先开出抽屉，不能先关');
});

test('R12-18 外部滚动与外部触摸滚动同样收敛到 closeAgent', () => {
  for (const type of ['wheel', 'touchmove']) {
    ui.open = true; ui.el.hidden = false; bodyClassRemoved.length = 0;
    fire(type, { closest: () => null });
    assert.ok(bodyClassRemoved.includes('dw-open'), `${type} 在抽屉外时应关闭`);
  }
});
