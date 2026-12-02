// R6：资讯标题只开站内阅读面板，只有面板里的“读原文”才跳外链。
// 纯函数决定“点击该做什么”，DOM 桩驱动真实 action，静态断言守住三处渲染字符串。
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

/* ---------- 1. 纯函数：点击决策 ---------- */
test('R6 标题点击：条目在库里、普通左键 → 打开面板', async () => {
  const { readerClickDecision } = (await load()).mod;
  assert.equal(readerClickDecision({ found: true }), 'panel');
  assert.equal(readerClickDecision({ found: true, modified: false, button: 0 }), 'panel');
});

test('R6 标题点击：条目不在库里、普通左键 → 阻止跳转并提示', async () => {
  const { readerClickDecision } = (await load()).mod;
  assert.equal(readerClickDecision({ found: false }), 'blocked-missing');
});

test('R6 标题点击：Ctrl/⌘/Shift/中键 → 交给浏览器', async () => {
  const { readerClickDecision } = (await load()).mod;
  assert.equal(readerClickDecision({ found: true, modified: true }), 'native');
  assert.equal(readerClickDecision({ found: false, modified: true }), 'native');
  assert.equal(readerClickDecision({ found: true, button: 1 }), 'native');
  assert.equal(readerClickDecision({ found: false, button: 1 }), 'native');
});

test('R6 临时链接：已在库/不在库分别打开面板与降级提示', async () => {
  const { readerLinkDecision } = (await load()).mod;
  assert.equal(readerLinkDecision({ found: true }), 'panel');
  assert.equal(readerLinkDecision({ found: false }), 'blocked-missing');
  assert.equal(readerLinkDecision({ found: true, modified: true }), 'native');
  assert.equal(readerLinkDecision({ found: true, button: 1 }), 'native');
  assert.equal(readerLinkDecision({ found: false, modified: true }), 'native');
});

/* ---------- 2. 真实 action：必须有/没有 preventDefault ---------- */
test('R6 action：条目缺失时普通左键仍阻止外跳并给出提示', async () => {
  const h = await load();
  h.reset();
  const e = click();
  h.actions.get('rd-open')(anchor('nmissing'), e);
  assert.equal(e.defaultPrevented, true, '缺失条目必须 preventDefault，不能裸跳原文');
  assert.equal(h.toasts.at(-1), h.mod.RD_MISSING);
  assert.equal(h.toasts.at(-1), '这条资讯暂时找不到，已阻止跳转；请刷新资讯后重试。');
});

test('R6 action：条目存在时普通左键打开面板且阻止导航', async () => {
  const h = await load();
  h.reset();
  const e = click();
  h.actions.get('rd-open')(anchor('nfound'), e);
  assert.equal(e.defaultPrevented, true);
  assert.equal(h.panelOpen(), true, '阅读面板应当打开');
  assert.equal(h.hasBodyClass('rd-open'), true);
});

test('R6 action：Ctrl/⌘/Shift/中键点标题不拦截浏览器默认行为', async () => {
  const h = await load();
  for (const mod of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { button: 1 }]) {
    h.reset();
    const e = click(mod);
    h.actions.get('rd-open')(anchor('nfound'), e);
    assert.equal(e.defaultPrevented, false, `修饰键 ${JSON.stringify(mod)} 不应 preventDefault`);
    assert.equal(h.panelOpen(), false, '修饰键点击不应打开面板');
  }
});

test('R6 action：临时链接先登记再开面板，取消外跳', async () => {
  const h = await load();
  h.reset();
  const el = adhocAnchor('https://example.com/live', '实时快讯一条', '某快讯');
  const e = click();
  h.actions.get('rd-link')(el, e);
  assert.equal(e.defaultPrevented, true);
  assert.equal(h.adhoc.length, 1, '不在库里的链接要临时登记');
  assert.equal(h.adhoc[0].u, 'https://example.com/live');
  assert.equal(h.adhoc[0].t, '实时快讯一条');
  assert.equal(h.adhoc[0].src, '某快讯');
  assert.equal(h.panelOpen(), true);
});

