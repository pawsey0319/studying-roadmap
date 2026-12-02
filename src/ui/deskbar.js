// 工作台横条：位置按页面 key 保存，避免 render() 重建 nav 后跳回 0。
// 规格：docs/release/v3.3-spec-mobile-nav.md §2
const STORE_KEY = 'lh.deskbar.scroll.v3';
let positions = Object.create(null);
let loaded = false;
let writeRaf = 0;
// 点击某个 tab 后，目标页渲染时即使有历史位置也要把该 tab 居中（规格 §2.2「点击了 tab 时居中」）。
let pendingCenter = '';

function readStore() {
  if (loaded) return;
  loaded = true;
  try {
    const raw = JSON.parse(sessionStorage.getItem(STORE_KEY) || '{}');
    if (raw && typeof raw === 'object') {
      for (const [k, v] of Object.entries(raw)) if (Number.isFinite(v) && v >= 0) positions[k] = Math.round(v);
    }
  } catch (_) { /* 隐私模式/损坏值：使用内存位置 */ }
}
function writeStore() {
  try { sessionStorage.setItem(STORE_KEY, JSON.stringify(positions)); } catch (_) {}
}
function scheduleSave(page, nav) {
  if (writeRaf) cancelAnimationFrame(writeRaf);
  writeRaf = requestAnimationFrame(() => {
    writeRaf = 0; positions[page] = Math.max(0, Math.round(nav.scrollLeft)); writeStore();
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
export function centerBehavior(mq) {
  const m = mq === undefined ? (typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null) : mq;
  return m && m.matches ? 'auto' : 'smooth';
}
export function deskBar(page, tabs = []) {
  return `<nav class="deskbar" data-desk-page="${page}" aria-label="工作台工具"><span class="dk-t">工作台</span>${tabs.map(([k, n]) => `<a class="dk" href="${k === 'home' ? '#/' : '#/' + k}" aria-current="${page === k ? 'page' : 'false'}" data-desk-key="${k}">${n}</a>`).join('')}</nav>`;
}
export function centerTab(nav, tab) {
  // 只对真实存在的元素调用；被替换掉的旧节点没有该方法，直接跳过。
  if (!tab || typeof tab.scrollIntoView !== 'function') return false;
  tab.scrollIntoView({ block: 'nearest', inline: 'center', behavior: centerBehavior() });
  return true;
}
export function afterDeskBar(page) {
  readStore();
  const nav = Array.from(document.querySelectorAll('.deskbar')).find(el => el.dataset.deskPage === page);
  if (!nav) return;
  const active = nav.querySelector('.dk[aria-current="page"]');
  const hasSaved = Object.prototype.hasOwnProperty.call(positions, page);
  const shouldCenter = !hasSaved || pendingCenter === page;
  nav.addEventListener('scroll', () => scheduleSave(page, nav), { passive: true });
  nav.addEventListener('click', e => {
    const tab = e.target.closest('.dk'); if (!tab) return;
    const key = tab.dataset.deskKey;
    if (key && key !== page) pendingCenter = key;
    requestAnimationFrame(() => centerTab(nav, tab));
  }, { passive: true });
  requestAnimationFrame(() => {
    const saved = savedScrollFor(page, nav.scrollWidth - nav.clientWidth);
    if (saved !== null) nav.scrollLeft = saved;
    if (shouldCenter) centerTab(nav, active);
    if (pendingCenter === page) pendingCenter = '';
  });
}
export function __resetDeskbarForTest() { positions = Object.create(null); loaded = false; pendingCenter = ''; writeRaf = 0; }
export function __loadPositionsForTest() { readStore(); return { ...positions }; }
export function __positionsForTest() { return { ...positions }; }
