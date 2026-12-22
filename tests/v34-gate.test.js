// R10 登录门禁：未登录时任何路由只渲染登录页。
//
// 这一组用例分两层：
//   纯函数层   —— gateDecision 零自由变量，直接从 main.js 文本抠出来跑，不需要 DOM 桩。
//   静态源码层 —— 门禁的位置、早退分支、导航清空、浮层收拾、引导弹窗遮挡、零订阅，
//                 都是“一旦有人挪动就会静默失效”的结构约定，只能对着源码断言。
// 注意：这一组**不**断言任何“能看到登录页”的视觉结果，那是浏览器实机的事（见报告）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = rel => readFileSync(new URL(rel, import.meta.url), 'utf8');
const main = read('../src/main.js');
const base = read('../src/css/base.css');
const home = read('../src/ui/home.js');
const cloudSrc = read('../src/store/cloud.js');

// 从 main.js 原文里取出 gateDecision，在测试进程里求值。
// 用切片而不是正则替换整段：函数体里有多层花括号，贪婪匹配会吃进后面的 render()。
const GATE_START = 'export function gateDecision({ page, available, signedIn }) {';
const start = main.indexOf(GATE_START);
const end = main.indexOf('\n}\n', start);
assert.ok(start > -1 && end > start, 'main.js 里找不到 gateDecision 的完整定义');
const gateSource = main.slice(start + 'export '.length, end + 3);
// eslint-disable-next-line no-new-func
const gateDecision = new Function(`${gateSource}; return gateDecision;`)();

test('G1 gateDecision 可从 main.js 原文抽出并求值', () => {
  assert.equal(typeof gateDecision, 'function');
  assert.match(gateSource, /if \(!available\) return 'offline';/);
  assert.match(gateSource, /if \(signedIn\) return 'pass';/);
  assert.match(gateSource, /return page === 'legal' \? 'pass' : 'login';/);
});

test('G2 没接云端一律 offline（放行本地，不锁死自建站点）', () => {
  assert.equal(gateDecision({ page: 'home', available: false, signedIn: false }), 'offline');
  assert.equal(gateDecision({ page: 'settings', available: false, signedIn: false }), 'offline');
  assert.equal(gateDecision({ page: 'legal', available: false, signedIn: false }), 'offline');
});

test('G3 没接云端时即使 signedIn 为真也仍是 offline（优先级最高）', () => {
  // 现实里不可能出现（signedIn 依赖 B），但优先级顺序必须可证：先判 available 再判 signedIn。
  assert.equal(gateDecision({ page: 'home', available: false, signedIn: true }), 'offline');
});

test('G4 已登录四个代表性路由全部放行', () => {
  for (const page of ['home', 'me', 'settings', 'public']) {
    assert.equal(gateDecision({ page, available: true, signedIn: true }), 'pass', page);
  }
});

test('G5 未登录四个代表性路由全部只给登录页', () => {
  for (const page of ['home', 'me', 'settings', 'public']) {
    assert.equal(gateDecision({ page, available: true, signedIn: false }), 'login', page);
  }
});

test('G6 未登录时条款页放行，且判定只看 page 不看 seg[1]', () => {
  assert.equal(gateDecision({ page: 'legal', available: true, signedIn: false }), 'pass');
  // 只认第一段：'terms' / 'privacy' 是 seg[1]，不该影响判定。
  assert.notEqual(gateDecision({ page: 'terms', available: true, signedIn: false }), 'pass');
  assert.notEqual(gateDecision({ page: 'privacy', available: true, signedIn: false }), 'pass');
});

test('G7 门禁先于任何内容写入 #view', () => {
  const gateAt = main.indexOf('const gate = gateDecision({');
  assert.ok(gateAt > -1, 'render() 里没有调用 gateDecision');
  assert.ok(gateAt < main.indexOf("$('#view').innerHTML = html;"), '门禁必须早于 #view 写入');
  assert.ok(gateAt < main.indexOf("$('#side').innerHTML = ''"), '门禁必须早于导航渲染');
});

test('G8 门禁先于私有页面渲染器（不白跑 renderSettings / renderMe）', () => {
  const gateAt = main.indexOf('const gate = gateDecision({');
  assert.ok(gateAt < main.indexOf('html = renderHome();'), '门禁必须早于 renderHome');
  assert.ok(gateAt < main.indexOf('await renderSettings()'), '门禁必须早于 renderSettings');
  assert.ok(gateAt < main.indexOf('renderMe()'), '门禁必须早于 renderMe');
});

