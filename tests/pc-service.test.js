import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createPcService, runCommand, writeConnectionPreset } from '../tools/pc-agent-service.mjs';
import { validateRequest, commandSpec } from '../src/core/pc-tools.js';

const origin = 'http://localhost:8000';
const token = 'test-secret-token-not-for-production';
async function fixture(t, options = {}) {
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'lh-pc-service-')));
  const root = path.join(base, 'project');
  await fs.mkdir(root);
  await fs.writeFile(path.join(root, 'hello.txt'), '你好 PC');
  const service = await createPcService({ root, token, origin, ...options });
  const url = await service.listen();
  t.after(async () => { await service.close(); await fs.rm(base, { recursive: true, force: true }); });
  const post = async (payload, { route = '/v1/pc', headers = {} } = {}) => {
    const result = await fetch(url + route, { method: 'POST', headers: { origin, authorization: `Bearer ${token}`, 'content-type': 'application/json', ...headers }, body: typeof payload === 'string' ? payload : JSON.stringify(payload) });
    return { status: result.status, value: await result.json(), headers: result.headers };
  };
  const control = payload => post(payload, { route: '/v1/pc/control' });
  const grant = async kind => (await control({ action: 'grant', confirmed: true, kind })).value.data;
  const request = (g, tool, args, extra = {}) => ({ schema: 'lh-pc/1', requestId: 'req1', tool, grantId: g.grantId, epoch: g.epoch, args, ...extra });
  return { root, base, service, url, post, control, grant, request };
}

test('execute schema accepts only bounded preview token and rejects oversized identifiers/parameters', () => {
  const request = { schema: 'lh-pc/1', requestId: 'r', grantId: 'g', epoch: 0, tool: 'command.execute', args: { commandId: 'list-files', path: '.', previewId: 'p' } };
  assert.equal(validateRequest(request).args.previewId, 'p');
  assert.throws(() => validateRequest({ ...request, args: { commandId: 'list-files', path: '.' } }), /PREVIEW_REQUIRED/);
  assert.throws(() => validateRequest({ ...request, requestId: 'x'.repeat(101) }), /INVALID_REQUEST/);
  assert.throws(() => validateRequest({ ...request, args: { ...request.args, path: 'x'.repeat(1025) } }), /PATH_REQUIRED/);
  assert.throws(() => validateRequest({ ...request, args: { ...request.args, path: 'x\0' } }), /PATH_REQUIRED/);
  assert.throws(() => validateRequest({ ...request, args: { ...request.args, shell: true } }), /UNEXPECTED_ARG/);
  assert.equal(path.isAbsolute(commandSpec('list-files').argv[0]), true);
});

