// Report stats UI — the projected report dock from the header on every page: it loads its
// module only when opened, opens from #report-stats and the contents sheet, closes on
// Escape and its close button, keeps its choices in the lead finder's record, shows the
// opponent's debuffs in an oxblood frame, and lays a published plan over the figures.
const assert = require('node:assert/strict'), path = require('node:path');
const { withBrowser } = require('./lib/browser-harness.cjs');

const row = (a, l, d, h) => ({ attack: a, lethality: l, defense: d, health: h });

withBrowser({ root: path.resolve('_site') }, async ({ browser, origin }) => {
  const errors = [];
  for (const width of [390, 1280]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' }), page = await context.newPage();
    page.on('pageerror', e => errors.push(width + ': ' + e.message));
    const loaded = [];
    page.on('request', r => { if (/report-stats\.(bundle|modules)\.js/.test(r.url())) loaded.push(r.url()); });
    await page.goto(origin + '/hero-gear/?lang=en');
    await page.waitForFunction(() => window.Alpine && Alpine.store('reportStats'));
    assert.equal(loaded.length, 0, 'the widget loads nothing until it is opened');

    // A save to project from: the owner's Bonus Overview, three heroes and Truegold 4.
    await page.evaluate(({ ov }) => {
      const L = PlayerLedger.shared();
      L.setCombat({ overview: ov });
      L.setHero('amadeus', { stars: 22, widget: 4 }); L.setHero('petra', { stars: 27, widget: 3 }); L.setHero('marlin', { stars: 30, widget: 10 });
      L.setBuilding('town-center', 'TG 4');
    }, { ov: { squads: row(0, 0, 0, 0), inf: row(389.3, 264.2, 373.6, 257.0), cav: row(326.5, 244.0, 330.1, 218.0), arc: row(345.7, 303.8, 349.3, 296.6) } });

    const launch = page.locator('#stats-launch'), dock = page.locator('#report-stats-dock');
    await launch.click();
    await page.waitForSelector('#report-stats-dock:not([x-ignore]) .rpt-grid tbody tr');
    assert.equal(loaded.length, 1, 'opening loads the widget once');
    assert.equal(await launch.getAttribute('aria-expanded'), 'true');
    const cell = (type, stat) => page.locator(`.rpt-grid tbody tr:nth-of-type(${['inf', 'cav', 'arc'].indexOf(type) + 1}) td:nth-of-type(${['atk', 'let', 'def', 'hea'].indexOf(stat) + 1}) > span`);
    // A figure settles a frame after the click that changes it.
    const reads = async (type, stat, text, what) => {
      try { await cell(type, stat).filter({ hasText: text }).waitFor({ timeout: 3000 }); }
      catch { assert.equal(await cell(type, stat).textContent(), text, what || `${type} ${stat}`); }
    };

    // Rally with no buffs: the owner's TG4 report, here without hero gear, so lethality and
    // health fall short of it (.dsh/report-stats-engine-check.cjs has the full report).
    await page.getByRole('button', { name: 'Rally', exact: true }).click();
    await reads('inf', 'atk', '+631.5%');
    await reads('arc', 'let', '+443.7%');
    let prefs = await page.evaluate(() => JSON.parse(localStorage.getItem('ks.lead-finder.v1')));
    assert.equal(prefs.role, 'rally', 'the role is kept in the shared record');

    // The opponent's debuffs: a rubricated frame and marked columns, gone in the Bear role.
    await page.click('#report-stats-buffs > summary');
    await page.locator('.rpt-foe .rpt-row').first().getByRole('button', { name: '−20%' }).click();
    await page.waitForSelector('.rpt-incoming:not([hidden])');
    assert.match(await page.locator('.rpt-incoming').innerText(), /Opponent debuffs Atk −20\.0%/);
    await reads('inf', 'atk', '+485.2%', '(100 + 631.5) × 0.8 − 100');
    assert.equal(await page.locator('.rpt-grid thead th[data-debuffed="true"]').count(), 1);
    assert.equal(await launch.getAttribute('data-debuffed'), 'true', 'the trigger carries the mark');
    await page.getByRole('button', { name: 'Bear', exact: true }).click();
    assert.equal(await page.locator('.rpt-incoming').isHidden(), true, 'the Bear casts no debuffs');
    await reads('inf', 'atk', '+631.5%');
    await page.getByRole('button', { name: 'Rally', exact: true }).click();
    await page.locator('.rpt-incoming').getByRole('button', { name: 'Clear' }).click();
    assert.equal(await page.locator('.rpt-incoming').isHidden(), true);

    // A calculator's plan: its delta under each figure, a switch to compare, a mark on the trigger.
    await page.evaluate(() => ReportStats.publish({ source: 'check', label: 'Test plan', variants: [{ id: 'a', label: 'Plan A', additive: { inf: { let: 10 } } }, { id: 'b', label: 'Plan B', additive: { all: { atk: 5 } } }] }));
    await page.waitForSelector('.rpt-plan:not([hidden])');
    assert.equal(await page.locator('.rpt-grid tbody tr:first-of-type td[data-delta="gain"]').count(), 1);
    assert.equal(await page.locator('#stats-launch output:not(.stats-hidden)').count(), 1);
    await page.getByRole('button', { name: 'Plan B' }).click();
    assert.equal(await page.locator('.rpt-grid td[data-delta="gain"]').count(), 3, 'all types gain attack');
    await page.locator('.rpt-plan .chip').click();
    assert.equal(await page.locator('.rpt-grid td[data-delta]').count(), 0, 'the plan switched off');

    // Overview view: the saved overview.
    await page.getByRole('button', { name: 'Overview', exact: true }).click();
    await reads('inf', 'atk', '+389.3%');
    await page.getByRole('button', { name: 'Report', exact: true }).click();

    // Nothing in the dock runs past its edge.
    const wide = await page.evaluate(() => { const box = document.querySelector('.rpt-sheet').getBoundingClientRect(); return [...document.querySelectorAll('.rpt-sheet *')].filter(el => el.getBoundingClientRect().right > box.right + 1 && el.offsetParent).map(el => el.className || el.tagName); });
    assert.deepEqual(wide, [], width + 'px: the dock holds its content');

    // Escape and the close button.
    await page.keyboard.press('Escape');
    assert.equal(await dock.isHidden(), true);
    await launch.click();
    await page.locator('.rpt-close').click();
    assert.equal(await dock.isHidden(), true);

    // The choices come back after a reload; #report-stats opens the dock.
    await page.goto(origin + '/heroes/?lang=en#report-stats');
    await page.waitForSelector('#report-stats-dock:not([hidden]) .rpt-grid tbody tr');
    assert.equal(await page.getByRole('button', { name: 'Rally', exact: true }).getAttribute('aria-pressed'), 'true');
    prefs = await page.evaluate(() => JSON.parse(localStorage.getItem('ks.lead-finder.v1')));
    assert.deepEqual(prefs.incoming, { city: { attack: 0, defense: 0 }, pets: { lethality: 0, health: 0 } });
    await context.close();
  }

  // The masthead never shortens: on the home page at 360px the trigger steps aside and the
  // contents page opens the dock instead.
  const context = await browser.newContext({ viewport: { width: 360, height: 800 } }), page = await context.newPage();
  page.on('pageerror', e => errors.push('360: ' + e.message));
  await page.goto(origin + '/?lang=en');
  await page.waitForFunction(() => window.Alpine && Alpine.store('reportStats'));
  const fit = await page.evaluate(() => { const b = document.querySelector('.topbar .brand'); return b.scrollWidth <= b.clientWidth + 1; });
  assert.ok(fit, 'the brand fits');
  await page.click('#ledger-btn');
  await page.click('#page-contents .contents-stats');
  await page.waitForSelector('#report-stats-dock:not([hidden]) .rpt-grid tbody tr');
  await page.waitForFunction(() => !document.getElementById('page-contents').open);
  assert.equal(new URL(page.url()).pathname, '/', 'the page stays put');
  await context.close();

  assert.deepEqual(errors, []);
  console.log('Report stats UI: lazy load, rally figures, opponent debuffs, the Bear, plans and variants, overview, edges, Escape and close, reload, #report-stats and the 360px masthead pass at 390px and 1280px.');
});
