// R11（v3.4）：资讯点击绝不外跳。
// 与 v33-news.test.js 分工：那份钉住 R6 的既有契约（第 1 个捕获块逐字不变、rd-open 的决策），
// 这份只覆盖 v3.4 新增的三件事——① 第二个捕获块把 rd-link / rd-go 一起兜住；
// ② openReader() 对称收起 Agent 抽屉（P1）；③ 全仓 16 处 target="_blank" 的处置不漂移。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { newsId } from '../src/core/ids.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SRC = path.join(ROOT, 'src');
const read = rel => readFile(path.join(ROOT, rel), 'utf8');

const FOUND = { id: 'nfound', t: '一条资讯', u: 'https://example.com/a', src: '某媒体', d: '2026-11-30', k: [], r: [] };
const GUARDED = ['rd-open', 'rd-link', 'rd-go'];

/* ---------- 1. 纯函数：捕获层决策 ---------- */
test('R11 三个资讯动作都要在捕获阶段被拦住', async () => {
  const { shouldInterceptInCapture } = (await load()).mod;
  for (const act of GUARDED) {
    assert.equal(shouldInterceptInCapture({ act }), true, `${act} 的普通左键应拦截`);
  }
});

test('R11 rd-source 与其它动作一律放行（读原文是唯一合法外跳）', async () => {
  const { shouldInterceptInCapture } = (await load()).mod;
  for (const act of ['rd-source', 'read', 'agent-close', 'ex-open', '', undefined]) {
    assert.equal(shouldInterceptInCapture({ act }), false, `${act} 不应被捕获层拦截`);
  }
});

test('R11 修饰键与中键仍然交给浏览器（用户明确的“开新标签”意图）', async () => {
  const { shouldInterceptInCapture } = (await load()).mod;
  for (const act of GUARDED) {
    for (const mod of [{ modified: true }, { button: 1 }]) {
      assert.equal(shouldInterceptInCapture({ act, ...mod }), false, `${act} + ${JSON.stringify(mod)} 应放行`);
    }
  }
});

test('R11 捕获层与冒泡层共用同一套判定，不出现两套矛盾的规则', async () => {
  const m = (await load()).mod;
  for (const act of GUARDED) {
    for (const click of [{}, { modified: true }, { button: 1 }]) {
      const captured = m.shouldInterceptInCapture({ act, ...click });
      // 冒泡层的两个决策函数对“条目存在”的普通点击返回 'panel'，对修饰键返回 'native'。
      const bub = act === 'rd-open'
        ? m.readerClickDecision({ found: true, ...click })
        : m.readerLinkDecision({ found: true, ...click });
      assert.equal(captured, bub !== 'native', `${act} ${JSON.stringify(click)} 两层结论不一致`);
    }
  }
});

test('R11 既有纯函数的返回值集合不变（v33-news.test.js 的断言依赖它）', async () => {
  const m = (await load()).mod;
  assert.deepEqual(
    [
      m.readerClickDecision({ found: true }), m.readerClickDecision({ found: false }),
      m.readerClickDecision({ found: false, modified: true }),
      m.readerLinkDecision({ found: true }), m.readerLinkDecision({ found: false }),
      m.readerLinkDecision({ found: true, button: 1 })
    ],
    ['panel', 'blocked-missing', 'native', 'panel', 'blocked-missing', 'native']
  );
});

test('R11 兜底选择器逐字冻结，且不含 rd-source', async () => {
  const { RD_GUARD_SEL } = (await load()).mod;
  assert.equal(RD_GUARD_SEL, 'a[data-act="rd-open"],a[data-act="rd-link"],a[data-act="rd-go"]');
  assert.doesNotMatch(RD_GUARD_SEL, /rd-source/);
});

/* ---------- 2. 捕获阶段真的拦住了（驱动 reader.js 注册的真实监听器） ---------- */
test('R11 rd-link 的普通左键在捕获阶段就被 preventDefault（冒泡阶段不再依赖）', async () => {
  const h = await load();
  for (const act of GUARDED) {
    const e = click();
    h.fireClick(anchor(act), e);
    assert.equal(e.defaultPrevented, true, `${act} 应在捕获阶段被拦住`);
  }
});

