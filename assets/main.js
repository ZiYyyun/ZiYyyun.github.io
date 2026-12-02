(function () {
  'use strict';

  var root = document.documentElement;
  var toggle = document.querySelector('.theme-toggle');

  function applyTheme(theme) {
    root.setAttribute('data-theme', theme);
    try { localStorage.setItem('ziyun-theme', theme); } catch (e) {}
  }

  if (toggle) {
    toggle.addEventListener('click', function () {
      applyTheme(root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
    });
  }

  /* ---------- mobile nav ---------- */
  var menuBtn = document.querySelector('.menu-btn');
  var nav = document.querySelector('.nav');

  if (menuBtn && nav) {
    menuBtn.addEventListener('click', function () {
      var open = nav.classList.toggle('open');
      menuBtn.setAttribute('aria-expanded', String(open));
    });
    nav.addEventListener('click', function (e) {
      if (e.target.tagName === 'A') {
        nav.classList.remove('open');
        menuBtn.setAttribute('aria-expanded', 'false');
      }
    });
  }

  /* ---------- header state ---------- */
  var header = document.querySelector('.site-header');

  function syncHeader() {
    if (header) header.classList.toggle('scrolled', window.scrollY > 6);
  }

  syncHeader();
  window.addEventListener('scroll', syncHeader, { passive: true });

  /* ---------- reading progress ---------- */
  var bar = document.querySelector('.progress');

  function updateProgress() {
    if (!bar) return;
    var doc = document.documentElement;
    var total = doc.scrollHeight - doc.clientHeight;
    var pct = total > 0 ? (doc.scrollTop / total) * 100 : 0;
    bar.style.width = Math.min(100, Math.max(0, pct)) + '%';
  }

  if (bar) {
    updateProgress();
    window.addEventListener('scroll', updateProgress, { passive: true });
    window.addEventListener('resize', updateProgress);
  }

  /* ---------- reveal on scroll ---------- */
  function bindReveal(scope) {
    var items = (scope || document).querySelectorAll('.reveal:not(.in)');
    if (!items.length) return;
    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add('in');
            io.unobserve(entry.target);
          }
        });
      }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
      items.forEach(function (el) { io.observe(el); });
    } else {
      items.forEach(function (el) { el.classList.add('in'); });
    }
  }

  /* ---------- copy code ---------- */
  function addCopyButtons(scope) {
    (scope || document).querySelectorAll('.prose pre:not([data-copy-ready])').forEach(function (pre) {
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
    var tocLinks = Array.prototype.slice.call(scope.querySelectorAll('.toc a[href^="#"]'));
    if (!tocLinks.length || !('IntersectionObserver' in window)) return;
    if (spyObserver) spyObserver.disconnect();

    var map = {};
    tocLinks.forEach(function (link) {
      var id = decodeURIComponent(link.getAttribute('href').slice(1));
      var section = document.getElementById(id);
      if (section) map[id] = link;
    });

    spyObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        tocLinks.forEach(function (l) { l.classList.remove('current'); });
        var active = map[entry.target.id];
        if (active) active.classList.add('current');
      });
    }, { rootMargin: '-20% 0px -70% 0px' });

    Object.keys(map).forEach(function (id) {
      spyObserver.observe(document.getElementById(id));
    });
  }

  function enhance(scope) {
    addCopyButtons(scope);
    bindToc(scope);
    bindReveal(scope);
    updateProgress();
  }

  document.querySelectorAll('[data-year]').forEach(function (el) {
    el.textContent = new Date().getFullYear();
  });

  window.ZiyunUI = {
    enhance: enhance,
    bindToc: bindToc,
    updateProgress: updateProgress
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { enhance(document); });
  } else {
    enhance(document);
  }
})();
