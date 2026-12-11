// 工作台横条（v3.5 R19）：位置按“一级导航 key”保存，重渲染后只恢复、不二次居中。
// 点击规则：所点项已完整可见 → 一次滚动都不做；被遮挡 → 只滚最小必要距离，不再让整行平移。
// 规格：docs/release/v3.5-ui-design.md §A
const STORE_KEY = 'lh.deskbar.scroll.v3';
let positions = Object.create(null);
let loaded = false;
let writeRaf = 0;
// 跨页导航意图：点击时记下被点项和源横条位置，目标页只恢复这一个值（不再启动第二次居中）。
let pendingCenter = null;

function readStore() {
  if (loaded) return;
  loaded = true;
  try {
    const raw = JSON.parse(sessionStorage.getItem(STORE_KEY) || '{}');
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      for (const [k, v] of Object.entries(raw)) if (Number.isFinite(v) && v >= 0) positions[k] = Math.round(v);
    }
  } catch (_) { /* 隐私模式/损坏值：使用内存位置 */ }
}
function writeStore() {
  try { sessionStorage.setItem(STORE_KEY, JSON.stringify(positions)); } catch (_) {}
}
function remember(page, nav) {
  // 被替换掉的旧 nav 的延迟回调不写回存储，否则会把新页面的位置覆盖成旧值。
  if (!nav || nav.isConnected === false) return;
  positions[page] = Math.max(0, Math.round(nav.scrollLeft));
  writeStore();
}
function scheduleSave(page, nav) {
  // F1（t7 复审）：被替换掉的旧 nav 的延迟 scroll 事件不得取消新页面待保存的回调，
  // 否则新页自己的滚动位置会永远落不了盘（取消后只排了一个 remember 会拒绝的帧）。
  if (!nav || nav.isConnected === false) return;
  if (writeRaf) cancelAnimationFrame(writeRaf);
  writeRaf = requestAnimationFrame(() => {
    writeRaf = 0;
    remember(page, nav);
  });
}
// 恢复值：没有保存值返回 null；否则取整并夹在 [0, 最大可滚动距离]，避免超出后浏览器回落。
export function clampScroll(saved, max) {
  if (!Number.isFinite(saved) || saved < 0) return null;
  return Math.max(0, Math.min(Math.round(saved), Math.max(0, Number(max) || 0)));
}
export function savedScrollFor(page, max) {
  return Object.prototype.hasOwnProperty.call(positions, page) ? clampScroll(positions[page], max) : null;
}
// reduced motion 用 auto，否则 smooth；matchMedia 不存在时按普通动效处理。
// 兼容旧 API：v3.5 的横条导航不再调用 smooth，改由 centerTab() 直接赋值。
export function centerBehavior(mq) {
  const m = mq === undefined ? (typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null) : mq;
  return m && m.matches ? 'auto' : 'smooth';
}
export function deskBar(page, tabs = []) {
  return `<nav class="deskbar" data-desk-page="${page}" aria-label="工作台工具"><span class="dk-t">工作台</span>${tabs.map(([k, n]) => `<a class="dk" href="${k === 'home' ? '#/' : '#/' + k}" aria-current="${page === k ? 'page' : 'false'}" data-desk-key="${k}">${n}</a>`).join('')}</nav>`;
}
// 只动 nav 自身的 scrollLeft：不调用 scrollIntoView（它会连带滚动祖先），也不做动画。
// 已完整可见 → 返回 true 且不改位置；被遮挡 → 先算“刚好完整可见”的区间，
// 只有当居中不会把任何原本完整可见的同级项整体推出视口时才居中，否则只滚最小必要距离。
export function centerTab(nav, tab) {
  if (!nav || !tab || nav.isConnected === false || tab.isConnected === false
    || typeof nav.getBoundingClientRect !== 'function'
    || typeof tab.getBoundingClientRect !== 'function') return false;
  const max = Math.max(0, nav.scrollWidth - nav.clientWidth);
  if (max <= 1) { nav.scrollLeft = 0; return true; }
  const box = nav.getBoundingClientRect();
  const left = box.left + (nav.clientLeft || 0);
  const right = left + nav.clientWidth;
  const item = tab.getBoundingClientRect();
  if (item.left >= left - 1 && item.right <= right + 1) return true;
  const current = Math.max(0, nav.scrollLeft);
  // 目标项“完整可见”的 scrollLeft 区间；超宽项退化为左缘对齐。
  let lo = Math.max(0, current + item.right - right);
  let hi = Math.min(max, current + item.left - left);
  if (lo > hi) {
    nav.scrollLeft = clampScroll(current + item.left - left, max);
    return true;
  }
  // 最小必要位移：右边被切就右移到底，左边被切就左移到底。
  const minimal = clampScroll(item.right > right ? current + item.right - right : current + item.left - left, max);
  // 原本完整可见的直接邻项能保留就保留，避免为了居中把邻项推出屏外。
  for (const neighbor of [tab.previousElementSibling, tab.nextElementSibling]) {
    if (!neighbor || typeof neighbor.matches !== 'function' || !neighbor.matches('.dk')) continue;
    const r = neighbor.getBoundingClientRect();
    if (r.left < left - 1 || r.right > right + 1) continue;
    const a = Math.max(lo, current + r.right - right);
    const b = Math.min(hi, current + r.left - left);
    if (a <= b) { lo = a; hi = b; }
  }
  const centered = clampScroll(current + (item.left + item.right) / 2 - (left + right) / 2, max);
  const pick = Math.max(lo, Math.min(centered, hi));
  // 居中是否会把某个“此刻完整可见”的同级项整体推出视口（left<视口左 或 right>视口右）。
  const delta = pick - current;
  let pushesOut = false;
  if (Math.abs(delta) > 0.5) {
    for (const other of nav.querySelectorAll('.dk')) {
      if (other === tab) continue;
      const r = other.getBoundingClientRect();
      if (r.left < left - 1 || r.right > right + 1) continue; // 本来就没完整显示，不管
      const nl = r.left - delta, nr = r.right - delta;
      if (nl < left - 1 || nr > right + 1) { pushesOut = true; break; }
    }
  }
  nav.scrollLeft = pushesOut ? minimal : pick;
  return true;
}
export function afterDeskBar(page) {
  readStore();
  const nav = Array.from(document.querySelectorAll('.deskbar')).find(el => el.dataset.deskPage === page);
  if (!nav) return;
  const active = nav.querySelector('.dk[aria-current="page"]');
  const intent = pendingCenter && pendingCenter.key === page ? pendingCenter : null;
  pendingCenter = null; // 过期意图一并清掉，不污染下一次进入
  nav.addEventListener('scroll', () => scheduleSave(page, nav), { passive: true });
  nav.addEventListener('click', e => {
    if (!e || e.defaultPrevented || (e.button != null && e.button !== 0)) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const tab = e.target && e.target.closest ? e.target.closest('.dk') : null;
    if (!tab || (typeof nav.contains === 'function' && !nav.contains(tab))) return;
    // F1（t7 复审）：页面已经重渲染、旧 nav（或旧 tab）被移出文档时，浏览器仍可能把排队的
    // click 派给它。必须在任何共享副作用之前停住：既不 cancelAnimationFrame 掉新页待保存的回调，
    // 也不写/清 pendingCenter，否则新页会继承旧横条的滚动位置（480 覆盖 300）。
    if (nav.isConnected === false) return;
    if (tab.isConnected === false) return;
    if (writeRaf) { cancelAnimationFrame(writeRaf); writeRaf = 0; }
    centerTab(nav, tab); // 同步做一次必要的可见性修正，不启动任何动画
    remember(page, nav);
    const key = tab.dataset && tab.dataset.deskKey;
    pendingCenter = key && key !== page ? { key, left: nav.scrollLeft } : null;
  }, { passive: true });
  nav.addEventListener('focusin', e => {
    const tab = e.target && e.target.closest ? e.target.closest('.dk') : null;
    if (tab && (typeof nav.contains !== 'function' || nav.contains(tab))) centerTab(nav, tab);
  });
  requestAnimationFrame(() => {
    if (nav.isConnected === false) return;
    const max = Math.max(0, nav.scrollWidth - nav.clientWidth);
    const saved = intent ? clampScroll(intent.left, max) : savedScrollFor(page, max);
    if (max <= 1) nav.scrollLeft = 0;
    else if (saved !== null) nav.scrollLeft = saved; // 恢复分支不再居中
    else centerTab(nav, active); // 只有无历史值时才检查可见性
    remember(page, nav);
  });
}
export function __resetDeskbarForTest() {
  if (writeRaf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(writeRaf);
  positions = Object.create(null); loaded = false; pendingCenter = null; writeRaf = 0;
}
export function __loadPositionsForTest() { readStore(); return { ...positions }; }
export function __positionsForTest() { return { ...positions }; }
