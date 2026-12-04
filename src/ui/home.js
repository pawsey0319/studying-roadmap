// 工作台：最新资讯（R20 起首页第一块是资讯，不再有“概览”板块）
import { esc } from '../util.js';
import * as M from '../model.js';
import * as store from '../store/index.js';
import { stageStatus } from '../core/progress.js';
import { nextItems } from '../core/mastery.js';
import { newsRow, trackTag, routeTag, PICK } from './kit.js';
import { pendingSuggestions } from './suggest.js';
import * as cloud from '../store/cloud.js';
import { act, refresh } from './kit.js';
import { sanitizeLocalAi, toSyncConfig, restoreSyncConfig, chooseConfig, accountGeneration } from '../core/ai-config.js';

// 线路图：每个方向一条线，站点 = 理论阶段；从站点分出的虚线支线 = 前沿路线，黄点 = 7 天内有新进展
export function metroSvg(tracks, opts = {}) {
  const W = 1000, rowH = 78, top = 30, x0 = 150, labelW = 250;
  const maxN = Math.max(...tracks.map(t => t.stages.length), 5);
  const step = Math.min(96, (W - x0 - labelW - 40) / Math.max(maxN - 1, 1));
  let g = '';
  tracks.forEach((t, r) => {
    const st = M.state(t.id), y = top + r * rowH, n = st.stages.length, xe = x0 + (n - 1) * step;
    const c = t.color;
    g += `<a href="#/t/${t.id}" aria-label="${esc(t.name)}"><text x="0" y="${y + 5}" font-size="15" font-weight="700" fill="#1B2430">${esc(t.short || t.name)}</text>
      <text x="0" y="${y + 23}" font-size="11.5" fill="#8A94A3">${st.doneStages}/${n} 理论 · ${M.routes(t.id).filter(x => !x.stopped).length} 前沿</text></a>`;
    g += `<line x1="${x0}" y1="${y}" x2="${xe}" y2="${y}" stroke="${c}" stroke-width="6" stroke-linecap="round"/>`;
    const brs = M.routes(t.id).filter(x => !x.stopped).sort((a, b) => (M.routeHasNew(b.id) - M.routeHasNew(a.id)) || (b.follow - a.follow));
    const shown = brs.slice(0, 3), offs = { 1: [0], 2: [-11, 11], 3: [-20, 0, 20] }[shown.length] || [];
    const lx = W - labelW + 14;
    shown.forEach((b, k) => {
      const si = Math.max(0, st.stages.findIndex(s => s.id === b.from)), sx = x0 + si * step, ey = y + offs[k];
      const nw = M.routeHasNew(b.id);
      g += `<path d="M${sx} ${y} C ${sx + 40} ${y}, ${sx + 40} ${ey}, ${sx + 80} ${ey} L ${lx - 10} ${ey}" fill="none" stroke="${c}" stroke-width="2.5" stroke-dasharray="6 5" opacity=".5"/>`;
      g += `<a class="brl" href="#/r/${encodeURIComponent(b.id)}"><circle cx="${lx - 4}" cy="${ey}" r="4.5" fill="${nw ? '#F0B429' : '#fff'}" stroke="${c}" stroke-width="2"/>
        <text x="${lx + 8}" y="${ey + 4}" font-size="12" fill="#3F4956">${esc(b.title.length > 16 ? b.title.slice(0, 15) + '…' : b.title)}</text></a>`;
    });
    if (brs.length > 3) g += `<a href="#/t/${t.id}"><text x="${lx + 8}" y="${y + 36}" font-size="11" fill="#8A94A3">还有 ${brs.length - 3} 条</text></a>`;
    st.stages.forEach((s, i) => {
      const x = x0 + i * step, k = stageStatus(s, st.current), rad = k === 'now' ? 10 : 7;
      g += `<a class="stn" href="#/t/${t.id}?s=${encodeURIComponent(s.id)}"><title>${esc(s.title)}（${s.prog.n}/${s.prog.total}）</title>
        <circle cx="${x}" cy="${y}" r="${rad}" fill="${k === 'done' ? c : '#fff'}" stroke="${c}" stroke-width="3.5" ${k === 'mastered' ? 'stroke-dasharray="3 3"' : ''}/>
        ${k === 'now' ? `<circle cx="${x}" cy="${y}" r="16" fill="none" stroke="${c}" stroke-width="2" opacity=".25"/>` : ''}</a>`;
    });
  });
  const h = top + tracks.length * rowH - 28;
  return `<svg viewBox="0 0 ${W} ${h}" role="img" aria-label="各方向的学习线路图">${g}</svg>`;
}

/* ---------- R20：首页纵向阅读流。资讯在最前，公共区域紧接着，笔记/待确认随后，在学与线路图收进折叠区 ---------- */
// 资讯默认只露 3 条（手机）/ 5 条（电脑）；点“显示更多”在模块内存里记住展开，不新增存储标记
let NEWS_MORE = false;

