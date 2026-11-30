// Steps every ASCII scene frame by frame in Chromium (DESIGN.md, "Animation quality").
//
//   node .dsh/ascii-capture.cjs            check every scene in the built _site
//   node .dsh/ascii-capture.cjs --frames   also write each frame to .dsh/ascii-preview/
//   node .dsh/ascii-capture.cjs --frames --only=moon,march   just those scenes
//   node .dsh/ascii-capture.cjs --delivery   check when motion CSS is requested
//
// Every CSS animation is paused and moved to the same timestamp, one authored
// frame at a time, so the PNGs are the exact frames a visitor sees, not a
// lossy screen recording. Look at them before pushing a change to a scene.
// The check fails when a scene overflows a phone screen, an emblem leaves the
// centre of its rail, or a scene that should move holds a single frame.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { withBrowser } = require('./lib/browser-harness.cjs');
const motion = require('../_data/ascii_motion.json');

const root = path.resolve('_site');
const output = path.resolve('.dsh/ascii-preview');
const writeFrames = process.argv.includes('--frames');
// --only=march,hearth steps just the scenes whose names start with those words.
const only = (process.argv.find(arg => arg.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);
const deliveryOnly = process.argv.includes('--delivery');
const media = '(prefers-reduced-motion: no-preference)';

function waitForMotion(page, files) {
  return page.waitForFunction(({ files, media }) => {
    const loaded = new Set(Array.from(document.querySelectorAll('link[rel="stylesheet"]'))
      .filter(link => link.sheet?.media.mediaText === media)
      .map(link => new URL(link.href).pathname.slice(1)));
    return files.every(file => loaded.has(file));
  }, { files, media });
}

function motionRequests(page) {
  const files = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname.slice(1);
    if (/^css\/ascii-frames.*-motion-.*\.css$/.test(path)) files.push(path);
  });
  return files;
}

async function openDeck(page) {
  await page.waitForFunction(() => document.querySelector('#ledger-btn').getAttribute('aria-controls') === 'page-deck');
  await page.locator('#ledger-btn').click();
  await page.locator('#page-deck[open]').waitFor();
}

async function checkDelivery(browser, base) {
  const shared = motion.shared;
  const campfire = shared['.ascii-campfire'];
  const ambient = shared['.ascii-ambient'];
  const hearth = shared['.ascii-hearth'];
  const firstView = [...campfire, ...ambient];
  const viewport = { width: 1024, height: 900 };
  const url = base + '/?lang=en';
  const page = await browser.newPage({ viewport, reducedMotion: 'no-preference' });
  const requests = motionRequests(page);
  const flame = page.locator('.ascii-home-hero .ascii-campfire .flame');
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route(url => campfire.includes(url.pathname.slice(1)), async route => {
    await gate;
    await route.continue();
  });
  try {
    await Promise.all([
      page.waitForRequest(request => campfire.includes(new URL(request.url()).pathname.slice(1))),
      page.goto(url, { waitUntil: 'domcontentloaded' })
    ]);
    await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length > 0);
    const still = await flame.evaluate(el => getComputedStyle(el, '::before').content);
    assert.ok(still.length > 2 && still !== 'none', 'the fire paints before its motion arrives');
    assert.equal(await page.evaluate(() => document.getAnimations().some(a => a.animationName === 'ascii-fire')), false);
  } finally {
    release();
  }
  await waitForMotion(page, firstView);
  assert.deepEqual([...requests].sort(), [...firstView].sort(), 'the closed deck and offscreen hearth request nothing');
  await page.waitForFunction(() => document.getAnimations().some(a => a.animationName === 'ascii-fire'));

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('.ascii-hearth').scrollIntoViewIfNeeded();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.deepEqual([...requests].sort(), [...firstView].sort(), 'reducing motion stops new requests on scroll');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await waitForMotion(page, hearth);
  assert.deepEqual([...requests].sort(), [...firstView, ...hearth].sort(), 'scrolling fetches the hearth and nothing else');

  await openDeck(page);
  const deckFiles = await page.locator('#page-deck').evaluate((deck, shared) =>
    Object.entries(shared).flatMap(([selector, files]) => deck.querySelector(selector) ? files : []), shared);
  await waitForMotion(page, deckFiles);
  assert.deepEqual([...requests].sort(), [...new Set([...firstView, ...hearth, ...deckFiles])].sort(),
    'opening the deck fetches its covers without downloading any sheet twice');
  await page.close();

  const reduced = await browser.newPage({ viewport, reducedMotion: 'reduce' });
  const reducedRequests = motionRequests(reduced);
  await reduced.goto(url);
  await reduced.locator('.ascii-hearth').scrollIntoViewIfNeeded();
  await openDeck(reduced);
  await reduced.evaluate(() => new Promise(resolve => window.__bhAfterPaint(() => requestAnimationFrame(resolve))));
  assert.deepEqual(reducedRequests, [], 'reduced motion never fetches keyframes, even on scroll or deck open');
  const content = await reduced.locator('.deck-card.is-selected .ascii-campfire .flame')
    .evaluate(el => getComputedStyle(el, '::before').content);
  assert.ok(content.length > 2 && content !== 'none', 'the reduced-motion cover retains its still');
  await reduced.close();

  const narrow = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'no-preference' });
  const narrowRequests = motionRequests(narrow);
  const helm = narrow.locator('.sheet-hero .ascii-mini--helm');
  await narrow.goto(base + '/heroes/?lang=en');
  await waitForMotion(narrow, ambient);
  assert.equal(await helm.isVisible(), false);
  assert.deepEqual(narrowRequests, ambient, 'the phone layout does not fetch its hidden hero scene');
  await narrow.setViewportSize(viewport);
  await helm.scrollIntoViewIfNeeded();
  await waitForMotion(narrow, shared['.ascii-mini--helm']);
  await narrow.close();
  console.log('ASCII delivery: first-paint still, visible and hidden scenes, deck loading, and reduced motion');
}

