(function () {
  'use strict';
  function create(api) {
    var fmt = api.fmt;

    // ── Event navigation — switcher, keyboard, swipe ───────
    var page = document.documentElement.getAttribute('data-page') || 'home';
    var prevUrl = document.documentElement.getAttribute('data-prev-url') || '';
    var nextUrl = document.documentElement.getAttribute('data-next-url') || '';

    function neighbor(dir) { return dir === 1 ? nextUrl : prevUrl; }

    // Keyboard: ← previous event, → next event (never while typing, inside the
    // language menu, or focused on the lang button / TOC rail).
    document.addEventListener('keydown', function (e) {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      var t = e.target;
      if (t && t.closest && t.closest('input, select, textarea, [contenteditable], #lang-menu, #lang-btn, #ledger, #toc, #page-deck, #save-slots')) return;
      var url = neighbor(e.key === 'ArrowLeft' ? -1 : 1);
      if (url) { e.preventDefault(); window.location.href = url; }
    });

    var deck = document.getElementById('page-deck');
    var cards = deck ? Array.prototype.slice.call(deck.querySelectorAll('.deck-card')) : [];
    var groups = deck ? Array.prototype.slice.call(deck.querySelectorAll('[data-deck-group]')) : [];
    var viewport = deck ? deck.querySelector('.deck-viewport') : null;
    var rail = deck ? deck.querySelector('.deck-rail') : null;
    var pips = rail ? Array.prototype.slice.call(rail.querySelectorAll('.deck-pip')) : [];
    var position = 0;
    var targetPosition = null;
    var suppressUntil = 0;
    var returnFocus = null;
    var gesture = null;
    var announceTimer = 0;
    var warmingCard = '';
    var navigatingDeck = false;

    function wrap(n) { return (n % cards.length + cards.length) % cards.length; }

    // The page this tab came from, remembered per tab and marked on the rail.
    // A reload is not a visit, so it keeps the page from before.
    var lastPage = '';
    function rememberVisit() {
      try {
        var was = sessionStorage.getItem('bh:here');
        lastPage = sessionStorage.getItem('bh:last') || '';
        if (was && was !== page) { lastPage = was; sessionStorage.setItem('bh:last', was); }
        sessionStorage.setItem('bh:here', page);
      } catch (e) { lastPage = ''; }
    }
    rememberVisit();

    // The deck is a ring. A full copy of the covers sits on either side of the
    // real ones, so a swipe past either end keeps going; once the strip settles
    // on a copy it is moved, instantly and invisibly, to the matching real cover.
    var before = [];
    var after = [];
    function copyCard(card) {
      var copy = card.cloneNode(true);
      copy.classList.add('deck-copy');
      copy.classList.remove('is-selected');
      copy.removeAttribute('aria-current');
      copy.setAttribute('aria-hidden', 'true');
      copy.setAttribute('tabindex', '-1');
      copy.inert = true;
      return copy;
    }
    function buildRing() {
      if (cards.length < 2 || typeof viewport.insertBefore !== 'function' || typeof cards[0].cloneNode !== 'function') return;
      after = cards.map(function (card) { return viewport.appendChild(copyCard(card)); });
      before = cards.map(function (card) { return viewport.insertBefore(copyCard(card), cards[0]); });
    }
    // The deck keeps one fixed order, the ledger's, every time it opens. The
    // page you came from is only marked on the rail, never moved.
    function markLastPage() {
      var here = cards.findIndex(function (card) { return card.hasAttribute('aria-current'); });
      var last = cards.findIndex(function (card) { return card.getAttribute('data-page') === lastPage; });
      pips.forEach(function (pip, i) { pip.classList.toggle('is-last', i === last && i !== here); });
    }

    // Cover centres are measured once per layout, not on every scroll event:
    // reading them right after a selection change forced a style and layout
    // pass in the middle of a fling.
    var centres = null;
    function measureDeck() { centres = null; }
    function centreOf(el) {
      if (!centres) centres = new Map();
      var c = centres.get(el);
      if (c === undefined) { c = el.offsetLeft + el.offsetWidth / 2; centres.set(el, c); }
      return c;
    }
    function viewCentre() { return viewport.scrollLeft + viewport.clientWidth / 2; }
    function copiesOf(i) { return [before[i], cards[i], after[i]].filter(Boolean); }
    function nearestCopy(i) {
      var c = viewCentre();
      return copiesOf(i).reduce(function (best, el) { return Math.abs(centreOf(el) - c) < Math.abs(centreOf(best) - c) ? el : best; });
    }
    function centred() {
      var c = viewCentre();
      var best = { index: 0, el: cards[0], distance: Infinity };
      cards.forEach(function (card, i) {
        copiesOf(i).forEach(function (el) {
          var d = Math.abs(centreOf(el) - c);
          if (d < best.distance) best = { index: i, el: el, distance: d };
        });
      });
      return best;
    }
    function scrollToCard(el, instant) {
      viewport.scrollTo({ left: el.offsetLeft - (viewport.clientWidth - el.offsetWidth) / 2, behavior: instant ? 'instant' : 'auto' });
    }

    // The selected cover and the cover on either side of it run their
    // scenes, so a cover is already moving when a swipe brings it in. Only
    // the copy of each that sits beside the selected one runs, never every
    // copy in the ring, and the window moves one cover at a time: each
    // crossing starts one scene and stops one.
    var running = [];
    function runScene(index, anchor) {
      var at = centreOf(anchor || nearestCopy(index));
      var next = [-1, 0, 1].map(function (d) {
        return copiesOf(wrap(index + d)).reduce(function (best, el) { return Math.abs(centreOf(el) - at) < Math.abs(centreOf(best) - at) ? el : best; });
      });
      running.forEach(function (el) { if (next.indexOf(el) < 0) el.classList.remove('is-running'); });
      next.forEach(function (el) { if (running.indexOf(el) < 0) el.classList.add('is-running'); });
      running = next;
    }

    function selectDeck(index, anchor) {
      position = index;
      // CSS keys the ground and the accent off this attribute rather than a
      // :has() rule: :has() made every text change in the deck (the position
      // label at each stop) restyle the whole dialog.
      deck.setAttribute('data-selected', cards[index].getAttribute('data-page'));
      cards.forEach(function (card, i) {
        card.classList.toggle('is-selected', i === index);
        card.tabIndex = i === index ? 0 : -1;
      });
      runScene(index, anchor);
      var at = index;
      pips.forEach(function (pip, i) { pip.classList.toggle('is-selected', i === at); });
      if (rail) rail.setAttribute('aria-valuenow', String(at + 1));
      groups.forEach(function (button) {
        button.setAttribute('aria-pressed', cards[index].getAttribute('data-group') === button.getAttribute('data-deck-group') ? 'true' : 'false');
      });
    }

    function announceDeck() {
      var card = cards[position];
      var label = deck.querySelector('.deck-position');
      var title = card.querySelector('.deck-card-title').textContent;
      var text = title + ' · ' + fmt(position + 1) + ' / ' + fmt(cards.length);
      if (rail) rail.setAttribute('aria-valuetext', title);
      // Rewrite the label's text in place: inserting a new text node re-checks
      // every :has() rule above it (the home page's hover themes sit on
      // <html>), which restyled the whole document at each stop.
      if (label.firstChild && label.firstChild.nodeType === 3 && !label.firstChild.nextSibling) label.firstChild.data = text;
      else label.textContent = text;
      var c = navigator.connection;
      if (warmingCard !== card.href && !(c && (c.saveData || /(^|-)2g$/.test(c.effectiveType || '')))) {
        warmingCard = card.href;
        if (!card.hasAttribute('aria-current')) warmNeighbour(card.href);
      }
    }

    function browseDeck(index, focusCard, instant) {
      index = wrap(index);
      targetPosition = index;
      var to = instant ? cards[index] : nearestCopy(index);
      selectDeck(index, to);
      scrollToCard(to, instant);
      announceDeck();
      if (focusCard) cards[index].focus({ preventScroll: true });
    }

    // Selection follows the cover in the centre while the strip moves, so the
    // ground drifts with the finger and nothing changes when it comes to rest.
    // Covers keep their own colours, so only the ground moves. A jump from a
    // button or key holds its target rather than passing through the covers
    // on the way.
    // Where the browser reports scrollend, the strip settles only on that
    // event. A quiet-time timer can fire while a fling is still coasting
    // (a busy frame delays the next scroll event), and settling then stopped
    // the strip dead on the nearest cover: the stickiness on long swipes.
    var hasScrollEnd = 'onscrollend' in window;
    function syncDeckScroll() {
      if (!deck.open || morph) return;
      if (targetPosition === null) {
        var at = centred();
        if (at.index !== position) selectDeck(at.index, at.el);
      }
      window.clearTimeout(announceTimer);
      announceTimer = hasScrollEnd ? 0 : window.setTimeout(finishDeckScroll, 180);
    }

    function finishDeckScroll() {
      window.clearTimeout(announceTimer);
      announceTimer = 0;
      if (!deck.open) { targetPosition = null; return; }
      if (gesture && gesture.inDeck) return;
      // During the morph the strip is already where it should be, and any
      // change to the deck costs frames from the move. It settles after.
      if (morph) { morph.settle = true; return; }
      var at = centred();
      // A jump interrupted on its way (a relayout, a tap on the strip) finishes
      // at its own card rather than wherever the strip happened to stop.
      if (targetPosition !== null && at.index !== targetPosition) at = { index: targetPosition, el: null };
      if (at.el !== cards[at.index] || Math.abs(centreOf(cards[at.index]) - viewCentre()) > 1) scrollToCard(cards[at.index], true);
      targetPosition = null;
      if (at.index !== position || !cards[at.index].classList.contains('is-selected')) selectDeck(at.index, cards[at.index]);
      else runScene(at.index, cards[at.index]);
      announceDeck();
    }

    // ── The sheet — slides in with the finger, slides away ──
    // The deck opens as a sheet over the page. It comes in from the side the
    // finger swipes towards (from the right for a button or key) and goes
    // back out that way, or down when it is dragged down. Script only places it: each
    // touchmove sets the panel's transform and the shade's opacity, and each
    // release hands the rest of the way to a CSS transform transition, which
    // the compositor runs at the screen's own rate. A touch on a moving sheet
    // catches it on the frame it shows and the finger carries on from there.
    var panel = deck ? deck.querySelector('.deck-panel') : null;
    var shade = deck ? deck.querySelector('.deck-shade') : null;
    var stillMotion = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
    var EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';
    var RISE_MS = 400;
    var FALL_MS = 320;
    var EDGE = 24;
    var sheetX = 0;
    var sheetY = 0;
    var entry = 1;
    var glide = null;
    var motion = 0;
    var closing = false;
    var shown = false;
    var drag = null;
    var lastPageScroll = -Infinity;

    function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }
    function screenHeight() { return window.innerHeight || document.documentElement.clientHeight || 800; }
    function sheetHeight() { return (panel && panel.clientHeight) || screenHeight(); }
    function screenWidth() { return window.innerWidth || document.documentElement.clientWidth || 390; }
    function sample(list, t, value) {
      list.push([t, value]);
      while (list.length > 2 && t - list[0][0] > 100) list.shift();
    }
    function speedOf(list) {
      if (list.length < 2) return 0;
      var a = list[0], b = list[list.length - 1];
      return b[0] > a[0] ? (b[1] - a[1]) / (b[0] - a[0]) : 0;
    }
    function sheetWidth() { return (panel && panel.clientWidth) || screenWidth(); }
    // How far the sheet is from rest, from 0 (in place) to 1 (off screen).
    function away() { return Math.max(Math.abs(sheetX) / sheetWidth(), sheetY / sheetHeight()); }
    function place(x, y) {
      sheetX = x;
      sheetY = y;
      if (!panel) return;
      panel.style.transform = x || y ? 'translate3d(' + x.toFixed(1) + 'px, ' + y.toFixed(1) + 'px, 0)' : '';
      if (shade) shade.style.opacity = String(clamp(1 - away(), 0, 1));
    }
    function setGlide(timing) {
      if (panel) panel.style.transition = timing ? 'transform ' + timing : '';
      if (shade) shade.style.transition = timing ? 'opacity ' + timing : '';
    }
    // Stop a running glide where it is on screen.
    function catchSheet() {
      motion++;
      if (!glide) return;
      var g = glide;
      glide = null;
      window.clearTimeout(g.timer);
      panel.removeEventListener('transitionend', g.end);
      var x = sheetX, y = sheetY;
      var m = typeof window.getComputedStyle === 'function' && /matrix(3d)?\(([^)]+)\)/.exec(window.getComputedStyle(panel).transform || '');
      if (m) { var v = m[2].split(','); x = parseFloat(v[m[1] ? 12 : 4]) || 0; y = parseFloat(v[m[1] ? 13 : 5]) || 0; }
      setGlide('');
      place(x, y);
    }
    function glideTo(x, y, ms, done) {
      catchSheet();
      if (!panel || stillMotion.matches || ms <= 0 || Math.abs(x - sheetX) + Math.abs(y - sheetY) < 0.5) {
        setGlide('');
        place(x, y);
        if (done) done();
        return;
      }
      deck.classList.add('is-moving');
      setGlide(Math.round(ms) + 'ms ' + EASE);
      place(x, y);
      var g = { timer: 0, end: null };
      g.end = function (e) {
        if ((e && e.target !== panel) || glide !== g) return;
        glide = null;
        window.clearTimeout(g.timer);
        panel.removeEventListener('transitionend', g.end);
        setGlide('');
        if (done) done();
      };
      g.timer = window.setTimeout(g.end, ms + 100);
      panel.addEventListener('transitionend', g.end);
      glide = g;
    }
    // After the next frame is drawn: the frame that first draws the deck in
    // place is slow, so the glide starts after it rather than losing its
    // opening to that work. A resize observer reports during that frame's
    // rendering, and a task queued from there runs once the frame is out.
    function afterPaint(fn) {
      var token = motion;
      function run() { if (token === motion) fn(); }
      if (typeof window.ResizeObserver !== 'function' || !panel) { window.setTimeout(run, 32); return; }
      var watch = new window.ResizeObserver(function () { watch.disconnect(); window.setTimeout(run, 0); });
      watch.observe(panel);
    }
    // At rest the page under the deck is hidden (see the CSS); while the
    // sheet moves the page shows, so the sheet travels over it.
    function settle() {
      if (!deck.open || closing) return;
      deck.classList.remove('is-moving');
      document.documentElement.classList.add('deck-settled');
      measureTall();
    }
    function unsettle() {
      deck.classList.add('is-moving');
      document.documentElement.classList.remove('deck-settled');
    }
    function measureTall() {
      if (panel && deck.open) deck.classList.toggle('is-tall', panel.scrollHeight > panel.clientHeight + 1);
    }
    // While the deck is open, touch only marks a drag; the strip scrolls
    // natively. A passive listener never makes that scroll wait for script.
    function passiveTouch(on) {
      document.removeEventListener('touchmove', trackTouch, { passive: !on });
      document.addEventListener('touchmove', trackTouch, { passive: on });
    }
    function riseDeck(speed) {
      if (!deck.open || closing) return;
      passiveTouch(true);
      holdHistory();
      var distance = Math.max(Math.abs(sheetX), sheetY);
      glideTo(0, 0, clamp(speed > 0.05 ? distance / speed : RISE_MS * away(), 200, RISE_MS), settle);
    }

    // ── Back closes the deck ───────────────────────────────
    // An open deck holds one history entry at the same address, so the
    // browser's Back closes it instead of leaving the page. Every other way
    // of closing it gives the entry back.
    var history = window.history;
    var heldHistory = false;
    var wantHistory = false;
    var leavingHistory = false;
    var leavingTo = '';
    function holdHistory() {
      wantHistory = true;
      if (heldHistory || leavingHistory || !history || typeof history.pushState !== 'function') return;
      try {
        history.pushState(Object.assign({}, history.state, { pageDeck: true }), '');
        heldHistory = true;
      } catch (e) { /* a sandboxed frame */ }
    }
    function releaseHistory() {
      wantHistory = false;
      if (!heldHistory) return;
      heldHistory = false;
      if (history.state && history.state.pageDeck) { leavingHistory = true; history.back(); }
    }
    window.addEventListener('popstate', function () {
      if (leavingTo) { var to = leavingTo; leavingTo = ''; go(to); return; }
      if (leavingHistory) {
        leavingHistory = false;
        if (wantHistory && deck.open && !closing) holdHistory();
        return;
      }
      if (heldHistory && !(history.state && history.state.pageDeck)) {
        heldHistory = false;
        closeDeck();
      }
    });
    // A page opened from the deck replaces the deck's entry rather than
    // stacking on it: Back from there returns to the page, not to the deck.
    function go(href) {
      if (href === location.href) location.reload();
      else location.assign(href);
    }
    function leaveDeck(href, e) {
      if (!heldHistory) return false;
      e.preventDefault();
      heldHistory = false;
      wantHistory = false;
      leavingTo = href;
      history.back();
      window.setTimeout(function () { if (leavingTo === href) { leavingTo = ''; go(href); } }, 400);
      return true;
    }
    // Anything else that reloads or leaves the page while the deck is open
    // (the save picker) asks first, so the deck's entry does not stay behind
    // in the history.
    document.addEventListener('deck:leave', function (e) { leaveDeck(e.detail && e.detail.href || location.href, e); });

    function openDeck(follow, from) {
      if (!deck || !cards.length || typeof deck.showModal !== 'function') return false;
      if (deck.open) return true;
      returnFocus = document.activeElement;
      var ledger = document.getElementById('ledger');
      var ledgerBtn = document.getElementById('ledger-btn');
      var langMenu = document.getElementById('lang-menu');
      if (ledger) ledger.hidden = true;
      if (langMenu) langMenu.hidden = true;
      if (ledgerBtn) { ledgerBtn.setAttribute('aria-expanded', 'true'); ledgerBtn.classList.add('open'); }
      var langBtn = document.getElementById('lang-btn');
      if (langBtn) { langBtn.setAttribute('aria-expanded', 'false'); langBtn.classList.remove('open'); }
      navigatingDeck = false;
      closing = false;
      shown = true;
      // A swipe that pulls the deck up keeps its blocking listener until the
      // sheet settles in, so the page under the finger cannot scroll meanwhile.
      if (!follow) passiveTouch(true);
      catchSheet();
      setGlide('');
      entry = from === -1 ? -1 : 1;
      if (canMorph()) { morphOpen(follow); return true; }
      deck.classList.add('is-moving');
      place(entry * screenWidth(), 0);
      showDeckNow();
      // A swipe on the page holds the sheet under the finger; a button or
      // key slides it straight in from the right.
      if (!follow) {
        if (stillMotion.matches) riseDeck(0);
        else afterPaint(function () { riseDeck(0); });
      }
      return true;
    }

    function showDeckNow(quiet) {
      deck.showModal();
      deck.scrollTop = 0;
      document.documentElement.classList.add('deck-open');
      markLastPage();
      measureDeck();
      browseDeck(Math.max(0, cards.findIndex(function (card) { return card.hasAttribute('aria-current'); })), false, true);
      if (!quiet) document.dispatchEvent(new CustomEvent('deck:open'));
    }

    // ── The morph — the page becomes its cover ─────────────
    // Where the browser has view transitions, the page itself shrinks into
    // its own cover in the deck and the deck fills in around it; closing
    // grows the cover back into the page. The browser takes a picture of
    // each side and runs the move on the compositor, so the slow frame that
    // first draws the deck happens behind the still picture of the page,
    // not during the move. A swipe holds the move under the finger: its
    // animations are paused and set to how far the finger has pulled, then
    // played on, or back, when it lets go.
    var morph = null;
    // The morph is on trial: on a real Android phone the browser can drop the
    // view transition part-way (a change in the viewport's size ends it), and
    // the swipe then showed the sheet over a blank screen. It runs only where
    // someone has asked for it with ?morph=1 (and ?morph=0 turns it off).
    var morphTrial = false;
    try {
      var askMorph = /[?&]morph=([01])(?:&|$)/.exec(location.search);
      if (askMorph) localStorage.setItem('ks:deck-morph', askMorph[1]);
      morphTrial = localStorage.getItem('ks:deck-morph') === '1';
    } catch (e) { /* private mode: no trial */ }
    function canMorph() { return morphTrial && typeof document.startViewTransition === 'function' && !stillMotion.matches && !!panel; }
    function morphAnimations() {
      if (typeof document.getAnimations !== 'function') return [];
      return document.getAnimations().filter(function (a) {
        var effect = a.effect;
        return effect && typeof effect.pseudoElement === 'string' && effect.pseudoElement.indexOf('::view-transition') === 0;
      });
    }
    function scrubMorph(p) {
      var m = morph;
      if (!m) return;
      m.progress = clamp(p, 0, 1);
      if (!m.anims) return;
      m.anims.forEach(function (a) {
        a.pause();
        a.currentTime = m.progress * (a.effect.getComputedTiming().endTime || 0);
      });
    }
    // Where the page's picture lands: the cover's box on screen.
    function aimMorph(card) {
      var r = card.getBoundingClientRect(), style = document.documentElement.style;
      var w = screenWidth(), h = screenHeight(), k = r.width / w;
      style.setProperty('--morph-x', r.left + 'px');
      style.setProperty('--morph-y', r.top + 'px');
      style.setProperty('--morph-k', String(k));
      style.setProperty('--morph-cut', Math.max(0, h - r.height / k) + 'px');
      style.setProperty('--morph-r', (3 / k) + 'px');
      style.setProperty('--morph-vw', w + 'px');
      style.setProperty('--morph-vh', h + 'px');
    }
    function morphOpen(follow) {
      var html = document.documentElement;
      var m = morph = { mode: 'open', follow: follow, progress: follow ? 0 : null, anims: null, release: null };
      place(0, 0);
      html.classList.add('deck-morph', 'deck-morph-page');
      m.vt = document.startViewTransition(function () {
        html.classList.remove('deck-morph-page');
        showDeckNow(true);
        // The page's picture is taken, so it can hide now.
        html.classList.add('deck-settled');
        deck.classList.add('is-moving');
        aimMorph(cards[position]);
      });
      m.vt.ready.then(function () {
        // Only a held morph needs its animations; finding them costs a
        // restyle in the first frame of the move.
        if (morph !== m || !m.follow) return;
        m.anims = morphAnimations();
        if (m.progress !== null) scrubMorph(m.progress);
        if (m.release) m.release();
      }, function () {});
      function done() {
        html.classList.remove('deck-morph', 'deck-morph-page');
        if (morph === m) morph = null;
        if (m.mode === 'open' && deck.open && !closing) {
          // A transition that the browser dropped leaves the finger on the
          // sliding sheet, so the page shows behind it until it rests.
          if (sheetX || sheetY) unsettle();
          if (m.step) browseDeck(position + m.step);
          else if (m.settle) finishDeckScroll();
          riseDeck(0);
          // The guide's rail waits for the move, so it does not cost frames.
          document.dispatchEvent(new CustomEvent('deck:open'));
        }
      }
      m.vt.finished.then(done, done);
    }
    // Let go of a held morph: play it on into the deck, or back into the page.
    function releaseMorph(open, step) {
      var m = morph;
      m.release = function () {
        m.release = null;
        if (open) {
          m.step = step;
          m.anims.forEach(function (a) { a.playbackRate = 1; a.play(); });
          return;
        }
        m.mode = 'cancel';
        if (!m.anims.length) { closeDeck(true); m.vt.skipTransition(); return; }
        m.anims.forEach(function (a) { a.playbackRate = -1; a.play(); });
        Promise.all(m.anims.map(function (a) { return a.finished; })).then(function () {
          closeDeck(true);
          m.vt.skipTransition();
        }, function () {});
      };
      if (m.anims) m.release();
    }
    function morphClose() {
      var html = document.documentElement;
      var m = morph = { mode: 'close' };
      aimMorph(centred().el);
      deck.classList.add('is-moving');
      html.classList.add('deck-morph', 'deck-morph-out');
      m.vt = document.startViewTransition(function () {
        html.classList.add('deck-morph-page');
        finishClose();
      });
      function done() {
        html.classList.remove('deck-morph', 'deck-morph-out', 'deck-morph-page');
        if (morph === m) morph = null;
      }
      m.vt.finished.then(done, done);
    }

    function cleanDeck() {
      if (!shown) return;
      shown = false;
      closing = false;
      catchSheet();
      setGlide('');
      drag = null;
      if (deck) deck.classList.remove('is-moving', 'is-tall');
      releaseHistory();
      window.clearTimeout(announceTimer);
      passiveTouch(false);
      targetPosition = null;
      gesture = null;
      document.documentElement.classList.remove('deck-open', 'deck-settled');
      var btn = document.getElementById('ledger-btn');
      if (btn) { btn.setAttribute('aria-expanded', 'false'); btn.classList.remove('open'); }
      if (returnFocus && returnFocus.isConnected) returnFocus.focus({ preventScroll: true });
      returnFocus = null;
      document.dispatchEvent(new CustomEvent('deck:close'));
    }

    function finishClose() {
      if (deck.open) deck.close();
      cleanDeck();
    }

    // The sheet slides back out the side it came in from, or down when it
    // was dragged down. A release carries its speed into the slide; an
    // instant close (leaving the page) skips it.
    function closeDeck(instant, speed) {
      if (!deck || !deck.open) return;
      if (closing && !instant) return;
      closing = true;
      releaseHistory();
      if (morph && morph.vt) morph.vt.skipTransition();
      if (instant || stillMotion.matches || !panel) { catchSheet(); finishClose(); return; }
      if (canMorph() && !sheetX && !sheetY && !glide) { morphClose(); return; }
      var settled = document.documentElement.classList.contains('deck-settled');
      catchSheet();
      unsettle();
      function fall() {
        var ms = function (left) { return clamp(speed > 0.05 ? left / speed : FALL_MS * (1 - away()), 160, FALL_MS); };
        if (sheetY > 0) { var h = sheetHeight(); glideTo(sheetX, h, ms(h - sheetY), finishClose); }
        else { var w = sheetWidth(); glideTo(entry * w, 0, ms(w - Math.abs(sheetX)), finishClose); }
      }
      // Showing the page again costs a frame of drawing; let that frame pass
      // before the slide starts.
      if (settled) afterPaint(fall); else fall();
    }

    // ── Opening swipe ──────────────────────────────────────
    // A sideways swipe on the page pulls the deck in. It has to mean it: the
    // finger must travel mostly sideways from the first 10px, start clear of
    // the screen edges (the system's own back swipe), not land on anything
    // that scrolls sideways or on a page still coasting from a fling. The
    // sheet then comes in from the side the finger moves towards, under the
    // finger; letting go past most of the pull, or with a flick, opens it,
    // and anything less lets it slide back out.
    window.addEventListener('scroll', function () { lastPageScroll = performance.now(); }, { passive: true });
    function scrollsSideways(el) {
      for (; el && el !== document.body && el !== document.documentElement; el = el.parentNode) {
        if (el.nodeType === 1 && el.scrollWidth > el.clientWidth + 1 && typeof window.getComputedStyle === 'function') {
          var overflow = window.getComputedStyle(el).overflowX;
          if (overflow === 'auto' || overflow === 'scroll') return true;
        }
      }
      return false;
    }
    function pullTravel() { return clamp(screenWidth() * 0.45, 120, 200); }
    function peek(pull) {
      if (morph) scrubMorph(pull / (sheetWidth() * 0.6));
      else place(entry * Math.max(0, sheetWidth() - pull), 0);
    }
    function finishPeek(g) {
      var travel = pullTravel(), speed = speedOf(g.samples);
      var open = g.pull >= travel * 0.6 || (speed > 0.5 && g.pull > 48);
      if (morph && morph.mode === 'open') { releaseMorph(open, g.dir); return; }
      if (open) {
        browseDeck(position + g.dir);
        riseDeck(speed);
      } else {
        closeDeck(false, 0);
      }
    }

    document.addEventListener('touchstart', function (e) {
      gesture = null;
      if (!deck || !cards.length || e.touches.length !== 1) return;
      var t = e.target;
      var touch = e.touches[0];
      // A touch during the morph lands on its picture, not the deck under
      // it, so the morph finishes at once and the deck is ready.
      if (morph && !morph.follow && morph.vt) morph.vt.skipTransition();
      if (deck.open) {
        if (!t.closest || !t.closest('.deck-viewport')) return;
        gesture = { x: touch.clientX, y: touch.clientY, inDeck: true, active: false };
        targetPosition = null;
        return;
      }
      if (t.closest && t.closest('a, button, input, select, textarea, dialog, [role="dialog"], [contenteditable], #ledger, #toc, .toc, [role="slider"], [data-swipe-ignore]')) return;
      var width = window.innerWidth || 0;
      if (touch.clientX < EDGE || (width && touch.clientX > width - EDGE)) return;
      if (performance.now() - lastPageScroll < 250) return;
      if (scrollsSideways(t)) return;
      gesture = { x: touch.clientX, y: touch.clientY, inDeck: false, active: false, dir: 1, pull: 0, samples: [] };
    }, { passive: true });

    function trackTouch(e) {
      if (!gesture || e.touches.length !== 1) {
        if (gesture && gesture.active && !gesture.inDeck) finishPeek(gesture);
        gesture = null;
        return;
      }
      var dx = e.touches[0].clientX - gesture.x;
      var dy = e.touches[0].clientY - gesture.y;
      if (gesture.inDeck) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 12) return;
        if (Math.abs(dy) >= Math.abs(dx) && !gesture.active) { gesture = null; return; }
        if (Math.abs(dx) < Math.abs(dy) * 1.2 && !gesture.active) return;
        gesture.active = true;
        suppressUntil = performance.now() + 200;
        return;
      }
      if (!gesture.active) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 10) return;
        if (Math.abs(dx) < Math.abs(dy) * 2) { gesture = null; return; }
        if (!openDeck(true, dx < 0 ? 1 : -1)) { gesture = null; return; }
        gesture.active = true;
        gesture.dir = dx < 0 ? 1 : -1;
      }
      if (e.cancelable) e.preventDefault();
      gesture.pull = Math.max(0, (gesture.dir === 1 ? -dx : dx) - 10);
      sample(gesture.samples, performance.now(), gesture.pull);
      peek(gesture.pull);
    }
    document.addEventListener('touchmove', trackTouch, { passive: false });

    document.addEventListener('touchend', function () {
      if (!gesture) return;
      var g = gesture;
      gesture = null;
      // A release that moves nothing gets no scrollend, so settle after a
      // pause; any scroll that does follow clears this and waits for its end.
      if (g.inDeck) {
        window.clearTimeout(announceTimer);
        announceTimer = window.setTimeout(finishDeckScroll, 180);
        if (g.active) suppressUntil = performance.now() + 200;
        return;
      }
      if (!g.active) return;
      suppressUntil = performance.now() + 200;
      finishPeek(g);
    }, { passive: true });

    document.addEventListener('touchcancel', function () {
      var g = gesture;
      gesture = null;
      if (g && g.active && !g.inDeck) finishPeek(g);
    }, { passive: true });

    // ── Swipe down to dismiss ──────────────────────────────
    // A drag that starts downward anywhere on the sheet takes it with the
    // finger. Let go past a quarter of the screen, or with a flick down, and
    // it slides away; otherwise it springs back. Sideways drags stay the
    // strip's. Everything here is passive: the panel's touch-action already
    // keeps the browser from taking a downward drag.
    function wireSheetDrag() {
      deck.addEventListener('touchstart', function (e) {
        drag = null;
        if (!deck.open || closing || e.touches.length !== 1) return;
        var t = e.target;
        if (t.closest && t.closest('.deck-rail')) return;
        if (deck.classList.contains('is-tall') && panel && panel.scrollTop > 0) return;
        catchSheet();
        drag = { x: e.touches[0].clientX, y: e.touches[0].clientY, fromX: sheetX, from: sheetY, lock: '', samples: [] };
      }, { passive: true });
      deck.addEventListener('touchmove', function (e) {
        if (!drag || e.touches.length !== 1) return;
        var dx = e.touches[0].clientX - drag.x;
        var dy = e.touches[0].clientY - drag.y;
        if (!drag.lock) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) < 10) return;
          drag.lock = dy > 0 && dy > Math.abs(dx) * 1.2 ? 'down' : 'other';
          if (drag.lock !== 'down') return;
          unsettle();
          setGlide('');
        }
        if (drag.lock !== 'down') return;
        place(drag.fromX, Math.max(0, drag.from + dy - 10));
        sample(drag.samples, performance.now(), sheetY);
        suppressUntil = performance.now() + 200;
      }, { passive: true });
      function release() {
        var d = drag;
        drag = null;
        if (!d || !deck.open || closing) return;
        if (d.lock === 'down') {
          var speed = speedOf(d.samples);
          suppressUntil = performance.now() + 200;
          if ((sheetY > sheetHeight() * 0.25 && speed > -0.2) || (speed > 0.5 && sheetY > 16)) closeDeck(false, speed);
          else glideTo(0, 0, 300, settle);
          return;
        }
        // A touch that caught the sheet on its way in lets it carry on.
        if (sheetX !== 0 || sheetY !== 0 || !document.documentElement.classList.contains('deck-settled')) riseDeck(0);
      }
      deck.addEventListener('touchend', release, { passive: true });
      deck.addEventListener('touchcancel', release, { passive: true });
    }

    function wireDeck() {
      if (!deck || !cards.length || typeof deck.showModal !== 'function') return;
      buildRing();
      wireSheetDrag();
      deck.querySelector('.deck-close').addEventListener('click', function () { closeDeck(); });
      // Escape, and Android's Back where the browser routes it to the
      // dialog. Where the browser will not let the close wait, the dialog
      // closes at once and the close event cleans up.
      deck.addEventListener('cancel', function (e) {
        if (e.cancelable === false) return;
        e.preventDefault();
        closeDeck();
      });
      deck.addEventListener('close', cleanDeck);
      viewport.addEventListener('scroll', syncDeckScroll, { passive: true });
      viewport.addEventListener('scrollend', finishDeckScroll);
      deck.addEventListener('click', function (e) {
        if (closing || (performance.now() < suppressUntil && e.detail !== 0)) { e.preventDefault(); return; }
        var card = e.target.closest('.deck-card'), missed = false;
        // A tap in the strip that misses every card (the gap beside one, or a card still sliding
        // into place) is meant for the card in the middle, not for closing the deck.
        if (!card && e.target.closest('.deck-viewport')) {
          var middle = deck.querySelector('.deck-card.is-selected'), box = middle && middle.getBoundingClientRect();
          if (box && e.clientY >= box.top && e.clientY <= box.bottom) { card = middle; missed = true; }
        }
        if (card) {
          if (card.hasAttribute('aria-current')) { e.preventDefault(); closeDeck(); return; }
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
          navigatingDeck = true;
          document.documentElement.setAttribute('data-entry', 'deck');
          try { sessionStorage.setItem('bh:deck', new URL(card.href).pathname); } catch (err) {}
          if (!leaveDeck(card.href, e) && missed) location.assign(card.href);
          return;
        }
        // The Town Centre link leaves the same way a cover does.
        var link = e.target.closest('a[href]:not([data-guide-replay])');
        if (link) {
          if (link.hasAttribute('aria-current')) { e.preventDefault(); closeDeck(); return; }
          if (!(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) { navigatingDeck = true; leaveDeck(link.href, e); }
          return;
        }
        if (!e.target.closest('button, .deck-rail')) closeDeck();
      });
      deck.addEventListener('keydown', function (e) {
        if (e.altKey || e.metaKey || e.ctrlKey) return;
        var delta = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (delta) { e.preventDefault(); browseDeck((targetPosition === null ? position : targetPosition) + delta, true); }
        else if (e.key === 'Home' || e.key === 'End') {
          e.preventDefault();
          browseDeck(e.key === 'Home' ? 0 : cards.length - 1, true);
        }
      });
      deck.querySelector('.deck-prev').addEventListener('click', function () { browseDeck((targetPosition === null ? position : targetPosition) - 1); });
      deck.querySelector('.deck-next').addEventListener('click', function () { browseDeck((targetPosition === null ? position : targetPosition) + 1); });
      groups.forEach(function (button) {
        button.addEventListener('click', function () {
          browseDeck(cards.findIndex(function (card) { return card.getAttribute('data-group') === button.getAttribute('data-deck-group'); }));
        });
      });
      if (rail) wireRail();
      window.addEventListener('resize', function () {
        measureDeck();
        if (deck.open) { browseDeck(position, false, true); if (!glide && !drag) measureTall(); }
      });
      // Covers are sized in rem, so a text-size change moves them without
      // resizing the window; keep the selected one centred.
      if (typeof ResizeObserver === 'function') {
        new ResizeObserver(function () { measureDeck(); if (deck.open) browseDeck(position, false, true); }).observe(cards[0]);
      }
      document.addEventListener('i18n:change', function () {
        if (deck.open) { syncDeckScroll(); announceDeck(); }
      });
    }

    // The rail: one mark per page, in ledger order. A touch on it jumps to the
    // mark under the finger and sliding along it scrubs through the ledger,
    // each step straight to its cover rather than gliding past the ones
    // between. Keys step and clamp like any slider, and keep focus on it.
    function wireRail() {
      var scrubbing = null;
      function scrubTo(x) {
        var at = 0;
        var best = Infinity;
        pips.forEach(function (pip, i) {
          var r = pip.getBoundingClientRect();
          var d = Math.abs(r.left + r.width / 2 - x);
          if (d < best) { best = d; at = i; }
        });
        var current = targetPosition === null ? position : targetPosition;
        if (current !== at) browseDeck(at, false, true);
      }
      function stop() { scrubbing = null; rail.classList.remove('is-scrubbing'); }
      rail.addEventListener('pointerdown', function (e) {
        if (e.button > 0) return;
        scrubbing = e.pointerId;
        if (rail.setPointerCapture) rail.setPointerCapture(e.pointerId);
        rail.classList.add('is-scrubbing');
        rail.dispatchEvent(new CustomEvent('deck:scrub', { bubbles: true }));
        scrubTo(e.clientX);
      });
      rail.addEventListener('pointermove', function (e) { if (scrubbing === e.pointerId) scrubTo(e.clientX); });
      rail.addEventListener('pointerup', stop);
      rail.addEventListener('pointercancel', stop);
      rail.addEventListener('lostpointercapture', stop);
      rail.addEventListener('keydown', function (e) {
        if (e.altKey || e.metaKey || e.ctrlKey) return;
        var at = targetPosition === null ? position : targetPosition;
        var to = { ArrowLeft: at - 1, ArrowDown: at - 1, ArrowRight: at + 1, ArrowUp: at + 1, PageDown: at - 3, PageUp: at + 3, Home: 0, End: cards.length - 1 }[e.key];
        if (to === undefined) return;
        e.preventDefault();
        e.stopPropagation();
        to = Math.max(0, Math.min(cards.length - 1, to));
        rail.dispatchEvent(new CustomEvent('deck:scrub', { bubbles: true }));
        if (to !== at) browseDeck(to);
      });
    }

    window.addEventListener('pagehide', function () {
      if (deck && deck.open && !navigatingDeck) closeDeck(true);
    });
    window.addEventListener('pageshow', function (e) {
      if (e.persisted) rememberVisit();
      if (e.persisted && deck && deck.open) closeDeck(true);
      navigatingDeck = false;
      document.documentElement.removeAttribute('data-entry');
    });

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

    function bindTrigger(ledgerBtn) {
      if (deck && typeof deck.showModal === 'function') {
        var compact = window.matchMedia('(max-width: 1799px)');
        function syncLedgerTrigger() {
          ledgerBtn.setAttribute('aria-controls', compact.matches ? 'page-deck' : 'ledger');
          ledgerBtn.setAttribute('aria-haspopup', compact.matches ? 'dialog' : 'true');
        }
        syncLedgerTrigger();
        compact.addEventListener('change', syncLedgerTrigger);
        function showCompactDeck(e) {
          if (!compact.matches) return;
          e.preventDefault();
          e.stopImmediatePropagation();
          openDeck();
        }
        ledgerBtn.addEventListener('click', showCompactDeck);
        ledgerBtn.addEventListener('keydown', function (e) {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') showCompactDeck(e);
        });
      }
    }

    return { wire: wireDeck, bindTrigger: bindTrigger, scheduleWarm: scheduleWarm };
  }
  window.PageDeck = { create: create };
})();
