// PC 工具证据记录：只保留脱敏、限长摘要，供本地诊断与会话回顾。
const MAX_EVENTS = 200, MAX_TEXT = 2000;
function digest(value) {
  let h = 2166136261;
  for (const ch of String(value ?? '')) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16).padStart(8, '0');
}
const text = (v, n = MAX_TEXT) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ').slice(0, n);
export function redactPath(path, root = '') {
  const p = text(path, 1000), r = text(root, 1000).replace(/[\\/]+$/, '');
  if (r && (p === r || p.startsWith(r + '/') || p.startsWith(r + '\\'))) return p.slice(r.length).replace(/^[\\/]/, '') || '.';
  return p.startsWith('/') ? '[outside-project]' : p;
}
export function createEvidenceLog({ maxEvents = MAX_EVENTS } = {}) {
  let rows = [];
  return {
    append(input = {}) {
      const row = { id: text(input.id || `e${Date.now()}-${rows.length}`, 100), at: Number.isFinite(input.at) ? input.at : Date.now(), requestId: text(input.requestId, 100), phase: text(input.phase, 30), tool: text(input.tool, 60), decision: text(input.decision, 60), permission: input.permission && { kind: text(input.permission.kind, 40), grantId: text(input.permission.grantId, 100), epoch: Number(input.permission.epoch), expiresAt: Number(input.permission.expiresAt) }, args: input.args && { path: redactPath(input.args.path, input.root), commandId: text(input.args.commandId, 80), maxBytes: Number(input.args.maxBytes) || undefined }, result: input.result && { status: text(input.result.status, 20), exitCode: Number.isInteger(input.result.exitCode) ? input.result.exitCode : undefined, stdout: text(input.result.stdout), stderr: text(input.result.stderr), outputHash: digest(`${input.result.stdout || ''}\n${input.result.stderr || ''}`) }, error: text(input.error, 300) };
      rows = [...rows, row].slice(-Math.max(1, maxEvents)); return row;
    },
    rows() { return rows.map(x => ({ ...x, permission: x.permission && { ...x.permission }, args: x.args && { ...x.args }, result: x.result && { ...x.result } })); },
    clear() { rows = []; },
    export() { return { schema: 'lh-pc-evidence/1', rows: this.rows() }; }
  };
}
export const hashEvidence = digest;
