#!/usr/bin/env node
import http from 'node:http';
import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { validateRequest, commandSpec, response, protocolError as fail } from '../src/core/pc-tools.js';

const MAX_BODY = 16 * 1024;
// Every component, including ancestors of the root, must be a real directory.
async function noLinks(target) {
  const absolute = path.resolve(target);
  let current = path.parse(absolute).root;
  for (const part of absolute.slice(current.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    const stat = await fs.lstat(current);
    if (stat.isSymbolicLink()) fail('SYMLINK_DENIED');
  }
  return absolute;
}
async function boundedRead(target, maxBytes) {
  const file = await fs.open(target, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile()) fail('REGULAR_FILE_REQUIRED');
    if (stat.size > maxBytes) fail('READ_LIMIT');
    const buffer = Buffer.alloc(maxBytes + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await file.read(buffer, offset, buffer.length - offset, null);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset > maxBytes) fail('READ_LIMIT');
    return buffer.subarray(0, offset).toString('utf8');
  } finally { await file.close(); }
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0, done = false;
    const chunks = [];
    const rejectOnce = error => { if (!done) { done = true; reject(error); } };
    if (Number(req.headers['content-length']) > MAX_BODY) { rejectOnce(Object.assign(new Error('BODY_TOO_LARGE'), { code: 'BODY_TOO_LARGE' })); req.resume(); return; }
    req.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_BODY) { chunks.length = 0; rejectOnce(Object.assign(new Error('BODY_TOO_LARGE'), { code: 'BODY_TOO_LARGE' })); }
      else if (!done) chunks.push(chunk);
    });
    req.on('end', () => {
      if (done) return;
      done = true;
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(Object.assign(new Error('INVALID_JSON'), { code: 'INVALID_JSON' })); }
    });
    req.on('error', rejectOnce);
    req.on('aborted', () => rejectOnce(Object.assign(new Error('REQUEST_ABORTED'), { code: 'REQUEST_ABORTED' })));
  });
}

