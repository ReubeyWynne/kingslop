const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const root = path.resolve(__dirname, '..');
const nav = JSON.parse(fs.readFileSync(path.join(root, '_data/nav.json'), 'utf8'));
const pages = JSON.parse(fs.readFileSync(path.join(root, '_data/pages.json'), 'utf8'));
const source = fs.readFileSync(path.join(root, 'js/common.js'), 'utf8');

class Element {
  constructor(name, attrs = {}) {
    this.name = name;
    this.attrs = { ...attrs };
    this.listeners = {};
    this.children = [];
    this.style = { setProperty(name, value) { this[name] = value; } };
    this.offsetWidth = 281;
    this.clientWidth = 390;
    this.textContent = '';
    this.isConnected = true;
    this.hidden = false;
    const classes = new Set();
    this.classList = {
      add: value => classes.add(value),
      remove: value => classes.delete(value),
      contains: value => classes.has(value),
      toggle: (value, on) => on ? classes.add(value) : classes.delete(value)
    };
  }
  getAttribute(name) { return this.attrs[name] ?? null; }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  removeAttribute(name) { delete this.attrs[name]; }
  hasAttribute(name) { return Object.hasOwn(this.attrs, name); }
  addEventListener(name, callback, options) { (this.listeners[name] ??= []).push(callback); (this.passive ??= new Map()).set(callback, !!options?.passive); }
  removeEventListener(name, callback) { this.listeners[name] = (this.listeners[name] ?? []).filter(fn => fn !== callback); }
  appendChild(child) { this.children.push(child); child.parentNode = this; }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
  querySelectorAll(selector) { return this.children.flatMap(child => [...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector)]); }
  matches(selector) {
    return selector.split(',').some(raw => {
      const s = raw.trim();
      if (s.startsWith('.')) return this.classList.contains(s.slice(1));
      if (s.startsWith('#')) return this.attrs.id === s.slice(1);
      const attr = s.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
      if (attr) return attr[2] === undefined ? this.hasAttribute(attr[1]) : this.getAttribute(attr[1]) === attr[2];
      return s === this.name;
    });
  }
  closest(selector) { return this.matches(selector) ? this : this.parentNode?.closest(selector) ?? null; }
  dispatchEvent(event) { (this.dispatched ??= []).push(event.type); (this.listeners[event.type] ?? []).slice().forEach(fn => fn(event)); return true; }
  focus() { this.owner.activeElement = this; }
}

