// Research page in a browser: the trees, recording levels and the research speed into the shared save,
// what the next level costs and needs, the bonuses table, every language at five widths, and no-JavaScript reading.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { withBrowser } = require('./lib/browser-harness.cjs');
const data = require('../_data/research.json');
const root = path.resolve('_site'), output = path.resolve('.dsh/research-preview');
withBrowser({ root }, async ({ browser, origin }) => {
  fs.mkdirSync(output, { recursive: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' }), page = await context.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const ready = p => p.waitForFunction(() => !document.querySelector('.research-mine').disabled);
  await page.goto(origin + '/research/?lang=en'); await ready(page);
  assert.equal(await page.locator('h1').count(), 1);
  assert.equal(await page.locator('.research-tree').count(), data.trees.length);
  assert.equal(await page.locator('.research-tech').count(), data.techs.length);
  assert.equal(await page.locator('.research-tree[open]').count(), 0);
  // Nothing recorded: every level reads ?, and each tree counts from level 0.
  assert.equal(await page.locator('#research-a3092 select').inputValue(), '');
  assert.match(await page.locator('[data-part="academy"] .research-part-line').textContent(), /^0 of 720 levels researched/);
  assert.match(await page.locator('[data-part="academy"] .research-unread').textContent(), /191 researches not entered/);
  // The Academy level comes from the save's buildings.
  await page.evaluate(() => PlayerLedger.shared().setBuilding('academy', '28'));
  await page.waitForFunction(() => document.querySelector('[data-research="academy"]').textContent === '28');
  // Recording a level and the speed writes the shared save.
  await page.locator('#research-battle > summary').click();
  await page.locator('#research-a3092 select').selectOption('5');
  await page.waitForFunction(() => PlayerLedger.shared().research().levels.a3092 === 5);
  await page.locator('[data-field="speed"]').fill('65.3'); await page.locator('[data-field="speed"]').press('Tab');
  await page.waitForFunction(() => PlayerLedger.shared().research().speed === 65.3);
  assert.equal(await page.locator('#research-a3092 .research-now').textContent(), '+23.75% · top +31.75%');
  // The next level as the game shows it: 10d 12h at 65.3%, waiting on Academy 29.
  assert.equal(await page.locator('#research-a3092 .research-next').textContent(), 'Level 6 · 10d 12h · needs Academy 29');
  assert.equal(await page.locator('#research-a3092').getAttribute('data-state'), 'blocked');
  assert.deepEqual(await page.locator('#research-a3092 .research-cost li b').allTextContents(), await page.evaluate(() => [3600000, 3600000, 730000, 180000, 100000].map(n => BH.compact(n))));
  await page.evaluate(() => PlayerLedger.shared().setBuilding('academy', '29'));
  await page.waitForFunction(() => document.querySelector('#research-a3092').dataset.state === 'open');
  await page.locator('#research-a3092 select').selectOption('6');
  await page.waitForFunction(() => document.querySelector('#research-a3092 .research-next').textContent === 'Maxed');
  assert.equal(await page.locator('#research-a3092').getAttribute('data-state'), 'done');
  assert.match(await page.locator('#research-battle .research-tree-line').textContent(), /^6 of 459 levels/);
  // What your research gives.
  assert.deepEqual(await page.locator('.research-bonuses tbody tr').evaluateAll(rows => rows.map(r => [...r.children].map(c => c.textContent))), [['Archer Attack', '+31.75%', '+331.75%']]);
  // Clearing a level forgets it.
  await page.locator('#research-a3092 select').selectOption('');
  await page.waitForFunction(() => !('a3092' in PlayerLedger.shared().research().levels));
  await page.locator('#research-a3092 select').selectOption('6');
  await page.locator('#research-battle').screenshot({ path: path.join(output, 'battle-390.png') });
  // Every language at every width: nothing overflows.
  const langs = fs.readdirSync('i18n').filter(f => f.endsWith('.js')).map(f => f.slice(0, -3));
  for (const lang of langs) {
    await page.goto(origin + '/research/?lang=' + lang + '#research-battle'); await page.waitForFunction(lang => document.documentElement.lang === lang, lang); await ready(page);
    assert.equal(await page.locator('h1').textContent(), await page.evaluate(() => I18N.tr('research.title')));
    for (const width of [320, 390, 768, 1280, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      const failures = await page.evaluate(() => [...document.querySelectorAll('.research-mine,.research-part,.research-tree,.research-tech,.research-bonuses,.topbar')].filter(el => el.getClientRects().length && el.scrollWidth > el.clientWidth + 1).map(el => el.className || el.tagName));
      assert.deepEqual(failures, [], lang + ' at ' + width);
    }
    if (lang === 'ar') { await page.setViewportSize({ width: 390, height: 844 }); await page.locator('#research-battle').screenshot({ path: path.join(output, 'ar.png') }); }
  }
  await page.setViewportSize({ width: 1280, height: 900 }); await page.goto(origin + '/research/?lang=en#research-battle'); await ready(page);
  await page.locator('#research-battle').screenshot({ path: path.join(output, 'battle-1280.png') });
  // Without JavaScript every research still reads, with its name and top level.
  const nojs = await browser.newContext({ javaScriptEnabled: false }), plain = await nojs.newPage();
  await plain.goto(origin + '/research/');
  assert.equal(await plain.locator('.research-tech').count(), data.techs.length);
  assert.match(await plain.locator('#research-a3092').textContent(), /Precision Targeting V[\s\S]*\/ 6/);
  assert.deepEqual(errors, []);
  console.log('Research UI: trees, levels and speed into the save, next level and blockers, bonuses, 10 languages at 5 widths and the static page pass.');
}).catch(e => { console.error(e); process.exitCode = 1; });
