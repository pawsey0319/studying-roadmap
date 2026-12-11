// R20：首页去掉「概览」板块，最新资讯成为第一块内容，公共区域紧随其上提。
// 与 tests/v33-account.test.js 同一套 data: ESM 依赖桩做法：直接执行 src/ui/home.js 的真实代码，
// 不复制实现。断言只看顺序、标记与既有能力是否仍在，不校验文案细节。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const HOME_PATH = new URL('../src/ui/home.js', import.meta.url);

const TRACK = { id: 'llm', name: '大模型', short: '大模型', color: '#3E6BE0', stages: [{ id: 's1', title: '基础', prog: { n: 1, total: 4 } }] };
const ROUTE = { id: 'r1', title: '前沿路线一', from: 's1', follow: 3, stopped: false, learn: [{ id: 'i1', text: '读一篇论文', mode: 'read' }] };
const STAGE = { id: 's1', title: '基础', prog: { n: 1, total: 4 } };
const news = (i, d) => ({ id: 'n' + String(i).repeat(12), t: '资讯' + i, u: 'https://example.com/' + i, d, s: 'example', k: ['llm'], r: [] });

let cached = null;
async function home() {
  if (cached) return cached;
  const actions = new Map();
  // 每个用例可改的桩状态。注意：这里全部是**受控 mock**，不代表真实云登录；
  // 断言只证明 renderHome 的组合顺序与 CTA 契约，不当作“真实登录态视觉通过”。
  const ctx = {
    tracks: true, rows: [news(1, '2026-12-02'), news(2, '2026-12-01')], related: () => 0,
    available: true, signedIn: false, publicOn: true, email: 'learner@example.com',
    binding: { uid: 'mock-uid-1', backend: 'mock' },
    aiStatus: { signedIn: true, hasRemote: false, needsUnlock: false, error: '' }, cloudError: ''
  };

  const deps = {
    '../util.js': { esc: s => String(s ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;') },
    '../model.js': {
      tracks: () => (ctx.tracks ? [TRACK] : []),
      doing: () => (ctx.tracks ? [{ kind: 'stage', t: TRACK, s: STAGE, idx: 1, id: 's1' }] : []),
      unread: () => (ctx.tracks ? ctx.rows.slice() : []),
      news: () => (ctx.tracks ? ctx.rows.slice() : []),
      related: n => ctx.related(n),
      routes: () => [ROUTE],
      routeHasNew: () => true,
      route: () => ROUTE,
      routeName: x => x,
      track: () => TRACK,
      state: () => ({ stages: [STAGE], current: 's1', doneStages: 1 }),
      findStage: () => STAGE,
      invalidate: () => {}
    },
    '../store/index.js': {
      all: () => ({}), ui: () => ({ quizPending: {} }), done: () => ({}), isDone: () => false,
      localAi: async () => null, aiConfig: () => null, putAiConfig: () => {}
    },
    '../core/progress.js': { stageStatus: () => 'now' },
    '../core/mastery.js': { nextItems: () => [] },
    './kit.js': {
      act: (n, f) => actions.set(n, f),
      refresh: () => {},
      newsRow: n => `<li data-nid="${n.id}"><div class="tt"><a href="${n.u}">${n.t}</a></div><div class="meta"><span>${n.d}</span></div></li>`,
      trackTag: () => '<span class="tag">大模型</span>',
      routeTag: () => '<span class="tag">路线</span>',
      PICK: { on: false }
    },
    './suggest.js': { pendingSuggestions: () => [] },
    '../store/cloud.js': Object.defineProperties({
      available: () => ctx.available,
      signedIn: () => ctx.signedIn,
      email: () => (ctx.signedIn ? ctx.email : ''),
      justMigrated: () => false,
      supportsPublic: () => ctx.publicOn,
      socialCapability: () => ({ enabled: false, reason: 'not-configured' }),
      accountBinding: () => (ctx.signedIn ? ctx.binding : null),
      aiConfigStatus: () => ctx.aiStatus
    }, {
      // 真实 cloud.js 用 `if (cloud.error)` 读运行期属性，这里用 getter 保持同样的读取语义
      error: { get: () => ctx.cloudError, enumerable: true }
    }),
    '../core/ai-config.js': {
      sanitizeLocalAi: x => x, toSyncConfig: x => x, restoreSyncConfig: x => x,
      chooseConfig: () => null, accountGeneration: async () => ''
    }
  };

  const document = { addEventListener: () => {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] };
  const window = { addEventListener() {} };

  const key = '__v35Home';
  globalThis[key] = { deps, document, window };
  let source = await readFile(HOME_PATH, 'utf8');
  source = source.replace(/^import (.+) from '([^']+)';$/gm, (_, names, p) => {
    const binding = names.startsWith('* as ') ? names.slice(5) : names;
    return `const ${binding} = globalThis[${JSON.stringify(key)}].deps[${JSON.stringify(p)}];`;
  });
  source = `const { document, window } = globalThis[${JSON.stringify(key)}];\n` + source;
  let mod;
  try { mod = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64')); }
  finally { delete globalThis[key]; }

  cached = { mod, actions, ctx };
  return cached;
}