// 还没有任何方向：三种开始方式。R20 起不再单独占一屏，而是接在资讯空状态与公共区域之后
function startBlock() {
  return `<section class="home-sec home-start" data-home-section="start">
    <div class="ph"><h1>开始设计你的学习路线</h1></div>
    <div class="card start" style="margin-top:10px;padding:20px 22px">
      <p class="lede" style="margin-top:0">这里还没有任何学习方向。方向和路线都由你决定，三种开始方式：</p>
      <div class="g3" style="margin-top:12px">
        <div class="opt"><b>和 Agent 一起规划</b><p class="small mut">说说你想学什么、学到哪了。Agent 会追问到清楚为止，你确认后才生成路线。</p><button class="btn pri" data-act="onboard">开始规划</button></div>
        <div class="opt"><b>从路线库挑</b><p class="small mut">现成的理论路线和前沿路线，加进来后可以随意裁剪、改写。</p><a class="btn" href="#/library">打开路线库</a></div>
        <div class="opt"><b>导入已有的</b><p class="small mut">把手上的学习大纲、课程目录、文档（HTML、PDF、Word、Markdown）导进来，生成你自己的路线。</p><a class="btn" href="#/import">导入文档</a></div>
      </div></div></section>`;
}

// 最新资讯：手机和电脑共用同一份渲染，保证两端第一条是同一份内容
function newsSection({ T, un, limit }) {
  const max = NEWS_MORE ? 20 : limit;
  const rows = un.slice(0, max).map(n => newsRow(n, { showTrack: true, compact: true })).join('');
  const hasNews = M.news().length > 0;
  const empty = rows ? '' : `<li><span></span><div class="fnt">${hasNews ? '都读完了。资讯每天早上 8 点更新。' : (T.length ? '还没有和你相关的资讯。可以在下面的方向资讯里自己挑，或者管理渠道。' : '还没有资讯。先选一个方向，之后这里会出现和你相关的资讯。')}</div><span></span></li>`;
  const links = T.map(t => `<a class="chip" href="#/t/${t.id}/news">${esc(t.short || t.name)}资讯</a>`).join('');
  const more = un.length > max ? `<button class="btn gh home-more" data-act="home-news-more">显示更多资讯</button>` : '';
  const actions = un.length
    ? `<button class="chip" data-act="${PICK.on ? 'pick-cancel' : 'pick-start'}" aria-pressed="${PICK.on}" title="勾选几条你觉得有关联的资讯，让 Agent 讲清楚它们之间的关系">${PICK.on ? '退出多选' : '多选解析'}</button><button class="btn sm gh" data-act="read-all">全部标为已读</button>`
    : '';
  return `<section class="home-sec home-news" data-home-section="news" aria-label="最新资讯">
    <div class="sh"><h3>最新资讯</h3><span class="fnt small">每天早上 8 点更新</span><span class="r">${actions}</span></div>
    <div class="card home-news-card"><ul class="nlist compact">${rows}${empty}</ul>
      <div class="home-tools"><div class="chips">${links}<a class="chip" href="#/later">稍后读</a><a class="chip" href="#/channels">管理渠道</a></div>${more}</div></div>
  </section>`;
}

// 公共区域：只给入口和一句话，不编造作者、条数，也不额外发请求
function publicSection() {
  const pub = cloud.supportsPublic();
  return `<section class="home-sec home-public" data-home-section="public" aria-label="公共区域">
    <div class="sh"><h3>公共区域</h3><span class="fnt small">别人公开的学习路线和笔记，可引用到自己的方向里</span></div>
    <div class="card home-public-card">
      <p class="mut">引用 = 复制一份到你自己的方向里，随你改；原作者更新时会显示成“有新进展”。</p>
      <p class="fnt small">${pub ? '发布和收藏需要登录云端账号。' : '公共区域要接入云端之后才能用，不影响你自己按现在的方式学。'}</p>
      <a class="btn pri" href="${pub ? '#/public' : '#/settings'}">${pub ? '打开公共区域' : '去设置里看看'}</a>
    </div></section>`;
}

function notesSection(recent, n) {
  return `<section class="home-sec home-notes" data-home-section="notes">
    <div class="sh"><h3>最近笔记</h3><span class="r"><a class="btn sm gh" href="#/notes">全部笔记</a></span></div>
    <div class="card"><ul class="lst">${recent.slice(0, n).map(([id, c]) => `<li><a href="#/notes/${id}" style="text-decoration:none">${esc(c.t.split('\n')[0].slice(0, 80))}</a>
      <div class="meta">${c.at ? esc(stageLabel(c.at)) : '没有归类'}<span class="act"><button data-act="agent-card" data-id="${id}">和 Agent 聊</button></span></div></li>`).join('') || '<li class="fnt">还没有笔记。按 ⌘J / Ctrl+J 或点右下角“随手记”。</li>'}</ul></div></section>`;
}

