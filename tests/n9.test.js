// 页面里预取的脚本清单要和 src 下的模块一致，新增模块忘了加会拖慢首屏
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const walk = d => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : p.endsWith('.js') ? [p] : []; });
test('index.html 预取学习端模块，独立后台入口只由 admin.html 加载', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const admin = readFileSync(new URL('../admin.html', import.meta.url), 'utf8');
  const adminEntry = readFileSync(new URL('../src/ui/admin-console.js', import.meta.url), 'utf8');
  const root = fileURLToPath(new URL('..', import.meta.url));
  for (const f of walk(join(root, 'src'))) {
    const rel = f.slice(root.length);
    if (rel === 'src/ui/admin-console.js') {
      assert.ok(!html.includes(rel), '学习端不得预取后台入口');
      assert.ok(admin.includes(`<script type="module" src="${rel}"></script>`));
      continue;
    }
    if (rel === 'src/core/admin-dashboard.js') {
      assert.ok(!html.includes(rel), '学习端不得预取后台专用统计代码');
      assert.match(adminEntry, /\.\.\/core\/admin-dashboard\.js/);
      continue;
    }
    assert.ok(html.includes(`<link rel="modulepreload" href="${rel}">`), rel);
  }
});
