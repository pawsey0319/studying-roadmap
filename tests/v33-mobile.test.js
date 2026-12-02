// v3.3 R3（工作台横条居中/位置保持）与 R5（手机边缘滑动返回）的单元测试。
// 规格：docs/release/v3.3-spec-mobile-nav.md §5
// 说明：Node 环境没有 DOM，这里用最小 stub 驱动真实的生产模块代码（不复制逻辑），
// 只能证明事件绑定、手势判定与路由分支；真机手势体验仍需用户在真机上验证。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  EDGE_PX, MIN_DX, RATIO, MAX_MS, shouldGoBack, goBack, installEdgeBack, __resetEdgeBackForTest, __stateForTest,
} from '../src/ui/edgeback.js';
import {
  deskBar, afterDeskBar, centerTab, clampScroll, centerBehavior, __resetDeskbarForTest, __positionsForTest,
} from '../src/ui/deskbar.js';

/* ============================ DOM / 环境 stub ============================ */

function makeElement(props = {}) {
  return {
    closest: () => null, parentElement: null, scrollWidth: 0, clientWidth: 0,
    __cs: { overflowX: 'visible' }, ...props,
  };
}

function makeDom({ dialogs = [], bodyClass = [], qnHidden = true, hash = '#/', historyLen = 2 } = {}) {
  const listeners = new Map();
  const raf = [];
  const timers = [];
  const hashListeners = new Map();
  const store = new Map();
  const history = { length: historyLen, backs: 0, back() { this.backs++; } };
  const location = {
    _hash: hash,
    get hash() { return this._hash; },
    set hash(v) { this._hash = v; },
  };
  const document = {
    body: { classList: { contains: c => bodyClass.includes(c) }, append() {} },
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn); },
    removeEventListener() {},
    querySelectorAll(sel) { return sel === 'dialog[open]' ? dialogs : []; },
    querySelector() { return null; },
    getElementById(id) { return id === 'qn' ? { hidden: qnHidden } : null; },
    createElement: () => makeElement({ id: '', style: { setProperty() {} }, setAttribute() {}, toggleAttribute() {}, remove() {} }),
  };
  const window = {
    addEventListener(type, fn) { if (!hashListeners.has(type)) hashListeners.set(type, []); hashListeners.get(type).push(fn); },
    removeEventListener(type, fn) { const l = hashListeners.get(type) || []; const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); },
  };
  globalThis.document = document;
  globalThis.window = window;
  globalThis.location = location;
  globalThis.history = history;
  globalThis.innerWidth = 390;
  globalThis.requestAnimationFrame = fn => { raf.push(fn); return raf.length; };
  globalThis.cancelAnimationFrame = () => {};
  globalThis.sessionStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
  };
  globalThis.getComputedStyle = el => (el && el.__cs) || { overflowX: 'visible' };
  const realSetTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms) => { timers.push({ fn, ms }); return timers.length; };
  return {
    listeners, raf, timers, hashListeners, store, history, location,
    flushRaf() { const q = raf.splice(0); q.forEach(fn => fn(0)); },
    runTimers() { const q = timers.splice(0); q.forEach(t => t.fn()); },
    restore() { globalThis.setTimeout = realSetTimeout; },
    fire(type, ev) { (listeners.get(type) || []).forEach(fn => fn(ev)); },
  };
}

const pointer = (type, props = {}) => ({
  type, pointerType: 'touch', isPrimary: true, clientX: 3, clientY: 400,
  target: makeElement(), preventDefault() { this.defaultPrevented = true; }, ...props,
});

/* ============================ R5：纯函数判定 ============================ */

test('R5 accepts 64px horizontal move within 500ms', () => {
  assert.equal(shouldGoBack({ dx: 64, dy: 0, elapsed: 500, moved: true }), true);
});

test('R5 rejects move below horizontal threshold', () => {
  assert.equal(shouldGoBack({ dx: 63, dy: 0, elapsed: 100, moved: true }), false);
});