test('R6 action：临时链接登记后仍找不到时提示而不是静默外跳', async () => {
  const h = await load();
  h.reset({ keepAdhoc: false });
  const e = click();
  h.actions.get('rd-link')(adhocAnchor('https://example.com/live2', '快讯二', ''), e);
  assert.equal(e.defaultPrevented, true, '登记后仍找不到也必须阻止外跳');
  assert.equal(h.toasts.at(-1), h.mod.RD_MISSING);
  assert.equal(h.panelOpen(), false);
});

test('R6 action：临时链接的修饰键/中键点击保持浏览器默认', async () => {
  const h = await load();
  for (const mod of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { button: 1 }]) {
    h.reset();
    const e = click(mod);
    h.actions.get('rd-link')(adhocAnchor('https://example.com/live3', '快讯三', ''), e);
    assert.equal(e.defaultPrevented, false);
    assert.equal(h.adhoc.length, 0, '修饰键点击不应登记临时条目');
  }
});

test('R6 action：rd-go（站内“接着读”按钮）只在面板内跳，不离站', async () => {
  const h = await load();
  h.reset();
  const e = click();
  h.actions.get('rd-go')(anchor('nfound'), e);
  assert.equal(h.panelOpen(), true);
  assert.equal(h.hasBodyClass('rd-open'), true);
});

/* ---------- 3. 捕获兜底器只认 rd-open ---------- */
test('R6 捕获拦截器只匹配 a[data-act="rd-open"]，不碰 rd-link / rd-source', async () => {
  const source = await read('src/ui/reader.js');
  const block = source.match(/document\.addEventListener\('click',[\s\S]*?\}, true\);/);
  assert.ok(block, '应存在捕获阶段的兜底拦截器');
  assert.match(block[0], /a\[data-act="rd-open"\]/);
  assert.doesNotMatch(block[0], /rd-link/, 'rd-link 由自己的 action 负责，不进兜底器');
  assert.doesNotMatch(block[0], /rd-source/, '读原文按钮不能被拦截');
});

test('R6 读原文按钮带 data-act="rd-source"，保留 href/target/rel', async () => {
  const source = await read('src/ui/reader.js');
  const link = source.match(/<a class="btn pri"[^>]*>读原文[^<]*<\/a>/);
  assert.ok(link, '阅读面板应有读原文按钮');
  assert.match(link[0], /data-act="rd-source"/);
  assert.match(link[0], /target="_blank"/);
  assert.match(link[0], /rel="noopener"/);
  assert.match(link[0], /href="\$\{esc\(x\.u\)\}"/);
});

/* ---------- 4. 渲染字符串：标题是 rd-open，绝不 rd-source ---------- */
test('R6 资讯标题用 rd-open 且带 id（kit.js 与 pages.js 前沿路线）', async () => {
  const kit = await read('src/ui/kit.js');
  const title = kit.match(/<div class="tt"><a [^>]*>[^<]*<\/a><\/div>/);
  assert.ok(title, 'kit.js 的 newsRow 应有标题链接');
  assert.match(title[0], /data-act="rd-open"/);
  assert.match(title[0], /data-id="\$\{n\.id\}"/);
  assert.match(title[0], /target="_blank"/);
  assert.match(title[0], /rel="noopener"/);
  assert.doesNotMatch(title[0], /rd-source/, '标题绝不能用读原文的动作');

  const pages = await read('src/ui/pages.js');
  const tline = pages.match(/<a href="\$\{esc\(n\.u\)\}"[^>]*data-act="rd-open"[^>]*>/);
  assert.ok(tline, 'pages.js 前沿路线标题应是 rd-open');
  assert.match(tline[0], /data-id="\$\{n\.id\}"/);
  assert.doesNotMatch(tline[0], /rd-source/);
});

