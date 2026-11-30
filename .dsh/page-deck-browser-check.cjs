const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { withBrowser } = require('./lib/browser-harness.cjs');
const root = path.resolve('_site');
const contents = require('../_data/contents.json');
const output = path.resolve('.dsh/deck-preview');
const rows = 1 + contents.groups.reduce((n, g) => n + g.pages.length, 0);

// The page nav (js/page-deck.js): the contents page lists every page in four
// groups, and the pill, called up by a sideways swipe, steps through the ring.
async function settled(page) {
  await page.waitForFunction(() => {
    const d = document.getElementById('page-contents');
    return d.open && d.classList.contains('is-on') && getComputedStyle(d).opacity === '1';
  });
}
async function closed(page) {
  await page.waitForFunction(() => !document.getElementById('page-contents').open);
}
async function fits(page) {
  const bad = await page.locator('#page-contents .contents-row').evaluateAll(els => els.filter(el => {
    const b = el.querySelector('b');
    return b.scrollWidth > b.clientWidth + 2 || el.getBoundingClientRect().right > innerWidth + 1;
  }).map(el => el.href));
  assert.deepEqual(bad, []);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
}

withBrowser({ root }, async ({ browser, origin }) => {
  fs.mkdirSync(output, { recursive: true });

  // The ledger button opens the contents page below 1800 px; every page is
  // listed once, the current page is marked, and Escape returns focus.
  for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 1280, height: 900 }]) {
    const page = await browser.newPage({ viewport, reducedMotion: 'reduce' });
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin + '/bear-hunt/?lang=en');
    await page.waitForFunction(() => document.querySelector('#ledger-btn').getAttribute('aria-controls') === 'page-contents');
    await page.locator('#ledger-btn').click();
    await settled(page);
    assert.equal(await page.locator('#page-contents .contents-row').count(), rows);
    assert.equal(await page.locator('#page-contents .contents-group').count(), contents.groups.length);
    assert.equal(await page.locator('#page-contents [aria-current="page"]').getAttribute('href'), '../bear-hunt/');
    assert.equal(await page.locator('#page-contents .contents-cover').getAttribute('data-page'), 'bearhunt');
    assert.ok(await page.locator('#page-contents .contents-cover .deck-ascii > *').count() > 0);
    await fits(page);
    await page.screenshot({ path: path.join(output, `${viewport.width}-contents.png`) });
    await page.keyboard.press('Escape');
    await closed(page);
    assert.equal(await page.locator('#ledger-btn').evaluate(el => el === document.activeElement), true);
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('contents-open')), false);
    assert.deepEqual(errors, []);
    await page.close();
  }

  // The cover's scene runs only while the contents page is open, with steps()
  // and no transform on the art.
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto(origin + '/?lang=en');
  await page.waitForFunction(() => document.querySelector('#ledger-btn').getAttribute('aria-controls') === 'page-contents');
  const flame = page.locator('#page-contents .contents-cover .ascii-campfire .flame');
  assert.equal(await flame.evaluate(el => getComputedStyle(el, '::before').animationPlayState), 'paused');
  await page.locator('#ledger-btn').click();
  await settled(page);
  assert.equal(await flame.evaluate(el => getComputedStyle(el, '::before').animationPlayState), 'running');
  assert.match(await flame.evaluate(el => getComputedStyle(el, '::before').animationTimingFunction), /steps/);
  assert.equal(await flame.evaluate(el => getComputedStyle(el).transform), 'none');
  // A tap on the current page's row closes the contents page and stays.
  await page.locator('#page-contents [aria-current="page"]').click();
  await closed(page);
  assert.equal(new URL(page.url()).pathname, '/');
  // A row leads to its page.
  await page.locator('#ledger-btn').click();
  await settled(page);
  await page.locator('#page-contents a[href="vip-calculator/"]').click();
  await page.waitForURL(/vip-calculator/);
  await page.goBack();
  await page.waitForFunction(() => location.pathname === '/');
  await page.close();

  // Touch: the pill stays hidden until a plain sideways swipe; a diagonal
  // stroke, a short stroke and a stroke from the screen edge leave it down.
  const touchContext = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const sheet = await touchContext.newPage();
  const sheetErrors = []; sheet.on('pageerror', error => sheetErrors.push(error.message));
  await sheet.goto(origin + '/bear-hunt/?lang=en');
  await sheet.waitForFunction(() => document.querySelector('#ledger-btn').getAttribute('aria-controls') === 'page-contents');
  await sheet.waitForTimeout(300);
  const touch = await touchContext.newCDPSession(sheet);
  async function stroke(points, wait = 16) {
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [points[0]] });
    for (const point of points.slice(1)) { await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point] }); await sheet.waitForTimeout(wait); }
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  const line = (x, y, dx, dy, steps = 12) => Array.from({ length: steps + 1 }, (_, i) => ({ x: Math.round(x + dx * i / steps), y: Math.round(y + dy * i / steps) }));
  const pillUp = () => sheet.locator('#page-pill').evaluate(el => el.classList.contains('is-up') && !el.inert);
  assert.equal(await pillUp(), false);
  await stroke(line(300, 600, -90, -120));
  assert.equal(await pillUp(), false, 'a diagonal stroke is reading');
  await stroke(line(300, 500, -30, 0));
  assert.equal(await pillUp(), false, 'a short stroke is not a swipe');
  await stroke(line(8, 500, 200, 0));
  assert.equal(await pillUp(), false, 'a stroke from the edge belongs to the browser');
  await stroke(line(300, 500, -160, 4));
  assert.equal(await pillUp(), true, 'a sideways swipe calls up the pill');
  await sheet.waitForTimeout(450);
  await sheet.screenshot({ path: path.join(output, '390-pill.png') });
  // A scroll down sends it away again.
  await sheet.evaluate(() => window.scrollBy(0, 400));
  await sheet.waitForFunction(() => !document.getElementById('page-pill').classList.contains('is-up'));
  await sheet.evaluate(() => window.scrollTo(0, 0));
  // Tapping the pill opens the contents page, which holds a history entry,
  // and a pull down from the top of the list closes it.
  await stroke(line(300, 500, -160, 4));
  await sheet.locator('#page-pill .pill-here').tap();
  await settled(sheet);
  assert.equal(await sheet.evaluate(() => history.state && history.state.pageContents), true);
  assert.equal(await sheet.evaluate(() => document.getElementById('page-pill').classList.contains('is-up')), false);
  const list = await sheet.locator('#page-contents .contents-list').boundingBox();
  await stroke(line(200, list.y + 40, 0, 300));
  await closed(sheet);
  await sheet.waitForFunction(() => !(history.state && history.state.pageContents));
  // A small pull springs back.
  await sheet.locator('#ledger-btn').tap();
  await settled(sheet);
  await stroke(line(200, list.y + 40, 0, 40), 60);
  await sheet.waitForTimeout(500);
  assert.equal(await sheet.locator('#page-contents').evaluate(el => el.open && el.style.transform === ''), true);
  // Back closes the contents page without leaving the page.
  const address = sheet.url();
  await sheet.goBack();
  await closed(sheet);
  assert.equal(sheet.url(), address, 'Back closes the contents page');
  // A flick along the pill steps to the next page in the ring.
  await stroke(line(300, 500, -160, 4));
  const pill = await sheet.locator('#page-pill .pill-here').boundingBox();
  const next = await sheet.evaluate(() => document.documentElement.getAttribute('data-next-url'));
  await sheet.mouse.move(pill.x + pill.width / 2 + 40, pill.y + pill.height / 2);
  await sheet.mouse.down();
  await sheet.mouse.move(pill.x + pill.width / 2 - 40, pill.y + pill.height / 2, { steps: 4 });
  await sheet.mouse.up();
  await sheet.waitForURL(url => url.href.startsWith(new URL(next, address).href));
  assert.deepEqual(sheetErrors, []);
  await touchContext.close();

  // Every language fits, including the right-to-left one.
  for (const lang of ['de', 'ar', 'ja']) {
    const p = await browser.newPage({ viewport: { width: 320, height: 568 }, reducedMotion: 'reduce' });
    await p.goto(origin + '/town-centre/?lang=' + lang);
    await p.waitForFunction(() => document.querySelector('#ledger-btn').getAttribute('aria-controls') === 'page-contents');
    await p.locator('#ledger-btn').click();
    await settled(p);
    await fits(p);
    await p.screenshot({ path: path.join(output, `320-contents-${lang}.png`) });
    await p.close();
  }
  console.log('Contents page, pill, swipe gate, pull to close, history, links, cover scene and translations passed.');
}).catch(error => { console.error(error); process.exitCode = 1; });
