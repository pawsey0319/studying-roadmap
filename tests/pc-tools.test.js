import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRequest, validateRequest } from '../src/core/pc-tools.js';
import { createPcPermissions } from '../src/core/pc-permissions.js';
import { createEvidenceLog } from '../src/core/pc-evidence.js';

test('PC schema rejects shell, absolute and traversal paths', () => {
  const base = { requestId: 'r1', grantId: 'g', epoch: 0 };
  assert.throws(() => makeRequest({ ...base, tool: 'command.execute', args: { commandId: 'git-status', path: '.', shell: 'rm -rf /' } }), /UNEXPECTED_ARG/);
  assert.throws(() => makeRequest({ ...base, tool: 'project.read', args: { path: '../secret', maxBytes: 20 } }), /PATH_OUTSIDE_PROJECT/);
  assert.throws(() => makeRequest({ ...base, tool: 'project.read', args: { path: '/tmp/a', maxBytes: 20 } }), /PATH_OUTSIDE_PROJECT/);
  assert.throws(() => makeRequest({ ...base, tool: 'command.execute', args: { commandId: 'unknown', path: '.' } }), /UNKNOWN_COMMAND/);
});

test('permissions separate grants and reject stale epoch', () => {
  let now = 1000;
  const p = createPcPermissions({ root: '/tmp/project', now: () => now });
  assert.throws(() => p.grant('project-read'), /PC_TOOLS_DISABLED/);
  p.enable();
  const s = p.grant('project-read', { ttlMs: 10 });
  assert.throws(() => p.assert('command-execute', s.grants['project-read']), /AUTHORIZATION_REQUIRED/);
  p.assert('project-read', s.grants['project-read']);
  now = 1011;
  assert.throws(() => p.assert('project-read', s.grants['project-read']), /AUTHORIZATION_REQUIRED/);
  const q = p.grant('project-read');
  p.revoke('user');
  assert.throws(() => p.assert('project-read', q.grants['project-read']), /AUTHORIZATION_REQUIRED/);
});

test('evidence redacts root and bounds rows/output', () => {
  const e = createEvidenceLog({ maxEvents: 2 });
  e.append({ requestId: 'r', phase: 'result', tool: 'project.read', root: '/Users/me/project', args: { path: '/Users/me/project/a.txt', maxBytes: 10 }, result: { status: 'ok', stdout: 'secret', stderr: '' } });
  e.append({ requestId: 'r2', phase: 'error', tool: 'x', error: 'x'.repeat(500) });
  e.append({ requestId: 'r3', phase: 'decision', tool: 'x' });
  const rows = e.rows();
  assert.equal(rows.length, 2);
  assert.equal(rows[0].error.length, 300);
  assert.equal(rows[1].args, undefined);
});
