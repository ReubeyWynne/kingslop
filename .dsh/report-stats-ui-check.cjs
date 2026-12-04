// Report stats UI — the projected report dock from the header on every page: it loads its
// module only when opened, opens from #report-stats and the contents sheet, closes on
// Escape and its close button, keeps its choices in the lead finder's record, shows the
// opponent's debuffs in an oxblood frame, and lays a published plan over the figures.
const assert = require('node:assert/strict'), path = require('node:path');
const { withBrowser } = require('./lib/browser-harness.cjs');
const Gear = require('../js/hero-gear-engine.mjs');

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
    assert.equal(await dock.getByRole('button', { name: 'Rally', exact: true }).getAttribute('aria-pressed'), 'true');
    prefs = await page.evaluate(() => JSON.parse(localStorage.getItem('ks.lead-finder.v1')));
    assert.deepEqual(prefs.incoming, { city: { attack: 0, defense: 0 }, pets: { lethality: 0, health: 0 } });
    await context.close();
  }

  // The calculators publish their plans, and the Lead Finder and Town Centre carry the widget inline.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' }), page = await context.newPage();
    page.on('pageerror', e => errors.push('plans: ' + e.message));
    const gear = Gear.defaults();
    gear.reforge = false; gear.included = { inf: false, cav: false, arc: true }; gear.resources = { xp: 0, hammers: 30, mythic: 0, mithril: 0 };
    for (const slot of Gear.SLOTS) gear.pieces['arc-' + slot] = { quality: 'mythic', level: 69, mastery: 2 };
    await page.addInitScript(state => { if (!localStorage.getItem('bh:hero-gear:v1')) localStorage.setItem('bh:hero-gear:v1', JSON.stringify(state)); }, gear);
    // Gear counts on a seated hero.
    await page.goto(origin + '/heroes/?lang=en');
    await page.evaluate(() => { const L = PlayerLedger.shared(); L.setHero('amadeus', { stars: 22, widget: 4 }); L.setHero('petra', { stars: 27, widget: 3 }); L.setHero('marlin', { stars: 30, widget: 10 }); });
    const plan = () => page.evaluate(() => { const p = Alpine.store('reportStats').plan; return p && { source: p.source, label: p.label, variants: (p.variants || []).map(v => v.id), additive: p.additive || null, research: Boolean(p.researchGains) }; });

    // Hero gear: the bag's spend, and the optimal layout when it differs.
    await page.goto(origin + '/hero-gear/?lang=en');
    await page.waitForFunction(() => Alpine.store('reportStats')?.plan?.source === 'hero-gear', null, { timeout: 30000 });
    const hero = await plan();
    assert.equal(hero.label, 'Hero gear');
    assert.equal(hero.variants[0], 'bag', 'the bag plan comes first');
    await page.click('#stats-launch');
    await page.waitForSelector('#report-stats-dock .rpt-plan:not([hidden])');
    await page.waitForFunction(() => document.querySelectorAll('#report-stats-dock .rpt-grid tbody tr:nth-of-type(3) td[data-delta="gain"]').length > 0, null, { timeout: 5000 }).catch(() => {});
    assert.ok(await page.locator('#report-stats-dock .rpt-grid tbody tr:nth-of-type(3) td[data-delta="gain"]').count() > 0, 'the gear plan raises the archers');

    // Governor gear: a bag to spend, the gains in both views.
    await page.goto(origin + '/governor-gear/?lang=en');
    await page.evaluate(() => { const s = PlayerLedger.shared(); s.setGovernor('gear', Object.fromEntries(Object.keys(s.governor('gear')).map(id => [id, 0]))); s.setBalance('satin', 20000); s.setBalance('gilded-threads', 200); s.setBalance('artisans-vision', 0); });
    await page.waitForFunction(() => Alpine.store('reportStats')?.plan?.source === 'governor');
    const gov = await plan();
    assert.match(gov.label, /^Governor gear · With what I have$/);
    assert.ok(Object.values(gov.additive).some(r => r.atk > 0 && r.atk === r.def), 'gear adds attack and defence alike');

    // Research: the spend guide's gains.
    await page.goto(origin + '/research/?lang=en');
    await page.evaluate(() => { const s = PlayerLedger.shared(); s.setBalance('speedup-research', 3 * 1440); for (const r of ['bread', 'wood', 'stone', 'iron', 'gold']) s.setBalance(r, 1e9); });
    await page.waitForFunction(() => Alpine.store('reportStats')?.plan?.source === 'research');
    assert.equal((await plan()).research, true);
    await page.click('#stats-launch');
    await page.waitForSelector('#report-stats-dock .rpt-plan:not([hidden])');
    await page.getByRole('button', { name: 'Overview', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('#report-stats-dock .rpt-grid td[data-delta="gain"]').length > 0);
    await page.getByRole('button', { name: 'Report', exact: true }).first().click();

    // Town Centre: the widget in the page's flow, moving with the dock's choices.
    await page.goto(origin + '/town-centre/?lang=en');
    await page.waitForSelector('#town-report .rpt-inline:not([x-ignore]) .rpt-grid tbody tr');
    assert.equal(await page.locator('#town-report h2').textContent(), 'Projected report');
    await page.locator('#town-report').getByRole('button', { name: 'Garrison', exact: true }).click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('ks.lead-finder.v1')).role === 'garrison');
    await page.click('#stats-launch');
    await page.waitForSelector('#report-stats-dock:not([x-ignore]) .rpt-grid tbody tr');
    assert.equal(await page.locator('#report-stats-dock').getByRole('button', { name: 'Garrison', exact: true }).getAttribute('aria-pressed'), 'true', 'the dock and the page share the role');

    // Heroes, Buildings, Pets and the KvK planner: stars and widgets, Truegold, Advances, prep.
    await page.evaluate(() => {
      const L = PlayerLedger.shared();
      L.setBalance(HeroSpend.shardId('amadeus'), 300); L.setBalance(HeroSpend.widgetId('amadeus'), 100);
      L.setBuilding('town-center', 'TG1-4'); L.setPet('giant-rhino', { level: 15, advanced: false });
    });
    const published = async (route, source) => {
      await page.goto(origin + route + '?lang=en');
      await page.waitForFunction(s => Alpine.store('reportStats')?.plan?.source === s, source);
      return plan();
    };
    await published('/heroes/', 'hero-points');
    assert.deepEqual(await page.evaluate(() => Alpine.store('reportStats').plan.overrides.heroes.amadeus), { stars: 25, widget: 7 });
    assert.match(await page.locator('#leads-report .rpt-plan-label').textContent(), /Heroes/, 'the Lead Finder\'s widget shows the plan');
    await published('/buildings/', 'building-paths');
    assert.equal(await page.evaluate(() => Alpine.store('reportStats').plan.overrides.town), 'TG 2');
    await page.click('#stats-launch');
    await page.waitForFunction(() => document.querySelectorAll('#report-stats-dock .rpt-grid td[data-delta="gain"]').length === 6, null, { timeout: 5000 });
    await published('/pets/', 'pet-den');
    assert.deepEqual(await page.evaluate(() => Alpine.store('reportStats').plan.overrides.pets), { 'giant-rhino': 20 });
    const kvk = await published('/kvk-planner/', 'kvk-planner');
    assert.equal(kvk.label, 'KvK planner');
    assert.ok(Object.values(kvk.additive).some(r => r.atk > 0), 'governor gains from the prep plan');

    // The Battle Simulator takes the projection as your side.
    await page.goto(origin + '/battle-simulator/?lang=en');
    await page.waitForFunction(() => Alpine.store('reportStats')?.applicable);
    await page.click('#stats-launch');
    await page.waitForSelector('#report-stats-dock:not([x-ignore]) .rpt-grid tbody tr');
    await page.locator('#report-stats-dock').getByRole('button', { name: 'Rally', exact: true }).click();
    await page.locator('#report-stats-dock').getByRole('button', { name: 'Apply to your side' }).click();
    const sheet = await page.evaluate(() => { const f = Alpine.$data(document.querySelector('[x-data^="simulator"]')).f; return { atk: f['sim-atk-inf'], hero: f['sim-hero-cav'], role: f['sim-fight-role'] }; });
    assert.equal(sheet.hero, 'petra', 'the seated heroes');
    assert.ok(Number(sheet.atk) > 0, 'the projected attack');
    assert.ok(['rally', 'solo'].includes(sheet.role), 'the role follows the mode');

    // A guest sheet is someone else's account: its choices last for the visit only.
    const kept = await page.evaluate(() => localStorage.getItem('ks.lead-finder.v1'));
    await page.goto(origin + '/hero-gear/?lang=en&guest');
    await page.click('#stats-launch');
    await page.waitForSelector('#report-stats-dock:not([x-ignore]) .rpt-grid tbody tr');
    await page.locator('#report-stats-dock').getByRole('button', { name: 'Solo', exact: true }).click();
    assert.equal(await page.locator('#report-stats-dock').getByRole('button', { name: 'Solo', exact: true }).getAttribute('aria-pressed'), 'true', 'the guest sees its choice');
    assert.equal(await page.evaluate(() => localStorage.getItem('ks.lead-finder.v1')), kept, 'and the save keeps its own');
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
  console.log('Report stats UI: lazy load, rally figures, opponent debuffs, the Bear, plans and variants, overview, edges, Escape and close, reload, #report-stats and the 360px masthead pass at 390px and 1280px; Hero Gear, Governor Gear, Research, Heroes, Buildings, Pets and the KvK planner publish their plans; the Town Centre carries the widget inline; the Battle Simulator takes the projection as your side; a guest\'s choices stay out of the save.');
});