function setup(current = 'home', reduced = false, options = {}) {
  let time = 0;
  let nextFrame = 0;
  const frames = new Map();
  const timers = new Map();
  const document = new Element('document');
  const html = new Element('html', { 'data-page': pages[current].token, 'data-prev-url': pages[current].swipePrev.url, 'data-next-url': pages[current].swipeNext.url });
  html.scrollTop = 0;
  html.clientHeight = 844;
  html.scrollHeight = 2000;
  document.documentElement = html;
  document.body = new Element('body');
  document.head = new Element('head');
  document.readyState = 'complete';
  document.activeElement = document.body;
  document.appendChild(document.body);
  const ledgerButton = new Element('button', { id: 'ledger-btn' });
  const ledger = new Element('nav', { id: 'ledger' });
  const deck = new Element('dialog', { id: 'page-deck' });
  deck.open = false;
  const element = (name, cls, parent = deck, attrs = {}) => {
    const el = new Element(name, attrs);
    if (cls) el.classList.add(cls);
    parent.appendChild(el);
    return el;
  };
  const shade = element('div', 'deck-shade');
  const panel = element('div', 'deck-panel');
  panel.clientHeight = 844;
  panel.scrollHeight = 844;
  const close = element('button', 'deck-close');
  const groupButtons = ['home', 'events', 'tools'].map(group => element('button', '', deck, { 'data-deck-group': group }));
  const viewport = element('div', 'deck-viewport');
  viewport.scrollLeft = 0;
  const cards = nav.map((n, i) => {
    const card = element('a', 'deck-card', viewport, { 'data-page': pages[n.self].token, 'data-group': n.group, ...(n.self === current ? { 'aria-current': 'page' } : {}) });
    card.offsetLeft = (viewport.clientWidth - card.offsetWidth) / 2 + i * 305;
    card.href = 'https://dey.ci/' + n.tail;
    element('span', 'deck-card-title', card).textContent = n.label;
    element('span', 'deck-card-lede', card).textContent = pages[n.self].metaDesc;
    return card;
  });
  const status = element('span', 'deck-position');
  const previous = element('button', 'deck-prev');
  const next = element('button', 'deck-next');
  const main = new Element('main');
  const input = element('input', '', main);
  const toc = element('nav', '', main, { id: 'toc' });
  const link = element('a', '', main);
  const button = element('button', '', main);
  document.body.appendChild(ledgerButton);
  document.body.appendChild(ledger);
  document.body.appendChild(main);
  document.body.appendChild(deck);
  function own(node) { node.owner = document; node.children.forEach(own); }
  own(document);
  document.getElementById = id => document.querySelector('#' + id);
  document.createElement = name => new Element(name);
  const fire = (target, type, extra = {}) => {
    const event = { target, type, detail: 1, cancelable: true, defaultPrevented: false, ...extra,
      preventDefault() { this.defaultPrevented = true; },
      stopImmediatePropagation() { this.stopped = true; }
    };
    for (let node = target; node; node = node.parentNode) {
      for (const handler of node.listeners[type] ?? []) { handler(event); if (event.stopped) return event; }
    }
    return event;
  };
  viewport.scrollTo = args => { viewport.scrollLeft = args.left; fire(viewport, 'scroll'); fire(viewport, 'scrollend'); };
  deck.showModal = () => { deck.open = true; close.focus(); };
  deck.close = () => { deck.open = false; fire(deck, 'close'); };
  const media = { matches: reduced, addEventListener() {} };
  const compact = { matches: true, addEventListener() {} };
  const storage = new Map();
  const window = new Element('window');
  const location = { href: 'https://dey.ci' + pages[current].canonicalPath, origin: 'https://dey.ci', hash: '', assign(url) { this.href = url; } };
  const entries = [null];
  const history = options.history ? {
    get state() { return entries.at(-1); },
    pushState(state) { entries.push(state); },
    back() { scope.setTimeout(() => { if (entries.length > 1) entries.pop(); fire(window, 'popstate'); }, 0); }
  } : undefined;
  const scope = {
    document, window, location, URL, Intl, console, CustomEvent: class { constructor(type, init = {}) { this.type = type; this.detail = init.detail; this.bubbles = !!init.bubbles; } }, performance: { now: () => time }, navigator: {},
    sessionStorage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) },
    setTimeout: (fn, ms) => { const id = ++nextFrame; timers.set(id, { fn, at: time + ms }); return id; },
    clearTimeout: id => timers.delete(id)
  };
  Object.assign(window, {
    getComputedStyle: card => ({ getPropertyValue: token => {
      const accent = { home: '#F5C851', bearhunt: '#AEC878', vikings: '#E08A3C', swordland: '#E05555', vip: '#C5A3EE', sim: '#88A8F0', kvksg: '#5FC8A6', gear: '#72CBDD', heroes: '#E68AB4', governor: '#86D48A' }[card.getAttribute('data-page')];
      return token === '--signal-line' ? accent + '55' : accent;
    } }),
    I18N: { locale: 'en-GB', tr: (k, fallback) => fallback, onReady: fn => { window.boot = fn; } },
    matchMedia: query => query.includes('reduced') ? media : compact,
    requestAnimationFrame: fn => { const id = ++nextFrame; frames.set(id, fn); return id; },
    cancelAnimationFrame: id => frames.delete(id),
    setTimeout: scope.setTimeout, clearTimeout: scope.clearTimeout,
    scrollTo: args => { html.scrollTop = args.top; },
    innerWidth: 390, innerHeight: 844, history,
    requestIdleCallback() {}
  });
  scope.fetch = () => Promise.resolve({ ok: false });
  for (const file of ['page-deck.js', 'page-chrome.js']) vm.runInNewContext(fs.readFileSync(path.join(root, 'js', file), 'utf8'), scope, { filename: file });
  vm.runInNewContext(source, scope, { filename: 'common.js' });
  window.boot();
  function advance(ms) {
    const end = time + ms;
    while (time < end) {
      time = Math.min(end, time + 16);
      const running = [...frames.values()]; frames.clear(); running.forEach(fn => fn(time));
      for (const [id, timer] of timers) if (timer.at <= time) { timers.delete(id); timer.fn(); }
    }
  }
  const touch = (target, type, x, y = 300, count = 1) => fire(target, type, {
    touches: type === 'touchend' || type === 'touchcancel' ? [] : Array.from({ length: count }, () => ({ clientX: x, clientY: y })),
    changedTouches: [{ clientX: x, clientY: y }]
  });
  function swipe(target, duration, dx = -220, dy = 0, hold = 0) {
    touch(target, 'touchstart', 300);
    for (let i = 1; i <= 10; i++) { advance(duration / 10); touch(target, 'touchmove', 300 + dx * i / 10, 300 + dy * i / 10); }
    advance(hold);
    touch(target, 'touchend', 300 + dx, 300 + dy);
  }
  const selected = () => cards.findIndex(card => card.classList.contains('is-selected'));
  return { deck, panel, shade, entries, viewport, cards, main, input, toc, link, button, ledgerButton, close, status, groupButtons, previous, next, location, media, window, storage, document, fire, touch, swipe, advance, selected, frames };
}