function sugsSection(sugs, n) {
  return `<section class="home-sec home-sugs" data-home-section="suggestions">
    <div class="sh"><h3>待你确认</h3><span class="fnt small">点“应用”才会改路线</span><span class="r"><a class="btn sm gh" href="#/suggestions">全部待确认</a></span></div>
    <div class="card">${sugs.slice(0, n).map(sugRow).join('') || '<p class="empty">没有待确认的建议。每周一的自动更新和学习 Agent 会在这里提出建议。</p>'}</div></section>`;
}

// 在学：默认折叠，标题一行 44px；展开后是原来的圆环（手机）/ 在学卡片（电脑）
function doingSection(inner, doing) {
  return `<details class="home-fold" data-home-section="doing"><summary>目前在学 · ${doing.length} 项</summary>
    <div class="home-fold-body">${inner}</div></details>`;
}

// 线路图：R20 起从首页顶部挪到页面下方的折叠区，能力不变
function metroSection(T) {
  return `<details class="home-fold home-metro" data-home-section="metro"><summary>学习线路图 · ${T.length} 个方向</summary>
    <div class="home-fold-body"><div class="card metro">${metroSvg(T)}
      <div class="legend"><span><i class="f"></i>已学完</span><span><i></i>未学</span><span><i class="d"></i>你标为已掌握</span><span>虚线支线：自动整理出的前沿路线</span><span><i class="y"></i>7 天内有新进展</span></div></div></div></details>`;
}

export function renderHome() {
  const T = M.tracks(), doing = M.doing(), sugs = pendingSuggestions(), un = M.unread();
  // R20：日期为主、related 只用来排同一天内的次序；排序在副本上做，不改 model 的缓存
  const news = un.slice().sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : (M.related(b) - M.related(a))));
  const cards = store.all('cards'), recent = Object.entries(cards).sort((a, b) => b[1].c - a[1].c);
  const doingHtml = doing.map(x => {
    if (x.kind === 'stage') {
      // 先是等批改的自测题，再是第一个没掌握的任务（参考 DeepTutor 的下一步优先级）
      const pend = store.ui().quizPending || {}, next = nextItems(x.s, store.all('tests'), store.done(), pend).slice(0, 2);
      const waiting = Object.values(pend).filter(p => p.at === x.s.id).length;
      return `<div class="card dc" style="--lc:${x.t.color}"><div class="k">${esc(x.t.short || x.t.name)} · 理论阶段 ${x.idx}</div><h4>${esc(x.s.title)}</h4>
        ${waiting ? `<p class="small"><button class="lnk" data-act="agent-quiz" data-id="${x.s.id}">有 ${waiting} 道自测题等你作答</button></p>` : ''}
        ${next.map(i => `<label class="it"><input type="checkbox" data-done="${i.id}"><span class="tx">${pend[i.id] ? '<span class="tag ai">待作答</span> ' : ''}${i.mode === 'practice' ? '<span class="tag">实践</span> ' : ''}${esc(i.text)}</span></label>`).join('')}
        <div class="row"><a class="btn sm" href="#/t/${x.t.id}?s=${encodeURIComponent(x.s.id)}">打开</a><button class="btn sm gh" data-act="agent-stage" data-id="${x.s.id}">和 Agent 聊</button><span class="pg">${x.s.prog.n}/${x.s.prog.total} 项</span></div></div>`;
    }
    const left = x.r.learn.filter(i => !store.isDone(i.id));
    return `<div class="card dc" style="--lc:#8C63C8"><div class="k">${esc(x.t.short || x.t.name)} · 前沿路线</div><h4>${esc(x.r.title)} ${M.routeHasNew(x.r.id) ? '<span class="newp">新</span>' : ''}</h4>
      ${left.slice(0, 2).map(i => `<label class="it"><input type="checkbox" data-done="${i.id}"><span class="tx">${esc(i.text)}</span></label>`).join('') || '<p class="small fnt">跟踪学习清单都完成了，有新进展时会自动补充。</p>'}
      <div class="row"><a class="btn sm" href="#/r/${encodeURIComponent(x.r.id)}">打开</a></div></div>`;
  }).join('');
  const doingCards = doing.length ? `<div class="doing">${doingHtml}</div>` : '<div class="card empty">所有阶段都学完了。去各方向的前沿路线挑一条“跟踪学习”。</div>';
  const doingRings = doing.length ? `<div class="rgs">${doing.map(ring).join('')}</div>` : '<p class="empty">所有阶段都学完了。去领域里挑一条前沿路线“跟踪学习”。</p>';
  // 还没有任何方向：资讯空状态和公共区域照常排在最前，三种开始方式接在后面，不再独占一屏
  if (!T.length) return homeAccountHtml() + `<div class="home-flow">${newsSection({ T, un: news, limit: 3 })}${publicSection()}${startBlock()}</div>`;
  return homeAccountHtml()
    + `<div class="m-only home-flow">${newsSection({ T, un: news, limit: 3 })}${publicSection()}${notesSection(recent, 2)}${sugsSection(sugs, 2)}${doingSection(doingRings, doing)}</div>`
    + `<div class="pc-only home-flow">${newsSection({ T, un: news, limit: 5 })}${publicSection()}<div class="g2">${notesSection(recent, 4)}${sugsSection(sugs, 3)}</div>${doingSection(doingCards, doing)}${metroSection(T)}</div>`;
}

