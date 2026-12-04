// v3.5 R19（工具条点击不再整行滑动）与 R21（工作台精简为五项）的单元测试。
// 规格：docs/release/v3.5-ui-design.md §A（R19 机制与实现）、§B（导航信息架构）、§E（验收判据）。
//
// 这一组分两层：
//   静态源码层 —— 五项清单、被移出页面的归属、模块内部入口、CSS 的滚动契约，都是“一被改动就静默失效”的结构约定。
//   纯函数层   —— centerTab 的几何裁决用最小 stub 驱动真实生产代码（不复制逻辑）。
// 说明：Node 环境没有 DOM，只能证明几何裁决与结构约定；真实点击位移仍以浏览器探针为准（报告里给实测值）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  deskBar, centerTab, clampScroll, centerBehavior, afterDeskBar,
  __resetDeskbarForTest, __positionsForTest,
} from '../src/ui/deskbar.js';

const read = rel => readFileSync(new URL(rel, import.meta.url), 'utf8');
const main = read('../src/main.js');
const deskbarSrc = read('../src/ui/deskbar.js');
const shell = read('../src/css/shell.css');

/* ============================ main.js 结构抽取 ============================ */

// 从 main.js 原文取出某条 const 声明并在测试进程里求值（与 v34-gate.test.js 同一手法）。
// 按括号配平切到分号，避免把多行对象/数组切坏。
function constFromMain(name) {
  const start = main.indexOf(`const ${name} = `);
  assert.ok(start > -1, `main.js 里找不到 ${name}`);
  let i = start + `const ${name} = `.length;
  let depth = 0;
  for (; i < main.length; i++) {
    const ch = main[i];
    if (ch === '{' || ch === '[' || ch === '(') depth++;
    else if (ch === '}' || ch === ']' || ch === ')') depth--;
    else if (ch === ';' && depth === 0) break;
  }
  const expr = main.slice(start + `const ${name} = `.length, i);
  // eslint-disable-next-line no-new-func
  return new Function(`return (${expr});`)();
}

const DESK_TABS = constFromMain('DESK_TABS');
const DESK_CONTEXT = constFromMain('DESK_CONTEXT');
const MODULE_LINKS = constFromMain('MODULE_LINKS');

// moduleLinks() 是 main.js 内的纯函数，抽出来直接用，避免为了它去引整个 main.js。
function moduleLinksFromSource() {
  const start = main.indexOf('function moduleLinks(');
  assert.ok(start > -1, 'main.js 里找不到 moduleLinks');
  const end = main.indexOf('\n}\n', start);
  const src = main.slice(start, end + 3);
  // eslint-disable-next-line no-new-func
  return new Function('MODULE_LINKS', 'MODULE_LABEL', `${src}; return moduleLinks;`)(
    MODULE_LINKS, constFromMain('MODULE_LABEL'));
}
const moduleLinks = moduleLinksFromSource();

/* ============================ R21：五项清单 ============================ */

test('R21 一级导航严格是五项，顺序与用户原话一致', () => {
  assert.deepEqual(DESK_TABS.map(([k]) => k), ['home', 'notes', 'public', 'library', 'method']);
  assert.deepEqual(DESK_TABS.map(([, n]) => n), ['最新资讯', '笔记', '公共区域', '路线库', '学习方法']);
});

test('R21 五项各自的路由目标正确（home 指向 #/，其余 #/<key>）', () => {
  const html = deskBar('home', DESK_TABS);
  const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(hrefs, ['#/', '#/notes', '#/public', '#/library', '#/method']);
});

test('R21 被移出的六项都不在一级导航里', () => {
  const keys = DESK_TABS.map(([k]) => k);
  for (const k of ['sessions', 'later', 'biz', 'suggestions', 'import', 'channels']) {
    assert.ok(!keys.includes(k), `${k} 不应再出现在 DESK_TABS`);
  }
});

test('R21 被移出的六项仍能解析到所属模块（路由不丢）', () => {
  const parent = { sessions: 'method', later: 'home', biz: 'library', suggestions: 'library', import: 'library', channels: 'home' };
  for (const [page, want] of Object.entries(parent)) {
    assert.equal(DESK_CONTEXT[page], want, `${page} 应归属 ${want}`);
    assert.ok(DESK_TABS.some(([k]) => k === want), `${want} 必须是一级导航之一`);
  }
});

test('R21 每个一级项都在 DESK_CONTEXT 里有自我映射（横条按 parent 渲染才不丢高亮）', () => {
  for (const [k] of DESK_TABS) assert.equal(DESK_CONTEXT[k], k);
});

