// A deep link opens the illustrated guide without starting OCR. The picker
// stays above it, the trigger gets focus back, and the guide fits a small phone.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { withBrowser } = require('./lib/browser-harness.cjs');
const root = path.resolve('_site');
const output = path.resolve('.dsh/import-preview');

withBrowser({ root }, async ({ browser, origin }) => {
  fs.mkdirSync(output, { recursive: true });
  for (const lang of ['en', 'de', 'ar', 'ja']) {
    const page = await browser.newPage({ viewport: { width: 320, height: 640 }, reducedMotion: 'reduce' });
    const errors = [], ocr = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (/\/(?:ocr-worker\.js|screen-import-reader\.mjs|models\/)/.test(request.url())) ocr.push(request.url()); });
    await page.goto(origin + '/events/?lang=' + lang);
    await page.waitForFunction(() => Boolean(window.Alpine));
    const dock = page.locator('#screen-import'), launch = page.locator('#import-launch'), guide = dock.locator('#screenshot-help');
    await launch.click();
    await dock.waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'import-title', 'the inbox receives focus as it opens');
    assert.equal(await guide.getAttribute('open'), null, 'the guide does not take over an empty inbox');
    assert.equal(await dock.locator('[data-import="pick"]').isVisible(), true);
    await page.keyboard.press('Escape');
    await dock.waitFor({ state: 'hidden' });
    assert.equal(await launch.evaluate(node => node === document.activeElement), true);

    await page.goto(origin + '/vip-calculator/?lang=' + lang + '#screenshot-recipe');
    await dock.locator('#screenshot-recipe').waitFor({ timeout: 15000 });
    assert.equal(await launch.getAttribute('aria-expanded'), 'true');
    assert.equal(await dock.locator('#screenshot-recipe li').count(), 8);
    await dock.locator('#screenshot-recipe img').evaluateAll(images => Promise.all(images.map(img => img.decode())));
    const fit = await page.evaluate(() => {
      const sheet = document.querySelector('.import-sheet').getBoundingClientRect();
      const pick = document.querySelector('.import-sheet [data-import="pick"]').getBoundingClientRect();
      const help = document.getElementById('screenshot-help').getBoundingClientRect();
      const rows = [...document.querySelectorAll('#screenshot-recipe li')].map(li => li.getBoundingClientRect());
      return sheet.left >= 0 && sheet.right <= innerWidth + 1 && sheet.bottom <= innerHeight + 1 && pick.bottom <= help.top
        && rows.every(b => b.left >= sheet.left - 1 && b.right <= sheet.right + 1) && document.documentElement.scrollWidth <= innerWidth + 1;
    });
    assert.equal(fit, true, lang + ' guide fits 320px and stays below the picker');
    assert.deepEqual(ocr, [], 'opening or following the guide is not an OCR request');
    assert.deepEqual(errors, []);
    await page.screenshot({ path: path.join(output, 'guide-' + lang + '-320.png') });
    await page.close();
  }
  console.log('Import guide: reachable from the shared header and old deep link, fits 320px including RTL, no OCR requests.');
}).catch(error => { console.error(error); process.exitCode = 1; });