const sectionOrder = html => [...html.matchAll(/data-home-section="([a-z]+)"/g)].map(m => m[1]);
const sliceBetween = (html, a, b) => {
  const i = html.indexOf(a), j = b ? html.indexOf(b) : html.length;
  return html.slice(i, j < 0 ? html.length : j);
};

/* ---------- 1. R20-A 有方向时：资讯 → 笔记 → 待确认 → 在学 → 线路图（无公共区域） ---------- */
test('R20-A: home sections are news → notes → suggestions → doing, on both ends', async () => {
  const h = await home();
  h.ctx.tracks = true;
  const html = h.mod.renderHome();
  const order = sectionOrder(html);
  assert.equal(order[0], 'news', '第一块内容区必须是最新资讯');
  assert.ok(!order.includes('public'), 'R20-A：首页不再嵌公共区域摘要卡');
  assert.ok(order.indexOf('notes') > order.indexOf('news'), '资讯之后紧接笔记');
  assert.ok(order.indexOf('suggestions') > order.indexOf('notes'), '待确认排在笔记之后');
  assert.ok(order.indexOf('doing') > order.indexOf('suggestions'), '在学信息下沉到页面下方');
  assert.equal(order[order.length - 1], 'metro', '桌面线路图收在最后一个折叠区');
  const mobilePart = sliceBetween(html, 'm-only home-flow', 'pc-only home-flow');
  assert.deepEqual(sectionOrder(mobilePart), ['news', 'notes', 'suggestions', 'doing'], '手机端四块顺序');
  const desktopPart = sliceBetween(html, 'pc-only home-flow');
  assert.deepEqual(sectionOrder(desktopPart), ['news', 'notes', 'suggestions', 'doing', 'metro'], '桌面端五块顺序');
});

