// Research page in a browser: one tree at a time drawn as the game draws it, row by row, each research tier
// its own node (icon, your level, the next step); the level sheet setting a node and what it needed first in
// the shared save, and everything above it at once; finished rows folding away; the answer for a tree or a
// building; every language at five widths; and the page without JavaScript.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { withBrowser } = require('./lib/browser-harness.cjs');
const data = require('../_data/research.json'), R = require('../js/research-plan.mjs');
const root = path.resolve('_site'), output = path.resolve('.dsh/research-preview');
const PT = R.find('a3092'), PT6 = R.find('a3112');
withBrowser({ root }, async ({ browser, origin }) => {
  fs.mkdirSync(output, { recursive: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' }), page = await context.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const ready = p => p.waitForFunction(() => { const b = document.querySelector('.rs-node'); return b && !b.disabled; });
  const ledger = () => page.evaluate(() => PlayerLedger.shared().research());
  const row = '#research-a3092', row6 = '#research-a3112';
  await page.goto(origin + '/research/?lang=en'); await ready(page);
  assert.equal(await page.locator('h1').count(), 1);
  assert.deepEqual(await page.locator('.rs-trees [role="tab"]').evaluateAll(n => n.map(x => x.dataset.value)), ['growth', 'economy', 'battle', 'branches', 'advanced']);
  assert.equal(await page.locator('.rs-cell').count(), data.techs.length);
  // One tree at a time, as the game draws it: Battle first, Weapons Prep I alone, then the troops' first tiers in three columns.
  assert.deepEqual(await page.locator('.rs-tree:not([hidden])').evaluateAll(n => n.map(x => x.dataset.tree)), ['battle']);
  assert.equal(await page.locator('#research-battle .rs-cell').count(), R.inTree('battle').length);
  const cols = r => page.locator('#research-battle .rs-row[data-row="' + r + '"] .rs-cell').evaluateAll(n => n.map(x => x.querySelector('.rs-node-name').textContent + '@' + x.style.gridColumn.split(' ')[0]));
  assert.deepEqual(await cols(0), ['Weapons Prep I@2']);
  assert.deepEqual(await cols(1), ['Reprisal Tactics I@1', 'Precision Targeting I@2', 'Cavalry Charge I@3']);
  assert.equal(await page.locator(row + ' .rs-badge').textContent(), '?');
  assert.equal(await page.locator('#research-battle .rs-hint').textContent(), 'Set where you are');
  assert.equal(await page.locator('#research-battle .rs-fold:visible').count(), 0);
  // The sheet sets one node: Precision Targeting V level 5, and what it needed first.
  await page.evaluate(() => PlayerLedger.shared().setBuilding('academy', '28'));
  await page.locator(row + ' .rs-node').click();
  assert.equal(await page.locator('#rs-sheet h2').textContent(), 'Precision Targeting V');
  assert.equal(await page.locator('#rs-sheet .rs-grid button').count(), PT.max + 1);
  await page.locator('#rs-sheet .rs-grid [data-level="5"]').click();
  await page.waitForFunction(() => PlayerLedger.shared().research().levels.a3092 === 5);
  const mine = await ledger(), want = R.implied('a3092', 5, {});
  for (const [key, level] of Object.entries(want)) assert.equal(mine.levels[key], level, key);
  assert.equal(mine.levels.a3112, undefined, 'tier VI is its own node');
  assert.match(await page.locator('#rs-sheet .rs-filled').textContent(), new RegExp('Also filled in ' + Object.keys(want).length + ' researches'));
  assert.match(await page.locator('#rs-sheet .rs-next-line').textContent(), /^\+8% · 17d 8h · needs Academy 29$/);
  assert.deepEqual(await page.locator('#rs-sheet .rs-chips b').allTextContents(), await page.evaluate(() => [3600000, 3600000, 730000, 180000, 100000].map(n => BH.compact(n))));
  await page.locator('#rs-sheet').screenshot({ path: path.join(output, 'sheet-390.png') });
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#rs-sheet').evaluate(d => d.open), false);
  assert.equal(await page.locator(row).getAttribute('data-state'), 'blocked');
  assert.equal(await page.locator(row + ' .rs-badge').textContent(), '5/6');
  assert.equal(await page.locator(row + ' .rs-node-next').textContent(), 'needs Academy 29');
  // Tier VI climbs beside tier V (the game shows both part-done): setting it leaves V where it is.
  await page.locator(row6 + ' .rs-node').click();
  await page.locator('#rs-sheet .rs-grid [data-level="1"]').click();
  await page.waitForFunction(() => PlayerLedger.shared().research().levels.a3112 === 1);
  assert.equal((await ledger()).levels.a3092, 5);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator(row6 + ' .rs-badge').textContent(), '1/' + PT6.max);
  // Everything above a node at its top in one tap; the finished rows fold into one line that unfolds.
  await page.locator(row + ' .rs-node').click();
  await page.locator('#rs-sheet .rs-above').click();
  const above = R.above('a3092');
  await page.waitForFunction(keys => { const l = PlayerLedger.shared().research().levels; return keys.every(k => l[k] !== undefined); }, above);
  const after = await ledger();
  above.forEach(k => assert.equal(after.levels[k], R.find(k).max, k));
  assert.match(await page.locator('#rs-sheet .rs-filled').textContent(), /Set \d+ researches above it to max/);
  assert.equal(await page.locator('#rs-sheet .rs-above').isHidden(), true);
  await page.keyboard.press('Escape');
  const fold = page.locator('#research-battle .rs-fold:visible');
  assert.equal(await fold.count(), 1);
  assert.equal((await fold.textContent()).trim(), '✓ 33 finished rows');
  assert.equal(await page.locator('#research-battle .rs-row:visible').count(), 48 - 33);
  await fold.scrollIntoViewIfNeeded(); await page.evaluate(() => window.scrollBy(0, -140));
  await page.screenshot({ path: path.join(output, 'folded-390.png') });
  await fold.locator('button').click();
  await page.waitForFunction(() => [...document.querySelectorAll('#research-battle .rs-row')].filter(x => x.offsetParent).length === 48, null, { timeout: 3000 });
  assert.equal((await fold.textContent()).trim(), '✓ Hide 33 finished rows');
  await fold.locator('button').click();
  await page.waitForFunction(() => [...document.querySelectorAll('#research-battle .rs-row')].filter(x => x.offsetParent).length === 15, null, { timeout: 3000 });
  // Research speed in the answer: the game's own timer (17d 08:40 at 65.3% is 10d 12:04).
  await page.locator('#rs-answer-tab').click();
  assert.equal(await page.locator('#rs-mine').isVisible(), false);
  await page.locator('[data-field="speed"]').fill('65.3'); await page.locator('[data-field="speed"]').press('Tab');
  await page.waitForFunction(() => PlayerLedger.shared().research().speed === 65.3);
  await page.locator('#rs-mine-tab').click();
  await page.evaluate(() => PlayerLedger.shared().setBuilding('academy', '29'));
  await page.waitForFunction(sel => document.querySelector(sel + ' .rs-node-next').textContent === 'Next: 10d 12h', row);
  // The top level finishes the node; Not sure forgets it.
  await page.locator(row + ' .rs-node').click();
  await page.locator('#rs-sheet .rs-grid [data-level="6"]').click();
  await page.waitForFunction(sel => document.querySelector(sel).dataset.state === 'done', row);
  await page.locator('#rs-sheet .rs-unsure').click();
  await page.waitForFunction(() => !('a3092' in PlayerLedger.shared().research().levels));
  await page.locator('#rs-sheet .rs-grid [data-level="6"]').click();
  await page.locator('#rs-sheet .rs-close').click();
  assert.equal(await page.locator(row + ' .rs-badge').textContent(), 'Max');
  // The War Academy's branches: the three troops side by side, one row per step.
  await page.locator('#rs-tab-branches').click();
  assert.deepEqual(await page.locator('#research-branches .rs-columns span').allTextContents(), ['Infantry', 'Cavalry', 'Archers']);
  assert.equal(await page.locator('#research-branches .rs-cell').count(), 30);
  assert.deepEqual(await page.locator('#research-branches .rs-row[data-row="0"] .rs-cell').evaluateAll(n => n.map(x => x.style.gridColumn.split(' ')[0])), ['1', '2', '3']);
  // Another tree; the answer follows it, or a whole building.
  await page.locator('#rs-tab-advanced').click();
  assert.deepEqual(await page.locator('.rs-tree:not([hidden])').evaluateAll(n => n.map(x => x.dataset.tree)), ['advanced']);
  // The plan half opens on what the bag reaches; the tree on show, a building or one research is a goal.
  await page.locator('#rs-answer-tab').click();
  assert.equal(await page.locator('#rs-answer h2').textContent(), 'Research plan');
  assert.equal(await page.locator('.rs-scope [data-value="reach"]').getAttribute('aria-selected'), 'true');
  assert.equal(await page.locator('.rs-reach .rs-total small').textContent(), 'No speedups to plan with.');
  assert.equal(await page.locator('.rs-goal').isVisible(), false);
  assert.equal(await page.locator('.rs-scope [data-value="tree"]').textContent(), 'Advanced');
  await page.locator('.rs-scope [data-value="tree"]').click();
  assert.match(await page.locator('.rs-progress-line').textContent(), /^0 of 1,010 levels researched$/);
  await page.locator('.rs-scope [data-value="academy"]').click();
  const academy = R.TREES.filter(t => t.building === 'academy').reduce((n, t) => n + R.tree(t.id, {}, null).levels, 0);
  assert.match(await page.locator('.rs-progress-line').textContent(), new RegExp(' of ' + academy.toLocaleString('en-GB') + ' levels'));
  assert.equal(await page.locator('.rs-goal .rs-bill > div').count(), 5);
  assert.match(await page.locator('.rs-goal .rs-cover').first().textContent(), /Record your research speedups/);
  await page.locator('#research-bonuses > summary').click();
  assert(await page.locator('.rs-bonuses tbody tr').count() > 3);
  await page.locator('#planner').screenshot({ path: path.join(output, 'answer-390.png') });
  // What a goal leaves short: speedups after research then general ones, resources after packs and chests.
  await page.evaluate(() => { const s = PlayerLedger.shared(); s.setBalance('speedup-research', 3 * 1440); s.setBalance('speedup-general', 20 * 1440); s.setTraining('speed', 100); for (const c of ['inf', 'cav', 'arc']) s.setTraining(c, 10); for (const r of ['bread', 'wood', 'stone', 'iron', 'gold']) s.setBalance(r, 1000); s.setBalance('chest-custom-1', 2); });
  await page.waitForFunction(() => /^Short by .+ of speedups/.test(document.querySelector('.rs-goal .rs-cover').textContent));
  assert.equal(await page.locator('.rs-goal .rs-cover').nth(1).textContent(), 'Still short after your packs and chests:');
  assert(await page.locator('.rs-short > div').count() >= 4);
  await page.locator('#rs-answer').screenshot({ path: path.join(output, 'goal-390.png') });
  // One research as the goal, from its sheet; clearing it returns to the reach.
  await page.locator('#rs-mine-tab').click(); await page.locator('#rs-tab-battle').click();
  await page.locator(row + ' .rs-node').click();
  await page.locator('#rs-sheet .rs-goal-set').click();
  assert.equal(await page.locator('#rs-sheet').evaluate(d => d.open), false);
  assert.equal(await page.locator('#rs-answer').isVisible(), true);
  assert.equal(await page.locator('.rs-scope [data-value="goal"]').textContent(), 'Precision Targeting V');
  assert.equal(await page.locator('.rs-scope [data-value="goal"]').getAttribute('aria-selected'), 'true');
  const pt = require('../js/research-spend.mjs').goal('a3092', 6, await page.evaluate(() => PlayerLedger.shared().research().levels), {}, 0);
  assert.equal(await page.locator('.rs-progress-line').textContent(), pt.levels ? `${pt.levels} levels to go, across ${pt.steps.length} researches.` : 'Already researched.');
  await page.locator('.rs-clear').click();
  assert.equal(await page.locator('.rs-scope [data-value="goal"]').isHidden(), true);
  assert.equal(await page.locator('.rs-scope [data-value="reach"]').getAttribute('aria-selected'), 'true');
  // The reach: research speedups, plus general ones added, bought as research; the KvK line against troops.
  await page.evaluate(() => { const s = PlayerLedger.shared(); for (const r of ['bread', 'wood', 'stone', 'iron', 'gold']) s.setBalance(r, null); });
  await page.waitForFunction(() => document.querySelectorAll('.rs-reach .rs-steps tbody tr').length > 0);
  assert.match(await page.locator('.rs-reach .rs-total output').textContent(), /^\d+ steps · /);
  assert.equal(await page.locator('.rs-reach .rs-total small').textContent(), 'of 3d of speedups');
  await page.locator('[data-field="general"]').fill('5'); await page.locator('[data-field="general"]').press('Tab');
  await page.waitForFunction(() => document.querySelector('.rs-reach .rs-total small').textContent === 'of 8d of speedups');
  assert.deepEqual(await page.locator('.rs-ledger th').allTextContents(), ['Research, prep days 1 and 5', 'The general minutes you added, as T10 troops on day 4', 'Given up for stats that last']);
  assert.match(await page.locator('.rs-ledger tr[data-loss] td').textContent(), /^−[\d,]+$/);
  await page.locator('[data-field="profile"]').selectOption('equal');
  assert(await page.locator('.rs-reach .rs-gains li').count() > 0);
  await page.locator('#rs-answer').screenshot({ path: path.join(output, 'plan-390.png') });
  // Every language at every width: nothing overflows, on either half or the sheet.
  const langs = fs.readdirSync('i18n').filter(f => f.endsWith('.js')).map(f => f.slice(0, -3));
  for (const lang of langs) {
    await page.goto(origin + '/research/?lang=' + lang); await page.waitForFunction(lang => document.documentElement.lang === lang, lang); await ready(page);
    assert.equal(await page.locator('h1').textContent(), await page.evaluate(() => I18N.tr('research.title')));
    for (const width of [320, 390, 768, 1280, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      for (const half of width <= 780 ? ['rs-mine-tab', 'rs-answer-tab'] : [null]) {
        if (half) await page.locator('#' + half).click();
        const failures = await page.evaluate(() => [...document.querySelectorAll('.rs-console,.rs-trees,.rs-tree-row,.rs-row,.rs-fold,.rs-cell,.rs-plan-inputs,.rs-scope,.rs-reach,.rs-goal,.rs-steps,.rs-ledger,.sheet-answer,.rs-bill,.topbar')].filter(el => el.getClientRects().length && el.scrollWidth > el.clientWidth + 1).map(el => el.className || el.tagName));
        assert.deepEqual(failures, [], lang + ' at ' + width + (half ? ' ' + half : ''));
      }
    }
    await page.setViewportSize({ width: 320, height: 800 }); await page.locator('#rs-mine-tab').click();
    await page.locator(row + ' .rs-node').click();
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.rs-sheet, .rs-sheet *')].filter(el => el.getClientRects().length && el.scrollWidth > el.clientWidth + 1).map(el => el.className || el.tagName)), [], lang + ' sheet');
    await page.keyboard.press('Escape');
    if (lang === 'ar') { await page.setViewportSize({ width: 390, height: 844 }); await page.locator('#planner').screenshot({ path: path.join(output, 'ar.png') }); }
  }
  await page.setViewportSize({ width: 1280, height: 900 }); await page.goto(origin + '/research/?lang=en'); await ready(page);
  await page.locator('#planner').screenshot({ path: path.join(output, 'planner-1280.png') });
  // Without JavaScript every tree and line still reads, with its size.
  const nojs = await browser.newContext({ javaScriptEnabled: false }), plain = await nojs.newPage();
  await plain.goto(origin + '/research/');
  assert.equal(await plain.locator('.rs-cell').count(), data.techs.length);
  assert.match(await plain.locator(row).textContent(), /6[\s\S]*Precision Targeting V/);
  assert.equal(await plain.locator('.rs-fold').first().isHidden(), true);
  assert.deepEqual(errors, []);
  console.log('Research UI: the game\'s rows and columns, a node per tier, the sheet setting a node, its prerequisites and everything above it, finished rows folding, the answer by tree and building, 10 languages at 5 widths and the static page pass.');
}).catch(e => { console.error(e); process.exitCode = 1; });