// [name, page, selector, seconds per authored frame, frames in one loop, widths]
// Widths default to the two phone widths. A scene the page hides on a phone
// (the sheet pages put the planner first there) is stepped where it shows.
const scenes = [
  ['campfire', '/', '.ascii-home-hero .ascii-campfire', 1 / 12, 72],
  ['hearth', '/bear-hunt/', '.ascii-hearth', 1 / 6, 36],
  ['aurora', '/bear-hunt/', '.ascii-mini--aurora', 1 / 6, 178],
  ['forge', '/bear-hunt/', '.ascii-rewards-intro .ascii-forge', 0.1, 24],
  ['charm', '/vikings-vengeance/guide/', '.ascii-mini--charm', 0.2, 32],
  ['march', '/vikings-vengeance/guide/', '.ascii-march-band', 1 / 8, 96],
  ['banner', '/swordland-showdown/', '.ascii-mini--banner', 0.15, 24],
  ['castle', '/castle-battle/', '.castle-heading .ascii-mini--castle', 1 / 12, 733],
  ['castle-card', '/castle-battle/', '.deck-card.is-selected .ascii-mini--castle', 1 / 12, 733],
  ['crown', '/vip-calculator/', '.ascii-mini--crown', 0.25, 32],
  ['dice', '/battle-simulator/', '.ascii-mini--dice', 0.224, 25],
  ['moon', '/events/', '.ascii-mini--moon', 19.6 / 112, 112],
  ['moon-card', '/events/', '.deck-card.is-selected .ascii-mini--moon', 19.6 / 112, 112],
  ['helm', '/heroes/', '.ascii-mini--helm', 0.25, 32, [1024]],
  ['seal', '/governor-gear/', '.ascii-mini--seal', 0.25, 32, [1024]],
  ['tome', '/masters/', '.ascii-mini--tome', 1 / 6, 48, [1024]],
  ['keep', '/buildings/', '.ascii-mini--keep', 0.15, 40],
  ['flask', '/research/', '.ascii-mini--flask', 0.15, 40, [1024]],
];