/* ---------- 手机：在学圆环（R20 起收进首页折叠区，不再是首屏横滑面板） ---------- */
function ring(x) {
  const isS = x.kind === 'stage', t = x.t;
  const learn = isS ? null : x.r.learn || [], dn = isS ? x.s.prog.n : learn.filter(i => store.isDone(i.id)).length, tot = isS ? x.s.prog.total : learn.length;
  const p = tot ? dn / tot : 0, C = 2 * Math.PI * 29, nw = !isS && M.routeHasNew(x.r.id);
  const href = isS ? `#/t/${t.id}?s=${encodeURIComponent(x.s.id)}` : `#/r/${encodeURIComponent(x.r.id)}`;
  return `<a class="rg" href="${href}" style="--lc:${t.color}"><svg width="72" height="72" viewBox="0 0 72 72" aria-hidden="true"><circle cx="36" cy="36" r="29" fill="none" stroke="var(--line)" stroke-width="5"/>
      <circle cx="36" cy="36" r="29" fill="none" stroke="${t.color}" stroke-width="5" stroke-linecap="round" stroke-dasharray="${(C * p).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 36 36)"/>
      ${nw ? '<circle cx="60" cy="12" r="6" fill="var(--sig)" stroke="var(--card)" stroke-width="2"/>' : ''}<text x="36" y="41" text-anchor="middle" font-size="14" font-weight="600" fill="var(--ink)">${dn}/${tot}</text></svg>
    <span class="rg-t">${esc(isS ? x.s.title : x.r.title)}</span><span class="rg-k"><span>${esc(t.short || t.name)}</span> · <span>${isS ? '理论' : '前沿'}</span></span></a>`;
}
/* ---------- 首页账号卡（R1、R2）：首屏可见；登录入口从设置页搬到这里 ---------- */
// 微信/QQ 只做「诚实未配置」入口：不拼不存在的 OAuth 端点、不发请求，未配置时禁用并解释原因。
const SOCIAL = [{ kind: 'wechat', label: '微信登录', where: '微信开放平台' }, { kind: 'qq', label: 'QQ 登录', where: 'QQ 互联' }];
// 展开态只存内存（重渲染回到 idle）：idle 收起、email 发码、code 输验证码。
export const HOME_ACCOUNT = { step: 'idle', email: '', busy: false, msg: '', msgErr: false, pendingSwitch: '' };
export const homeAccountState = () => HOME_ACCOUNT;
export function resetHomeAccount() {
  HOME_ACCOUNT.step = 'idle'; HOME_ACCOUNT.email = ''; HOME_ACCOUNT.busy = false;
  HOME_ACCOUNT.msg = ''; HOME_ACCOUNT.msgErr = false; HOME_ACCOUNT.pendingSwitch = '';
}
// 手机端登录 UI（v3.4 重设计）。设计意图：
// 1) 主行动唯一且显眼（邮箱验证码），微信/QQ 收成一行次级按钮，不再各占一行解释文字；
// 2) 未配置原因合并成一条可展开的说明，而不是两条永远可见的灰字；
// 3) 表单用标签 + 行内错误 + aria-describedby/role=alert（UX 规则 Forms/A11y）；
// 4) 触控目标 >=44px，输入框 16px 字号避免 iOS 自动缩放。
// 纯渲染、只读 cloud.* 与 HOME_ACCOUNT，可在无 DOM 环境直接调用（单测依赖这一点）。
const socialHtml = () => SOCIAL.map(({ kind, label }) => {
  const cap = cloud.socialCapability(kind), ok = !!(cap && cap.enabled);
  // 未配置时按钮文字保持原样（单测按 label 精确匹配），禁用原因放到统一的说明行。
  return `<button class="btn gh acct-social" data-act="home-social" data-kind="${kind}"${ok ? '' : ' disabled aria-disabled="true"'}>${label}</button>`;
}).join('');
const socialWhyHtml = () => {
  const off = SOCIAL.filter(({ kind }) => {
    const cap = cloud.socialCapability(kind);
    return !(cap && cap.enabled);
  });
  if (!off.length) return '';
  // 每条仍保留原文案（单测逐字匹配），但折进 <details>，默认不占首屏高度。
  const lines = off.map(({ label, where }) => `<p class="small fnt">${label}暂未配置：请管理员在云开发控制台和${where}完成配置；当前可用邮箱验证码登录。</p>`).join('');
  return `<details class="acct-why"><summary class="small fnt">微信 / QQ 登录为什么暂时不能用</summary>${lines}</details>`;
};
const agreeHtml = () => `<label class="ck small acct-agree"><input type="checkbox" id="homeCloudAgree"> <span>我已阅读并同意<a href="#/legal/terms">《用户协议》</a>和<a href="#/legal/privacy">《隐私政策》</a></span></label>`;
// 错误用 role=alert 播报；成功/进行中也用 aria-live，避免只靠视觉。
function homeMsgHtml() {
  if (!HOME_ACCOUNT.msg) return '<p class="small acct-msg" data-account-msg aria-live="polite"></p>';
  const err = HOME_ACCOUNT.msgErr;
  return `<p class="small acct-msg${err ? ' err' : ''}" data-account-msg${err ? ' role="alert"' : ' aria-live="polite"'}>${esc(HOME_ACCOUNT.msg)}</p>`;
}
function homeWarnHtml() {
  if (!HOME_ACCOUNT.pendingSwitch) return '';
  return `<div class="acct-warn" data-account-warn><p class="small note">将退出当前账号并切换到新账号？本机数据不会删除</p>
    <p class="acct-row"><button class="btn sm pri" data-act="home-switch-ok">继续</button><button class="btn sm gh" data-act="home-switch-cancel">取消</button></p></div>`;
}
function emailFormHtml() {
  const busy = HOME_ACCOUNT.busy;
  // 标签用 <label for>，错误用 aria-describedby 指到 #homeEmailErr（UX 规则 Error Placement）。
  return `<form class="acct-form" data-home-form="email" data-home-account novalidate>
      <label class="acct-label" for="homeCloudEmail">邮箱地址</label>
      <input class="acct-input" id="homeCloudEmail" type="email" inputmode="email" autocomplete="email" spellcheck="false"
        placeholder="you@example.com" value="${esc(HOME_ACCOUNT.email)}"${busy ? ' disabled' : ''} aria-describedby="homeEmailHint${HOME_ACCOUNT.msgErr ? ' homeEmailErr' : ''}">
      <p class="small fnt acct-hint" id="homeEmailHint">用邮箱接收 6 位验证码；第一次登录会自动建账号。</p>
      ${agreeHtml()}
      <button class="btn pri acct-submit" data-home-send${busy ? ' disabled' : ''}>${busy ? '正在发送验证码…' : '发送验证码'}</button>
    </form>${homeWarnHtml()}${homeMsgHtml()}`;
}
function codeFormHtml() {
  const busy = HOME_ACCOUNT.busy;
  return `<form class="acct-form" data-home-form="code" data-home-account novalidate>
      <label class="acct-label" for="homeCloudCode">6 位验证码</label>
      <input class="acct-input acct-code" id="homeCloudCode" type="text" inputmode="numeric" autocomplete="one-time-code"
        maxlength="6" placeholder="000000"${busy ? ' disabled' : ''} aria-describedby="homeCodeHint">
      <p class="small fnt acct-hint" id="homeCodeHint">验证码已发到 ${esc(HOME_ACCOUNT.email || '该邮箱')}，通常几分钟内到达。</p>
      <button class="btn pri acct-submit" data-home-verify${busy ? ' disabled' : ''}>${busy ? '正在登录并准备同步…' : '登录'}</button>
      <p class="acct-alt"><button class="lnk small" data-act="home-email">换一个邮箱</button></p>
    </form>${homeMsgHtml()}`;
}
/**
 * 首页账号卡 HTML。纯渲染：只读 cloud.* 的内存状态，不订阅事件、不写存储，可在无 DOM 环境直接调用。
 * 顺序固定为 云端未配置 → 未登录（含内联两步表单）→ 已登录（含同步失败/待解锁/迁移提示）。
 */