test('an opening swipe browses one neighbour without scheduling animation frames', () => {
  for (const duration of [80, 1200]) {
    const s = setup(); s.swipe(s.main, duration); s.advance(1000);
    assert.equal(s.selected(), 1);
    assert.equal(s.frames.size, 0);
    assert.equal(s.deck.open, true);
    assert.equal(s.location.href, 'https://dey.ci/');
  }
});

test('native scroll position selects the centred cover as the strip moves', () => {
  const s = setup(); s.fire(s.ledgerButton, 'click'); s.advance(1000);
  const index = nav.findIndex(entry => entry.self === 'swordland');
  s.viewport.scrollLeft = 305 * index;
  s.fire(s.viewport, 'scroll');
  assert.equal(s.selected(), index, 'selection follows the strip, so nothing changes when it stops');
  s.fire(s.viewport, 'scrollend');
  assert.equal(s.selected(), index);
  assert.match(s.status.textContent, /Swordland/);
  assert.equal(s.frames.size, 0);
});

test('vertical reading, calculator controls and TOC interactions never open the deck', () => {
  for (const target of ['main', 'input', 'toc', 'link', 'button']) {
    const s = setup(); s.swipe(s[target], 500, target === 'main' ? 20 : -220, target === 'main' ? 220 : 0); s.advance(1000);
    assert.equal(s.deck.open, false, target);
  }
});

test('dragging a cover cannot activate its link; a settled tap can', () => {
  const s = setup(); s.fire(s.ledgerButton, 'click');
  const card = s.cards[0]; s.swipe(card, 1200); s.advance(100);
  s.viewport.scrollLeft = 305; s.fire(s.viewport, 'scroll'); s.fire(s.viewport, 'scrollend');
  assert.equal(s.fire(card, 'click').defaultPrevented, true);
  s.advance(1000);
  const destination = s.cards[s.selected()];
  assert.equal(s.fire(destination, 'click').defaultPrevented, false);
  assert.equal(s.storage.get('bh:deck'), new URL(destination.href).pathname);
});

test('ledger, groups, keyboard and Escape share a modal and restore focus and scroll', () => {
  const s = setup('bear'); s.ledgerButton.focus(); s.document.documentElement.scrollTop = 540;
  s.fire(s.ledgerButton, 'click');
  assert.equal(s.selected(), nav.findIndex(entry => entry.self === 'bear'));
  assert.equal(s.ledgerButton.getAttribute('aria-controls'), 'page-deck');
  s.fire(s.groupButtons[2], 'click'); s.advance(1000);
  const toolIndex = nav.findIndex(entry => entry.group === 'tools');
  assert.equal(s.selected(), toolIndex);
  const url = s.location.href;
  s.fire(s.next, 'keydown', { key: 'ArrowRight' }); s.advance(1000);
  assert.equal(s.selected(), toolIndex + 1);
  assert.equal(s.document.activeElement, s.cards[toolIndex + 1]);
  assert.equal(s.location.href, url);
  s.fire(s.deck, 'cancel');
  assert.equal(s.deck.open, true, 'the sheet slides away before the dialog closes');
  s.advance(1000);
  assert.equal(s.deck.open, false);
  assert.equal(s.document.activeElement, s.ledgerButton);
  assert.equal(s.document.documentElement.scrollTop, 540);
  assert.equal(s.document.documentElement.classList.contains('deck-open'), false);
});

