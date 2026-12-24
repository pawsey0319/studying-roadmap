// 学习路线网站 v2 入口：路由、导航、全局动作、同步。
import { $, esc, iso } from './util.js';
import { loadContent, refreshLive } from './content.js';
import * as M from './model.js';
import * as store from './store/index.js';
import * as gist from './store/gist.js';
import * as cloud from './store/cloud.js';
import { setupFeedback, canReviewFeedback, recordActivePage } from './ai/feedback-client.js';
import { initNative, isNative, scheduleReminder } from './native.js';
import { checkUpdate } from './update.js';
import { initI18n, isEn, setLang } from './i18n.js';
import { addBoardButtons } from './ui/translate.js';
import { setupLive, loadOne } from './live.js';
import { act, bindActs, setRender, refresh, toast, pickBar } from './ui/kit.js';
import { renderHome, homeAccountHtml } from './ui/home.js';
import { renderLearningSessions, afterLearningSessions } from './ui/learning-sessions.js';
import { renderTrack, afterTrack } from './ui/track.js';
import { renderRoute, renderBiz, renderSuggestions, renderLater, renderLibrary } from './ui/pages.js';
import { renderNotes, openQuick } from './ui/notes.js';
import { renderSettings, afterSettings, remindBody } from './ui/settings.js';
import { renderImport, afterImport } from './ui/importui.js';
import { renderSearch } from './ui/search.js';
import { renderMethod, beforeMethod } from './ui/method.js';
import { sweepSessions } from './ui/agentui.js';
import { openAgent, closeAgent } from './ui/agentui.js';
import { openOnboard } from './ui/onboard.js';
import './ui/suggest.js';
import './ui/dragask.js';
import './ui/export.js';
import './ui/reader.js';
import { renderPublic, beforePublic, reportDone, checkUpstream } from './ui/public.js';
import { renderMe } from './ui/me.js';
import './ui/routeedit.js';
import { renderChannels, loadUserNews, refreshChannels } from './ui/channels.js';
import { applyAppearance } from './ui/appearance.js';
import { stat } from './ui/me.js';
import { md } from './core/md.js';
import { deskBar, afterDeskBar } from './ui/deskbar.js';
import { installEdgeBack } from './ui/edgeback.js';
// 隐私政策和用户协议：content/legal/*.md，用站内的安全 Markdown 渲染
async function renderLegal(name) {
  try { const r = await fetch(`content/legal/${name}.md`, { cache: 'no-cache' }); if (!r.ok) throw new Error(r.status); return `<div class="card" style="padding:16px 18px;margin-top:10px"><div class="md">${md(await r.text())}</div></div>`; }
  catch (e) { return '<p class="note">没有读到这份文件，请稍后再试。</p>'; }
}
import './ui/react.js';
import './ui/tabsort.js';
import './ui/floatwin.js';

/* ---------- 工作台一级导航只有五项：最新资讯、笔记、公共区域、路线库、学习方法 ----------
   其余页面（学习记录、稍后读、落地与商机、待确认、导入、渠道）收进所属模块内部，用 moduleLinks() 给出稳定入口。
   DESK_CONTEXT 把每个页面映射到它所属的一级导航，横条只按这个父级 key 渲染和记忆位置。 */
