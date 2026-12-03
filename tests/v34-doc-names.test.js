// 同步文档名必须满足远端数据库约束 ^[a-z]{2,20}$。
// 回归背景：v3.3 新增的 aiConfig 文档名含大写 C，每台设备每次同步都被 PostgreSQL
// 判 docs_name_check（23514）拒绝，而云端是「整批 upsert，一条失败全部失败」，
// 于是首页长期显示「同步失败」，且失败原因与网络无关、极难自查。
// 这个用例守两件事：① 名单里每个名字都合法；② 旧名不能悄悄回到清单里。
import test from 'node:test';
import assert from 'node:assert/strict';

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