test('R5 rejects vertical-dominant move', () => {
  assert.equal(shouldGoBack({ dx: 100, dy: 81, elapsed: 100, moved: true }), false);
});

test('R5 rejects timeout', () => {
  assert.equal(shouldGoBack({ dx: 100, dy: 0, elapsed: 501, moved: false }), false);
  assert.equal(shouldGoBack({ dx: 100, dy: 0, elapsed: 501, moved: true }), false);
});

test('R5 rejects pointerup without qualifying pointermove', () => {
  assert.equal(shouldGoBack({ dx: 100, dy: 0, elapsed: 100, moved: false }), false);
});

test('R5 accepts negative dx for right-edge gesture', () => {
  assert.equal(shouldGoBack({ dx: -80, dy: 10, elapsed: 100, moved: true }), true);
});

test('R5 RATIO is exactly 1.25 and negative dy is treated by absolute value', () => {
  assert.equal(RATIO, 1.25);
  assert.equal(shouldGoBack({ dx: 100, dy: -80, elapsed: 100, moved: true }), true);
  assert.equal(shouldGoBack({ dx: 100, dy: -81, elapsed: 100, moved: true }), false);
});

test('R5 constants match the frozen spec', () => {
  assert.deepEqual([EDGE_PX, MIN_DX, RATIO, MAX_MS], [24, 64, 1.25, 500]);
});

/* ============================ R5：绑定与手势 ============================ */

test('R5 installEdgeBack binds once (second call returns false, no extra listeners)', () => {
  const dom = makeDom();
  try {
    __resetEdgeBackForTest();
    assert.equal(installEdgeBack(), true);
    const after1 = [...dom.listeners.entries()].map(([k, v]) => [k, v.length]);
    assert.equal(installEdgeBack(), false);
    const after2 = [...dom.listeners.entries()].map(([k, v]) => [k, v.length]);
    assert.deepEqual(after2, after1);
    // 规格 §3.1：只注册 pointer 事件，禁止裸 touchstart / touchmove
    assert.equal(dom.listeners.has('touchstart'), false);
    assert.equal(dom.listeners.has('touchmove'), false);
    assert.equal(dom.listeners.has('touchend'), false);
    const types = [...dom.listeners.keys()].sort();
    assert.deepEqual(types, ['pointercancel', 'pointerdown', 'pointermove', 'pointerup']);
    assert.equal(__stateForTest().bound, true);
  } finally { dom.restore(); }
});

test('R5 edge swipe triggers exactly one history.back', () => {
  const dom = makeDom({ hash: '#/notes', historyLen: 2 });
  try {
    __resetEdgeBackForTest();
    installEdgeBack();
    dom.fire('pointerdown', pointer('pointerdown', { clientX: 3, clientY: 400 }));
    dom.fire('pointermove', pointer('pointermove', { clientX: 63, clientY: 402 }));
    dom.fire('pointermove', pointer('pointermove', { clientX: 103, clientY: 404 }));
    assert.equal(dom.history.backs, 0, '移动过程中不得提前返回');
    dom.fire('pointerup', pointer('pointerup', { clientX: 103, clientY: 404 }));
    assert.equal(dom.history.backs, 1);
    // 锁期间再来一次（模拟 Capacitor backButton 同时到达）：仍只有一次回退
    assert.equal(goBack({ native: true, canGoBack: true, exitApp() {} }), false);
    assert.equal(dom.history.backs, 1);
  } finally { dom.restore(); }
});

test('R5 mouse drag and pen never trigger the gesture', () => {
  const dom = makeDom({ hash: '#/notes', historyLen: 2 });
  try {
    __resetEdgeBackForTest();
    installEdgeBack();
    for (const pointerType of ['mouse', 'pen']) {
      dom.fire('pointerdown', pointer('pointerdown', { pointerType }));
      dom.fire('pointermove', pointer('pointermove', { pointerType, clientX: 200 }));
      dom.fire('pointerup', pointer('pointerup', { pointerType, clientX: 200 }));
    }
    assert.equal(dom.history.backs, 0);
  } finally { dom.restore(); }
});

