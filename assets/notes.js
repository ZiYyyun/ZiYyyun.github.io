(function () {
  'use strict';

  var NOTES_REPO = { owner: 'ZiYyyun', name: 'ZiYyun-ObsidianUnivrse', branch: 'main' };
  var INDEX_URL = 'notes-index.json';
  var RAW_BASE = 'https://raw.githubusercontent.com/' + NOTES_REPO.owner + '/' + NOTES_REPO.name + '/' + NOTES_REPO.branch + '/';
  var CDN_BASE = 'https://cdn.jsdelivr.net/gh/' + NOTES_REPO.owner + '/' + NOTES_REPO.name + '@' + NOTES_REPO.branch + '/';
  var imageExt = /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i;

  var state = {
    index: null,
    indexPromise: null,
    keyword: '',
    tag: '',
    sort: 'newest'
  };

  function qs(selector, root) {
    return (root || document).querySelector(selector);
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function encodePath(path) {
    return String(path).split('/').map(function (segment) {
      return encodeURIComponent(segment);
    }).join('/');
  }

  function rawUrl(path) {
    return RAW_BASE + encodePath(path);
  }

  function cdnUrl(path) {
    return CDN_BASE + encodePath(path);
  }

  function formatDate(value) {
    if (!value) return '日期未知';
    var m = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return String(value);
    return m[1] + ' 年 ' + Number(m[2]) + ' 月 ' + Number(m[3]) + ' 日';
  }

  function plainExcerpt(text, limit) {
    var t = String(text || '').replace(/\s+/g, ' ').trim();
    if (t.length <= limit) return t;
    return t.slice(0, limit) + '…';
  }

  function loadIndex() {
    if (state.index) return Promise.resolve(state.index);
    if (state.indexPromise) return state.indexPromise;
    state.indexPromise = fetch(INDEX_URL, { cache: 'no-cache' })
      .then(function (res) {
        if (!res.ok) throw new Error('笔记索引不存在（HTTP ' + res.status + '）');
        return res.json();
      })
      .then(function (data) {
        if (!data || !Array.isArray(data.notes)) throw new Error('笔记索引格式不正确');
        state.index = data;
        return data;
      })
      .catch(function (error) {
        state.indexPromise = null;
        throw error;
      });
    return state.indexPromise;
  }

  function fetchMarkdown(path, version) {
    var cacheKey = 'ziyun-md-v1:' + (version || '') + ':' + path;
    try {
      var cached = sessionStorage.getItem(cacheKey);
      if (cached !== null) return Promise.resolve(cached);
    } catch (e) {}

    function attempt(url) {
      var controller = 'AbortController' in window ? new AbortController() : null;
      var timer = controller ? setTimeout(function () { controller.abort(); }, 20000) : null;
      return fetch(url, controller ? { signal: controller.signal } : {})
        .then(function (res) {
          if (timer) clearTimeout(timer);
          if (!res.ok) throw new Error('HTTP ' + res.status);
          return res.text();
        })
        .catch(function (error) {
          if (timer) clearTimeout(timer);
          throw error;
        });
    }
    return attempt(rawUrl(path)).catch(function () {
      return attempt(cdnUrl(path));
    }).then(function (text) {
      try { sessionStorage.setItem(cacheKey, text); } catch (e) {}
      return text;
    });
  }

  function splitFrontmatter(content) {
    if (!content || content.slice(0, 3) !== '---') return { frontmatter: '', body: content || '' };
    var match = content.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
    if (!match) return { frontmatter: '', body: content };
    return { frontmatter: match[1], body: content.slice(match[0].length) };
  }

  function isTagOnlyLine(line) {
    return /^#[\p{L}\p{N}_/-]+(?:\s+#[\p{L}\p{N}_/-]+)*$/u.test(line.trim());
  }

  function findNoteByTarget(index, target) {
    var key = String(target || '').trim().replace(/^\/+/, '');
    if (!key) return null;
    var lower = key.toLowerCase();
    var withoutMd = lower.replace(/\.md$/, '');
    var base = withoutMd.split('/').pop();
    var notes = index.notes || [];
    for (var i = 0; i < notes.length; i++) {
      var path = notes[i].path.toLowerCase();
      var pathNoMd = path.replace(/\.md$/, '');
      if (path === lower || pathNoMd === withoutMd) return notes[i];
      if (pathNoMd.split('/').pop() === base) return notes[i];
      if (String(notes[i].title).toLowerCase() === base) return notes[i];
    }
    return null;
  }

  function transformObsidian(body, note, index) {
    var lines = String(body || '').split(/\r?\n/);
    var segments = [];
    var buf = [];
    var inFence = false;
    var fenceChar = '';
    var fenceLen = 0;

    function flushProse() {
      if (!buf.length) return;
      segments.push({ code: false, text: buf.join('\n') });
      buf = [];
    }

    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      var norm = line.replace(/\u00a0/g, ' ');
      var fm = norm.match(/^\s{0,3}(`{3,}|~{3,})/);
      if (!inFence && fm) {
        flushProse();
        inFence = true;
        fenceChar = fm[1].charAt(0);
        fenceLen = fm[1].length;
        buf.push(norm);
        continue;
      }
      if (inFence) {
        buf.push(line);
        var closeRe = new RegExp('^\\s{0,3}' + fenceChar + '{' + fenceLen + ',}\\s*$');
        if (closeRe.test(norm)) {
          segments.push({ code: true, text: buf.join('\n') });
          buf = [];
          inFence = false;
        }
        continue;
      }
      if (isTagOnlyLine(line)) continue;
      buf.push(line);
    }
    if (inFence && buf.length) {
      segments.push({ code: true, text: buf.join('\n') });
    } else {
      flushProse();
    }

    var mathTokens = [];
    function pushMath(tex, display) {
      var idx = mathTokens.length;
      mathTokens.push({ tex: tex, display: display });
      return display ? 'ZIYUNMATHBLOCK' + idx + 'X' : 'ZIYUNMATHINLINE' + idx + 'X';
    }

    var out = segments.map(function (seg) {
      if (seg.code) return seg.text;
      var text = seg.text;

      // Strip Obsidian comments outside code blocks
      text = text.replace(/%%[\s\S]*?%%/g, '');

      // Protect inline code spans from Obsidian/math transforms
      var codeSpans = [];
      text = text.replace(/(`+)([^`\n]+?)\1/g, function (m) {
        var idx = codeSpans.length;
        codeSpans.push(m);
        return 'ZIYUNCODESPAN' + idx + 'X';
      });

      // Extract display math (supports multiline and blockquote-prefixed blocks)
      text = text.replace(/(^|\n)([ \t]*>[ \t]*)?\$\$([\s\S]+?)\$\$/g, function (_m, lead, quotePrefix, tex) {
        var inner = tex;
        if (quotePrefix) {
          inner = inner.replace(/\n[ \t]*>[ \t]?/g, '\n');
        }
        var token = pushMath(inner, true);
        if (quotePrefix) return lead + quotePrefix + token;
        return lead + '\n' + token + '\n';
      });

      // Extract inline math (avoid escaping \$ and avoid whitespace-padded $)
      text = text.replace(/(^|[^\\$])\$(?!\s)([^$\n]+?)\$(?!\$)/g, function (m, pre, inner) {
        if (!inner || inner !== inner.trim()) return m;
        return pre + pushMath(inner, false);
      });

      // Obsidian embedded images/files ![[target#sub|alias]]
      text = text.replace(/!\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]/g, function (_match, target, alias) {
        var name = String(target).trim();
        var baseName = name.split('/').pop();
        var file = index.assets && index.assets[baseName.toLowerCase()];
        var rawAlias = alias ? String(alias).trim() : '';
        var sizeMatch = rawAlias.match(/^(\d+)(?:x\d+)?$/i);
        var label = sizeMatch ? baseName : (rawAlias || baseName);
        if (!file) {
          return '\n\n<span class="missing-asset">原图未随笔记同步：' + escapeHtml(label) + '</span>\n\n';
        }
        if (!imageExt.test(file)) {
          return '[' + label + '](' + rawUrl(file) + ')';
        }
        var titleAttr = sizeMatch ? ' "width:' + sizeMatch[1] + '"' : '';
        return '![' + label.replace(/\]/g, '') + '](' + rawUrl(file) + titleAttr + ')';
      });

      // Obsidian wikilinks [[target#sub|alias]]
      text = text.replace(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]/g, function (_match, target, alias) {
        var name = String(target).trim();
        var label = (alias ? String(alias).trim() : name.split('/').pop().replace(/\.md$/i, ''))
          .replace(/^==(.+)==$/, '$1')
          .trim();
        var found = findNoteByTarget(index, name);
        if (found) {
          return '[' + label + '](note.html?p=' + encodeURIComponent(found.path) + ')';
        }
        if (/\.pdf$/i.test(name)) {
          return '<span class="wiki-ref wiki-pdf" title="参考手册引用">PDF · ' + escapeHtml(label) + '</span>';
        }
        return '<span class="wiki-ref" title="Obsidian 内部笔记（未公开）">' + escapeHtml(label) + '</span>';
      });

      // Obsidian highlight syntax ==text==
      text = text.replace(/==([^\n=](?:[^\n]*?[^\n=])?)==/g, '<mark>$1</mark>');

      // Restore inline code spans
      text = text.replace(/ZIYUNCODESPAN(\d+)X/g, function (_m, idx) {
        return codeSpans[Number(idx)];
      });

      return text;
    });

    return { markdown: out.join('\n'), mathTokens: mathTokens };
  }

  function sanitize(html) {
    var doc = new DOMParser().parseFromString('<div id="__root">' + html + '</div>', 'text/html');
    var rootEl = doc.getElementById('__root');
    if (!rootEl) return '';
    rootEl.querySelectorAll('script, style, iframe, object, embed, form, link, meta, base, noscript').forEach(function (el) {
      el.remove();
    });
    rootEl.querySelectorAll('*').forEach(function (el) {
      Array.prototype.slice.call(el.attributes).forEach(function (attr) {
        var name = attr.name.toLowerCase();
        var value = attr.value || '';
        if (name.indexOf('on') === 0) el.removeAttribute(attr.name);
        else if ((name === 'href' || name === 'src') && /^\s*javascript:/i.test(value)) el.removeAttribute(attr.name);
        else if (name === 'srcdoc') el.removeAttribute(attr.name);
      });
    });
    return rootEl.innerHTML;
  }

  function normalizeMath(tex) {
    return String(tex || '')
      .replace(/[\u200B\uFEFF]/g, '')
      .replace(/\u00A0/g, ' ')
      .replace(/⋅/g, '\\cdot ')
      .replace(/∫/g, '\\int ')
      .replace(/−/g, '-')
      .replace(/×/g, '\\times ')
      .replace(/÷/g, '\\div ')
      .replace(/≤/g, '\\le ')
      .replace(/≥/g, '\\ge ')
      .replace(/≠/g, '\\ne ')
      .replace(/±/g, '\\pm ')
      .replace(/→/g, '\\to ')
      .replace(/∞/g, '\\infty ')
      .replace(/≈/g, '\\approx ')
      .replace(/∑/g, '\\sum ')
      .replace(/π/g, '\\pi ')
      .trim();
  }

  function renderMathTokens(html, mathTokens) {
    if (!mathTokens || !mathTokens.length) return html;
    function renderOne(idx) {
      var tok = mathTokens[Number(idx)];
      if (!tok) return '';
      var norm = normalizeMath(tok.tex);
      if (window.katex && window.katex.renderToString) {
        try {
          var rendered = window.katex.renderToString(norm, {
            displayMode: tok.display,
            throwOnError: false,
            strict: 'ignore',
            trust: false
          });
          return tok.display ? '<div class="math-block">' + rendered + '</div>' : rendered;
        } catch (e) {}
      }
      var fallback = '<code>' + escapeHtml(norm) + '</code>';
      return tok.display ? '<div class="math-block">' + fallback + '</div>' : fallback;
    }
    html = html.replace(/<p>\s*ZIYUNMATHBLOCK(\d+)X\s*<\/p>/g, function (_m, idx) {
      return renderOne(idx);
    });
    html = html.replace(/ZIYUNMATHBLOCK(\d+)X/g, function (_m, idx) {
      return renderOne(idx);
    });
    html = html.replace(/ZIYUNMATHINLINE(\d+)X/g, function (_m, idx) {
      return renderOne(idx);
    });
    return html;
  }

  function renderMarkdown(input) {
    var markdown = typeof input === 'string' ? input : input.markdown;
    var mathTokens = typeof input === 'string' ? null : input.mathTokens;
    var html = window.marked.parse(markdown, { gfm: true, breaks: false, headerIds: false, mangle: false });
    return renderMathTokens(sanitize(html), mathTokens);
  }

  /* ---------- image lightbox ---------- */
  var lightbox = null;
  function ensureLightbox() {
    if (lightbox) return lightbox;
    var el = document.createElement('div');
    el.className = 'lightbox';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', '图片预览');
    el.hidden = true;
    el.innerHTML = '<button type="button" class="lightbox-close" aria-label="关闭预览">×</button>' +
      '<div class="lightbox-stage"><img class="lightbox-img" alt=""></div>' +
      '<p class="lightbox-caption"></p>';
    document.body.appendChild(el);

    var img = el.querySelector('.lightbox-img');
    var cap = el.querySelector('.lightbox-caption');
    var closeBtn = el.querySelector('.lightbox-close');
    var zoomed = false;
    var lastFocus = null;

    function setZoom(next) {
      zoomed = Boolean(next);
      img.classList.toggle('is-zoomed', zoomed);
    }

    function close() {
      el.classList.remove('open');
      setZoom(false);
      document.documentElement.classList.remove('lightbox-open');
      setTimeout(function () { el.hidden = true; }, 220);
      if (lastFocus && lastFocus.focus) lastFocus.focus();
    }

    function open(src, alt, trigger) {
      lastFocus = trigger || document.activeElement;
      img.src = src;
      img.alt = alt || '';
      cap.textContent = alt || '';
      cap.hidden = !alt;
      setZoom(false);
      el.hidden = false;
      document.documentElement.classList.add('lightbox-open');
      requestAnimationFrame(function () {
        el.classList.add('open');
        closeBtn.focus();
      });
    }

    closeBtn.addEventListener('click', close);
    el.addEventListener('click', function (e) {
      if (e.target === el || e.target.classList.contains('lightbox-stage')) close();
    });
    img.addEventListener('click', function (e) {
      e.stopPropagation();
      setZoom(!zoomed);
    });
    el.addEventListener('wheel', function (e) {
      if (el.hidden) return;
      if (e.deltaY < -10) { e.preventDefault(); setZoom(true); }
      else if (e.deltaY > 10 && zoomed) { e.preventDefault(); setZoom(false); }
    }, { passive: false });
    document.addEventListener('keydown', function (e) {
      if (!el.hidden && e.key === 'Escape') close();
    });

    lightbox = { open: open, close: close };
    return lightbox;
  }

  function classifyCallout(rawType) {
    var t = String(rawType || '').trim().toLowerCase();
    if (t === 'pdf') return 'pdf';
    if (t === '示例' || t === 'example') return 'example';
    if (t === 'tip' || t === 'hint' || t === 'success' || t === 'check' || t === 'done') return 'tip';
    if (t === 'warning' || t === 'warn' || t === 'caution' || t === 'attention' || t === 'danger' || t === 'error' || t === 'failure' || t === 'fail' || t === 'bug') return 'warning';
    return 'info';
  }

  function formatLangLabel(raw) {
    var key = String(raw || '').trim().toLowerCase();
    if (!key) return '';
    var map = {
      js: 'JS',
      javascript: 'JS',
      ts: 'TS',
      typescript: 'TS',
      c: 'C',
      cpp: 'C++',
      'c++': 'C++',
      h: 'C/H',
      sh: 'BASH',
      shell: 'BASH',
      bash: 'BASH',
      zsh: 'ZSH',
      mk: 'MAKEFILE',
      makefile: 'MAKEFILE',
      py: 'PYTHON',
      python: 'PYTHON',
      armasm: 'ARMASM',
      arm: 'ARMASM',
      x86asm: 'X86ASM',
      asm: 'ASM',
      nix: 'NIX',
      md: 'MARKDOWN',
      txt: 'TEXT',
      text: 'TEXT',
      plaintext: 'TEXT'
    };
    return map[key] || key.toUpperCase();
  }

  function postProcess(rootEl, note, index) {
    rootEl.querySelectorAll('img').forEach(function (img) {
      img.loading = 'lazy';
      var t = img.getAttribute('title') || '';
      var wm = t.match(/^width:(\d+)$/);
      if (wm) {
        img.style.maxWidth = wm[1] + 'px';
        img.removeAttribute('title');
      }
      var original = img.getAttribute('src') || '';
      if (original.indexOf(RAW_BASE) === 0) {
        var path = decodeURIComponent(original.slice(RAW_BASE.length).replace(/\+/g, '%20'));
        var fallback = cdnUrl(path);
        img.addEventListener('error', function handler() {
          img.removeEventListener('error', handler);
          if (img.getAttribute('src') !== fallback) {
            img.setAttribute('src', fallback);
          } else {
            var span = document.createElement('span');
            span.className = 'missing-asset';
            span.textContent = '图片加载失败：' + (img.getAttribute('alt') || '未命名');
            img.replaceWith(span);
          }
        });
      }
      img.classList.add('zoomable');
      img.setAttribute('tabindex', '0');
      img.setAttribute('role', 'button');
      img.setAttribute('aria-label', '点击放大查看图片');
      img.addEventListener('click', function () {
        ensureLightbox().open(img.currentSrc || img.src, img.getAttribute('alt') || '', img);
      });
      img.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          ensureLightbox().open(img.currentSrc || img.src, img.getAttribute('alt') || '', img);
        }
      });
    });

    rootEl.querySelectorAll('blockquote').forEach(function (quote) {
      var first = quote.querySelector('p');
      if (!first) return;
      var rawHtml = first.innerHTML;
      var brMatch = rawHtml.match(/\r?\n|<br\s*\/?>/i);
      var line1 = brMatch ? rawHtml.slice(0, brMatch.index) : rawHtml;
      var restHtml = brMatch ? rawHtml.slice(brMatch.index + brMatch[0].length) : '';
      var match = line1.match(/^\s*\[!([^\|\]]+?)(?:\|([^\]]+))?\]([+-])?\s*([\s\S]*)$/);
      if (!match) return;

      var rawType = match[1].trim();
      var fold = match[3] || '';
      var titleHtml = (match[4] || '').trim();
      var kind = classifyCallout(rawType);
      quote.classList.add('callout', 'callout-' + kind);

      var head = document.createElement('div');
      head.className = 'callout-head';
      var strong = document.createElement('strong');
      strong.className = 'callout-title';
      if (titleHtml) strong.innerHTML = titleHtml;
      else strong.textContent = rawType.charAt(0).toUpperCase() + rawType.slice(1);
      head.appendChild(strong);

      if (restHtml.trim()) {
        first.innerHTML = restHtml.trim();
        quote.insertBefore(head, first);
      } else {
        quote.replaceChild(head, first);
      }

      if (fold === '-' || fold === '+') {
        var bodyWrap = document.createElement('div');
        bodyWrap.className = 'callout-body';
        var node = head.nextSibling;
        while (node) {
          var next = node.nextSibling;
          bodyWrap.appendChild(node);
          node = next;
        }
        quote.appendChild(bodyWrap);
        quote.classList.add('callout-foldable');
        var collapsed = fold === '-';
        quote.classList.toggle('is-collapsed', collapsed);
        var chev = document.createElement('span');
        chev.className = 'callout-chevron';
        chev.setAttribute('aria-hidden', 'true');
        chev.textContent = '▾';
        head.appendChild(chev);
        head.setAttribute('role', 'button');
        head.setAttribute('tabindex', '0');
        head.setAttribute('aria-expanded', String(!collapsed));
        var toggleFold = function () {
          var nowCollapsed = quote.classList.toggle('is-collapsed');
          head.setAttribute('aria-expanded', String(!nowCollapsed));
        };
        head.addEventListener('click', toggleFold);
        head.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleFold(); }
        });
      }
    });

    rootEl.querySelectorAll('a[href]').forEach(function (link) {
      var href = link.getAttribute('href') || '';
      if (/^https?:/i.test(href)) {
        link.setAttribute('target', '_blank');
        link.setAttribute('rel', 'noopener noreferrer');
      } else if (/\.md$/i.test(href) && href.indexOf('?') === -1) {
        var resolved = findNoteByTarget(index, href);
        if (resolved) {
          link.setAttribute('href', 'note.html?p=' + encodeURIComponent(resolved.path));
        } else {
          link.removeAttribute('href');
        }
      }
    });

    rootEl.querySelectorAll('h1, h2, h3, h4').forEach(function (heading, i) {
      heading.id = 'h-' + (i + 1);
    });

    rootEl.querySelectorAll('pre code').forEach(function (block) {
      var pre = block.parentElement;
      var clsMatch = (block.className || '').match(/language-([A-Za-z0-9_+-]+)/);
      var lang = clsMatch ? clsMatch[1] : '';
      if (window.hljs) {
        try { window.hljs.highlightElement(block); } catch (e) {}
        if (!lang && block.result && block.result.language) lang = block.result.language;
      }
      var label = formatLangLabel(lang);
      if (pre && label) pre.setAttribute('data-lang', label);
    });
  }

  function buildToc(rootEl, tocList) {
    if (!tocList) return;
    var headings = Array.prototype.slice.call(rootEl.querySelectorAll('h1, h2, h3'));
    tocList.innerHTML = '';
    var hasH1 = headings.some(function (h) { return h.tagName === 'H1'; });
    var minLevel = hasH1 ? 1 : 2;
    var aside = tocList.closest('.article-aside');
    var toggleBtn = qs('#toc-toggle');

    headings.forEach(function (heading) {
      var level = Number(heading.tagName.slice(1));
      var li = document.createElement('li');
      if (level === minLevel + 1) li.className = 'toc-sub';
      else if (level >= minLevel + 2) li.className = 'toc-sub-2';
      var a = document.createElement('a');
      a.href = '#' + heading.id;
      a.textContent = heading.textContent.trim();
      a.addEventListener('click', function () {
        if (aside && window.innerWidth <= 1000) {
          aside.classList.remove('toc-open');
          if (toggleBtn) toggleBtn.setAttribute('aria-expanded', 'false');
        }
      });
      li.appendChild(a);
      tocList.appendChild(li);
    });

    if (!headings.length && aside) {
      aside.style.display = 'none';
      return;
    }
    if (toggleBtn && aside && !toggleBtn.hasAttribute('data-bound')) {
      toggleBtn.setAttribute('data-bound', '1');
      toggleBtn.addEventListener('click', function () {
        var open = aside.classList.toggle('toc-open');
        toggleBtn.setAttribute('aria-expanded', String(open));
      });
    }
  }

  function addHeadingAnchors(rootEl) {
    rootEl.querySelectorAll('h1, h2, h3').forEach(function (heading) {
      if (!heading.id || heading.querySelector('.heading-anchor')) return;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'heading-anchor';
      btn.setAttribute('aria-label', '复制章节链接');
      btn.textContent = '#';
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        var url = location.origin + location.pathname + location.search + '#' + heading.id;
        try { history.replaceState(null, '', '#' + heading.id); } catch (err) {}
        var notify = function () {
          if (window.ZiyunUI && window.ZiyunUI.toast) window.ZiyunUI.toast('已复制章节链接');
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(url).then(notify).catch(notify);
        } else {
          notify();
        }
      });
      heading.appendChild(btn);
    });
  }

  function tagLabel(tag) {
    var parts = String(tag || '').split('/');
    return parts[parts.length - 1].trim();
  }

  function uniqueTags(note) {
    var seen = {};
    var out = [];
    (note.tags || []).forEach(function (tag) {
      var label = tagLabel(tag);
      var key = label.toLowerCase();
      if (!label || seen[key]) return;
      seen[key] = true;
      out.push(label);
    });
    return out;
  }

  function shortDate(value) {
    var m = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? m[1] + '.' + m[2] + '.' + m[3] : '—';
  }

  function noteHref(note) {
    return 'note.html?p=' + encodeURIComponent(note.path);
  }

  function rowMarkup(note, num, delay, instant) {
    var tags = uniqueTags(note);
    var meta = shortDate(note.date) + ' · ' + (note.readingMinutes || 1) + ' MIN READ';
    return '<a class="row reveal' + (instant ? ' in' : '') + '" style="--d:' + (delay || 0) + 'ms" href="' + noteHref(note) + '"' +
      ' data-cursor="OPEN" data-title="' + escapeHtml(note.title) + '"' +
      ' data-peek-title="' + escapeHtml(note.title) + '"' +
      ' data-peek-desc="' + escapeHtml(plainExcerpt(note.description, 150)) + '"' +
      ' data-peek-tags="' + escapeHtml(tags.slice(0, 3).join(' / ')) + '"' +
      ' data-peek-meta="' + escapeHtml(meta) + '">' +
      '<span class="row-num">' + escapeHtml(num) + '</span>' +
      '<span class="row-main"><span class="row-title">' + escapeHtml(note.title) + '</span>' +
        '<span class="row-desc">' + escapeHtml(plainExcerpt(note.description, 90)) + '</span></span>' +
      '<span class="row-tags">' + tags.slice(0, 2).map(function (t) { return '<i>' + escapeHtml(t) + '</i>'; }).join('') + '</span>' +
      '<span class="row-date">' + escapeHtml(shortDate(note.date)) + '</span>' +
      '<span class="row-arrow" aria-hidden="true">↗</span>' +
    '</a>';
  }

  function allTags(notes) {
    var counts = {};
    var names = {};
    notes.forEach(function (note) {
      uniqueTags(note).forEach(function (label) {
        var key = label.toLowerCase();
        counts[key] = (counts[key] || 0) + 1;
        names[key] = names[key] || label;
      });
    });
    return Object.keys(counts)
      .sort(function (a, b) { return counts[b] - counts[a] || a.localeCompare(b); })
      .map(function (key) { return { key: key, label: names[key], count: counts[key] }; });
  }

  function setCounter(el, value) {
    if (el.hasAttribute('data-countup') && window.ZiyunUI) window.ZiyunUI.countUp(el, value);
    else el.textContent = String(value);
  }

  function updateCounters(index) {
    var notes = index.notes || [];
    var tags = allTags(notes);
    var minutes = notes.reduce(function (sum, n) { return sum + (n.readingMinutes || 1); }, 0);
    document.querySelectorAll('[data-note-count]').forEach(function (el) { setCounter(el, notes.length); });
    document.querySelectorAll('[data-tag-count]').forEach(function (el) { setCounter(el, tags.length); });
    document.querySelectorAll('[data-read-count]').forEach(function (el) { setCounter(el, minutes); });
    document.querySelectorAll('[data-sync]').forEach(function (el) {
      el.textContent = shortDate(index.generatedAt || (notes[0] && notes[0].date));
    });
  }

  function renderError(target, message, detail) {
    if (!target) return;
    target.innerHTML = '<div class="error-box">' +
      '<strong>' + escapeHtml(message) + '</strong>' +
      '<p>' + escapeHtml(detail || '请稍后重试，或直接前往笔记仓库查看。') + '</p>' +
      '<a class="btn" href="https://github.com/' + NOTES_REPO.owner + '/' + NOTES_REPO.name + '" target="_blank" rel="noopener">打开笔记仓库 ↗</a>' +
    '</div>';
  }

  function skeletonRows(count) {
    var out = '';
    for (var i = 0; i < count; i++) out += '<div class="skeleton-row"></div>';
    return out;
  }

  /* ---------- home ---------- */
  function initHome() {
    loadIndex().then(function (index) {
      updateCounters(index);
    }).catch(function () {});
  }

  /* ---------- floating particle dynamic tag cosmos ---------- */
  function parseColorRgb(str, fallback) {
    var s = String(str || '').trim();
    var m = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (m) {
      var h = m[1];
      if (h.length === 3) h = h.replace(/./g, '$&$&');
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
    }
    var r = s.match(/rgba?\(([^)]+)\)/);
    if (r) {
      var p = r[1].split(',').map(parseFloat);
      return [p[0] | 0, p[1] | 0, p[2] | 0];
    }
    return fallback;
  }

  function initTagCosmos(tags, getActiveKey, onSelect) {
    var stage = qs('#tag-cosmos');
    var canvas = qs('#cosmos-canvas');
    var wrap = qs('#cosmos-nodes');
    if (!stage || !canvas || !wrap || !tags.length) return null;

    var ctx = canvas.getContext('2d');
    var reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    var W = 1, H = 1, dpr = 1;
    var inkRgb = [23, 26, 33];
    var huesRgb = [
      [88, 156, 209],
      [77, 138, 196],
      [138, 94, 214],
      [181, 155, 86]
    ];

    function syncThemeColors() {
      var cs = getComputedStyle(document.documentElement);
      inkRgb = parseColorRgb(cs.getPropertyValue('--ink'), [23, 26, 33]);
      huesRgb = [
        parseColorRgb(cs.getPropertyValue('--m-sage'), [88, 156, 209]),
        parseColorRgb(cs.getPropertyValue('--m-blue'), [77, 138, 196]),
        parseColorRgb(cs.getPropertyValue('--m-clay'), [138, 94, 214]),
        parseColorRgb(cs.getPropertyValue('--m-ochre'), [181, 155, 86])
      ];
    }
    syncThemeColors();
    new MutationObserver(function () {
      syncThemeColors();
      if (reduced) drawFrame(performance.now(), 0.016);
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

    var counts = tags.map(function (t) { return t.count; });
    var minC = Math.min.apply(null, counts);
    var maxC = Math.max.apply(null, counts);

    wrap.innerHTML = tags.map(function (tag, idx) {
      var ratio = maxC > minC ? (tag.count - minC) / (maxC - minC) : 0.5;
      var scale = (0.9 + ratio * 0.34).toFixed(3);
      var alpha = (0.86 + ratio * 0.14).toFixed(2);
      var delay = ((idx * 0.37) % 2.4).toFixed(2) + 's';
      var hueIdx = idx % 4;
      return '<a class="tag-mote" href="notes.html?tag=' + encodeURIComponent(tag.label) + '"' +
        ' data-no-transition data-hue="' + hueIdx + '"' +
        ' data-tag-key="' + escapeHtml(tag.key) + '"' +
        ' data-tag-label="' + escapeHtml(tag.label) + '"' +
        ' style="--s:' + scale + ';--alpha:' + alpha + ';--delay:' + delay + '"' +
        ' aria-label="筛选标签 ' + escapeHtml(tag.label) + '（' + tag.count + ' 篇）">' +
        '<span class="mote-orb" aria-hidden="true"></span>' +
        '<span class="mote-label"><em>#</em>' + escapeHtml(tag.label) + '</span>' +
        '<span class="mote-num">' + String(tag.count).padStart(2, '0') + '</span>' +
      '</a>';
    }).join('');

    var els = Array.prototype.slice.call(wrap.querySelectorAll('.tag-mote'));
    var nodes = [];
    var particles = [];
    var sparks = [];
    var pointer = { x: -9999, y: -9999, vx: 0, vy: 0, inside: false };

    function bounds() {
      var padX = Math.max(58, Math.min(130, W * 0.085));
      var topY = Math.min(184, Math.max(154, H * 0.25));
      var botY = H - Math.min(88, Math.max(66, H * 0.13));
      return { minX: padX, maxX: Math.max(padX + 40, W - padX), minY: topY, maxY: Math.max(topY + 60, botY) };
    }

    function measureStage(reseed) {
      var rect = stage.getBoundingClientRect();
      W = Math.max(300, rect.width);
      H = Math.max(360, rect.height);
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      var b = bounds();
      if (!nodes.length || reseed) {
        nodes = els.map(function (el, i) {
          var w = el.offsetWidth || 104;
          var h = el.offsetHeight || 38;
          var ang = Math.random() * Math.PI * 2;
          var spd = 13 + Math.random() * 15;
          return {
            el: el,
            key: el.getAttribute('data-tag-key'),
            label: el.getAttribute('data-tag-label'),
            x: b.minX + Math.random() * (b.maxX - b.minX),
            y: b.minY + Math.random() * (b.maxY - b.minY),
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            w: w,
            h: h,
            rx: w * 0.5 + 18,
            ry: h * 0.5 + 15,
            phX: Math.random() * Math.PI * 2,
            phY: Math.random() * Math.PI * 2,
            frX: 0.32 + Math.random() * 0.42,
            frY: 0.28 + Math.random() * 0.38,
            hovered: false,
            focused: false,
            freeze: 0,
            idx: i
          };
        });
        for (var step = 0; step < 48; step++) {
          for (var i = 0; i < nodes.length; i++) {
            for (var j = i + 1; j < nodes.length; j++) {
              var a = nodes[i], c = nodes[j];
              var dx = c.x - a.x, dy = c.y - a.y;
              var needX = a.rx + c.rx, needY = a.ry + c.ry;
              var nx = dx / needX, ny = dy / needY;
              var d2 = nx * nx + ny * ny;
              if (d2 < 1 && d2 > 0.00001) {
                var d = Math.sqrt(d2);
                var push = (1 - d) * 0.52;
                var px = (nx / d) * needX * push;
                var py = (ny / d) * needY * push;
                a.x -= px; a.y -= py;
                c.x += px; c.y += py;
              } else if (d2 <= 0.00001) {
                a.x -= 12; c.x += 12;
              }
            }
            nodes[i].x = Math.max(b.minX, Math.min(b.maxX, nodes[i].x));
            nodes[i].y = Math.max(b.minY, Math.min(b.maxY, nodes[i].y));
          }
        }
      } else {
        nodes.forEach(function (n) {
          n.w = n.el.offsetWidth || n.w;
          n.h = n.el.offsetHeight || n.h;
          n.rx = n.w * 0.5 + 18;
          n.ry = n.h * 0.5 + 15;
          n.x = Math.max(b.minX, Math.min(b.maxX, n.x));
          n.y = Math.max(b.minY, Math.min(b.maxY, n.y));
        });
      }

      var targetCount = W < 700 ? 56 : 96;
      while (particles.length < targetCount) {
        particles.push({
          x: Math.random() * W,
          y: Math.random() * H,
          vx: (Math.random() - 0.5) * 18,
          vy: (Math.random() - 0.5) * 18,
          r: 1.2 + Math.random() * 2.0,
          tinted: Math.random() < 0.62,
          hue: (Math.random() * 4) | 0,
          phase: Math.random() * Math.PI * 2
        });
      }
      if (particles.length > targetCount) particles.length = targetCount;
    }

    function emitBurst(x, y, hueIdx) {
      if (reduced) return;
      for (var i = 0; i < 22; i++) {
        var a = (Math.PI * 2 * i) / 22 + (Math.random() - 0.5) * 0.25;
        var sp = 70 + Math.random() * 175;
        sparks.push({
          x: x, y: y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          life: 1,
          hue: hueIdx != null ? hueIdx : (i % 4),
          r: 1.5 + Math.random() * 2.2
        });
      }
      kick();
    }

    function syncActive() {
      var activeKey = getActiveKey();
      nodes.forEach(function (n) {
        n.active = Boolean(activeKey && n.key === activeKey);
        n.el.classList.toggle('is-active', n.active);
      });
      if (reduced) drawFrame(performance.now(), 0.016);
    }

    measureStage(true);
    nodes.forEach(function (n, i) {
      n.hue = i % 4;
      n.el.style.transform = 'translate3d(' + n.x.toFixed(1) + 'px,' + n.y.toFixed(1) + 'px,0) translate(-50%,-50%)';
      setTimeout(function () { n.el.classList.add('ready'); }, 60 + i * 35);
      n.el.addEventListener('pointerenter', function () { n.hovered = true; kick(); });
      n.el.addEventListener('pointerleave', function () { n.hovered = false; });
      n.el.addEventListener('focus', function () { n.focused = true; kick(); });
      n.el.addEventListener('blur', function () { n.focused = false; });
      n.el.addEventListener('click', function (e) {
        e.preventDefault();
        emitBurst(n.x, n.y, n.hue);
        onSelect(n.active ? '' : n.key, true);
      });
    });

    stage.addEventListener('pointermove', function (e) {
      var r = stage.getBoundingClientRect();
      var nx = e.clientX - r.left, ny = e.clientY - r.top;
      if (pointer.inside) {
        pointer.vx = nx - pointer.x;
        pointer.vy = ny - pointer.y;
      }
      pointer.x = nx; pointer.y = ny; pointer.inside = true;
    }, { passive: true });
    stage.addEventListener('pointerleave', function () {
      pointer.inside = false; pointer.vx = 0; pointer.vy = 0;
    });

    var visible = true;
    var running = false;
    var last = performance.now();

    function rgbStr(arr) { return arr[0] + ',' + arr[1] + ',' + arr[2]; }

    function drawFrame(now, dt) {
      var t = now * 0.001;
      var b = bounds();
      ctx.clearRect(0, 0, W, H);

      if (!reduced) {
        for (var i = 0; i < nodes.length; i++) {
          var n = nodes[i];
          var targetFreeze = (n.hovered || n.focused) ? 1 : 0;
          n.freeze += (targetFreeze - n.freeze) * (targetFreeze ? 0.22 : 0.08);
          var mob = 1 - n.freeze;

          var wx = Math.cos(t * n.frX + n.phX) * 11;
          var wy = Math.sin(t * n.frY + n.phY) * 9;
          n.x += (n.vx + wx) * dt * mob;
          n.y += (n.vy + wy) * dt * mob;

          if (pointer.inside && mob > 0.2) {
            var pdx = n.x - pointer.x, pdy = n.y - pointer.y;
            var pd = Math.sqrt(pdx * pdx + pdy * pdy);
            if (pd > 24 && pd < 155) {
              var pf = ((155 - pd) / 155) * 20 * dt * mob;
              n.x += (pdx / pd) * pf;
              n.y += (pdy / pd) * pf;
            }
          }

          var margin = 34;
          if (n.x < b.minX + margin) n.vx += (b.minX + margin - n.x) * 1.9 * dt;
          else if (n.x > b.maxX - margin) n.vx -= (n.x - (b.maxX - margin)) * 1.9 * dt;
          if (n.y < b.minY + margin) n.vy += (b.minY + margin - n.y) * 1.9 * dt;
          else if (n.y > b.maxY - margin) n.vy -= (n.y - (b.maxY - margin)) * 1.9 * dt;

          var sp = Math.sqrt(n.vx * n.vx + n.vy * n.vy);
          if (sp > 28) { n.vx = (n.vx / sp) * 28; n.vy = (n.vy / sp) * 28; }
          else if (sp < 10) { n.vx *= 1.02; n.vy *= 1.02; }
        }

        for (var aIdx = 0; aIdx < nodes.length; aIdx++) {
          for (var cIdx = aIdx + 1; cIdx < nodes.length; cIdx++) {
            var na = nodes[aIdx], nc = nodes[cIdx];
            var dx = nc.x - na.x, dy = nc.y - na.y;
            var rx = na.rx + nc.rx, ry = na.ry + nc.ry;
            var ex = dx / rx, ey = dy / ry;
            var d2 = ex * ex + ey * ey;
            if (d2 < 1 && d2 > 0.0001) {
              var d = Math.sqrt(d2);
              var f = (1 - d) * 52 * dt;
              var ux = (ex / d) * rx * f * 0.04;
              var uy = (ey / d) * ry * f * 0.04;
              var ma = 1 - na.freeze, mc = 1 - nc.freeze;
              na.x -= ux * ma; na.y -= uy * ma;
              nc.x += ux * mc; nc.y += uy * mc;
              na.vx -= (ex / d) * 16 * dt * ma;
              na.vy -= (ey / d) * 16 * dt * ma;
              nc.vx += (ex / d) * 16 * dt * mc;
              nc.vy += (ey / d) * 16 * dt * mc;
            }
          }
        }

        for (var k = 0; k < nodes.length; k++) {
          var nk = nodes[k];
          nk.x = Math.max(b.minX, Math.min(b.maxX, nk.x));
          nk.y = Math.max(b.minY, Math.min(b.maxY, nk.y));
          var sc = 1 + nk.freeze * 0.06;
          nk.el.style.transform = 'translate3d(' + nk.x.toFixed(1) + 'px,' + nk.y.toFixed(1) + 'px,0) translate(-50%,-50%) scale(' + sc.toFixed(3) + ')';
        }
      }

      /* advect ambient particles */
      for (var p = 0; p < particles.length; p++) {
        var pt = particles[p];
        if (!reduced) {
          var ang = Math.sin(pt.x * 0.0032 + t * 0.38) * Math.cos(pt.y * 0.0032 - t * 0.3) * Math.PI * 2;
          pt.vx += Math.cos(ang) * 13 * dt;
          pt.vy += Math.sin(ang) * 13 * dt;
          if (pointer.inside) {
            var mdx = pt.x - pointer.x, mdy = pt.y - pointer.y;
            var md2 = mdx * mdx + mdy * mdy;
            if (md2 < 27000 && md2 > 4) {
              var md = Math.sqrt(md2);
              var mf = (1 - md / 164);
              pt.vx += (pointer.vx * 0.45 + (-mdy / md) * 24) * mf * dt * 3.0;
              pt.vy += (pointer.vy * 0.45 + (mdx / md) * 24) * mf * dt * 3.0;
            }
          }
          pt.vx *= 0.965;
          pt.vy *= 0.965;
          pt.x += pt.vx * dt * 2.1;
          pt.y += pt.vy * dt * 2.1;
          if (pt.x < -12) pt.x = W + 12; else if (pt.x > W + 12) pt.x = -12;
          if (pt.y < -12) pt.y = H + 12; else if (pt.y > H + 12) pt.y = -12;
        }
      }
      pointer.vx *= 0.85;
      pointer.vy *= 0.85;

      var ir = rgbStr(inkRgb);
      var hr = huesRgb.map(rgbStr);

      /* subtle tag-to-tag constellation lines */
      ctx.lineWidth = 1;
      for (var ti = 0; ti < nodes.length; ti++) {
        for (var tj = ti + 1; tj < nodes.length; tj++) {
          var ta = nodes[ti], tb = nodes[tj];
          var tdx = tb.x - ta.x, tdy = tb.y - ta.y;
          var td2 = tdx * tdx + tdy * tdy;
          if (td2 < 62500) {
            var td = Math.sqrt(td2);
            var hot = ta.hovered || tb.hovered || ta.active || tb.active;
            var hc = (ta.hovered || ta.active) ? hr[ta.hue] : hr[tb.hue];
            var al = (1 - td / 250) * (hot ? 0.42 : 0.12);
            ctx.strokeStyle = 'rgba(' + (hot ? hc : ir) + ',' + al.toFixed(3) + ')';
            ctx.beginPath();
            ctx.moveTo(ta.x, ta.y);
            ctx.lineTo(tb.x, tb.y);
            ctx.stroke();
          }
        }
      }

      /* ambient particle-to-particle and particle-to-tag filaments */
      for (var pi = 0; pi < particles.length; pi++) {
        var pa = particles[pi];
        for (var pj = pi + 1; pj < particles.length; pj++) {
          var pb = particles[pj];
          var ddx = pb.x - pa.x, ddy = pb.y - pa.y;
          var dd2 = ddx * ddx + ddy * ddy;
          if (dd2 < 6800) {
            var alP = (1 - Math.sqrt(dd2) / 82) * 0.11;
            ctx.strokeStyle = 'rgba(' + ir + ',' + alP.toFixed(3) + ')';
            ctx.beginPath();
            ctx.moveTo(pa.x, pa.y);
            ctx.lineTo(pb.x, pb.y);
            ctx.stroke();
          }
        }
        for (var tk = 0; tk < nodes.length; tk++) {
          var tn = nodes[tk];
          var isHot = tn.hovered || tn.active;
          var reach = isHot ? 175 : 126;
          var ndx = tn.x - pa.x, ndy = tn.y - pa.y;
          var nd2 = ndx * ndx + ndy * ndy;
          if (nd2 < reach * reach) {
            var alN = (1 - Math.sqrt(nd2) / reach) * (isHot ? 0.48 : 0.18);
            ctx.strokeStyle = 'rgba(' + hr[tn.hue] + ',' + alN.toFixed(3) + ')';
            ctx.beginPath();
            ctx.moveTo(pa.x, pa.y);
            ctx.lineTo(tn.x, tn.y);
            ctx.stroke();
          }
        }
      }

      /* draw orbital rings around active / hovered tags */
      for (var oi = 0; oi < nodes.length; oi++) {
        var on = nodes[oi];
        if (on.hovered || on.active) {
          var rad = Math.max(on.w, on.h) * 0.56 + 10 + Math.sin(t * 2.2) * 2.5;
          ctx.save();
          ctx.translate(on.x, on.y);
          ctx.rotate(t * 0.32);
          ctx.setLineDash([5, 7]);
          ctx.strokeStyle = 'rgba(' + hr[on.hue] + ',0.56)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(0, 0, rad, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }

      /* draw ambient particles */
      for (var di = 0; di < particles.length; di++) {
        var dp = particles[di];
        var tw = 0.55 + 0.45 * Math.sin(t * 1.7 + dp.phase);
        var pal = dp.tinted ? (0.48 + 0.4 * tw) : (0.18 + 0.22 * tw);
        ctx.fillStyle = 'rgba(' + (dp.tinted ? hr[dp.hue] : ir) + ',' + pal.toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(dp.x, dp.y, dp.r, 0, Math.PI * 2);
        ctx.fill();
      }

      /* draw click burst sparks */
      for (var si = sparks.length - 1; si >= 0; si--) {
        var spk = sparks[si];
        spk.x += spk.vx * dt;
        spk.y += spk.vy * dt;
        spk.vx *= 0.92;
        spk.vy *= 0.92;
        spk.life -= dt * 1.55;
        if (spk.life <= 0) {
          sparks.splice(si, 1);
          continue;
        }
        ctx.fillStyle = 'rgba(' + hr[spk.hue] + ',' + Math.max(0, spk.life * 0.9).toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(spk.x, spk.y, spk.r * (0.5 + spk.life * 0.6), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    function loop(now) {
      var dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;
      drawFrame(now, dt);
      if (visible && !document.hidden && (!reduced || sparks.length)) {
        requestAnimationFrame(loop);
      } else {
        running = false;
      }
    }

    function kick() {
      if (running) return;
      if (reduced && !sparks.length) {
        drawFrame(performance.now(), 0.016);
        return;
      }
      running = true;
      last = performance.now();
      requestAnimationFrame(loop);
    }

    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        visible = entries[0].isIntersecting;
        if (visible) kick();
      }, { rootMargin: '80px' }).observe(stage);
    }
    var rTimer;
    window.addEventListener('resize', function () {
      clearTimeout(rTimer);
      rTimer = setTimeout(function () {
        measureStage(false);
        if (reduced) drawFrame(performance.now(), 0.016);
      }, 150);
    });
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && visible) kick();
    });

    syncActive();
    kick();
    return { syncActive: syncActive };
  }

  /* ---------- notes archive ---------- */
  function initNotes() {
    var list = qs('#notes-list');
    if (!list) return;
    var countEl = qs('#notes-count');
    var searchEl = qs('#notes-search');
    var activeBox = qs('#active-filter');
    var activeName = qs('#active-tag-name');
    var clearBtn = qs('#clear-tag-btn');
    var viewAllBtn = qs('#cosmos-view-all');
    var resultsDeck = qs('#notes-results');
    list.innerHTML = skeletonRows(7);

    loadIndex().then(function (index) {
      updateCounters(index);
      var notes = index.notes || [];
      var tags = allTags(notes);
      var rendered = false;
      var cosmos = null;

      function resolveTagKey(raw) {
        if (!raw) return '';
        var low = String(raw).trim().replace(/^#/, '').toLowerCase();
        var found = tags.find(function (t) {
          return t.key === low || t.label.toLowerCase() === low;
        });
        return found ? found.key : '';
      }

      var initialParam = new URLSearchParams(window.location.search).get('tag');
      state.tag = resolveTagKey(initialParam);

      function syncFilterBanner() {
        if (!activeBox || !activeName) return;
        if (!state.tag) {
          activeBox.hidden = true;
          return;
        }
        var found = tags.find(function (t) { return t.key === state.tag; });
        activeName.textContent = '#' + (found ? found.label : state.tag) + (found ? ' · ' + found.count : '');
        activeBox.hidden = false;
      }

      function setTag(nextKey, shouldScroll, pushHistory) {
        state.tag = nextKey || '';
        syncFilterBanner();
        if (cosmos) cosmos.syncActive();
        if (pushHistory !== false && window.history && history.pushState) {
          var found = tags.find(function (t) { return t.key === state.tag; });
          var url = new URL(window.location.href);
          if (found) url.searchParams.set('tag', found.label);
          else url.searchParams.delete('tag');
          history.pushState({ tag: state.tag }, '', url.pathname + url.search);
        }
        renderList();
        if (shouldScroll && resultsDeck) {
          var rm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
          resultsDeck.scrollIntoView({ behavior: rm ? 'auto' : 'smooth', block: 'start' });
        }
      }

      cosmos = initTagCosmos(tags, function () { return state.tag; }, function (key, jump) {
        setTag(key, jump, true);
      });

      if (clearBtn) {
        clearBtn.addEventListener('click', function () {
          setTag('', false, true);
        });
      }

      if (viewAllBtn && resultsDeck) {
        viewAllBtn.addEventListener('click', function (e) {
          e.preventDefault();
          var rm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
          resultsDeck.scrollIntoView({ behavior: rm ? 'auto' : 'smooth', block: 'start' });
        });
      }

      window.addEventListener('popstate', function () {
        var q = new URLSearchParams(window.location.search).get('tag');
        setTag(resolveTagKey(q), false, false);
      });

      if (searchEl) {
        searchEl.addEventListener('input', function () {
          state.keyword = searchEl.value.trim().toLowerCase();
          renderList();
        });
      }

      var sortBtns = Array.prototype.slice.call(document.querySelectorAll('.sort-btn[data-sort]'));
      sortBtns.forEach(function (btn) {
        btn.addEventListener('click', function () {
          var mode = btn.getAttribute('data-sort') || 'newest';
          state.sort = mode;
          sortBtns.forEach(function (b) {
            var active = b === btn;
            b.classList.toggle('active', active);
            b.setAttribute('aria-pressed', String(active));
          });
          renderList();
        });
      });

      function renderList() {
        var filtered = notes.filter(function (note) {
          var labels = uniqueTags(note).map(function (t) { return t.toLowerCase(); });
          if (state.tag && labels.indexOf(state.tag) === -1) return false;
          if (!state.keyword) return true;
          var haystack = [note.title, note.description, labels.join(' ')].join(' ').toLowerCase();
          return haystack.indexOf(state.keyword) !== -1;
        });
        if (state.sort === 'oldest') {
          filtered = filtered.slice().reverse();
        } else if (state.sort === 'shortest') {
          filtered = filtered.slice().sort(function (a, b) {
            return (a.readingMinutes || 1) - (b.readingMinutes || 1) || (a.date < b.date ? 1 : -1);
          });
        }
        if (countEl) countEl.textContent = String(filtered.length);
        if (!filtered.length) {
          list.innerHTML = '<div class="empty-box">没有匹配的笔记，换个关键词或标签试试。</div>';
          return;
        }
        var html = '';
        var year = null;
        filtered.forEach(function (note, i) {
          if (state.sort !== 'shortest') {
            var y = String(note.date || '').slice(0, 4) || '----';
            if (y !== year) {
              year = y;
              var n = filtered.filter(function (x) { return String(x.date || '').slice(0, 4) === y; }).length;
              html += '<div class="year-sep"><b>' + escapeHtml(y) + '</b><span class="label"><b>' + n + '</b> NOTES</span></div>';
            }
          }
          var ord = state.sort === 'shortest'
            ? String(i + 1).padStart(2, '0')
            : String(notes.indexOf(note) === -1 ? i + 1 : notes.length - notes.indexOf(note)).padStart(2, '0');
          html += rowMarkup(note, ord, Math.min(i, 8) * 45, rendered);
        });
        list.innerHTML = html;
        rendered = true;
        if (window.ZiyunUI) window.ZiyunUI.enhance(list);
      }

      syncFilterBanner();
      renderList();
      if (state.tag && resultsDeck) {
        setTimeout(function () {
          resultsDeck.scrollIntoView({ behavior: 'auto', block: 'start' });
        }, 80);
      }
    }).catch(function (error) {
      renderError(list, '笔记加载失败', error.message);
    });
  }

  /* ---------- single note ---------- */
  function initNote() {
    var content = qs('#note-content');
    if (!content) return;
    var params = new URLSearchParams(window.location.search);
    var path = params.get('p');
    var slug = params.get('slug');

    loadIndex().then(function (index) {
      var note = null;
      if (path) {
        note = (index.notes || []).find(function (n) { return n.path === path; });
      } else if (slug) {
        note = (index.notes || []).find(function (n) { return n.slug === slug; });
      }
      if (!note) throw new Error('没有找到这篇笔记，可能尚未标记为 #blog 或已移动位置。');

      updateCounters(index);
      document.title = note.title + ' · ziyun/notes';
      var desc = qs('meta[name="description"]');
      if (desc) desc.setAttribute('content', note.description);

      qs('#note-title').textContent = note.title;
      qs('#note-desc').textContent = note.description;
      var tagsEl = qs('#note-tags');
      if (tagsEl) {
        tagsEl.innerHTML = uniqueTags(note).map(function (tag) {
          return '<a class="tag" href="notes.html?tag=' + encodeURIComponent(tag) + '" data-title="' + escapeHtml(tag) + '">#' + escapeHtml(tag) + '</a>';
        }).join('') + '<span class="tag warm">Obsidian 同步</span>';
      }
      var dateEl = qs('#note-date');
      if (dateEl) {
        dateEl.setAttribute('datetime', note.date);
        dateEl.textContent = formatDate(note.date);
      }
      var readingEl = qs('#note-reading');
      if (readingEl) readingEl.textContent = '约 ' + (note.readingMinutes || 1) + ' 分钟';

      var sourceUrl = 'https://github.com/' + NOTES_REPO.owner + '/' + NOTES_REPO.name + '/blob/' + NOTES_REPO.branch + '/' + encodePath(note.path);
      var sourceEl = qs('#note-source');
      if (sourceEl) sourceEl.setAttribute('href', sourceUrl);
      var sourcePathEl = qs('#note-source-path');
      if (sourcePathEl) {
        sourcePathEl.setAttribute('href', sourceUrl);
        sourcePathEl.textContent = note.path;
      }

      content.innerHTML = '<div class="loading-line">正在读取笔记正文…</div>';
      return fetchMarkdown(note.path, index.generatedAt).then(function (markdown) {
        var parsed = splitFrontmatter(markdown);
        var prepared = transformObsidian(parsed.body, note, index);
        content.innerHTML = renderMarkdown(prepared);
        content.classList.add('note-enter');
        postProcess(content, note, index);
        buildToc(content, qs('#note-toc'));
        addHeadingAnchors(content);
        renderNeighbor(note, index);
        if (window.ZiyunUI) window.ZiyunUI.enhance(content);
      });
    }).catch(function (error) {
      qs('#note-title').textContent = '笔记加载失败';
      qs('#note-desc').textContent = '';
      content.innerHTML = '';
      renderError(content, '无法读取这篇笔记', error.message);
    });
  }

  function neighborCardMarkup(item, dir) {
    var isPrev = dir === 'prev';
    if (!item) {
      return '<a class="next-post neighbor-card ' + (isPrev ? 'is-prev' : 'is-next') + '" href="notes.html" data-cursor="LIST">' +
        '<div><span>回到列表</span><strong>浏览全部笔记</strong></div>' +
        '<span class="arrow" aria-hidden="true">' + (isPrev ? '←' : '↗') + '</span>' +
      '</a>';
    }
    return '<a class="next-post neighbor-card ' + (isPrev ? 'is-prev' : 'is-next') + '" href="' + noteHref(item) + '" data-cursor="' + (isPrev ? 'PREV' : 'NEXT') + '" data-title="' + escapeHtml(item.title) + '">' +
      '<div><span>' + (isPrev ? '← 上一篇' : '下一篇 →') + '</span><strong>' + escapeHtml(item.title) + '</strong></div>' +
      '<span class="arrow" aria-hidden="true">' + (isPrev ? '↙' : '↗') + '</span>' +
    '</a>';
  }

  function renderNeighbor(note, index) {
    var slot = qs('#post-neighbors');
    if (!slot) return;
    var notes = index.notes || [];
    var pos = notes.findIndex(function (n) { return n.path === note.path; });
    var prev = pos > 0 ? notes[pos - 1] : null;
    var next = pos >= 0 && pos < notes.length - 1 ? notes[pos + 1] : null;
    slot.innerHTML = neighborCardMarkup(prev, 'prev') + neighborCardMarkup(next, 'next');
  }

  function init() {
    var page = document.body.getAttribute('data-page');
    if (document.querySelector('[data-note-count]')) {
      loadIndex().then(updateCounters).catch(function () {});
    }
    if (page === 'home') initHome();
    else if (page === 'notes') initNotes();
    else if (page === 'note') initNote();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
