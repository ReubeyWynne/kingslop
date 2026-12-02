// Measure the production reader under mobile-size Chromium CPU emulation.
// Timings are diagnostic, not pass/fail thresholds on a shared runner.
const assert = require('node:assert/strict');
const path = require('node:path');
const { withBrowser } = require('./lib/browser-harness.cjs');
const community = require('./import-fixtures/community/truth.json');
const cases = {
  'overview-resources.jpg': { adapter: 'overview-resources', values: { bread: 597910000, 'pack-bread': 207600000, wood: 557270000, 'pack-wood': 208990000, stone: 104680000, 'pack-stone': 8070000, iron: 74320000, 'pack-iron': 51850000, gold: 3850000 } },
  'other-d1.jpg': { adapter: 'backpack-items', values: { 'hero-widget-chest-gen3': 4, 'hero-widget-chest-gen2': 4, 'hero-widget-chest-gen1': 34 } },
  'pet-list.jpg': { adapter: 'pet-list', values: { lion: 70, 'grizzly-bear': 26, moose: 50, cheetah: 50, bison: 60, lynx: 40, 'gray-wolf': 50 } },
  // Six phone screenshots supplied on 2 December 2026, at 1290 × 2796. `doubt` lists
  // fields that must be flagged for a look; their values are not compared.
  'other-e1.jpg': { adapter: 'backpack-items', values: { 'hero-widget-chest-gen3': 21 } },
  'other-e2.jpg': { adapter: 'backpack-items', values: { 'common-taming-mark': 29, mithril: 98, forgehammer: 6916, 'mythic-hero-shard': 2273, 'epic-hero-shard': 96, 'rare-hero-shard': 6 } },
  ...Object.fromEntries(Object.entries(community).map(([file, truth]) => ['community/' + file, truth])),
  // Hero gear and governor screens share the teal backdrop, so they come last:
  // the governor probe may fetch its descriptors for either.
  '/gear-fixtures/petra-s3.jpg': { adapter: 'hero-gear', values: gear('cav', [78, 11], [54, 10], [52, 10], [79, 10]) },
  '/gear-fixtures/marlin-red.jpg': { adapter: 'hero-gear', values: gear('arc', [20, 12], [85, 10], [88, 10], [100, 12]) },
  // The upgrade arrow hides the last digit of the boots' +2?.
  '/gear-fixtures/amadeus.jpg': { adapter: 'hero-gear', values: gear('inf', [100, 11], [56, 14], [39, 13], [null, 12]), doubt: ['gear-inf-boots-level'] },
  // The gold ring's card is close to the red one and one trousers charm is a close call: both are checked.
  '/governor-fixtures/profile-gold-t3.jpg': { adapter: 'governor-profile', doubt: ['gov-arc-1', 'gov-inf-2-2'], values: {
    'gov-cav-1': 23, 'gov-cav-2': 23, 'gov-inf-1': 27, 'gov-inf-2': 27, 'gov-arc-1': 24, 'gov-arc-2': 24,
    ...charms('cav', 6), ...charms('inf', 9), ...charms('arc', 7) } },
};
function gear(troop, ...pieces) {
  return Object.fromEntries(['helm', 'gloves', 'chest', 'boots'].flatMap((slot, i) => [
    ['gear-' + troop + '-' + slot + '-level', pieces[i][0]], ['gear-' + troop + '-' + slot + '-mastery', pieces[i][1]]]));
}
function charms(troop, level) {
  return Object.fromEntries([1, 2].flatMap(piece => [1, 2, 3].map(c => ['gov-' + troop + '-' + piece + '-' + c, level])));
}
withBrowser({ root: path.resolve('_site'), mounts: { '/fixtures/': path.resolve('.dsh/import-fixtures'), '/gear-fixtures/': path.resolve('.dsh/gear-fixtures'), '/governor-fixtures/': path.resolve('.dsh/governor-fixtures') } }, async ({ browser, origin }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  try {
    const page = await context.newPage(), cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const governor = [];
    let teal = false;
    page.on('request', request => {
      if (/\/(?:img\/governor\/(?:gear|charms)\/|js\/governor-import-art\.bin)/.test(new URL(request.url()).pathname)) governor.push(request.url());
    });
    await page.goto(origin + '/events/?lang=en');
    for (const [file, expected] of Object.entries(cases)) {
      if (!teal && /^(hero-gear|governor-profile)$/.test(expected.adapter)) {
        teal = true;
        assert.deepEqual(governor, [], 'unrelated files do not fetch governor templates or artwork');
      }
      const result = await page.evaluate(async file => {
        const { createImportReader } = await import('/js/screen-import-reader.mjs');
        window.corpusReader ??= createImportReader({ onMetrics: metrics => { window.corpusMetrics = metrics; } });
        const blob = await (await fetch(file.startsWith('/') ? file : '/fixtures/' + file)).blob();
        const result = await window.corpusReader.read(blob);
        return { status: result.status, adapter: result.adapter, proposals: result.proposals?.map(p => ({ id: p.id, value: p.value, confidence: p.confidence, crop: !!p.crop })), metrics: window.corpusMetrics };
      }, file);
      console.log(`${file}: ${Math.round(result.metrics.totalMs)} ms, ${result.metrics.reads.worker} worker reads, ${result.metrics.route}`);
      assert.equal(result.status, expected.status || 'review', file);
      if (!expected.values) continue;
      assert.equal(result.adapter, expected.adapter, file);
      const doubt = new Set(expected.doubt || []), byId = new Map(result.proposals.map(p => [p.id, p]));
      doubt.forEach(id => assert.ok(byId.get(id) && byId.get(id).confidence < 0.75, file + ': ' + id + ' is flagged for a look'));
      const nonempty = result.proposals.filter(p => p.value !== null && !doubt.has(p.id));
      const want = Object.fromEntries(Object.entries(expected.values).filter(([id]) => !doubt.has(id)));
      assert.deepEqual(Object.fromEntries(nonempty.map(p => [p.id, p.value])), want, file);
      assert.ok(nonempty.every(p => p.confidence >= 0.75 && p.crop), file + ': expected values are supported by screenshot evidence');
    }
  } finally { await context.close(); }
  console.log('Real OCR: no lost known fields, no invented cropped fields, unsupported arena rejected.');
}).catch(error => { console.error(error); process.exitCode = 1; });