const DESK_TABS = [['home', '最新资讯'], ['notes', '笔记'], ['public', '公共区域'], ['library', '路线库'], ['method', '学习方法']];
const DESK_CONTEXT = Object.assign(Object.create(null), {
  home: 'home', later: 'home', channels: 'home',
  notes: 'notes', public: 'public',
  library: 'library', import: 'library', suggestions: 'library', biz: 'library',
  method: 'method', sessions: 'method',
});
const DESK_PAGES = DESK_TABS.map(([k]) => k);
/* 模块内部导航：每项都常驻，即使内容为 0 也能点进去。首页的资讯内链由首页模块自己渲染，这里不重复。 */
const MODULE_LINKS = {
  home: [['home', '资讯', '#/'], ['later', '稍后读', '#/later'], ['channels', '管理渠道', '#/channels']],
  library: [['library', '路线库', '#/library'], ['import', '导入文档', '#/import'], ['suggestions', '待确认', '#/suggestions'], ['biz', '落地与商机', '#/biz']],
  method: [['method', '学习方法', '#/method'], ['sessions', '学习记录', '#/sessions']],
};
const MODULE_LABEL = { home: '资讯', library: '路线库', method: '学习方法' };
function moduleLinks(deskPage, page) {
  const items = MODULE_LINKS[deskPage];
  if (!items || page === 'home') return '';
  return `<nav class="module-links" aria-label="${MODULE_LABEL[deskPage]}内的其它页面">${items.map(([k, n, href]) => `<a href="${href}"${k === page ? ' aria-current="page"' : ''}>${n}</a>`).join('')}</nav>`;
}

