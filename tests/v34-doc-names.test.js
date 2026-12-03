// 同步文档名必须满足远端数据库约束 ^[a-z]{2,20}$。
// 回归背景：v3.3 新增的 aiConfig 文档名含大写 C，每台设备每次同步都被 PostgreSQL
// 判 docs_name_check（23514）拒绝，而云端是「整批 upsert，一条失败全部失败」，
// 于是首页长期显示「同步失败」，且失败原因与网络无关、极难自查。
// 这个用例守两件事：① 名单里每个名字都合法；② 旧名不能悄悄回到清单里。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { DOC_NAMES, DOCS, validFor } from '../src/core/schema.js';

// 与 cloudbase/schema.sql:13 和 supabase/schema.sql:9 的 check 表达式逐字一致
const REMOTE_NAME_RE = /^[a-z]{2,20}$/;

test('每个同步文档名都满足远端 ^[a-z]{2,20}$ 约束', () => {
  const bad = DOC_NAMES.filter(n => !REMOTE_NAME_RE.test(n));
  assert.deepEqual(bad, [], `这些文档名会被数据库拒绝并导致整批同步失败：${bad.join(', ')}`);
});

test('文档名不重复且都有校验函数', () => {
  assert.equal(new Set(DOC_NAMES).size, DOC_NAMES.length, 'DOC_NAMES 不能有重复项');
  for (const n of DOC_NAMES) {
    assert.equal(typeof DOCS[n], 'function', `${n} 缺少校验函数`);
  }
});

test('账号 AI 配置文档用小写 aiconfig，旧名 aiConfig 已被移出清单', () => {
  assert.ok(DOC_NAMES.includes('aiconfig'), 'aiconfig 必须在同步文档清单里');
  assert.equal(DOC_NAMES.includes('aiConfig'), false, 'aiConfig 含大写，会导致整批同步 400，不得出现在清单里');
  // 旧名不再有校验函数 → validFor 落到兜底 () => false，任何写库前的校验都会拒绝它
  assert.equal(validFor('aiConfig')('cfg', {}), false, '旧名 aiConfig 必须校验失败');
  assert.equal(validFor('aiconfig')('cfg', {}), false, '空对象不是合法 AI 配置');
});

// docs 表有两条 check：name ~ '^[a-z]{2,20}$' 与 data 必须含 e/mt。
// 曾经因为 aiConfig 的大小写让整批 upsert 被拒，所有同步都失败；这里守住名字，
// 同时守住 clients 推上去的文档形状，避免再出现「服务端拒收但本地看起来正常」。
test('同步文档名与 docs 表约束一致，且键名不会退回大写写法', async () => {
  const schema = await readFile(new URL('../src/core/schema.js', import.meta.url), 'utf8');
  const names = [...schema.matchAll(/^ {2}([A-Za-z][A-Za-z0-9]*):/gm)].map(m => m[1]);
  assert.ok(names.length >= 20, '应至少解析到 20 个文档名');
  for (const n of names) {
    assert.match(n, /^[a-z]{2,20}$/, `文档名 ${n} 必须满足 docs.name 的 ^[a-z]{2,20}$ 约束`);
  }
  assert.ok(!names.includes('aiConfig'), '旧名 aiConfig 含大写，必须保持为 aiconfig');
});

// 改名时最容易漏的是「对象属性访问」：D.aiConfig 在改名后是 undefined，
// 一旦有人调用 store.aiConfig() 就会抛 TypeError，而纯函数测试不会碰到这段。
test('store 的 aiConfig 读取器使用新键且不会因缺键抛错', async () => {
  const src = await readFile(new URL('../src/store/index.js', import.meta.url), 'utf8');
  assert.ok(!/D\.aiConfig\b/.test(src), 'D.aiConfig 已不存在，必须用 D.aiconfig');
  assert.ok(/D\.aiconfig/.test(src), '应通过 D.aiconfig 读取');
  // 读取器必须对「文档还没建」的情况返回 null，而不是抛错
  const line = src.split('\n').find(l => l.startsWith('export const aiConfig'));
  assert.ok(line && /\|\| null\s*;?$/.test(line.trim()), 'aiConfig 读取器应对缺键返回 null');
});