test('R6 稍后读条目一律 rd-link，并带 data-t / data-src', async () => {
  const pages = await read('src/ui/pages.js');
  const later = pages.match(/data-act="rd-link"[^>]*>/);
  assert.ok(later, '稍后读应为 rd-link');
  assert.match(later[0], /data-t="\$\{esc\(x\.t\)\}"/);
  assert.match(later[0], /data-src="\$\{esc\(x\.src \|\| ''\)\}"/);
  assert.doesNotMatch(pages, /M\.findItem\(id\) \?/, '不允许保留 M.findItem(id) ? ... : ... 条件分支');
  assert.doesNotMatch(pages, /'rd-open'\s*:\s*'read'/, '不允许 rd-open/read 三元');
});

test('R6 全仓库没有 <a ... data-act="read">', async () => {
  const offenders = [];
  for (const file of await jsFiles(SRC)) {
    const text = await readFile(file, 'utf8');
    if (/<a\b[^>]*data-act=["']read["']/.test(text)) offenders.push(path.relative(ROOT, file));
  }
  assert.deepEqual(offenders, [], '链接上不允许出现 data-act="read"');
});

test('R6 资讯标题的 action 不会直接开窗或改地址', async () => {
  const source = await read('src/ui/reader.js');
  assert.doesNotMatch(source, /window\.open\(/, 'reader.js 不应主动开新窗口');
  assert.doesNotMatch(source, /location\.href\s*=/, 'reader.js 不应直接改地址');
  assert.match(source, /console\.warn\('\[reader\] missing item', id\)/, '缺失条目要留 warning 便于排查');
});

/* ---------- 测试脚手架：替换 reader.js 的依赖，驱动真实 action ---------- */
let cached = null;

function click(mod = {}) {
  return { metaKey: false, ctrlKey: false, shiftKey: false, button: 0, defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true; }, ...mod };
}

function anchor(id) {
  return { tagName: 'A', disabled: false, dataset: { act: 'rd-open', id }, getAttribute: () => 'https://example.com/a' };
}

function adhocAnchor(href, t = '', src = '') {
  return { tagName: 'A', disabled: false, dataset: { act: 'rd-link', t, src }, getAttribute: () => href };
}

async function load() {
  if (cached) return cached;
  const nodes = new Map();
  const actions = new Map();
  const state = { toasts: [], adhoc: [], items: new Map(), bodyClass: new Set(), keepAdhoc: true };

  const makeEl = () => ({
    id: '', className: '', hidden: true, innerHTML: '', scrollTop: 0, dataset: {},
    setAttribute(k, v) { this[k] = v; }, appendChild() {},
    querySelector() { return null; }, querySelectorAll() { return []; },
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false }
  });

  const document = {
    addEventListener() {},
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
      addAdhoc: x => { state.adhoc.push(x); if (state.keepAdhoc) state.items.set(x.id, { ...x, k: [], r: [] }); return x; },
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

  const key = '__v33NewsStub';
  globalThis[key] = { deps, document, window, location: { hash: '#/channels' } };
  let source = await readFile(new URL('../src/ui/reader.js', import.meta.url), 'utf8');
  source = source.replace(/^import (.+) from '([^']+)';$/gm, (_, names, p) => {
    const binding = names.startsWith('* as ') ? names.slice(5) : names;
    return `const ${binding} = globalThis[${JSON.stringify(key)}].deps[${JSON.stringify(p)}];`;
  });
  // startSummary 里的动态引入换成桩，避免真的把整个 agentui 拉进来
  source = source.replace("await import('./agentui.js')", `globalThis[${JSON.stringify(key)}].deps['./agentui.js']`);
  source = `const { document, window, location } = globalThis[${JSON.stringify(key)}];\n` + source;
  const mod = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

  cached = {
    mod, actions,
    get toasts() { return state.toasts; },
    get adhoc() { return state.adhoc; },
    reset({ keepAdhoc = true } = {}) {
      nodes.clear(); actions.size; // actions 常驻：action 在模块加载时一次性注册
      state.toasts.length = 0; state.adhoc.length = 0; state.items.clear(); state.bodyClass.clear();
      state.keepAdhoc = keepAdhoc; state.items.set(FOUND.id, FOUND);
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