test('R5 non-edge start, vertical-dominant move, pointercancel and short move do not return', () => {
  const dom = makeDom({ hash: '#/notes', historyLen: 2 });
  try {
    __resetEdgeBackForTest();
    installEdgeBack();
    // 1. 起点不在边缘
    dom.fire('pointerdown', pointer('pointerdown', { clientX: 120 }));
    dom.fire('pointermove', pointer('pointermove', { clientX: 260 }));
    dom.fire('pointerup', pointer('pointerup', { clientX: 260 }));
    // 2. 纵向为主：pointermove 阶段即取消
    dom.fire('pointerdown', pointer('pointerdown', { clientX: 3 }));
    dom.fire('pointermove', pointer('pointermove', { clientX: 40, clientY: 480 }));
    dom.fire('pointerup', pointer('pointerup', { clientX: 100, clientY: 480 }));
    // 3. pointercancel
    dom.fire('pointerdown', pointer('pointerdown', { clientX: 3 }));
    dom.fire('pointermove', pointer('pointermove', { clientX: 100 }));
    dom.fire('pointercancel', pointer('pointercancel', { clientX: 100 }));
    dom.fire('pointerup', pointer('pointerup', { clientX: 100 }));
    // 4. 位移不足 64px
    dom.fire('pointerdown', pointer('pointerdown', { clientX: 3 }));
    dom.fire('pointermove', pointer('pointermove', { clientX: 50 }));
    dom.fire('pointerup', pointer('pointerup', { clientX: 50 }));
    assert.equal(dom.history.backs, 0);
    assert.equal(dom.location.hash, '#/notes');
  } finally { dom.restore(); }
});

test('R5 right edge gesture also works and uses the same goBack branch', () => {
  const dom = makeDom({ hash: '#/notes', historyLen: 2 });
  try {
    __resetEdgeBackForTest();
    installEdgeBack();
    dom.fire('pointerdown', pointer('pointerdown', { clientX: 388 }));
    dom.fire('pointermove', pointer('pointermove', { clientX: 300 }));
    dom.fire('pointerup', pointer('pointerup', { clientX: 300 }));
    assert.equal(dom.history.backs, 1);
  } finally { dom.restore(); }
});

test('R5 starting on a horizontally scrollable ancestor does not trigger the gesture', () => {
  const dom = makeDom({ hash: '#/notes', historyLen: 2 });
  try {
    __resetEdgeBackForTest();
    installEdgeBack();
    // 模拟 .deskbar：横向可滚动且 scrollWidth > clientWidth
    const scroller = makeElement({ scrollWidth: 900, clientWidth: 390, __cs: { overflowX: 'auto' } });
    const inner = makeElement({ parentElement: scroller });
    dom.fire('pointerdown', pointer('pointerdown', { target: inner }));
    dom.fire('pointermove', pointer('pointermove', { clientX: 120 }));
    dom.fire('pointerup', pointer('pointerup', { clientX: 120 }));
    assert.equal(dom.history.backs, 0);
    // 同一容器但内容没超出时不算可滚动，手势照常生效
    const wide = makeElement({ scrollWidth: 390, clientWidth: 390, __cs: { overflowX: 'auto' } });
    const inner2 = makeElement({ parentElement: wide });
    dom.fire('pointerdown', pointer('pointerdown', { target: inner2 }));
    dom.fire('pointermove', pointer('pointermove', { clientX: 120 }));
    dom.fire('pointerup', pointer('pointerup', { clientX: 120 }));
    assert.equal(dom.history.backs, 1);
  } finally { dom.restore(); }
});

