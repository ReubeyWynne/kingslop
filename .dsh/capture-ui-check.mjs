import assert from 'node:assert/strict';
import { mkdtemp, mkdir, open, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { withBrowser } from './lib/browser-harness.cjs';
import { makeCapture } from './capture-fixture.mjs';

const input = page => page.locator('[data-import="files"]');
const row = (page, name) => page.locator(`[data-import="queue"] button[title="${name}"]`);
const capture = page => page.locator('[data-import="capture"]');
const account = page => capture(page).locator('[data-import="capture-account"]');
const save = page => page.locator('[data-import="apply"]');
const confirm = page => page.locator('[data-import="capture-confirm"]');
const remove = page => page.locator('[data-import="discard"]');
const group = (page, key) => capture(page).locator(`[data-capture-group="${key}"]`);
const fact = (page, key) => capture(page).locator(`[data-capture-row="${key}"]`);
const output = path.resolve('.dsh/import-preview');
const mixed = makeCapture({ format: 'pcapng', accounts: [{ alternateGear: true }, { sections: ['warAcademy'], clientPort: 40000 }] });

async function attach(page, name, bytes, state = 'review') {
  await input(page).setInputFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(bytes) });
  await row(page, name).and(page.locator(`[data-state="${state}"]`)).waitFor();
}

async function show(page, url) {
  await page.goto(url);
  await page.waitForFunction(() => window.Alpine?.store('ledger')?.ready);
  await page.locator('#import-launch').click();
}