test('R21 学习记录（#/sessions）必须有新的可见入口，否则功能不可达', () => {
  // 该页在移出工具条前是全站零入口，只能靠工具条进入。
  const methodLinks = MODULE_LINKS.method || [];
  const hrefs = methodLinks.map(([, , h]) => h);
  assert.ok(hrefs.includes('#/sessions'), '学习方法模块内部必须有 #/sessions 入口');
  const label = methodLinks.find(([k]) => k === 'sessions')[1];
  assert.equal(label, '学习记录');
  assert.match(moduleLinks('method', 'method'), /href="#\/sessions"/);
});

test('R21 其余被移出项在模块内部都有链接落点', () => {
  const all = Object.values(MODULE_LINKS).flat().map(([, , h]) => h);
  for (const href of ['#/later', '#/channels', '#/import', '#/suggestions', '#/biz', '#/sessions']) {
    assert.ok(all.includes(href), `${href} 必须有模块内部入口`);
  }
});

test('R21 模块内部导航不冒充第二根一级横条（普通链接 + aria-current，不用 role=tab）', () => {
  const html = moduleLinks('library', 'import');
  assert.match(html, /^<nav class="module-links" aria-label="[^"]+">/);
  assert.match(html, /href="#\/import" aria-current="page">导入文档</);
  assert.doesNotMatch(html, /role="tab"/, '模块内部导航不能用 role=tab');
  assert.doesNotMatch(html, /class="dk"/, '模块内部导航不能复用一级横条样式类');
});

test('R21 首页不重复渲染模块内链（首页的资讯内链由首页模块自己渲染）', () => {
  assert.equal(moduleLinks('home', 'home'), '');
  assert.notEqual(moduleLinks('home', 'later'), '');
});

/* ============================ R19：点击位移的几何裁决 ============================ */

// 最小几何 stub：内容坐标 → 视口坐标 = 内容位置 - scrollLeft。
function makeNav({ viewport = 390, items }) {
  const nav = {
    isConnected: true,
    clientWidth: viewport,
    clientLeft: 0,
    _left: 0,
    _items: [],
    get scrollWidth() { return Math.max(viewport, ...this._items.map(i => i._right)); },
    get scrollLeft() { return this._left; },
    set scrollLeft(v) { this._left = Math.max(0, Math.min(Number(v) || 0, this.scrollWidth - this.clientWidth)); },
    getBoundingClientRect() { return { left: 0, right: this.clientWidth }; },
    querySelectorAll() { return this._items; },
    querySelector() { return this._items.find(i => i._current) || null; },
    addEventListener(type, fn) { (this._l ||= {})[type] = fn; },
  };
  nav._items = items.map((right, i) => {
    const item = {
      _right: right,
      get left() { return -1; }, // 占位，下面用 getBoundingClientRect 统一算
      matches: sel => sel === '.dk',
      isConnected: true,
      _current: i === 0,
      getBoundingClientRect() { return { left: this._right - this._w - nav._left, right: this._right - nav._left }; },
    };
    item._w = 60;
    return item;
  });
  // 相邻关系（只用到的部分）
  nav._items.forEach((it, i) => {
    it.previousElementSibling = i > 0 ? nav._items[i - 1] : null;
    it.nextElementSibling = i < nav._items.length - 1 ? nav._items[i + 1] : null;
  });
  return nav;
}

test('R19 全部容纳时不产生任何滚动', () => {
  const nav = makeNav({ viewport: 500, items: [60, 120, 180, 240, 300] });
  assert.equal(centerTab(nav, nav._items[4]), true);
  assert.equal(nav.scrollLeft, 0);
  assert.equal(nav.scrollWidth, 500);
});

test('R19 所点项已完整可见时不做任何滚动（用户报的整行滑动就出在这里）', () => {
  // 1039px 内容、390px 视口：前几项可见，第 3 项也完整可见。
  const nav = makeNav({ viewport: 390, items: [120, 240, 340, 480, 620, 760, 900, 1039] });
  const tab = nav._items[2];
  assert.ok(tab.getBoundingClientRect().left >= 0 && tab.getBoundingClientRect().right <= 390);
  assert.equal(centerTab(nav, tab), true);
  assert.equal(nav.scrollLeft, 0);
});

test('R19 右侧被切时只滚最小必要距离，不做“把目标推到视口中心”的整行位移', () => {
  // 内容 1300、视口 390：目标项内容坐标 979~1039，右侧被切（视口右缘 390）。
  // 最小必要 = 1039 - 390 = 649；居中会要 814（视口中心 195 → 目标中心 1009）。
  const nav = makeNav({ viewport: 390, items: [120, 240, 340, 480, 620, 760, 900, 1039, 1300] });
  const tab = nav._items[7];
  const before = tab.getBoundingClientRect();
  assert.ok(before.right > 390, '前置条件：目标项确实超出视口');
  centerTab(nav, tab);
  const after = tab.getBoundingClientRect();
  assert.ok(after.right <= 390 + 1, '目标项必须完整可见');
  assert.equal(nav.scrollLeft, 649, '应只滚到右缘对齐，而不是滚到 814 让它居中');
});