test('R5 excluded targets (.deskbar / input / textarea / contenteditable) never start the gesture', () => {
  const dom = makeDom({ hash: '#/notes', historyLen: 2 });
  try {
    __resetEdgeBackForTest();
    installEdgeBack();
    for (const sel of ['.deskbar', 'input', 'textarea', '[contenteditable]', 'dialog[open]']) {
      const target = makeElement({ closest: s => (s.includes(sel) ? makeElement() : null) });
      dom.fire('pointerdown', pointer('pointerdown', { target }));
      dom.fire('pointermove', pointer('pointermove', { clientX: 120 }));
      dom.fire('pointerup', pointer('pointerup', { clientX: 120 }));
    }
    assert.equal(dom.history.backs, 0);
  } finally { dom.restore(); }
});

/* ============================ R5：goBack 唯一实现 ============================ */

test('R5 goBack closes the last open dialog before touching history', () => {
  const closed = [];
  const dialogs = [{ close() { closed.push(1); } }, { close() { closed.push(2); } }];
  const dom = makeDom({ dialogs, hash: '#/notes', historyLen: 2 });
  try {
    __resetEdgeBackForTest();
    goBack();
    assert.deepEqual(closed, [2], '只关闭最后一个 open dialog');
    assert.equal(dom.history.backs, 0);
  } finally { dom.restore(); }
});

test('R5 goBack closes the Agent drawer and quick-note before history', () => {
  const dom = makeDom({ bodyClass: ['dw-open'], hash: '#/notes', historyLen: 2 });
  try {
    __resetEdgeBackForTest();
    let clicked = '';
    globalThis.document.querySelector = sel => ({ click() { clicked = sel; } });
    goBack();
    assert.equal(clicked, '[data-act=agent-close]');
    assert.equal(dom.history.backs, 0);
  } finally { dom.restore(); }
});

test('R5 goBack closes quick-note when it is open', () => {
  const dom = makeDom({ qnHidden: false, hash: '#/notes', historyLen: 2 });
  try {
    __resetEdgeBackForTest();
    let clicked = '';
    globalThis.document.querySelector = sel => ({ click() { clicked = sel; } });
    goBack();
    assert.equal(clicked, '[data-act=qn-close]');
    assert.equal(dom.history.backs, 0);
  } finally { dom.restore(); }
});

test('R5 goBack releases the lock on hashchange and on the 700ms timeout', () => {
  const dom = makeDom({ hash: '#/notes', historyLen: 2 });
  try {
    __resetEdgeBackForTest();
    assert.equal(goBack(), true);
    assert.equal(dom.history.backs, 1);
    assert.equal(__stateForTest().backInFlight, true);
    assert.equal(goBack(), false, '锁期间不得重复回退');
    assert.equal(dom.timers[0].ms, 700);
    dom.timers.shift().fn();           // 700ms 超时释放
    assert.equal(__stateForTest().backInFlight, false);
    // hashchange 释放：再走一次，用 hashchange 触发
    assert.equal(goBack(), true);
    assert.equal(dom.history.backs, 2);
    (dom.hashListeners.get('hashchange') || []).forEach(fn => fn());
    assert.equal(__stateForTest().backInFlight, false);
  } finally { dom.restore(); }
});

test('R5 goBack never leaves the site: root hash does not call history.back', () => {
  const dom = makeDom({ hash: '#/', historyLen: 5 });
  try {
    __resetEdgeBackForTest();
    assert.equal(goBack({ native: false }), true);
    assert.equal(dom.history.backs, 0);
    assert.equal(dom.location.hash, '#/');
    // 空 hash 也按“回首页”分支处理：不调用 history.back，也不凭空写入 hash 造出历史记录
    dom.location.hash = '';
    assert.equal(goBack({ native: false }), true);
    assert.equal(dom.history.backs, 0);
    assert.equal(dom.location.hash, '');
  } finally { dom.restore(); }
});

test('R5 goBack falls back to #/ when there is no browser history', () => {
  const dom = makeDom({ hash: '#/notes', historyLen: 1 });
  try {
    __resetEdgeBackForTest();
    assert.equal(goBack({ native: false }), true);
    assert.equal(dom.history.backs, 0);
    assert.equal(dom.location.hash, '#/');
  } finally { dom.restore(); }
});

