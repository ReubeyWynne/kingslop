// Verify the real worker, queue continuity and writes from pages with no destination forms.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { withBrowser } = require('./lib/browser-harness.cjs');

const fixtures = {
  report: 'import-fixtures/battle-report.jpg',
  resources: 'import-fixtures/overview-resources.jpg',
  speedups: 'import-fixtures/overview-speedups.jpg',
  backpack: 'import-fixtures/other-d1.jpg',
  pets: 'import-fixtures/pet-list.jpg',
  gear: 'gear-fixtures/howard.jpg',
  governor: 'governor-fixtures/profile-purple.png',
  overview: 'import-fixtures/bonus-overview-1.jpg'
};
const root = path.resolve('_site');
const output = path.resolve('.dsh/import-preview');
const asset = name => path.resolve('.dsh', fixtures[name]);
const pick = page => page.locator('[data-import="files"]');
const dock = page => page.locator('#screen-import');
const queued = page => dock(page).locator('[data-import="queue"] button');
const ready = (page, n) => queued(page).and(page.locator('[data-state="review"]')).nth(n - 1).waitFor({ timeout: 155000 });
const file = (page, name) => queued(page).and(page.locator(`[title="${path.basename(fixtures[name])}"]`));
const apply = page => dock(page).locator('[data-import="apply"]');
const status = page => dock(page).locator('[data-import="status"]');

