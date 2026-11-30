import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { withBrowser } from './lib/browser-harness.cjs';
import { makeCapture } from './capture-fixture.mjs';

const key = 'bh:island-plan:v1';
const handoff = 'bh:island-copy:open';
const original = JSON.stringify({ v: 1, pieces: [[1647, 'build_7000', 0]], surfaces: [[1500, 'garden_path']] });
const output = path.resolve('.dsh/island-preview');
const portrait = { width: 390, height: 844 };

await withBrowser({ root: path.resolve('_site') }, async ({ browser, origin }) => {
  const context = await browser.newContext({ viewport: portrait, hasTouch: true, reducedMotion: 'reduce' });
  const page = await context.newPage(), errors = [], requests = [];
  page.on('pageerror', error => errors.push(error.message));
  context.on('request', request => requests.push([request.url(), request.method(), request.postData()]));
  await page.addInitScript(({ key, original }) => {
    if (!sessionStorage.getItem('island-ui-seeded')) {
      localStorage.setItem(key, original);
      sessionStorage.setItem('island-ui-seeded', 'true');
    }
    localStorage.setItem('bh:island-taught:v1', 'true');
  }, { key, original });

  const readPlan = () => page.evaluate(key => localStorage.getItem(key), key);
  const inventory = () => page.evaluate(() => PlayerLedger.shared().snapshot().inventory);
  const buffs = () => page.evaluate(() => PlayerLedger.shared().islandBuffs().buffs);
  const capture = page.locator('[data-import="capture"]');
  const card = capture.locator('[data-import="island"]');
  const openCopy = card.getByRole('button', { name: 'Open Island copy' });
  const save = page.locator('[data-import="apply"]');
  const owner = page.locator('.island-owner');
  const imported = owner.getByRole('button', { name: 'Imported Island', exact: true });
  const details = page.locator('#island-evidence');
  const board = page.locator('.island-board > canvas');

  async function attach(name, options) {
    await page.locator('[data-import="files"]').setInputFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(makeCapture(options)) });
    await page.locator(`[data-import="queue"] button[title="${name}"][data-state="review"]`).waitFor();
  }

  async function replace(accept) {
    const confirmation = page.waitForEvent('dialog').then(async dialog => {
      assert.equal(dialog.message(), 'Replace the saved plan in Your save with this copy?');
      if (accept) await dialog.accept();
      else await dialog.dismiss();
    });
    await Promise.all([confirmation, details.locator('[data-island-replace]').click()]);
  }

  try {
    await page.goto(origin + '/?lang=en');
    await page.waitForFunction(() => window.Alpine?.store('ledger')?.ready);
    await page.locator('#import-launch').click();
    const start = requests.length;
    await attach('two-islands.pcapng', { format: 'pcapng', accounts: [
      { sections: ['backpack', 'island'] }, { sections: ['warAcademy'], clientPort: 40000 },
    ] });
    const account = capture.locator('[data-import="capture-account"]');
    assert.equal(await account.inputValue(), '');
    assert(!await card.isVisible());
    await account.selectOption({ index: 2 });
    assert(!await card.isVisible(), 'the research account does not inherit another account’s Island');
    await account.selectOption({ index: 1 });
    assert.match(await card.innerText(), /Placed: 5.*Warehouse stacks: 3/s);
    assert.deepEqual(await inventory(), {});
    assert.equal(await readPlan(), original);
    await page.locator('[data-import="capture-confirm"]').check();
    await save.click();
    await page.waitForFunction(() => PlayerLedger.shared().balance('forgehammer').amount === 17);
    await openCopy.waitFor();
    const confirmedInventory = await inventory();
    await Promise.all([
      page.waitForURL('**/island/?lang=en'),
      page.waitForResponse(r => /\/img\/island\/board-tiles\.webp(?:\?|$)/.test(r.url()) && r.ok()),
      openCopy.click(),
    ]);
    await imported.waitFor();
    assert.equal(await page.evaluate(key => sessionStorage.getItem(key), handoff), null, 'the cross-page handoff is consumed once');
    assert.equal(await readPlan(), original, 'opening a copy does not replace the saved plan');

    await mkdir(output, { recursive: true });
    await page.locator('.island-recent').getByRole('button', { name: 'Garden Path' }).click();
    await imported.click();
    await details.locator('summary', { hasText: 'Warehouse' }).click();
    assert.match(await details.locator('[data-island-stock]').filter({ hasText: 'Reservoir' }).innerText(), /^Reservoir\s+2\s+3$/);
    await details.locator('summary', { hasText: 'Unmapped placements' }).click();
    assert.match(await details.locator('[data-island-unmapped]').innerText(), /^Piece #999999\s+58, 58/);
    await page.screenshot({ path: path.join(output, 'capture-details-390.png') });
    await details.getByRole('button', { name: 'Back to mine' }).click();
    await owner.getByRole('button', { name: 'Your plan', exact: true }).waitFor();
    assert.equal(await readPlan(), original);
    assert(!await page.locator('.island-brush').isVisible(), 'returning to the saved plan puts the copy’s brush down');

    await page.setViewportSize({ width: 320, height: 800 });
    await page.locator('.island-import').click();
    await attach('island-on-this-page.pcap', { accounts: [{ sections: ['island'] }] });
    assert(!await save.isVisible(), 'an Island-only capture has no account ledger Save');
    assert(!await capture.locator('[data-capture-group="islandBuffs"]').count());
    await openCopy.click();
    await imported.waitFor();
    assert(await imported.evaluate(button => document.activeElement === button), 'the inbox returns focus to the opened copy');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
    assert(await page.locator('.island-corner').evaluate(corner => [...corner.children].every(button => {
      const r = button.getBoundingClientRect();
      return r.left >= 0 && r.right <= innerWidth;
    })), 'all board actions fit at 320px');
    assert(await page.locator('.island-tools').evaluate(tools => {
      const [plan, actions] = [...tools.children].map(node => node.getBoundingClientRect());
      return plan.right <= actions.left;
    }), 'the plan and board actions do not overlap at 320px');

    await page.locator('.island-recent').getByRole('button', { name: 'Garden Path' }).click();
    await board.press('ArrowUp');
    await board.press('Enter');
    await board.press('Escape');
    assert.equal(await readPlan(), original, 'editing the copy leaves the saved plan alone');
    await imported.click();
    await replace(false);
    assert.equal(await readPlan(), original);
    await replace(true);
    await owner.getByRole('button', { name: 'Your plan', exact: true }).waitFor();
    const adopted = JSON.parse(await readPlan());
    assert.equal(adopted.v, 2);
    assert(adopted.pieces.some(([cell, slug, facing, level]) => cell === 7 && slug === 'build_7001' && facing === 2 && level === 2));
    assert(adopted.surfaces.some(([cell, slug, level, facing]) => cell === 421 && slug === 'paved_road' && level === 1 && facing === 0));
    assert(adopted.surfaces.some(([, slug]) => slug === 'garden_path'), 'adoption keeps edits made in the copy');
    assert(adopted.unmapped.some(row => row.id === 999999), 'an unknown asset is not dropped from the saved plan');
    assert.deepEqual(adopted.capture.warehouse.find(row => row.id === 7001), { id: 7001, level: 2, count: 3 });
    assert(!/pcap|Synthetic/.test(JSON.stringify(adopted)));
    assert.deepEqual(await inventory(), confirmedInventory, 'opening and replacing the plan never changes the inventory');

    await page.reload();
    await owner.getByRole('button', { name: 'Plan details' }).click();
    await details.locator('summary', { hasText: 'Warehouse' }).click();
    await details.locator('[data-island-stock]').filter({ hasText: 'Reservoir' }).waitFor();
    await details.getByRole('button', { name: 'Close' }).click();
    await page.getByRole('button', { name: 'Fill the screen with the board' }).press('Enter');
    await page.getByRole('button', { name: 'Leave full screen and show the page' }).press('Enter');
    await page.getByRole('button', { name: 'Fill the screen with the board' }).waitFor();
    assert.equal(await page.locator('.island-corner .island-full').count(), 1);
    await page.getByRole('searchbox', { name: 'Find a decoration' }).fill('Reservoir');
    await page.locator('[data-decoration="build_7001"] summary').click();
    const reservoir = page.getByRole('spinbutton', { name: 'Owned count: Reservoir' });
    assert.equal(await reservoir.getAttribute('placeholder'), '4');
    assert.match(await page.locator('[data-decoration="build_7001"]').innerText(), /1 placed · 3 in warehouse/);
    await page.getByRole('button', { name: 'Fill the screen with the board' }).press('Enter');
    await page.locator('.island-page[data-full]').waitFor();
    await page.screenshot({ path: path.join(output, 'capture-board-320.png') });

    await page.evaluate(key => localStorage.removeItem(key), key);
    await page.reload();
    await page.waitForFunction(() => window.Alpine?.store('ledger')?.ready);
    const savedBuffs = page.locator('[data-island-buffs]');
    const buffGroup = capture.locator('[data-capture-group="islandBuffs"]');
    const buffRow = id => buffGroup.locator(`[data-capture-row="islandBuffs:${id}"]`);
    const savedBuff = id => savedBuffs.locator(`[data-island-buff="${id}"]`);
    const showPage = () => page.getByRole('button', { name: 'Leave full screen and show the page' }).click();

    await page.locator('.island-import').click();
    await attach('island-buffs.pcap', { accounts: [{ sections: ['island'], islandCase: 'buffs' }] });
    await buffGroup.locator('summary', { hasText: 'Island buffs' }).click();
    await buffRow('10101').waitFor();
    assert.match(await buffRow('10101').innerText(), /Infantry Attack/);
    assert.equal(await buffRow('10101').locator('strong').innerText(), '1.5%');
    assert.equal(await buffRow('10115').locator('strong').innerText(), '2%');
    assert(await save.isVisible() && await save.isDisabled(), 'buffs require confirmation of the ledger destination');
    await page.screenshot({ path: path.join(output, 'capture-buff-review-320.png') });

    await openCopy.click();
    await imported.waitFor();
    await imported.click();
    await details.locator('[data-island-buff-sources] summary').click();
    assert.match(await details.locator('[data-island-source="10101"]').innerText(), /Windmill · Lv 3 · \+1\.5%/);
    assert.match(await details.locator('[data-island-source="10115"]').innerText(), /Golden Sunset Lighthouse · Lv 2 · \+2%/);
    await details.getByRole('button', { name: 'Close' }).click();
    assert.deepEqual(await buffs(), {}, 'opening a calculable copy does not save its buffs');
    assert.equal(await readPlan(), null);
    await owner.getByRole('button', { name: 'Back to mine' }).click();
    await showPage();
    assert(!await savedBuffs.isVisible(), 'the page does not present unsaved percentages as saved buffs');
    await page.locator('.island-import').click();
    await page.locator('[data-import="capture-confirm"]').check();
    await save.click();
    await page.locator('.import-close').click();
    await savedBuffs.waitFor();
    assert(!await savedBuff('10101').isVisible(), 'the page keeps the full list collapsed above the board');
    await savedBuffs.locator('summary').click();
    assert.equal((await buffs())['10101'], 1.5);
    assert.match(await savedBuff('10101').innerText(), /^Infantry Attack\s+1\.5%$/);
    assert.equal(await savedBuff('10115').locator('dd').innerText(), '2%');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
    assert.equal(await readPlan(), null, 'saving Island buffs does not adopt a plan');
    assert.deepEqual(await inventory(), confirmedInventory, 'saving Island buffs does not change inventory');
    await page.screenshot({ path: path.join(output, 'saved-island-buffs-320.png') });

    await page.locator('.island-import').click();
    await page.locator('[data-import="undo"]').click();
    await savedBuffs.waitFor({ state: 'hidden' });
    assert.deepEqual(await buffs(), {}, 'undo clears first-time Island buffs from the ledger and page');
    assert.equal(await readPlan(), null);
    await page.getByRole('searchbox', { name: 'Find a decoration' }).fill('Noel Go Round');
    await page.locator('[data-decoration="build_7114"] summary').click();
    const seasonal = page.getByRole('spinbutton', { name: 'Owned count: Noel Go Round' });
    await seasonal.fill('2');
    await seasonal.press('Tab');
    await page.waitForFunction(() => PlayerLedger.shared().balance('island-piece-7114').amount === 2);
    await page.reload();
    await page.getByRole('searchbox', { name: 'Find a decoration' }).fill('Noel Go Round');
    await page.locator('[data-decoration="build_7114"] summary').click();
    assert.equal(await seasonal.inputValue(), '2');

    const unsafe = requests.slice(start).filter(([url, method, body]) => {
      const { origin: host, pathname } = new URL(url);
      const font = host === 'https://fonts.googleapis.com' && pathname === '/css2' ||
        host === 'https://fonts.gstatic.com' && (pathname.endsWith('.woff2') || pathname === '/l/font');
      return !(host === origin || font) || method !== 'GET' || body !== null || url.includes('.pcap');
    });
    assert.deepEqual(unsafe.map(([url, method]) => [new URL(url).origin, method]), [],
      'the board and inbox only fetch site assets and theme fonts, not capture contents');
    assert.deepEqual(errors, []);
    console.log('Island capture browser checks passed');
  } finally { await context.close(); }
});
