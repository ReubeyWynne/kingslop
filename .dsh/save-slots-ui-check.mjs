import assert from 'node:assert/strict';
import path from 'node:path';
import { withBrowser } from './lib/browser-harness.cjs';
import { createSnapshot } from '../packages/kingshot/ledger.mjs';
import { makeCapture } from './capture-fixture.mjs';

const report = path.resolve('.dsh/import-fixtures/battle-report.jpg');
const screenshot = target => target.locator('[data-import="queue"] button[title="battle-report.jpg"]');
const reportField = target => target.locator('[data-key="sim-foe-hea-arc"] [data-field="value"]');
const undo = target => target.locator('[data-import="undo"]');
const capture = target => target.locator('[data-import="capture-confirm"]');
const apply = target => target.locator('[data-import="apply"]');
const balance = target => target.evaluate(() => PlayerLedger.shared().balance('forgehammer').amount);
const attachReport = async target => {
  await target.locator('[data-import="files"]').setInputFiles(report);
  await screenshot(target).and(target.locator('[data-state="review"]')).waitFor({ timeout: 150000 });
};
const attachCapture = async (target, sections = ['backpack']) => {
  await target.locator('[data-import="files"]').setInputFiles({
    name: 'slot-test.pcap', mimeType: 'application/octet-stream',
    buffer: Buffer.from(makeCapture({ accounts: [{ sections }] }))
  });
  const row = target.locator('[data-import="queue"] [title="slot-test.pcap"][data-state="review"]');
  await row.click();
};
const openInbox = async target => {
  await target.locator('#import-launch').click();
  await target.locator('#screen-import:not([x-ignore])').waitFor();
};
const closeInbox = target => target.locator('.import-close').click();
const openPage = async (target, url) => {
  await target.goto(url);
  await target.waitForFunction(() => window.Alpine?.store('ledger')?.ready);
};