test('the deck tells the guide when it opens and closes', () => {
  const s = setup('bear');
  s.fire(s.ledgerButton, 'click');
  assert.deepEqual(s.document.dispatched, ['deck:open']);
  s.fire(s.deck, 'cancel');
  assert.equal(s.document.dispatched.at(-1), 'deck:close');
});

test('ring browsing works in both directions and reduced motion settles immediately', () => {
  const s = setup('home', true); s.swipe(s.main, 1200, 220);
  assert.equal(s.selected(), nav.length - 1);
  assert.equal(s.frames.size, 0);
  assert.equal(s.deck.open, true);
  s.fire(s.next, 'click');
  assert.equal(s.selected(), 0);
  assert.equal(s.fire(s.cards[0], 'click', { detail: 0 }).defaultPrevented, true);
  assert.equal(s.deck.open, false);
});

test('cancelled and multitouch gestures leave a usable deck and history restores close it', () => {
  const s = setup(); s.touch(s.main, 'touchstart', 300); s.advance(50); s.touch(s.main, 'touchmove', 160);
  s.touch(s.main, 'touchcancel', 160); s.advance(1000);
  assert.equal(s.deck.open, true);
  assert.ok(s.status.textContent);
  s.touch(s.cards[s.selected()], 'touchstart', 200, 300, 2);
  s.touch(s.cards[s.selected()], 'touchend', 200); s.advance(1000);
  s.fire(s.window, 'pageshow', { persisted: true });
  assert.equal(s.deck.open, false);
});

test('all dictionaries carry plain-text deck labels and the template covers the nav data', () => {
  const template = fs.readFileSync(path.join(root, '_includes/page-deck.html'), 'utf8');
  const keys = [...template.matchAll(/data-i18n(?:-key)?="(ev\.deck\.[^"]+)"/g)].map(match => match[1]);
  assert.equal(new Set(keys).size, 6);
  for (const file of fs.readdirSync(path.join(root, 'i18n')).filter(name => name.endsWith('.js'))) {
    const scope = { window: {} };
    vm.runInNewContext(fs.readFileSync(path.join(root, 'i18n', file), 'utf8'), scope);
    const dictionary = Object.values(scope.window.__BH_I18N_DATA)[0];
    for (const key of keys) { assert.ok(dictionary[key], file + ': ' + key); assert.equal(/<[^>]+>/.test(dictionary[key]), false); }
    for (const n of nav) { assert.ok(dictionary[n.labelKey], file + ': ' + n.labelKey); assert.ok(dictionary[n.ledeKey], file + ': ' + pages[n.self].metaDescKey); }
  }
  assert.ok(template.includes('for n in site.data.nav'));
  assert.ok(template.includes('site.data.pages[n.self]'));
  assert.ok(fs.readFileSync(path.join(root, '_layouts/page.html'), 'utf8').includes('include page-deck.html'));
});

test('background taps dismiss and pagehide cleans up synchronously before bfcache freezes', () => {
  const s = setup(); s.fire(s.ledgerButton, 'click'); s.fire(s.status, 'click');
  assert.equal(s.deck.open, false);
  s.fire(s.ledgerButton, 'click');
  s.deck.close = () => { s.deck.open = false; };
  s.fire(s.window, 'pagehide');
  assert.equal(s.document.documentElement.classList.contains('deck-open'), false);
  assert.equal(s.ledgerButton.getAttribute('aria-expanded'), 'false');
});

test('deck touch movement is left to native scrolling and keyboard direction stays physical in RTL', () => {
  const s = setup(); s.fire(s.ledgerButton, 'click');
  s.touch(s.cards[0], 'touchstart', 300);
  const move = s.touch(s.cards[0], 'touchmove', 100);
  assert.equal(move.defaultPrevented, false);
  assert.deepEqual([...s.document.passive.entries()].filter(([fn]) => s.document.listeners.touchmove.includes(fn)).map(([, passive]) => passive), [true], 'an open deck never holds touch scrolling for script');
  s.fire(s.deck, 'cancel');
  assert.deepEqual([...s.document.passive.entries()].filter(([fn]) => s.document.listeners.touchmove.includes(fn)).map(([, passive]) => passive), [false]);
  s.advance(1000);
  s.fire(s.ledgerButton, 'click'); s.advance(1000);
  assert.equal(s.frames.size, 0, 'the sheet runs no frame loop once it has risen');
  s.document.documentElement.setAttribute('dir', 'rtl');
  s.fire(s.next, 'keydown', { key: 'Home' });
  s.fire(s.next, 'keydown', { key: 'ArrowRight' });
  assert.equal(s.selected(), 1);
});