test('R5 goBack exits the app only on native at root, web never exits', () => {
  const dom = makeDom({ hash: '#/', historyLen: 1 });
  try {
    __resetEdgeBackForTest();
    let exits = 0;
    goBack({ native: false, exitApp: () => { exits++; } });
    assert.equal(exits, 0, '网页端绝不退出');
    goBack({ native: true, canGoBack: false, exitApp: () => { exits++; } });
    assert.equal(exits, 1);
    assert.equal(dom.history.backs, 0);
  } finally { dom.restore(); }
});

/* ============================ R3：位置与居中 ============================ */

test('R3 clampScroll keeps only finite non-negative values inside the scrollable range', () => {
  assert.equal(clampScroll(180, 500), 180);
  assert.equal(clampScroll(180, 100), 100);
  assert.equal(clampScroll(-5, 500), null);
  assert.equal(clampScroll(Number.NaN, 500), null);
  assert.equal(clampScroll(Infinity, 500), null);
  assert.equal(clampScroll(12.6, 500), 13);
  assert.equal(clampScroll(0, 500), 0);
  assert.equal(clampScroll(10, -20), 0);
});

test('R3 centerBehavior follows prefers-reduced-motion', () => {
  assert.equal(centerBehavior({ matches: true }), 'auto');
  assert.equal(centerBehavior({ matches: false }), 'smooth');
  assert.equal(centerBehavior(null), 'smooth');
});

test('R3 deskBar tolerates a missing tabs argument instead of throwing', () => {
  assert.doesNotThrow(() => deskBar('notes'));
  assert.match(deskBar('notes'), /<nav class="deskbar" data-desk-page="notes"/);
});

test('R3 deskBar renders the page key, current tab and tab hrefs', () => {
  const html = deskBar('notes', [['home', '概览'], ['notes', '笔记']]);
  assert.match(html, /class="deskbar" data-desk-page="notes"/);
  assert.match(html, /href="#\/" aria-current="false" data-desk-key="home"/);
  assert.match(html, /href="#\/notes" aria-current="page" data-desk-key="notes"/);
});

function makeNav(page, tabs, { scrollLeft = 0, scrollWidth = 1200, clientWidth = 390 } = {}) {
  const calls = [];
  const nav = {
    dataset: { deskPage: page }, scrollLeft, scrollWidth, clientWidth,
    listeners: {},
    addEventListener(type, fn) { this.listeners[type] = fn; },
    querySelector(sel) { return sel === '.dk[aria-current="page"]' ? activeTab : null; },
  };
  const activeTab = {
    key: page,
    scrollIntoView(opts) { calls.push(opts); },
  };
  return { nav, calls, activeTab };
}

function installNav(nav) {
  globalThis.document = {
    ...globalThis.document,
    querySelectorAll: sel => (sel === '.deskbar' ? [nav] : []),
  };
}

test('R3 no saved position: first visit centers the current tab, never uses setTimeout', () => {
  const dom = makeDom();
  try {
    __resetDeskbarForTest();
    const { nav, calls } = makeNav('notes', []);
    installNav(nav);
    afterDeskBar('notes');
    assert.equal(calls.length, 0, '必须等一帧再居中');
    dom.flushRaf();
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0], { block: 'nearest', inline: 'center', behavior: 'smooth' });
    assert.equal(dom.timers.length, 0, 'R3 不使用 setTimeout 猜布局');
  } finally { dom.restore(); }
});

test('R3 saved position is restored by direct assignment and does not re-center', () => {
  const dom = makeDom();
  try {
    __resetDeskbarForTest();
    dom.store.set('lh.deskbar.scroll.v3', JSON.stringify({ notes: 148 }));
    const { nav, calls } = makeNav('notes', []);
    installNav(nav);
    afterDeskBar('notes');
    dom.flushRaf();
    assert.equal(nav.scrollLeft, 148);
    assert.equal(calls.length, 0, '单纯重渲染只恢复位置，不把用户位置改到中间');
  } finally { dom.restore(); }
});