await withBrowser({ root: path.resolve('_site'), launchOptions: { channel: 'chromium', ignoreDefaultArgs: ['--disable-back-forward-cache'] } }, async ({ browser, origin }) => {
  const context = await browser.newContext({ viewport: { width: 320, height: 760 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  const at = '2026-01-01T00:00:00.000Z';
  const old = createSnapshot({ at });
  old.inventory.bread = { amount: 7, status: 'confirmed', provenance: { at, source: 'manual' } };
  const keys = {
    'bh:player-ledger:v1': old,
    'bh:player-history:v1': { schemaVersion: 1, entries: [{ at, id: 'bread', before: null, after: 7, source: 'manual' }] },
    'bh:island-plan:v1': { v: 1, pieces: [[1647, 'build_7000', 0]], surfaces: [[1500, 'garden_path']] },
    'bh:sim:v1': { room: 'canyon', 'sim-atk-inf': '42' },
    'bh:guide': { swipe: 'done', door: 'done', rail: 'done' },
    'bh:import:view': { views: {}, edits: {}, undo: { value: { type: 'ledger' }, report: false } }
  };
  await page.addInitScript(keys => {
    addEventListener('pageshow', event => {
      if (event.persisted && location.pathname === '/events/') sessionStorage.setItem('slots-test-restored', '1');
    });
    if (sessionStorage.getItem('slots-test')) return;
    for (const [key, value] of Object.entries(keys)) (key === 'bh:import:view' ? sessionStorage : localStorage).setItem(key, JSON.stringify(value));
    sessionStorage.setItem('bh:active-save-slot:v1', 'invalid');
    sessionStorage.setItem('slots-test', '1');
  }, keys);
  const url = origin + '/?lang=es#yours';
  const picker = page.locator('#save-slots');
  const trigger = page.locator('#page-contents [data-save-slots-open]');
  const ready = () => page.waitForFunction(() => window.Alpine?.store('ledger')?.ready);
  const open = async () => {
    await page.locator('#ledger-btn').click();
    await trigger.focus();
    await page.keyboard.press('Enter');
    await picker.waitFor();
  };
  const choose = id => picker.locator('select').selectOption(id);
  const submit = selector => Promise.all([page.waitForEvent('domcontentloaded'), picker.locator(selector).click()]);
  try {
    await page.goto(url);
    await ready();
    assert.equal(await page.evaluate(() => SaveSlots.id), 'default');
    assert.equal(await page.evaluate(() => PlayerLedger.shared().balance('bread').amount), 7);
    assert.equal(await page.evaluate(() => PlayerLedger.shared().history('bread')[0].after), 7);
    await openInbox(page);
    assert(await undo(page).isHidden(), 'an old undo without scope is discarded');
    await attachReport(page);
    await page.waitForFunction(() => window.I18N?.lang === 'es');
    await reportField(page).fill('207,1');
    await closeInbox(page);
    await page.evaluate(() => history.replaceState(history.state, '', '#yours'));
    await open();
    await page.waitForFunction(() => document.querySelector('#save-slots-title').textContent === 'Partidas guardadas');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'save-slot-choice');
    const box = await picker.boundingBox();
    assert(box.x >= 0 && box.x + box.width <= 320);
    await picker.locator('input').fill('  Farm  ');
    await submit('[value=create]');
    await ready();
    const named = await page.evaluate(() => SaveSlots.id);
    assert.match(named, /^[0-9a-f-]{36}$/);
    assert.equal(page.url(), url);
    assert.equal(await page.evaluate(() => PlayerLedger.shared().balance('bread').amount), null);
    assert.deepEqual(await page.evaluate(() => ['bh:sim:v1', 'bh:island-plan:v1'].map(SaveSlots.storage.getItem)), [null, null]);
    await open();
    await picker.locator('input').fill('<Farm>');
    await picker.locator('[value=rename]').click();
    assert.equal(await trigger.locator('[data-save-slot-name]').textContent(), '<Farm>');
    assert.equal(await picker.locator('[role=status]').textContent(), 'Partida renombrada.');
    await page.keyboard.press('Escape');
    await picker.waitFor({ state: 'hidden' });
    assert.equal(await trigger.evaluate(node => document.activeElement === node), true);
    await trigger.click();
    await choose('default');
    await page.evaluate(() => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (this === sessionStorage && key === 'bh:active-save-slot:v1') throw new Error('blocked');
        return set.call(this, key, value);
      };
    });
    await picker.locator('[data-slot-select] button').click();
    assert.match(await picker.locator('[role=status]').textContent(), /No se pudo cambiar/);
    assert.equal(await page.evaluate(() => SaveSlots.id), named);

    await page.reload();
    await ready();
    const defaultTab = await context.newPage(), sameSlotTab = await context.newPage();
    await sameSlotTab.addInitScript(id => sessionStorage.setItem('bh:active-save-slot:v1', id), named);
    await Promise.all([openPage(defaultTab, origin + '/?lang=en'), openPage(sameSlotTab, origin + '/?lang=en')]);
    for (const tab of [page, defaultTab, sameSlotTab]) assert.equal(await tab.evaluate(() => PlayerLedger.shared().snapshot().revision), 0);
    await openInbox(page);
    assert.equal(await screenshot(page).count(), 0, 'no default queue in the named slot');
    await attachCapture(page);
    assert.match(await capture(page).locator('..').innerText(), /<Farm>/);
    const confirmation = await capture(page).locator('..').boundingBox();
    assert(confirmation.x >= 0 && confirmation.x + confirmation.width <= 320);
    await capture(page).check();
    await page.evaluate(() => sessionStorage.setItem('bh:active-save-slot:v1', 'default'));
    await apply(page).click();
    assert.equal(await balance(page), null, 'a review cannot write after the destination changes');
    await page.evaluate(id => sessionStorage.setItem('bh:active-save-slot:v1', id), named);
    await apply(page).click();
    await sameSlotTab.waitForFunction(() => Alpine.store('ledger').snapshot?.inventory.forgehammer?.amount === 17);
    assert.equal(await defaultTab.evaluate(() => Alpine.store('ledger').snapshot.revision), 0);
    const namedUndo = await page.evaluate(() => JSON.parse(sessionStorage.getItem(SaveSlots.key('bh:import:view'))).undo);
    await defaultTab.evaluate(undo => sessionStorage.setItem('bh:import:view', JSON.stringify({ views: {}, edits: {}, undo })), namedUndo);
    await defaultTab.reload();
    await defaultTab.waitForFunction(() => window.Alpine?.store('ledger')?.ready);
    await openInbox(defaultTab);
    assert(await undo(defaultTab).isHidden(), 'a receipt from a different save cannot be reused');
    await attachCapture(defaultTab);
    await capture(defaultTab).check();
    await apply(defaultTab).click();
    await defaultTab.waitForFunction(() => PlayerLedger.shared().balance('forgehammer').amount === 17);
    await sameSlotTab.evaluate(() => PlayerLedger.shared().setBalance('stone', 9));
    await undo(page).click();
    await sameSlotTab.waitForFunction(() => !Alpine.store('ledger').snapshot?.inventory.forgehammer);
    assert.equal(await balance(defaultTab), 17);
    assert.deepEqual(await page.evaluate(() => [
      PlayerLedger.shared().history('forgehammer'), PlayerLedger.shared().balance('stone').amount,
      JSON.parse(localStorage.getItem(PlayerLedger.HISTORY_KEY)).entries.some(row => row.id === 'forgehammer')
    ]), [[], 9, true]);

    await attachCapture(page, ['island']);
    const island = page.locator('[data-import="open-island"]');
    await Promise.all([page.waitForURL('**/island/?lang=es'), island.click()]);
    const imported = page.getByRole('button', { name: 'Imported Island', exact: true });
    await imported.waitFor();
    assert.equal(await page.evaluate(() => SaveSlots.storage.getItem('bh:island-plan:v1')), null);
    await imported.click();
    const prompt = page.waitForEvent('dialog').then(async dialog => {
      assert.match(dialog.message(), /<Farm>/);
      await dialog.accept();
    });
    await Promise.all([prompt, page.locator('[data-island-replace]').click()]);
    const adopted = await page.evaluate(() => JSON.parse(SaveSlots.storage.getItem('bh:island-plan:v1')));
    assert(adopted.pieces.some(([, slug]) => slug === 'build_7001'));
    assert.equal(await defaultTab.evaluate(() => JSON.parse(localStorage.getItem('bh:island-plan:v1')).v), 1);

    const guestUrl = origin + '/governor-gear/?guest&lang=en';
    await openPage(page, guestUrl);
    const beforeGuest = await page.evaluate(() => ({ ledger: SaveSlots.storage.getItem(PlayerLedger.KEY),
      history: SaveSlots.storage.getItem(PlayerLedger.HISTORY_KEY), draft: SaveSlots.storage.getItem('bh:sim:v1'),
      view: sessionStorage.getItem(SaveSlots.key('bh:import:view'))
    }));
    assert.equal(await page.evaluate(() => PlayerLedger.current().balance('stone').amount), 9);
    assert.equal(await trigger.isDisabled(), true);
    await openInbox(page);
    await attachReport(page);
    await apply(page).click();
    await page.waitForFunction(() => SimulatorDraft.readDraft()?._report);
    await undo(page).click();
    assert.equal(await page.evaluate(() => SimulatorDraft.readDraft()), null);
    await attachCapture(page, ['backpack', 'island']);
    await page.getByText('Load mine to open an Island copy you can adopt.').waitFor();
    await capture(page).check();
    await apply(page).click();
    await page.waitForFunction(() => PlayerLedger.current().balance('forgehammer').amount === 17);
    assert.deepEqual(await page.evaluate(() => ({ ledger: SaveSlots.storage.getItem(PlayerLedger.KEY),
      history: SaveSlots.storage.getItem(PlayerLedger.HISTORY_KEY), draft: SaveSlots.storage.getItem('bh:sim:v1'),
      view: sessionStorage.getItem(SaveSlots.key('bh:import:view'))
    })), beforeGuest);
    await closeInbox(page);
    const satin = page.locator('[data-bind="inventory.satin"]');
    await satin.fill('21');
    await satin.press('Tab');
    await page.locator('[data-sheet="saveMine"]').click();
    assert.equal(await page.locator('[data-sheet="destination"]').textContent(), '<Farm>');
    await Promise.all([page.waitForEvent('domcontentloaded'), page.locator('[data-sheet="confirm"]').click()]);
    await ready();
    assert.equal(await page.evaluate(() => PlayerLedger.shared().balance('satin').amount), 21);
    assert.equal(await defaultTab.evaluate(() => PlayerLedger.shared().balance('satin').amount), null);

    assert.equal(await page.locator('[data-save="destination"]').textContent(), '<Farm>');
    await page.evaluate(() => {
      const read = File.prototype.text;
      File.prototype.text = async function () {
        const text = await read.call(this);
        return new Promise(resolve => { window.finishBackupRead = () => resolve(text); });
      };
      document.addEventListener('player-save:rejected', () => { window.backupRejected = true; }, { once: true });
    });
    await page.locator('[data-save="file"]').setInputFiles({
      name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(createSnapshot({ at })))
    });
    await page.waitForFunction(() => Boolean(window.finishBackupRead));
    await page.evaluate(() => {
      sessionStorage.setItem('bh:active-save-slot:v1', 'default');
      window.finishBackupRead();
    });
    await page.waitForFunction(() => window.backupRejected);
    assert.equal(await page.evaluate(() => PlayerLedger.shared().balance('satin').amount), 21);
    assert.equal(await defaultTab.evaluate(() => PlayerLedger.shared().balance('bread').amount), 7);
    await page.evaluate(id => sessionStorage.setItem('bh:active-save-slot:v1', id), named);

    await openPage(page, url);
    await open();
    await choose('default');
    await submit('[data-slot-select] button');
    await ready();
    assert.equal(await page.evaluate(() => PlayerLedger.shared().balance('bread').amount), 7);
    await openInbox(page);
    await screenshot(page).waitFor();
    await reportField(page).waitFor();
    assert.equal(await reportField(page).inputValue(), '207,1');
    await apply(page).click();
    await page.locator('[data-import="replace"]').click();
    await page.waitForFunction(() => SimulatorDraft.readDraft()?.['sim-foe-hea-arc'] === '207.1');
    assert.equal(await sameSlotTab.evaluate(() => SaveSlots.storage.getItem('bh:sim:v1')), null);
    await undo(page).click();
    assert.deepEqual(await page.evaluate(() => SimulatorDraft.readDraft()), keys['bh:sim:v1']);
    await closeInbox(page);

    await openPage(page, origin + '/events/?lang=es');
    await openPage(page, origin + '/research/?lang=es');
    await open();
    await choose(named);
    await submit('[data-slot-select] button');
    await page.goBack({ waitUntil: 'commit' });
    await page.waitForFunction(id => window.SaveSlots?.id === id, named);
    assert.match(page.url(), /\/events\/\?lang=es$/);
    assert.equal(await page.evaluate(() => sessionStorage.getItem('slots-test-restored')), '1');
    await page.goForward({ waitUntil: 'commit' });
    await page.waitForFunction(id => window.SaveSlots?.id === id, named);
    assert.match(page.url(), /\/research\/\?lang=es$/);

    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.locator('#ledger-btn').click();
    const fallback = page.locator('#ledger [data-save-slots-open]');
    await fallback.click();
    await picker.waitFor();
    await page.keyboard.press('Escape');
    await picker.waitFor({ state: 'hidden' });
    assert.equal(await fallback.evaluate(button => document.activeElement === button), true);
  } finally { await context.close(); }
});
console.log('save slots: legacy defaults, cross-tab imports and Undo, Island adoption, guest writes, report continuity and translated picker navigation');
