// Full-site rendered consistency check across every Eleventy route at mobile (390x844) and desktop (1280x900).
const assert = require('node:assert/strict');
const path = require('node:path');
const { withBrowser } = require('./lib/browser-harness.cjs');

const contents = require('../_data/contents.json');
const pages = require('../_data/pages.json');

const groupColourBySelf = new Map();
for (const g of contents.groups) {
  for (const e of g.pages) {
    if (e.self !== 'seasonal') groupColourBySelf.set(e.self, e.colour.toUpperCase());
  }
}

function hexToRgbString(hex) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgb(${r}, ${g}, ${b})`;
}

withBrowser({ root: path.resolve('_site') }, async ({ browser: initialBrowser, origin, launch }) => {
  const routeEntries = Object.entries(pages);
  let activeBrowser = initialBrowser;

  async function openSession(viewport, pageErrors) {
    const context = await activeBrowser.newContext({ viewport, reducedMotion: 'reduce' });
    await context.addInitScript(() => {
      window.__moduleErrors = [];
      window.addEventListener('module:error', e => {
        window.__moduleErrors.push(String(e.detail?.message || e.detail || 'module:error'));
      });
    });
    const page = await context.newPage();
    page.on('pageerror', e => pageErrors.push(`${page.url()}: ${e.message}`));
    return { context, page };
  }

  async function cycleSession(cur, viewport, pageErrors) {
    if (cur) await cur.context.close();
    await activeBrowser.close();
    activeBrowser = await launch();
    return openSession(viewport, pageErrors);
  }

  let session = null;

  for (const [vIdx, viewport] of [{ width: 360, height: 800 }, { width: 390, height: 844 }, { width: 1280, height: 900 }].entries()) {
    const pageErrors = [];
    session = vIdx === 0 ? await openSession(viewport, pageErrors) : await cycleSession(session, viewport, pageErrors);
    let navCount = 0;
    const foldSignatures = new Set();

    for (const [self, meta] of routeEntries) {
      if (navCount >= 10) {
        session = await cycleSession(session, viewport, pageErrors);
        navCount = 0;
      }
      navCount++;
      const { page } = session;
      const url = origin + meta.canonicalPath + '?lang=en';
      await page.goto(url, { waitUntil: 'load' });
      if (meta.lateBoot) {
        await page.waitForTimeout(120);
      }

      const label = `${self} (${meta.canonicalPath}) @ ${viewport.width}px`;

      // 1. Zero module errors and page errors.
      const modErrs = await page.evaluate(() => window.__moduleErrors || []);
      assert.deepEqual(modErrs, [], `${label}: unexpected module:error`);
      assert.deepEqual(pageErrors, [], `${label}: unexpected pageerror`);

      // 2. Zero horizontal document overflow AND zero viewport-clipped visible elements
      //    (html/body overflow-x: clip hides scrollWidth regressions, so check bounding rects directly).
      const overflow = await page.evaluate(() => {
        const vw = window.innerWidth;
        const clipped = [];
        function insideClipOrScroll(el) {
          let p = el.parentElement;
          while (p && p !== document.body && p !== document.documentElement) {
            const ox = getComputedStyle(p).overflowX;
            if (ox === 'auto' || ox === 'scroll' || ox === 'hidden' || ox === 'clip') return true;
            p = p.parentElement;
          }
          return false;
        }
        for (const el of document.querySelectorAll('header, nav, main, main *, footer, footer *')) {
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') continue;
          const det = el.closest('details');
          if (det && !det.open && !el.closest('summary')) continue;
          const r = el.getBoundingClientRect();
          if (r.width < 1 || r.height < 1) continue;
          if (r.right > vw + 2 && !insideClipOrScroll(el)) {
            const cls = typeof el.className === 'string' && el.className.trim()
              ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.')
              : '';
            clipped.push(`${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${cls} (right ${Math.round(r.right)} > ${vw})`);
            if (clipped.length >= 6) break;
          }
        }
        return {
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: vw,
          clipped,
        };
      });
      assert.ok(
        overflow.scrollWidth <= overflow.innerWidth + 1,
        `${label}: horizontal overflow (${overflow.scrollWidth} > ${overflow.innerWidth})`
      );
      assert.deepEqual(
        overflow.clipped,
        [],
        `${label}: visible elements clipped past viewport edge`
      );

      // 3. Mobile topbar brand never truncates.
      if (viewport.width <= 390) {
        const brandFit = await page.evaluate(() => {
          const brand = document.querySelector('.topbar .brand');
          if (!brand) return null;
          return { scrollWidth: brand.scrollWidth, clientWidth: brand.clientWidth };
        });
        if (brandFit) {
          assert.ok(
            brandFit.scrollWidth <= brandFit.clientWidth + 1,
            `${label}: .topbar .brand truncates (${brandFit.scrollWidth} > ${brandFit.clientWidth})`
          );
        }
      }

      // 4. Visible .section h2 fleurons sit out of flow (position: absolute) and stay inside the viewport.
      const badFleurons = await page.evaluate(() => {
        const bad = [];
        for (const h2 of document.querySelectorAll('.section h2')) {
          if (!h2.getClientRects().length) continue;
          const before = getComputedStyle(h2, '::before');
          if (before.content === 'none' || before.content === '""' || before.display === 'none') continue;
          if (before.position !== 'absolute') {
            bad.push(`${h2.textContent.trim().slice(0, 40)} (${before.position})`);
            continue;
          }
          const h2Left = h2.getBoundingClientRect().left;
          const bLeft = parseFloat(before.left);
          if (Number.isFinite(bLeft) && h2Left + bLeft < -0.5) {
            bad.push(`${h2.textContent.trim().slice(0, 40)} (fleuron clipped at x=${(h2Left + bLeft).toFixed(1)})`);
          }
        }
        return bad;
      });
      assert.deepEqual(badFleurons, [], `${label}: .section h2::before must be position: absolute and unclipped`);

      // 5. Computed theme signal & WCAG AA contrast (>= 4.5:1) against --void and --void-2.
      const themeAudit = await page.evaluate(() => {
        function parseColor(str) {
          const probe = document.createElement('span');
          probe.style.color = str.trim();
          probe.style.display = 'none';
          document.body.appendChild(probe);
          const resolved = getComputedStyle(probe).color;
          probe.remove();
          const m = resolved.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
          if (!m) return null;
          return { rgb: `rgb(${m[1]}, ${m[2]}, ${m[3]})`, nums: [+m[1], +m[2], +m[3]] };
        }
        function lum([r, g, b]) {
          const f = v => {
            const x = v / 255;
            return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
          };
          return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
        }
        function ratio(a, b) {
          const l1 = lum(a);
          const l2 = lum(b);
          return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
        }
        const cs = getComputedStyle(document.documentElement);
        const amber = parseColor(cs.getPropertyValue('--amber'));
        const ink = parseColor(cs.getPropertyValue('--ink'));
        const voidBg = parseColor(cs.getPropertyValue('--void'));
        const void2Bg = parseColor(cs.getPropertyValue('--void-2'));
        return {
          amberRgb: amber?.rgb,
          amberOnVoid: amber && voidBg ? ratio(amber.nums, voidBg.nums) : 0,
          amberOnVoid2: amber && void2Bg ? ratio(amber.nums, void2Bg.nums) : 0,
          inkOnVoid: ink && voidBg ? ratio(ink.nums, voidBg.nums) : 0,
          inkOnVoid2: ink && void2Bg ? ratio(ink.nums, void2Bg.nums) : 0,
        };
      });

      if (groupColourBySelf.has(self)) {
        assert.equal(
          themeAudit.amberRgb,
          hexToRgbString(groupColourBySelf.get(self)),
          `${label}: computed --amber (${themeAudit.amberRgb}) must match _data/contents.json (${groupColourBySelf.get(self)})`
        );
      }
      assert.ok(themeAudit.amberOnVoid >= 4.5, `${label}: --amber on --void contrast ${themeAudit.amberOnVoid.toFixed(2)}:1 < 4.5:1`);
      assert.ok(themeAudit.amberOnVoid2 >= 4.5, `${label}: --amber on --void-2 contrast ${themeAudit.amberOnVoid2.toFixed(2)}:1 < 4.5:1`);
      assert.ok(themeAudit.inkOnVoid >= 4.5, `${label}: --ink on --void contrast ${themeAudit.inkOnVoid.toFixed(2)}:1 < 4.5:1`);
      assert.ok(themeAudit.inkOnVoid2 >= 4.5, `${label}: --ink on --void-2 contrast ${themeAudit.inkOnVoid2.toFixed(2)}:1 < 4.5:1`);

      // 6. Fold summary typography and touch target parity across all pages.
      const folds = await page.locator('main details.fold > summary, .notes-folds > details > summary').evaluateAll(els =>
        els.filter(el => el.getClientRects().length).map(el => {
          const c = getComputedStyle(el);
          return {
            sig: [c.fontSize, c.fontWeight, c.textTransform, c.letterSpacing].join(' '),
            height: Math.round(el.getBoundingClientRect().height),
          };
        })
      );
      for (const f of folds) {
        foldSignatures.add(f.sig);
        if (viewport.width <= 390) {
          assert.ok(f.height >= 44, `${label}: fold summary height ${f.height}px < 44px`);
        }
      }
    }

    assert.equal(
      foldSignatures.size,
      1,
      `Expected 1 shared fold summary typography signature at ${viewport.width}px, got: ${[...foldSignatures].join(' | ')}`
    );

    // 7. Interactive primitives & live theme switcher check on /motifs/.
    session = await cycleSession(session, viewport, pageErrors);
    const { page } = session;
    await page.goto(origin + '/motifs/?lang=en', { waitUntil: 'load' });
    await page.waitForSelector('#glossary-theme');

    for (const sel of ['.btn', '.seg-tabs [role="tab"]', '.tab-rail [role="tab"]', '.chip', '.field input', '.field select', '.kpi-strip', '.ruled-table', '.surface-panel', 'dialog.modal-dialog']) {
      assert.ok(await page.locator('#primitives ' + sel).count() > 0, `/motifs/: missing primitive ${sel}`);
    }

    if (viewport.width <= 390) {
      const shortControls = await page.locator('#primitives :is(.btn:not(.btn-prompt), .seg-tabs [role="tab"], .tab-rail [role="tab"], .chip, .field input, .field select)').evaluateAll(els =>
        els.filter(el => el.getClientRects().length).map(el => ({
          tag: el.tagName.toLowerCase() + (el.className ? '.' + String(el.className).trim().split(/\s+/).join('.') : ''),
          h: Math.round(el.getBoundingClientRect().height),
        })).filter(x => x.h < 44)
      );
      assert.deepEqual(shortControls, [], `/motifs/ @ ${viewport.width}px: interactive primitives below 44px touch height`);

      // Segmented tabs, buttons and chips must not horizontally clip their own labels.
      const clippedControls = await page.locator('#primitives :is(.btn, .seg-tabs [role="tab"], .chip)').evaluateAll(els =>
        els.filter(el => el.getClientRects().length && el.scrollWidth > el.clientWidth + 1).map(el => ({
          text: el.textContent.trim(),
          sw: el.scrollWidth,
          cw: el.clientWidth,
        }))
      );
      assert.deepEqual(clippedControls, [], `/motifs/ @ ${viewport.width}px: control labels clipped`);

      // KPI strip cells stay compact (catches flex-column intrinsic height blowout).
      const tallKpiCells = await page.locator('#primitives .kpi-strip > div').evaluateAll(els =>
        els.map(el => Math.round(el.getBoundingClientRect().height)).filter(h => h > 110)
      );
      assert.deepEqual(tallKpiCells, [], `/motifs/ @ ${viewport.width}px: .kpi-strip cell stretched unexpectedly tall`);

      // Specimen ruled table fits inside 360px/390px without clipping columns.
      const tableOverflow = await page.locator('#primitives .ruled-table-wrap').evaluate(el => ({
        sw: el.scrollWidth,
        cw: el.clientWidth,
      }));
      assert.ok(
        tableOverflow.sw <= tableOverflow.cw + 1,
        `/motifs/ @ ${viewport.width}px: .ruled-table-wrap overflows (${tableOverflow.sw} > ${tableOverflow.cw})`
      );
    }

    // Surface panel stays flat (box-shadow: none), while modal dialog carries float shadow when opened.
    const surfaceShadow = await page.locator('#primitives .surface-panel').first().evaluate(el => getComputedStyle(el).boxShadow);
    assert.equal(surfaceShadow, 'none', '/motifs/: .surface-panel must have box-shadow: none');

    await page.locator('#primitive-surfaces .motif-demo .btn').click();
    assert.equal(await page.locator('dialog.modal-dialog').evaluate(d => d.open), true, '/motifs/: modal dialog opens');
    const modalShadow = await page.locator('dialog.modal-dialog').evaluate(d => getComputedStyle(d).boxShadow);
    assert.notEqual(modalShadow, 'none', '/motifs/: dialog.modal-dialog carries --shadow-float');
    await page.locator('dialog.modal-dialog .btn-solid').click();
    assert.equal(await page.locator('dialog.modal-dialog').evaluate(d => d.open), false, '/motifs/: modal dialog closes');

    // Live theme switcher re-tints --amber immediately.
    await page.selectOption('#glossary-theme', 'town');
    const switched = await page.evaluate(() => {
      const probe = document.createElement('span');
      probe.style.color = getComputedStyle(document.documentElement).getPropertyValue('--amber').trim();
      document.body.appendChild(probe);
      const rgb = getComputedStyle(probe).color;
      probe.remove();
      return { page: document.documentElement.dataset.page, rgb };
    });
    assert.equal(switched.page, 'town', '/motifs/: #glossary-theme updates html[data-page]');
    assert.equal(switched.rgb, hexToRgbString(groupColourBySelf.get('town')), '/motifs/: #glossary-theme updates --amber to Town Centre signal');

    assert.deepEqual(pageErrors, [], `Unexpected pageerrors during /motifs/ check at ${viewport.width}px`);
  }
  if (session) await session.context.close();

  console.log(`Site consistency UI check passed across ${routeEntries.length} routes at 360px, 390px and 1280px (themes, contrast, overflow, clipping, topbar fit, headings, folds, and /motifs/ primitives).`);
}).catch(err => {
  console.error(err);
  process.exitCode = 1;
});
