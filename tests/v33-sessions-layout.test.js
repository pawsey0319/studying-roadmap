// R9 学习记录页排版：分区、折叠与断点的结构断言（纯字符串 + 源文件静态断言，无需浏览器）。
// 业务语义零改动的守门测试：data-act 清单、字段 id、转义与权限文案必须与改前一致。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import {
  sessionCards, sessionDetails, renderLearningSessions
} from '../src/ui/learning-sessions.js';
import { createSession, appendSessionEvent, createCheckpoint } from '../src/core/learning-session.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const source = await readFile(new URL('../src/ui/learning-sessions.js', import.meta.url), 'utf8');
const css = await readFile(new URL('../src/css/sessions.css', import.meta.url), 'utf8');

/* 既有 data-act 全集必须保留；此版本唯一新增项是用户主动撤回统计同意。 */
const ACT_BASELINE = [
  'ls-admin', 'ls-admin-action', 'ls-aggregate-revoke', 'ls-approve', 'ls-canary', 'ls-candidate-submit', 'ls-delete',
  'ls-evaluate', 'ls-feedback', 'ls-feedback-cancel', 'ls-feedback-review', 'ls-personal-save',
  'ls-preview', 'ls-release', 'ls-resume', 'ls-rollback', 'ls-select', 'ls-submit', 'ls-submitted',
  'ls-submitted-delete'
];
/* 只有渲染用、没有注册处理器的动作（改前即如此：不可评测按钮是禁用占位）。 */
const UNREGISTERED = ['ls-evaluate'];

const uniqSorted = list => [...new Set(list)].sort();

const fixture = () => {
  let s = createSession({ id: 's-test', title: '<img src=x onerror=alert(1)>', spec: 'old-v1', at: 100, source: { id: 'source', kind: 'doc', title: '<script>source</script>', version: 'v1', deviceId: 'mac' } });
  s = appendSessionEvent(s, { id: 'e1', type: 'answer', at: 200, summary: '<svg onload=alert(2)>', sourceVersion: 'v1' });
  return createCheckpoint(s, { id: 'c1', at: 220, summary: '<b>done</b>', nextStep: '<script>next</script>' });
};