test('R3 saved position beyond the scrollable range is clamped, not left overflowing', () => {
  const dom = makeDom();
  try {
    __resetDeskbarForTest();
    dom.store.set('lh.deskbar.scroll.v3', JSON.stringify({ notes: 9999 }));
    const { nav } = makeNav('notes', []);
    installNav(nav);
    afterDeskBar('notes');
    dom.flushRaf();
    assert.equal(nav.scrollLeft, 810, '1200-390 是可滚动上限');
  } finally { dom.restore(); }
});

test('R3 scroll is persisted with rAF throttling under lh.deskbar.scroll.v3', () => {
  const dom = makeDom();
  try {
    __resetDeskbarForTest();
    const { nav } = makeNav('notes', []);
    installNav(nav);
    afterDeskBar('notes');
    dom.flushRaf();
    nav.scrollLeft = 180.4;
    nav.listeners.scroll();
    nav.scrollLeft = 200.6;
    nav.listeners.scroll();     // 同一帧内多次 scroll 只写一次
    assert.equal(dom.timers.length, 0);
    dom.flushRaf();
    assert.deepEqual(__positionsForTest(), { notes: 201 });
    assert.equal(JSON.parse(dom.store.get('lh.deskbar.scroll.v3')).notes, 201);
  } finally { dom.restore(); }
});

test('R3 clicking a tab centers it, and the target page centers its own current tab after hashchange', () => {
  const dom = makeDom();
  try {
    __resetDeskbarForTest();
    dom.store.set('lh.deskbar.scroll.v3', JSON.stringify({ channels: 300 }));
    const { nav, calls } = makeNav('notes', []);
    installNav(nav);
    afterDeskBar('notes');
    dom.flushRaf();
    assert.equal(calls.length, 1, '首次进入先居中当前项');
    const clicked = { dataset: { deskKey: 'channels' }, scrollIntoView: o => calls.push(o) };
    nav.listeners.click({ target: { closest: () => clicked } });
    dom.flushRaf();
    assert.equal(calls.length, 2, '点击后当前页横条把被点的 tab 居中');
    assert.deepEqual(calls[1], { block: 'nearest', inline: 'center', behavior: 'smooth' });
    // 点击当前项（hash 不变）也是一次显式点击：横条把它居中，但不触发重新渲染
    nav.listeners.click({ target: { closest: () => ({ dataset: { deskKey: 'notes' }, scrollIntoView: o => calls.push(o) }) } });
    dom.flushRaf();
    assert.equal(calls.length, 3);
    // 跳到 #/channels 后重新渲染：即使 channels 有历史位置 300，也要把当前项居中（不被拉回起点）
    const next = makeNav('channels', []);
    installNav(next.nav);
    afterDeskBar('channels');
    dom.flushRaf();
    assert.equal(next.nav.scrollLeft, 300, '先恢复保存的位置');
    assert.equal(next.calls.length, 1, '再居中当前项，符合点击语义');
  } finally { dom.restore(); }
});

test('R3 re-render keeps position and only ever has one deskbar nav', () => {
  const dom = makeDom();
  try {
    __resetDeskbarForTest();
    dom.store.set('lh.deskbar.scroll.v3', JSON.stringify({ channels: 240 }));
    for (let i = 0; i < 10; i++) {
      const { nav } = makeNav('channels', []);
      installNav(nav);
      afterDeskBar('channels');
      dom.flushRaf();
      assert.equal(nav.scrollLeft, 240, `第 ${i + 1} 次重渲染后位置必须保持`);
    }
  } finally { dom.restore(); }
});