test('R19 居中会把原本完整可见的邻项推出视口时，退回最小必要位移', () => {
  // 视口 390，第 4 项横跨 300~370 完整可见；点第 5 项（340~400，右侧被切）。
  const nav = makeNav({ viewport: 390, items: [120, 240, 300, 370, 400, 900] });
  const prev = nav._items[3];
  const before = prev.getBoundingClientRect();
  assert.ok(before.left >= 0 && before.right <= 390, '前置条件：邻项原本完整可见');
  centerTab(nav, nav._items[4]);
  const after = prev.getBoundingClientRect();
  assert.ok(after.left >= -1 && after.right <= 391, '邻项不允许被推出视口');
});

test('R19 左缘被切时向左补齐，不越界', () => {
  const nav = makeNav({ viewport: 390, items: [120, 240, 340, 480, 620, 900] });
  nav.scrollLeft = 300;
  const tab = nav._items[1]; // 内容 120~180，视口内 120-300=-180 被切
  centerTab(nav, tab);
  const r = tab.getBoundingClientRect();
  assert.ok(r.left >= -1 && r.right <= 391, '被点项必须完整可见');
  assert.ok(nav.scrollLeft <= 180, `不应滚过目标项左缘，实际 ${nav.scrollLeft}`);
});

// 只看代码行：注释里提到 scrollIntoView 是解释历史根因，不算调用。
const deskbarCode = deskbarSrc
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .split('\n').map(line => line.replace(/\/\/.*$/, '')).join('\n');

test('R19 不调用 scrollIntoView（它会连带滚动祖先容器）', () => {
  assert.doesNotMatch(deskbarCode, /scrollIntoView/, 'deskbar.js 不得再调用 scrollIntoView');
});

test('R19 导航滚动没有动画：scroll-behavior 必须是 auto', () => {
  assert.doesNotMatch(deskbarSrc, /behavior:\s*'smooth'/, 'deskbar.js 不得再传 smooth');
  assert.match(shell, /\.deskbar\{[^}]*scroll-behavior:auto/);
  assert.match(shell, /\.deskbar\{[^}]*overflow-anchor:none/);
});

test('R19 触控目标 ≥44×44（基线实测只有 36px）', () => {
  assert.match(shell, /\.deskbar a\.dk\{[^}]*min-height:44px/);
  assert.match(shell, /\.deskbar a\.dk\{[^}]*min-width:44px/);
});

/* ============================ 既有能力：位置记忆 ============================ */

test('位置记忆保留：clampScroll 依旧只接受有限非负值并夹进可滚动范围', () => {
  assert.equal(clampScroll(180, 500), 180);
  assert.equal(clampScroll(180, 100), 100);
  assert.equal(clampScroll(-5, 500), null);
  assert.equal(clampScroll(NaN, 500), null);
  assert.equal(clampScroll(Infinity, 500), null);
  assert.equal(clampScroll(12.6, 500), 13);
});

test('位置记忆保留：centerBehavior 仍然跟随 prefers-reduced-motion', () => {
  assert.equal(centerBehavior({ matches: true }), 'auto');
  assert.equal(centerBehavior({ matches: false }), 'smooth');
  assert.equal(centerBehavior(null), 'smooth');
});

test('位置记忆保留：重渲染只恢复位置、不再二次居中', () => {
  const store = new Map();
  globalThis.sessionStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
  };
  store.set('lh.deskbar.scroll.v3', JSON.stringify({ library: 120 }));
  const raf = [];
  globalThis.requestAnimationFrame = fn => { raf.push(fn); return raf.length; };
  globalThis.cancelAnimationFrame = () => {};
  let scrolled = 0;
  const nav = makeNav({ viewport: 390, items: [120, 240, 340, 480, 620, 900] });
  Object.defineProperty(nav, 'scrollLeft', {
    get() { return nav._left; },
    set(v) { scrolled++; nav._left = Math.max(0, Math.min(Number(v) || 0, nav.scrollWidth - nav.clientWidth)); },
  });
  nav.dataset = { deskPage: 'library' };
  globalThis.document = { querySelectorAll: () => [nav] };
  __resetDeskbarForTest();
  afterDeskBar('library');
  raf.splice(0).forEach(fn => fn(0));
  assert.equal(nav._left, 120, '应按 key 恢复保存位置');
  assert.equal(scrolled, 1, '只允许一次赋值，不能先恢复再居中');
  assert.equal(__positionsForTest().library, 120);
  delete globalThis.document;
});
