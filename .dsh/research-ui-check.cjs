// Research page in a browser: one tree at a time, each research line one row (where you stand and the
// next step), the level sheet placing a whole line and what it needed first into the shared save, the
// answer for a tree or a building, every language at five widths, and the page without JavaScript.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { withBrowser } = require('./lib/browser-harness.cjs');
const data = require('../_data/research.json'), R = require('../js/research-plan.mjs');
const root = path.resolve('_site'), output = path.resolve('.dsh/research-preview');
const PT = R.familyOf('a3092'), first = PT.tiers[0].key;
withBrowser({ root }, async ({ browser, origin }) => {
  fs.mkdirSync(output, { recursive: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' }), page = await context.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const ready = p => p.waitForFunction(() => { const b = document.querySelector('.rs-row'); return b && !b.disabled; });
  const ledger = () => page.evaluate(() => PlayerLedger.shared().research());
  const row = '#research-' + first;
  await page.goto(origin + '/research/?lang=en'); await ready(page);
  assert.equal(await page.locator('h1').count(), 1);
  assert.equal(await page.locator('.rs-trees [role="tab"]').count(), data.trees.length);
  assert.equal(await page.locator('.rs-family').count(), data.families.length);
  // One tree at a time: Battle first, one row per line, two lines per row.
  assert.deepEqual(await page.locator('.rs-tree:not([hidden])').evaluateAll(n => n.map(x => x.dataset.tree)), ['battle']);
  assert.equal(await page.locator('#research-battle .rs-family').count(), 17);
  const height = await page.locator(row).evaluate(el => el.getBoundingClientRect().height);
  assert(height < 72, 'a row stays two lines high: ' + height);
  assert.equal(await page.locator(row + ' .rs-pos').textContent(), '· ?');
  assert.equal(await page.locator(row + ' .rs-row-next').textContent(), 'Set where you are');
  // The sheet opens on the line; picking tier V level 5 places the whole line and what it needed first.
  await page.evaluate(() => PlayerLedger.shared().setBuilding('academy', '28'));
  await page.locator(row + ' .rs-row').click();
  assert.equal(await page.locator('#rs-sheet .rs-tierpick button').count(), PT.tiers.length);
  await page.locator('#rs-sheet .rs-tierpick [data-tier="4"]').click();
  await page.locator('#rs-sheet .rs-grid [data-level="5"]').click();
  await page.waitForFunction(() => PlayerLedger.shared().research().levels.a3092 === 5);
  const mine = await ledger(), want = R.placeWith(PT, 4, 5, {});
  for (const [key, level] of Object.entries(want)) assert.equal(mine.levels[key], level, key);
  PT.tiers.slice(0, 4).forEach(t => assert.equal(mine.levels[t.key], t.max, t.name + ' done'));
  const others = new Set(Object.keys(want).map(k => R.familyOf(k)).filter(f => f !== PT)).size;
  assert.match(await page.locator('#rs-sheet .rs-filled').textContent(), new RegExp('Also filled in ' + others + ' researches'));
  assert.match(await page.locator('#rs-sheet .rs-next-line').textContent(), /^\+8% · 17d 8h · needs Academy 29$/);
  assert.deepEqual(await page.locator('#rs-sheet .rs-chips b').allTextContents(), await page.evaluate(() => [3600000, 3600000, 730000, 180000, 100000].map(n => BH.compact(n))));
  await page.locator('#rs-sheet').screenshot({ path: path.join(output, 'sheet-390.png') });
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#rs-sheet').evaluate(d => d.open), false);
  assert.equal(await page.locator(row).getAttribute('data-state'), 'blocked');
  assert.equal(await page.locator(row + ' .rs-pos').textContent(), '· V 5/6');
  assert.equal(await page.locator(row + ' .rs-gain').textContent(), '+67.25%');
  assert.equal(await page.locator(row + ' .rs-row-next').textContent(), 'needs Academy 29');
  // Research speed in the answer: the game's own timer (17d 08:40 at 65.3% is 10d 12:04).
  await page.locator('#rs-answer-tab').click();
  assert.equal(await page.locator('#rs-mine').isVisible(), false);
  await page.locator('[data-field="speed"]').fill('65.3'); await page.locator('[data-field="speed"]').press('Tab');
  await page.waitForFunction(() => PlayerLedger.shared().research().speed === 65.3);
  await page.locator('#rs-mine-tab').click();
  await page.evaluate(() => PlayerLedger.shared().setBuilding('academy', '29'));
  await page.waitForFunction(sel => document.querySelector(sel + ' .rs-row-next').textContent === 'Next: 10d 12h', row);
  // The last level of the last tier completes the line; Not sure forgets it.
  await page.locator(row + ' .rs-row').click();
  await page.locator('#rs-sheet .rs-tierpick [data-tier="5"]').click();
  await page.locator('#rs-sheet .rs-grid [data-level="6"]').click();
  await page.waitForFunction(sel => document.querySelector(sel).dataset.state === 'done', row);
  await page.locator('#rs-sheet .rs-unsure').click();
  await page.waitForFunction(() => !('a3092' in PlayerLedger.shared().research().levels));
  await page.locator('#rs-sheet .rs-tierpick [data-tier="5"]').click();
  await page.locator('#rs-sheet .rs-grid [data-level="6"]').click();
  await page.locator('#rs-sheet .rs-close').click();
  assert.equal(await page.locator(row + ' .rs-pos').textContent(), '· ✓');
  // Another tree; the answer follows it, or a whole building.
  await page.locator('#rs-tab-advanced').click();
  assert.deepEqual(await page.locator('.rs-tree:not([hidden])').evaluateAll(n => n.map(x => x.dataset.tree)), ['advanced']);
  await page.locator('#rs-answer-tab').click();
  assert.equal(await page.locator('.rs-scope [data-value="tree"]').textContent(), 'Advanced');
  assert.match(await page.locator('.rs-progress-line').textContent(), /^0 of 1,010 levels researched$/);
  await page.locator('.rs-scope [data-value="academy"]').click();
  const academy = R.TREES.filter(t => t.building === 'academy').reduce((n, t) => n + R.tree(t.id, {}, null).levels, 0);
  assert.match(await page.locator('.rs-progress-line').textContent(), new RegExp(' of ' + academy.toLocaleString('en-GB') + ' levels'));
  assert.equal(await page.locator('.rs-bill > div').count(), 5);
  await page.locator('#research-bonuses > summary').click();
  assert(await page.locator('.rs-bonuses tbody tr').count() > 3);
  await page.locator('#planner').screenshot({ path: path.join(output, 'answer-390.png') });
  // Every language at every width: nothing overflows, on either half or the sheet.
  const langs = fs.readdirSync('i18n').filter(f => f.endsWith('.js')).map(f => f.slice(0, -3));
  for (const lang of langs) {
    await page.goto(origin + '/research/?lang=' + lang); await page.waitForFunction(lang => document.documentElement.lang === lang, lang); await ready(page);
    assert.equal(await page.locator('h1').textContent(), await page.evaluate(() => I18N.tr('research.title')));
    for (const width of [320, 390, 768, 1280, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      for (const half of width <= 780 ? ['rs-mine-tab', 'rs-answer-tab'] : [null]) {
        if (half) await page.locator('#' + half).click();
        const failures = await page.evaluate(() => [...document.querySelectorAll('.rs-console,.rs-trees,.rs-tree-row,.rs-family,.rs-row,.sheet-answer,.rs-bill,.topbar')].filter(el => el.getClientRects().length && el.scrollWidth > el.clientWidth + 1).map(el => el.className || el.tagName));
        assert.deepEqual(failures, [], lang + ' at ' + width + (half ? ' ' + half : ''));
      }
    }
    await page.setViewportSize({ width: 320, height: 800 }); await page.locator('#rs-mine-tab').click();
    await page.locator(row + ' .rs-row').click();
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.rs-sheet, .rs-sheet *')].filter(el => el.getClientRects().length && el.scrollWidth > el.clientWidth + 1).map(el => el.className || el.tagName)), [], lang + ' sheet');
    await page.keyboard.press('Escape');
    if (lang === 'ar') { await page.setViewportSize({ width: 390, height: 844 }); await page.locator('#planner').screenshot({ path: path.join(output, 'ar.png') }); }
  }
  await page.setViewportSize({ width: 1280, height: 900 }); await page.goto(origin + '/research/?lang=en'); await ready(page);
  await page.locator('#planner').screenshot({ path: path.join(output, 'planner-1280.png') });
  // Without JavaScript every tree and line still reads, with its size.
  const nojs = await browser.newContext({ javaScriptEnabled: false }), plain = await nojs.newPage();
  await plain.goto(origin + '/research/');
  assert.equal(await plain.locator('.rs-family').count(), data.families.length);
  assert.match(await plain.locator(row).textContent(), /Precision Targeting[\s\S]*Archer Attack[\s\S]*6 tiers · 27 levels/);
  assert.deepEqual(errors, []);
  console.log('Research UI: one row per line, the sheet placing a line and its prerequisites into the save, the answer by tree and building, 10 languages at 5 widths and the static page pass.');
}).catch(e => { console.error(e); process.exitCode = 1; });