/* ---------- 2. 「概览」板块彻底消失，但 metro 能力仍在（折叠） ---------- */
test('R20: the 现在学什么 overview block is gone, metro survives collapsed', async () => {
  const h = await home();
  h.ctx.tracks = true;
  const html = h.mod.renderHome();
  assert.doesNotMatch(html, /现在学什么/, '首页不能再出现「现在学什么」标题块');
  assert.doesNotMatch(html, /<h1>/, '首页顶部不再有概览式大标题');
  assert.match(html, /<details class="home-fold home-metro" data-home-section="metro">/, '线路图搬进折叠区');
  assert.doesNotMatch(html, /home-metro" data-home-section="metro" open/, '线路图默认收起');
  assert.match(html, /各方向的学习线路图/, 'metroSvg 仍在渲染');
});

/* ---------- 3. 既有能力仍在：ring / 笔记 / 待确认入口；账号卡与公共卡已从首页移除 ---------- */
test('R20-A: existing abilities still render (ring, notes, suggestions), no account/public card', async () => {
  const h = await home();
  h.ctx.tracks = true;
  const html = h.mod.renderHome();
  assert.match(html, /class="rg" href="#\/t\/llm\?s=s1"/, '手机在学圆环仍在（收进折叠区）');
  assert.match(html, /class="btn sm gh" href="#\/notes">全部笔记/, '笔记“全部笔记”入口仍在');
  assert.match(html, /class="btn sm gh" href="#\/suggestions">全部待确认/, '待确认“全部待确认”入口仍在');
  // R20-A 替代 V35-ACCOUNT-ORDER / V35-PUBLIC-CTA：两张卡要从组合里删除，而不是靠 CSS 隐藏
  assert.doesNotMatch(html, /data-account-card/, '首页不再渲染账号卡');
  assert.doesNotMatch(html, /home-public-card|data-home-section="public"/, '首页不再渲染公共摘要卡');
  assert.doesNotMatch(html, /登录后同步你的学习进度|最新资讯.*公共区域/, '首页不再有登录/云同步文案');
});

/* ---------- 4. 还没有方向时不能提前返回空页，也不得塞回两张卡 ---------- */
test('R20-A: no-direction home starts with news empty state and the start block', async () => {
  const h = await home();
  h.ctx.tracks = false;
  const html = h.mod.renderHome();
  assert.deepEqual(sectionOrder(html), ['news', 'start'], '没有方向时：资讯 → 三种开始方式');
  assert.match(html, /还没有资讯/, '没有方向时要给出诚实的资讯空状态');
  assert.match(html, /data-act="onboard"/, 'onboard 入口保留');
  assert.match(html, /href="#\/library"/, '路线库入口保留');
  assert.match(html, /href="#\/import"/, '导入入口保留');
  assert.doesNotMatch(html, /data-account-card|home-public-card/, '空态同样不出现两张卡');
});

/* ---------- 5. 旧横滑面板机制已移除 ---------- */
test('R20: horizontal pane machinery (PANES / hseg / hstrip / h-go) is removed', async () => {
  const source = await readFile(HOME_PATH, 'utf8');
  assert.doesNotMatch(source, /const PANES/, 'PANES 面板数组必须删除');
  assert.doesNotMatch(source, /function mobileHome/, '横滑面板渲染函数必须删除');
  assert.doesNotMatch(source, /hstrip/, 'hstrip 容器与滚动联动必须删除');
  assert.doesNotMatch(source, /act\('h-go'/, 'h-go 横滑动作必须删除');
  assert.doesNotMatch(source, /scrollLeft/, '不再靠 scrollLeft 计算选中面板');
  assert.doesNotMatch(source, /\* 0\.9/, '旧的 0.9 宽度换算必须去掉');
});

/* ---------- 6. 资讯顺序：日期优先，related 只排同一天 ---------- */
test('R20: news sorted date-first, related only as same-day tiebreaker', async () => {
  const h = await home();
  h.ctx.tracks = true;
  // 旧但 related=1，新但 related=0：日期优先时「新的」必须在前
  const older = news(1, '2026-11-28'), newer = news(2, '2026-12-02');
  h.ctx.rows = [older, newer];
  h.ctx.related = n => (n === older ? 1 : 0);
  let html = h.mod.renderHome();
  assert.ok(html.indexOf(newer.id) < html.indexOf(older.id), '日期新的排在前面，related 不能越级');
  // 同一天时：related=1 的排前
  const a = news(3, '2026-12-02'), b = news(4, '2026-12-02');
  h.ctx.rows = [a, b];
  h.ctx.related = n => (n === b ? 1 : 0);
  html = h.mod.renderHome();
  assert.ok(html.indexOf(b.id) < html.indexOf(a.id), '同一天内 related 优先');
  // 排序只在副本上做，不能改动 model 返回的数组
  const original = h.ctx.rows.slice();
  h.mod.renderHome();
  assert.deepEqual(h.ctx.rows, original, '排序不能原地修改 model 的数组');
});

/* ---------- 7. 显示更多资讯：模块内存状态，不写存储 ---------- */
test('R20: 显示更多资讯 works from module memory, no storage token', async () => {
  const h = await home();
  h.ctx.tracks = true;
  h.ctx.rows = [1, 2, 3, 4, 5, 6].map(i => news(i, '2026-12-0' + i));
  const before = h.mod.renderHome();
  assert.match(before, /data-act="home-news-more"/, '条数超出预览上限时给出“显示更多资讯”');
  h.actions.get('home-news-more')();
  const after = h.mod.renderHome();
  assert.ok(after.split('data-nid=').length > before.split('data-nid=').length, '展开后条数变多');
  const source = await readFile(HOME_PATH, 'utf8');
  assert.match(source, /let NEWS_MORE = false/, '展开状态放在模块内存');
  assert.doesNotMatch(source, /saveUi|localSet|store\.put\([^)]*more/i, '展开状态不写存储');
});

/* ---------- 8. R20-A：公共摘要卡从首页移除；公共区域入口仍由工作台独立提供 ---------- */
test('R20-A: 首页在任何公共能力组合下都不嵌公共摘要卡，公共入口由工作台独立提供', async () => {
  const h = await home();
  const mainSrc = await readFile(new URL('../src/main.js', import.meta.url), 'utf8');
  for (const tracks of [true, false]) {
    for (const pub of [true, false]) {
      h.ctx.tracks = tracks; h.ctx.publicOn = pub; h.ctx.available = true; h.ctx.signedIn = true;
      const html = h.mod.renderHome();
      assert.doesNotMatch(html, /home-public-card/, `tracks=${tracks} public=${pub}：不得渲染公共摘要卡`);
      assert.doesNotMatch(html, /data-home-section="public"/, `tracks=${tracks} public=${pub}：不得嵌公共区域区块`);
      assert.doesNotMatch(html, /href="#\/public"/, '首页不再内嵌公共区域入口');
    }
  }
  // 公共区域保留为工作台独立一级入口：路由与导航都在 main.js 里，不在首页组合里
  assert.match(mainSrc, /else if \(page === 'public'\)/, '工作台仍有 #/public 路由');
  assert.match(mainSrc, /href="#\/public"/, '导航仍有公共区域入口');
  h.ctx.publicOn = true; h.ctx.tracks = true;
});

/* ---------- 9. R20-A：跨登录/方向/公共能力的负向组合（账号卡与公共卡都不得出现） ---------- */
test('R20-A: 登录/未登录 × 有/无方向 × 公共能力真假，首页都不出两卡且学习区块保留', async () => {
  const h = await home();
  for (const available of [true, false]) {
    for (const signedIn of [true, false]) {
      for (const tracks of [true, false]) {
        for (const pub of [true, false]) {
          h.ctx.available = available; h.ctx.signedIn = signedIn; h.ctx.tracks = tracks; h.ctx.publicOn = pub;
          const html = h.mod.renderHome();
          const tag = `available=${available} signedIn=${signedIn} tracks=${tracks} public=${pub}`;
          assert.doesNotMatch(html, /data-account-card/, `${tag}：不得渲染账号卡`);
          assert.doesNotMatch(html, /home-public-card|data-home-section="public"/, `${tag}：不得渲染公共摘要卡`);
          assert.doesNotMatch(html, /当前版本还没有接入云端/, `${tag}：首页不得另加云同步说明条`);
          assert.match(html, /data-home-section="news"/, `${tag}：资讯仍是第一块内容`);
          if (tracks) {
            assert.match(html, /data-home-section="notes"/, `${tag}：学习区块保留`);
            assert.match(html, /data-home-section="doing"/, `${tag}：在学区块保留`);
          } else {
            assert.match(html, /data-act="onboard"/, `${tag}：无方向开始能力保留`);
          }
        }
      }
    }
  }
  // 删除而非 CSS 隐藏：renderHome 组合里不再调用两张卡的渲染，账号卡实现仍导出给登录门禁复用
  const source = await readFile(HOME_PATH, 'utf8');
  const start = source.indexOf('export function renderHome()');
  const body = source.slice(start, source.indexOf('\n}', start));
  assert.doesNotMatch(body, /homeAccountHtml|publicSection/, '两张卡必须从组合里删除，而不是 CSS 隐藏');
  assert.match(source, /export function homeAccountHtml/, '账号卡实现保留，供登录门禁复用');
  h.ctx.available = true; h.ctx.signedIn = false; h.ctx.tracks = true; h.ctx.publicOn = true;
});

/* ---------- 10. R20-A：未接云时首页也不出现账号卡/说明条 ---------- */
test('R20-A: 未接云首页不渲染账号卡或同步说明条，资讯仍是第一块', async () => {
  const h = await home();
  h.ctx.available = false; h.ctx.signedIn = false; h.ctx.tracks = true; h.ctx.publicOn = true;
  const html = h.mod.renderHome();
  assert.doesNotMatch(html, /data-account-card|当前版本还没有接入云端/, '未接云首页不出现账号卡/说明条');
  assert.equal(sectionOrder(html)[0], 'news', '未接云首页仍从资讯开始');
  assert.match(html, /data-home-section="doing"/, '学习内容照常保留');
  h.ctx.available = true; h.ctx.tracks = true;
});

/* ---------- 11. R20-A：首页不再渲染登录表单，账号卡实现保留给门禁复用 ---------- */
test('R20-A: 首页不再渲染登录表单（即使账号态停在 email 步骤也不出现 #homeCloudEmail）', async () => {
  const h = await home();
  h.ctx.available = true; h.ctx.signedIn = false; h.ctx.tracks = false;
  h.mod.resetHomeAccount();
  h.mod.HOME_ACCOUNT.step = 'email'; h.mod.HOME_ACCOUNT.email = 'a@b.co';
  const html = h.mod.renderHome();
  assert.doesNotMatch(html, /data-home-form="email"|id="homeCloudEmail"|data-home-account/, '首页不再渲染登录表单');
  // 账号函数本身保留给登录门禁复用：同一份卡在这里仍然只出现一次、id 不重复
  const gate = h.mod.homeAccountHtml();
  assert.equal((gate.match(/id="homeCloudEmail"/g) || []).length, 1, '登录页复用同一份账号卡，id 唯一');
  h.mod.resetHomeAccount();
  h.ctx.tracks = true;
});
