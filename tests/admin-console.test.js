import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { consoleSection, consoleMarkup, metricCounts } from '../src/ui/admin-console.js';
import { summarizeUsage, createFeedbackBrief, dailyBarWidth, feedbackBriefForOwner } from '../src/core/admin-dashboard.js';
import { setupFeedback, adminDashboardAvailable, adminUsageAvailable } from '../src/ai/feedback-client.js';

test('独立入口不加载学习外壳，旧书签和发布清单指向新页面', () => {
  const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  const admin = read('admin.html');
  assert.match(admin, /admin-console\.js/);
  assert.doesNotMatch(admin, /src\/main\.js|id="(?:side|mnav|dw|view)"|data-act="agent-open"/);
  assert.match(read('index.html'), /location\.replace\('admin\.html#feedback'\)/);
  assert.match(read('src/main.js'), /link\.href = 'admin\.html'/);
  assert.match(read('.github/workflows/pages.yml'), /cp -r index\.html admin\.html /);
  assert.match(read('app/build-web.sh'), /^cp -r .*\$R\/admin\.html .*\$R\/src .*www\/$/m);
});

test('总览展示真实计数，反馈与候选分别呈现，不复用学习导航', () => {
  const feedback = [{id:'queued', status:'submitted', payload:{material:{note:'<img src=x>', reason:'需检查'}}}, {id:'done', status:'reviewed'}];
  const candidates = [{id:'candidate-1', state:'candidate', summary:'只记录，不发布'}];
  assert.deepEqual(metricCounts(feedback, candidates), [1,1,1]);
  assert.equal(consoleSection('#candidates'), 'candidates');
  assert.equal(consoleSection('#constructor'), 'overview');
  for (const section of ['overview', 'feedback', 'candidates']) {
    const html = consoleMarkup(section, feedback, candidates);
    assert.match(html, new RegExp(`href="#${section}" aria-current="page"`));
    assert.doesNotMatch(html, /学习方向|工作台|学习 Agent|id="(?:side|mnav|dw)"/);
  }
  const inbox = consoleMarkup('feedback', feedback, candidates);
  assert.match(inbox, /&lt;img src=x&gt;/);
  assert.match(inbox, /data-console-action="review-feedback" data-id="queued"/);
  assert.doesNotMatch(inbox, /<img|candidate-1|review-feedback" data-id="done"/);
  const release = consoleMarkup('candidates', feedback, candidates);
  assert.match(release, /data-console-action="review-candidate" data-id="candidate-1"/);
  assert.match(release, /data-console-create/);
  assert.doesNotMatch(release, /data-console-action="(?:approve|release|canary)"|queued/);
});

test('运营面板含独立窗口并对未接入指标明确标注', () => {
  const html = consoleMarkup('overview', [], [], '', { activity: { enabled: false }, usage: { rows: [] } });
  for (const label of ['登录用户活跃', '平台 AI', '反馈审核', '候选进度', '反馈分析 Agent']) assert.match(html, new RegExp(label));
  const activity = consoleMarkup('activity', [], [], '', { activity: { enabled: false } });
  assert.match(activity, /未接入/);
  assert.match(activity, /不能重建每日登录/);
  const apiShape = consoleMarkup('overview', [], [], '', { activity: { enabled: true, rows: [{ day: '2026-12-21', active: 7 }, { day: '2026-12-22', active: 12 }] } });
  assert.match(apiShape, /<strong>12<\/strong>/);
});

test('平台用量只按日和功能聚合，并使用北京时间窗口及账面口径', () => {
  const { totals, byDay } = summarizeUsage([
    { day: '2026-12-22', feat: 'chat', calls: 2, tin: 5, tout: 7, cost_micro: 123456 },
    { day: '2026-12-22', feat: 'summary', calls: 1, tin: 2, tout: 3, cost_micro: 1000 },
    { day: '2099-01-01', feat: 'chat', calls: 99, tin: 0, tout: 0, cost_micro: 0 },
  ], 30, new Date('2026-12-21T16:00:00Z'));
  assert.deepEqual(totals, { calls: 3, input: 7, output: 10, costMicro: 124456 });
  assert.equal(byDay.length, 1);
  assert.equal(dailyBarWidth(0, 0), 0);
  assert.ok(dailyBarWidth(2, 2) <= 100);
  assert.match(consoleMarkup('usage', [], [], '', { usage: { rows: [] } }), /供应商账单/);
});

test('反馈分析拒绝无同意、撤回、隐私样本；无样本不造建议', () => {
  assert.equal(createFeedbackBrief({ up: 2, down: 1, aggregateConsent: false }), null);
  assert.equal(createFeedbackBrief({ up: 2, down: 1, aggregateConsent: true, withdrawn: true }), null);
  assert.equal(createFeedbackBrief({ up: 2, down: 1, aggregateConsent: true, private: true }), null);
  assert.equal(createFeedbackBrief({ up: 0, down: 0, aggregateConsent: true }), null);
  const brief = createFeedbackBrief({ up: 1, down: 1, aggregateConsent: true });
  assert.equal(brief.samples, 2);
  assert.match(brief.caveat, /不代表全站/);
  assert.match(consoleMarkup('insights', [], [], '', { dashboardEnabled: true, brief }), /真实样本 2 条/);
  assert.match(consoleMarkup('insights', [], [], '', { dashboardEnabled: true, brief }), /现在分析/);
  assert.match(consoleMarkup('insights', [], [], '', { brief }), /功能开关未启用/);
});

test('手动分析结果严格绑定登录账号代际，A 的摘要不会显示给 B', () => {
  const result = { owner: 'A/epoch-1', value: { samples: 2 } };
  assert.deepEqual(feedbackBriefForOwner(result, 'A/epoch-1'), { samples: 2 });
  assert.equal(feedbackBriefForOwner(result, 'B/epoch-1'), null);
  assert.equal(feedbackBriefForOwner(result, 'A/epoch-2'), null);
});

test('新后台统计与授权采集只有显式配置开关为 true 才可用', () => {
  setupFeedback({ backend: 'cloudbase', agentFeedbackEnabled: true });
  assert.equal(adminDashboardAvailable(), false);
  setupFeedback({ backend: 'cloudbase', agentFeedbackEnabled: true, adminDashboardV1: true });
  assert.equal(adminDashboardAvailable(), true);
  setupFeedback({ backend: 'cloudbase', agentFeedbackEnabled: true, adminDashboardV1: false });
  assert.equal(adminDashboardAvailable(), false);
});

test('独立启用现有平台账本不打开活跃或反馈采集，且仍要求管理员权限', () => {
  setupFeedback({ backend: 'cloudbase', agentFeedbackEnabled: true, adminUsageV1: true });
  assert.equal(adminUsageAvailable(), true);
  assert.equal(adminDashboardAvailable(), false);
  setupFeedback({ backend: 'cloudbase', agentFeedbackEnabled: true, adminDashboardV1: true });
  assert.equal(adminUsageAvailable(), false);
  setupFeedback({ backend: 'supabase', agentFeedbackEnabled: true, adminUsageV1: true });
  assert.equal(adminUsageAvailable(), false);
  const sql = readFileSync(new URL('../cloudbase/agent-feedback.sql', import.meta.url), 'utf8');
  const usage = sql.split('function public.agent_admin_usage(')[1].split('end $$;')[0];
  assert.match(usage, /require_admin\(\)[\s\S]+select usage_enabled[\s\S]+ADMIN_USAGE_DISABLED/);
  assert.doesNotMatch(usage, /user_id|require_dashboard/);
});

test('页面活跃只发送固定类别；主站必须在线、前台且已登录', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const client = readFileSync(new URL('../src/ai/feedback-client.js', import.meta.url), 'utf8');
  assert.match(main, /if \(activityPage && cloud\.signedIn\(\) && !document\.hidden && navigator\.onLine\) void recordActivePage\(activityPage\)/);
  assert.match(main, /home: 'home', t: 'learning', r: 'learning'/);
  assert.doesNotMatch(main, /recordActivePage\([^)]*location\.href/);
  assert.match(client, /rpc\('agent_activity_record', \{ p_page: String\(page \|\| 'other'\) \}\)/);
  assert.match(client, /dashboardEnabled && signedIn\(\)/);
});