test('R3 corrupt or unavailable sessionStorage degrades to memory without throwing', () => {
  const dom = makeDom();
  try {
    __resetDeskbarForTest();
    dom.store.set('lh.deskbar.scroll.v3', '{ not json');
    const { nav } = makeNav('notes', []);
    installNav(nav);
    assert.doesNotThrow(() => afterDeskBar('notes'));
    dom.flushRaf();
    nav.scrollLeft = 90;
    assert.doesNotThrow(() => nav.listeners.scroll());
    assert.doesNotThrow(() => dom.flushRaf());
    assert.deepEqual(__positionsForTest(), { notes: 90 });

    // setItem 抛错（隐私模式/配额）：仍保留内存 Map，不阻塞页面
    __resetDeskbarForTest();
    globalThis.sessionStorage.setItem = () => { throw new Error('QuotaExceededError'); };
    const second = makeNav('notes', []);
    installNav(second.nav);
    assert.doesNotThrow(() => afterDeskBar('notes'));
    dom.flushRaf();
    second.nav.scrollLeft = 55;
    second.nav.listeners.scroll();
    assert.doesNotThrow(() => dom.flushRaf());
    assert.deepEqual(__positionsForTest(), { notes: 55 });
  } finally { dom.restore(); }
});

test('R3 missing deskbar nav is a silent no-op', () => {
  const dom = makeDom();
  try {
    __resetDeskbarForTest();
    globalThis.document = { ...globalThis.document, querySelectorAll: () => [] };
    assert.doesNotThrow(() => afterDeskBar('notes'));
    dom.flushRaf();
    assert.doesNotThrow(() => centerTab(null, null));
  } finally { dom.restore(); }
});

/* ============================ 源码级约束（评审门禁） ============================ */

const readSrc = p => readFileSync(fileURLToPath(new URL(`../${p}`, import.meta.url)), 'utf8');

