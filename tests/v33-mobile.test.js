// 工作台横条（R19/R21）与手机边缘滑动返回（R5）的单元测试。
// R5 规格：docs/release/v3.3-spec-mobile-nav.md §5
// 横条规格：docs/release/v3.5-ui-design.md §A（R19：点击不整行滑动、无 smooth 居中、无尾部 spacer）
//          与 §B（R21：工作台只保留五项，其余收进模块内部）
// 说明：Node 环境没有 DOM，这里用最小 stub 驱动真实的生产模块代码（不复制逻辑），
// 只能证明事件绑定、几何裁决与路由分支；真机手势体验仍需用户在真机上验证。
// 迁移说明：v3.5 把「首次访问必须居中当前项」「点击后目标页再居中一次」「必须存在半屏 ::after spacer」
// 这三类断言判为旧缺陷固化，已按设计文档 §C4 逐条替换（不是删除），逐条对照见
// docs/release/reports/t6-test-migration.md。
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

/* 横条几何 stub（v3.5 R19）：内容坐标固定，scrollLeft 只改变“视口看到哪一段”。
   - 每项内容区间固定为 [PAD + i*(W+GAP), +W]，与滚动无关；
   - getBoundingClientRect() = 内容坐标 - scrollLeft，与真实浏览器一致；
   - writes 记录 nav.scrollLeft 的每一次赋值，用来断言“已完整可见时一次都不滚”；
   - calls 只记录 scrollIntoView，新契约下它必须永远是空数组。 */
const NAV_PAD = 14, NAV_ITEM_W = 62, NAV_ITEM_GAP = 4;
function makeNav(page, tabs, { scrollLeft = 0, scrollWidth = 1200, clientWidth = 390 } = {}) {
  const calls = [];
  const writes = [];
  const listeners = {};
  const keys = tabs.map(([k]) => k);
  const source = keys.length ? keys : [page];
  const natural = NAV_PAD * 2 + source.length * NAV_ITEM_W + (source.length - 1) * NAV_ITEM_GAP;
  const total = Math.max(scrollWidth, natural, clientWidth);
  const max = Math.max(0, total - clientWidth);
  let left = Math.max(0, Math.min(scrollLeft, max));
  const contentLeft = i => NAV_PAD + i * (NAV_ITEM_W + NAV_ITEM_GAP);
  const items = source.map((key, i) => ({
    dataset: { deskKey: key },
    isConnected: true,
    matches: sel => sel === '.dk',
    previousElementSibling: null,
    nextElementSibling: null,
    getBoundingClientRect() {
      const l = contentLeft(i) - left;
      return { left: l, right: l + NAV_ITEM_W, width: NAV_ITEM_W };
    },
    // 旧实现靠它居中；新契约一次都不该调用，留着只为捕获回归。
    scrollIntoView(opts) { calls.push(opts); },
  }));
  for (let i = 1; i < items.length; i++) items[i].previousElementSibling = items[i - 1];
  for (let i = 0; i < items.length - 1; i++) items[i].nextElementSibling = items[i + 1];
  const activeTab = items[keys.indexOf(page)] || items[0];
  const nav = {
    dataset: { deskPage: page }, isConnected: true,
    scrollWidth: total, clientWidth, clientLeft: 0, listeners,
    get scrollLeft() { return left; },
    set scrollLeft(v) {
      left = Math.max(0, Math.min(Number(v) || 0, max));
      writes.push(left);
    },
    addEventListener(type, fn) { listeners[type] = fn; },
    querySelector(sel) { return sel === '.dk[aria-current="page"]' ? activeTab : null; },
    querySelectorAll(sel) { return sel === '.dk' ? items : []; },
    contains(el) { return items.includes(el); },
    getBoundingClientRect() { return { left: 0, right: clientWidth, width: clientWidth }; },
  };
  return { nav, calls, writes, activeTab, items };
}

/* 五项一级导航（v3.5 R21）：横条渲染与几何断言共用这份 fixture。 */
const DESK_TABS_FIXTURE = [
  ['home', '最新资讯'], ['notes', '笔记'], ['public', '公共区域'], ['library', '路线库'], ['method', '学习方法'],
];
const SEVEN_TABS = DESK_TABS_FIXTURE.concat([['sessions', '学习记录'], ['later', '稍后读']]);