test('独立统计同意默认关闭、可撤回且服务聚合不返回身份字段', () => {
  const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  const ui = read('src/ui/learning-sessions.js');
  const sql = read('cloudbase/agent-feedback.sql');
  assert.match(ui, /ls-aggregate-consent/);
  assert.match(ui, /aggregateConsent = document\.querySelector\('#ls-aggregate-consent'\)/);
  assert.match(ui, /ls-aggregate-revoke/);
  assert.match(sql, /aggregate_consent boolean not null default false/);
  assert.match(sql, /agent_feedback_revoke_aggregate/);
  assert.match(sql, /agent_admin_usage/);
  assert.match(sql, /agent_feedback_brief/);
  assert.match(sql, /Only new explicit aggregate consent is eligible/);
  assert.match(sql, /Never return IDs, owners, notes, excerpts or titles/);
  assert.match(sql, /payload#>>'\{material,rating\}' in \('up','down'\)/);
  assert.match(sql, /payload#>>'\{material,reason\}' in \('事实错误','忽略材料','引用错误','其他'\)/);
  assert.match(ui, /可选评分<select id="ls-rating"><option value="">不提供<\/option>/);
  assert.match(ui, /aggregateConsent && \(!state\.preview\.fields\.includes\('rating'\)/);
  assert.match(ui, /aggregateConsent && state\.preview\.material\?\.reason === '权限或隐私问题'/);
  assert.match(ui, /fields\.push\('rating'\)/);
  assert.match(ui, /aggregateEnabled \? '<label><input type="checkbox" id="ls-aggregate-consent"/);
});
