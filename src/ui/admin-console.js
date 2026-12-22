// Standalone entry. Reuse the site's authenticated transport, not its learning UI.
import * as cloud from '../store/cloud.js';
import * as api from '../ai/feedback-client.js';
import { createReleaseCandidate } from '../core/agent-release.js';
import { esc } from '../util.js';

const sections = { overview: '总览', feedback: '反馈审核', candidates: '候选版本' };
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
const back = '<a class="console-button" href="./">返回学习站</a>';
const heading = { overview: '管理活动概览', feedback: '只显示用户主动提交并同意分享的内容。', candidates: '创建与审核候选记录。此处不会发布模型。' };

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

export function consoleMarkup(section, feedback, candidates, notice = '') {
  const title = sections[section];
  const nav = Object.entries(sections).map(([key, label]) => `<a href="#${key}"${key === section ? ' aria-current="page"' : ''}>${label}</a>`).join('');
  let body;
  if (section === 'overview') {
    const counts = metricCounts(feedback, candidates);
    body = `<div class="console-metrics">${[['feedback', '待审核反馈'], ['feedback', '已审核反馈'], ['candidates', '候选记录']].map(([key, label], i) => `<a href="#${key}" class="console-metric"><span>${label}</span><strong>${counts[i]}</strong></a>`).join('')}</div>`;
  } else if (section === 'feedback') {
    const rows = [...feedback].sort((a, b) => Number(b.status === 'submitted') - Number(a.status === 'submitted'));
    body = `<div class="console-items">${rows.map(feedbackCard).join('') || '<p class="console-empty">还没有提交的质量反馈。</p>'}</div>`;
  } else {
    body = `<div class="console-items">${createForm}${candidates.map(candidateCard).join('') || '<p class="console-empty">还没有候选记录。</p>'}</div>`;
  }
  return `<div class="console-shell"><aside class="console-rail"><div class="console-brand">管理控制台<small>LEARNING HUB</small></div><nav aria-label="管理导航" class="console-nav">${nav}</nav><a class="exit" href="./">返回学习站</a></aside><section class="console-main" aria-labelledby="console-title"><header class="console-header"><div><div class="console-kicker">网站管理</div><h1 id="console-title" tabindex="-1">${title}</h1><p>${heading[section]}</p></div>${button('refresh', '刷新')}</header><div role="status" id="console-notice">${str(notice)}</div>${body}</section></div>`;
}

function start(root) {
  let setup, seq = 0, verified = 0, timer, busy = false;
  const gate = (message, retry = false, signIn = false) => {
    root.innerHTML = `<section class="console-gate"><h1>管理控制台</h1><p role="status">${str(message)}</p>${retry ? button('refresh', '重新验证') : ''} ${signIn ? '<a class="console-button console-primary" href="./#/?nostart=1">前往学习站登录</a>' : back}</section>`;
  };
  const clear = () => { ++seq; verified = 0; busy = false; clearTimeout(timer); };
  const suspend = () => { clear(); gate('后台内容已隐藏，恢复后将重新验证。', true); };
  const online = () => !document.hidden && navigator.onLine;
  const identity = () => JSON.stringify(cloud.accountBinding());
  const configured = () => setup ??= (async () => {
    const response = await fetch('config.json', { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error('CONFIG');
    const config = await response.json();
    cloud.setup(config); api.setupFeedback(config);
  })().catch(error => { setup = undefined; throw error; });
  async function load(notice = '', focus = false) {
    clear();
    const request = seq, hash = location.hash;
    const samePage = () => request === seq && hash === location.hash && online();
    const section = consoleSection(hash);
    if (!online()) return suspend();
    gate('正在核对管理员权限…');
    try {
      await configured();
      if (!samePage()) return;
      if (!cloud.signedIn()) { gate('请先用已授权的账号登录，再打开管理控制台。', false, true); return; }
      const owner = identity();
      const current = () => samePage() && owner === identity();
      const allowed = await api.canReviewFeedback();
      if (!current()) return;
      if (!allowed) { gate('当前账号无权访问管理控制台。', true); return; }
      const [feed, versions] = await Promise.all([api.listAdminFeedback(), api.listReleaseCandidates()]);
      if (!current()) return;
      if (!Array.isArray(feed?.feedback) || !Array.isArray(versions?.candidates)) throw new Error('RESPONSE');
      const stillAllowed = await api.canReviewFeedback();
      if (!current()) return;
      if (!stillAllowed) { gate('当前账号无权访问管理控制台。', true); return; }
      verified = request;
      root.innerHTML = consoleMarkup(section, feed.feedback.filter(Boolean), versions.candidates.filter(Boolean), notice);
      if (focus) root.querySelector('#console-title')?.focus();
      const recheck = async () => {
        if (!samePage()) return;
        if (!current()) { suspend(); return; }
        const access = await api.canReviewFeedback().catch(() => false);
        if (!samePage()) return;
        if (!access || !current()) { clear(); gate('管理权限暂不可用。请重新验证。', true, !cloud.signedIn()); }
        else timer = setTimeout(recheck, 30000);
      };
      timer = setTimeout(recheck, 30000);
    } catch {
      if (samePage()) gate('暂时无法连接或验证管理服务，请重试。', true);
    }
  }
  async function mutate(control, call) {
    if (!verified || busy || !online() || !control?.isConnected) return;
    const ticket = verified, hash = location.hash, owner = identity();
    const same = () => seq === ticket && online() && location.hash === hash && identity() === owner;
    busy = true; control.disabled = true;
    let notice = '已更新。';
    try { await call(); }
    catch { notice = '操作未确认，请核对最新记录后再决定是否重试。'; }
    if (same()) void load(notice, true);
    else if (seq === ticket && location.hash === hash) suspend();
  }
  root.addEventListener('click', event => {
    const control = event.target.closest('button[data-console-action]');
    if (!control) return;
    const { consoleAction, id } = control.dataset;
    if (consoleAction === 'refresh' && !busy) void load('', true);
    if (consoleAction === 'review-feedback') void mutate(control, () => api.reviewQualityFeedback(id, 'reviewed'));
    if (consoleAction === 'review-candidate') void mutate(control, () => api.advanceRelease(id, 'review', { at: Date.now() }));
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
  window.addEventListener('hashchange', () => void load('', true));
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