export function homeAccountHtml() {
  if (!cloud.available()) {
    return `<section class="card home-account" data-account-card><div class="sh" style="margin:0 0 6px"><h3>账号与云端同步</h3></div>
      <p class="small mut">当前版本还没有接入云端，学习数据和 AI 配置只保存在这台设备上。</p>
      <p><a class="btn gh" href="#/settings">查看设置</a></p></section>`;
  }
  if (!cloud.signedIn()) {
    const st = HOME_ACCOUNT, body = st.step === 'code' ? codeFormHtml() : st.step === 'email' ? emailFormHtml() : '';
    // idle 时整块就是「一个主按钮 + 一行次级方式」；点开后再展开表单，避免首屏堆三个按钮。
    return `<section class="card home-account" data-account-card><div class="acct-head"><h3>登录后同步你的学习进度</h3>
        <p class="small mut">现在只看得到本机数据；登录后进度、笔记和非秘密 AI 配置能在其他设备恢复。API Key 只留本机，不会上传。</p></div>
      ${cloud.justMigrated() ? '<p class="small note">云端服务已更换，请使用同一邮箱登录；本机数据会在确认后同步。</p>' : ''}
      ${st.step === 'idle' ? `<button class="btn pri acct-primary" data-act="home-login"${st.busy ? ' disabled' : ''}>用邮箱登录</button>
        <div class="acct-socials" role="group" aria-label="其他登录方式">${socialHtml()}</div>
        ${socialWhyHtml()}` : ''}
      ${body}</section>`;
  }
  const bind = cloud.accountBinding() || {}, stats = cloud.aiConfigStatus(), rows = [];
  if (cloud.error) rows.push(`<p class="small err" data-account-msg role="alert">同步失败：${esc(cloud.error)}。本机数据仍保留，点击‘立即重试’。</p>
    <p class="acct-row"><button class="btn pri sm" data-act="home-retry">立即重试</button></p>`);
  else rows.push('<p class="small acct-msg" data-account-msg aria-live="polite"></p>');
  if (stats.needsUnlock) rows.push(`<p class="small">已恢复模型方式；输入同步口令后才能解锁 API Key。</p>
    <p class="acct-row"><button class="btn gh sm" data-act="home-unlock">解锁 AI 配置</button></p>`);
  if (cloud.justMigrated()) rows.push('<p class="small note">云端服务已更换，请使用同一邮箱登录；本机数据会在确认后同步。</p>');
  if (AI_MERGED === 'remote') rows.push('<p class="small fnt" data-account-merged>已采用云端较新的模型方式。</p>');
  // m11580：首页不再出现「已登录并同步」这类状态宣告，只留账号本身和必要的异常/急救操作。
  return `<section class="card home-account" data-account-card><div class="acct-head"><h3>${esc(cloud.email() || bind.uid || '当前账号')}</h3>
      <p class="small mut">配置和学习数据按账号隔离。</p></div>
    ${rows.join('')}
    <p class="acct-row acct-actions"><button class="btn sm gh" data-act="home-sync">立即同步</button><button class="btn sm gh" data-act="home-out">退出登录</button></p></section>`;
}
// 只读展示“这次是否采用了云端配置”，不含任何 Key
let AI_MERGED = '';
export const aiMergedFrom = () => AI_MERGED;

