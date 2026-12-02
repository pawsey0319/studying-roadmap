// 手机端边缘滑动返回 + 与 Capacitor 返回键共用的唯一返回逻辑。
// 规格：docs/release/v3.3-spec-mobile-nav.md §3
export const EDGE_PX = 24, MIN_DX = 64, RATIO = 1.25, MAX_MS = 500;
let backInFlight = false, bound = false, active = null, pointers = 0;

export function shouldGoBack({ dx, dy, elapsed, moved }) {
  return moved === true && elapsed <= MAX_MS && Math.abs(dx) >= MIN_DX && Math.abs(dx) >= Math.abs(dy) * RATIO;
}

function excluded(target) {
  if (target?.closest('textarea,input,[contenteditable],dialog[open],.deskbar')) return true;
  for (let el = target; el && el !== document.body; el = el.parentElement) {
    const cs = getComputedStyle(el);
    if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && el.scrollWidth > el.clientWidth) return true;
  }
  return false;
}

function hint(on, progress = 0) {
  let el = document.getElementById('edgeBackHint');
  if (on && !el) { el = document.createElement('i'); el.id = 'edgeBackHint'; el.setAttribute('aria-hidden', 'true'); document.body.append(el); }
  if (!el) return;
  el.style.setProperty('--edge-progress', String(Math.max(0, Math.min(1, progress))));
  el.toggleAttribute('data-on', on);
  if (!on) el.remove();
}

function release() { if (active) { hint(false); active = null; } }

// 唯一返回实现：先关临时 UI，再退历史；网页端不退出浏览器，App 端无历史时才退出。
export function goBack({ native = false, canGoBack = false, exitApp } = {}) {
  if (backInFlight) return false;
  const d = [...document.querySelectorAll('dialog[open]')].pop();
  if (d) { d.close(); return true; }
  if (document.body.classList.contains('dw-open')) { document.querySelector('[data-act=agent-close]')?.click(); return true; }
  const qn = document.getElementById('qn');
  if (qn && !qn.hidden) { document.querySelector('[data-act=qn-close]')?.click(); return true; }
  const nonRoot = location.hash && location.hash !== '#/';
  if (nonRoot && (canGoBack || history.length > 1)) {
    backInFlight = true; history.back();
    const done = () => { backInFlight = false; window.removeEventListener('hashchange', done); };
    window.addEventListener('hashchange', done, { once: true });
    setTimeout(() => { backInFlight = false; }, 700);
  } else if (nonRoot) location.hash = '#/';
  else if (native && typeof exitApp === 'function') exitApp();
  return true;
}

export function installEdgeBack() {
  if (bound) return false; bound = true;
  document.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'touch' || !e.isPrimary || excluded(e.target) || pointers) { active = null; return; }
    pointers = 1;
    const left = e.clientX <= EDGE_PX, right = e.clientX >= innerWidth - EDGE_PX;
    if (!left && !right) { active = null; return; }
    active = { x: e.clientX, y: e.clientY, at: performance.now(), moved: false };
  }, { passive: true });
  document.addEventListener('pointermove', e => {
    if (!active || e.pointerType !== 'touch' || !e.isPrimary) return;
    const dx = e.clientX - active.x, dy = e.clientY - active.y, elapsed = performance.now() - active.at;
    if (elapsed > MAX_MS || Math.abs(dy) > Math.abs(dx) * .8) { release(); return; }
    active.moved = Math.abs(dx) >= MIN_DX;
    if (active.moved) { e.preventDefault(); hint(true, Math.abs(dx) / 128); }
  }, { passive: false });
  document.addEventListener('pointerup', e => {
    if (!active || e.pointerType !== 'touch' || !e.isPrimary) { pointers = 0; return; }
    const a = active, dx = e.clientX - a.x, dy = e.clientY - a.y;
    release(); pointers = 0;
    if (shouldGoBack({ dx, dy, elapsed: performance.now() - a.at, moved: a.moved })) goBack();
  }, { passive: true });
  document.addEventListener('pointercancel', () => { pointers = 0; release(); }, { passive: true });
  return true;
}

export function __resetEdgeBackForTest() { bound = false; backInFlight = false; active = null; pointers = 0; }
export function __stateForTest() { return { bound, backInFlight, active: active ? { ...active } : null, pointers }; }