withBrowser({ root }, async ({ browser, origin: base }) => {
  if (deliveryOnly || (!only.length && !process.argv.includes('--moon') && !process.argv.includes('--castle'))) await checkDelivery(browser, base);
  if (deliveryOnly) return;
  const failures = [];

  const phones = [320, 390];
  for (const width of [...new Set(scenes.flatMap(scene => scene[5] || phones))]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2 });
    for (const [name, url, selector, period, count] of scenes.filter(scene =>
      (!process.argv.includes('--moon') || scene[0].startsWith('moon')) &&
      (!process.argv.includes('--castle') || scene[0].startsWith('castle')) &&
      (scene[5] || phones).includes(width) &&
      (!only.length || only.some(prefix => scene[0].startsWith(prefix))))) {
      const page = await context.newPage();
      const destination = new URL(url, base); destination.searchParams.set('lang', 'en');
      await page.goto(destination.href, { waitUntil: 'networkidle' });
      await page.evaluate(() => document.fonts.ready);
      if (name.endsWith('-card')) {
        await page.waitForFunction(() => document.querySelector('#ledger-btn').getAttribute('aria-controls') === 'page-deck');
        await page.locator('#ledger-btn').click();
        await page.waitForFunction(token => document.querySelector('.deck-card.is-selected')?.dataset.page === token, name === 'castle-card' ? 'castle' : 'kvksg');
      }
      await page.addStyleTag({ content: '.topbar, .toc { visibility: hidden !important; }' });
      // Open the collapsed section the scene sits in.
      await page.evaluate(selector => {
        document.querySelector(selector)?.closest('section')?.querySelector('.section-toggle[aria-expanded="false"]')?.click();
      }, selector);
      const scene = page.locator(selector).first();
      await scene.scrollIntoViewIfNeeded();
      // Wait only for the parts that draw this scene, including a band with
      // several copies of the same layer.
      const sheets = await scene.evaluate((element, shared) => Object.entries(shared)
        .flatMap(([selector, files]) => element.matches(selector) || element.querySelector(selector) ? files : []), motion.shared);
      assert.ok(sheets.length, `No motion sheets for ${name}`);
      await waitForMotion(page, sheets);
      await page.evaluate(() => document.getAnimations().forEach(animation => animation.pause()));

      const fit = await scene.evaluate(element => {
        const box = element.getBoundingClientRect();
        const rail = element.closest('.ascii-motif-rail, .deck-ascii');
        const railBox = rail && rail.getBoundingClientRect();
        return { left: box.left, right: box.right, width: innerWidth, skew: railBox ? (box.left - railBox.left) - (railBox.right - box.right) : 0 };
      });
      if (fit.left < -0.5 || fit.right > fit.width + 0.5) failures.push(`${name} @${width}px: overflows the screen (${fit.left.toFixed(1)} to ${fit.right.toFixed(1)})`);
      if (Math.abs(fit.skew) > 1) failures.push(`${name} @${width}px: sits ${fit.skew.toFixed(1)}px off the centre of its rail`);

      const box = await scene.boundingBox();
      const clip = { x: Math.max(0, box.x - 8), y: box.y - 8, width: Math.min(width - Math.max(0, box.x - 8), box.width + 16), height: box.height + 16 };
      const dir = path.join(output, `${width}`, name);
      if (writeFrames) fs.mkdirSync(dir, { recursive: true });
      const seen = new Set();
      for (let i = 0; i < count; i++) {
        // The middle of each authored frame, so rounding never lands on a boundary.
        const time = (i + 0.5) * period * 1000;
        await page.evaluate(time => document.getAnimations().forEach(animation => { animation.currentTime = time; }), time);
        const image = await page.screenshot({ clip, path: writeFrames ? path.join(dir, String(i).padStart(3, '0') + '.png') : undefined });
        seen.add(image.toString('base64'));
      }
      if (seen.size < 2) failures.push(`${name} @${width}px: holds one frame for the whole loop`);
      if (name.startsWith('moon') || name.startsWith('castle')) {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        const still = await scene.evaluate((element, layers) => layers.map(pseudo => ({
          animation: getComputedStyle(element, pseudo).animationName,
          content: getComputedStyle(element, pseudo).content
        })), ['::before', '::after']);
        if (name.startsWith('castle')) {
          const layers = await scene.locator('.castle-smoke, .castle-lamps, .castle-siege').evaluateAll(elements => elements.map(element => ({
            animation: getComputedStyle(element, '::before').animationName,
            content: getComputedStyle(element, '::before').content
          })));
          still.push(...layers);
        }
        if (still.some(layer => layer.animation !== 'none' || layer.content === 'none')) failures.push(`${name} @${width}px: missing reduced-motion still`);
      }
      await page.close();
    }
    await context.close();
  }

  if (failures.length) {
    console.error(failures.join('\n'));
    process.exitCode = 1;
    return;
  }
  console.log(`ASCII scenes: ${scenes.length} scenes stepped at 320px and 390px (or where the page shows them)` + (writeFrames ? `; frames in ${path.relative(process.cwd(), output)}` : ''));
}).catch(error => { console.error(error); process.exitCode = 1; });