/* ---------- 账号 AI 配置（R2）：登录迁移 + 按账号代际恢复，全程不传明文 Key ---------- */
// 登录成功后：把 local.ai 的非秘密方式写成 aiConfig（keyCipher 默认 null，本轮不上传任何 Key）。
// 每次 await 之后都交回 cloud.writeAiConfig(c) 的 check()：登出/换号/刷新的迟到结果会被拒，写不进新账号。
async function migrateAiConfig(login) {
  try {
    const clean = sanitizeLocalAi(await store.localAi());
    if (!clean.provider && !clean.model) return;
    const gen = await accountGeneration(login.account.backend, login.account.uid);
    const prev = store.aiConfig(), prevSame = prev && prev.accountGen === gen ? prev : null;
    const next = toSyncConfig(clean, gen, prevSame ? prevSame.keyCipher : null, Date.now());
    cloud.writeAiConfig(login.session, next);
  } catch (e) { /* 迁移失败不影响登录；代际守卫拦住所有迟到写入 */ }
}
// syncNow 之后按 accountGen 恢复：只恢复非秘密方式；Key 只有用户显式输入同步口令才解锁。
export async function restoreAiConfigFromRemote() {
  const remote = cloud.remoteAiConfig();
  if (!remote || !cloud.signedIn()) return;
  // 先同步取会话快照：await 之后只把这份快照交回 writeAiConfig，绝不再读当时的全局账号，
  // 否则 A 的云端配置可能在换号到 B 之后被写进 B。快照过期时 check() 会直接抛错。
  const snap = cloud.captureBinding(), bind = cloud.accountBinding();
  if (!bind) return;
  try {
    const gen = await accountGeneration(bind.backend, bind.uid);
    const same = restoreSyncConfig(remote, gen);   // 归属判定只在这里做
    if (!same) { cloud.setAiConfigError('云端配置属于其他账号，已忽略'); return; }
    const local = store.aiConfig();
    if (chooseConfig(local, same) === 'remote') {
      cloud.writeAiConfig(snap, toSyncConfig(same, gen, null, Math.max(same.updatedAt || 0, Date.now())));
      AI_MERGED = 'remote';
    }
  } catch (e) { /* 读失败或会话已变：保持本机安全默认，不清空已有选择 */ }
}