/* ---------- 路由：#/  #/t/<方向>[/news][?s=阶段]  #/r/<路线>  #/notes[/<卡片>|/s/<阶段>]  #/biz  #/import  #/settings  #/later  #/suggestions ---------- */
function parse() {
  const h = location.hash.replace(/^#\/?/, '');
  const [path, qs] = h.split('?');
  const q = Object.fromEntries(new URLSearchParams(qs || ''));
  const seg = path.split('/').filter(Boolean).map(decodeURIComponent);
  return { seg, q };
}
/* ---------- 登录门禁（R10）----------
   未登录时任何路由只渲染登录页；登录后同一个 hash 继续可用（不改地址、不重定向）。
   判定优先级：没接云端 → 放行本地（否则用户被永久锁死在门外）；已登录 → 放行；
   条款页 → 放行（登录前必须能读）；其余 → 登录页。
   纯函数：所有输入显式传入，不读模块状态，便于 Node 单测直接调用。 */
export function gateDecision({ page, available, signedIn }) {
  if (!available) return 'offline';
  if (signedIn) return 'pass';
  return page === 'legal' ? 'pass' : 'login';
}

let renderSeq = 0, entryTimer, checkEntry, entrySeq = 0;
function hideManagement() {
  ++entrySeq;
  clearTimeout(entryTimer);
  document.querySelector('#view a[data-review-entry]')?.remove();
}
async function render(opts = {}) {
  const seq = ++renderSeq, hash = location.hash;
  if (/^#\/?admin\/feedback\/?(?:\?|$)/.test(hash)) { location.replace('admin.html#feedback'); return; }
  const current = () => seq === renderSeq && location.hash === hash;
  checkEntry = null;
  hideManagement();
  const { seg, q } = parse(), y = scrollY;
  const page = seg[0] || 'home';
  // 门禁先于任何页面渲染器执行：未登录时不跑 renderSettings/renderMe 等私有页面，避免无谓读数据。
  const gate = gateDecision({ page, available: cloud.available(), signedIn: cloud.signedIn() });
  if (gate === 'login') { renderGate(); return; }
  let html, after = () => {};
  document.documentElement.style.setProperty('--c', '#1B2430');
  try {
    if (page === 'home') html = renderHome();
    else if (page === 't') { html = renderTrack(seg[1], seg[2], q); after = () => afterTrack(seg[1], seg[2], q); }
    else if (page === 'r') html = renderRoute(seg.slice(1).join('/'));
    else if (page === 'notes') html = renderNotes(seg[1], { id: seg.slice(2).join('/') });
    else if (page === 'sessions') { html = await renderLearningSessions(); after = afterLearningSessions; }
    else if (page === 'biz') html = renderBiz(q);
    else if (page === 'later') html = renderLater();
    else if (page === 'library') html = renderLibrary();
    else if (page === 'tree') { location.replace('#/t/' + ((M.tracks()[0] || {}).id || '') + '/tree'); return; }
    else if (page === 'public') { await beforePublic(q); html = renderPublic(q); }
    else if (page === 'search') html = renderSearch(q);
    else if (page === 'method') { await beforeMethod(); html = renderMethod(q); if (q.g) after = () => { const el = document.getElementById('dg-' + q.g); if (el) el.scrollIntoView({ block: 'center' }); }; }
    else if (page === 'suggestions') { html = renderSuggestions(q); if (q.id) after = () => { const el = document.getElementById('sug-' + q.id); if (el) setTimeout(() => el.scrollIntoView({ block: 'center' }), 30); }; }
    else if (page === 'import') { html = renderImport(); after = afterImport; }
    else if (page === 'settings') {
      if (!opts.keepScroll) {
        $('#obDlg[open]')?.close();
        if (document.body.classList.contains('dw-open')) closeAgent();
        $('#view').innerHTML = '<div class="ph"><h1>设置</h1></div><p role="status">正在读取本机设置…</p><a href="#/">返回工作台</a>';
        scrollTo(0,0);
      }
      html = await renderSettings();
      after = () => {
        afterSettings();
        const target = $('#view .ph');
        const account = cloud.accountBinding();
        if (!target || !account || isNative()) return;
        const link = document.createElement('a');
        link.href = 'admin.html'; link.className = 'btn'; link.textContent = '管理控制台';
        link.dataset.reviewEntry = '';
        const update = async () => {
          if (!current() || document.hidden || !navigator.onLine) return;
          clearTimeout(entryTimer);
          const attempt = ++entrySeq;
          const ok = await canReviewFeedback().catch(() => false);
          if (attempt !== entrySeq) return;
          if (!current() || !target.isConnected || document.hidden || !navigator.onLine || !cloud.signedIn() ||
              account.generation !== cloud.accountBinding()?.generation || account.uid !== cloud.uid() || !ok) {
            link.remove(); return;
          }
          if (!link.isConnected) target.append(link);
          entryTimer = setTimeout(update, 30000);
        };
        checkEntry = update;
        void update();
      };
    }
    else if (page === 'me' || page === 'more') html = renderMe();
    else if (page === 'channels') html = renderChannels();
    else if (page === 'legal' && seg.length === 2 && ['privacy', 'terms'].includes(seg[1])) html = await renderLegal(seg[1]);
    else html = '<p class="empty">没有这个页面。<a href="#/">回到工作台</a></p>';
  } catch (e) {
    console.error(e);
    html = `<p class="note">这个页面出错了：${esc(e.message)}。可以先回到<a href="#/">工作台</a>，或在设置里导出备份后刷新页面。</p>`;
  }
  if (!current()) return;
  if (gateDecision({ page, available: cloud.available(), signedIn: cloud.signedIn() }) === 'login') { renderGate(); return; }
  if (gate === 'offline') {
    // 属性必须一起写上，base.css 的 `body[data-gate=offline] .wrap>.note[data-gate-note]` 才生效。
    document.body.dataset.gate = 'offline';
    // R20-A：首页不再出现任何云同步说明条（账号与同步只在设置里）；其他页面的离线条保持原样。
    if (page !== 'home') html = `<p class="note" data-gate-note="offline">当前版本还没有接入云端，学习数据和 AI 配置只保存在这台设备上。</p>` + html;
  } else if (document.body.dataset.gate) {
    // 'pass'：从登录页 / offline 回来时把标记摘掉，否则 CSS 会继续按门禁态排版。
    delete document.body.dataset.gate;
  }
  const deskPage = DESK_CONTEXT[page];
  document.body.dataset.page = page === 'more' ? 'me' : page;
  // 一级横条按所属模块（deskPage）渲染：子页也显示同一根五项横条，当前项是它的 parent。
  if (deskPage) html = deskBar(deskPage, DESK_TABS) + moduleLinks(deskPage, page) + html;
  $('#view').innerHTML = html;
  if (deskPage) afterDeskBar(deskPage);
  addBoardButtons($('#view'));
  renderNav(page, seg);
  after();
  // 仅在用户已登录且服务器/隐私开关显式启用时上报固定页面类别，不传 URL 或内容。
  const activityPage = ({ home: 'home', t: 'learning', r: 'learning', notes: 'learning', sessions: 'sessions',
    biz: 'community', later: 'learning', library: 'learning', public: 'news', search: 'news', method: 'learning',
    suggestions: 'learning', import: 'learning', settings: 'settings', me: 'other', more: 'other', channels: 'other' })[page];
  if (activityPage && cloud.signedIn() && !document.hidden && navigator.onLine) void recordActivePage(activityPage);
  pickBar();
  if (opts.keepScroll) scrollTo(0, y); else if (!q.s) scrollTo(0, 0);
}

/* 登录页外壳：只渲染一张账号卡 + 条款入口，不写导航、不留任何可操作入口。 */
function renderGate() {
  // 之前开着的浮层必须先收，否则登录页旁边还挂着上一位用户的阅读面板 / Agent 抽屉 / 随手记。
  if (document.body.classList.contains('dw-open')) closeAgent();
  if (document.body.classList.contains('rd-open')) document.querySelector('[data-act="rd-close"]')?.click();
  if (document.body.classList.contains('qn-open')) document.querySelector('[data-act="qn-close"]')?.click();
  document.querySelector('#obDlg[open]')?.close();
  document.body.dataset.page = 'gate';
  document.body.dataset.gate = 'login';
  // 导航容器清空：未登录时不暴露方向列表与「公共区域」入口（CSS 另外再兜一层）。
  $('#side').innerHTML = ''; $('#mtop').innerHTML = ''; $('#mnav').innerHTML = '';
  $('#view').innerHTML = `<div class="gate" data-gate-page="login">
    <h1 class="gate-h">我的学习路线</h1>
    <p class="gate-lede">这个版本需要先登录，学习进度、笔记和 AI 配置才能跟着账号走。</p>
    ${homeAccountHtml()}
    <p class="gate-foot">登录前可以先读<a href="#/legal/terms">《用户协议》</a>和<a href="#/legal/privacy">《隐私政策》</a>。</p>
  </div>`;
  pickBar();
  scrollTo(0, 0);
}
setRender(render);

/* ---------- 导航 ---------- */
function renderNav(page, seg) {
  const tid = page === 't' ? seg[1] : page === 'r' ? (M.route(seg[1]) || {}).track : null;
  const cur = (p, id) => ((p === page && (!id || id === tid)) ? 'page' : 'false');
  const homeOn = !!DESK_CONTEXT[page] && DESK_CONTEXT[page] === 'home';
  const syncStatus = page === 'home' ? '' : '<p class="fnt small" id="syncState" style="padding:4px 10px"></p>';
  $('#side').innerHTML = `<div class="brand"><i></i>我的学习路线</div>
    <a class="nav" href="#/" aria-current="${homeOn ? 'page' : 'false'}">工作台</a>
    <a class="nav" href="#/me" aria-current="${['me', 'more'].includes(page) ? 'page' : 'false'}">我的</a>
    <a class="nav" href="#/search" aria-current="${cur('search')}">搜索</a>
    ${cloud.supportsPublic() ? `<a class="nav" href="#/public" aria-current="${cur('public')}">公共区域</a>` : ''}
    <div class="gh">学习方向</div>
    ${M.tracks().map(t => { const st = M.state(t.id); return `<a class="nav" href="#/t/${t.id}" aria-current="${tid === t.id ? 'page' : 'false'}"><span class="dot" style="background:${t.color}"></span>${esc(t.name)}<span class="n">${st.doneStages}/${st.stages.length}</span></a>`; }).join('')}
    ${M.tracks().length ? '' : '<p class="fnt small" style="padding:2px 10px 6px">还没有方向</p>'}
    <a class="nav" href="#/library" aria-current="false" style="margin-top:4px"><span class="dot" style="background:none;border:1.5px dashed var(--faint)"></span>添加方向</a>
    <div class="ft"><button class="nav lang" data-act="lang" title="${isEn() ? '切换到中文' : 'Switch to English'}">${isEn() ? '中文' : 'English'}</button><a class="nav" href="#/settings" aria-current="${cur('settings')}">设置</a>${syncStatus}</div>`;
  const mt = page === 't' || page === 'r';
  // 手机顶部标题：公共区域等新一级项也要有标题；子页沿用所属模块的名字。
  const deskTitle = { home: '最新资讯', notes: '笔记', public: '公共区域', library: '路线库', method: '学习方法', sessions: '学习记录', later: '稍后读', biz: '落地与商机', suggestions: '待确认', import: '导入文档', channels: '资讯渠道' }[page];
  $('#mtop').innerHTML = mt ? `<div class="chips">${M.tracks().map(t => `<a class="chip" href="#/t/${t.id}" aria-pressed="${tid === t.id}" style="text-decoration:none${tid === t.id ? `;background:${t.color};border-color:${t.color};color:#fff` : ''}">${esc(t.short || t.name)}</a>`).join('')}</div>` : (deskTitle ? `<b>${deskTitle}</b>` : ({ search: '<b>搜索</b>' }[page] || ''));
  const ic = d => `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const domainHref = M.tracks().length ? '#/t/' + (tid && M.track(tid) ? tid : M.track(UI().lastTrack) ? UI().lastTrack : M.tracks()[0].id) : '#/library';
  const meOn = ['me', 'more', 'settings'].includes(page);
  $('#mnav').innerHTML = `<a href="#/" aria-current="${homeOn ? 'page' : 'false'}">${ic('<path d="M4 11 12 4l8 7"/><path d="M6 10v9h12v-9"/>')}<span>首页</span></a>
    <a href="${domainHref}" aria-current="${mt ? 'page' : 'false'}">${ic('<path d="M4 6h16M4 12h10M4 18h13"/><circle cx="19" cy="12" r="1.4" fill="currentColor"/>')}<span>领域</span></a>
    <button class="agent" data-act="agent-open" aria-label="学习 Agent">${ic('<path d="M12 3.5l1.9 4.6 4.6 1.9-4.6 1.9L12 16.5l-1.9-4.6L5.5 10l4.6-1.9z"/><path d="M18.5 15.5l.8 1.9 1.9.8-1.9.8-.8 1.9-.8-1.9-1.9-.8 1.9-.8z"/>')}</button>
    <a href="#/search" aria-current="${cur('search')}">${ic('<circle cx="11" cy="11" r="6"/><path d="m20 20-4.2-4.2"/>')}<span>搜索</span></a>
    <a href="#/me" aria-current="${meOn ? 'page' : 'false'}">${ic('<circle cx="12" cy="9" r="3.6"/><path d="M5 20c.8-3.6 3.6-5.4 7-5.4s6.2 1.8 7 5.4"/>')}<span>我的</span></a>`;
  if (tid) { UI().lastTrack = tid; store.saveUi(); }
  setSyncStatus();
}
const UI = () => store.ui();
/* ---------- 全局动作 ---------- */
act('read', el => {
  const id = el.dataset.id; if (M.isRead(id)) return;
  store.put('read', id, iso(new Date()));
  const li = el.closest('li'); if (li) li.classList.add('is-read');
  const b = li && li.querySelector('[data-act=toggle-read]'); if (b) b.textContent = '标为未读';
});
act('toggle-read', el => { const id = el.dataset.id; store.put('read', id, M.isRead(id) ? null : iso(new Date())); refresh(); });
act('read-all', el => {
  const list = M.unread(el.dataset.id || null); if (!list.length) return;
  const d = iso(new Date()); list.forEach(n => store.put('read', n.id, d)); refresh();
  toast(`已把 ${list.length} 条标为已读`, () => { list.forEach(n => store.put('read', n.id, null)); refresh(); });
});
act('later', el => {
  const id = el.dataset.id;
  if (store.get('later', id)) { store.put('later', id, null); refresh(); return; }
  const n = M.news().find(x => x.id === id); if (!n) return;
  store.put('later', id, { t: n.t.slice(0, 400), u: n.u, at: Date.now() }); refresh(); toast('已加入稍后读');
});
act('mark-wrong', el => { store.put('marks', el.dataset.id, 'wrong'); toast('已记下，下周的自动整理会参考'); });
act('qn-open', () => openQuick());
act('lang', () => setLang(isEn() ? 'zh' : 'en'));
document.addEventListener('change', e => {
  const cb = e.target.closest && e.target.closest('input[data-done]');
  if (cb) { store.setDone(cb.dataset.done, cb.checked, iso(new Date())); if (cb.checked) stat('t'); M.invalidate(); setTimeout(() => refresh(), 120); }
});
document.addEventListener('click', e => {
  const rl = e.target.closest('[data-reload]');
  if (rl) { const { seg } = parse(); const t = M.track(seg[1]); if (t) loadOne(t, rl.dataset.reload, true); }
});

/* ---------- 同步 ---------- */
function setSyncStatus(msg) {
  const el = $('#syncState'); if (!el) return;
  if (msg) { el.textContent = msg; return; }
  if (cloud.signedIn()) el.textContent = cloud.error ? '云端同步失败' : '已登录 · 云端同步';
  else if (gist.enabled()) el.textContent = gist.error ? 'Gist 同步失败' : 'Gist 同步已开启';
  else el.textContent = '只保存在这台设备';
}
const syncNow = () => cloud.signedIn() ? cloud.syncNow() : gist.syncNow();

const HOT_NAMES = [['cls', '财联社电报'], ['wallstreet', '华尔街见闻快讯'], ['jin10', '金十快讯'], ['xueqiu', '雪球热股']];

/* ---------- 启动 ---------- */
async function boot() {
  const stage = text => { window.__lhBootStage = text; };
  stage('读取公共内容与语言');
  let C;
  try { [C] = await Promise.all([loadContent(), initI18n()]); }
  catch (e) {
    $('#view').innerHTML = `<p class="note">内容没有加载出来：${esc(e.message)}。如果是直接双击打开的本地文件，请在仓库目录运行 <code>python3 -m http.server</code>，再打开 http://localhost:8000/ 。</p>`;
    return;
  }
  M.setContent(C);
  initNative();
  stage('打开本机学习数据库');
  await store.init({ legacyMap: C.legacy, defaultTab: C.tracks[0].id, today: iso(new Date()) });
  stage('初始化账号与渠道');
  applyAppearance();
  cloud.setup(C.config);
  setupFeedback(C.config);
  store.ensureAdopted(C.tracks.map(t => t.id));
  await loadUserNews(C);   // 自己添加的渠道上次读到的内容，先显示，后台再更新
  const linked = await cloud.consumeLink();
  setupLive(C, () => parse().seg[1]);
  // 云端的资讯和快讯：后台拉取，拿到后刷新（拉不到就用静态快照）
  cloud.pullPublic().then(r => {
    if (!r) return;
    if (Array.isArray(r.news) && r.news.length) C.cloudNews = r.news.map(x => ({ ...x, d: String(x.d).slice(0, 10) }));
    if (Array.isArray(r.hot) && r.hot.length) {
      const by = {};
      for (const x of r.hot) (by[x.source] = by[x.source] || []).push({ t: x.title, u: x.url, time: x.time });
      C.hot = { updated: String(r.hot[0].fetched_at).slice(0, 16).replace('T', ' '), sources: HOT_NAMES.map(([id, name]) => ({ id, name, items: by[id] || [] })), cloud: true };
    }
    const gh = Array.isArray(r.live) && r.live.find(x => x.k === 'github');
    if (gh && gh.data && (!C.github || gh.data.updated > C.github.updated)) C.github = gh.data;
    M.invalidate(); refresh();
  }).catch(() => {});
  bindActs();
  store.onChange(what => {
    M.invalidate();
    if (what.startsWith('remote:')) { store.ensureAdopted(C.tracks.map(t => t.id)); refresh(); }
    else { cloud.queueSync(); gist.queueSync(); if (what === 'progress') reportDone(); }
  });
  gist.onStatus(setSyncStatus); cloud.onStatus(setSyncStatus);
  window.addEventListener('hashchange', () => render());
  const protectedPage = () => parse().seg[0] === 'settings';
  const suspend = () => {
    if (!protectedPage()) return;
    hideManagement();
  };
  const resume = () => {
    if (document.hidden || !navigator.onLine) return;
    if (parse().seg[0] === 'settings') void checkEntry?.();
  };
  window.addEventListener('offline', suspend);
  window.addEventListener('online', resume);
  window.addEventListener('pagehide', suspend);
  window.addEventListener('pageshow', event => { if (event.persisted) resume(); });
  document.addEventListener('visibilitychange', () => document.hidden ? suspend() : resume());
  window.addEventListener('storage', event => {
    if (event.key !== null && event.key !== 'learning-hub.cloud') return;
    let before, next;
    try { before = JSON.parse(event.oldValue); next = JSON.parse(event.newValue); } catch {}
    if (before?.uid && before.uid === next?.uid && before.kind === next.kind && next.access === before.access) return;
    if (protectedPage() || parse().seg[0] === 'sessions') {
      ++renderSeq;
      hideManagement();
      location.reload();
    }
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncNow(); });
  stage('显示当前页面');
  await render();
  // 首屏 render() 与 initNative() 都完成后才绑定边缘返回手势（规格 §3.4 第 3 条）；
  // edgeback.js 内的 bound 保证只绑定一次，网页端与 App 端都启用。
  installEdgeBack();
  stage('完成');
  stat('o');
  // 直接打开“我的”时，统计行是在 stat('o') 之前渲染的；补一次刷新，今天才会算进“打开 N 天”
  if (parse().seg[0] === 'me' || parse().seg[0] === 'more') refresh();
  syncNow();
  // App：内容先用安装包里的，立刻显示；网站上有更新的在后台换上
  refreshLive(C).then(ch => { if (ch) { M.invalidate(); refresh(); } }).catch(() => {});
  refreshChannels(C).then(ch => { if (ch) { M.invalidate(); refresh(); } }).catch(() => {});
  // App：每次打开都按当前在学的阶段更新提醒内容
  // App：检查有没有新版本（6 小时最多查一次），有就弹出更新提示
  if (isNative()) setTimeout(() => checkUpdate().catch(() => {}), 2500);
  window.addEventListener('lh-toast', e => toast(e.detail));
  if (isNative()) store.localGet('remind').then(r => r && r.on && scheduleReminder(r, remindBody())).catch(() => {});
  if (linked) toast('已登录，正在同步');
  setTimeout(() => sweepSessions().catch(() => {}), 3000);
  setTimeout(() => checkUpstream().then(() => { if (Object.keys(store.ui().upstream || {}).length) refresh(); }).catch(() => {}), 4000);
  // 第一次使用：开局规划（可以跳过）
  // 第一次使用：开局规划（可以跳过）；登录页上不弹，登录页只有一个任务
  const initialRoute = location.hash;
  const canAutoOpen = () => location.hash === initialRoute && (parse().seg[0] || 'home') === 'home' &&
    document.body.dataset.gate !== 'login' && !store.get('meta', 'onboarded') && !store.ui().obSeen &&
    !document.querySelector('dialog[open]') && !document.body.classList.contains('dw-open');
  if (canAutoOpen() && new URLSearchParams(location.search).get('nostart') !== '1') {
    setTimeout(() => { if (canAutoOpen()) void openOnboard(canAutoOpen); }, 400);
  }
  if ('serviceWorker' in navigator && location.protocol === 'https:' && !isNative()) {
    // 旧版缓存规则会让发布后的第一次打开仍是旧代码：新的缓存程序接管时自动刷新一次
    const had = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !window.__swReloaded) { window.__swReloaded = true; location.reload(); } });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => {});
  }
}
boot();
export { closeAgent, openAgent };