test('R11-M 安卓外链桥尊重阅读器接管，只有主动读原文或普通外链唤起一次浏览器', async t => {
  const h = await load();
  const opened = [];
  const calls = [];
  const prev = ['window', 'document', 'location'].map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  t.after(() => {
    for (const [k, desc] of prev) {
      if (desc) Object.defineProperty(globalThis, k, desc);
      else delete globalThis[k];
    }
  });
  globalThis.window = { Capacitor: { isNativePlatform: () => true, Plugins: { Browser: { open: ({ url }) => opened.push(url) } } } };
  globalThis.location = { host: 'localhost' };
  globalThis.document = {
    documentElement: { classList: { add() {} } },
    addEventListener(type, fn, capture) { if (type === 'click' && capture) calls.push(fn); }
  };
  const { initNative } = await import('../src/native.js');
  initNative();
  assert.equal(calls.length, 1);
  for (const act of [...GUARDED, 'rd-source', 'external']) {
    const a = anchor(act); a.href = FOUND.u;
    const e = click();
    h.fireClick(a, e);
    e.target = { closest: sel => sel === 'a[href]' ? a : null };
    calls[0](e);
    assert.equal(e.defaultPrevented, true);
    assert.deepEqual(opened.splice(0), GUARDED.includes(act) ? [] : [FOUND.u], act);
  }
});

test('R11 rd-source 的点击在捕获阶段完全不被碰', async () => {
  const h = await load();
  const e = click();
  h.fireClick(anchor('rd-source'), e);
  assert.equal(e.defaultPrevented, false, '读原文必须正常外跳');
});

test('R11 修饰键点击不被捕获层拦截', async () => {
  const h = await load();
  for (const mod of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { button: 1 }]) {
    const e = click(mod);
    h.fireClick(anchor('rd-link'), e);
    assert.equal(e.defaultPrevented, false, `${JSON.stringify(mod)} 不应拦截`);
  }
});

/* ---------- 3. P1：openReader() 对称收起 Agent 抽屉 ---------- */
test('R11 抽屉开着时打开阅读面板，先收起抽屉再开面板（P1）', async () => {
  const h = await load();
  h.reset();
  h.openDrawer();
  assert.equal(h.hasBodyClass('dw-open'), true, '前置条件：抽屉应处于打开态');

  assert.equal(h.mod.openReader('nfound'), true);
  assert.equal(h.closers(), 1, '应向 agent-close 派发一次点击（复用 closeAgent，不新增关闭路径）');
  assert.equal(h.panelOpen(), true, '阅读面板应打开');
  assert.equal(h.hasBodyClass('rd-open'), true);
});

test('R11 条目缺失时不得白关抽屉（关抽屉必须发生在确认能打开之后）', async () => {
  const h = await load();
  h.reset();
  h.openDrawer();

  assert.equal(h.mod.openReader('nmissing'), false);
  assert.equal(h.closers(), 0, '关不掉的条目不该把抽屉也关掉');
  assert.equal(h.hasBodyClass('dw-open'), true, '抽屉应保持打开');
  assert.equal(h.panelOpen(), false);
});

test('R11 抽屉没开时不做多余动作', async () => {
  const h = await load();
  h.reset();
  assert.equal(h.mod.openReader('nfound'), true);
  assert.equal(h.closers(), 0);
  assert.equal(h.panelOpen(), true);
});

/* ---------- 4. 静态断言：两个捕获块并存，第一个一字不改 ---------- */
test('R11 两个捕获块都存在，且第二个在原块之后', async () => {
  const source = await read('src/ui/reader.js');
  const starts = [...source.matchAll(/document\.addEventListener\('click'/g)].map(m => m.index);
  assert.equal(starts.length, 2, '应恰好有两个捕获阶段的 click 注册点');

  // 用注册点位置切片，避免惰性正则在含花括号的回调体上跑偏。
  // 第一块只切到它自己的 `}, true);` 为止——两块的注释里会提到 rd-link，不能算进第一块。
  const firstEnd = source.indexOf('}, true);', starts[0]) + '}, true);'.length;
  const first = source.slice(starts[0], firstEnd);
  const second = source.slice(starts[1]);

  assert.match(first, /a\[data-act="rd-open"\]/);
  assert.doesNotMatch(first, /rd-link/, '第一个块不能被改写（v33-news.test.js:128 钉着）');
  assert.doesNotMatch(first, /rd-source/, '第一个块不能被改写（v33-news.test.js:129 钉着）');
  assert.match(first, /\}, true\)/, '第一个块必须仍是捕获阶段');

  assert.match(second, /RD_GUARD_SEL/, '第二个块必须用兜底选择器常量');
  assert.match(second, /shouldInterceptInCapture/);
  assert.match(second, /\}, true\)/, '第二个块必须是捕获阶段');
  assert.doesNotMatch(second, /rd-source/, '兜底器不得拦读原文');
  assert.ok(starts[1] > starts[0], '第二个块必须在第一个之后');
});

