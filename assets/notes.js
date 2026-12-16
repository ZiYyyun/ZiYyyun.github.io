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
    tag: ''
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

  function fetchMarkdown(path) {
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
    var lines = String(body || '').split(/\r?\n/).filter(function (line) {
      return !isTagOnlyLine(line);
    });
    var text = lines.join('\n');

    text = text.replace(/%%[\s\S]*?%%/g, '');
    text = text.replace(/!\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]/g, function (_match, target, alias) {
      var name = String(target).trim();
      var file = index.assets[String(name.split('/').pop()).toLowerCase()];
      var label = alias || name.split('/').pop();
      if (!file) {
        return '\n\n<span class="missing-asset">原图未随笔记同步：' + escapeHtml(label) + '</span>\n\n';
      }
      if (!imageExt.test(file)) {
        return '[' + label + '](' + rawUrl(file) + ')';
      }
      return '![' + label.replace(/\]/g, '') + '](' + rawUrl(file) + ')';
    });

    text = text.replace(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]/g, function (_match, target, alias) {
      var name = String(target).trim();
      var label = alias || name.split('/').pop().replace(/\.md$/i, '');
      var found = findNoteByTarget(index, name);
      if (found) {
        return '[' + label + '](note.html?p=' + encodeURIComponent(found.path) + ')';
      }
      return label;
    });

    return text;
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

  function renderMarkdown(markdown) {
    var html = window.marked.parse(markdown, { gfm: true, breaks: false, headerIds: false, mangle: false });
    return sanitize(html);
  }

  function postProcess(rootEl, note, index) {
    rootEl.querySelectorAll('img').forEach(function (img) {
      img.loading = 'lazy';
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
    });

    rootEl.querySelectorAll('blockquote').forEach(function (quote) {
      var first = quote.querySelector('p');
      if (!first) return;
      var match = first.textContent.match(/^\[!([A-Za-z]+)\][+-]?\s*(.*)$/);
      if (!match) return;
      var type = match[1].toLowerCase();
      var title = match[2].trim();
      quote.classList.add('callout', 'callout-' + type);
      first.textContent = '';
      var strong = document.createElement('strong');
      strong.className = 'callout-title';
      strong.textContent = title || type.charAt(0).toUpperCase() + type.slice(1);
      first.appendChild(strong);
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

    if (window.hljs) {
      rootEl.querySelectorAll('pre code').forEach(function (block) {
        try { window.hljs.highlightElement(block); } catch (e) {}
      });
    }
  }

  function buildToc(rootEl, tocList) {
    if (!tocList) return;
    var headings = rootEl.querySelectorAll('h2, h3');
    tocList.innerHTML = '';
    headings.forEach(function (heading) {
      var li = document.createElement('li');
      if (heading.tagName === 'H3') li.className = 'toc-sub';
      var a = document.createElement('a');
      a.href = '#' + heading.id;
      a.textContent = heading.textContent;
      li.appendChild(a);
      tocList.appendChild(li);
    });
    var aside = tocList.closest('.article-aside');
    if (!headings.length && aside) aside.style.display = 'none';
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
    var list = qs('#home-rows');
    if (!list) return;
    list.innerHTML = skeletonRows(6);

    loadIndex().then(function (index) {
      updateCounters(index);
      var notes = index.notes || [];
      if (!notes.length) {
        renderError(list, '还没有已发布的笔记', '在 Obsidian 笔记仓库中给笔记加上 #blog 标签，索引会自动更新。');
        return;
      }
      var shown = notes.slice(0, 8);
      list.innerHTML = shown.map(function (note, i) {
        return rowMarkup(note, String(notes.length - i).padStart(2, '0'), i * 60);
      }).join('') +
        '<a class="row big reveal" href="notes.html" data-cursor="ALL" data-title="全部笔记">' +
          '<span class="row-num">→</span>' +
          '<span class="row-main"><span class="row-title">浏览全部 ' + notes.length + ' 篇笔记</span></span>' +
          '<span class="row-tags"></span><span class="row-date"></span>' +
          '<span class="row-arrow" aria-hidden="true">↗</span>' +
        '</a>';

      if (window.ZiyunUI) {
        var tags = allTags(notes).map(function (t) { return t.label; });
        var words = tags.slice(0, 12);
        if (words.length >= 4) window.ZiyunUI.initMarquee(words);
        window.ZiyunUI.enhance(document);
      }
    }).catch(function (error) {
      renderError(list, '笔记加载失败', error.message);
    });
  }

  /* ---------- notes archive ---------- */
  function initNotes() {
    var list = qs('#notes-list');
    if (!list) return;
    var countEl = qs('#notes-count');
    var filterEl = qs('#tag-filter');
    var searchEl = qs('#notes-search');
    list.innerHTML = skeletonRows(7);

    loadIndex().then(function (index) {
      updateCounters(index);
      var notes = index.notes || [];
      var tags = allTags(notes);
      var rendered = false;

      if (filterEl) {
        filterEl.innerHTML = '<button type="button" class="chip active" data-tag="">全部 <em>' + notes.length + '</em></button>' +
          tags.map(function (tag) {
            return '<button type="button" class="chip" data-tag="' + escapeHtml(tag.key) + '">' + escapeHtml(tag.label) + ' <em>' + tag.count + '</em></button>';
          }).join('');
        filterEl.addEventListener('click', function (e) {
          var btn = e.target.closest('.chip');
          if (!btn) return;
          state.tag = btn.getAttribute('data-tag') || '';
          filterEl.querySelectorAll('.chip').forEach(function (c) { c.classList.remove('active'); });
          btn.classList.add('active');
          renderList();
        });
      }

      if (searchEl) {
        searchEl.addEventListener('input', function () {
          state.keyword = searchEl.value.trim().toLowerCase();
          renderList();
        });
      }

      function renderList() {
        var filtered = notes.filter(function (note) {
          var labels = uniqueTags(note).map(function (t) { return t.toLowerCase(); });
          if (state.tag && labels.indexOf(state.tag) === -1) return false;
          if (!state.keyword) return true;
          var haystack = [note.title, note.description, labels.join(' ')].join(' ').toLowerCase();
          return haystack.indexOf(state.keyword) !== -1;
        });
        if (countEl) countEl.textContent = String(filtered.length);
        if (!filtered.length) {
          list.innerHTML = '<div class="empty-box">没有匹配的笔记，换个关键词试试。</div>';
          return;
        }
        var html = '';
        var year = null;
        filtered.forEach(function (note, i) {
          var y = String(note.date || '').slice(0, 4) || '----';
          if (y !== year) {
            year = y;
            var n = filtered.filter(function (x) { return String(x.date || '').slice(0, 4) === y; }).length;
            html += '<div class="year-sep"><b>' + escapeHtml(y) + '</b><span class="label"><b>' + n + '</b> NOTES</span></div>';
          }
          html += rowMarkup(note, String(notes.indexOf(note) === -1 ? i + 1 : notes.length - notes.indexOf(note)).padStart(2, '0'), Math.min(i, 8) * 45, rendered);
        });
        list.innerHTML = html;
        rendered = true;
        if (window.ZiyunUI) window.ZiyunUI.enhance(list);
      }

      renderList();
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
          return '<span class="tag">' + escapeHtml(tag) + '</span>';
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
      return fetchMarkdown(note.path).then(function (markdown) {
        var parsed = splitFrontmatter(markdown);
        var prepared = transformObsidian(parsed.body, note, index);
        content.innerHTML = renderMarkdown(prepared);
        content.classList.add('note-enter');
        postProcess(content, note, index);
        buildToc(content, qs('#note-toc'));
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

  function renderNeighbor(note, index) {
    var slot = qs('#next-post');
    if (!slot) return;
    var notes = index.notes || [];
    var pos = notes.findIndex(function (n) { return n.path === note.path; });
    var neighbor = pos >= 0 ? notes[pos + 1] : null;
    if (!neighbor) {
      slot.href = 'notes.html';
      slot.innerHTML = '<div><span>回到列表</span><strong>浏览全部笔记</strong></div><span class="arrow">↗</span>';
      return;
    }
    slot.href = 'note.html?p=' + encodeURIComponent(neighbor.path);
    slot.innerHTML = '<div><span>下一篇</span><strong>' + escapeHtml(neighbor.title) + '</strong></div><span class="arrow">↗</span>';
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