test('G9 登录门禁不重定向，只允许已知旧页面跳转', () => {
  assert.match(main, /if \(gate === 'login'\) \{ renderGate\(\); return; \}/);
  // 不改写 hash、不重定向：登录后原路由天然还在，不需要任何“回到首页”的代码。
  assert.equal((main.match(/location\.replace\(/g) || []).length, 2);
  assert.match(main, /if \(\/\^#.*\.test\(hash\)\) \{ location\.replace\('admin\.html#feedback'\); return; \}/);
  assert.match(main, /page === 'tree'\) \{ location\.replace\('#\/t\//);
  assert.doesNotMatch(main, /location\.assign\(/);
  assert.doesNotMatch(main, /location\.href\s*=/);
});

test('G10 renderGate 清空三个导航容器', () => {
  const fn = main.slice(main.indexOf('function renderGate()'), main.indexOf('\n}\n', main.indexOf('function renderGate()')));
  for (const id of ['#side', '#mtop', '#mnav']) {
    assert.ok(fn.includes(`$('${id}').innerHTML = ''`), `renderGate 应清空 ${id}`);
  }
});

test('G11 renderGate 先收起四类浮层', () => {
  const fn = main.slice(main.indexOf('function renderGate()'), main.indexOf('\n}\n', main.indexOf('function renderGate()')));
  assert.match(fn, /classList\.contains\('dw-open'\)[\s\S]*?closeAgent\(\)/);
  assert.ok(fn.includes(`[data-act="rd-close"]`), '应收起阅读面板');
  assert.ok(fn.includes(`[data-act="qn-close"]`), '应收起随手记');
  assert.ok(fn.includes("#obDlg[open]"), '应关掉开局弹窗');
});

test('G12 登录页复用 home.js 的账号卡，不另写一套登录表单', () => {
  assert.match(main, /import \{ renderHome, homeAccountHtml \} from '\.\/ui\/home\.js';/);
  const fn = main.slice(main.indexOf('function renderGate()'), main.indexOf('\n}\n', main.indexOf('function renderGate()')));
  assert.ok(fn.includes('${homeAccountHtml()}'), 'renderGate 应嵌 homeAccountHtml()');
  assert.match(fn, /data-gate-page="login"/);
});

test('G13 引导弹窗被门禁挡住', () => {
  assert.match(main, /document\.body\.dataset\.gate !== 'login' && !store\.get\('meta', 'onboarded'\)/);
});

test('G14 零 auth 订阅（硬要求：避免并发 async render 乱序写 innerHTML）', () => {
  assert.doesNotMatch(main, /cloud\.onAuth/);
  assert.doesNotMatch(main, /cloud\.onStatus\(\s*render/);
  // 全局只保留 setSyncStatus 那一处订阅。
  assert.equal((main.match(/cloud\.onStatus\(/g) || []).length, 1);
});

test('G15 门禁 CSS 落位 base.css', () => {
  for (const sel of [
    'body[data-gate=login] .side',
    'body[data-gate=login] .mnav',
    'body[data-gate=login] .fab',
    'body[data-gate=login] .app{grid-template-columns:minmax(0,1fr)}'
  ]) assert.ok(base.includes(sel), `base.css 缺 ${sel}`);
});

test('G16 home.js 未被门禁污染（账号卡保持纯渲染）', () => {
  assert.doesNotMatch(home, /gateDecision|data-gate/);
});

test('G17 cloud.js 未被门禁污染', () => {
  assert.doesNotMatch(cloudSrc, /gateDecision|renderGate/);
});

test('G18 offline 说明条带 data-gate-note（R20-A：仅非首页），且 pass 时摘掉 data-gate', () => {
  assert.match(main, /dataset\.gate = 'offline'/);
  assert.ok(main.includes('data-gate-note="offline"'), '说明条需要 data-gate-note 才能被 CSS 命中');
  // R20-A：首页不再出现任何云同步说明条；说明条只对其他页面拼接，其他页行为不变。
  assert.match(main, /if \(page !== 'home'\) html = `<p class="note" data-gate-note="offline">/, 'offline 说明条必须跳过首页');
  // 'pass' 分支必须删掉标记，否则从登录页/offline 回来后 CSS 继续按门禁态排版。
  assert.match(main, /else if \(document\.body\.dataset\.gate\) \{[\s\S]*?delete document\.body\.dataset\.gate;/);
});

test('G19 R20-A 首页移除账号卡后，登录门禁仍渲染原登录表单', () => {
  assert.match(home, /export function homeAccountHtml/, '账号卡实现保留，供门禁复用');
  assert.match(main, /homeAccountHtml\(\)/, '登录门禁仍调用原账号卡');
  assert.match(main, /if \(!available\) return 'offline';/, '未接云仍放行学习（不锁死）');
  const homeRender = home.slice(home.indexOf('export function renderHome()'));
  assert.doesNotMatch(homeRender.slice(0, homeRender.indexOf('\n}')), /homeAccountHtml\(\)/, '首页 renderHome 不再拼接账号卡');
});

test('G20 R20-A 桌面侧栏的同步状态只在非首页渲染', () => {
  assert.match(main, /const syncStatus = page === 'home' \? '' : '<p[^>]+id="syncState"/);
  assert.match(main, /设置<\/a>\$\{syncStatus\}<\/div>/);
});