function installNav(nav) {
  globalThis.document = {
    ...globalThis.document,
    querySelectorAll: sel => (sel === '.deskbar' ? [nav] : []),
  };
}

test('R19 no saved position and fully visible: first visit does not scroll the bar at all', () => {
  const dom = makeDom();
  try {
    __resetDeskbarForTest();
    const { nav, calls, writes } = makeNav('notes', DESK_TABS_FIXTURE);
    installNav(nav);
    afterDeskBar('notes');
    assert.equal(writes.length, 0, '不猜布局：恢复必须发生在下一帧，而不是同步赋值');
    dom.flushRaf();
    // v3.5 R19：这正是用户投诉的来源——首次进入就把当前项滚到中间，整行跟着平移。
    assert.equal(writes.length, 0, '当前项已完整可见，首次访问一次都不该滚动');
    assert.deepEqual(calls, [], '不得调用 scrollIntoView：它会连带滚动 .deskbar 自身');
    assert.equal(nav.scrollLeft, 0, '静止态停在起点');
    assert.equal(dom.timers.length, 0, 'R19 不使用 setTimeout 猜布局');
  } finally { dom.restore(); }
});

test('R19 first visit with a clipped current tab only fixes visibility on the nav itself, once', () => {
  const dom = makeDom();
  try {
    __resetDeskbarForTest();
    // 七项超过 390 视口：最后一项在右侧被裁切，需要一次最小必要的可见性修正。
    const { nav, calls, writes } = makeNav('later', SEVEN_TABS, { scrollWidth: 900 });
    installNav(nav);
    afterDeskBar('later');
    dom.flushRaf();
    assert.deepEqual(calls, [], 'R19：任何情况下都不调用 scrollIntoView');
    assert.equal(writes.length, 1, '只做一次可见性修正，不连续滚动');
    // 修正量 = 刚好让末项右缘对齐视口右缘，不做居中（居中会把已可见的首项整块推出屏外）。
    const minimal = NAV_PAD + 6 * (NAV_ITEM_W + NAV_ITEM_GAP) + NAV_ITEM_W - 390;
    assert.equal(nav.scrollLeft, minimal, '取最小必要距离，而不是居中');
    const last = nav.querySelectorAll('.dk')[6];
    const r = last.getBoundingClientRect();
    assert.ok(r.left >= -1 && r.right <= 391, '修正后末项完整可见');
  } finally { dom.restore(); }
});

