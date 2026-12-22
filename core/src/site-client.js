(function () {
  'use strict';

  var root = document.documentElement;
  var body = document.body;

  /* ---------- Theme ---------- */
  function applyTheme(theme) {
    root.dataset.theme = theme === 'dark' ? 'dark' : 'light';
    try {
      localStorage.setItem('daily-theme', root.dataset.theme);
    } catch (error) {
      /* ignore */
    }
    var toggles = document.querySelectorAll('[data-theme-toggle]');
    toggles.forEach(function (button) {
      var isDark = root.dataset.theme === 'dark';
      button.setAttribute('aria-label', isDark ? 'Switch to light mode' : 'Switch to dark mode');
      button.setAttribute('title', isDark ? 'Switch to light mode' : 'Switch to dark mode');
      button.setAttribute('aria-pressed', isDark ? 'true' : 'false');
    });
  }

  document.querySelectorAll('[data-theme-toggle]').forEach(function (button) {
    button.addEventListener('click', function () {
      applyTheme(root.dataset.theme === 'dark' ? 'light' : 'dark');
    });
  });
  applyTheme(root.dataset.theme || 'light');

  /* ---------- Mobile navigation ---------- */
  var nav = document.getElementById('site-nav');
  var menuButton = document.querySelector('[data-menu-toggle]');
  if (nav && menuButton) {
    menuButton.addEventListener('click', function (event) {
      event.stopPropagation();
      var open = nav.classList.toggle('is-open');
      menuButton.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    document.addEventListener('click', function (event) {
      if (!nav.classList.contains('is-open')) return;
      if (nav.contains(event.target) || menuButton.contains(event.target)) return;
      nav.classList.remove('is-open');
      menuButton.setAttribute('aria-expanded', 'false');
    });
  }

  /* ---------- Copy code ---------- */
  document.addEventListener('click', function (event) {
    var button = event.target.closest ? event.target.closest('[data-copy-code]') : null;
    if (!button) return;
    var block = button.closest('.code-block');
    var code = block ? block.querySelector('code') : null;
    if (!code) return;
    var text = code.innerText;
    var done = function () {
      button.textContent = 'Copied';
      button.classList.add('is-copied');
      window.setTimeout(function () {
        button.textContent = 'Copy';
        button.classList.remove('is-copied');
      }, 1600);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(function () {
        fallbackCopy(text, done);
      });
    } else {
      fallbackCopy(text, done);
    }
  });

  function fallbackCopy(text, done) {
    var area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    try {
      document.execCommand('copy');
      done();
    } catch (error) {
      /* ignore */
    }
    document.body.removeChild(area);
  }

  /* ---------- Reading progress ---------- */
  var progressBar = document.getElementById('read-progress');
  var article = document.querySelector('.post-body');
  if (progressBar && article) {
    var ticking = false;
    var updateProgress = function () {
      ticking = false;
      var rect = article.getBoundingClientRect();
      var viewport = window.innerHeight || root.clientHeight;
      var total = rect.height - viewport * 0.55;
      var scrolled = -rect.top + viewport * 0.25;
      var ratio = total > 0 ? Math.min(1, Math.max(0, scrolled / total)) : 1;
      progressBar.style.width = (ratio * 100).toFixed(2) + '%';
    };
    window.addEventListener('scroll', function () {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(updateProgress);
      }
    }, { passive: true });
    window.addEventListener('resize', updateProgress, { passive: true });
    updateProgress();
  }

  /* ---------- TOC active heading ---------- */
  var tocLinks = Array.prototype.slice.call(document.querySelectorAll('.post-toc a[href^="#"]'));
  if (tocLinks.length) {
    var headings = tocLinks
      .map(function (link) {
        var id = decodeURIComponent(link.getAttribute('href').slice(1));
        return document.getElementById(id);
      })
      .filter(Boolean);
    var tocTicking = false;
    var updateToc = function () {
      tocTicking = false;
      var current = null;
      for (var i = 0; i < headings.length; i += 1) {
        if (headings[i].getBoundingClientRect().top <= 150) current = headings[i];
        else break;
      }
      if (!current && headings.length) current = headings[0];
      if (!current) return;
      var activeId = current.id;
      tocLinks.forEach(function (link) {
        var id = decodeURIComponent(link.getAttribute('href').slice(1));
        link.classList.toggle('is-active', id === activeId);
      });
    };
    window.addEventListener('scroll', function () {
      if (!tocTicking) {
        tocTicking = true;
        window.requestAnimationFrame(updateToc);
      }
    }, { passive: true });
    updateToc();
  }

  /* ---------- Search ---------- */
  var dialog = document.getElementById('search-dialog');
  var input = document.getElementById('search-input');
  var resultsBox = document.getElementById('search-results');
  var indexUrl = body.dataset.searchIndex || '/search.json';
  var indexData = null;
  var indexPromise = null;
  var selectedIndex = -1;
  var currentResults = [];

  function loadIndex() {
    if (indexData) return Promise.resolve(indexData);
    if (!indexPromise) {
      indexPromise = fetch(indexUrl, { headers: { Accept: 'application/json' } })
        .then(function (response) {
          if (!response.ok) throw new Error('HTTP ' + response.status);
          return response.json();
        })
        .then(function (data) {
          indexData = Array.isArray(data) ? data : [];
          return indexData;
        })
        .catch(function (error) {
          indexPromise = null;
          throw error;
        });
    }
    return indexPromise;
  }

  function openSearch() {
    if (!dialog) return;
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
    window.setTimeout(function () {
      if (input) {
        input.focus();
        input.select();
      }
    }, 20);
    loadIndex().catch(function () {});
  }

  function closeSearch() {
    if (!dialog) return;
    if (typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
  }

  document.querySelectorAll('[data-search-open]').forEach(function (button) {
    button.addEventListener('click', function (event) {
      event.preventDefault();
      openSearch();
    });
  });

  document.querySelectorAll('[data-search-close]').forEach(function (button) {
    button.addEventListener('click', closeSearch);
  });

  if (dialog) {
    dialog.addEventListener('click', function (event) {
      if (event.target === dialog) closeSearch();
    });
    dialog.addEventListener('close', function () {
      if (nav) nav.classList.remove('is-open');
    });
  }

  document.addEventListener('keydown', function (event) {
    var target = event.target;
    var tag = target && target.tagName ? target.tagName.toLowerCase() : '';
    var typing = tag === 'input' || tag === 'textarea' || (target && target.isContentEditable);
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      if (dialog && dialog.open) closeSearch();
      else openSearch();
      return;
    }
    if (event.key === '/' && !typing && !(dialog && dialog.open)) {
      event.preventDefault();
      openSearch();
    }
  });

  function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function tokenize(query) {
    return query
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
  }

  function highlightInto(container, text, tokens) {
    if (!tokens.length) {
      container.textContent = text;
      return;
    }
    var pattern = new RegExp('(' + tokens.map(escapeRegExp).join('|') + ')', 'ig');
    var parts = String(text).split(pattern);
    for (var i = 0; i < parts.length; i += 1) {
      if (!parts[i]) continue;
      if (i % 2 === 1) {
        var markEl = document.createElement('mark');
        markEl.textContent = parts[i];
        container.appendChild(markEl);
      } else {
        container.appendChild(document.createTextNode(parts[i]));
      }
    }
  }

  function makeSnippet(item, tokens) {
    var content = item.content || '';
    var lower = content.toLowerCase();
    var pos = -1;
    for (var i = 0; i < tokens.length; i += 1) {
      var found = lower.indexOf(tokens[i]);
      if (found !== -1 && (pos === -1 || found < pos)) pos = found;
    }
    if (pos === -1) return item.excerpt || content.slice(0, 120);
    var start = Math.max(0, pos - 38);
    var end = Math.min(content.length, pos + 88);
    return (start > 0 ? '…' : '') + content.slice(start, end) + (end < content.length ? '…' : '');
  }

  function searchItems(query) {
    var tokens = tokenize(query);
    if (!tokens.length) return [];
    var scored = [];
    for (var i = 0; i < indexData.length; i += 1) {
      var item = indexData[i];
      var title = String(item.title || '').toLowerCase();
      var tags = String((item.tags || []).join(' ')).toLowerCase();
      var haystack = title + ' ' + tags + ' ' + String(item.content || '').toLowerCase();
      var ok = true;
      var score = 0;
      for (var t = 0; t < tokens.length; t += 1) {
        var token = tokens[t];
        if (haystack.indexOf(token) === -1) {
          ok = false;
          break;
        }
        if (title.indexOf(token) !== -1) score += 12;
        if (tags.indexOf(token) !== -1) score += 5;
        var first = haystack.indexOf(token);
        if (first !== -1) score += Math.max(0, 4 - first / 300);
      }
      if (ok) scored.push({ item: item, score: score });
    }
    scored.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return String(b.item.date || '').localeCompare(String(a.item.date || ''));
    });
    return scored.slice(0, 12).map(function (entry) {
      return entry.item;
    });
  }

  function setSelected(index) {
    var nodes = resultsBox ? resultsBox.querySelectorAll('.search-result') : [];
    if (!nodes.length) {
      selectedIndex = -1;
      return;
    }
    selectedIndex = (index + nodes.length) % nodes.length;
    nodes.forEach(function (node, i) {
      var active = i === selectedIndex;
      node.classList.toggle('is-selected', active);
      node.setAttribute('aria-selected', active ? 'true' : 'false');
      if (active) node.scrollIntoView({ block: 'nearest' });
    });
  }

  function renderResults(query) {
    if (!resultsBox) return;
    resultsBox.textContent = '';
    selectedIndex = -1;
    var tokens = tokenize(query);
    if (!indexData) {
      var loading = document.createElement('p');
      loading.className = 'search-empty';
      loading.textContent = 'Loading index…';
      resultsBox.appendChild(loading);
      return;
    }
    if (!tokens.length) {
      var hint = document.createElement('p');
      hint.className = 'search-hint';
      hint.textContent = 'Type to search titles, tags, and text.';
      resultsBox.appendChild(hint);
      return;
    }
    currentResults = searchItems(query);
    if (!currentResults.length) {
      var empty = document.createElement('p');
      empty.className = 'search-empty';
      empty.textContent = 'No entries found for “' + query.trim() + '”.';
      resultsBox.appendChild(empty);
      return;
    }
    currentResults.forEach(function (item) {
      var link = document.createElement('a');
      link.className = 'search-result';
      link.href = item.url;
      link.setAttribute('role', 'option');
      link.setAttribute('aria-selected', 'false');

      var top = document.createElement('span');
      top.className = 'search-result-top';
      var title = document.createElement('span');
      title.className = 'search-result-title';
      highlightInto(title, item.title || 'Untitled', tokens);
      var date = document.createElement('span');
      date.className = 'search-result-date';
      date.textContent = item.date || '';
      top.appendChild(title);
      top.appendChild(date);

      var excerpt = document.createElement('span');
      excerpt.className = 'search-result-excerpt';
      highlightInto(excerpt, makeSnippet(item, tokens), tokens);

      link.appendChild(top);
      link.appendChild(excerpt);
      resultsBox.appendChild(link);
    });
  }

  var searchTimer = null;
  function scheduleSearch() {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(function () {
      if (!input) return;
      var query = input.value;
      if (!indexData) {
        loadIndex()
          .then(function () {
            renderResults(query);
          })
          .catch(function () {
            if (resultsBox) {
              resultsBox.textContent = '';
              var error = document.createElement('p');
              error.className = 'search-empty';
              error.textContent = 'Search index is unavailable. Refresh the page and try again.';
              resultsBox.appendChild(error);
            }
          });
      } else {
        renderResults(query);
      }
    }, 70);
  }

  if (input && resultsBox) {
    input.addEventListener('input', scheduleSearch);
    input.addEventListener('focus', function () {
      if (indexData && !input.value.trim()) renderResults('');
    });
    input.addEventListener('keydown', function (event) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setSelected(selectedIndex + 1);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        setSelected(selectedIndex - 1);
      } else if (event.key === 'Enter') {
        var nodes = resultsBox.querySelectorAll('.search-result');
        var target = nodes[selectedIndex >= 0 ? selectedIndex : 0];
        if (target) {
          event.preventDefault();
          closeSearch();
          window.location.href = target.href;
        }
      }
    });
    loadIndex()
      .then(function () {
        renderResults(input.value);
      })
      .catch(function () {});
  }
})();
