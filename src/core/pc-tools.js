// PC 受控工具的纯协议定义。协议本身不提供文件或进程权限。
export const PC_SCHEMA = 'lh-pc/1';
export const PC_TOOLS = Object.freeze({
  'project.list': Object.freeze({ permission: 'project-read', input: Object.freeze(['path']), output: 'entries' }),
  'project.read': Object.freeze({ permission: 'project-read', input: Object.freeze(['path', 'maxBytes']), output: 'text' }),
  'command.preview': Object.freeze({ permission: 'command-execute', input: Object.freeze(['commandId', 'path']), output: 'argv' }),
  'command.execute': Object.freeze({ permission: 'command-execute', input: Object.freeze(['commandId', 'path', 'previewId']), output: 'result' })
});
// Executables never resolve through PATH. No caller-controlled argv or shell.
export const PC_COMMANDS = Object.freeze({
  'git-status': Object.freeze({ label: '查看 Git 工作区状态', argv: Object.freeze(['/usr/bin/git', '--no-optional-locks', '-c', 'core.fsmonitor=false', '-c', 'core.untrackedCache=false', '-c', 'core.hooksPath=/dev/null', 'status', '--short', '--ignore-submodules=all']), timeoutMs: 10000, maxOutputBytes: 12000 }),
  'list-files': Object.freeze({ label: '列出项目顶层文件', argv: Object.freeze(['/usr/bin/find', '.', '-maxdepth', '1', '-type', 'f', '-print']), timeoutMs: 5000, maxOutputBytes: 12000 })
});
const fail = (code, message = code) => { throw Object.assign(new Error(message), { code }); };
const boundedString = (v, n) => typeof v === 'string' && v.length > 0 && v.length <= n && !v.includes('\0');
const str = (v, n = 200) => typeof v === 'string' ? v.slice(0, n) : '';
export function toolSpec(tool) {
  if (!Object.prototype.hasOwnProperty.call(PC_TOOLS, tool)) fail('UNKNOWN_TOOL');
  return PC_TOOLS[tool];
}
export function commandSpec(commandId) {
  if (!Object.prototype.hasOwnProperty.call(PC_COMMANDS, commandId)) fail('UNKNOWN_COMMAND');
  return PC_COMMANDS[commandId];
}
function exactKeys(value, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('INVALID_ARGS');
  if (Object.keys(value).some(k => !allowed.includes(k))) fail('UNEXPECTED_ARG');
}
function pathArg(args, required = true) {
  if (args.path === undefined && !required) return '.';
  if (!boundedString(args.path, 1024) || args.path !== args.path.trim()) fail('PATH_REQUIRED');
  const p = args.path;
  if (p.startsWith('/') || p.includes('\\') || p.split('/').includes('..')) fail('PATH_OUTSIDE_PROJECT');
  return p;
}
export function validateRequest(req) {
  exactKeys(req, ['schema', 'requestId', 'tool', 'grantId', 'epoch', 'args']);
  if (req.schema !== PC_SCHEMA || !boundedString(req.requestId, 100) || !boundedString(req.tool, 60)) fail('INVALID_REQUEST');
  toolSpec(req.tool);
  if (!boundedString(req.grantId, 100) || !Number.isSafeInteger(req.epoch) || req.epoch < 0) fail('INVALID_AUTHORIZATION');
  const args = req.args === undefined ? {} : req.args;
  let p;
  if (req.tool === 'project.list') { exactKeys(args, ['path']); p = pathArg(args, false); }
  else if (req.tool === 'project.read') {
    exactKeys(args, ['path', 'maxBytes']); p = pathArg(args);
    if (!Number.isInteger(args.maxBytes) || args.maxBytes < 1 || args.maxBytes > 1024 * 1024) fail('INVALID_MAX_BYTES');
  } else {
    exactKeys(args, req.tool === 'command.execute' ? ['commandId', 'path', 'previewId'] : ['commandId', 'path']);
    p = pathArg(args); commandSpec(args.commandId);
    if (req.tool === 'command.execute' && !boundedString(args.previewId, 100)) fail('PREVIEW_REQUIRED');
  }
  return { schema: PC_SCHEMA, requestId: req.requestId, tool: req.tool, grantId: req.grantId, epoch: req.epoch, args: { ...args, path: p } };
}
export function makeRequest({ requestId, tool, grantId, epoch, args = {} }) {
  return validateRequest({ schema: PC_SCHEMA, requestId, tool, grantId, epoch, args });
}
export function response(requestId, status, data = null, error = '') {
  if (!['ok', 'denied', 'unavailable', 'error'].includes(status)) fail('INVALID_STATUS');
  return { schema: PC_SCHEMA, requestId: str(requestId, 100), status, ...(data == null ? {} : { data }), ...(error ? { error: str(error, 200) } : {}) };
}
export { fail as protocolError };
