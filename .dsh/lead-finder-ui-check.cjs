// Lead finder UI — the Heroes page's "Your best leads": roster and Bonus
// Overview in, ranked lineups out, the overview kept in the shared save.
const assert = require('node:assert/strict'), path = require('node:path');
const { withBrowser } = require('./lib/browser-harness.cjs');

// Every line the finder writes has words in every language: a key a dictionary lacks falls
// back to the finder's English, never to undefined (which threw inside the save's listeners).
{
  const fs = require('node:fs'), source = fs.readFileSync('js/pages/lead-finder.mjs', 'utf8'), start = source.indexOf('const EN = {');
  const EN = Function('return ' + source.slice(start + 11, source.indexOf('};', start) + 1))();
  const sandbox = {}; for (const file of fs.readdirSync('i18n').filter(f => f.endsWith('.js'))) Function('window', fs.readFileSync('i18n/' + file, 'utf8'))(sandbox);
  for (const [, key] of source.matchAll(/\b(?:t|fill)\('([a-zA-Z]+)'[,)]/g)) {
    if (EN[key] !== undefined) continue;
    for (const [lang, words] of Object.entries(sandbox.__BH_I18N_DATA)) assert.notEqual(words['leads.' + key], undefined, 'leads.' + key + ' has no English fallback and no ' + lang + ' text');
  }
}
withBrowser({ root: path.resolve('_site') }, async ({ browser, origin }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' }), page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const status = () => page.locator('.lead-status').textContent();
  const rows = () => page.locator('.lead-row').count();
  await page.goto(origin + '/heroes/?lang=en#leads');
  await page.waitForFunction(() => !document.querySelector('.lead-jobs').disabled);
  assert.match(await status(), /Mark the heroes you own/);
  assert.equal(await rows(), 0);
  assert.equal(await page.locator('.lead-best').isHidden(), true, 'no best lineup before the roster');
  const chips = () => page.locator('.lead-inputs li').evaluateAll(list => Object.fromEntries(list.map(li => [li.dataset.input, li.dataset.have])));
  assert.deepEqual(await chips(), { heroes: 'no', overview: 'est', gear: 'no', town: 'no', valora: 'no', troops: 'est', rally: 'est', pets: 'no' }, 'every input the Bear needs, as chips');
  assert.equal(await page.locator('.lead-inputs [data-input="gear"] a').getAttribute('href'), '../hero-gear/');
  assert.equal(await page.locator('.lead-inputs [data-input="overview"] a').getAttribute('href'), '#bonus-overview');
  await page.evaluate(() => {
    const s = PlayerLedger.shared();
    for (const [key, stars, widget] of [['amadeus', 30, 10], ['petra', 30, 10], ['marlin', 30, 10], ['rosa', 24, 4], ['jabel', 24, 0]]) s.setHero(key, { level: null, stars, widget, skills: null });
    KS_SERVER_AGE.setGeneration(4);
  });
  await page.waitForFunction(() => document.querySelectorAll('.lead-row').length === 3);
  // No Bonus Overview yet: every box carries the generation's typical 250% as a ghost value, and the status says nothing about it.
  assert.deepEqual(await page.locator('[data-stat="inf.attack"]').evaluate(n => [n.placeholder, n.classList.contains('ghost')]), ['250', true]);
  assert.doesNotMatch(await status(), /typical/);
  assert.equal(await page.locator('.lead-best .lead-hero-name b').allTextContents().then(t => t.join('/')), 'Amadeus/Petra/Marlin', 'the best lineup leads the dossier');
  assert.equal(await page.locator('.lead-best .hero-star-row').first().locator('[data-on]').count(), 5, 'roster stars on the portrait');
  assert.match(await page.locator('#leads .lead-verdict').textContent(), /more Bear damage|Level with/);
  // The report stats widget stands in the dossier, in the Bear role, with the best lineup seated.
  const inline = page.locator('#leads-report');
  await page.waitForFunction(() => document.querySelectorAll('#leads-report .rpt-grid tbody tr').length === 3);
  assert.match(await inline.locator('.rpt-grid tbody tr').first().locator('td').first().textContent(), /^\s*\+\d/);
  assert.equal(await inline.locator('.rpt-role [aria-pressed="true"]').textContent(), 'Bear');
  await page.waitForFunction(() => [...document.querySelectorAll('#leads-report .rpt-seat select')].map(s => s.value).join('/') === 'amadeus/petra/marlin');
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('ks.lead-finder.v1')).lineup), { inf: 'amadeus', cav: 'petra', arc: 'marlin' }, 'the best lineup is seated for every page');
  assert.equal(await page.locator('.lead-foes').isHidden(), true, 'no opponents for the Bear');
  // With no overview, gear, Town Centre or Valora the answer is provisional: a dashed frame, a ◇ naming
  // what stands in, the damage open-ended and what it's waiting for as ? marks.
  assert.equal(await page.locator('.lead-best').getAttribute('data-provisional'), '');
  assert.equal(await page.locator('#lead-best-est').isVisible(), true);
  assert.match(await page.locator('#lead-best-est .motif-names').textContent(), /Bonus Overview/);
  assert.deepEqual(await page.locator('.lead-unknowns li').allTextContents(), ['Hero gear', 'Town Centre', 'Valora', 'Pets']);
  assert.equal(await page.locator('output.lead-damage-value').getAttribute('data-open'), '');
  assert.equal(await inline.locator('.rpt-inputs [data-input="gear"]').getAttribute('data-have'), 'no', 'the widget names the gear it is missing');
  assert.equal(await page.locator('.lead-best').evaluate(n => getComputedStyle(n).borderTopStyle), 'dashed');
  // The best Bear lineup's damage for one march of 1/15 of the rally capacity, estimated from the joiner cap until typed.
  assert.match(await page.locator('.lead-damage').textContent(), /85,000 troops = 1\/15 of a 1,275,000 rally \(estimated/);
  const damageAt = () => page.locator('.lead-damage-value').textContent();
  assert.equal(await page.locator('.lead-hist-bar').count(), 24, 'a 24-bin histogram');
  assert.ok(await page.locator('.lead-hist-bar[data-band]').count() >= 8, 'the 80% band lit');
  assert.match(await page.locator('.lead-damage-band').first().textContent(), /^80% of hits land between \S+ and \S+$/);
  assert.match(await page.locator('.lead-damage-range').textContent(), /^Across rallies: \S+ with no joiner heroes to \S+ with the best four \(.+\)\.$/, 'the range across joiners');
  const estimated = await damageAt();
  await page.locator('#bonus-overview summary').click();
  await page.locator('.lead-rally-cap input').fill('1800000');
  await page.locator('.lead-rally-cap input').press('Tab');
  await page.waitForFunction(() => /120,000 troops = 1\/15 of a 1,800,000 rally\./.test(document.querySelector('.lead-damage .lead-answer-note').textContent));
  assert.notEqual(await damageAt(), estimated, 'a bigger rally, a bigger march, more damage');
  const noValora = await damageAt();
  await page.evaluate(() => PlayerLedger.shared().setMaster('valora', { affinity: 90, ready: true, skills: [0, 0, 0, 0] }));
  await page.waitForFunction(() => /Valora \+24%/.test(document.querySelector('.lead-damage .lead-answer-note').textContent));
  assert.notEqual(await damageAt(), noValora, 'Valora\'s talent adds to the damage');
  await page.locator('#bonus-overview summary').click();

  // A hero gear screenshot lands in the save; the gear chip and the open list follow it.
  await page.evaluate(() => {
    // What the import dock applies for a hero gear shot (js/pages/screen-import.mjs apply).
    const piece = { quality: 'mythic', level: 40, mastery: 5 }, s = PlayerLedger.shared(), snap = s.snapshot();
    const itemDelta = Object.fromEntries(['inf-helm', 'cav-helm', 'arc-helm'].map(id => [id, { before: null, after: piece }]));
    s.applyImport({ id: 'shot-gear', sourceType: 'hero-gear', at: new Date().toISOString(), contentHash: 'a'.repeat(64), confirmation: 'confirmed', itemDelta }, snap.revision);
  });
  await page.waitForFunction(() => document.querySelector('.lead-inputs [data-input="gear"]').dataset.have === 'yes');
  assert.deepEqual(await page.locator('.lead-unknowns li').allTextContents(), ['Town Centre', 'Pets']);
  assert.equal(await page.locator('.lead-best').getAttribute('data-provisional'), '', 'still waiting on the Town Centre and stats');

  // Typing a whole troop row saves it as the Bonus Overview, not as report stats.
  await page.locator('#bonus-overview summary').click();
  for (const [stat, value] of [['attack', 300], ['lethality', 280], ['defense', 300], ['health', 270]]) await page.locator(`[data-stat="arc.${stat}"]`).fill(String(value));
  await page.waitForFunction(() => (PlayerLedger.shared().combat().overview.arc || {}).health === 270);
  assert.deepEqual(await page.evaluate(() => PlayerLedger.shared().combat().stats), {});
  // Archers typed: their boxes lose the ghost, infantry and cavalry keep it, and the empty Squads' row is marked unknown.
  assert.equal(await page.locator('[data-stat="arc.attack"]').evaluate(n => n.classList.contains('ghost')), false);
  assert.equal(await page.locator('[data-stat="cav.health"]').getAttribute('placeholder'), '250');
  assert.equal(await page.locator('tr.lead-squads').getAttribute('data-unknown'), '');
  assert.equal(await page.locator('#bonus-overview .seal').getAttribute('data-state'), 'saved', 'the seal shows the save');

  // A real import saves a whole row and refreshes the mounted lead finder.
  await page.locator('[data-import="files"]').setInputFiles(path.resolve('.dsh/import-fixtures/bonus-overview-1.jpg'));
  await page.locator('#screen-import [data-state="review"]').waitFor({ timeout: 95000 });
  await page.locator('#screen-import [data-import="apply"]').click();
  await page.locator('#screen-import [data-import="status"]').filter({ hasText: 'Saved 4 values' }).waitFor();
  await page.waitForFunction(() => (PlayerLedger.shared().combat().overview.squads || {}).health === 50.9);
  assert.equal(await page.locator('[data-stat="squads.attack"]').inputValue(), '162.4');
  assert.equal(await page.locator('[data-stat="inf.attack"]').inputValue(), '', 'an incomplete imported row is not saved or guessed');
  assert.equal(await page.locator('tr.lead-squads').getAttribute('data-unknown'), null, 'a whole Squads’ row clears the mark');
  await page.locator('#import-launch').click();

  // A rally ranks against the four stock opponents.
  await page.locator('#leads label:has(input[value="rally"])').click();
  await page.waitForFunction(() => /Ranked from/.test(document.querySelector('.lead-status').textContent) && document.querySelectorAll('#leads .lead-cell').length === 16);
  assert.equal(await page.locator('.lead-foes').isVisible(), true);
  assert.deepEqual(await page.locator('.lead-best .lead-cell > span').allTextContents(), ['F2P', 'Dolphin', 'Whale', 'Kraken']);
  await page.waitForFunction(() => document.querySelector('#leads-report .rpt-role [aria-pressed="true"]')?.textContent === 'Rally', null, { timeout: 5000 });
  // The widget's role picks the job back.
  await inline.locator('.rpt-role button', { hasText: 'Garrison' }).click();
  await page.waitForFunction(() => document.querySelector('#leads input[value="garrison"]').checked && /Ranked from/.test(document.querySelector('.lead-status').textContent));
  await page.locator('#leads label:has(input[value="rally"])').click();
  await page.waitForFunction(() => /Ranked from/.test(document.querySelector('.lead-status').textContent) && document.querySelectorAll('#leads .lead-cell').length === 16);

  // Joiners start from the job's usual list; city buffs and pets move the ranking's numbers.
  await page.locator('#lead-extras summary').click();
  assert.deepEqual(await page.locator('[data-joiner][data-field="key"]').evaluateAll(s => s.map(x => x.value)), ['chenko', 'yeonwoo', 'amane', 'amadeus']);
  assert.match(await page.locator('.lead-joiners legend').textContent(), /Rally lead/);
  assert.match(await page.locator('.lead-pets .note').textContent(), /No pets in your save/);
  await page.locator('#leads label:has(input[value="bear"])').click();
  await page.waitForFunction(() => document.querySelectorAll('.lead-row').length === 3 && document.querySelector('.lead-mix'));
  assert.deepEqual(await page.locator('[data-joiner][data-field="key"]').evaluateAll(s => s.map(x => x.value)), ['chenko', 'yeonwoo', 'amane', 'margot'], 'the Bear keeps its own joiners');
  const mixOf = () => page.locator('.lead-mix-legend').textContent();
  const before = await mixOf();
  await page.locator('[data-joiner="3"][data-field="key"]').selectOption('');
  await page.locator('[data-city="attack"]').selectOption('20');
  await page.evaluate(() => PlayerLedger.shared().setPet('giant-rhino', { level: 60, advanced: false }));
  await page.waitForFunction(() => /Giant Rhino 60: attack \+6%/.test(document.querySelector('.lead-pets .note').textContent));
  assert.equal(typeof before, 'string');
  const prefs = await page.evaluate(() => JSON.parse(localStorage.getItem('ks.lead-finder.v1')));
  assert.deepEqual(prefs.joiners.bear.map(j => j.key), ['chenko', 'yeonwoo', 'amane']);
  assert.equal(prefs.city.attack, 20);
  // The city buff is the widget's too.
  await page.waitForFunction(() => /City buffs \+20%/.test(document.querySelector('#leads-report .rpt-buffs summary small')?.textContent));
  assert.equal(prefs.rallyCap, 1800000, 'the rally capacity is remembered');
  await page.locator('.lead-joiners .directory-reset').click();
  await page.waitForFunction(() => document.querySelector('[data-joiner="3"][data-field="key"]').value === 'margot');

  await page.reload();
  await page.waitForFunction(() => document.querySelector('[data-stat="arc.health"]').value === '270');
  assert.equal(await page.locator('[data-city="attack"]').inputValue(), '20', 'city buffs come back');
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const wide = await page.evaluate(() => [...document.querySelectorAll('#leads, #leads *')].filter(el => el.getBoundingClientRect().right > document.documentElement.clientWidth + 1).map(el => el.className || el.tagName));
    assert.deepEqual(wide, [], `nothing overflows at ${width}px`);
  }
  assert.deepEqual(errors, []);
  await context.close();
  console.log('Lead finder UI: empty state, roster ranking, Bonus Overview save, rally opponents, joiners, city buffs, pets, reload and widths pass.');
});