test('deck navigation retains the cover for capture and cleans it on history restore', () => {
  const s = setup();
  s.fire(s.ledgerButton, 'click');
  s.fire(s.cards[1], 'click');
  assert.equal(s.document.documentElement.getAttribute('data-entry'), 'deck');
  s.fire(s.window, 'pagehide');
  assert.equal(s.deck.open, true);
  s.fire(s.window, 'pageshow', { persisted: true });
  assert.equal(s.deck.open, false);
  assert.equal(s.document.documentElement.getAttribute('data-entry'), null);
});

test('modified cover clicks do not mark the current tab as navigating', () => {
  const s = setup();
  s.fire(s.ledgerButton, 'click');
  s.fire(s.cards[1], 'click', { ctrlKey: true });
  assert.equal(s.storage.get('bh:deck'), undefined);
  s.fire(s.window, 'pagehide');
  assert.equal(s.deck.open, false);
});

test('palette selection is declared in CSS without JavaScript colour writes or frame loops', () => {
  const css = fs.readFileSync(path.join(root, 'css/events.css'), 'utf8');
  assert.match(css, /@property --deck-accent/);
  // The ground fades on its own empty layer; the dialog itself and the
  // inherited accent never transition, so a change never repaints or
  // restyles the whole deck frame by frame.
  assert.match(css, /\.deck-ground \{[^}]*transition: background-color 0\.6s ease;/);
  assert.doesNotMatch(css.match(/\.page-deck \{[^}]*\}/)[0], /transition/);
  assert.doesNotMatch(css, /transition:[^;]*--deck-accent/);
  assert.doesNotMatch(css, /\.page-deck:has\(/, 'a :has() rule on the dialog restyles the whole deck on any text change');
  assert.match(css.match(/\.page-deck \{[^}]*\}/)[0], /-webkit-tap-highlight-color: transparent/);
  assert.ok(css.includes('html.deck-settled body > :not(.page-deck) { visibility: hidden; }'));
  assert.ok(css.includes('html.deck-settled, html.deck-settled body { background: #090d14; }'));
  assert.ok(fs.readFileSync(path.join(root, '_includes/page-deck.html'), 'utf8').includes('<div class="deck-ground" aria-hidden="true"></div>'));
  assert.doesNotMatch(css, /^\.deck-card[^{]*is-selected/m, 'covers look the same whichever is selected');
  assert.doesNotMatch(css, /deck-wash/);
  for (const n of nav) {
    assert.ok(css.includes(`.page-deck[data-selected="${pages[n.self].token}"] :is(.deck-ground, .deck-atmosphere, .deck-header, .deck-groups, .deck-footer)`));
    assert.ok(css.includes(`:is(.deck-card, .deck-pip)[data-page="${pages[n.self].token}"] { --deck-accent:`), "each cover and its rail mark carry the page colour");
  }
  assert.doesNotMatch(source, /requestAnimationFrame|cancelAnimationFrame|getComputedStyle/);
  const s = setup(); s.fire(s.ledgerButton, 'click'); s.fire(s.next, 'click');
  assert.equal(s.document.documentElement.getAttribute('data-page'), 'home');
  assert.equal(s.deck.getAttribute('data-selected'), s.cards[s.selected()].getAttribute('data-page'));
  assert.equal(s.deck.style['--deck-accent'], undefined);
});

