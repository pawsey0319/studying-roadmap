import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { consoleSection, consoleMarkup, metricCounts } from '../src/ui/admin-console.js';

test('独立入口不加载学习外壳，旧书签和发布清单指向新页面', () => {
  const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  const admin = read('admin.html');
  assert.match(admin, /admin-console\.js/);
  assert.doesNotMatch(admin, /src\/main\.js|id="(?:side|mnav|dw|view)"|data-act="agent-open"/);
  assert.match(read('index.html'), /location\.replace\('admin\.html#feedback'\)/);
  assert.match(read('src/main.js'), /link\.href = 'admin\.html'/);
  assert.match(read('.github/workflows/pages.yml'), /cp -r index\.html admin\.html /);
});

test('总览展示真实计数，反馈与候选分别呈现，不复用学习导航', () => {
  const feedback = [{id:'queued', status:'submitted', payload:{material:{note:'<img src=x>', reason:'需检查'}}}, {id:'done', status:'reviewed'}];
  const candidates = [{id:'candidate-1', state:'candidate', summary:'只记录，不发布'}];
  assert.deepEqual(metricCounts(feedback, candidates), [1,1,1]);
  assert.equal(consoleSection('#candidates'), 'candidates');
  assert.equal(consoleSection('#constructor'), 'overview');
  for (const section of ['overview', 'feedback', 'candidates']) {
    const html = consoleMarkup(section, feedback, candidates);
    assert.match(html, new RegExp(`href="#${section}" aria-current="page"`));
    assert.doesNotMatch(html, /学习方向|工作台|学习 Agent|id="(?:side|mnav|dw)"/);
  }
  const inbox = consoleMarkup('feedback', feedback, candidates);
  assert.match(inbox, /&lt;img src=x&gt;/);
  assert.match(inbox, /data-console-action="review-feedback" data-id="queued"/);
  assert.doesNotMatch(inbox, /<img|candidate-1|review-feedback" data-id="done"/);
  const release = consoleMarkup('candidates', feedback, candidates);
  assert.match(release, /data-console-action="review-candidate" data-id="candidate-1"/);
  assert.match(release, /data-console-create/);
  assert.doesNotMatch(release, /data-console-action="(?:approve|release|canary)"|queued/);
});
