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
  ...Object.fromEntries(Object.entries(community).map(([file, truth]) => ['community/' + file, truth]))
};
withBrowser({ root: path.resolve('_site'), mounts: { '/fixtures/': path.resolve('.dsh/import-fixtures') } }, async ({ browser, origin }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  try {
    const page = await context.newPage(), cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const governor = [];
    page.on('request', request => {
      if (/\/(?:img\/governor\/(?:gear|charms)\/|js\/governor-import-art\.bin)/.test(new URL(request.url()).pathname)) governor.push(request.url());
    });
    await page.goto(origin + '/events/?lang=en');
    for (const [file, expected] of Object.entries(cases)) {
      const result = await page.evaluate(async file => {
        const { createImportReader } = await import('/js/screen-import-reader.mjs');
        window.corpusReader ??= createImportReader({ onMetrics: metrics => { window.corpusMetrics = metrics; } });
        const blob = await (await fetch('/fixtures/' + file)).blob();
        const result = await window.corpusReader.read(blob);
        return { status: result.status, adapter: result.adapter, proposals: result.proposals?.map(p => ({ id: p.id, value: p.value, confidence: p.confidence, crop: !!p.crop })), metrics: window.corpusMetrics };
      }, file);
      console.log(`${file}: ${Math.round(result.metrics.totalMs)} ms, ${result.metrics.reads.worker} worker reads, ${result.metrics.route}`);
      assert.equal(result.status, expected.status || 'review', file);
      if (!expected.values) continue;
      assert.equal(result.adapter, expected.adapter, file);
      const nonempty = result.proposals.filter(p => p.value !== null);
      assert.deepEqual(Object.fromEntries(nonempty.map(p => [p.id, p.value])), expected.values, file);
      assert.ok(nonempty.every(p => p.confidence >= 0.75 && p.crop), file + ': expected values are supported by screenshot evidence');
    }
    assert.deepEqual(governor, [], 'unrelated files do not fetch governor templates or artwork');
  } finally { await context.close(); }
  console.log('Real OCR: no lost known fields, no invented cropped fields, unsupported arena rejected.');
}).catch(error => { console.error(error); process.exitCode = 1; });