withBrowser({ root, mounts: { '/fixtures/': path.resolve('.dsh') } }, async ({ browser, origin }) => {
  fs.mkdirSync(output, { recursive: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' });
  const page = await context.newPage();
  const errors = [], governorRequests = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', request => {
    if (/\/img\/governor\/(gear|charms)\//.test(new URL(request.url()).pathname)) governorRequests.push(request.url());
  });
  try {
    await page.goto(origin + '/?lang=en');
    await page.waitForFunction(() => Boolean(window.Alpine));
    await page.locator('#import-launch').click();
    const chooser = page.waitForEvent('filechooser');
    await dock(page).locator('[data-import="pick"]').click();
    await (await chooser).setFiles(asset('report'));
    await ready(page, 1);
    assert.deepEqual(governorRequests, [], 'a report on a cold import must not request governor art');

    const field = dock(page).locator('[data-key="sim-foe-hea-arc"] [data-field="value"]');
    await field.scrollIntoViewIfNeeded();
    await field.fill('207.1');
    const layout = () => page.evaluate(() => {
      const rect = selector => {
        const { x, y, width, height } = document.querySelector(selector).getBoundingClientRect();
        return [x, y, width, height];
      };
      return { sheet: rect('.import-sheet'), save: rect('[data-import="apply"]'), scroll: document.querySelector('.import-body').scrollTop,
        active: document.querySelector('[data-import="queue"] [aria-current="true"]').dataset.file,
        field: document.activeElement.closest('[data-key]')?.dataset.key };
    });
    const before = await layout();
    assert.equal(before.field, 'sim-foe-hea-arc');
    assert.ok(before.scroll > 0, 'the review is scrolled before the other reads start');

    const rest = Object.values(fixtures).slice(1);
    // An actual drop event on the page, not on a page-specific upload control.
    await page.evaluate(async names => {
      const files = await Promise.all(names.map(async name => {
        const b = await (await fetch('/fixtures/' + name)).blob();
        return new File([b], name.split('/').at(-1), { type: b.type });
      }));
      const dataTransfer = new DataTransfer();
      files.forEach(file => dataTransfer.items.add(file));
      document.querySelector('main').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
    }, rest);
    await ready(page, 8);
    assert.deepEqual(await layout(), before, 'background completions leave review selection, focus, scroll and save geometry alone');
    assert.equal(await field.inputValue(), '207.1');
    assert.deepEqual(await queued(page).evaluateAll(rows => rows.map(row => row.title)), Object.values(fixtures).map(name => path.basename(name)));
    await page.screenshot({ path: path.join(output, 'mixed-review-390.png') });

    await page.goto(origin + '/events/?lang=en');
    await page.waitForFunction(() => Boolean(window.Alpine));
    await page.locator('#import-launch').click();
    await ready(page, 8);
    await field.waitFor();
    assert.equal(await field.inputValue(), '207.1', 'the draft, even before blur, follows the file onto Events');
    assert.equal((await layout()).active, before.active);
    await page.waitForFunction(top => Math.abs(document.querySelector('.import-body').scrollTop - top) <= 1, before.scroll);
    assert.deepEqual(await page.evaluate(() => PlayerLedger.shared().snapshot().imports), [], 'OCR and review do not write player data');

    // The existing draft deliberately differs; the normal Save action must not overwrite it.
    await page.evaluate(() => localStorage.setItem('bh:sim:v1', JSON.stringify({ 'sim-atk-inf': '42', room: 'forest' })));
    await apply(page).click();
    await dock(page).locator('[data-import="replace"]').waitFor();
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('bh:sim:v1'))['sim-atk-inf']), '42');
    await dock(page).locator('[data-import="replace"]').click();
    await status(page).filter({ hasText: 'Saved' }).waitFor();
    assert.deepEqual(await page.evaluate(() => {
      const draft = JSON.parse(localStorage.getItem('bh:sim:v1'));
      return [draft['sim-atk-inf'], draft['sim-foe-hea-arc'], draft.room, PlayerLedger.shared().combat().stats];
    }), ['30.5', '207.1', 'forest', {}]);

    for (const name of Object.keys(fixtures).slice(1)) {
      await file(page, name).click();
      await apply(page).click();
      await status(page).filter({ hasText: 'Saved' }).waitFor();
    }
    const write = await page.evaluate(() => {
      const p = PlayerLedger.shared(), save = p.snapshot();
      return { bread: p.balance('bread').amount, training: p.balance('speedup-training').amount, chest: p.balance('hero-widget-chest-gen1').amount,
        lion: p.pets().roster.lion.level, gear: Object.keys(save.heroGear.pieces).length, cap: p.governor('gear')['cav-1'],
        charm: p.governor('charms')['cav-1-1'], squads: p.combat().overview.squads.health, sources: save.imports.map(record => record.sourceType) };
    });
    assert.equal(write.bread, 597910000);
    assert.equal(write.training, 11530);
    assert.equal(write.chest, 34);
    assert.equal(write.lion, 70);
    assert.equal(write.gear, 4);
    assert.equal(write.cap, 7);
    assert.equal(write.charm, 3);
    assert.equal(write.squads, 50.9);
    assert.equal(write.sources.length, 7, 'battle reports use the separate simulator draft');

    // A corrupt file stays visible until removed and never changes another entry.
    await page.evaluate(() => {
      const clipboardData = new DataTransfer();
      clipboardData.items.add(new File(['broken image'], 'broken.png', { type: 'image/png' }));
      document.querySelector('main').dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }));
    });
    await queued(page).and(page.locator('[data-state="failed"]')).waitFor({ timeout: 30000 });
    const broken = queued(page).and(page.locator('[title="broken.png"]'));
    await broken.click();
    assert.equal(await dock(page).locator('[data-import="retry"]').isVisible(), true);
    await dock(page).locator('[data-import="discard"]').click();
    assert.equal(await broken.count(), 0);
    assert.deepEqual(errors, []);
  } catch (error) {
    await page.screenshot({ path: path.join(output, 'mixed-failure.png') }).catch(() => {});
    throw error;
  } finally { await context.close(); }

  const desktop = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  try {
    const p = await desktop.newPage();
    await p.goto(origin + '/governor-gear/?guest&lang=en');
    await p.waitForFunction(() => Boolean(window.Alpine));
    await p.locator('#import-launch').click();
    await pick(p).setInputFiles(asset('governor'));
    await ready(p, 1);
    const charm = dock(p).locator('[data-key="gov-arc-2-3"] [data-field="value"]');
    await charm.fill('3');
    const view = () => p.evaluate(() => [document.activeElement.closest('[data-key]')?.dataset.key,
      document.querySelector('.import-body').scrollTop, document.querySelector('[data-import="apply"]').getBoundingClientRect().top]);
    const before = await view();
    await pick(p).setInputFiles(asset('resources'));
    await ready(p, 2);
    assert.deepEqual(await view(), before, 'desktop review also stays in place');
    await p.screenshot({ path: path.join(output, 'guest-review-1280.png') });
    await apply(p).click();
    await status(p).filter({ hasText: 'Saved' }).waitFor();
    assert.deepEqual(await p.evaluate(() => [PlayerLedger.current().governor('gear')['cav-1'], PlayerLedger.shared().governor('gear')['cav-1']]), [7, null]);
    await dock(p).locator('[data-import="undo"]').click();
    assert.equal(await p.evaluate(() => PlayerLedger.current().governor('gear')['cav-1']), null);
  } finally { await desktop.close(); }
  console.log('Global import: eight real screenshot types, stable mixed review, navigation, draft replacement, failure and guest isolation.');
}).catch(error => { console.error(error); process.exitCode = 1; });
