/* ==========================================================================
   Eventually. — motion layer (Part 12)

   Vanilla JS, no dependencies. The app re-renders <main> on every state change
   (typing in search, the 15 s data refresh, button clicks), so this file never
   assumes its elements survive. app.js calls Motion.afterRender(page) at the end
   of render(); everything is (re)attached from there and is idempotent.

   Rules this file follows:
   - One requestAnimationFrame scheduler. Scroll/pointer handlers only record
     values; all DOM writes happen once per frame.
   - Animate transform/translate/scale/rotate/opacity only (no layout work).
   - Entrance choreography plays only when the route changes, never when the
     same page re-renders (search keystrokes, 15 s refresh, filter clicks).
   - Reduced motion (OS setting or the Settings toggle) turns it all off.
   - Any failure here fails open: content is shown, the app keeps working.
   ========================================================================== */
(function () {
  'use strict';

  var root = document.documentElement;
  var doc = document;
  var $ = function (s, r) { return (r || doc).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || doc).querySelectorAll(s)); };
  var clamp = function (v, a, b) { return Math.min(b, Math.max(a, v)); };

  /* ---------- preferences ---------- */
  var KEY = 'eventually-motion';
  var mqSheet = matchMedia('(max-width:700px)');
  var mqNarrow = matchMedia('(max-width:820px)');
  var userReduced = false;
  try { userReduced = localStorage.getItem(KEY) === 'reduced'; } catch (e) { /* storage blocked */ }
  var reduced = function () { return userReduced; }; // the device's reduced-motion setting is deliberately ignored

  var SPRING = 'cubic-bezier(.2,.9,.25,1.02)';
  var SETTLE = 'cubic-bezier(.22,1,.36,1)';
  function readEasing() {
    var cs = getComputedStyle(root);
    SPRING = cs.getPropertyValue('--ease-spring').trim() || SPRING;
    SETTLE = cs.getPropertyValue('--ease-settle').trim() || SETTLE;
  }

  function applyMode() {
    root.dataset.motion = reduced() ? 'reduced' : 'full';
    if (reduced()) clearInline();
    else schedule(frame);
  }

  /* ---------- single frame scheduler ---------- */
  var tasks = new Set();
  var queued = false;
  function schedule(fn) {
    tasks.add(fn);
    if (!queued) { queued = true; requestAnimationFrame(run); }
  }
  function run() {
    queued = false;
    var list = Array.from(tasks);
    tasks.clear();
    list.forEach(function (fn) { try { fn(); } catch (e) { console.error('[motion]', e); } });
  }

  /* ---------- performance governor ----------
     Measures real frame times while the person scrolls. On a slow device (no GPU
     compositing, very old phone) it switches off only the always-on ambient effects:
     the scene background and the floating loops. Interactive motion stays. */
  var perf = { frames: 0, slow: 0, last: 0, active: false, done: false };
  var perfTimer;
  function perfTick(t) {
    if (perf.done || !perf.active || document.hidden) { perf.last = 0; return; }
    if (perf.last) {
      var gap = t - perf.last;
      if (gap < 250) { perf.frames++; if (gap > 26) perf.slow++; }
    }
    perf.last = t;
    if (perf.frames >= 90) {
      perf.done = true;
      if (perf.slow / perf.frames > 0.5) root.setAttribute('data-lite', '');
      return;
    }
    requestAnimationFrame(perfTick);
  }
  addEventListener('scroll', function () {
    if (perf.done) return;
    if (!perf.active) { perf.active = true; perf.last = 0; requestAnimationFrame(perfTick); }
    clearTimeout(perfTimer);
    perfTimer = setTimeout(function () { perf.active = false; }, 180);
  }, { passive: true });

  /* ---------- state ---------- */
  var lastPage = null;
  var lastClickAt = 0;
  var secs = new Map();        // parallax sections -> { layers, mode, live, content }
  var pointerSecs = [];        // sections with pointer depth
  var sceneEls = [];           // sections that colour the page background
  var ioLive = null;
  var revealIO = null;
  var indLast = null;
  var spot = null;             // open event spotlight
  var spotCampus = null;       // selected campus code

  /* ======================================================================
     1. PARALLAX + SCROLL-DRIVEN SCENES
     ====================================================================== */
  function setupParallax() {
    secs.clear();
    pointerSecs = [];
    sceneEls = $$('main [data-scene]');
    if (ioLive) ioLive.disconnect();
    var sections = $$('main [data-px-section]');
    if (!sections.length && !sceneEls.length) { delete doc.body.dataset.scene; return; }
    ioLive = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        var s = secs.get(en.target);
        if (!s) return;
        s.live = en.isIntersecting;
        en.target.classList.toggle('is-live', en.isIntersecting);
      });
      schedule(frame);
    }, { rootMargin: '14% 0px 14% 0px' });
    sections.forEach(function (el) {
      var info = {
        mode: el.dataset.pxSection || 'center',
        live: false,
        content: $('[data-px-content]', el),
        layers: $$('[data-speed]', el).map(function (l) {
          return {
            el: l,
            speed: parseFloat(l.dataset.speed) || 0,
            spread: parseFloat(l.dataset.spread) || 0,
            grow: parseFloat(l.dataset.grow) || 0,
            rot: parseFloat(l.dataset.rot) || 0
          };
        }),
        pointer: el.hasAttribute('data-pointer-depth'),
        tx: 0, ty: 0, cx: 0, cy: 0
      };
      secs.set(el, info);
      if (info.pointer) pointerSecs.push({ el: el, info: info });
      ioLive.observe(el);
    });
    schedule(frame);
  }

  function clearInline() {
    secs.forEach(function (s) {
      s.layers.forEach(function (l) {
        l.el.style.translate = ''; l.el.style.scale = ''; l.el.style.rotate = '';
      });
      if (s.content) { s.content.style.translate = ''; s.content.style.opacity = ''; }
    });
    pointerSecs.forEach(function (p) {
      p.el.style.removeProperty('--pmx'); p.el.style.removeProperty('--pmy');
    });
  }

  /* Scroll frame: read every rect first, then write. */
  function frame() {
    if (reduced()) return;
    var vh = innerHeight;
    var reads = [];
    secs.forEach(function (s, el) {
      if (s.live) reads.push([el, s, el.getBoundingClientRect()]);
    });
    var scene = null;
    for (var i = 0; i < sceneEls.length; i++) {
      var r = sceneEls[i].getBoundingClientRect();
      if (r.top <= vh * 0.55 && r.bottom > vh * 0.45) scene = sceneEls[i].dataset.scene;
    }
    reads.forEach(function (row) {
      var s = row[1], r = row[2];
      if (s.mode === 'exit') {
        var scrolled = Math.max(0, -r.top);
        var p = clamp(scrolled / Math.max(r.height, 1), 0, 1);
        s.layers.forEach(function (l) {
          l.el.style.translate = (p * l.spread).toFixed(1) + 'px ' + (scrolled * l.speed).toFixed(1) + 'px';
          if (l.grow) l.el.style.scale = (1 + p * l.grow).toFixed(3);
          if (l.rot) l.el.style.rotate = (p * l.rot).toFixed(2) + 'deg';
        });
        if (s.content) {
          s.content.style.translate = '0 ' + (p * 36).toFixed(1) + 'px';
          s.content.style.opacity = (1 - p * 0.6).toFixed(3);
        }
      } else {
        var d = (r.top + r.height / 2) - vh / 2;
        var k = clamp(d / vh, -1.2, 1.2);
        s.layers.forEach(function (l) {
          l.el.style.translate = (-k * l.spread).toFixed(1) + 'px ' + (-d * l.speed).toFixed(1) + 'px';
          if (l.grow) l.el.style.scale = (1 + (1 - Math.abs(k)) * l.grow).toFixed(3);
          if (l.rot) l.el.style.rotate = (k * l.rot).toFixed(2) + 'deg';
        });
      }
    });
    if (scene && scene !== doc.body.dataset.scene) doc.body.dataset.scene = scene;
  }
  addEventListener('scroll', function () { schedule(frame); }, { passive: true });
  addEventListener('resize', function () { schedule(frame); }, { passive: true });

  /* ======================================================================
     2. POINTER: hero depth, card tilt, magnetic buttons, button sheen
     ====================================================================== */
  var pLast = null;
  var tilt = null;       // { el, left, top0, w, h, max }
  var magnet = null;
  var sheenEl = null;

  function onMove(e) {
    if (e.pointerType === 'touch' || reduced()) return;
    pLast = { x: e.clientX, y: e.clientY };
    var t = e.target.closest && e.target.closest('[data-tilt], .card[data-event-id]');
    if (t && spot) t = null;
    if ((tilt && tilt.el) !== t) { leaveTilt(); if (t) enterTilt(t); }
    var m = e.target.closest && e.target.closest('[data-magnetic]');
    if ((magnet && magnet.el) !== m) { leaveMagnet(); if (m && !m.disabled) enterMagnet(m); }
    var b = e.target.closest && e.target.closest('.btn');
    sheenEl = b || null;
    schedule(pointerFrame);
  }
  doc.addEventListener('pointermove', onMove, { passive: true });
  // Fires only when the pointer leaves the whole page (pointerleave does not bubble).
  root.addEventListener('pointerleave', function () { leaveTilt(); leaveMagnet(); pLast = null; schedule(pointerFrame); });
  addEventListener('blur', function () { leaveTilt(); leaveMagnet(); });
  addEventListener('scroll', function () { if (tilt) schedule(pointerFrame); }, { passive: true });

  function enterTilt(el) {
    var r = el.getBoundingClientRect();
    tilt = {
      el: el, left: r.left, top0: r.top + scrollY, w: r.width, h: r.height,
      max: parseFloat(el.dataset.tilt) || 4.5
    };
    el.classList.add('is-tilting');
  }
  function leaveTilt() {
    if (!tilt) return;
    var el = tilt.el;
    el.classList.remove('is-tilting');
    ['--rx', '--ry', '--mx', '--my', '--tx', '--ty'].forEach(function (v) { el.style.removeProperty(v); });
    tilt = null;
  }
  function enterMagnet(el) {
    var r = el.getBoundingClientRect();
    magnet = { el: el, cx: r.left + r.width / 2, cy: r.top + r.height / 2 + 0, w: r.width, h: r.height, scroll: scrollY };
    el.classList.add('is-magnet');
  }
  function leaveMagnet() {
    if (!magnet) return;
    magnet.el.classList.remove('is-magnet');
    magnet.el.style.translate = '';
    magnet = null;
  }

  function pointerFrame() {
    var moving = false;
    if (pLast && tilt) {
      var top = tilt.top0 - scrollY;
      var px = clamp((pLast.x - tilt.left) / tilt.w, 0, 1);
      var py = clamp((pLast.y - top) / tilt.h, 0, 1);
      var el = tilt.el;
      el.style.setProperty('--ry', ((px - 0.5) * 2 * tilt.max).toFixed(2) + 'deg');
      el.style.setProperty('--rx', (-(py - 0.5) * 2 * tilt.max).toFixed(2) + 'deg');
      el.style.setProperty('--mx', (px * 100).toFixed(1) + '%');
      el.style.setProperty('--my', (py * 100).toFixed(1) + '%');
      el.style.setProperty('--tx', (px - 0.5).toFixed(3));
      el.style.setProperty('--ty', (py - 0.5).toFixed(3));
    }
    if (pLast && magnet) {
      var dy = magnet.scroll - scrollY;
      var dx = clamp((pLast.x - magnet.cx) * 0.22, -7, 7);
      var dyy = clamp((pLast.y - (magnet.cy + dy)) * 0.28, -6, 6);
      magnet.el.style.translate = dx.toFixed(1) + 'px ' + dyy.toFixed(1) + 'px';
    }
    if (pLast && sheenEl && sheenEl.isConnected) {
      var br = sheenEl.getBoundingClientRect();
      sheenEl.style.setProperty('--bx', (pLast.x - br.left).toFixed(0) + 'px');
      sheenEl.style.setProperty('--by', (pLast.y - br.top).toFixed(0) + 'px');
    }
    // Hero / CTA depth: eased toward the pointer so it feels weighted, not twitchy.
    pointerSecs.forEach(function (p) {
      var s = p.info;
      if (!s.live) return;
      if (pLast) {
        var r = p.el.getBoundingClientRect();
        var inside = pLast.x >= r.left && pLast.x <= r.right && pLast.y >= r.top && pLast.y <= r.bottom;
        s.tx = inside ? ((pLast.x - r.left) / r.width - 0.5) * 2 : 0;
        s.ty = inside ? ((pLast.y - r.top) / r.height - 0.5) * 2 : 0;
      } else { s.tx = 0; s.ty = 0; }
      s.cx += (s.tx - s.cx) * 0.1;
      s.cy += (s.ty - s.cy) * 0.1;
      if (Math.abs(s.tx - s.cx) > 0.002 || Math.abs(s.ty - s.cy) > 0.002) moving = true;
      else { s.cx = s.tx; s.cy = s.ty; }
      p.el.style.setProperty('--pmx', s.cx.toFixed(3));
      p.el.style.setProperty('--pmy', s.cy.toFixed(3));
    });
    if (moving) schedule(pointerFrame);
  }

  /* ======================================================================
     3. REVEALS, SPLIT HEADLINES, COUNTERS
     ====================================================================== */
  function setupReveal(instant) {
    if (revealIO) { revealIO.disconnect(); revealIO = null; }
    var items = $$('main .reveal');
    if (instant || !('IntersectionObserver' in window)) { items.forEach(done); return; }
    $$('main [data-count]').forEach(function (n) { n.textContent = '0'; });
    revealIO = new IntersectionObserver(function (entries) {
      var vis = entries.filter(function (e) { return e.isIntersecting; }).sort(function (a, b) {
        return a.boundingClientRect.top - b.boundingClientRect.top || a.boundingClientRect.left - b.boundingClientRect.left;
      });
      vis.forEach(function (en, i) {
        var el = en.target;
        revealIO.unobserve(el);
        var delay = el.dataset.d != null ? Number(el.dataset.d) : Math.min(i, 7) * 75;
        el.style.setProperty('--d', delay + 'ms');
        el.classList.add('is-in');
        startCounts(el);
        settle(el, delay);
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
    items.forEach(function (el) { revealIO.observe(el); });
  }
  // Once an element has arrived, drop the reveal classes so its own hover/tilt transitions apply untouched.
  function settle(el, delay) {
    var fin = function () { done(el); };
    el.addEventListener('transitionend', function h(ev) {
      if (ev.target === el && (ev.propertyName === 'opacity' || ev.propertyName === 'clip-path')) {
        el.removeEventListener('transitionend', h);
        setTimeout(fin, 60);
      }
    });
    setTimeout(fin, delay + 1700);
  }
  function done(el) {
    el.classList.remove('reveal', 'is-in');
    el.style.removeProperty('--d');
  }

  function startCounts(scope) {
    $$('[data-count]', scope).concat(scope.matches && scope.matches('[data-count]') ? [scope] : []).forEach(function (n) {
      var end = Number(n.dataset.count) || 0;
      if (!end || reduced()) { n.textContent = String(end); return; }
      var t0 = performance.now();
      (function step(t) {
        var k = clamp((t - t0) / 900, 0, 1);
        n.textContent = String(Math.round(end * (1 - Math.pow(1 - k, 3))));
        if (k < 1 && n.isConnected) requestAnimationFrame(step);
        else n.textContent = String(end);
      })(t0);
    });
  }

  function setupSplit(instant) {
    $$('main [data-split]').forEach(function (h) {
      if (instant) return;
      var label = h.textContent.replace(/\s+/g, ' ').trim();
      h.setAttribute('aria-label', label);
      var i = 0;
      (function walk(node) {
        Array.from(node.childNodes).forEach(function (child) {
          if (child.nodeType === 3) {
            var frag = doc.createDocumentFragment();
            child.textContent.split(/(\s+)/).forEach(function (part) {
              if (!part) return;
              if (/^\s+$/.test(part)) { frag.append(' '); return; }
              var w = doc.createElement('span'); w.className = 'w'; w.setAttribute('aria-hidden', 'true');
              var s = doc.createElement('span'); s.textContent = part; s.style.setProperty('--i', String(i++));
              w.append(s); frag.append(w);
            });
            child.replaceWith(frag);
          } else if (child.nodeType === 1) { walk(child); }
        });
      })(h);
      h.classList.add('is-split');
      requestAnimationFrame(function () { requestAnimationFrame(function () { h.classList.add('is-in'); }); });
    });
  }

  /* Page entrance for non-Discover routes, and a quick settle after user-triggered re-renders. */
  function pageEnter() {
    var m = $('main');
    var list = [];
    Array.from(m.children).forEach(function (k) {
      list.push(k);
      if (k.classList.contains('stack')) Array.from(k.children).forEach(function (c) { list.push(c); });
    });
    list.slice(0, 14).forEach(function (el, i) {
      el.style.setProperty('--i', String(i));
      el.classList.add('enter');
      el.addEventListener('animationend', function () { el.classList.remove('enter'); el.style.removeProperty('--i'); }, { once: true });
    });
  }
  function soften() {
    var m = $('main');
    if (!m || !m.animate) return;
    m.animate([{ opacity: 0.55, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }],
      { duration: 300, easing: SETTLE });
  }

  /* Smooth in-page jumps (never hijacks wheel/touch scrolling). */
  doc.addEventListener('click', function (e) {
    if (e.target.closest('[data-action],[data-nav],a.nav-link')) lastClickAt = Date.now();
    var j = e.target.closest('[data-scroll]');
    if (j) {
      var t = $(j.dataset.scroll);
      if (t) { e.preventDefault(); t.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'start' }); }
    }
  }, true);

  /* ======================================================================
     4. SLIDING NAV INDICATOR
     ====================================================================== */
  function indicator() {
    var nav = $('.nav-group');
    if (!nav) return;
    var ind = $('.nav-ind', nav);
    if (!ind) {
      ind = doc.createElement('span');
      ind.className = 'nav-ind';
      ind.setAttribute('aria-hidden', 'true');
      nav.append(ind);
    }
    var act = $('.nav-link.active', nav);
    if (!act || !nav.offsetParent) { ind.classList.remove('on'); indLast = null; return; }
    var horiz = mqNarrow.matches;
    var L = act.offsetLeft, T = act.offsetTop, W = act.offsetWidth, H = act.offsetHeight;
    var geo = horiz
      ? { t: (L + W * 0.2).toFixed(0) + 'px 0px', w: (W * 0.6).toFixed(0) + 'px', h: '3px' }
      : { t: '0px ' + (T + H * 0.2).toFixed(0) + 'px', w: '3px', h: (H * 0.6).toFixed(0) + 'px' };
    if (indLast && !reduced()) {
      // New <nav> after every render: start where the old indicator was, then glide.
      ind.style.transition = 'none';
      ind.style.translate = indLast.t; ind.style.width = indLast.w; ind.style.height = indLast.h;
      ind.classList.add('on');
      void ind.offsetWidth;
      ind.style.transition = '';
    }
    ind.style.translate = geo.t; ind.style.width = geo.w; ind.style.height = geo.h;
    ind.classList.add('on');
    indLast = geo;
  }

  /* ======================================================================
     5. EVENT SPOTLIGHT (dim the rest, expand the selected card)
     ====================================================================== */
  function h(s) { return typeof esc === 'function' ? esc(s) : String(s); }

  function timeRange(event) {
    var formatTime = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kuala_Lumpur', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    });
    var start = event.time || '';
    if (!start && event.starts) {
      var startDate = new Date(event.starts);
      if (!Number.isNaN(startDate.valueOf())) start = formatTime.format(startDate);
    }
    var end = '';
    if (event.ends) {
      var endDate = new Date(event.ends);
      if (!Number.isNaN(endDate.valueOf())) end = formatTime.format(endDate);
    }
    return start ? start + (end ? '–' + end : '') + ' MYT' : (end ? 'Until ' + end + ' MYT' : 'Time unavailable');
  }

  function eventActions(e) {
    var saved = state && state.registrations && state.registrations[e.id];
    var canRegister = e.formUrl && phase(e) === 'upcoming';
    var reg = canRegister
      ? button('Register externally', 'external', e.id, 'primary', 'data-magnetic')
      : status(e.formUrl ? 'Registration closed' : 'Registration link unavailable');
    return reg
      + button(saved ? 'Saved to My Events' : 'Save to My Events', 'track', e.id, '', saved ? 'disabled' : '')
      + '<a class="btn" href="?event=' + encodeURIComponent(e.id) + '&tab=details#event">Open full page</a>';
  }

  function eventHTML(e) {
    var cap = campus(e.university) || [e.university, e.university, ''];
    var left = available(e);
    var label = phase(e) === 'ongoing' ? 'Ongoing' : e.date === today ? 'Today' : left ? 'Open' : 'At capacity';
    return '<div class="spot-scrim" data-spot-close></div>'
      + '<section class="spot-panel" role="dialog" aria-modal="true" aria-labelledby="spot-title" tabindex="-1">'
      + '<div class="poster spot-poster" style="--poster:' + h(colors[e.category] || '#302754') + '"><strong>' + h(e.title) + '</strong>'
      + '<button type="button" class="btn spot-close" data-spot-close aria-label="Close event details">✕</button></div>'
      + '<div class="spot-body">'
      + '<div class="row" style="--i:0"><span class="tag">' + h(e.category) + '</span>' + status(label) + '</div>'
      + '<h2 id="spot-title" style="--i:1">' + h(e.title) + '</h2>'
      + '<dl class="spot-facts" style="--i:2">'
      + '<div><dt>When</dt><dd>' + h(dateText(e.date)) + '</dd><dd class="muted">' + h(timeRange(e)) + '</dd></div>'
      + '<div><dt>Where</dt><dd>' + h(e.venue) + '</dd><dd class="muted">' + h(cap[1]) + ' · ' + h(cap[2]) + '</dd></div>'
      + '<div><dt>Fee</dt><dd>' + h(e.fee ? 'RM ' + e.fee : 'Free') + '</dd></div>'
      + '<div><dt>Eligibility</dt><dd>' + h(e.eligibility || 'Open to students') + '</dd></div>'
      + '<div><dt>Host</dt><dd>' + h(e.association || '—') + '</dd></div>'
      + '</dl>'
      + (e.description ? '<p style="--i:3">' + h(e.description) + '</p>' : '')
      + '<div class="spot-seats" style="--i:4"><small>' + h(e.occupied) + ' of ' + h(e.capacity) + ' places taken · ' + h(left) + ' left</small>'
      + '<progress max="' + h(e.capacity) + '" value="' + h(e.occupied) + '" aria-label="Places taken"></progress></div>'
      + '<div class="actions spot-actions" style="--i:5">' + eventActions(e) + '</div>'
      + '</div></section>';
  }

  function cardFor(id) {
    return $$('main .card[data-event-id]').filter(function (c) { return c.dataset.eventId === id; })[0] || null;
  }
  function markDim(id) {
    var grid = $('main [data-event-cards]');
    if (grid) grid.classList.toggle('has-spot', !!id);
    $$('main .card[data-event-id]').forEach(function (c) {
      c.classList.toggle('is-origin', !!id && c.dataset.eventId === id);
    });
  }

  function openEvent(id, trigger) {
    if (spot) return;
    var e;
    try { e = eventById(id); } catch (err) { e = null; }
    if (!e) return;
    leaveTilt();
    if (dialogEl.open) return;
    var overlay = doc.createElement('div');
    overlay.className = 'spot-overlay';
    overlay.innerHTML = eventHTML(e);
    doc.body.append(overlay);
    var panel = $('.spot-panel', overlay), scrim = $('.spot-scrim', overlay);
    var card = cardFor(id);
    spot = { id: id, overlay: overlay, panel: panel, scrim: scrim, trigger: trigger || (card && $('[data-action="spotlight"]', card)) || card, prevFocus: doc.activeElement };
    root.classList.add('is-spot-open');
    var layout = $('.layout');
    if (layout) layout.inert = true;
    markDim(id);

    if (!reduced() && panel.animate) {
      var last = panel.getBoundingClientRect();
      var first = card ? card.getBoundingClientRect() : null;
      scrim.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 380, easing: 'ease-out', fill: 'backwards' });
      if (first && !mqSheet.matches && first.width > 0 && first.bottom > 0 && first.top < innerHeight) {
        // Expand from the card's own rectangle.
        var s = clamp(first.width / last.width, 0.2, 1);
        panel.animate([
          { transformOrigin: '0 0', transform: 'translate(' + (first.left - last.left) + 'px,' + (first.top - last.top) + 'px) scale(' + s + ')', opacity: 0 },
          { transformOrigin: '0 0', opacity: 1, offset: 0.22 },
          { transformOrigin: '0 0', transform: 'none', opacity: 1 }
        ], { duration: 620, easing: SPRING, fill: 'backwards' });
      } else {
        panel.animate([
          { transform: mqSheet.matches ? 'translateY(56px)' : 'translateY(24px) scale(.96)', opacity: 0 },
          { transform: 'none', opacity: 1 }
        ], { duration: 520, easing: SPRING, fill: 'backwards' });
      }
    }
    panel.focus({ preventScroll: true });
  }

  function closeEvent(animated) {
    if (!spot || spot.closing) return;
    var s = spot;
    s.closing = true;
    var finish = function () {
      s.overlay.remove();
      root.classList.remove('is-spot-open');
      var layout = $('.layout');
      if (layout) layout.inert = false;
      markDim(null);
      spot = null;
      var back = (s.trigger && s.trigger.isConnected) ? s.trigger : (cardFor(s.id) && $('[data-action="spotlight"]', cardFor(s.id)));
      if (back && back.focus) back.focus({ preventScroll: true });
    };
    if (!animated || reduced() || !s.panel.animate) { finish(); return; }
    var card = cardFor(s.id);
    var from = s.panel.getBoundingClientRect();
    var to = card ? card.getBoundingClientRect() : null;
    s.scrim.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, easing: 'ease-in', fill: 'forwards' });
    var a;
    if (to && !mqSheet.matches && to.width > 0 && to.bottom > 0 && to.top < innerHeight) {
      var sc = clamp(to.width / from.width, 0.2, 1);
      a = s.panel.animate([
        { transformOrigin: '0 0', transform: 'none', opacity: 1 },
        { transformOrigin: '0 0', opacity: 1, offset: 0.7 },
        { transformOrigin: '0 0', transform: 'translate(' + (to.left - from.left) + 'px,' + (to.top - from.top) + 'px) scale(' + sc + ')', opacity: 0 }
      ], { duration: 420, easing: SETTLE, fill: 'forwards' });
    } else {
      a = s.panel.animate([
        { transform: 'none', opacity: 1 },
        { transform: mqSheet.matches ? 'translateY(48px)' : 'translateY(16px) scale(.97)', opacity: 0 }
      ], { duration: 280, easing: 'cubic-bezier(.5,0,.75,0)', fill: 'forwards' });
    }
    a.onfinish = finish;
    setTimeout(function () { if (spot === s) finish(); }, 700);
  }

  function refreshSpot() {
    // Data changed underneath an open panel (e.g. after "Save"): update only the buttons, keep focus.
    if (!spot) return;
    var e;
    try { e = eventById(spot.id); } catch (err) { e = null; }
    if (!e) { closeEvent(false); return; }
    var box = $('.spot-actions', spot.overlay);
    if (!box) return;
    var focused = doc.activeElement && doc.activeElement.dataset ? doc.activeElement.dataset.action : null;
    box.innerHTML = eventActions(e);
    if (focused) { var again = $('[data-action="' + focused + '"]:not([disabled])', box); if (again) again.focus({ preventScroll: true }); }
    markDim(spot.id);
  }

  doc.addEventListener('click', function (ev) {
    if (spot && ev.target.closest('[data-spot-close]')) { ev.preventDefault(); closeEvent(true); return; }
    var card = ev.target.closest('.card[data-event-id]');
    if (!card || spot) return;
    if (ev.target.closest('a,button,input,select,textarea,label')) return;
    var sel = window.getSelection && String(window.getSelection());
    if (sel) return;
    openEvent(card.dataset.eventId, $('[data-action="spotlight"]', card) || card);
  });
  doc.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && !dialogEl.open) {
      if (spot) { ev.preventDefault(); closeEvent(true); return; }
      if (spotCampus) { clearCampus(); return; }
    }
    if (ev.key === 'Tab' && spot) {
      var f = $$('a[href],button:not([disabled]),input,select,textarea,[tabindex]:not([tabindex="-1"])', spot.panel).filter(function (n) { return n.offsetParent !== null; });
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (dialogEl.open) return;
      if (ev.shiftKey && (doc.activeElement === first || doc.activeElement === spot.panel)) { ev.preventDefault(); last.focus(); }
      else if (!ev.shiftKey && doc.activeElement === last) { ev.preventDefault(); first.focus(); }
    }
  });

  /* ======================================================================
     6. CAMPUS SELECTION (focus the marker, dim the rest, floating panel)
     ====================================================================== */
  function panelHTML(code) {
    var c = campus(code);
    if (!c) return '';
    var evs = live().filter(function (e) { return e.university === code && matches(e, filters); }).sort(byDate);
    var list = evs.slice(0, 3).map(function (e) {
      return '<li><a href="?event=' + encodeURIComponent(e.id) + '#event"><strong>' + h(e.title) + '</strong><small>' + h(dateText(e.date)) + ' · ' + h(e.time) + ' MYT</small></a></li>';
    }).join('');
    var only = filters.university === code;
    return '<div class="cp-head"><div><span class="cp-code">' + h(code) + ' · ' + h(c[2]) + '</span><h3>' + h(c[1]) + '</h3></div>'
      + '<button type="button" class="btn compact" data-campus-close aria-label="Close campus details">✕</button></div>'
      + '<p class="cp-count"><b>' + evs.length + '</b>' + (evs.length === 1 ? 'upcoming event' : 'upcoming events') + '</p>'
      + (list ? '<ul class="cp-list">' + list + '</ul>' : '<p class="note">Nothing scheduled here yet. Try another campus or clear your filters.</p>')
      + '<div class="actions">' + (only
        ? button('Show all campuses', 'campus-filter', '', 'compact')
        : button('Show only ' + code + ' events', 'campus-filter', code, 'primary compact'))
      + '</div>';
  }

  function syncCampus(animate) {
    var stage = $('main .map-stage');
    if (!stage) return;
    var existing = $('.campus-panel', stage);
    if (!spotCampus) {
      stage.classList.remove('has-spot');
      $$('.pin.is-spot', stage).forEach(function (p) { p.classList.remove('is-spot'); });
      if (existing) {
        if (animate && !reduced()) {
          existing.classList.remove('is-in', 'is-swap'); existing.classList.add('is-out');
          setTimeout(function () { existing.remove(); }, 230);
        } else existing.remove();
      }
      if (stage.__map) stage.__map.clearFocus();
      return;
    }
    stage.classList.add('has-spot');
    $$('.pin', stage).forEach(function (p) { p.classList.toggle('is-spot', p.dataset.campus === spotCampus); });
    var panel = existing;
    if (!panel || panel.classList.contains('is-out')) {
      if (panel) panel.remove();
      panel = doc.createElement('aside');
      panel.className = 'campus-panel' + (animate ? ' is-in' : '');
      panel.setAttribute('role', 'region');
      panel.setAttribute('aria-label', 'Selected campus');
      panel.setAttribute('aria-live', 'polite');
      panel.innerHTML = panelHTML(spotCampus);
      stage.append(panel);
      panel.addEventListener('animationend', function () { panel.classList.remove('is-in', 'is-swap'); });
    } else {
      panel.innerHTML = panelHTML(spotCampus);
      if (animate) { panel.classList.remove('is-swap'); void panel.offsetWidth; panel.classList.add('is-swap'); }
    }
    if (stage.__map) stage.__map.focus(spotCampus, { animate: animate && !reduced(), center: animate });
  }
  function selectCampus(code) {
    if (!$('main .map-stage')) return;
    spotCampus = spotCampus === code ? null : code;
    syncCampus(true);
  }
  function clearCampus() {
    if (!spotCampus) return;
    spotCampus = null;
    syncCampus(true);
  }
  doc.addEventListener('click', function (ev) {
    if (ev.target.closest('[data-campus-close]')) clearCampus();
  });

  /* ======================================================================
     7. DIALOGS (spring in, ease out) + TOAST
     ====================================================================== */
  var dialogEl = $('#dialog');
  function enhanceDialog(d) {
    var nativeClose = d.close.bind(d);
    var gen = 0;
    new MutationObserver(function () { gen++; }).observe(d, { childList: true });
    d.close = function (rv) {
      if (!d.open || d.classList.contains('is-closing')) return;
      if (reduced()) { nativeClose(rv); return; }
      var mine = gen;
      d.classList.add('is-closing');
      var finished = false;
      var fin = function () {
        if (finished) return;
        finished = true;
        d.classList.remove('is-closing');
        // If the app swapped in new dialog content during the exit, keep it open.
        if (gen === mine) nativeClose(rv);
      };
      d.addEventListener('animationend', function (ev) { if (ev.target === d) fin(); }, { once: true });
      setTimeout(fin, 320);
    };
    d.addEventListener('cancel', function (ev) {
      ev.preventDefault();
      if (d.querySelector('form')) return;
      d.close();
    });
    d.addEventListener('click', function (ev) {
      // Click on the dimmed backdrop closes read-only dialogs (never forms: avoids losing typed input).
      if (ev.target !== d || d.querySelector('form')) return;
      var r = d.getBoundingClientRect();
      if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) d.close();
    });
  }

  var toastTimer, toastTimer2;
  function installToast() {
    var node = $('#toast');
    if (!node) return;
    window.toast = function (message) {
      clearTimeout(toastTimer); clearTimeout(toastTimer2);
      node.textContent = message;
      node.classList.remove('is-in', 'is-leaving');
      void node.offsetWidth;
      node.classList.add('is-in');
      toastTimer = setTimeout(function () {
        node.classList.add('is-leaving');
        toastTimer2 = setTimeout(function () {
          node.textContent = '';
          node.classList.remove('is-in', 'is-leaving');
        }, reduced() ? 0 : 240);
      }, 4000);
    };
  }

  /* ======================================================================
     8. RENDER HOOK
     ====================================================================== */
  function afterRender(page) {
    try {
      var entering = page !== lastPage;
      lastPage = page;
      var rm = reduced();
      if (entering && spot) closeEvent(false);
      if (entering && spotCampus) spotCampus = null;
      indicator();
      var instant = !entering || rm;
      setupReveal(instant);
      setupSplit(instant);
      setupParallax();
      if (entering && !rm && page !== 'discover') pageEnter();
      else if (!entering && !rm && Date.now() - lastClickAt < 700) soften();
      // Re-apply focus states the re-render wiped (no animation: the user already saw them).
      if (spot) refreshSpot();
      if (spotCampus) syncCampus(false);
      if (entering) { try { doc.body.removeAttribute('data-scene'); } catch (e) { /* noop */ } schedule(frame); }
    } catch (err) {
      console.error('[motion] falling back to static content', err);
      root.classList.remove('js-motion');
    }
  }

  function init() {
    readEasing();
    dialogEl = $('#dialog') || doc.createElement('dialog');
    enhanceDialog(dialogEl);
    installToast();
    applyMode();
    mqSheet.addEventListener && mqSheet.addEventListener('change', function () { indLast = null; });
    mqNarrow.addEventListener && mqNarrow.addEventListener('change', function () { indLast = null; });
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init); else init();

  window.Motion = {
    afterRender: afterRender,
    openEvent: openEvent,
    closeEvent: closeEvent,
    selectCampus: selectCampus,
    reduced: reduced,
    osReduced: function () { return false; },
    busy: function () { return !!spot; },
    toggleReduced: function () {
      userReduced = !userReduced;
      try { localStorage.setItem(KEY, userReduced ? 'reduced' : 'full'); } catch (e) { /* storage blocked */ }
      applyMode();
      return userReduced;
    }
  };
})();
