(function () {
  'use strict';

  var root = document.documentElement;
  var body = document.body;
  var THEME_KEY = 'daily-theme';
  var LANG_KEY = 'daily-lang';
  var STRINGS = typeof SITE_STRINGS !== 'undefined' ? SITE_STRINGS : { en: {}, zh: {} };
  var THEME_COLORS = { light: '#fbfbf9', dark: '#0e0e0d' };
  var currentLang = root.dataset.lang === 'zh' ? 'zh' : 'en';

  /* ---------- Translation helpers ---------- */

  function lookup(dict, key) {
    var parts = String(key).split('.');
    var value = dict;
    for (var i = 0; i < parts.length; i += 1) {
      if (value && typeof value === 'object') value = value[parts[i]];
      else return undefined;
    }
    return value;
  }

  function interpolate(template, vars) {
    return String(template).replace(/\{(\w+)\}/g, function (match, name) {
      return vars && vars[name] !== undefined && vars[name] !== null ? String(vars[name]) : match;
    });
  }

  function translate(lang, key, vars) {
    var dict = STRINGS[lang] || STRINGS.en || {};
    var value = lookup(dict, key);
    if (value === undefined && lang !== 'en') value = lookup(STRINGS.en || {}, key);
    if (typeof value === 'string') return interpolate(value, vars);
    if (value && typeof value === 'object') {
      var form = value.other !== undefined ? value.other : value.one;
      if (typeof form === 'string') return interpolate(form, vars);
    }
    return String(key);
  }

  function translatePlural(lang, key, count, vars) {
    var dict = STRINGS[lang] || STRINGS.en || {};
    var value = lookup(dict, key);
    if (value === undefined && lang !== 'en') value = lookup(STRINGS.en || {}, key);
    var merged = { count: count };
    if (vars) {
      for (var name in vars) {
        if (Object.prototype.hasOwnProperty.call(vars, name)) merged[name] = vars[name];
      }
    }
    if (value && typeof value === 'object') {
      var form =
        Number(count) === 1
          ? value.one !== undefined
            ? value.one
            : value.other
          : value.other !== undefined
            ? value.other
            : value.one;
      if (typeof form === 'string') return interpolate(form, merged);
    }
    if (typeof value === 'string') return interpolate(value, merged);
    return String(key);
  }

  function t(key, vars) {
    return translate(currentLang, key, vars);
  }

  /* ---------- Dates ---------- */

  var MONTHS_EN = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];
  var MONTHS_SHORT_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var WEEKDAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var WEEKDAYS_ZH = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

  function dateInfo(value) {
    var match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''));
    if (!match) return null;
    var year = Number(match[1]);
    var month = Number(match[2]);
    var day = Number(match[3]);
    var date = new Date(year, month - 1, day);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
    return { year: year, month: month, day: day, weekdayIndex: date.getDay() };
  }

  function formatDate(value, format, lang) {
    var p = dateInfo(value);
    if (!p) return String(value || '');
    if (lang === 'zh') {
      switch (format) {
        case 'weekdayDate':
          return p.year + '年' + p.month + '月' + p.day + '日 ' + WEEKDAYS_ZH[p.weekdayIndex];
        case 'monthDay':
          return p.month + '月' + p.day + '日';
        case 'monthYear':
        case 'monthYearShort':
          return p.year + '年' + p.month + '月';
        default:
          return p.year + '年' + p.month + '月' + p.day + '日';
      }
    }
    switch (format) {
      case 'weekdayDate':
        return WEEKDAYS_EN[p.weekdayIndex] + ', ' + MONTHS_EN[p.month - 1] + ' ' + p.day + ', ' + p.year;
      case 'monthDay':
        return MONTHS_SHORT_EN[p.month - 1] + ' ' + p.day;
      case 'monthYear':
        return MONTHS_EN[p.month - 1] + ' ' + p.year;
      case 'monthYearShort':
        return MONTHS_SHORT_EN[p.month - 1] + ' ' + p.year;
      default:
        return MONTHS_SHORT_EN[p.month - 1] + ' ' + p.day + ', ' + p.year;
    }
  }

  /* ---------- Applying translations ---------- */

  function readVars(el) {
    var raw = el.getAttribute('data-i18n-vars');
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch (error) {
      return null;
    }
  }

  function prepareVars(el, lang) {
    var vars = readVars(el);
    if (!vars) return null;
    var dateFormat = el.getAttribute('data-date-format');
    if (dateFormat) {
      Object.keys(vars).forEach(function (key) {
        if (typeof vars[key] === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(vars[key])) {
          vars[key] = formatDate(vars[key], dateFormat, lang);
        }
      });
    }
    return vars;
  }

  function applyI18nElement(el, lang) {
    if (el.classList && el.classList.contains('is-copied')) return;
    var vars = prepareVars(el, lang);
    var text;
    if (el.hasAttribute('data-i18n-plural')) {
      var count = Number(el.getAttribute('data-i18n-count')) || 0;
      text = translatePlural(lang, el.getAttribute('data-i18n-plural'), count, vars);
    } else if (el.hasAttribute('data-i18n-date')) {
      var dateValue = el.getAttribute('datetime') || el.getAttribute('data-date') || el.textContent || '';
      text = formatDate(dateValue, el.getAttribute('data-i18n-date'), lang);
    } else if (el.hasAttribute('data-i18n')) {
      text = translate(lang, el.getAttribute('data-i18n'), vars);
    } else {
      return;
    }
    var attrList = el.getAttribute('data-i18n-attr');
    if (attrList) {
      attrList.split(/\s+/).forEach(function (name) {
        if (name) el.setAttribute(name, text);
      });
    } else {
      el.textContent = text;
    }
  }

  function applyTranslations(lang) {
    var nodes = document.querySelectorAll('[data-i18n], [data-i18n-plural], [data-i18n-date]');
    for (var i = 0; i < nodes.length; i += 1) applyI18nElement(nodes[i], lang);
  }

  function normalizeLang(value) {
    return value === 'zh' ? 'zh' : 'en';
  }

  /* ---------- Elements shared by several features ---------- */

  var nav = document.getElementById('site-nav');
  var menuButton = document.querySelector('[data-menu-toggle]');
  var dialog = document.getElementById('search-dialog');
  var input = document.getElementById('search-input');
  var resultsBox = document.getElementById('search-results');
  var indexUrl = body.dataset.searchIndex || '/search.json';
  var indexData = null;
  var indexPromise = null;
  var selectedIndex = -1;
  var currentResults = [];

  function renderResults(query) {
    if (!resultsBox) return;
    resultsBox.textContent = '';
    selectedIndex = -1;
    var tokens = tokenize(query);
    if (!indexData) {
      var loading = document.createElement('p');
      loading.className = 'search-empty';
      loading.textContent = t('search.loading');
      resultsBox.appendChild(loading);
      return;
    }
    if (!tokens.length) {
      var hint = document.createElement('p');
      hint.className = 'search-hint';
      hint.textContent = t('search.hint');
      resultsBox.appendChild(hint);
      return;
    }
    currentResults = searchItems(query);
    if (!currentResults.length) {
      var empty = document.createElement('p');
      empty.className = 'search-empty';
      empty.textContent = t('search.empty', { query: query.trim() });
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
      highlightInto(title, item.title || t('search.untitled'), tokens);
      var date = document.createElement('span');
      date.className = 'search-result-date';
      date.textContent =
        formatDate(item.date || '', 'monthDayYear', currentLang) + (item.time ? ' · ' + item.time : '');
      top.appendChild(title);
      if (item.kind === 'thought') {
        var kind = document.createElement('span');
        kind.className = 'search-result-kind';
        kind.textContent = t('search.thoughtKind');
        top.insertBefore(kind, title);
      }
      top.appendChild(date);

      var excerpt = document.createElement('span');
      excerpt.className = 'search-result-excerpt';
      highlightInto(excerpt, makeSnippet(item, tokens), tokens);

      link.appendChild(top);
      link.appendChild(excerpt);
      resultsBox.appendChild(link);
    });
  }

  function applyLanguage(lang, persist) {
    var next = normalizeLang(lang);
    currentLang = next;
    root.lang = next;
    root.dataset.lang = next;
    if (persist) {
      try {
        localStorage.setItem(LANG_KEY, next);
      } catch (error) {
        /* ignore */
      }
    }
    applyTranslations(next);
    document.querySelectorAll('[data-lang-choice]').forEach(function (button) {
      button.setAttribute('aria-checked', button.getAttribute('data-lang-choice') === next ? 'true' : 'false');
    });
    if (nav && menuButton) {
      updateMenuLabel(nav.classList.contains('is-open'));
    }
    if (resultsBox && input && indexData) renderResults(input.value);
  }

  function updateMenuLabel(open) {
    if (!menuButton) return;
    menuButton.setAttribute('data-i18n', open ? 'nav.menuClose' : 'nav.menuOpen');
    menuButton.setAttribute('aria-label', t(open ? 'nav.menuClose' : 'nav.menuOpen'));
  }

  function setMenuOpen(open) {
    if (!nav || !menuButton) return;
    nav.classList.toggle('is-open', open);
    menuButton.setAttribute('aria-expanded', open ? 'true' : 'false');
    updateMenuLabel(open);
  }

  /* ---------- Theme (light / dark / system) ---------- */

  var media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function normalizeTheme(value) {
    return value === 'light' || value === 'dark' || value === 'system' ? value : 'system';
  }

  function currentThemeChoice() {
    return normalizeTheme(root.dataset.themeChoice);
  }

  function effectiveTheme(choice) {
    if (choice === 'system') return media && media.matches ? 'dark' : 'light';
    return choice;
  }

  function applyTheme(choice, persist) {
    var next = normalizeTheme(choice);
    var effective = effectiveTheme(next);
    root.dataset.themeChoice = next;
    root.dataset.theme = effective;
    if (persist) {
      try {
        localStorage.setItem(THEME_KEY, next);
      } catch (error) {
        /* ignore */
      }
    }
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', THEME_COLORS[effective] || THEME_COLORS.light);
    document.querySelectorAll('[data-theme-choice]').forEach(function (button) {
      button.setAttribute('aria-checked', button.getAttribute('data-theme-choice') === next ? 'true' : 'false');
    });
  }

  if (media) {
    var onSchemeChange = function () {
      if (currentThemeChoice() === 'system') applyTheme('system', false);
    };
    if (typeof media.addEventListener === 'function') media.addEventListener('change', onSchemeChange);
    else if (typeof media.addListener === 'function') media.addListener(onSchemeChange);
  }

  /* ---------- Preferences panel (theme + language) ---------- */

  var prefMenu = document.querySelector('[data-pref-menu]');
  var prefToggle = document.querySelector('[data-pref-toggle]');
  var prefPanel = document.querySelector('[data-pref-panel]');

  function setPrefOpen(open) {
    if (!prefMenu || !prefToggle || !prefPanel) return;
    prefPanel.hidden = !open;
    prefToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    prefMenu.classList.toggle('is-open', open);
  }

  if (prefMenu && prefToggle && prefPanel) {
    prefToggle.addEventListener('click', function (event) {
      event.stopPropagation();
      var open = prefPanel.hidden;
      setPrefOpen(open);
      if (open) setMenuOpen(false);
    });
    prefPanel.addEventListener('click', function (event) {
      event.stopPropagation();
    });
    document.addEventListener('click', function () {
      setPrefOpen(false);
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && !prefPanel.hidden) {
        setPrefOpen(false);
        if (prefToggle) prefToggle.focus();
      }
    });
  }

  document.querySelectorAll('[data-theme-choice]').forEach(function (button) {
    button.addEventListener('click', function () {
      applyTheme(button.getAttribute('data-theme-choice'), true);
    });
  });

  document.querySelectorAll('[data-lang-choice]').forEach(function (button) {
    button.addEventListener('click', function () {
      applyLanguage(button.getAttribute('data-lang-choice'), true);
    });
  });

  /* ---------- Mobile navigation ---------- */

  if (nav && menuButton) {
    menuButton.addEventListener('click', function (event) {
      event.stopPropagation();
      setMenuOpen(!nav.classList.contains('is-open'));
      setPrefOpen(false);
    });
    document.addEventListener('click', function (event) {
      if (!nav.classList.contains('is-open')) return;
      if (nav.contains(event.target) || menuButton.contains(event.target)) return;
      setMenuOpen(false);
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
      button.textContent = t('code.copied');
      button.classList.add('is-copied');
      window.setTimeout(function () {
        button.classList.remove('is-copied');
        button.textContent = t('code.copy');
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
    setPrefOpen(false);
    setMenuOpen(false);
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
      updateMenuLabel(false);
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
      for (var tIndex = 0; tIndex < tokens.length; tIndex += 1) {
        var token = tokens[tIndex];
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
              error.textContent = t('search.error');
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
      if (event.key === 'Escape') {
        event.preventDefault();
        closeSearch();
      } else if (event.key === 'ArrowDown') {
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

  /* ---------- Initial state ---------- */

  applyTheme(currentThemeChoice(), false);
  applyLanguage(currentLang, false);
})();