test('real HTTP denies default access, wrong token, missing/exact Origin and hostile OPTIONS', async t => {
  const f = await fixture(t);
  assert.equal((await f.control({ action: 'status' })).value.data.grants.length, 0);
  const unauthorized = await f.post(f.request({ grantId: 'made-up', epoch: 0 }, 'project.list', { path: '.' }));
  assert.equal(unauthorized.status, 403);
  assert.equal((await f.control({ action: 'grant', kind: 'project-read' })).status, 400);
  assert.equal((await f.post({}, { headers: { authorization: 'Bearer wrong' } })).status, 401);
  for (const badOrigin of ['http://localhost:8000.evil', 'null', 'http://127.0.0.1:8000', '']) {
    const result = await f.post({}, { headers: { origin: badOrigin } });
    assert.equal(result.status, 403);
    assert.equal(result.headers.has('access-control-allow-origin'), false);
    const preflight = await fetch(f.url + '/v1/pc', { method: 'OPTIONS', headers: { origin: badOrigin, 'access-control-request-method': 'POST' } });
    assert.equal(preflight.status, 403);
    assert.equal(preflight.headers.has('access-control-allow-origin'), false);
  }
  const missing = await fetch(f.url + '/v1/pc', { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: '{}' });
  assert.equal(missing.status, 403);
  const preflight = await fetch(f.url + '/v1/pc', { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization,content-type' } });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), origin);
  const badHeaders = await fetch(f.url + '/v1/pc', { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'x-evil' } });
  assert.equal(badHeaders.status, 403);
});

test('real HTTP read/list enforce separate grants, epoch, path components, regular files and byte bounds', async t => {
  const f = await fixture(t);
  const g = await f.grant('project-read');
  const read = (name, maxBytes = 100) => f.post(f.request(g, 'project.read', { path: name, maxBytes }));
  assert.equal((await read('hello.txt')).value.data.text, '你好 PC');
  assert.equal((await f.post(f.request(g, 'project.list', {}))).value.data.entries[0].name, 'hello.txt');
  assert.equal((await read('hello.txt', 3)).value.error, 'READ_LIMIT');
  assert.equal((await read('.')).value.error, 'REGULAR_FILE_REQUIRED');
  assert.equal((await read('../outside')).value.error, 'PATH_OUTSIDE_PROJECT');
  await fs.symlink(path.join(f.root, 'hello.txt'), path.join(f.root, 'same-root-link'));
  assert.equal((await read('same-root-link')).value.error, 'SYMLINK_DENIED');
  await fs.mkdir(path.join(f.root, 'directory'));
  await fs.writeFile(path.join(f.root, 'directory', 'secret'), 'secret');
  await fs.symlink(path.join(f.root, 'directory'), path.join(f.root, 'linked-dir'));
  assert.equal((await read('linked-dir/secret')).value.error, 'SYMLINK_DENIED');
  await fs.symlink(f.root, path.join(f.base, 'root-link'));
  await assert.rejects(createPcService({ root: path.join(f.base, 'root-link'), token, origin }), /SYMLINK_DENIED/);
  assert.equal((await f.post(f.request(g, 'command.preview', { path: '.', commandId: 'list-files' }))).status, 403);
  assert.equal((await f.post(f.request(g, 'project.list', { path: '.' }, { epoch: g.epoch + 1 }))).status, 403);
  await f.control({ action: 'revoke' });
  assert.equal((await read('hello.txt')).status, 403);
});

test('real HTTP execute requires one-time preview bound to grant, epoch, command, path and expiry', async t => {
  let clock = 1000;
  const f = await fixture(t, { now: () => clock, previewTtlMs: 10, grantTtlMs: 100 });
  const g = await f.grant('command-execute');
  const preview = async (grant = g, commandId = 'list-files') => (await f.post(f.request(grant, 'command.preview', { path: '.', commandId }))).value.data;
  const execute = (p, grant = g, overrides = {}) => f.post(f.request(grant, 'command.execute', { path: '.', commandId: 'list-files', previewId: p.previewId, ...overrides }));
  const p = await preview();
  const g2 = await f.grant('command-execute');
  assert.equal((await execute(p, g2)).value.error, 'PREVIEW_REQUIRED');
  assert.equal((await execute(p, g, { path: './' })).value.error, 'PREVIEW_REQUIRED');
  assert.equal((await execute(p, g, { commandId: 'git-status' })).value.error, 'PREVIEW_REQUIRED');
  const attempts = await Promise.all([execute(p), execute(p)]);
  assert.equal(attempts.filter(x => x.value.status === 'ok').length, 1);
  const success = attempts.find(x => x.value.status === 'ok');
  assert.equal(success.value.data.exitCode, 0);
  assert.match(success.value.data.stdout, /hello.txt/);
  assert.equal((await execute(p)).value.error, 'PREVIEW_REQUIRED');
  const subdir = path.join(f.root, 'sub'); await fs.mkdir(subdir);
  const moved = await f.post(f.request(g, 'command.preview', { path: 'sub', commandId: 'list-files' }));
  await fs.rename(subdir, path.join(f.root, 'old-sub')); await fs.mkdir(subdir);
  assert.equal((await execute(moved.value.data, g, { path: 'sub' })).value.error, 'PREVIEW_REQUIRED');
  const expired = await preview(); clock += 10;
  assert.equal((await execute(expired)).value.error, 'PREVIEW_REQUIRED');
  const git = await preview(g, 'git-status');
  assert.equal((await execute(git, g, { commandId: 'git-status' })).value.error, 'GIT_STATUS_DISABLED');
  const revoked = await preview();
  await f.control({ action: 'revoke' });
  assert.equal((await execute(revoked)).status, 403);
  const newGrant = await f.grant('command-execute');
  assert.equal((await execute(revoked, newGrant)).value.error, 'PREVIEW_REQUIRED');
  clock += 101;
  assert.equal((await preview(newGrant)), undefined);
});

test('late read and execute results are suppressed after revocation and expiry', async t => {
  for (const tool of ['project.read', 'command.execute']) {
    let arrive, release;
    const arrived = new Promise(resolve => { arrive = resolve; });
    const gate = new Promise(resolve => { release = resolve; });
    const f = await fixture(t, { hooks: { beforeResult: async request => { if (request.tool === tool) { arrive(); await gate; } } } });
    const g = await f.grant(tool === 'project.read' ? 'project-read' : 'command-execute');
    let args = { path: 'hello.txt', maxBytes: 100 };
    if (tool === 'command.execute') {
      const p = await f.post(f.request(g, 'command.preview', { path: '.', commandId: 'list-files' }));
      args = { path: '.', commandId: 'list-files', previewId: p.value.data.previewId };
    }
    const pending = f.post(f.request(g, tool, args));
    await arrived;
    await f.control({ action: 'revoke' });
    release();
    const result = await pending;
    assert.equal(result.status, 403);
    assert.equal(result.value.data, undefined);
  }
  let clock = 0;
  const f = await fixture(t, { now: () => clock, grantTtlMs: 1, hooks: { beforeResult: async () => { clock = 2; } } });
  const g = await f.grant('project-read');
  assert.equal((await f.post(f.request(g, 'project.read', { path: 'hello.txt', maxBytes: 100 }))).status, 403);
});

test('real HTTP limits raw request bytes and combined execution output', async t => {
  const f = await fixture(t);
  assert.equal((await f.post('x'.repeat(16 * 1024 + 1))).status, 413);
  assert.equal((await f.post('{')).value.error, 'INVALID_JSON');
  for (let i = 0; i < 150; i++) await fs.writeFile(path.join(f.root, `${String(i).padStart(3, '0')}-${'a'.repeat(100)}`), '');
  const g = await f.grant('command-execute');
  const p = await f.post(f.request(g, 'command.preview', { path: '.', commandId: 'list-files' }));
  const result = await f.post(f.request(g, 'command.execute', { path: '.', commandId: 'list-files', previewId: p.value.data.previewId }));
  assert.equal(result.value.data.error, 'OUTPUT_LIMIT');
  assert.ok(Buffer.byteLength(result.value.data.stdout) + Buffer.byteLength(result.value.data.stderr) <= 12000);
});

test('actual child spawn errors, timeout and aggregate bytes cap wait for close and reap child', async () => {
  const cwd = await fs.realpath(os.tmpdir());
  const missing = await runCommand({ argv: ['/definitely/not/an/executable'], timeoutMs: 1000, maxOutputBytes: 100 }, cwd);
  assert.equal(missing.error, 'SPAWN_FAILED');
  let child;
  const spec = { argv: [process.execPath, '-e', "process.on('SIGTERM',()=>{});setInterval(()=>{},1000)"], timeoutMs: 200, maxOutputBytes: 100 };
  const result = await runCommand(spec, cwd, { spawnImpl: (...args) => { child = spawn(...args); return child; } });
  assert.equal(result.error, 'COMMAND_TIMEOUT');
  assert.equal(child.signalCode, 'SIGKILL');
  assert.throws(() => process.kill(child.pid, 0), { code: 'ESRCH' });
  const output = await runCommand({ argv: [process.execPath, '-e', "process.stdout.write('a'.repeat(80));process.stderr.write('b'.repeat(80))"], timeoutMs: 1000, maxOutputBytes: 100 }, cwd);
  assert.equal(output.error, 'OUTPUT_LIMIT');
  assert.ok(Buffer.byteLength(output.stdout) + Buffer.byteLength(output.stderr) <= 100);
  const unicode = await runCommand({ argv: [process.execPath, '-e', "process.stdout.write('你'.repeat(100))"], timeoutMs: 1000, maxOutputBytes: 100 }, cwd);
  assert.equal(unicode.error, 'OUTPUT_LIMIT');
  assert.ok(Buffer.byteLength(unicode.stdout) + Buffer.byteLength(unicode.stderr) <= 100);
  let cancel;
  const pending = runCommand({ argv: [process.execPath, '-e', 'setInterval(()=>{},1000)'], timeoutMs: 5000, maxOutputBytes: 100 }, cwd, { onStart: value => { cancel = value; } });
  cancel();
  assert.equal((await pending).error, 'AUTHORIZATION_REQUIRED');
});

test('connection preset is private; actual CLI writes valid preset without logging token', async t => {
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'lh-pc-cli-')));
  await fs.chmod(base, 0o700);
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const root = path.join(base, 'project'); await fs.mkdir(root);
  const connection = path.join(base, 'private', 'pc-connection.json');
  const child = spawn(process.execPath, ['tools/pc-agent-service.mjs'], { cwd: process.cwd(), env: { ...process.env, LH_PC_ROOT: root, LH_PC_CONNECTION: connection, LH_PC_TOKEN: token, LH_PC_ORIGIN: origin, LH_PC_PORT: '0' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '', errors = '';
  child.stderr.on('data', x => { errors += x; });
  const closed = once(child, 'close');
  t.after(async () => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM'); await closed; });
  const line = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('CLI startup timeout: ' + errors)), 5000);
    child.stdout.on('data', x => { output += x; if (output.includes('\n')) { clearTimeout(timer); resolve(output.split('\n')[0]); } });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('close', () => { clearTimeout(timer); if (!output.includes('\n')) reject(new Error('CLI exited: ' + errors)); });
  });
  assert.equal(line.includes(token), false);
  const preset = JSON.parse(await fs.readFile(connection, 'utf8'));
  assert.equal(preset.schema, 'lh-pc-connection/1');
  assert.match(preset.url, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.equal(preset.token, token);
  assert.equal(preset.origin, origin);
  assert.equal((await fs.stat(connection)).mode & 0o777, 0o600);
  assert.equal((await fs.stat(path.dirname(connection))).mode & 0o777, 0o700);
  const response = await fetch(preset.url + '/v1/pc/control', { method: 'POST', headers: { origin, authorization: `Bearer ${preset.token}` }, body: JSON.stringify({ action: 'status' }) });
  assert.equal(response.status, 200);
  await fs.mkdir(path.join(base, 'public'), { mode: 0o755 });
  await assert.rejects(writeConnectionPreset(path.join(base, 'public', 'preset.json'), preset), /PRIVATE_PRESET_DIRECTORY_REQUIRED/);
  child.kill('SIGTERM');
  await closed;
  assert.equal(errors, '');
});