/* ---------- 首页账号交互：发码 → 验证码 → 登录后迁移/同步；错误只写卡内提示 ---------- */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OFFLINE = '当前无法连接云端，本机学习数据仍可用；恢复网络后点击‘立即同步’。';
const EXPIRED = '登录已过期，为保护账号数据请重新登录。';
const netOff = () => typeof navigator !== 'undefined' && navigator.onLine === false;
function setMsg(text, isErr = false) { HOME_ACCOUNT.msg = text || ''; HOME_ACCOUNT.msgErr = !!isErr; }
function msgFor(e, fallback) {
  const raw = (e && e.message) || '';
  if (netOff() || /Failed to fetch|NetworkError|Load failed|network/i.test(raw)) return OFFLINE;
  if (/登录已过期/.test(raw)) return EXPIRED;
  if (/账号或后端已改变/.test(raw)) return '账号状态已变化，请重新操作。';
  if (raw.startsWith('发送失败')) return raw + '。检查邮箱或网络后重试。';
  if (raw.startsWith('验证码不对或已过期')) return '验证码不对或已过期，请重新发送验证码。';
  return fallback + (raw ? '：' + raw : '');
}
async function doSend(email) {
  HOME_ACCOUNT.busy = true; setMsg(''); refresh();
  try {
    await cloud.sendCode(email);
    HOME_ACCOUNT.busy = false; HOME_ACCOUNT.step = 'code'; setMsg('');
  } catch (e) { HOME_ACCOUNT.busy = false; setMsg(msgFor(e, '发送失败'), true); }
  refresh();
}
async function doVerify(code) {
  HOME_ACCOUNT.busy = true; setMsg(''); refresh();
  try {
    const login = await cloud.verify(code);
    HOME_ACCOUNT.busy = false;
    await migrateAiConfig(login);
    setMsg('正在同步本机数据…');
    refresh();
    await cloud.syncNow();
    await restoreAiConfigFromRemote();
    resetHomeAccount();
    if (cloud.error) setMsg('同步失败：' + cloud.error + '。本机数据仍保留，点击‘立即重试’。', true);
  } catch (e) {
    HOME_ACCOUNT.busy = false;
    setMsg(msgFor(e, '验证码不对或已过期，请重新发送验证码。'), true);
  }
  refresh();
}
function submitEmail(ev) {
  ev.preventDefault();
  if (HOME_ACCOUNT.busy) return;           // 请求期间禁止重复发码
  const form = ev.currentTarget, input = form.querySelector('#homeCloudEmail');
  const email = String((input && input.value) || HOME_ACCOUNT.email || '').trim();
  const agree = form.parentElement && form.parentElement.querySelector('#homeCloudAgree');
  HOME_ACCOUNT.email = email;
  if (!EMAIL_RE.test(email)) { setMsg('请输入有效邮箱地址', true); refresh(); return; }
  if (!agree || !agree.checked) { setMsg('请先阅读并同意用户协议和隐私政策', true); refresh(); return; }
  // 已有其他账号登录时，先确认再退出（本机数据不删除）
  if (cloud.signedIn()) { HOME_ACCOUNT.pendingSwitch = email; setMsg(''); refresh(); return; }
  doSend(email);
}
function submitCode(ev) {
  ev.preventDefault();
  if (HOME_ACCOUNT.busy) return;           // 请求期间禁止重复 verify
  const input = ev.currentTarget.querySelector('#homeCloudCode');
  const code = String((input && input.value) || '').trim();
  if (!/^\d{6}$/.test(code)) { setMsg('验证码不对或已过期，请重新发送验证码。', true); refresh(); return; }
  doVerify(code);
}
act('home-login', () => {
  if (cloud.signedIn()) { setMsg('已是当前账号，正在检查同步'); refresh(); return; }
  HOME_ACCOUNT.step = 'email'; setMsg(''); HOME_ACCOUNT.pendingSwitch = ''; refresh();
});
act('home-email', () => { HOME_ACCOUNT.step = 'email'; HOME_ACCOUNT.pendingSwitch = ''; setMsg(''); refresh(); });
act('home-switch-cancel', () => { HOME_ACCOUNT.pendingSwitch = ''; setMsg(''); refresh(); });
act('home-switch-ok', async () => {
  const email = HOME_ACCOUNT.pendingSwitch;
  HOME_ACCOUNT.pendingSwitch = '';
  cloud.signOut(); AI_MERGED = '';
  HOME_ACCOUNT.step = 'email'; HOME_ACCOUNT.email = email || HOME_ACCOUNT.email; setMsg('');
  if (email) doSend(email); else refresh();
});
act('home-sync', async () => {
  if (!cloud.signedIn()) { setMsg('登录已过期，为保护账号数据请重新登录。', true); refresh(); return; }
  setMsg('正在同步…'); refresh();
  try { await cloud.syncNow(); await restoreAiConfigFromRemote(); } catch (e) { setMsg(msgFor(e, '同步失败'), true); }
  if (cloud.error) setMsg('同步失败：' + cloud.error + '。本机数据仍保留，点击‘立即重试’。', true); else setMsg('');
  refresh();
});
act('home-retry', async () => {
  if (!cloud.signedIn()) { setMsg('登录已过期，为保护账号数据请重新登录。', true); refresh(); return; }
  setMsg('正在重试…'); refresh();
  try { await cloud.syncNow(); await restoreAiConfigFromRemote(); } catch (e) { setMsg(msgFor(e, '同步失败'), true); }
  if (cloud.error) setMsg('同步失败：' + cloud.error + '。本机数据仍保留，点击‘立即重试’。', true); else setMsg('');
  refresh();
});
// 待解锁：本轮不接同步口令 UI，如实说明 Key 仍只在本机，不上传、不解锁远端密文
act('home-unlock', () => {
  setMsg('同步口令解锁尚未开放：API Key 仍只在本设备保存，不会上传。', false); refresh();
});
act('home-out', () => {
  cloud.signOut(); cloud.clearAiSecrets(); AI_MERGED = ''; resetHomeAccount(); refresh();
});
// 微信/QQ：本轮只解释未配置原因，不发任何请求、不假装成功
act('home-social', el => {
  const kind = el.dataset.kind === 'qq' ? 'qq' : 'wechat';
  const label = kind === 'qq' ? 'QQ 登录' : '微信登录';
  const where = kind === 'qq' ? 'QQ 互联' : '微信开放平台';
  const cap = cloud.socialCapability(kind);
  if (cap && cap.enabled) { setMsg(label + '尚未接入，请联系管理员。', true); refresh(); return; }
  setMsg(`${label}暂未配置：请管理员在云开发控制台和${where}完成配置；当前可用邮箱验证码登录。`, false);
  refresh();
});
document.addEventListener('submit', e => {
  const form = e.target && e.target.closest ? e.target.closest('[data-home-form]') : null;
  if (!form) return;
  if (form.dataset.homeForm === 'email') submitEmail({ preventDefault: () => e.preventDefault(), currentTarget: form });
  else if (form.dataset.homeForm === 'code') submitCode({ preventDefault: () => e.preventDefault(), currentTarget: form });
}, true);
document.addEventListener('input', e => {
  const el = e.target;
  if (el && el.id === 'homeCloudEmail') HOME_ACCOUNT.email = String(el.value || '').trim();
}, true);