await withBrowser({ root: path.resolve('_site') }, async ({ browser, origin }) => {
  await mkdir(output, { recursive: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' });
  const page = await context.newPage(), errors = [], requests = [];
  page.on('pageerror', error => errors.push(error.message));
  context.on('request', request => requests.push({ url: request.url(), method: request.method(), body: request.postData() }));

  try {
    await show(page, origin + '/?lang=en');
    assert(!requests.some(r => r.url.includes('capture-import-worker')), 'idle inbox fetches no decoder');
    const original = await page.evaluate(() => PlayerLedger.current().setResearch({ a3092: 2 }).revision);
    const requestStart = requests.length;
    await attach(page, 'two-accounts.pcapng', mixed);
    assert.equal(await account(page).inputValue(), '', 'a multi-account capture has no implicit destination account');
    assert(await save(page).isDisabled());
    await account(page).selectOption({ index: 2 });
    await group(page, 'research').waitFor();
    assert.equal(await capture(page).locator('details').count(), 1, 'the account without a Backpack does not receive the other account’s rows');
    await account(page).selectOption({ index: 1 });
    const gearSet = capture(page).locator('[data-capture-set="inf"]');
    assert.equal(await gearSet.inputValue(), '', 'do not choose between eligible heroes');
    await gearSet.selectOption('50004');
    await group(page, 'heroGear').locator('summary').click();
    await fact(page, 'heroGear:inf-helm').getByText(/30/).waitFor();
    await group(page, 'research').locator('summary').click();
    await fact(page, 'research:a3092').waitFor();
    assert.equal(await fact(page, 'research:a3092').getAttribute('data-conflict'), 'true');
    assert(!(await fact(page, 'research:a3092').locator('input').isChecked()), 'an older observation does not replace a newer value by default');
    assert(await save(page).isDisabled(), 'choosing an account and gear set is not consent to write');
    assert(await confirm(page).evaluate(box => {
      const rect = box.getBoundingClientRect();
      return document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2) === box;
    }), 'confirming the destination does not require scrolling back to the account selector');
    assert.deepEqual(await page.evaluate(async () => [PlayerLedger.current().snapshot().revision,
      (await (await window.ImportQueue.open()).all()).length, sessionStorage.getItem('bh:import:view')?.includes('two-accounts')]), [original, 0, false]);
    const readRequests = requests.slice(requestStart);
    assert(readRequests.some(r => /\/js\/capture-import-worker\.js\?v=[a-f0-9]+$/.test(r.url)), 'the reader uses the versioned static worker');
    assert(readRequests.every(r => new URL(r.url).origin === origin && r.method === 'GET' && r.body === null && !r.url.includes('two-accounts')),
      'reading a capture only fetches local static assets');
    assert(!readRequests.some(r => /ocr-(client|worker)|screen-import-reader/.test(r.url)), 'captures do not load OCR');

    await page.screenshot({ path: path.join(output, 'capture-review-390.png') });
    await confirm(page).check();
    await save(page).click();
    await row(page, 'two-accounts.pcapng').waitFor({ state: 'detached' });
    const saved = await page.evaluate(() => {
      const store = PlayerLedger.current(), state = store.snapshot(), hero = store.heroes().roster.amadeus, master = store.masters().roster.valora;
      return { revision: state.revision, hammer: store.balance('forgehammer').amount, minutes: store.balance('speedup-general').amount,
        gear: state.heroGear.pieces['inf-helm'], governor: store.governor('gear')['cav-1'], charm: store.governor('charms')['cav-1-1'],
        hero: [hero.level, hero.stars, hero.widget, hero.skills[0]],
        master: [master.affinity, master.ready, master.research, master.skills[0]], research: store.research().levels,
        provenance: store.balance('forgehammer').provenance, imports: state.imports.length,
        retainedAccountLabel: JSON.stringify(store.backup()).includes('Synthetic') };
    });
    assert.deepEqual({ ...saved, provenance: saved.provenance.source, at: saved.provenance.observedAt }, {
      revision: original + 1, hammer: 17, minutes: 17, gear: { quality: 'mythic', level: 30, mastery: 4 }, governor: 10, charm: 4,
      // The fixture's hero is level 75 with training level 99 (field 8), and the higher one fights.
      hero: [99, 26, 3, 4], master: [10, true, 2, 2], research: { a3092: 2, w7001: 1 },
      provenance: 'capture', at: new Date(1700000000123).toISOString(), imports: 1, retainedAccountLabel: false
    });

    await attach(page, 'renamed-copy.pcapng', mixed);
    await account(page).selectOption({ index: 1 });
    await gearSet.selectOption('50004');
    assert.equal(await capture(page).locator('details').count(), 1, 'only the unconfirmed old field remains in the copy');
    assert.equal(await group(page, 'research').locator('bdi').textContent(), '0/1');
    await remove(page).click();
    await page.evaluate(() => PlayerLedger.current().setBalance('mithril', 8));
    await page.locator('[data-import="undo"]').click();
    assert.deepEqual(await page.evaluate(() => {
      const store = PlayerLedger.current();
      return [store.balance('mithril').amount, store.balance('forgehammer').amount, store.research().levels, store.snapshot().imports.length];
    }), [8, null, { a3092: 2 }, 0]);

    await attach(page, 'mid-session.pcap', makeCapture({ accounts: [{ authenticated: false }] }), 'empty');
    await page.getByText('Include the game login in the capture.', { exact: true }).waitFor();
    await remove(page).click();
    await attach(page, 'malformed.pcap', Uint8Array.of(1, 2, 3, 4), 'failed');
    await page.getByText('Could not read this capture.', { exact: true }).waitFor();
    await remove(page).click();

    await show(page, origin + '/governor-gear/?guest&lang=en');
    await attach(page, 'guest-session.pcap', makeCapture());
    assert.match(await confirm(page).locator('..').textContent(), /Guest sheet/);
    await confirm(page).check();
    await save(page).click();
    await row(page, 'guest-session.pcap').waitFor({ state: 'detached' });
    assert.deepEqual(await page.evaluate(() => [PlayerLedger.current().balance('forgehammer').amount,
      PlayerLedger.shared().balance('forgehammer').amount]), [17, null]);
    await page.locator('[data-import="undo"]').click();
    assert.equal(await page.evaluate(() => PlayerLedger.current().balance('forgehammer').amount), null);

    await show(page, origin + '/governor-gear/?lang=en');
    // Keep an edited screenshot selected while a sizeable on-disk capture reads in the background.
    const dir = await mkdtemp(path.join(tmpdir(), 'kingslop-capture-'));
    try {
      const file = path.join(dir, 'large.pcapng'), out = await open(file, 'w');
      try {
        await out.writeFile(makeCapture({ format: 'pcapng' }));
        const block = Buffer.alloc(4 * 1024 * 1024);
        block.writeUInt32LE(0x00c0ffee, 0);
        block.writeUInt32LE(block.length, 4);
        block.writeUInt32LE(block.length, block.length - 4);
        for (let i = 0; i < 8; i++) await out.writeFile(block);
      } finally { await out.close(); }
      await input(page).setInputFiles(path.resolve('.dsh/import-fixtures/battle-report.jpg'));
      const shot = row(page, 'battle-report.jpg');
      await shot.and(page.locator('[data-state="review"]')).waitFor({ timeout: 150000 });
      const field = page.locator('[data-key="sim-foe-hea-arc"] [data-field="value"]');
      await field.fill('207.1');
      const layout = () => page.evaluate(() => [document.activeElement.closest('[data-key]')?.dataset.key,
        document.querySelector('.import-body').scrollTop, document.querySelector('[data-import="apply"]').getBoundingClientRect().top]);
      const initial = await layout();
      await input(page).setInputFiles(file);
      await row(page, 'large.pcapng').and(page.locator('[data-state="review"]')).waitFor();
      assert.deepEqual(await layout(), initial);
      assert.equal(await field.inputValue(), '207.1');
      await show(page, origin + '/research/?lang=ar');
      await row(page, 'battle-report.jpg').waitFor();
      assert.equal(await row(page, 'large.pcapng').count(), 0, 'only the screenshot survived navigation');
    } finally { await rm(dir, { recursive: true, force: true }); }

    await page.setViewportSize({ width: 320, height: 800 });
    await attach(page, 'arabic-review.pcapng', mixed);
    await row(page, 'arabic-review.pcapng').click();
    await account(page).selectOption({ index: 1 });
    await capture(page).getByText('التقاط اللعبة', { exact: true }).waitFor();
    await group(page, 'research').locator('summary').click();
    await fact(page, 'research:w7001').waitFor();
    assert(await page.evaluate(() => {
      const body = document.querySelector('.import-body');
      return document.documentElement.dir === 'rtl' && body.scrollWidth <= body.clientWidth + 1;
    }), 'capture review fits 320 px in RTL');
    await page.screenshot({ path: path.join(output, 'capture-review-rtl-320.png') });
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});
console.log('Capture inbox: account and gear choices, atomic save, timestamps, scoped undo, no upload or persistence, mixed review and 320 px RTL.');