test('wiring: main.js calls installEdgeBack exactly once and afterDeskBar after innerHTML', () => {
  const main = readSrc('src/main.js');
  assert.equal((main.match(/installEdgeBack\(/g) || []).length, 1, 'installEdgeBack 调用点必须恰好 1 处');
  const inner = main.indexOf("$('#view').innerHTML = html;");
  const afterAt = main.indexOf('afterDeskBar(page)');
  const boardAt = main.indexOf('addBoardButtons(');
  assert.ok(inner > 0 && afterAt > inner, 'afterDeskBar 必须在 innerHTML 赋值之后');
  assert.ok(afterAt < boardAt, 'afterDeskBar 必须在 pickBar/addBoardButtons 之前');
  assert.equal((main.match(/function deskBar\(/g) || []).length, 0, 'main.js 本地 deskBar 已移除');
  assert.match(main, /import \{ deskBar, afterDeskBar \} from '\.\/ui\/deskbar\.js';/);
  // 回归：调用点必须把 DESK_TABS 传进去（只传 page 会让首屏 render 抛错）
  assert.match(main, /deskBar\(page, DESK_TABS\)/);
});

test('wiring: native.js backButton delegates to the single goBack and keeps resume', () => {
  const native = readSrc('src/native.js');
  assert.equal((native.match(/goBack\(/g) || []).length, 1);
  assert.match(native, /import \{ goBack \} from '\.\/ui\/edgeback\.js';/);
  assert.match(native, /addListener\('resume'/);
  assert.equal(native.includes('dialog[open]'), false, 'native.js 不得保留第二套关闭逻辑');
  assert.equal(native.includes('app.exitApp()'), true);
});

test('wiring: no raw touchstart listeners anywhere in the swipe implementation', () => {
  for (const f of ['src/ui/edgeback.js', 'src/native.js', 'src/main.js']) {
    assert.equal(readSrc(f).includes("'touchstart'"), false, f);
    assert.equal(readSrc(f).includes('"touchstart"'), false, f);
  }
});

test('css: edge back hint styles exist only inside the phone media query', () => {
  const css = readSrc('src/css/mobile.css');
  assert.match(css, /@media \(max-width:820px\)\{\s*#edgeBackHint\{/);
  assert.match(css, /#edgeBackHint\[data-on\]/);
  assert.match(css, /prefers-reduced-motion:reduce\)\{#edgeBackHint\{transition:none\}\}/);
  assert.match(css, /\.deskbar\{margin:0 -14px 10px;padding:0 14px 6px;top:0\}/, '原有 .deskbar 规则必须保留');
});

// —— 以下三条是 CDP 实测后补的回归：规格冻结片段在真实浏览器里有物理上限，靠 CSS 补齐 ——

test('css: html gets touch-action pan-y inside the phone query so pointermove is not cancelled', () => {
  const css = readSrc('src/css/mobile.css');
  // Chromium 由 touch-action（而非 pointermove 里的 preventDefault）决定是否抢占手势；
  // 缺这条时 CDP 实测边缘横滑在 ~20px 收到 pointercancel，R5 永远触发不了。
  assert.match(css, /@media \(max-width:820px\)\{\s*html\{touch-action:pan-y pinch-zoom\}\s*\}/);
  // 必须带 pinch-zoom：只写 pan-y 会同时禁掉双指缩放。
  const m = css.match(/html\{touch-action:([^}]+)\}/);
  assert.ok(m, 'html touch-action 规则必须存在');
  assert.match(m[1], /pan-y/);
  assert.match(m[1], /pinch-zoom/);
  // 不得用 none/manipulation 顶替：none 会吞掉整页滚动，manipulation 实测仍被取消。
  assert.equal(/html\{touch-action:(none|manipulation)\}/.test(css), false);
});

test('css: deskbar trailing spacer gives right-side tabs room to center', () => {
  const css = readSrc('src/css/mobile.css');
  // 没有它时末尾 tab 停在 max scrollLeft，偏差 46.8/105.3/157.3px > 24px 阈值。
  assert.match(css, /@media \(max-width:820px\)\{\s*\.deskbar::after\{content:"";flex:none;width:calc\(50% - 40px\);height:1px\}\s*\}/);
  // 横条结构按规格 §2.3 冻结：HTML 片段里不得塞 spacer 元素。
  const desk = readSrc('src/ui/deskbar.js');
  assert.equal(desk.includes('dk-spacer'), false, 'deskbar.js 不得改冻结的 HTML 片段');
  assert.match(desk, /<span class="dk-t">工作台<\/span>\$\{tabs\.map/);
});

test('css: touch-action and spacer rules stay inside the max-width:820px query', () => {
  const css = readSrc('src/css/mobile.css');
  const lines = css.split('\n');
  // 逐行确认这两条规则不在任何桌面断点里：桌面鼠标滚轮/触控板行为不受影响。
  for (const needle of ['html{touch-action:pan-y pinch-zoom}', '.deskbar::after{content:"";flex:none;width:calc(50% - 40px);height:1px}']) {
    const idx = lines.findIndex(l => l.includes(needle));
    assert.ok(idx > 0, `未找到规则：${needle}`);
    // 向上找最近的 @media 开括号，必须是 820px
    const above = lines.slice(0, idx).join('\n');
    const lastMedia = above.lastIndexOf('@media');
    assert.ok(lastMedia >= 0, `规则不在任何 @media 内：${needle}`);
    assert.match(above.slice(lastMedia), /^@media \(max-width:820px\)/, `规则必须位于 820px 手机查询内：${needle}`);
  }
});

test('css: spacer comment records the captain first-tab exemption ruling', () => {
  const css = readSrc('src/css/mobile.css');
  // captain 2026-12-01 裁决 1：规格 §5.1 改为「除首项外 <=24px，首项豁免（scrollLeft >= 0 物理约束）」。
  // 这条断言防止后来者顺手把注释改回「全部达标」而丢掉豁免理由。
  assert.match(css, /首个 tab 在 scrollLeft=0 时距中心可达数百 px，物理上不可能居中/);
  assert.match(css, /captain 2026-12-01 裁决/);
  assert.match(css, /首项豁免（受 scrollLeft >= 0 物理约束）/);
  // 豁免只适用于首项：尾部 spacer 仍然必须存在，否则末尾 tab 不达标。
  assert.match(css, /\.deskbar::after\{content:"";flex:none;width:calc\(50% - 40px\);height:1px\}/);
  // 不得为了「让首项也能居中」而塞首部 spacer（会在静止态留空白）。
  assert.equal(css.includes('.deskbar::before'), false, '不得添加首部 spacer');
});
