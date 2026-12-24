// Standalone entry. Reuse the site's authenticated transport, not its learning UI.
import * as cloud from '../store/cloud.js';
import * as api from '../ai/feedback-client.js';
import { createReleaseCandidate } from '../core/agent-release.js';
import { summarizeUsage, dailyBarWidth, feedbackBriefForOwner } from '../core/admin-dashboard.js';
import { esc } from '../util.js';

const sections = { overview: '运营总览', activity: '用户活跃', usage: '平台 AI 用量', feedback: '反馈审核', insights: '反馈分析 Agent', candidates: '候选版本' };
export const consoleSection = hash => Object.hasOwn(sections, hash.slice(1)) ? hash.slice(1) : 'overview';
const feedbackStatus = { submitted: '待审核', reviewed: '已审核', rejected: '已驳回' };
const candidateStatus = { candidate: '待审核', reviewed: '已审核', rejected: '已驳回', evaluated: '已评测', approved: '已批准', released: '已发布', canary: '灰度中', rolled_back: '已回滚' };
const labelFor = (labels, key) => Object.hasOwn(labels, key) ? labels[key] : '未知状态';
export function metricCounts(feedback, candidates) {
  return [feedback.filter(row => row?.status === 'submitted').length,
    feedback.filter(row => row?.status === 'reviewed').length, candidates.length];
}
const str = value => esc(String(value ?? ''));
const button = (name, label, id = '') => `<button class="console-button" type="button" data-console-action="${name}" data-id="${str(id)}">${label}</button>`;
const latestDau = activity => {
  if (Number.isFinite(Number(activity?.dau))) return Number(activity.dau);
  const rows = Array.isArray(activity?.rows) ? activity.rows : [];
  const value = rows.at(-1)?.active;
  return Number.isFinite(Number(value)) ? Number(value) : 0;
};
const back = '<a class="console-button" href="./">返回学习站</a>';
const heading = { overview: '运营指标分窗展示；每块标注来源与覆盖边界。', activity: '登录 UID 按北京时间每日去重；此版本未开启线上采集。', usage: '平台记账用量，不等同于成功请求或供应商账单。', feedback: '只显示用户主动提交并同意分享的内容。', insights: '只分析独立同意汇总且仍有效的结构化反馈；手动运行。', candidates: '创建与审核候选记录。此处不会发布模型。' };

function feedbackCard(row) {
  const po = row.payload ?? {}, data = po.material ?? {};
  const details = [['评价', data.rating === 'up' ? '有帮助' : data.rating === 'down' ? '没帮助' : null], ['回答节选', data.excerpt], ['用户提供的上下文', data.context], ['来源标题', Array.isArray(data.sourceTitles) ? data.sourceTitles.join('、') : null]];
  const date = typeof row.created_at === 'string' ? new Date(row.created_at) : null;
  return `<article class="console-card"><h2>${str(data.reason || '质量反馈')}</h2><span class="console-tag">${labelFor(feedbackStatus, row.status)}</span><p class="console-meta">${str(row.id)}${date && Number.isFinite(+date) ? ' · ' + str(date.toLocaleString('zh-CN')) : ''}</p>${data.note ? `<p>${str(data.note)}</p>` : ''}${details.some(([, value]) => value) ? `<details><summary>查看随附信息</summary><dl>${details.filter(([, value]) => value).map(([label, value]) => `<dt>${label}</dt><dd>${str(value)}</dd>`).join('')}</dl></details>` : ''}${row.status === 'submitted' ? button('review-feedback', '标记已审核', row.id) : ''}</article>`;
}