// R20：首页不再是横滑面板，“显示更多资讯”在模块内存里记住展开，不写存储
act('home-news-more', () => { NEWS_MORE = true; refresh(); });

// 手机：每个方向一个圆环，圆环 = 理论进度，黄点 = 前沿有新进展
export function ringsHtml(tracks) {
  return tracks.map(t => {
    const st = M.state(t.id), p = st.stages.length ? st.doneStages / st.stages.length : 0, C = 2 * Math.PI * 22;
    const nw = M.routes(t.id).some(r => !r.stopped && M.routeHasNew(r.id));
    return `<a href="#/t/${t.id}"><svg width="58" height="58" viewBox="0 0 58 58" aria-hidden="true"><circle cx="29" cy="29" r="22" fill="none" stroke="#DDE2E8" stroke-width="6"/>
      <circle cx="29" cy="29" r="22" fill="none" stroke="${t.color}" stroke-width="6" stroke-linecap="round" stroke-dasharray="${C * p} ${C}" transform="rotate(-90 29 29)"/>
      ${nw ? '<circle cx="49" cy="9" r="5" fill="#F0B429" stroke="#fff" stroke-width="2"/>' : ''}<text x="29" y="34" text-anchor="middle" font-size="13" font-weight="700" fill="#1B2430">${st.doneStages}/${st.stages.length}</text></svg>
      ${esc(t.short || t.name)}</a>`;
  }).join('');
}

export function stageLabel(id) {
  const f = M.findStage(id); if (f) return `${f.t.short || f.t.name} / ${f.s.title}`;
  const r = M.route(id); if (r) return `${(M.track(r.track) || {}).short || ''} / 前沿：${M.routeName(id)}`;
  return id;
}

export function sugRow(s) {
  return `<div class="sug"><span class="ic">${s.from === 'weekly' ? '周' : 'AI'}</span><div class="bd"><b>${esc(s.title)}</b> ${s.track ? trackTag(s.track) : ''} ${s.route ? routeTag(s.route) : ''}<p>${esc(s.why || '')}</p></div>
    <div class="acts"><button class="btn sm" data-act="sug-view" data-id="${esc(s.id)}">看详情</button><button class="btn sm pri" data-act="sug-apply" data-id="${esc(s.id)}">应用</button><button class="btn sm gh" data-act="sug-drop" data-id="${esc(s.id)}">忽略</button></div></div>`;
}
