// 本地 PC 工具权限状态机：不触碰文件系统，不持久化授权。
const fail = (code, message = code) => { throw Object.assign(new Error(message), { code }); };
const kinds = new Set(['project-read', 'command-execute']);
const text = (v, n = 200) => String(v ?? '').slice(0, n);
export function createPcPermissions({ root = '', now = Date.now, defaultTtlMs = 15 * 60 * 1000 } = {}) {
  let state = { enabled: false, root: text(root, 1000), epoch: 0, grants: {} };
  const snapshot = () => ({ enabled: state.enabled, root: state.root, epoch: state.epoch, grants: Object.fromEntries(Object.entries(state.grants).map(([k, v]) => [k, { ...v }])) });
  const revoke = (reason = 'revoked') => { state = { ...state, epoch: state.epoch + 1, grants: {}, lastReason: text(reason, 100) }; return snapshot(); };
  return {
    snapshot,
    enable(value = true) { state = { ...state, enabled: !!value }; if (!value) revoke('disabled'); return snapshot(); },
    setRoot(value) { const rootValue = text(value, 1000).trim(); if (!rootValue) fail('ROOT_REQUIRED'); if (rootValue !== state.root) { state = { ...state, root: rootValue }; revoke('root-changed'); } return snapshot(); },
    grant(kind, { ttlMs = defaultTtlMs } = {}) { if (!kinds.has(kind)) fail('UNKNOWN_PERMISSION'); if (!state.enabled || !state.root) fail('PC_TOOLS_DISABLED'); if (!Number.isFinite(ttlMs) || ttlMs <= 0 || ttlMs > 24 * 60 * 60 * 1000) fail('INVALID_TTL'); const id = `${kind}-${state.epoch}-${Math.random().toString(36).slice(2, 10)}`; state.grants = { ...state.grants, [kind]: { grantId: id, kind, epoch: state.epoch, expiresAt: now() + ttlMs } }; return snapshot(); },
    revoke,
    assert(kind, { grantId, epoch } = {}) { if (!kinds.has(kind)) fail('UNKNOWN_PERMISSION'); const g = state.grants[kind]; if (!state.enabled || !g || g.grantId !== grantId || g.epoch !== epoch || now() >= g.expiresAt) fail('AUTHORIZATION_REQUIRED'); return { ...g, root: state.root }; }
  };
}