// Wait for close even after error/kill: a response must not orphan a subprocess.
export function runCommand(spec, cwd, { spawnImpl = spawn, onStart = () => {}, onEnd = () => {} } = {}) {
  return new Promise(resolve => {
    let child, timer, killTimer, failure = '', used = 0;
    const stdout = [], stderr = [];
    const kill = reason => {
      failure ||= reason;
      try { child.kill('SIGTERM'); } catch { /* Already exited. */ }
      killTimer ||= setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* Already exited. */ } }, 100);
    };
    try { child = spawnImpl(spec.argv[0], spec.argv.slice(1), { cwd, shell: false, env: { PATH: '/usr/bin:/bin', LANG: 'C', LC_ALL: 'C', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0' }, stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch { return resolve({ exitCode: null, signal: null, stdout: '', stderr: '', error: 'SPAWN_FAILED' }); }
    const cancel = () => kill('AUTHORIZATION_REQUIRED');
    onStart(cancel);
    const collect = destination => chunk => {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      const room = Math.max(0, spec.maxOutputBytes - used);
      if (room > 0) destination.push(bytes.subarray(0, room));
      used += Math.min(room, bytes.length);
      if (bytes.length > room) kill('OUTPUT_LIMIT');
    };
    child.stdout.on('data', collect(stdout)); child.stderr.on('data', collect(stderr));
    child.once('error', () => kill('SPAWN_FAILED'));
    child.once('close', (exitCode, signal) => {
      clearTimeout(timer); clearTimeout(killTimer); onEnd(cancel);
      // Drop incomplete trailing UTF-8 bytes, rather than expanding them into replacement characters beyond the byte cap.
      const decode = chunks => {
        const bytes = Buffer.concat(chunks);
        let text = new StringDecoder('utf8').write(bytes);
        while (Buffer.byteLength(text) > bytes.length) text = text.slice(0, -1);
        return text;
      };
      resolve({ exitCode, signal, stdout: decode(stdout), stderr: decode(stderr), ...(failure ? { error: failure } : {}) });
    });
    timer = setTimeout(() => kill('COMMAND_TIMEOUT'), spec.timeoutMs);
  });
}

export async function createPcService({ root = process.cwd(), token = randomBytes(32).toString('hex'), origin = 'http://localhost:8000', now = Date.now, grantTtlMs = 15 * 60_000, previewTtlMs = 60_000, hooks = {} } = {}) {
  root = await noLinks(root);
  if (!(await fs.stat(root)).isDirectory()) fail('PROJECT_DIRECTORY_REQUIRED');
  const parsedOrigin = new URL(origin);
  if (!['http:', 'https:'].includes(parsedOrigin.protocol) || parsedOrigin.origin !== origin || origin === 'null') fail('INVALID_ORIGIN');
  if (typeof token !== 'string' || token.length < 24 || token.length > 256 || /\s/.test(token)) fail('INVALID_TOKEN');
  const grants = new Map(), previews = new Map(), active = new Set();
  let epoch = 0;
  const inside = async relative => {
    const target = path.resolve(root, relative);
    if (target !== root && !target.startsWith(root + path.sep)) fail('PATH_OUTSIDE_PROJECT');
    await noLinks(target);
    return target;
  };
  const grantFor = (id, kind, expectedEpoch) => {
    const grant = grants.get(id);
    if (!grant || grant.kind !== kind || grant.epoch !== epoch || expectedEpoch !== epoch || grant.root !== root || now() >= grant.expiresAt) fail('AUTHORIZATION_REQUIRED');
    return grant;
  };
  const revoke = () => { grants.clear(); previews.clear(); epoch++; for (const cancel of active) cancel(); };
  const json = (req, res, code, value) => {
    const headers = { 'content-type': 'application/json', 'cache-control': 'no-store', vary: 'Origin' };
    if (req.headers.origin === origin) Object.assign(headers, { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'POST, OPTIONS' });
    res.writeHead(code, headers); res.end(JSON.stringify(value));
  };
  const server = http.createServer(async (req, res) => {
    let requestId = '';
    const send = (code, value) => json(req, res, code, value);
    try {
      if (!['127.0.0.1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) return send(403, response('', 'denied', null, 'LOOPBACK_REQUIRED'));
      if (req.headers.origin !== origin) return send(403, response('', 'denied', null, 'ORIGIN_DENIED'));
      if (req.method === 'OPTIONS') {
        const headers = String(req.headers['access-control-request-headers'] || '').toLowerCase().split(',').map(x => x.trim()).filter(Boolean);
        if (req.headers['access-control-request-method'] !== 'POST' || headers.some(x => !['authorization', 'content-type'].includes(x))) return send(403, response('', 'denied', null, 'PREFLIGHT_DENIED'));
        return send(204, null);
      }
      const given = Buffer.from(String(req.headers.authorization || ''));
      const expected = Buffer.from(`Bearer ${token}`);
      if (given.length !== expected.length || !timingSafeEqual(given, expected)) return send(401, response('', 'denied', null, 'UNAUTHORIZED'));
      if (req.method !== 'POST' || !['/v1/pc', '/v1/pc/control'].includes(req.url)) return send(404, response('', 'error', null, 'NOT_FOUND'));
      const payload = await readBody(req);
      if (req.url === '/v1/pc/control') {
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) fail('INVALID_CONTROL');
        if (payload.action === 'revoke' || payload.action === 'status') {
          if (Object.keys(payload).some(k => k !== 'action')) fail('INVALID_CONTROL');
          if (payload.action === 'revoke') revoke();
          return send(200, response('', 'ok', { root, epoch, grants: [...grants.values()].filter(g => now() < g.expiresAt) }));
        }
        if (payload.action !== 'grant' || payload.confirmed !== true || !['project-read', 'command-execute'].includes(payload.kind) || Object.keys(payload).some(k => !['action', 'kind', 'confirmed'].includes(k))) fail('INVALID_CONTROL');
        for (const [id, grant] of grants) if (now() >= grant.expiresAt) grants.delete(id);
        if (grants.size >= 100) fail('GRANT_LIMIT');
        const grant = { grantId: randomBytes(18).toString('hex'), kind: payload.kind, epoch, root, expiresAt: now() + grantTtlMs };
        grants.set(grant.grantId, grant);
        return send(200, response('', 'ok', grant));
      }
      const request = validateRequest(payload), data = request.args;
      requestId = request.requestId;
      const kind = request.tool.startsWith('project.') ? 'project-read' : 'command-execute';
      const check = () => grantFor(request.grantId, kind, request.epoch);
      check();
      const cwd = await inside(data.path);
      check();
      if (request.tool === 'command.preview') {
        const directoryStat = await fs.stat(cwd);
        if (!directoryStat.isDirectory()) fail('PROJECT_DIRECTORY_REQUIRED');
        check();
        for (const [id, p] of previews) if (now() >= p.expiresAt) previews.delete(id);
        if (previews.size >= 200) fail('PREVIEW_LIMIT');
        const previewId = randomBytes(18).toString('hex'), expiresAt = now() + previewTtlMs;
        previews.set(previewId, { grantId: request.grantId, epoch, commandId: data.commandId, path: data.path, cwd, dev: directoryStat.dev, ino: directoryStat.ino, expiresAt });
        return send(200, response(requestId, 'ok', { commandId: data.commandId, argv: commandSpec(data.commandId).argv, path: data.path, previewId, expiresAt }));
      }
      let result;
      if (request.tool === 'project.list') {
        const entries = [];
        const directory = await fs.opendir(cwd);
        try { for await (const entry of directory) { entries.push({ name: entry.name, kind: entry.isSymbolicLink() ? 'symlink' : entry.isDirectory() ? 'directory' : 'file' }); if (entries.length === 200) break; } }
        finally { /* for-await closes the directory on completion and break. */ }
        result = { entries };
      } else if (request.tool === 'project.read') result = { text: await boundedRead(cwd, data.maxBytes) };
      else {
        const preview = previews.get(data.previewId);
        if (!preview || preview.grantId !== request.grantId || preview.epoch !== epoch || preview.commandId !== data.commandId || preview.path !== data.path || preview.cwd !== cwd || now() >= preview.expiresAt) fail('PREVIEW_REQUIRED');
        previews.delete(data.previewId); // Consume before ANY asynchronous work; concurrent replay cannot spawn.
        const directoryStat = await fs.stat(cwd);
        if (!directoryStat.isDirectory() || directoryStat.dev !== preview.dev || directoryStat.ino !== preview.ino) fail('PREVIEW_REQUIRED');
        check();
        // Even hardened git status can consult attacker-controlled repository metadata.
        // Fail closed until an isolated Git reader exists; never launch Git in user projects.
        if (data.commandId === 'git-status') fail('GIT_STATUS_DISABLED');
        const spec = commandSpec(data.commandId);
        await noLinks(spec.argv[0]);
        if (!(await fs.stat(spec.argv[0])).isFile()) fail('TRUSTED_EXECUTABLE_REQUIRED');
        await inside(data.path); check();
        if (active.size >= 2) fail('COMMAND_BUSY');
        result = await runCommand({ ...spec, timeoutMs: Math.min(spec.timeoutMs, Math.max(1, check().expiresAt - now())) }, cwd, { onStart: cancel => active.add(cancel), onEnd: cancel => active.delete(cancel) });
      }
      await hooks.beforeResult?.(request);
      await inside(data.path); check();
      return send(200, response(requestId, 'ok', result));
    } catch (error) {
      const code = error.code || 'INVALID_REQUEST';
      const status = ['BODY_TOO_LARGE', 'READ_LIMIT'].includes(code) ? 413 : code === 'AUTHORIZATION_REQUIRED' ? 403 : 400;
      return send(status, response(requestId, status === 403 ? 'denied' : 'error', null, code));
    }
  });
  server.maxHeadersCount = 30;
  server.requestTimeout = 10_000; server.headersTimeout = 10_000;
  return {
    server, root, origin, token,
    async listen(port = 0) {
      await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', () => { server.off('error', reject); resolve(); }); });
      return `http://127.0.0.1:${server.address().port}`;
    },
    async close() { revoke(); server.closeIdleConnections(); await new Promise((resolve, reject) => server.close(e => e ? reject(e) : resolve())); }
  };
}

export async function writeConnectionPreset(file, preset) {
  const directory = path.dirname(path.resolve(file));
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  await noLinks(directory);
  const info = await fs.stat(directory);
  if (info.uid !== process.getuid?.() || (info.mode & 0o077)) fail('PRIVATE_PRESET_DIRECTORY_REQUIRED');
  const temporary = path.join(directory, `.pc-connection-${randomBytes(12).toString('hex')}.json`);
  const handle = await fs.open(temporary, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
  try { await handle.writeFile(JSON.stringify(preset, null, 2) + '\n'); await handle.sync(); }
  finally { await handle.close(); }
  try { await fs.rename(temporary, path.resolve(file)); }
  catch (error) { await fs.unlink(temporary); throw error; }
}
async function main() {
  const service = await createPcService({ root: process.env.LH_PC_ROOT || process.cwd(), token: process.env.LH_PC_TOKEN || undefined, origin: process.env.LH_PC_ORIGIN || undefined });
  try {
    const url = await service.listen(Number(process.env.LH_PC_PORT || 0));
    const presetPath = process.env.LH_PC_CONNECTION || path.join(os.homedir(), '.config', 'learning-hub', 'pc-connection.json');
    await writeConnectionPreset(presetPath, { schema: 'lh-pc-connection/1', url, token: service.token, origin: service.origin });
    process.stdout.write(JSON.stringify({ schema: 'lh-pc-service/1', url, origin: service.origin, root: service.root, connectionFile: presetPath }) + '\n');
    for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => { service.close().catch(() => { process.exitCode = 1; }); });
  } catch (error) { await service.close(); throw error; }
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main().catch(error => { process.stderr.write(`${error.code || error.message}\n`); process.exitCode = 1; });