function candidateCard(row) {
  return `<article class="console-card"><h2>${str(row.id)}</h2><span class="console-tag">${labelFor(candidateStatus, row.state)}</span><p class="console-meta">规范 ${str(row.spec)} · 模型 ${str(row.modelRevision)}</p>${row.summary ? `<p>${str(row.summary)}</p>` : ''}${row.state === 'candidate' ? button('review-candidate', '标记已审核', row.id) : ''}</article>`;
}
const createForm = String.raw`<details class="console-card"><summary>新建候选记录</summary><form data-console-create><label>候选 ID<input name="id" required maxlength="100" pattern="[A-Za-z0-9_.:\-]+"></label><label>规范版本<input name="spec" required maxlength="100"></label><label>模型版本<input name="model" required maxlength="100"></label><label>变更摘要<textarea name="summary" maxlength="1000" rows="3"></textarea></label><button class="console-button console-primary" type="submit">提交待审核记录</button></form></details>`;

  const chart = rows => {
  const max = Math.max(0, ...rows.map(row => Number(row.calls) || 0));
  if (!rows.length) return '<p class="console-empty">当前窗口无可展示记录；未采集与零活动不作混同。</p>';
  return `<div class="console-chart" role="group" aria-label="每日平台 AI 记账调用数"><div class="console-bars">${rows.map(row => `<div class="console-bar-row"><time>${str(row.day)}</time><span class="console-bar-track"><i style="width:${dailyBarWidth(row.calls, max)}%"></i></span><b>${str(row.calls)}</b></div>`).join('')}</div></div>`;
};

