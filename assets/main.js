/* ziyun/notes — UI layer: theme, nav, cursor, transitions, kinetic type */
(function () {
  'use strict';

  var root = document.documentElement;
  var reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var fine = window.matchMedia && matchMedia('(hover:hover) and (pointer:fine)').matches;
  var qs = function (s, r) { return (r || document).querySelector(s); };
  var qsa = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  /* ---------- ready gate (loader / transition) ---------- */
  var resolveReady;
  window.ZiyunReady = new Promise(function (res) { resolveReady = res; });

  /* ---------- theme ---------- */
  function applyTheme(theme) {
    root.setAttribute('data-theme', theme);
    try { localStorage.setItem('ziyun-morandi-theme', theme); } catch (e) {}
    var meta = qs('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#222625' : '#ece8e1');
  }
  var toggle = qs('.theme-toggle');
  if (toggle) toggle.addEventListener('click', function () {
    applyTheme(root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
  });
  applyTheme(root.getAttribute('data-theme') || 'light');

  /* ---------- mobile nav ---------- */
  var menuBtn = qs('.menu-btn');
  var nav = qs('.nav');
  function setMenu(open) {
    nav.classList.toggle('open', open);
    root.classList.toggle('menu-open', open);
    menuBtn.setAttribute('aria-expanded', String(open));
  }
  if (menuBtn && nav) menuBtn.addEventListener('click', function () { setMenu(!nav.classList.contains('open')); });

  /* ---------- header + meter + progress ---------- */
  var header = qs('.site-header');
  var bar = qs('.progress');
  var meter = qs('[data-meter]');
  var lastY = window.scrollY;
  var scrollVel = 0;
  function onScroll() {
    var y = window.scrollY;
    var doc = document.documentElement;
    var total = doc.scrollHeight - doc.clientHeight;
    var pct = total > 0 ? Math.min(100, Math.max(0, (y / total) * 100)) : 0;
    if (bar) bar.style.width = pct + '%';
    if (meter) { meter.textContent = String(Math.round(pct)).padStart(3, '0'); meter.parentNode.classList.toggle('off', pct > 94); }
    if (header) {
      header.classList.toggle('scrolled', y > 24);
      var down = y > lastY + 4, up = y < lastY - 4;
      if (y > 400 && down && !root.classList.contains('menu-open')) header.classList.add('hidden');
      else if (up || y < 400) header.classList.remove('hidden');
    }
    scrollVel += (y - lastY);
    lastY = y;
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  onScroll();

  /* ---------- clock ---------- */
  var clock = qs('[data-clock]');
  function tick() {
    if (!clock) return;
    var d = new Date();
    var off = -d.getTimezoneOffset() / 60;
    var z = 'UTC' + (off >= 0 ? '+' : '−') + Math.abs(off);
    clock.textContent = d.toTimeString().slice(0, 8) + ' ' + z;
  }
  tick(); setInterval(tick, 1000);

  /* ---------- text scramble ---------- */
  var GLYPHS = '01▮▯░▒▓/\\<>+*#=_{}[]';
  function scramble(el, delay) {
    if (reduced) return;
    var original = el.getAttribute('data-text-final') || el.textContent;
    el.setAttribute('data-text-final', original);
    var chars = original.split('');
    var start = performance.now() + (delay || 0);
    var dur = 900;
    function step(now) {
      var t = now - start;
      if (t < 0) return requestAnimationFrame(step);
      var out = '';
      for (var i = 0; i < chars.length; i++) {
        var reveal = (i / chars.length) * dur * 0.7 + 120;
        if (/\s/.test(chars[i]) || t > reveal + 260) out += chars[i];
        else out += GLYPHS[(Math.random() * GLYPHS.length) | 0];
      }
      el.textContent = out;
      if (t < dur + 400) requestAnimationFrame(step); else el.textContent = original;
    }
    requestAnimationFrame(step);
  }

  /* ---------- split text into animatable units ---------- */
  var CJK = /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/;
  function splitNode(node, state) {
    if (node.nodeType === 3) {
      var txt = node.nodeValue, frag = document.createDocumentFragment();
      var re = /([A-Za-z0-9#_@.\-+'’]+)|(\s+)|([\s\S])/g, m;
      while ((m = re.exec(txt))) {
        if (m[2]) { frag.appendChild(document.createTextNode(m[2])); continue; }
        var span = document.createElement('span');
        span.className = 'ch';
        var inner = document.createElement('i');
        inner.textContent = m[0];
        inner.style.setProperty('--i', state.i++);
        span.appendChild(inner);
        frag.appendChild(span);
      }
      node.parentNode.replaceChild(frag, node);
    } else if (node.nodeType === 1 && !node.classList.contains('ch')) {
      Array.prototype.slice.call(node.childNodes).forEach(function (n) { splitNode(n, state); });
    }
  }
  function splitAll(scope) {
    qsa('[data-split]:not([data-split-done])', scope).forEach(function (el) {
      el.setAttribute('data-split-done', '1');
      el.setAttribute('aria-label', el.textContent.trim());
      var state = { i: 0 };
      Array.prototype.slice.call(el.childNodes).forEach(function (n) { splitNode(n, state); });
      qsa('.ch', el).forEach(function (c) { c.setAttribute('aria-hidden', 'true'); });
    });
  }

  /* ---------- scroll-lit words ---------- */
  var lit = [];
  function initScrollWords(scope) {
    qsa('[data-scrollwords]:not([data-sw-done])', scope).forEach(function (el) {
      el.setAttribute('data-sw-done', '1');
      var words = [];
      function walk(node, hl) {
        if (node.nodeType === 3) {
          var frag = document.createDocumentFragment();
          var re = /([A-Za-z0-9#_@.\-+']+)|(\s+)|([\s\S])/g, m;
          while ((m = re.exec(node.nodeValue))) {
            if (m[2]) { frag.appendChild(document.createTextNode(m[2])); continue; }
            var s = document.createElement('span');
            s.className = 'sw' + (hl || m[0].charAt(0) === '#' ? ' hl' : '');
            s.textContent = m[0];
            words.push(s);
            frag.appendChild(s);
          }
          node.parentNode.replaceChild(frag, node);
        } else if (node.nodeType === 1) {
          var h = hl || node.tagName === 'EM' || node.tagName === 'MARK';
          Array.prototype.slice.call(node.childNodes).forEach(function (n) { walk(n, h); });
        }
      }
      Array.prototype.slice.call(el.childNodes).forEach(function (n) { walk(n, false); });
      lit.push({ el: el, words: words });
    });
  }
  function updateLit() {
    var vh = window.innerHeight;
    lit.forEach(function (item) {
      var r = item.el.getBoundingClientRect();
      var p = (vh * 0.86 - r.top) / (r.height + vh * 0.3);
      p = Math.max(0, Math.min(1, p));
      var n = Math.round(p * item.words.length);
      for (var i = 0; i < item.words.length; i++) {
        var on = i < n || reduced;
        if (item.words[i].classList.contains('on') !== on) item.words[i].classList.toggle('on', on);
      }
    });
  }

  /* ---------- reveal ---------- */
  var io = null;
  function bindReveal(scope) {
    var items = qsa('.reveal:not(.in), [data-split]:not(.in), [data-scramble]:not([data-sc-bound])', scope);
    if (!items.length) return;
    if (!('IntersectionObserver' in window)) {
      items.forEach(function (el) { el.classList.add('in'); });
      return;
    }
    if (!io) {
      io = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          var el = entry.target;
          el.classList.add('in');
          if (el.hasAttribute('data-scramble')) scramble(el, 0);
          if (el.hasAttribute('data-countup-run')) runCount(el);
          io.unobserve(el);
        });
      }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
    }
    items.forEach(function (el) {
      if (el.hasAttribute('data-scramble')) el.setAttribute('data-sc-bound', '1');
      io.observe(el);
    });
  }

  /* ---------- count up ---------- */
  function runCount(el) {
    var to = Number(el.getAttribute('data-value') || 0);
    if (reduced || !to) { el.textContent = String(to); return; }
    var start = performance.now(), dur = 1700;
    function step(now) {
      var k = Math.min(1, (now - start) / dur);
      var e = k === 1 ? 1 : 1 - Math.pow(2, -10 * k);
      el.textContent = String(Math.round(to * e));
      if (k < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }
  function countUp(el, value) {
    el.setAttribute('data-value', String(value));
    if (!('IntersectionObserver' in window)) { el.textContent = String(value); return; }
    el.setAttribute('data-countup-run', '1');
    if (el.classList.contains('in-view')) return runCount(el);
    var o = new IntersectionObserver(function (entries) {
      if (entries[0].isIntersecting) { o.disconnect(); el.classList.add('in-view'); runCount(el); }
    }, { threshold: 0.3 });
    o.observe(el);
  }

  /* ---------- marquee ---------- */
  var marquees = [];
  function buildMarquee(row, words) {
    var track = document.createElement('div');
    track.className = 'marquee-track';
    track.innerHTML = words.map(function (w, i) {
      return '<span class="marquee-item' + (i % 2 ? ' o' : '') + '">' + w.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</span>';
    }).join('');
    row.innerHTML = '';
    row.appendChild(track);
    var unit = track.offsetWidth || 1;
    var need = Math.ceil((window.innerWidth + unit * 2) / unit) + 1;
    for (var i = 0; i < need; i++) row.appendChild(track.cloneNode(true));
    var existing = marquees.filter(function (m) { return m.row === row; })[0];
    if (existing) { existing.unit = unit; existing.x = -unit; return; }
    marquees.push({ row: row, dir: Number(row.getAttribute('data-dir') || -1), x: -unit, unit: unit });
  }
  function marqueeWords(row) {
    var first = row.querySelector('.marquee-track');
    return qsa('.marquee-item', first || row).map(function (n) { return n.textContent; });
  }
  function initMarquee(custom) {
    qsa('.marquee-row').forEach(function (row, i) {
      var words = custom && custom.length ? custom.slice(i % 2 ? Math.floor(custom.length / 2) : 0).concat(custom.slice(0, i % 2 ? Math.floor(custom.length / 2) : 0)) : marqueeWords(row);
      buildMarquee(row, words);
    });
  }
  var rzTimer;
  window.addEventListener('resize', function () {
    clearTimeout(rzTimer);
    rzTimer = setTimeout(function () { marquees.forEach(function (m) { buildMarquee(m.row, marqueeWords(m.row)); }); }, 200);
  });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () {
    marquees.forEach(function (m) { buildMarquee(m.row, marqueeWords(m.row)); });
  });

  /* ---------- floating peek card ---------- */
  var peek = null, peekPos = { x: 0, y: 0, tx: 0, ty: 0 }, peekOn = false;
  function ensurePeek() {
    if (peek) return peek;
    peek = document.createElement('div');
    peek.className = 'peek';
    peek.setAttribute('aria-hidden', 'true');
    document.body.appendChild(peek);
    return peek;
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function bindPeek() {
    if (!fine || reduced) return;
    document.addEventListener('pointerover', function (e) {
      var row = e.target.closest && e.target.closest('[data-peek-title]');
      if (!row) return;
      var p = ensurePeek();
      p.innerHTML = '<div class="peek-tags">' + esc(row.getAttribute('data-peek-tags') || '') + '</div>' +
        '<h4>' + esc(row.getAttribute('data-peek-title')) + '</h4>' +
        '<p>' + esc(row.getAttribute('data-peek-desc') || '') + '</p>' +
        '<div class="peek-meta">' + esc(row.getAttribute('data-peek-meta') || '') + '</div>';
      peekPos.x = peekPos.tx; peekPos.y = peekPos.ty;
      peekOn = true; p.classList.add('on');
    });
    document.addEventListener('pointerout', function (e) {
      var row = e.target.closest && e.target.closest('[data-peek-title]');
      if (!row) return;
      if (e.relatedTarget && row.contains(e.relatedTarget)) return;
      peekOn = false;
      if (peek) peek.classList.remove('on');
    });
  }

  /* ---------- cursor ---------- */
  var cur = { x: -100, y: -100, rx: -100, ry: -100 };
  var dot, ring, ringLabel, cursorEl;
  function initCursor() {
    if (!fine || reduced) return;
    root.classList.add('has-cursor');
    cursorEl = qs('.cursor');
    if (!cursorEl) return;
    dot = qs('.cursor-dot'); ring = qs('.cursor-ring'); ringLabel = qs('.cursor-ring span');
    document.addEventListener('pointermove', function (e) {
      cur.x = e.clientX; cur.y = e.clientY;
      peekPos.tx = e.clientX; peekPos.ty = e.clientY;
      cursorEl.classList.remove('hide');
    }, { passive: true });
    document.documentElement.addEventListener('mouseleave', function () { cursorEl.classList.add('hide'); });
    document.addEventListener('pointerover', function (e) {
      var t = e.target.closest ? e.target.closest('[data-cursor],a,button,input,.chip') : null;
      ring.classList.remove('is-link', 'has-label');
      if (!t) return;
      var label = t.getAttribute && t.getAttribute('data-cursor');
      if (label) { ringLabel.textContent = label; ring.classList.add('has-label'); }
      else ring.classList.add('is-link');
    });
  }

  /* ---------- magnetic ---------- */
  function bindMagnetic() {
    if (!fine || reduced) return;
    qsa('[data-magnetic]').forEach(function (el) {
      el.addEventListener('pointermove', function (e) {
        var r = el.getBoundingClientRect();
        var x = (e.clientX - (r.left + r.width / 2)) * 0.28;
        var y = (e.clientY - (r.top + r.height / 2)) * 0.28;
        el.style.transform = 'translate(' + x + 'px,' + y + 'px)';
      });
      el.addEventListener('pointerleave', function () { el.style.transform = ''; });
    });
  }

  /* ---------- master loop ---------- */
  var skew = 0;
  function raf() {
    if (dot) {
      cur.rx += (cur.x - cur.rx) * 0.18;
      cur.ry += (cur.y - cur.ry) * 0.18;
      dot.style.transform = 'translate3d(' + cur.x + 'px,' + cur.y + 'px,0)';
      ring.style.transform = 'translate3d(' + cur.rx + 'px,' + cur.ry + 'px,0)';
    }
    if (peek && (peekOn || peek.classList.contains('on'))) {
      peekPos.x += (peekPos.tx - peekPos.x) * 0.16;
      peekPos.y += (peekPos.ty - peekPos.y) * 0.16;
      var w = peek.offsetWidth, h = peek.offsetHeight;
      var x = peekPos.x + 28, y = peekPos.y + 22;
      if (x + w > window.innerWidth - 12) x = peekPos.x - w - 28;
      if (y + h > window.innerHeight - 12) y = peekPos.y - h - 22;
      var tilt = (peekPos.tx - peekPos.x) * 0.05;
      peek.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0) rotate(' + Math.max(-4, Math.min(4, tilt - 1.5)) + 'deg)';
    }
    var v = scrollVel; scrollVel = 0;
    skew += (Math.max(-18, Math.min(18, v)) - skew) * 0.12;
    if (!reduced) {
      for (var i = 0; i < marquees.length; i++) {
        var m = marquees[i];
        m.x += m.dir * (0.7 + Math.abs(skew) * 0.55);
        if (m.x <= -m.unit * 2) m.x += m.unit;
        if (m.x >= 0) m.x -= m.unit;
        m.row.style.transform = 'translate3d(' + m.x + 'px,0,0) skewX(' + (-skew * 0.35) + 'deg)';
      }
    }
    updateLit();
    requestAnimationFrame(raf);
  }

  /* ---------- copy code ---------- */
  function addCopyButtons(scope) {
    qsa('.prose pre:not([data-copy-ready])', scope).forEach(function (pre) {
      pre.setAttribute('data-copy-ready', '1');
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'copy-code';
      btn.textContent = '复制';
      btn.addEventListener('click', function () {
        var code = pre.querySelector('code');
        if (!code) return;
        var text = code.innerText;
        var done = function () {
          btn.textContent = '已复制';
          setTimeout(function () { btn.textContent = '复制'; }, 1600);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(done).catch(function () {});
        } else {
          var ta = document.createElement('textarea');
          ta.value = text;
          document.body.appendChild(ta);
          ta.select();
          try { document.execCommand('copy'); done(); } catch (e) {}
          document.body.removeChild(ta);
        }
      });
      pre.appendChild(btn);
    });
  }

  /* ---------- toc scrollspy ---------- */
  var spyObserver = null;
  function bindToc(container) {
    var scope = container || document;
    var tocLinks = qsa('.toc a[href^="#"]', document);
    if (!tocLinks.length || !('IntersectionObserver' in window)) return;
    if (spyObserver) spyObserver.disconnect();
    var map = {};
    tocLinks.forEach(function (link) {
      var id = decodeURIComponent(link.getAttribute('href').slice(1));
      if (document.getElementById(id)) map[id] = link;
    });
    spyObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        tocLinks.forEach(function (l) { l.classList.remove('current'); });
        var active = map[entry.target.id];
        if (active) active.classList.add('current');
      });
    }, { rootMargin: '-20% 0px -70% 0px' });
    Object.keys(map).forEach(function (id) { spyObserver.observe(document.getElementById(id)); });
  }

  /* ---------- page transitions ---------- */
  var curtain = qs('.curtain');
  function bindTransitions() {
    document.addEventListener('click', function (e) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      var a = e.target.closest && e.target.closest('a[href]');
      if (!a || !curtain || a.hasAttribute('data-no-transition')) return;
      var href = a.getAttribute('href');
      if (!href || href.charAt(0) === '#' || a.target === '_blank' || a.hasAttribute('download')) return;
      var url;
      try { url = new URL(a.href, location.href); } catch (err) { return; }
      if (url.origin !== location.origin) return;
      if (url.pathname === location.pathname && url.search === location.search) return;
      e.preventDefault();
      var label = a.getAttribute('data-title') || (a.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 18);
      var b = qs('.curtain b'); if (b) b.textContent = '→';
      var s = qs('.curtain span'); if (s) s.textContent = label;
      curtain.classList.remove('reveal-out');
      curtain.classList.add('leave');
      try { sessionStorage.setItem('ziyun-nav', '1'); } catch (err) {}
      setTimeout(function () { location.href = url.href; }, reduced ? 0 : 640);
    });
    window.addEventListener('pageshow', function (e) {
      if (e.persisted && curtain) curtain.classList.remove('leave');
    });
  }

  /* ---------- motto subtle parallax ---------- */
  function bindMottoParallax() {
    var stage = qs('.motto-stage');
    if (!stage || !fine || reduced) return;
    window.addEventListener('pointermove', function (e) {
      var nx = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      var ny = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
      stage.style.setProperty('--px', nx.toFixed(3));
      stage.style.setProperty('--py', ny.toFixed(3));
    }, { passive: true });
  }
  function enterPage() {
    if (root.classList.contains('enter') && curtain) {
      requestAnimationFrame(function () {
        requestAnimationFrame(function () {
          curtain.classList.add('reveal-out');
          root.classList.remove('enter');
          setTimeout(function () { curtain.style.transition = 'none'; curtain.classList.remove('reveal-out'); void curtain.offsetWidth; curtain.style.transition = ''; }, 900);
          resolveReady();
        });
      });
    }
  }

  /* ---------- boot loader (first home visit per session) ---------- */
  function runLoader(done) {
    var loader = qs('.loader');
    if (!loader || !root.classList.contains('booting')) return done();
    var count = qs('.loader-count b', loader), barEl = qs('.loader-bar', loader);
    var lines = qsa('.loader-log span', loader);
    var start = performance.now(), dur = 1500;
    function step(now) {
      var k = Math.min(1, (now - start) / dur);
      var e = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      var n = Math.round(e * 100);
      count.textContent = String(n).padStart(3, '0');
      barEl.style.transform = 'scaleX(' + e + ')';
      lines.forEach(function (l, i) { if (e > (i + 0.6) / (lines.length + 0.6)) l.classList.add('on'); });
      if (k < 1) requestAnimationFrame(step);
      else finish();
    }
    var finished = false;
    function finish() {
      if (finished) return; finished = true;
      try { sessionStorage.setItem('ziyun-booted', '1'); } catch (e) {}
      setTimeout(function () {
        loader.classList.add('done');
        root.classList.remove('booting');
        setTimeout(done, 380);
      }, 240);
    }
    requestAnimationFrame(step);
    setTimeout(finish, 4200);
  }

  /* ---------- mail (de-obfuscated at runtime) ---------- */
  qsa('[data-mail]').forEach(function (a) {
    var addr = a.getAttribute('data-mail').replace(' [at] ', '@').replace(' [dot] ', '.');
    a.setAttribute('href', 'mailto:' + addr);
  });

  /* ---------- public API ---------- */
  function enhance(scope) {
    splitAll(scope);
    addCopyButtons(scope);
    bindToc(scope);
    bindReveal(scope);
    initScrollWords(scope);
    onScroll();
  }
  window.ZiyunUI = { enhance: enhance, bindToc: bindToc, countUp: countUp, scramble: scramble, initMarquee: initMarquee };

  function start() {
    qsa('[data-year]').forEach(function (el) { el.textContent = new Date().getFullYear(); });
    initCursor(); bindMagnetic(); bindPeek(); bindTransitions(); bindMottoParallax();
    initMarquee();
    enhance(document);
    enterPage();
    if (!root.classList.contains('enter')) {
      runLoader(resolveReady);
    }
    requestAnimationFrame(raf);
    // failsafe: never leave the page covered
    setTimeout(function () { resolveReady(); root.classList.remove('enter'); }, 5000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
