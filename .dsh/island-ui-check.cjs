// The Island page (island/, js/pages/island.mjs and js/island-board.mjs), after `npm run build`:
// open ground offers what fits, a staged piece places on ✓, its card counts and turns and removes,
// the catalogue filters by kind and name, a brush paints, and the preset carousel swaps the board
// and comes back to your plan. Keyboard only, so the board's camera never matters.
const assert = require('node:assert/strict'), path = require('node:path');
const { withBrowser } = require('./lib/browser-harness.cjs');

withBrowser({ root: path.resolve('_site') }, async ({ browser, origin }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept());
  await page.goto(origin + '/island/');
  const cv = page.locator('.island-board > canvas'), key = async (k, n = 1) => { for (let i = 0; i < n; i++) await cv.press(k); };
  await page.locator('.island-presets li').first().waitFor();
  const fullscreen = page.locator('.island-full');
  assert.equal(await fullscreen.getAttribute('aria-pressed'), 'false');
  await fullscreen.click();
  assert.equal(await page.locator('.island-hint').innerText(), 'Tap open ground to see what fits there');
  assert.equal(await page.locator('.island-undo').isDisabled(), true);

  // Open ground: what fits, then stage and place.
  await cv.focus(); await key('ArrowUp', 8); await key('Enter');
  assert(await page.locator('.island-pop').isVisible());
  assert(await page.locator('.island-pop .island-piece').count() > 0);
  const name = await page.locator('.island-pop .island-piece span').first().textContent();
  await page.locator('.island-pop .island-piece').first().click();
  assert(await page.locator('.island-confirm').isVisible());
  await page.getByRole('button', { name: 'Place it' }).click();
  assert.match(await page.locator('.island-hint').innerText(), new RegExp('^' + name + ' placed'));
  assert.equal(await page.locator('.island-undo').isDisabled(), false);

  // Its card: you own, remove, undo.
  await cv.focus(); await key('Enter');
  assert.equal(await page.locator('.island-card h3').textContent(), name);
  assert.equal(await page.locator('.island-strip').isVisible(), false);
  await page.getByRole('button', { name: 'One more' }).click();
  assert.equal(await page.locator('.island-own output').innerText(), '1');
  assert.equal(await page.evaluate(() => Object.keys(PlayerLedger.shared().snapshot().inventory).some(k => k.startsWith('island-piece-'))), true);
  await page.locator('.island-card .island-act', { hasText: 'Remove' }).click();
  assert.match(await page.locator('.island-hint').innerText(), / removed · ↶ brings it back$/);
  await page.locator('.island-undo').click();
  await cv.focus(); await key('Enter');
  assert.equal(await page.locator('.island-card h3').textContent(), name, 'undo brings it back');
  await page.locator('.island-card .island-close').click();

  // The catalogue: kinds and search, then a brush that paints.
  await page.locator('.island-all').click();
  const catalogue = page.getByRole('dialog', { name: 'All pieces' });
  assert(await catalogue.isVisible());
  await page.locator('.island-kinds [role=tab]', { hasText: 'Paths & water' }).click();
  assert.equal(await page.locator('.island-kinds [aria-selected=true]').textContent(), 'Paths & water');
  await page.locator('.island-search input').fill('zzz');
  assert.equal(await page.locator('.island-sheet .island-empty').innerText(), 'Nothing by that name.');
  await page.locator('.island-search input').fill('pond');
  await page.locator('.island-sheet .island-piece').first().click();
  await catalogue.waitFor({ state: 'hidden' });
  assert.match(await page.locator('.island-brush').innerText(), /Pond[\s\S]*0 \/ 500 · 0 gems · drag to paint/);
  await cv.focus(); await key('ArrowDown', 12); await key('Enter');
  assert.match(await page.locator('.island-brush').innerText(), /1 \/ 500 · 200 gems/);
  await key('Escape');
  assert.equal(await page.locator('.island-brush').isVisible(), false);

  // Presets: the carousel swaps the board, keeps a copy, and goes back to yours.
  await page.locator('.island-owner-name').click();
  await page.locator('.island-deck-card').nth(2).waitFor();
  assert.equal(await page.locator('.island-deck-card[aria-current=true] b').textContent(), 'Your plan');
  await page.locator('.island-deck-card').nth(2).click();
  const preset = await page.locator('.island-deck-card').nth(2).locator('b').textContent();
  assert.equal(await page.locator('.island-owner-name').textContent(), preset + ' ▾');
  assert(await page.locator('.island-owner').evaluate(n => n.classList.contains('loose-leaf')));
  await page.locator('.island-owner button', { hasText: 'Back to mine' }).click();
  assert.equal(await page.locator('.island-owner-name').textContent(), 'Your plan ▾');
  assert.equal(await page.locator('.island-owner [data-state="saved"]').textContent(), 'Saved');
  await page.locator('.island-deck .island-close').click();
  assert.equal(await page.locator('.island-deck').isVisible(), false);

  // Leaving fullscreen returns to the catalogue and presets.
  assert.equal(await page.locator('.island-full').getAttribute('aria-pressed'), 'true');
  await page.locator('.island-full').click();
  assert.equal(await page.locator('.island-full').getAttribute('aria-label'), 'Fill the screen with the board');
  assert(await page.locator('.island-presets .island-preset').count() >= 9);
  const grid = page.getByRole('region', { name: 'Buildings', exact: true }).locator('.island-collection');
  assert(await grid.locator('[data-decoration]').count() > 8);
  const [first, second] = await Promise.all([grid.locator('summary').nth(0).boundingBox(), grid.locator('summary').nth(1).boundingBox()]);
  assert.equal(first.y, second.y, 'decoration tiles share a row at mobile width');
  await grid.locator('summary').nth(0).click();
  await grid.locator('summary').nth(1).click();
  assert.equal(await page.locator('.island-collection details[open]').count(), 1);
  await page.getByRole('checkbox', { name: 'Owned only' }).check();
  await page.waitForFunction(() => document.querySelectorAll('[data-decoration]').length === 1);
  await page.locator('[data-decoration] summary').click();
  assert.equal(await page.getByRole('spinbutton', { name: 'Owned count: ' + name }).inputValue(), '1');

  await page.getByRole('checkbox', { name: 'Owned only' }).uncheck();
  const wonders = page.getByRole('region', { name: 'Wonders', exact: true });
  await wonders.getByText('Harbor of Hope', { exact: true }).waitFor();
  await wonders.getByText('Golden Sunset Lighthouse', { exact: true }).click();
  const level = wonders.getByRole('spinbutton', { name: 'Wonder level: Golden Sunset Lighthouse' });
  await level.fill('3');
  await level.press('Tab');
  await page.waitForFunction(() => PlayerLedger.shared().balance('island-wonder-8511').amount === 3);
  await wonders.getByText('Level 3', { exact: true }).waitFor();
  assert.deepEqual(await page.evaluate(() => PlayerLedger.shared().islandBuffs().buffs), {});

  // A building left of the near corner in game must be picked there on the board.
  await page.evaluate(() => SaveSlots.storage.setItem('bh:island-plan:v1', JSON.stringify({
    v: 2, pieces: [[1647, 'build_7000', 0, 1], [604, 'build_7009', 0, 1]], surfaces: [], unmapped: []
  })));
  await page.reload();
  await fullscreen.click();
  const board = await cv.boundingBox();
  const scale = Math.min(board.width / (60 * 32 * 1.3), (board.height - 80) / (60 * 16 * 1.4));
  await cv.click({ position: { x: board.width / 2 - 6 * 16 * scale, y: board.height / 2 + 43 * 8 * scale } });
  await page.getByRole('heading', { name: 'Hearth Grill', exact: true }).waitFor();
  assert.equal(await page.evaluate(() => JSON.parse(SaveSlots.storage.getItem('bh:island-plan:v1')).pieces[1][0]), 604);
  assert.deepEqual(errors, []);
});