function sectionMarkup(section, feedback, candidates, dashboard = {}) {
  let body;
  if (section === 'overview') {
    const counts = metricCounts(feedback, candidates);
    const usage = dashboard.usage ? summarizeUsage(dashboard.usage.rows ?? [], 30).totals : null;
    body = `<div class="console-grid"><a href="#activity" class="console-card"><h2>登录用户活跃</h2><strong>${dashboard.activity?.enabled ? str(latestDau(dashboard.activity)) : '未接入'}</strong><p>${dashboard.activity?.enabled ? '按北京时间每日账号 UID 去重；只展示汇总。' : '历史审计无可靠登录覆盖；新采集尚未获准启用。'}</p></a><a href="#usage" class="console-card"><h2>平台 AI · 近 30 天</h2><strong>${usage ? `${str(usage.calls)} 次记账` : '未启用'}</strong><p>${usage ? `${str(usage.input)} 输入 / ${str(usage.output)} 输出 token · ¥${(usage.costMicro / 1e6).toFixed(2)} 估算` : '新仪表接口未获准启用或不可用。'}</p><small>不含自带 Key 与本机模型；非供应商账单。</small></a><a href="#feedback" class="console-card"><h2>反馈审核</h2><strong>${counts[0]} 待审核 · ${counts[1]} 已审核</strong><p>人工审核与统计分析授权互相独立。</p></a><a href="#candidates" class="console-card"><h2>候选进度</h2><strong>${counts[2]} 条记录</strong><p>记录状态不代表评测通过或发布。</p></a><a href="#insights" class="console-card"><h2>反馈分析 Agent</h2><strong>${dashboard.brief?.samples ? `${str(dashboard.brief.samples)} 条可用样本` : '等待手动分析'}</strong><p>${dashboard.dashboardEnabled ? '手动规则化建议，不推断全站发生率。' : '功能开关未启用，不读取反馈做统计分析。'}</p></a></div>`;
  } else if (section === 'activity') {
    const activity = dashboard.activity;
    const rows = activity?.rows ?? [];
    const max = Math.max(0, ...rows.map(row => Number(row.active) || 0));
    const trend = rows.length ? `<div class="console-chart" role="group" aria-label="每日登录账号去重数"><div class="console-bars">${rows.map(row => `<div class="console-bar-row"><time>${str(row.day)}</time><span class="console-bar-track"><i style="width:${dailyBarWidth(row.active,max)}%"></i></span><b>${str(row.active)}</b></div>`).join('')}</div></div>` : '<p class="console-empty">没有可展示的已采集日期。未接入与零活跃不会混同。</p>';
    const labels = { home: '首页', learning: '学习内容', news: '资讯', sessions: '学习记录', settings: '设置', community: '社区', other: '其他' };
    const table = activity?.enabled ? `<details class="console-card"><summary>查看按日与预设页面类别汇总</summary><div class="console-table-wrap"><table><thead><tr><th>日期</th><th>去重活跃账号</th>${Object.keys(labels).map(key => `<th>${labels[key]}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr><td>${str(row.day)}</td><td>${str(row.active)}</td>${Object.keys(labels).map(key => `<td>${str(row.byPage?.[key] ?? 0)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>` : '';
    body = `<article class="console-card"><h2>登录账号每日活跃</h2><p>${activity?.enabled ? 'UID 在服务端按北京时间每日去重；只展示汇总。' : activity?.unavailable ? '统计接口不可用或后端尚未启用；不会当作零用户。' : '未接入：旧审计只能确认注册，不能重建每日登录；新采集还受独立开关控制。'}</p><p>有覆盖日期：${str(activity?.coverageStart ?? '尚无')}</p>${activity?.enabled ? trend : ''}</article>${table}`;
  } else if (section === 'usage') {
    const summary = summarizeUsage(dashboard.usage?.rows ?? [], 30);
    body = dashboard.usage ? `<div class="console-grid"><article class="console-card"><h2>近 30 天总览</h2><p>记账调用 ${str(summary.totals.calls)} 次</p><p>输入 ${str(summary.totals.input)} / 输出 ${str(summary.totals.output)} token</p><p>成本估算 ¥${(summary.totals.costMicro / 1e6).toFixed(2)}</p><small>日粒度 × 功能粒度；不返回 UID。不代表成功请求或供应商账单。</small></article><article class="console-card"><h2>每日调用趋势</h2>${chart(summary.byDay)}</article></div><details class="console-card"><summary>按日期与功能查看明细</summary><div class="console-table-wrap"><table><thead><tr><th>日期</th><th>功能</th><th>记账次数</th><th>输入 token</th><th>输出 token</th><th>成本估算</th></tr></thead><tbody>${summary.rows.map(r=>`<tr><td>${str(r.day)}</td><td>${str(r.feat)}</td><td>${str(r.calls)}</td><td>${str(r.tin)}</td><td>${str(r.tout)}</td><td>¥${((Number(r.cost_micro)||0)/1e6).toFixed(2)}</td></tr>`).join('') || '<tr><td colspan="6">此窗口无记录</td></tr>'}</tbody></table></div></details>` : '<article class="console-card"><h2>平台 AI 用量</h2><p>暂时无法读取平台账本，请稍后刷新。当前没有可核实的调用总数。</p></article>';
  } else if (section === 'feedback') {
    const rows = [...feedback].sort((a, b) => Number(b.status === 'submitted') - Number(a.status === 'submitted'));
    body = `<div class="console-items">${rows.map(feedbackCard).join('') || '<p class="console-empty">还没有提交的质量反馈。</p>'}</div>`;
  } else if (section === 'insights') {
    const brief = dashboard.brief;
    const categories = brief?.categories && typeof brief.categories === 'object' ? Object.entries(brief.categories).map(([name, counts]) => `<li>${str(name)}：正向 ${str(counts.up)} / 负向 ${str(counts.down)} / 样本 ${str(counts.samples)}</li>`).join('') : '';
    body = dashboard.dashboardEnabled ? `<article class="console-card"><h2>手动运行反馈分析</h2><p>只处理单独同意汇总、仍有效、未撤回、含结构化评分且非隐私类的反馈；旧质量收件箱不会自动作为分析授权。</p><p>规则化分析仅生成待人工核实的建议草稿，不调用外部模型，不改 PRD、代码或发布。</p>${button('run-feedback-brief', '现在分析')}</article>${brief ? `<article class="console-card"><h2>分析结果</h2><strong>真实样本 ${str(brief.samples)} 条</strong><ul>${categories}</ul><p>${str(brief.suggestion)}</p><p>${str(brief.caveat)}</p></article>` : '<p class="console-empty">尚无一次分析结果；或没有符合条件的授权样本。不会用演示数据补位。</p>'}` : '<article class="console-card"><h2>反馈分析 Agent</h2><p>功能开关未启用。现有人工收件箱不会被自动纳入分析；请先完成隐私说明、留存策略和后端迁移评审。</p></article>';
  } else {
    body = `<div class="console-items">${createForm}${candidates.map(candidateCard).join('') || '<p class="console-empty">还没有候选记录。</p>'}</div>`;
  }
  return body;
}

export function consoleMarkup(section, feedback, candidates, notice = '', dashboard = {}) {
  const nav = Object.entries(sections).map(([key, label]) => `<a href="#${key}"${key === section ? ' aria-current="page"' : ''}>${label}</a>`).join('');
  return `<div class="console-shell"><aside class="console-rail"><div class="console-brand">管理控制台<small>LEARNING HUB</small></div><nav aria-label="管理导航" class="console-nav">${nav}</nav><a class="exit" href="./">返回学习站</a></aside><section class="console-main" aria-labelledby="console-title"><header class="console-header"><div><div class="console-kicker">网站管理</div><h1 id="console-title" tabindex="-1">${sections[section]}</h1><p id="console-description">${heading[section]}</p></div>${button('refresh', '刷新数据')}</header><div role="status" id="console-notice">${str(notice)}</div><div id="console-content">${sectionMarkup(section, feedback, candidates, dashboard)}</div></section></div>`;
}

function start(root) {
  let setup, seq = 0, timer, busy = false, refreshing = false, snapshot, lastBrief = null;
  const gate = (message, retry = false, signIn = false) => {
    root.innerHTML = `<section class="console-gate"><h1>管理控制台</h1><p role="status">${str(message)}</p>${retry ? button('refresh', '重新验证') : ''} ${signIn ? '<a class="console-button console-primary" href="./#/?nostart=1">前往学习站登录</a>' : back}</section>`;
  };
  const clear = () => { ++seq; snapshot = null; busy = false; refreshing = false; clearTimeout(timer); };
  const suspend = () => { clear(); gate('后台内容已隐藏，恢复后将重新验证。', true); };
  const online = () => !document.hidden && navigator.onLine;
  const identity = () => JSON.stringify(cloud.accountBinding());
  const configured = () => setup ??= (async () => {
    const response = await fetch('config.json', { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error('CONFIG');
    const config = await response.json();
    cloud.setup(config); api.setupFeedback(config);
  })().catch(error => { setup = undefined; throw error; });
  const setNotice = message => {
    const node = root.querySelector('#console-notice');
    if (node) node.textContent = message;
  };
  function paint(notice = '', focus = false) {
    const section = consoleSection(location.hash);
    const { feedback, candidates, dashboard } = snapshot;
    const content = root.querySelector('#console-content');
    if (!content) root.innerHTML = consoleMarkup(section, feedback, candidates, notice, dashboard);
    else {
      for (const link of root.querySelectorAll('.console-nav a')) {
        if (link.hash === '#' + section) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
      }
      root.querySelector('#console-title').textContent = sections[section];
      root.querySelector('#console-description').textContent = heading[section];
      content.innerHTML = sectionMarkup(section, feedback, candidates, dashboard);
      setNotice(notice);
    }
    if (focus) root.querySelector('#console-title').focus({ preventScroll: true });
  }
  const deny = (message, signIn = false) => { clear(); gate(message, !signIn, signIn); };
  async function load(notice = '', { keep = false } = {}) {
    if (!online()) return suspend();
    if (refreshing) return;
    if (!keep || !snapshot) { clear(); gate('正在核对管理员权限…'); }
    else setNotice(notice || '正在更新数据…');
    refreshing = true;
    const request = seq;
    const samePage = () => request === seq && online();
    const refresh = root.querySelector('[data-console-action="refresh"]');
    if (refresh) refresh.disabled = true;
    try {
      await configured();
      if (!samePage()) return;
      if (!cloud.signedIn()) return deny('请先用已授权的账号登录，再打开管理控制台。', true);
      const owner = identity();
      if (snapshot && snapshot.owner !== owner) return suspend();
      const current = () => samePage() && owner === identity();
      const allowed = await api.canReviewFeedback();
      if (!samePage()) return;
      if (!current()) return suspend();
      if (!allowed) return deny('当前账号无权访问管理控制台。');
      const dashboardEnabled = api.adminDashboardAvailable();
      const [feed, versions, usageResult, activityResult] = await Promise.all([
        api.listAdminFeedback(), api.listReleaseCandidates(),
        api.adminUsageAvailable() ? api.listAdminUsage(30).then(value => ({ value }), error => ({ error })) : Promise.resolve({ error: true }),
        dashboardEnabled ? api.listAdminActivity(30).then(value => ({ value }), error => ({ error })) : Promise.resolve({ error: true })
      ]);
      if (!samePage()) return;
      if (!current()) return suspend();
      if (!Array.isArray(feed?.feedback) || !Array.isArray(versions?.candidates)) throw new Error('RESPONSE');
      const usage = Array.isArray(usageResult.value?.rows) ? usageResult.value : null;
      const activity = Array.isArray(activityResult.value?.rows)
        ? { enabled: Boolean(activityResult.value.coverageStart), coverageStart: activityResult.value.coverageStart, rows: activityResult.value.rows }
        : { enabled: false, unavailable: dashboardEnabled };
      const stillAllowed = await api.canReviewFeedback();
      if (!samePage()) return;
      if (!current()) return suspend();
      if (!stillAllowed) return deny('当前账号无权访问管理控制台。');
      snapshot = { owner, feedback: feed.feedback.filter(Boolean), candidates: versions.candidates.filter(Boolean), dashboard: { dashboardEnabled, usage, activity, brief: feedbackBriefForOwner(lastBrief, owner) } };
      paint(notice);
      const recheck = async () => {
        if (!samePage()) return;
        if (!current()) { suspend(); return; }
        const access = await api.canReviewFeedback().catch(() => false);
        if (!samePage()) return;
        if (!access || !current()) deny('管理权限暂不可用。请重新验证。', !cloud.signedIn());
        else timer = setTimeout(recheck, 30000);
      };
      clearTimeout(timer);
      timer = setTimeout(recheck, 30000);
    } catch {
      if (samePage()) deny('暂时无法连接或验证管理服务，请重试。', !cloud.signedIn());
    } finally {
      if (request === seq) refreshing = false;
      if (refresh?.isConnected) refresh.disabled = false;
    }
  }
  async function mutate(control, call) {
    if (!snapshot || busy || refreshing || !online() || !control?.isConnected) return;
    const ticket = seq, owner = snapshot.owner;
    if (owner !== identity()) return suspend();
    busy = true; control.disabled = true;
    let notice = '已更新。';
    try { await call(); }
    catch { notice = '操作未确认，请核对最新记录后再决定是否重试。'; }
    if (seq !== ticket) return;
    if (online() && identity() === owner) {
      await load(notice, { keep: true });
      if (seq === ticket) { busy = false; if (control.isConnected) control.disabled = false; }
    } else suspend();
  }
  root.addEventListener('click', event => {
    const control = event.target.closest('button[data-console-action]');
    if (!control) return;
    const { consoleAction, id } = control.dataset;
    if (consoleAction === 'refresh' && !busy) void load('', { keep: true });
    if (consoleAction === 'review-feedback') void mutate(control, () => api.reviewQualityFeedback(id, 'reviewed'));
    if (consoleAction === 'review-candidate') void mutate(control, () => api.advanceRelease(id, 'review', { at: Date.now() }));
    if (consoleAction === 'run-feedback-brief') void mutate(control, async () => {
      const result = await api.runFeedbackBrief();
      if (!snapshot || snapshot.owner !== identity()) throw new Error('AUTH_CHANGED');
      lastBrief = { owner: snapshot.owner, value: result?.brief ?? null };
    });
  });
  root.addEventListener('submit', event => {
    if (!event.target.matches('[data-console-create]')) return;
    event.preventDefault();
    const data = new FormData(event.target);
    void mutate(event.submitter ?? event.target.querySelector('button'), () => api.submitReleaseCandidate(createReleaseCandidate({
      id: data.get('id').trim(), spec: data.get('spec').trim(), modelRevision: data.get('model').trim(), summary: data.get('summary').trim(), at: Date.now()
    })));
  });
  window.addEventListener('offline', suspend);
  window.addEventListener('online', () => void load());
  window.addEventListener('pagehide', suspend);
  window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
  window.addEventListener('hashchange', () => {
    if (!snapshot || !online()) return;
    if (snapshot.owner !== identity()) return suspend();
    paint(refreshing ? '正在更新数据…' : '', true);
  });
  document.addEventListener('visibilitychange', () => document.hidden ? suspend() : void load());
  window.addEventListener('storage', event => {
    if (event.key !== null && event.key !== 'learning-hub.cloud') return;
    let old, next;
    try { old = JSON.parse(event.oldValue); next = JSON.parse(event.newValue); } catch {}
    if (old?.uid && old.uid === next?.uid && old.kind === next.kind && old.access === next.access) return;
    suspend(); location.reload();
  });
  cloud.onStatus(() => { if (!cloud.signedIn()) suspend(); });
  void load();
}

if (typeof document !== 'undefined') {
  const root = document.getElementById('console');
  if (root) start(root);
}