test('every cover has an ASCII HTML scene with a static fallback and reduced-motion styling', () => {
  const css = fs.readFileSync(path.join(root, 'css/ascii.css'), 'utf8');
  const motionFiles = require('../_data/ascii_motion.json').shared['.ascii-campfire'];
  const motion = motionFiles.map(file => fs.readFileSync(path.join(root, file), 'utf8')).join('\n');
  const head = fs.readFileSync(path.join(root, '_includes/head.html'), 'utf8');
  const scene = fs.readFileSync(path.join(root, '_includes/ascii/deck-scene.html'), 'utf8');
  const template = fs.readFileSync(path.join(root, '_includes/page-deck.html'), 'utf8');
  assert.ok(head.includes('css/ascii.css') && head.includes('css/ascii-frames.css'));
  assert.ok(template.indexOf('deck-card-title') < template.indexOf('class="deck-ascii"'));
  assert.ok(template.includes('include ascii/deck-scene.html'));
  for (const entry of nav) {
    const token = pages[entry.self].token;
    assert.ok(scene.includes(`when '${token}'`));
  }
  assert.equal(/[^\x00-\x7F]/.test(scene), false);
  assert.match(css, /\.deck-ascii \{[\s\S]*?top: 50%;[\s\S]*?left: 50%;/);
  assert.match(css, /prefers-reduced-motion: reduce[\s\S]*animation: none !important/);
  const flame = motion.match(/@keyframes ascii-fire\{([\s\S]*?)\n\}/);
  assert.ok(flame, 'the campfire motion sheets contain the flame keyframes');
  assert.equal([...flame[1].matchAll(/content:/g)].length, 72);
  const campfire = fs.readFileSync(path.join(root, '_includes/ascii/campfire.html'), 'utf8');
  assert.equal([...campfire.matchAll(/class="patch patch-/g)].length, 6);
  assert.equal([...campfire.matchAll(/class="spark"/g)].length, 18);
  assert.ok(campfire.includes('class="logs-back"') && campfire.includes('class="logs-front"'));
  for (const kind of ['crown', 'dice', 'banner']) assert.ok(scene.includes(`ascii-mini--${kind}`));
  assert.ok(scene.includes('include ascii/moon.html') && scene.includes('include ascii/aurora.html'));
  assert.ok(scene.includes('include ascii/campfire.html') && scene.includes('include ascii/forge.html'));
});

test('the opening swipe has to mean it: diagonal, edge, sideways-scrolling and coasting starts never open the deck', () => {
  const diagonal = setup(); diagonal.swipe(diagonal.main, 400, -160, 90); diagonal.advance(1000);
  assert.equal(diagonal.deck.open, false, 'a swipe less than twice as wide as it is tall is reading, not the deck');
  const edge = setup();
  edge.touch(edge.main, 'touchstart', 12);
  for (let i = 1; i <= 10; i++) { edge.advance(30); edge.touch(edge.main, 'touchmove', 12 + 22 * i); }
  edge.touch(edge.main, 'touchend', 232); edge.advance(1000);
  assert.equal(edge.deck.open, false, 'a swipe from the screen edge is the system back gesture');
  const table = setup();
  Object.assign(table.main, { nodeType: 1, scrollWidth: 900, clientWidth: 390 });
  table.window.getComputedStyle = el => ({ overflowX: el === table.main ? 'auto' : 'visible', getPropertyValue: () => '' });
  table.swipe(table.main, 400); table.advance(1000);
  assert.equal(table.deck.open, false, 'a table that scrolls sideways keeps its swipe');
  const coasting = setup();
  coasting.fire(coasting.window, 'scroll'); coasting.advance(100);
  coasting.swipe(coasting.main, 400); coasting.advance(1000);
  assert.equal(coasting.deck.open, false, 'a touch that stops a fling is not a swipe');
});

test('a short pull lets the sheet sink back; a long pull or a flick opens it', () => {
  const short = setup();
  short.swipe(short.main, 600, -70); 
  assert.equal(short.deck.open, true, 'the sheet follows the finger while it is down');
  short.advance(1000);
  assert.equal(short.deck.open, false, 'let go early and the sheet sinks');
  assert.equal(short.document.documentElement.classList.contains('deck-open'), false);
  const flick = setup(); flick.swipe(flick.main, 60, -90); flick.advance(1000);
  assert.equal(flick.deck.open, true, 'a quick flick opens it');
  assert.equal(flick.selected(), 1);
  assert.equal(flick.panel.style.transform, '', 'the sheet rests in place');
  assert.equal(flick.document.documentElement.classList.contains('deck-settled'), true);
});

test('dragging the sheet down past a quarter closes it; a small drag springs back', () => {
  const drag = (s, dy, duration) => {
    const card = s.cards[s.selected()];
    s.touch(card, 'touchstart', 200, 300);
    for (let i = 1; i <= 10; i++) { s.advance(duration / 10); s.touch(card, 'touchmove', 200, 300 + dy * i / 10); }
    s.touch(card, 'touchend', 200, 300 + dy);
  };
  const s = setup(); s.fire(s.ledgerButton, 'click'); s.advance(1000);
  drag(s, 120, 600);
  assert.equal(s.deck.open, true);
  s.advance(1000);
  assert.equal(s.deck.open, true, 'a small slow drag springs back');
  assert.equal(s.panel.style.transform, '');
  assert.equal(s.fire(s.cards[s.selected()], 'click').defaultPrevented, true, 'the drag is not a tap on the cover');
  s.advance(1000);
  drag(s, 320, 600); s.advance(1000);
  assert.equal(s.deck.open, false, 'past a quarter of the screen the sheet goes');
  const flick = setup(); flick.fire(flick.ledgerButton, 'click'); flick.advance(1000);
  drag(flick, 110, 80); flick.advance(1000);
  assert.equal(flick.deck.open, false, 'a flick down closes it from anywhere');
  const sideways = setup(); sideways.fire(sideways.ledgerButton, 'click'); sideways.advance(1000);
  const card = sideways.cards[sideways.selected()];
  sideways.touch(card, 'touchstart', 300, 300);
  for (let i = 1; i <= 10; i++) { sideways.advance(30); sideways.touch(card, 'touchmove', 300 - 20 * i, 300 + 8 * i); }
  sideways.touch(card, 'touchend', 100, 380); sideways.advance(1000);
  assert.equal(sideways.deck.open, true, 'a sideways drag belongs to the strip');
  assert.equal(sideways.panel.style.transform, '');
});

test('Back closes the deck, every other close gives its history entry back, and a cover leaves without one', () => {
  const s = setup('home', false, { history: true });
  s.fire(s.ledgerButton, 'click'); s.advance(1000);
  assert.equal(s.entries.length, 2, 'an open deck holds one entry');
  assert.equal(s.entries.at(-1).pageDeck, true);
  s.entries.pop(); s.fire(s.window, 'popstate'); s.advance(1000);
  assert.equal(s.deck.open, false, 'Back closes it');
  assert.equal(s.entries.length, 1);
  s.fire(s.ledgerButton, 'click'); s.advance(1000);
  s.fire(s.close, 'click'); s.advance(1000);
  assert.equal(s.deck.open, false);
  assert.equal(s.entries.length, 1, 'closing gives the entry back');
  s.fire(s.ledgerButton, 'click'); s.advance(1000);
  const to = s.cards[1];
  s.viewport.scrollLeft = 305; s.fire(s.viewport, 'scroll'); s.fire(s.viewport, 'scrollend'); s.advance(1000);
  assert.equal(s.fire(to, 'click').defaultPrevented, true);
  s.advance(50);
  assert.equal(s.location.href, to.href, 'the cover opens its page');
  assert.equal(s.entries.length, 1, 'from the page the deck opened, not from the deck');
});

test('the sheet comes in from the side the finger swipes towards and leaves the same way', () => {
  const x = s => parseFloat((s.panel.style.transform.match(/translate3d\((-?[\d.]+)px/) || [, '0'])[1]);
  const left = setup();
  left.touch(left.main, 'touchstart', 300);
  for (let i = 1; i <= 5; i++) { left.advance(16); left.touch(left.main, 'touchmove', 300 - 20 * i); }
  assert.ok(x(left) > 0, 'a swipe to the left brings it in from the right');
  assert.equal(x(left), 390 - 90, 'it stays under the finger');
  const right = setup();
  right.touch(right.main, 'touchstart', 100);
  for (let i = 1; i <= 5; i++) { right.advance(16); right.touch(right.main, 'touchmove', 100 + 20 * i); }
  assert.ok(x(right) < 0, 'a swipe to the right brings it in from the left');
  const button = setup(); button.fire(button.ledgerButton, 'click');
  assert.equal(x(button), 390, 'the button brings it in from the right');
  button.advance(1000);
  button.fire(button.close, 'click'); button.advance(48);
  assert.ok(x(button) > 0, 'it leaves the way it came');
});
