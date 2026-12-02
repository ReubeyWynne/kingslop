// The page nav's data and source (js/page-deck.js, _includes/page-nav.html,
// _data/contents.json). Behaviour in a browser is in page-deck-browser-check.cjs.
//
//   node --test .dsh/page-deck-check.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const nav = JSON.parse(read('_data/nav.json'));
const pages = JSON.parse(read('_data/pages.json'));
const contents = JSON.parse(read('_data/contents.json'));
const entries = [contents.home, ...contents.groups.flatMap(g => g.pages)];
const source = read('js/page-deck.js');
const css = read('css/events.css') + '\n' + read('css/themes.css');

function dictionary(lang) {
  const sandbox = { window: {} };
  vm.runInNewContext(read(`i18n/${lang}.js`), sandbox);
  return sandbox.window.__BH_I18N_DATA[lang];
}

test('the contents page lists every page in the ring, and the pages outside it, each once', () => {
  const selves = entries.map(e => e.self);
  assert.equal(new Set(selves).size, selves.length);
  for (const n of nav) assert.ok(selves.includes(n.self), n.self);
  for (const self of ['town', 'priority', 'kingdom', 'island', 'kvkplan']) assert.ok(selves.includes(self), self);
  assert.equal(contents.groups.length, 4);
  for (const e of entries) {
    assert.ok(pages[e.self], e.self);
    assert.match(e.colour, /^#[0-9A-F]{6}$/i, e.self);
    const ring = nav.find(n => n.self === e.self);
    if (ring) assert.equal(e.tail, ring.tail, e.self);
  }
});

test('every label, lede and group note has an English string that matches its fallback', () => {
  const en = dictionary('en');
  for (const e of entries) {
    assert.equal(en[e.labelKey], e.label, e.labelKey);
    assert.equal(en[e.ledeKey], e.lede, e.ledeKey);
  }
  for (const g of contents.groups) {
    assert.equal(en[g.labelKey], g.label, g.labelKey);
    assert.equal(en[g.noteKey], g.note, g.noteKey);
  }
  for (const key of ['nav.title', 'nav.here', 'nav.pill', 'ev.deck.close', 'ev.deck.prev', 'ev.deck.next', 'guide.replay']) assert.ok(en[key], key);
});

test('every mark on the pill has a colour, and every colour matches the contents page', () => {
  for (const n of nav) {
    const token = pages[n.self].token;
    const rule = css.match(new RegExp(`\\.pill-rail i\\[data-page="${token}"\\] \\{ --c: (#[0-9A-F]{6}); \\}`, 'i'));
    assert.ok(rule, token);
    assert.equal(rule[1].toUpperCase(), entries.find(e => e.self === n.self).colour.toUpperCase(), token);
  }
});

test('the nav moves only with CSS transitions and keeps the page scrollable under a swipe', () => {
  assert.doesNotMatch(source, /requestAnimationFrame|\.animate\(|startViewTransition/);
  // The swipe that calls up the pill only listens; it never blocks scrolling.
  const wirePill = source.slice(source.indexOf('function wirePill'), source.indexOf('function wire()'));
  for (const name of ['touchstart', 'touchmove']) assert.match(wirePill, new RegExp(`document\\.addEventListener\\('${name}'[\\s\\S]*?\\}, \\{ passive: true \\}\\)`));
  assert.match(css, /\.page-pill \{[^}]*touch-action: pan-y/);
  assert.match(css, /prefers-reduced-motion: reduce\)[\s\S]*\.page-contents[\s\S]*\.page-pill \{ transition-duration: 0s/);
});

test('the contents page holds history so Back closes it, and the pill and ledger share it', () => {
  assert.match(source, /pushState\(Object\.assign\(\{\}, history\.state, \{ pageContents: true \}\)/);
  assert.match(source, /addEventListener\('popstate'/);
  assert.match(source, /'deck:leave'/);
  assert.match(source, /'nav:pill'/);
  assert.match(source, /return \{ wire: wire, bindTrigger: bindTrigger, scheduleWarm: scheduleWarm, open: openContents, close: closeContents, showPill: showPill \}/);
  const template = read('_includes/page-nav.html');
  assert.match(template, /<dialog id="page-contents"/);
  assert.match(template, /id="page-pill"[^>]* inert>/);
  assert.match(template, /data-guide-replay/);
  assert.match(template, /data-save-slots-open/);
});
