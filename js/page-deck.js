(function () {
  'use strict';
  function create() {
    // ── Page navigation — the contents page, the pill, the keyboard ──
    // ❧ (and the pill's name) opens the contents page: every page in four
    // groups, over the whole screen. A sideways swipe anywhere on the page
    // calls up the pill, which steps through the ring of pages and opens the
    // contents page too. Nothing here moves the page itself: the contents page
    // fades in, the pill slides up, and both run on CSS transitions of
    // opacity and transform, which every current browser runs smoothly.
    var page = document.documentElement.getAttribute('data-page') || 'home';
    var prevUrl = document.documentElement.getAttribute('data-prev-url') || '';
    var nextUrl = document.documentElement.getAttribute('data-next-url') || '';
    var root = document.documentElement;
    var sheet = document.getElementById('page-contents');
    var list = sheet ? sheet.querySelector('.contents-list') : null;
    var pill = document.getElementById('page-pill');
    var stillMotion = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
    var FADE_MS = 380;
    var PILL_REST_MS = 4000;
    var EDGE = 24;
    var open = false;
    var closeTimer = 0;
    var returnFocus = null;

    function neighbor(dir) { return dir === 1 ? nextUrl : prevUrl; }

    // Keyboard: ← previous page, → next page (never while typing, inside the
    // language menu, or focused on the lang button / TOC rail).
    document.addEventListener('keydown', function (e) {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      var t = e.target;
      if (t && t.closest && t.closest('input, select, textarea, [contenteditable], #lang-menu, #lang-btn, #ledger, #toc, #page-contents, #save-slots')) return;
      var url = neighbor(e.key === 'ArrowLeft' ? -1 : 1);
      if (url) { e.preventDefault(); window.location.href = url; }
    });

    // ── History — Back closes the contents page ─────────────
    // While the contents page is open it holds one history entry at the same
    // address, so the browser's Back (or Android's back swipe) closes it
    // rather than leaving the page. A page opened from it steps back off that
    // entry before it navigates, so Back from the new page returns here.
    var heldHistory = false;
    var leavingHistory = false;
    var leavingTo = '';
    function holdHistory() {
      if (heldHistory || leavingHistory || !history || typeof history.pushState !== 'function') return;
      try {
        history.pushState(Object.assign({}, history.state, { pageContents: true }), '');
        heldHistory = true;
      } catch (e) { /* a sandboxed frame */ }
    }
    function releaseHistory() {
      if (!heldHistory) return;
      heldHistory = false;
      if (history.state && history.state.pageContents) { leavingHistory = true; history.back(); }
    }
    function go(href) {
      if (href === location.href) location.reload();
      else location.assign(href);
    }
    window.addEventListener('popstate', function () {
      if (leavingTo) { var to = leavingTo; leavingTo = ''; go(to); return; }
      if (leavingHistory) { leavingHistory = false; return; }
      if (heldHistory && !(history.state && history.state.pageContents)) {
        heldHistory = false;
        closeContents();
      }
    });
    function leaveContents(href, e) {
      if (!heldHistory) return false;
      e.preventDefault();
      heldHistory = false;
      leavingTo = href;
      history.back();
      window.setTimeout(function () { if (leavingTo === href) { leavingTo = ''; go(href); } }, 400);
      return true;
    }
    // Anything else that reloads or leaves the page while the contents page is
    // open (the save picker) asks first, so its entry does not stay behind.
    document.addEventListener('deck:leave', function (e) { leaveContents(e.detail && e.detail.href || location.href, e); });

    // ── The contents page ──────────────────────────────────
    function openContents() {
      if (!sheet || typeof sheet.showModal !== 'function') return false;
      if (open) return true;
      open = true;
      window.clearTimeout(closeTimer);
      hidePill();
      returnFocus = document.activeElement;
      var ledgerBtn = document.getElementById('ledger-btn');
      var ledger = document.getElementById('ledger');
      var langMenu = document.getElementById('lang-menu');
      if (ledger) ledger.hidden = true;
      if (langMenu) langMenu.hidden = true;
      if (ledgerBtn) { ledgerBtn.setAttribute('aria-expanded', 'true'); ledgerBtn.classList.add('open'); }
      if (!sheet.open) sheet.showModal();
      if (list) list.scrollTop = 0;
      root.classList.add('contents-open');
      // One layout between showing the dialog and adding the class, so the
      // fade starts from its first frame rather than appearing at its end.
      void sheet.offsetWidth;
      sheet.classList.add('is-on');
      holdHistory();
      document.dispatchEvent(new CustomEvent('deck:open'));
      return true;
    }
    function closeContents(instant) {
      if (!sheet || !open) return;
      open = false;
      releaseHistory();
      sheet.classList.remove('is-on', 'is-pulling');
      sheet.style.transform = '';
      sheet.style.opacity = '';
      root.classList.remove('contents-open');
      var ledgerBtn = document.getElementById('ledger-btn');
      if (ledgerBtn) { ledgerBtn.setAttribute('aria-expanded', 'false'); ledgerBtn.classList.remove('open'); }
      function finish() {
        if (open) return;
        if (sheet.open) sheet.close();
        if (returnFocus && returnFocus.isConnected) returnFocus.focus({ preventScroll: true });
        returnFocus = null;
        document.dispatchEvent(new CustomEvent('deck:close'));
      }
      window.clearTimeout(closeTimer);
      if (instant === true || stillMotion.matches) finish();
      else closeTimer = window.setTimeout(finish, FADE_MS);
    }

    function wireContents() {
      if (!sheet) return;
      sheet.querySelector('.contents-close').addEventListener('click', function () { closeContents(); });
      // Escape (and Android's back gesture, where the browser maps it to the
      // dialog's cancel) closes with the fade, not the dialog's own snap.
      sheet.addEventListener('cancel', function (e) {
        if (!e.cancelable) return;
        e.preventDefault();
        closeContents();
      });
      sheet.addEventListener('click', function (e) {
        if (e.target === sheet) { closeContents(); return; }
        var link = e.target.closest('a[href]:not([data-guide-replay])');
        if (!link || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        if (link.hasAttribute('aria-current')) { e.preventDefault(); closeContents(); return; }
        leaveContents(link.href, e);
      });
      sheet.querySelector('[data-guide-replay]') && sheet.querySelector('[data-guide-replay]').addEventListener('click', function () { closeContents(true); });

      // Pull the list down from its top to close the contents page. The page
      // follows the finger, then closes past 110 px or on a flick, and
      // springs back otherwise.
      var pull = null;
      list.addEventListener('touchstart', function (e) {
        pull = e.touches.length === 1 && list.scrollTop <= 0 ? { y: e.touches[0].clientY, t: e.timeStamp, dy: 0, on: false } : null;
      }, { passive: true });
      list.addEventListener('touchmove', function (e) {
        if (!pull) return;
        var dy = e.touches[0].clientY - pull.y;
        if (!pull.on) {
          if (dy < 0 || list.scrollTop > 0) { pull = null; return; }
          if (dy < 8) return;
          pull.on = true;
          sheet.classList.add('is-pulling');
        }
        if (e.cancelable) e.preventDefault();
        pull.dy = Math.max(0, dy - 8);
        sheet.style.transform = 'translate3d(0,' + pull.dy + 'px,0)';
        sheet.style.opacity = String(1 - Math.min(0.5, pull.dy / 640));
      }, { passive: false });
      function endPull(e) {
        var g = pull;
        pull = null;
        if (!g || !g.on) return;
        var speed = g.dy / Math.max(1, e.timeStamp - g.t);
        sheet.classList.remove('is-pulling');
        if (g.dy > 110 || speed > 0.7) {
          sheet.style.transform = 'translate3d(0,' + (g.dy + 48) + 'px,0)';
          sheet.style.opacity = '0';
          closeContents();
        } else {
          sheet.style.transform = '';
          sheet.style.opacity = '';
        }
      }
      list.addEventListener('touchend', endPull);
      list.addEventListener('touchcancel', endPull);

      window.addEventListener('pagehide', function () { closeContents(true); });
      window.addEventListener('pageshow', function (e) {
        if (e.persisted) closeContents(true);
        document.documentElement.removeAttribute('data-entry');
      });
    }

    // ── The pill — a sideways swipe calls it up ─────────────
    // It stays out of sight until a swipe that is plainly sideways (twice as
    // far across as down, at least 44 px, not from a screen edge and not on
    // anything that scrolls sideways). It goes again after four seconds
    // without a touch, or as soon as the page scrolls down. Its arrows are the
    // ring's previous and next pages, and a flick along it takes the same step.
    var hideTimer = 0;
    function showPill() {
      if (!pill || open) return;
      pill.inert = false;
      pill.classList.add('is-up');
      restPill();
    }
    function hidePill() {
      if (!pill) return;
      window.clearTimeout(hideTimer);
      pill.classList.remove('is-up');
      pill.inert = true;
    }
    function restPill() {
      window.clearTimeout(hideTimer);
      hideTimer = window.setTimeout(hidePill, PILL_REST_MS);
    }
    function scrollsSideways(el) {
      for (; el && el !== document.body && el !== document.documentElement; el = el.parentNode) {
        if (el.nodeType === 1 && el.scrollWidth > el.clientWidth + 1 && typeof window.getComputedStyle === 'function') {
          var overflow = window.getComputedStyle(el).overflowX;
          if (overflow === 'auto' || overflow === 'scroll') return true;
        }
      }
      return false;
    }

    function wirePill() {
      if (!pill) return;
      var swipe = null;
      document.addEventListener('touchstart', function (e) {
        swipe = null;
        if (open || e.touches.length !== 1) return;
        var t = e.target, touch = e.touches[0], width = window.innerWidth || 0;
        if (pill.contains(t)) return;
        if (t.closest && t.closest('input, select, textarea, dialog, [role="dialog"], [contenteditable], [role="slider"], #ledger, #toc, [data-swipe-ignore]')) return;
        if (touch.clientX < EDGE || (width && touch.clientX > width - EDGE)) return;
        if (scrollsSideways(t)) return;
        swipe = { x: touch.clientX, y: touch.clientY };
      }, { passive: true });
      document.addEventListener('touchmove', function (e) {
        if (!swipe || e.touches.length !== 1) return;
        var dx = e.touches[0].clientX - swipe.x, dy = e.touches[0].clientY - swipe.y;
        if (Math.abs(dy) > 24 && Math.abs(dy) > Math.abs(dx)) { swipe = null; return; }
        if (Math.abs(dx) >= 44 && Math.abs(dx) >= Math.abs(dy) * 2) {
          swipe = null;
          showPill();
          document.dispatchEvent(new CustomEvent('nav:pill'));
        }
      }, { passive: true });

      var lastY = window.scrollY || 0;
      window.addEventListener('scroll', function () {
        var y = window.scrollY || 0;
        if (y > lastY + 24) { if (pill.classList.contains('is-up')) hidePill(); lastY = y; }
        else if (y < lastY) lastY = y;
      }, { passive: true });

      pill.querySelector('.pill-here').addEventListener('click', function () { openContents(); });
      var flick = null, flicked = false;
      pill.addEventListener('pointerdown', function (e) { flick = { x: e.clientX, t: e.timeStamp }; restPill(); });
      pill.addEventListener('pointerup', function (e) {
        var f = flick;
        flick = null;
        if (!f) return;
        var dx = e.clientX - f.x;
        if (Math.abs(dx) < 32 || e.timeStamp - f.t > 500) return;
        var url = neighbor(dx < 0 ? 1 : -1);
        if (!url) return;
        flicked = true;
        window.setTimeout(function () { flicked = false; }, 80);
        location.href = url;
      });
      pill.addEventListener('pointercancel', function () { flick = null; });
      pill.addEventListener('click', function (e) {
        if (flicked) { e.preventDefault(); e.stopImmediatePropagation(); }
      }, true);
    }

    function wire() {
      wireContents();
      wirePill();
    }

    // ── Neighbour warm-up — the other half of the swipe ────
    // The two pages a swipe can reach are known before the finger moves. Once
    // this page is whole and the browser is idle, each neighbour is fetched and
    // read the way the browser will read it: what it asks for is what the swipe
    // will need, so its sheets and toys are prefetched too (this page's own are
    // already in the cache, and anything off-origin is left alone). Both the
    // document and its assets then answer the navigation out of cache, and the
    // cross-document transition has nothing to wait for.
    //
    // Idle, and on the far side of boot, on purpose: a speculative download must
    // never take a byte from the page in front of the reader. Skipped where a
    // download is unwelcome — an explicit data-saver, or a 2G-class connection.
    var warmed = false;
    var prefetched = {};
    function prefetch(url, as) {
      if (!url || prefetched[url]) return;
      prefetched[url] = true;
      var link = document.createElement('link');
      link.rel = 'prefetch';
      if (as) link.as = as;
      link.href = url;
      document.head.appendChild(link);
    }
    function warmNeighbour(href) {
      if (!href) return;
      // The ring's URLs are the page-relative ones the layout wrote, so resolve
      // once here: the fetch, and every asset path lifted out of the neighbour's
      // own markup, hang off this absolute URL.
      var url;
      try { url = new URL(href, location.href).href; } catch (e) { return; }
      fetch(url, { priority: 'low' }).then(function (r) {
        return r.ok ? r.text() : '';
      }).then(function (html) {
        if (!html) return;
        var mine = {};
        [].slice.call(document.querySelectorAll('link[rel="stylesheet"][href], script[src]')).forEach(function (el) {
          mine[el.href || el.src] = true;   // links expose href, scripts src
        });
        // The tags are read straight off the markup rather than through
        // DOMParser: building a whole neighbour document only to read its
        // head was a long task of its own on a phone, for a few attributes
        // the layout always writes the same way.
        var tags = html.match(/<(?:link|script)\b[^>]*>/gi) || [];
        tags.forEach(function (tag) {
          var isLink = /^<link/i.test(tag);
          if (isLink && !/\srel=["']?stylesheet\b/i.test(tag)) return;
          var m = tag.match(isLink ? /\shref=(?:"([^"]*)"|'([^']*)')/i : /\ssrc=(?:"([^"]*)"|'([^']*)')/i);
          if (!m) return;
          var abs;
          try { abs = new URL((m[1] != null ? m[1] : m[2]).replace(/&amp;/g, '&'), url).href; } catch (e) { return; }
          if (abs.indexOf(location.origin + '/') !== 0 || mine[abs]) return;
          prefetch(abs, isLink ? 'style' : 'script');
        });
      }).catch(function () { /* a neighbour that will not load is not this page's problem */ });
    }
    function warmNeighbours() {
      if (warmed) return;
      warmed = true;
      var c = navigator.connection;
      if (c && (c.saveData || /(^|-)2g$/.test(c.effectiveType || ''))) return;
      warmNeighbour(prevUrl);
      warmNeighbour(nextUrl);
    }
    function scheduleWarm() {
      if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(warmNeighbours, { timeout: 2500 });
      } else if (document.readyState === 'complete') {
        // boot can run after the load event (a slow dictionary) — a listener
        // registered now would never fire
        window.setTimeout(warmNeighbours, 400);
      } else {
        window.addEventListener('load', function () { window.setTimeout(warmNeighbours, 400); });
      }
    }

    // ── Scroll restore — come back to where you were ───────
    var SCROLL_KEY = 'bh_scroll_' + page;
    function saveScroll() {
      try { sessionStorage.setItem(SCROLL_KEY, String(window.scrollY || document.documentElement.scrollTop || 0)); } catch (e) { /* private mode */ }
    }
    window.addEventListener('pagehide', saveScroll);
    function restoreScroll() {
      if (location.hash) return;
      var s = null;
      try { s = sessionStorage.getItem(SCROLL_KEY); } catch (e) { /* private mode */ }
      // 'instant', not a plain scrollTo: html carries scroll-behavior: smooth, and
      // that applies to scripted scrolls too. With it, arriving at a page the
      // reader had scrolled painted the top and then glided ~500ms down to where
      // they had been — motion on top of the page move, which is exactly the kind
      // of thing that reads as a jolt. The destination should simply *be* at that
      // position when it appears.
      if (s) window.scrollTo({ top: parseInt(s, 10) || 0, left: 0, behavior: 'instant' });
    }
    // common.js calls this at parse time — not in boot(), which waits for the
    // dictionary. It arrives asynchronously, so restoring from there put the reader at the top
    // of the page, painted it, and then moved them down. common.js runs at the end
    // of the body, so the document already has its height and setting the
    // position here is part of the page's first paint instead of a correction.
    restoreScroll();


    // ❧ opens the contents page below 1800 px; wider screens keep the ledger
    // menu beside the page links.
    function bindTrigger(ledgerBtn) {
      if (!sheet || typeof sheet.showModal !== 'function') return;
      var compact = window.matchMedia('(max-width: 1799px)');
      function syncLedgerTrigger() {
        ledgerBtn.setAttribute('aria-controls', compact.matches ? 'page-contents' : 'ledger');
        ledgerBtn.setAttribute('aria-haspopup', compact.matches ? 'dialog' : 'true');
      }
      syncLedgerTrigger();
      compact.addEventListener('change', syncLedgerTrigger);
      function showContents(e) {
        if (!compact.matches) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        openContents();
      }
      ledgerBtn.addEventListener('click', showContents);
      ledgerBtn.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') showContents(e);
      });
    }

    return { wire: wire, bindTrigger: bindTrigger, scheduleWarm: scheduleWarm, open: openContents, close: closeContents, showPill: showPill };
  }
  window.PageDeck = { create: create };
})();