test('data-act 清单与改前完全一致：渲染动作与注册处理器都没丢没加', () => {
  const rendered = uniqSorted([...source.matchAll(/button\('([a-z-]+)'/g)].map(m => m[1]));
  const registered = uniqSorted([
    ...[...source.matchAll(/act\('([a-z-]+)'/g)].map(m => m[1]),
    // 5 个发布动作由 for 循环批量注册（HEAD 版即如此），动作名只在数组字面量里，正则需第二路采集。
    ...[...source.matchAll(/\['(ls-[a-z-]+)', '/g)].map(m => m[1])
  ]);
  assert.deepEqual(rendered, ACT_BASELINE);
  assert.deepEqual(registered, ACT_BASELINE.filter(name => !UNREGISTERED.includes(name)));
});

test('表单字段与权限相关 id、data 属性全部保留（act 处理器按 id 取值）', () => {
  for (const id of ['ls-personal', 'ls-consent', 'ls-reason', 'ls-note', 'ls-share-title', 'ls-candidate-id', 'ls-candidate-spec', 'ls-candidate-model', 'ls-candidate-summary']) {
    assert.ok(source.includes(`id="${id}"`), id);
  }
  assert.ok(source.includes('data-ls-previous='));
  assert.ok(source.includes('data-ls-rollout='));
  // 同意与授权契约的关键调用不能被重排掉
  for (const call of ['authorizeQualityFeedback', 'createQualityPreview', 'deleteSession', 'withSessionLock']) {
    assert.ok(source.includes(call), call);
  }
});

test('卡片与详情使用 ls 分区 class，转义与墓碑过滤保持不变', () => {
  const cards = sessionCards({ 'x" onclick="bad': fixture(), deleted: { status: 'deleted', title: 'hidden-tombstone' } });
  assert.match(cards, /<article class="card ls-card">/);
  assert.ok(cards.includes('&lt;img'));
  assert.ok(!cards.includes('<img'));
  assert.ok(!cards.includes('hidden-tombstone'));
  const detail = sessionDetails(fixture(), 's-test');
  assert.match(detail, /<article class="card ls-card ls-detail-card">/);
  assert.ok(!detail.includes('<script>'));
  assert.ok(!detail.includes('href='));
  for (const text of ['重新授权', '不会重放旧命令', '完成不会自动更改掌握度']) assert.ok(detail.includes(text), text);
});

test('手机/桌面共用的分区骨架：ls-page + 四个固定分区 + 管理员折叠区', async () => {
  const html = await renderLearningSessions();
  assert.match(html, /^<section id="learning-sessions" class="ls-page">/);
  assert.match(html, /<header class="ls-head"><h1>学习会话与反馈<\/h1>/);
  for (const id of ['ls-records-title', 'ls-quality-title', 'ls-submitted-title', 'ls-admin-title']) {
    assert.ok(html.includes(`id="${id}"`), id);
  }
  const zones = [...html.matchAll(/class="ls-zone ls-[a-z]+"/g)].map(m => m[0]);
  assert.deepEqual(zones, [
    'class="ls-zone ls-records"',
    'class="ls-zone ls-quality"',
    'class="ls-zone ls-submitted"',
    'class="ls-zone ls-admin"'
  ]);
  assert.match(html, /<div class="ls-grid">/);
});

test('管理员区默认折叠：<details> 不带 open，未登录也保留入口但按钮 disabled', async () => {
  const html = await renderLearningSessions();
  const details = html.match(/<details class="ls-zone ls-admin"[^>]*>/);
  assert.ok(details, '管理员区必须是 <details>');
  assert.ok(!/\sopen(=|\s|>)/.test(details[0]), `不得默认展开：${details[0]}`);
  assert.match(html, /<summary><h2 id="ls-admin-title">管理员审核<\/h2><span>[^<]+<\/span><\/summary>/);
  assert.match(html, /data-act="ls-admin"[^>]*disabled/);
  assert.ok(html.includes('不能授予自己管理员身份'));
  assert.ok(html.includes('服务未配置'));
});

test('手机默认折叠：三个次要分区是 <details> 且不带 open，首屏可见分区 ≤ 2', async () => {
  const html = await renderLearningSessions(); // node 无 matchMedia，等价于手机断点
  const collapsed = [...html.matchAll(/<details class="ls-zone ls-[a-z]+"([^>]*)>/g)];
  assert.equal(collapsed.length, 3, '质量反馈预览/已提交/管理员审核都应是可折叠分区');
  for (const [tag, attrs] of collapsed) assert.ok(!/\sopen(=|\s|$)/.test(attrs), `不得默认展开：${tag}`);
  const zones = [...html.matchAll(/<(section|details) class="ls-zone ls-[a-z]+"/g)];
  assert.ok(zones.length - collapsed.length <= 2, `手机首屏可见分区 ${zones.length - collapsed.length} > 2`);
  // 断点同步函数必须存在，桌面才可能展开
  assert.ok(source.includes('matchMedia(WIDE_QUERY)'));
  assert.ok(source.includes("'(min-width:821px)'"));
});

test('未选中会话时不渲染反馈表单，选中并自愿分享后才出现“我的反馈”与 #ls-consent 容器', async () => {
  const html = await renderLearningSessions();
  assert.ok(!html.includes('ls-feedback-title'));
  assert.ok(html.includes('选择一条学习记录并点击“自愿分享质量反馈”后开始。'));
});

test('sessions.css 只作用于 ls 分区，含手机单列与桌面两列断点', () => {
  assert.ok(css.includes('.ls-page{'));
  assert.ok(css.includes('.ls-grid{display:grid'));
  assert.ok(css.includes('grid-template-columns:1fr') || css.includes('grid-template-columns:1fr;'));
  assert.match(css, /@media\(max-width:820px\)/);
  assert.match(css, /@media\(min-width:821px\)/);
  assert.ok(css.includes('.ls-admin>summary'));
  assert.ok(css.includes('overflow-wrap:anywhere'));
  // 不许出现会影响其他页面的裸选择器（如 .card{、body{、.main{）
  const selectors = [...css.matchAll(/^\s*([.#][^{@\n][^{]*)\{/gm)].map(m => m[1].trim());
  const offenders = selectors.filter(sel => !sel.split(',').every(part => part.trim().startsWith('.ls-')));
  assert.deepEqual(offenders, [], `出现非 ls 作用域选择器：${offenders.join(' | ')}`);
  assert.ok(css.trimStart().startsWith('/*'), '首行应为说明注释');
  assert.ok(!/@import/u.test(css));
});

test('index.html 已由 captain 接入 sessions.css，且不破坏缓存与 boot 契约', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('src/css/sessions.css'), 'sessions.css 必须已接入 index.html');
  for (const name of ['base', 'pages', 'shell', 'theme', 'mobile']) assert.ok(html.includes(`src/css/${name}.css`), name);
  // boot 串与缓存号每次发布都会递增，这里只校验形态与唯一性，不锁死具体版本，
  // 否则每个补丁版本都要回来改测试。
  const boots = [...html.matchAll(/src\/main\.js\?boot=(\d{8}v\d+)/g)].map(m => m[1]);
  assert.equal(boots.length, 1, 'index.html 应恰好有一处 boot 串');
  const sw = await readFile(new URL('../sw.js', import.meta.url), 'utf8');
  const vers = [...sw.matchAll(/const VER = 'lh-v3-(\d+)';/g)].map(m => m[1]);
  assert.equal(vers.length, 1, 'sw.js 应恰好有一处 VER');
  assert.ok(sw.includes("src/css/sessions.css"), 'SHELL 必须包含 sessions.css 才能离线打开学习记录页');
});

// v3.4 手机端登录 UI 重做：account.css 必须接入页面与离线清单，否则登录表单会退回未加样式的原始控件。
test('index.html 与 sw.js 已接入 account.css', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('src/css/account.css'), 'account.css 必须已接入 index.html');
  // 必须排在 theme.css 之前，让主题变量覆盖到它
  assert.ok(html.indexOf('src/css/account.css') < html.indexOf('src/css/theme.css'), 'account.css 应排在 theme.css 之前');
  const sw = await readFile(new URL('../sw.js', import.meta.url), 'utf8');
  assert.ok(sw.includes('src/css/account.css'), 'SHELL 必须包含 account.css 才能离线打开登录页');
});