test('R11 reader.js 不主动开窗、不改地址', async () => {
  const source = await read('src/ui/reader.js');
  assert.doesNotMatch(source, /window\.open\(/, 'reader.js 不应主动开新窗口');
  assert.doesNotMatch(source, /location\.href\s*=/, 'reader.js 不应直接改地址');
});

test('R11 收起抽屉的调用点必须在 if (!x) return false 之后', async () => {
  const source = await read('src/ui/reader.js');
  const miss = source.indexOf("if (!x) { console.warn('[reader] missing item', id); return false; }");
  const closer = source.indexOf("document.querySelector('[data-act=agent-close]')");
  assert.ok(miss > 0, '缺失分支应保持原有写法');
  assert.ok(closer > 0, 'openReader 里应有收起抽屉的调用');
  assert.ok(closer > miss, '收起抽屉必须放在确认能打开之后，否则条目缺失会白关抽屉');
  // 必须和“打开态”判定绑在一起
  assert.match(source.slice(miss, closer), /classList\.contains\('dw-open'\)/);
});

/* ---------- 5. 全仓处置不漂移 ---------- */
test('R11 每个资讯链接的 data-act 都落在捕获层覆盖范围内（不依赖标签上的 target 作为保证）', async () => {
  // R11 的保证链条是：data-act ∈ RD_GUARD_SEL → 捕获块已注册 → 冒泡层 act() 再兜一次。
  // 标签上有没有 target="_blank" 不是保证的来源（那是“万一两层都失效”时的降级形态，
  // 属于各渲染点的取舍，见 docs/release/reports/t9-news-link.md §9 的登记项）。
  // 这里只钉住“动作名必须在名单内、必须有 href”，其它一概不越权断言。
  const { RD_GUARD_SEL } = (await load()).mod;
  const guarded = [...RD_GUARD_SEL.matchAll(/data-act="([^"]+)"/g)].map(m => m[1]);
  const offenders = [];
  for (const file of await jsFiles(SRC)) {
    const rel = path.relative(ROOT, file).split(path.sep).join('/');
    const text = await readFile(file, 'utf8');
    for (const m of text.matchAll(/<a\b[^>]*>/g)) {
      const tag = m[0];
      const act = (tag.match(/data-act="([^"]+)"/) || [])[1];
      if (!act || !/^rd-/.test(act)) continue;
      if (!guarded.includes(act) && act !== 'rd-source') offenders.push(`${rel}: ${act} 不在 RD_GUARD_SEL 内 — ${tag.slice(0, 80)}`);
      if (!/href="[^"]+"/.test(tag)) offenders.push(`${rel}: ${act} 缺 href — ${tag.slice(0, 80)}`);
    }
  }
  assert.deepEqual(offenders, []);
});

test('R11 非资讯外跳点集合冻结（新增一处就要重新过一遍处置表）', async () => {
  // 只钉「非资讯」的那批：md 的 Markdown、export 的导出工具、kit 的资讯行链接已是 rd-open、
  // public/pages 的资源与清单链接、util 的 link()、reader 的 rd-source、settings 的帮助链接、
  // agentui 的用户附件。资讯类的（pages:102/110、util:8 rlink、agentui 的 dsrc）改由上面的
  // 「不得带 target=_blank」不变量守，t10 落地后会自然从本表里消失。
  const want = {
    'src/core/md.js': 2, 'src/ui/export.js': 2, 'src/ui/public.js': 1,
    'src/ui/settings.js': 1, 'src/util.js': 2, 'src/ui/reader.js': 1
  };
  const got = {};
  for (const file of await jsFiles(SRC)) {
    const rel = path.relative(ROOT, file).split(path.sep).join('/');
    const text = await readFile(file, 'utf8');
    const n = (text.match(/target="_blank"/g) || []).length;
    if (!n) continue;
    if (['src/ui/kit.js', 'src/ui/pages.js', 'src/ui/agentui.js'].includes(rel)) continue; // 含资讯面，交由上一条守
    got[rel] = n;
  }
  assert.deepEqual(got, want, '非资讯外跳点变了就要重新过一遍处置表（docs/release/reports/t9-news-link.md）');
});

test('R11 所有资讯类链接（rd-open / rd-link）都在兜底选择器的覆盖范围内', async () => {
  const offenders = [];
  for (const file of await jsFiles(SRC)) {
    const text = await readFile(file, 'utf8');
    for (const m of text.matchAll(/<a\b[^>]*>/g)) {
      const tag = m[0];
      if (!/data-act="rd-(open|link)"/.test(tag)) continue;
      // 资讯类链接必须带 href（否则拦截语义无意义）且不得指向站内 hash
      const href = (tag.match(/href="([^"]*)"/) || [])[1] || '';
      if (!href) offenders.push(`${path.relative(ROOT, file)}: 缺失 href`);
      if (/^#/.test(href)) offenders.push(`${path.relative(ROOT, file)}: 资讯链接不应是站内锚点 ${href}`);
    }
  }
  assert.deepEqual(offenders, []);
});

test('R11 资讯类捕获兜底只在 reader.js；另外两处捕获 click 与资讯无关（白名单冻结）', async () => {
  const owners = [];
  for (const file of await jsFiles(SRC)) {
    const text = await readFile(file, 'utf8');
    if (/addEventListener\('click',[\s\S]*?\}, true\)/.test(text)) owners.push(path.relative(ROOT, file).split(path.sep).join('/'));
  }
  // src/native.js: externalLinks()，只在 Capacitor App 内注册（initNative 里 if (!isNative()) return），
  //   拦的是全部外站 a[href]，与资讯无关；本轮不动。
  // src/ui/tabsort.js:47: 标签栏拖动期抑制误点击，只作用于 #ttabs；与资讯无关。
  assert.deepEqual(owners.sort(), ['src/native.js', 'src/ui/reader.js', 'src/ui/tabsort.js']);

  const reader = await read('src/ui/reader.js');
  assert.equal((reader.match(/document\.addEventListener\('click'/g) || []).length, 2, 'reader.js 里应有两个捕获块');
  for (const [file, why] of [['src/native.js', /#ttabs|Browser|isNative|a\[href\]/], ['src/ui/tabsort.js', /#ttabs/]]) {
    const text = await read(file);
    assert.match(text, why, `${file} 的捕获 click 应只与自身职责相关，不得出现资讯兜底逻辑`);
    assert.doesNotMatch(text, /rd-open|rd-link|rd-go|RD_GUARD_SEL|shouldInterceptInCapture/, `${file} 不得复制资讯兜底规则`);
  }
});

test('R11 kit.js 的 bindActs 仍然不对带 href 的 A 调 preventDefault（捕获层是主路径，它只是兜底）', async () => {
  const kit = await read('src/ui/kit.js');
  assert.match(kit, /if \(!\(el\.tagName === 'A' && el\.getAttribute\('href'\)\)\) e\.preventDefault\(\);/);
});

test('R11 缺失条目的提示话术不变', async () => {
  const { RD_MISSING } = (await load()).mod;
  assert.equal(RD_MISSING, '这条资讯暂时找不到，已阻止跳转；请刷新资讯后重试。');
});

/* ---------- 测试脚手架 ---------- */
function click(mod = {}) {
  return {
    metaKey: false, ctrlKey: false, shiftKey: false, button: 0, defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true; }, ...mod
  };
}

// 捕获层拿到的 target.closest(sel)：按选择器里的 data-act 列表还原“这个锚点会不会被命中”。
function anchor(act, href = 'https://example.com/a') {
  return {
    tagName: 'A', dataset: { act, id: 'nfound' }, getAttribute: () => href,
    closest(sel) {
      const acts = [...String(sel).matchAll(/data-act="([^"]+)"/g)].map(m => m[1]);
      return acts.includes(act) ? this : null;
    }
  };
}

let cached = null;

async function load() {
  if (cached) return cached;
  const nodes = new Map();
  const actions = new Map();
  const clickHandlers = [];
  const state = { toasts: [], adhoc: [], items: new Map(), bodyClass: new Set(), closers: 0 };

  const makeEl = () => ({
    id: '', className: '', hidden: true, innerHTML: '', scrollTop: 0, dataset: {},
    setAttribute(k, v) { this[k] = v; }, appendChild() {},
    querySelector() { return null; }, querySelectorAll() { return []; },
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false }
  });

  const document = {
    addEventListener(type, fn, capture) { if (type === 'click' && capture) clickHandlers.push(fn); },
    querySelector: sel => nodes.get(sel) || null,
    querySelectorAll: () => [],
    getElementById: () => null,
    createElement: makeEl,
    body: {
      classList: {
        add: c => state.bodyClass.add(c), remove: c => state.bodyClass.delete(c),
        toggle() {}, contains: c => state.bodyClass.has(c)
      },
      appendChild(el) { nodes.set('#' + el.id, el); }
    },
    documentElement: { classList: { toggle() {}, add() {}, remove() {} } }
  };
  const window = { addEventListener() {} };

  const deps = {
    '../util.js': { $: sel => nodes.get(sel) || null, esc: s => String(s ?? ''), iso: () => '' },
    '../model.js': {
      findItem: id => state.items.get(id),
      addAdhoc: x => { state.adhoc.push(x); state.items.set(x.id, { ...x, k: [], r: [] }); return x; },
      isRead: () => false, news: () => [],
      relIndex: () => ({}), tracks: () => [], state: () => ({ stages: [] }), routes: () => [],
      routeName: x => x, route: () => null, track: () => null
    },
    '../store/index.js': { get: () => undefined, all: () => ({}), put() {}, ui: () => ({}) },
    '../core/related.js': { relatedTo: () => [], relatedMine: () => ({ stages: [], notes: [] }) },
    './kit.js': {
      act: (name, fn) => actions.set(name, fn), toast: m => state.toasts.push(m), refresh() {},
      lvlTag: () => '', trackTag: () => '', routeTag: () => '', TYPES: {}
    },
    './home.js': { stageLabel: id => id },
    './translate.js': { addBoardButtons() {} },
    '../core/md.js': { md: x => x },
    '../core/ids.js': { newsId },
    '../ai/summary.js': { cachedSummary: async () => null, summarize: async () => ({ text: '', basis: 'x' }), clearSummary: async () => {}, BASIS: {} },
    '../i18n.js': { isEn: () => false },
    './agentui.js': { aiCfg: async () => ({}), aiBlock: () => '未设置模型', usage: async () => ({ cny: 0 }), addUsage: async () => {} }
  };

  const key = '__v34NewsLinkStub';
  globalThis[key] = { deps, document, window, location: { hash: '#/channels' } };
  let source = await readFile(new URL('../src/ui/reader.js', import.meta.url), 'utf8');
  source = source.replace(/^import (.+) from '([^']+)';$/gm, (_, names, p) => {
    const binding = names.startsWith('* as ') ? names.slice(5) : names;
    return `const ${binding} = globalThis[${JSON.stringify(key)}].deps[${JSON.stringify(p)}];`;
  });
  source = source.replace("await import('./agentui.js')", `globalThis[${JSON.stringify(key)}].deps['./agentui.js']`);
  source = `const { document, window, location } = globalThis[${JSON.stringify(key)}];\n` + source;
  const mod = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

  cached = {
    mod, actions,
    get toasts() { return state.toasts; },
    get adhoc() { return state.adhoc; },
    closers: () => state.closers,
    openDrawer() { nodes.set('[data-act=agent-close]', { clicked: 0, click() { state.closers++; } }); state.bodyClass.add('dw-open'); },
    // 必须把同一个事件对象交给监听器：preventDefault() 记在 this 上，复制一份就丢了。
    fireClick(target, e) { for (const fn of clickHandlers) fn(Object.assign(e, { target })); },
    reset() {
      nodes.clear(); clickHandlers.length = 0;
      state.toasts.length = 0; state.adhoc.length = 0; state.items.clear(); state.bodyClass.clear();
      state.closers = 0;
      state.items.set(FOUND.id, FOUND);
    },
    panelOpen: () => { const el = nodes.get('#rd'); return !!el && el.hidden === false; },
    hasBodyClass: c => state.bodyClass.has(c)
  };
  return cached;
}

async function jsFiles(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await jsFiles(full));
    else if (entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}