test('R21 the bar always renders the five workbench items in product order', () => {
  // 从 main.js 取真实的 DESK_TABS，避免测试和产品各写一份五项清单。
  const main = readSrc('src/main.js');
  const m = main.match(/const DESK_TABS = (\[[\s\S]*?\]);/);
  assert.ok(m, '找不到 DESK_TABS 定义');
  const DESK_TABS = new Function(`return (${m[1]});`)();
  assert.deepEqual(DESK_TABS.map(([k]) => k), ['home', 'notes', 'public', 'library', 'method'], 'R21：工作台只保留五项');
  assert.deepEqual(DESK_TABS.map(([, n]) => n), ['最新资讯', '笔记', '公共区域', '路线库', '学习方法'], 'R21：顺序与文案固定');
  // 六个收进模块内部的页面不得再出现在横条上。
  for (const gone of ['sessions', 'later', 'biz', 'suggestions', 'import', 'channels']) {
    assert.equal(DESK_TABS.some(([k]) => k === gone), false, `${gone} 已收进模块内部，不得留在横条`);
  }
  // 横条 HTML 必须逐项渲染，且只有父级那项是 current。
  const html = deskBar('library', DESK_TABS);
  assert.equal((html.match(/class="dk"/g) || []).length, 5, '横条必须渲染五项');
  for (const [k, n] of DESK_TABS) {
    assert.match(html, new RegExp(`data-desk-key="${k}"`), `${k} 必须在横条里`);
    assert.ok(html.includes(`>${n}</a>`), `${n} 文案必须在横条里`);
  }
  assert.match(html, /href="#\/" aria-current="false" data-desk-key="home"/, '首页路由是 #/');
  assert.match(html, /href="#\/library" aria-current="page" data-desk-key="library"/, '当前项按 parent key 标记');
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

test('R19 clicking a tab that is already fully visible does not move the bar', () => {
  const dom = makeDom();
  try {
    __resetDeskbarForTest();
    const { nav, calls, writes, items } = makeNav('notes', DESK_TABS_FIXTURE);
    installNav(nav);
    afterDeskBar('notes');
    dom.flushRaf();
    const before = nav.scrollLeft;
    nav.listeners.click({ target: { closest: () => items[2] } }); // 公共区域：完整可见
    assert.equal(nav.scrollLeft, before, 'R19：已完整可见的点击不得改变点击前后的 left');
    assert.equal(writes.length, 0, 'R19：一次滚动都不做，整行不得平移');
    assert.deepEqual(calls, [], '不得调用 scrollIntoView');
    dom.flushRaf();
    assert.equal(nav.scrollLeft, before, '也不得在下一帧补一次居中');
    assert.equal(writes.length, 0, '跨页意图只记位置，不预先滚动');
    assert.deepEqual(__positionsForTest(), { notes: 0 }, '点击后仍记录当前位置');
  } finally { dom.restore(); }
});

test('R19 cross-page click inherits the source position instead of the target page saved position', () => {
  const dom = makeDom();
  try {
    __resetDeskbarForTest();
    // 目标页有历史位置 300，但用户是从源页 left=120 点过去的：应继承 120，而不是 300。
    dom.store.set('lh.deskbar.scroll.v3', JSON.stringify({ notes: 120, library: 300 }));
    const src = makeNav('notes', DESK_TABS_FIXTURE);
    installNav(src.nav);
    afterDeskBar('notes');
    dom.flushRaf();
    assert.equal(src.nav.scrollLeft, 120, '源页恢复自己保存的位置');
    src.nav.listeners.click({ target: { closest: () => src.items[3] } }); // 路线库
    const next = makeNav('library', DESK_TABS_FIXTURE);
    installNav(next.nav);
    afterDeskBar('library');
    dom.flushRaf();
    assert.equal(next.nav.scrollLeft, 120, '目标页继承点击当时的源位置');
    assert.notEqual(next.nav.scrollLeft, 300, '不得回退到目标页自己的历史位置');
    assert.equal(next.writes.length, 1, '只赋值一次，不启动第二次居中');
    assert.deepEqual(next.calls, [], '目标页不得再居中一次');
  } finally { dom.restore(); }
});

test('R19 modifier-key and non-primary clicks do not record navigation intent', () => {
  const dom = makeDom();
  try {
    __resetDeskbarForTest();
    dom.store.set('lh.deskbar.scroll.v3', JSON.stringify({ notes: 120, library: 300 }));
    const src = makeNav('notes', DESK_TABS_FIXTURE);
    installNav(src.nav);
    afterDeskBar('notes');
    dom.flushRaf();
    const base = src.writes.length; // 恢复自身位置的那一次
    // Ctrl/Cmd 点击表示“在新标签打开”：横条既不该滚，也不该把意图带进下一帧。
    src.nav.listeners.click({ ctrlKey: true, target: { closest: () => src.items[3] } });
    src.nav.listeners.click({ button: 1, target: { closest: () => src.items[3] } });
    assert.equal(src.writes.length, base, '修饰键点击不滚动横条');
    const next = makeNav('library', DESK_TABS_FIXTURE);
    installNav(next.nav);
    afterDeskBar('library');
    dom.flushRaf();
    assert.equal(next.nav.scrollLeft, 300, '没有意图时按目标页自己的历史位置恢复');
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

test('R19 a disconnected nav from the previous render never writes the saved position', () => {
  const dom = makeDom();
  try {
    __resetDeskbarForTest();
    dom.store.set('lh.deskbar.scroll.v3', JSON.stringify({ notes: 120 }));
    const old = makeNav('notes', DESK_TABS_FIXTURE);
    installNav(old.nav);
    afterDeskBar('notes');
    // 还没等到这一帧跑完，页面就重渲染了：旧 nav 已被移出文档。
    old.nav.isConnected = false;
    const fresh = makeNav('notes', DESK_TABS_FIXTURE);
    installNav(fresh.nav);
    afterDeskBar('notes');
    dom.flushRaf();
    assert.equal(fresh.nav.scrollLeft, 120, '新 nav 正常恢复保存的位置');
    assert.equal(old.writes.length, 0, '旧 nav 的延迟回调不得回写，否则会把新页面的位置覆盖成旧值');
  } finally { dom.restore(); }
});

/* ============================ 源码级约束（评审门禁） ============================ */

const readSrc = p => readFileSync(fileURLToPath(new URL(`../${p}`, import.meta.url)), 'utf8');

test('R19 a scroll event fired on a detached nav is never persisted', () => {
  const dom = makeDom();
  try {
    __resetDeskbarForTest();
    dom.store.set('lh.deskbar.scroll.v3', JSON.stringify({ notes: 120 }));
    const { nav } = makeNav('notes', DESK_TABS_FIXTURE);
    installNav(nav);
    afterDeskBar('notes');
    dom.flushRaf();
    assert.equal(nav.scrollLeft, 120, '先恢复历史位置');
    // 页面重渲染：旧 nav 断连后，浏览器仍可能把排队中的 scroll 事件派发给它。
    nav.isConnected = false;
    nav.scrollLeft = 480;
    nav.listeners.scroll();
    dom.flushRaf();
    assert.deepEqual(__positionsForTest(), { notes: 120 },
      '断连的旧 nav 不得把自己的位置写进存储，否则会污染下一次恢复');
  } finally { dom.restore(); }
});

/* ===== F1（t7 复审）：断连的横条/标签的延迟事件不得污染新页面，也不得取消新页保存 ===== */
// 这些用例都驱动真实 src/ui/deskbar.js，stub 只提供 DOM/存储；证明的是事件裁决与状态机，
// 不能替代真机或真实登录态下的视觉/交互验收。

test('R19 a click on a detached nav never writes the next page navigation intent (F1)', () => {
  const dom = makeDom();
  try {
    __resetDeskbarForTest();
    dom.store.set('lh.deskbar.scroll.v3', JSON.stringify({ notes: 120, library: 300 }));
    const old = makeNav('notes', DESK_TABS_FIXTURE);
    installNav(old.nav);
    afterDeskBar('notes');
    dom.flushRaf();
    // 页面重渲染：旧横条被移出文档、新横条接替；浏览器仍可能把排队中的 click 派给旧节点。
    // stub 这里只翻转 nav.isConnected：真实浏览器里被移除 nav 的子节点同样断连，
    // 这条用例专门锁 nav 守卫这一半（tab 守卫由「detached tab inside a live nav」覆盖）。
    old.nav.isConnected = false;
    old.nav.scrollLeft = 480;
    const live = makeNav('notes', DESK_TABS_FIXTURE);
    installNav(live.nav);
    afterDeskBar('notes');
    dom.flushRaf();
    const detachedLibrary = old.items.find(i => i.dataset.deskKey === 'library');
    old.nav.listeners.click({ button: 0, target: { closest: () => detachedLibrary } });
    // 目标页挂载：必须恢复自己保存的 300，而不是旧横条当时的 480。
    const next = makeNav('library', DESK_TABS_FIXTURE);
    installNav(next.nav);
    afterDeskBar('library');
    dom.flushRaf();
    assert.equal(next.nav.scrollLeft, 300, '断连旧 nav 的 click 不得把自己的 480 写成新页的导航意图');
    assert.deepEqual(__positionsForTest().notes, 120, '旧页保存位置也不得被改动');
  } finally { dom.restore(); }
});

test('R19 a detached nav click neither clears nor overwrites a valid pending intent (F1)', () => {
  const dom = makeDom();
  try {
    __resetDeskbarForTest();
    dom.store.set('lh.deskbar.scroll.v3', JSON.stringify({ notes: 120, library: 300 }));
    const old = makeNav('notes', DESK_TABS_FIXTURE);
    installNav(old.nav);
    afterDeskBar('notes');
    dom.flushRaf();
    const live = makeNav('notes', DESK_TABS_FIXTURE);
    installNav(live.nav);
    afterDeskBar('notes');
    dom.flushRaf();
    // 新横条上的合法点击：从源位置跳到「路线库」，这是目标页应当继承的意图。
    const liveLibrary = live.items.find(i => i.dataset.deskKey === 'library');
    live.nav.listeners.click({ button: 0, target: { closest: () => liveLibrary } });
    const intent = live.nav.scrollLeft;
    // 旧横条排队中的 click 随后才到（点「首页」会把意图清成 null，点「路线库」会用 480 覆盖）。
    // stub 这里只翻转 nav.isConnected：真实浏览器里被移除 nav 的子节点同样断连，
    // 这条用例专门锁 nav 守卫这一半（tab 守卫由「detached tab inside a live nav」覆盖）。
    old.nav.isConnected = false;
    old.nav.scrollLeft = 480;
    const detachedHome = old.items.find(i => i.dataset.deskKey === 'home');
    old.nav.listeners.click({ button: 0, target: { closest: () => detachedHome } });
    const next = makeNav('library', DESK_TABS_FIXTURE);
    installNav(next.nav);
    afterDeskBar('library');
    dom.flushRaf();
    assert.equal(next.nav.scrollLeft, intent, '合法意图既不能被旧 click 清空，也不能被它覆盖');
  } finally { dom.restore(); }
});

test('R19 a detached nav click never cancels the live page pending save (F1)', () => {
  const dom = makeDom();
  try {
    __resetDeskbarForTest();
    // makeDom 的 cancelAnimationFrame 是空实现，看不出“被取消”；这里换成可追踪的帧表。
    const frames = new Map();
    let seq = 0;
    globalThis.requestAnimationFrame = fn => { const id = ++seq; frames.set(id, fn); return id; };
    globalThis.cancelAnimationFrame = id => { frames.delete(id); };
    const flush = () => { const queued = [...frames.values()]; frames.clear(); for (const fn of queued) fn(0); };
    dom.store.set('lh.deskbar.scroll.v3', JSON.stringify({ notes: 120 }));
    const old = makeNav('notes', DESK_TABS_FIXTURE);
    installNav(old.nav);
    afterDeskBar('notes');
    flush();
    const live = makeNav('notes', DESK_TABS_FIXTURE);
    installNav(live.nav);
    afterDeskBar('notes');
    flush();
    // 新页刚滚到 210，保存帧还在排队。
    live.nav.scrollLeft = 210;
    live.nav.listeners.scroll();
    // 旧横条排队中的 click 到来：不得取消这个待保存回调。
    // stub 这里只翻转 nav.isConnected：真实浏览器里被移除 nav 的子节点同样断连，
    // 这条用例专门锁 nav 守卫这一半（tab 守卫由「detached tab inside a live nav」覆盖）。
    old.nav.isConnected = false;
    old.nav.listeners.click({ button: 0, target: { closest: () => old.items[3] } });
    flush();
    assert.equal(__positionsForTest().notes, 210, '新页待保存的位置不得被旧 click 取消掉');
  } finally { dom.restore(); }
});

test('R19 a click on a detached tab inside a live nav is rejected before shared state (F1)', () => {
  const dom = makeDom();
  try {
    __resetDeskbarForTest();
    dom.store.set('lh.deskbar.scroll.v3', JSON.stringify({ notes: 120, library: 300 }));
    const live = makeNav('notes', DESK_TABS_FIXTURE);
    installNav(live.nav);
    afterDeskBar('notes');
    dom.flushRaf();
    // 横条还在文档里，但被点的标签已随局部刷新被移出。
    const library = live.items.find(i => i.dataset.deskKey === 'library');
    library.isConnected = false;
    live.nav.listeners.click({ button: 0, target: { closest: () => library } });
    const next = makeNav('library', DESK_TABS_FIXTURE);
    installNav(next.nav);
    afterDeskBar('library');
    dom.flushRaf();
    assert.equal(next.nav.scrollLeft, 300, '断连标签的 click 不得给下一页留下导航意图');
  } finally { dom.restore(); }
});

test('R19 a scroll event on a detached nav never cancels the live page pending save (F1)', () => {
  const dom = makeDom();
  try {
    __resetDeskbarForTest();
    const frames = new Map();
    let seq = 0;
    globalThis.requestAnimationFrame = fn => { const id = ++seq; frames.set(id, fn); return id; };
    globalThis.cancelAnimationFrame = id => { frames.delete(id); };
    const flush = () => { const queued = [...frames.values()]; frames.clear(); for (const fn of queued) fn(0); };
    dom.store.set('lh.deskbar.scroll.v3', JSON.stringify({ notes: 120 }));
    const old = makeNav('notes', DESK_TABS_FIXTURE);
    installNav(old.nav);
    afterDeskBar('notes');
    flush();
    const live = makeNav('notes', DESK_TABS_FIXTURE);
    installNav(live.nav);
    afterDeskBar('notes');
    flush();
    live.nav.scrollLeft = 210;
    live.nav.listeners.scroll();
    // 旧横条排队中的 scroll 事件到来：它自己会拒绝保存，但不得顺手取消新页的保存帧。
    old.nav.isConnected = false;
    old.nav.scrollLeft = 480;
    old.nav.listeners.scroll();
    flush();
    assert.equal(__positionsForTest().notes, 210, '新页待保存的位置不得被旧 scroll 取消');
  } finally { dom.restore(); }
});

test('R19 a live scroll queued before the nav detaches must not persist the stale position (F2)', () => {
  const dom = makeDom();
  try {
    __resetDeskbarForTest();
    // makeDom 的 cancelAnimationFrame 是空实现，这里换成可追踪的帧表，才能断言“确实排到一帧”。
    const frames = new Map();
    let seq = 0;
    globalThis.requestAnimationFrame = fn => { const id = ++seq; frames.set(id, fn); return id; };
    globalThis.cancelAnimationFrame = id => { frames.delete(id); };
    const flush = () => { const queued = [...frames.values()]; frames.clear(); for (const fn of queued) fn(0); };
    dom.store.set('lh.deskbar.scroll.v3', JSON.stringify({ notes: 120 }));
    const live = makeNav('notes', DESK_TABS_FIXTURE);
    installNav(live.nav);
    afterDeskBar('notes');
    flush();
    assert.equal(__positionsForTest().notes, 120, '先恢复到历史 120');
    // 横条还在文档里时滚动：scheduleSave 的入口守卫会合法通过，排下一个保存帧。
    live.nav.scrollLeft = 480;
    live.nav.listeners.scroll();
    assert.equal(frames.size, 1, 'connected 状态的 scroll 必须且只能排一个保存帧');
    // 保存帧还没跑完，页面就重渲染把横条移出文档；此刻只剩 remember() 的断连守卫能挡住 480。
    live.nav.isConnected = false;
    flush();
    assert.equal(__positionsForTest().notes, 120, '排队后才断连的横条不得把 480 写进内存');
    const raw = JSON.parse(dom.store.get('lh.deskbar.scroll.v3'));
    assert.equal(raw.notes, 120, 'sessionStorage 也必须仍是历史 120，不能被 480 覆盖');
  } finally { dom.restore(); }
});

test('wiring: main.js composes the five-item bar, inserts it, then calls afterDeskBar with the parent key', () => {
  const main = readSrc('src/main.js');
  assert.equal((main.match(/installEdgeBack\(/g) || []).length, 1, 'installEdgeBack 调用点必须恰好 1 处');
  const inner = main.indexOf("$('#view').innerHTML = html;");
  assert.ok(inner > 0, '找不到 view 的 innerHTML 赋值');
  // v3.5 R21：横条的 key 是「所属模块」而不是页面自己，子页也要显示父级那根五项横条。
  const parentAt = main.indexOf('DESK_CONTEXT[page]');
  assert.ok(parentAt > 0 && parentAt < inner, 'deskPage 必须由 DESK_CONTEXT 映射，且在渲染前算出');
  assert.match(main, /const deskPage = DESK_CONTEXT\[page\];/);
  assert.match(main, /if \(deskPage\) html = deskBar\(deskPage, DESK_TABS\)/, '横条必须每次渲染都带上五项 DESK_TABS');
  assert.match(main, /if \(deskPage\) afterDeskBar\(deskPage\);/, '插入后必须按同一个 parent key 接线');
  const afterAt = main.indexOf('afterDeskBar(deskPage)');
  const boardAt = main.indexOf('addBoardButtons(');
  assert.ok(afterAt > inner, 'afterDeskBar 必须在 innerHTML 赋值之后，否则找不到刚渲染的 nav');
  assert.ok(afterAt < boardAt, 'afterDeskBar 必须在 addBoardButtons 之前');
  // 同一个 page 必须同时喂给 deskBar 和 afterDeskBar，不能一处用 page、一处用 parent。
  assert.equal((main.match(/deskBar\(page, DESK_TABS\)/g) || []).length, 0, 'deskBar 不得再收页面自己的 key');
  assert.equal((main.match(/afterDeskBar\(page\)/g) || []).length, 0, 'afterDeskBar 不得再收页面自己的 key');
  assert.equal((main.match(/function deskBar\(/g) || []).length, 0, 'main.js 本地 deskBar 已移除');
  assert.match(main, /import \{ deskBar, afterDeskBar \} from '\.\/ui\/deskbar\.js';/);
});

test('wiring: sub-page renders its parent bar with the parent item marked current', () => {
  // R21 路由矩阵：六个收进模块内部的页面，渲染时必须拿父级的横条、并把父级标为当前项。
  const main = readSrc('src/main.js');
  const contextSrc = main.slice(main.indexOf('const DESK_CONTEXT'), main.indexOf('const DESK_PAGES'));
  const parents = { later: 'home', channels: 'home', import: 'library', suggestions: 'library', biz: 'library', sessions: 'method' };
  for (const [page, parent] of Object.entries(parents)) {
    assert.match(contextSrc, new RegExp(`(^|\\s|,)${page}: '${parent}'`), `${page} 必须映射到 ${parent}`);
  }
  // 父级自身也要自映射，否则 #/notes 之类的页会渲染不出横条。
  for (const key of ['home', 'notes', 'public', 'library', 'method']) {
    assert.match(contextSrc, new RegExp(`(^|\\s|,)${key}: '${key}'`), `${key} 必须自映射`);
  }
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

test('css: the half-screen deskbar spacer is gone, so the bar cannot over-scroll', () => {
  const css = readSrc('src/css/mobile.css');
  // v3.5 R19 反例：`calc(50% - 40px)` 的尾部伪元素会凭空造出半屏可滚动余量，
  // 用户点一次就被推半屏——这正是“整行滑动”投诉的放大器，必须不存在。
  assert.equal(/\.deskbar::after/.test(css), false, '半屏尾部 spacer 必须删除');
  assert.equal(/\.deskbar::before/.test(css), false, '也不得改用首部 spacer 补偿（静止态会留空白）');
  assert.equal(/calc\(50% - 40px\)/.test(css), false, '不得用同等宽度换一种写法复活 spacer');
  // 横条结构仍按规格 §2.3 冻结：HTML 片段里不得塞 spacer 元素，模板形状不变。
  const desk = readSrc('src/ui/deskbar.js');
  assert.equal(desk.includes('dk-spacer'), false, 'deskbar.js 不得改冻结的 HTML 片段');
  assert.match(desk, /<span class="dk-t">工作台<\/span>\$\{tabs\.map/);
});

test('css: touch-action stays inside the 820px query and no spacer rule lingers anywhere', () => {
  const css = readSrc('src/css/mobile.css');
  const lines = css.split('\n');
  const idx = lines.findIndex(l => l.includes('html{touch-action:pan-y pinch-zoom}'));
  assert.ok(idx >= 0, '手机必须保留 pan-y pinch-zoom');
  const above = lines.slice(0, idx).join('\n');
  const lastMedia = above.lastIndexOf('@media');
  assert.match(above.slice(lastMedia), /^@media \(max-width:820px\)/, '规则必须位于 820px 手机查询内');
  // v3.5 R19：spacer 规则整体下线，任何断点里都不该再出现。
  assert.equal(lines.some(l => l.includes('.deskbar::after')), false, '任何断点都不得残留 spacer 规则');
});

test('css: the first-tab exemption comment is replaced instead of describing a spacer that no longer exists', () => {
  const css = readSrc('src/css/mobile.css');
  // 旧注释解释的是「靠尾部 spacer 让右边 tab 居中」，spacer 删除后它就是误导，必须一起走。
  assert.equal(css.includes('补首部只会让静止状态多出空白'), false, '不得保留依赖尾部 spacer 的旧注释');
  assert.equal(css.includes('宽度补出'), false, '不得保留“用尾部伪元素补余量”的方案说明');
  assert.equal(css.includes('补上后实测全部达标'), false, '不得保留基于 spacer 的达标结论');
  // 不得再宣称“所有 tab 都能居中”：新契约是已完整可见就不动。
  assert.equal(/任意 tab 居中偏差/.test(css), false, '不得保留“全部居中达标”的旧验收口径');
});
