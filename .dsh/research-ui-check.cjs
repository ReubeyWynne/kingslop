// Research page in a browser: one tree at a time, families as rows of tiers, the level sheet writing the
// shared save (with the prerequisites a level implies), the answer for a tree or a building, every language
// at five widths, and the page without JavaScript.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { withBrowser } = require('./lib/browser-harness.cjs');
const data = require('../_data/research.json'), R = require('../js/research-plan.mjs');
const root = path.resolve('_site'), output = path.resolve('.dsh/research-preview');
withBrowser({ root }, async ({ browser, origin }) => {
  fs.mkdirSync(output, { recursive: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' }), page = await context.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const ready = p => p.waitForFunction(() => { const b = document.querySelector('.rs-tier'); return b && !b.disabled; });
  const ledger = () => page.evaluate(() => PlayerLedger.shared().research());
  await page.goto(origin + '/research/?lang=en'); await ready(page);
  assert.equal(await page.locator('h1').count(), 1);
  assert.equal(await page.locator('.rs-trees [role="tab"]').count(), data.trees.length);
  assert.equal(await page.locator('.rs-family').count(), data.families.length);
  assert.equal(await page.locator('.rs-tier').count(), data.techs.length);
  // One tree at a time: Battle first, with its 17 families.
  assert.deepEqual(await page.locator('.rs-tree:not([hidden])').evaluateAll(n => n.map(x => x.dataset.tree)), ['battle']);
  assert.equal(await page.locator('#research-battle .rs-family').count(), 17);
  assert.equal(await page.locator('#research-a3092 .rs-tier-lv').textContent(), '?');
  // The level sheet writes the save, and fills in what that level needs.
  await page.evaluate(() => PlayerLedger.shared().setBuilding('academy', '28'));
  await page.locator('#research-a3092').click();
  await page.locator('#rs-sheet .rs-grid [data-level="5"]').click();
  await page.waitForFunction(() => PlayerLedger.shared().research().levels.a3092 === 5);
  const implied = R.implied('a3092', 5, {});
  const mine = await ledger();
  for (const [key, level] of Object.entries(implied)) assert(mine.levels[key] >= level, key);
  assert.match(await page.locator('#rs-sheet .rs-filled').textContent(), new RegExp('Also filled in ' + Object.keys(implied).length + ' researches'));
  assert.equal(await page.locator('#rs-sheet .rs-sheet-now').textContent(), '+23.75% · top +31.75%');
  assert.match(await page.locator('#rs-sheet .rs-next-line').textContent(), /^\+31\.75% · 17d 8h · needs Academy 29$/);
  assert.deepEqual(await page.locator('#rs-sheet .rs-chips b').allTextContents(), await page.evaluate(() => [3600000, 3600000, 730000, 180000, 100000].map(n => BH.compact(n))));
  await page.locator('#rs-sheet').screenshot({ path: path.join(output, 'sheet-390.png') });
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#rs-sheet').evaluate(d => d.open), false);
  assert.equal(await page.locator('#research-a3092').getAttribute('data-state'), 'blocked');
  assert.equal(await page.locator('#research-a3092 .rs-tier-lv').textContent(), '5 / 6');
  // Research speed in the answer: the game's own timer (17d 08:40 at 65.3% is 10d 12:04).
  await page.locator('#rs-answer-tab').click();
  assert.equal(await page.locator('#rs-mine').isVisible(), false);
  await page.locator('[data-field="speed"]').fill('65.3'); await page.locator('[data-field="speed"]').press('Tab');
  await page.waitForFunction(() => PlayerLedger.shared().research().speed === 65.3);
  await page.locator('#rs-mine-tab').click();
  await page.evaluate(() => PlayerLedger.shared().setBuilding('academy', '29'));
  await page.locator('#research-a3092').click();
  assert.match(await page.locator('#rs-sheet .rs-next-line').textContent(), /^\+31\.75% · 10d 12h$/);
  await page.locator('#rs-sheet .rs-grid [data-level="6"]').click();
  await page.waitForFunction(() => document.querySelector('#research-a3092').dataset.state === 'done');
  await page.locator('#rs-sheet .rs-close').click();
  assert.equal(await page.locator('#research-a3092 .rs-tier-lv').textContent(), '✓');
  const pt = data.families.find(f => f.keys.includes('a3092')), saved = (await ledger()).levels;
  const total = pt.keys.reduce((n, key) => n + (saved[key] ? R.valueAt(R.find(key), saved[key]) : 0), 0) / 100;
  assert.equal(await page.locator('[data-family="' + pt.keys[0] + '"] .rs-family-now').textContent(), '+' + total.toLocaleString('en-GB', { maximumFractionDigits: 2 }) + '%');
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
        const failures = await page.evaluate(() => [...document.querySelectorAll('.rs-console,.rs-trees,.rs-tree-row,.rs-family,.rs-tiers,.sheet-answer,.rs-bill,.topbar')].filter(el => el.getClientRects().length && el.scrollWidth > el.clientWidth + 1).map(el => el.className || el.tagName));
        assert.deepEqual(failures, [], lang + ' at ' + width + (half ? ' ' + half : ''));
      }
    }
    await page.setViewportSize({ width: 320, height: 800 }); await page.locator('#rs-mine-tab').click();
    await page.locator('#research-a3092').click();
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.rs-sheet, .rs-sheet *')].filter(el => el.getClientRects().length && el.scrollWidth > el.clientWidth + 1).map(el => el.className || el.tagName)), [], lang + ' sheet');
    await page.keyboard.press('Escape');
    if (lang === 'ar') { await page.setViewportSize({ width: 390, height: 844 }); await page.locator('#planner').screenshot({ path: path.join(output, 'ar.png') }); }
  }
  await page.setViewportSize({ width: 1280, height: 900 }); await page.goto(origin + '/research/?lang=en'); await ready(page);
  await page.locator('#planner').screenshot({ path: path.join(output, 'planner-1280.png') });
  // Without JavaScript every tree, family and tier still reads.
  const nojs = await browser.newContext({ javaScriptEnabled: false }), plain = await nojs.newPage();
  await plain.goto(origin + '/research/');
  assert.equal(await plain.locator('.rs-tier').count(), data.techs.length);
  assert.match(await plain.locator('[data-family="' + data.families.find(f => f.keys.includes('a3092')).keys[0] + '"]').textContent(), /Precision Targeting[\s\S]*Archer Attack[\s\S]*V/);
  assert.deepEqual(errors, []);
  console.log('Research UI: one tree at a time, the level sheet and implied prerequisites into the save, the answer by tree and building, 10 languages at 5 widths and the static page pass.');
}).catch(e => { console.error(e); process.exitCode = 1; });
