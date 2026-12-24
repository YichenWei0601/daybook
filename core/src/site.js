import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  dateParts,
  dayOfYear,
  daysInYear,
  formatDate,
  formatMonthDay,
  formatMonthDayYear,
  formatMonthYear,
  formatMonthYearShort,
  formatWeekdayDate,
  getTagSlug,
  listTags,
  loadPost,
  loadPosts,
  loadThought,
  loadThoughts,
  parseFrontmatter,
  todayString,
} from './content.js';
import { normalizeBase, normalizeOrigin, readSiteConfig } from './config.js';
import { normalizeLang, sitePlural, siteT } from './i18n.js';
import { escapeHtml as esc, excerpt, plainText, renderMarkdown } from './markdown.js';
import { katexCss, katexFonts, markdownCss, siteClientJs, siteCss, tokensCss } from './generated-assets.js';

/* ---------- Icons ---------- */

const svg = (body, extraClass = '') =>
  `<svg${extraClass ? ` class="${extraClass}"` : ''} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

const ICON = {
  search: svg('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.4-3.4"/>'),
  menu: svg('<path d="M4 7h16"/><path d="M4 12h16"/><path d="M4 17h16"/>'),
  arrowRight: svg('<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>'),
  arrowLeft: svg('<path d="M19 12H5"/><path d="m11 18-6-6 6-6"/>'),
  rss: svg('<path d="M4 11a9 9 0 0 1 9 9"/><path d="M4 4a16 16 0 0 1 16 16"/><circle cx="5" cy="19" r="1.2" fill="currentColor" stroke="none"/>'),
  cloud: svg('<path d="M7 18a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 10.5a3.75 3.75 0 0 1 .25 7.5Z"/>'),
  smile: svg('<circle cx="12" cy="12" r="8.5"/><path d="M8.5 14.2a4.3 4.3 0 0 0 7 0"/><path d="M9 9.5h.01"/><path d="M15 9.5h.01"/>'),
  pin: svg('<path d="M12 21s6.5-5.3 6.5-10.5a6.5 6.5 0 1 0-13 0C5.5 15.7 12 21 12 21Z"/><circle cx="12" cy="10.5" r="2.3"/>'),
  calendar: svg('<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M8 3v4"/><path d="M16 3v4"/><path d="M3.5 10h17"/>'),
  clock: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
};

const ASSET_VERSION = crypto
  .createHash('sha256')
  .update(tokensCss + katexCss + markdownCss + siteCss + siteClientJs)
  .digest('hex')
  .slice(0, 8);

// KaTeX woff2 fonts, decoded once per process and served from assets/fonts/.
let katexFontRoutesCache = null;
function katexFontRoutes() {
  if (!katexFontRoutesCache) {
    katexFontRoutesCache = Object.entries(katexFonts).map(([name, base64]) => ({
      path: `/assets/fonts/${name}`,
      body: Buffer.from(base64, 'base64'),
      contentType: 'font/woff2',
    }));
  }
  return katexFontRoutesCache;
}

/* ---------- Small helpers ---------- */

const attr = (value) => esc(String(value ?? ''));

function pathUrl(base, pathname = '') {
  return `${base}${String(pathname).replace(/^\/+/, '')}`;
}

function postUrl(base, slug) {
  return pathUrl(base, `posts/${encodeURIComponent(slug)}/`);
}

function thoughtUrl(base, slug) {
  return pathUrl(base, `thoughts/${encodeURIComponent(slug)}/`);
}

function tagUrl(base, slug) {
  return pathUrl(base, `tags/${encodeURIComponent(slug)}/`);
}

function coverUrl(cover, base) {
  if (!cover) return '';
  if (/^https?:\/\//i.test(cover)) return cover;
  if (cover.startsWith('/images/')) return pathUrl(base, `images/${cover.slice('/images/'.length)}`);
  if (cover.startsWith('/')) return cover;
  return pathUrl(base, cover);
}

function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function cdata(value) {
  return `<![CDATA[${String(value ?? '').replace(/]]>/g, ']]]]><![CDATA[>')}]]>`;
}

function yearRange(ctx) {
  const currentYear = dateParts(ctx.today)?.year || new Date().getFullYear();
  const years = [...ctx.posts, ...(ctx.thoughts || [])]
    .map((post) => dateParts(post.date)?.year)
    .filter(Boolean);
  const earliest = years.length ? Math.min(...years, currentYear) : currentYear;
  return earliest < currentYear ? `${earliest}–${currentYear}` : `${currentYear}`;
}

function faviconSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="14" fill="#111110"/>
  <text x="32" y="45" text-anchor="middle" font-family="Charter, Georgia, 'Times New Roman', serif" font-weight="700" font-size="38" fill="#fbfbf9">D</text>
</svg>
`;
}

/* ---------- Translation helpers ---------- */

/** Translate a UI string for the page language. */
function tt(ctx, key, vars) {
  return siteT(ctx.lang, key, vars);
}

/** Translate a countable UI string (English picks singular/plural; Chinese has one form). */
function tp(ctx, key, count, vars) {
  return sitePlural(ctx.lang, key, count, vars);
}

/** Attribute marking an element whose text (or attribute) is translated in the browser. */
function i18n(key, vars) {
  const varsAttr = vars ? ` data-i18n-vars="${attr(JSON.stringify(vars))}"` : '';
  return `data-i18n="${key}"${varsAttr}`;
}

/** Attribute marking a pluralised element. */
function pl(i18nKey, count, vars) {
  const varsAttr = vars ? ` data-i18n-vars="${attr(JSON.stringify(vars))}"` : '';
  return `data-i18n-plural="${i18nKey}" data-i18n-count="${count}"${varsAttr}`;
}

/** Attribute marking a date element the browser reformats when the language changes. */
function dt(format) {
  return `data-i18n-date="${format}"`;
}

function postTitle(ctx, post) {
  if (post.title) return post.title;
  return formatMonthDay(post.date, ctx.lang) || tt(ctx, 'search.untitled');
}

/** A thought has no required title: use its first words, then the date. */
function thoughtTitle(ctx, thought) {
  if (thought.title) return thought.title;
  if (thought.excerpt) return excerpt(thought.excerpt, 64);
  return `${formatMonthDay(thought.date, ctx.lang)}${thought.time ? ` ${thought.time}` : ''}` || tt(ctx, 'search.untitled');
}

/* ---------- Shared partials ---------- */

function renderPrefMenu(ctx) {
  const lang = ctx.lang;
  return `<div class="pref-menu" data-pref-menu>
      <button type="button" class="icon-btn pref-trigger" data-pref-toggle aria-haspopup="true" aria-expanded="false" aria-label="${attr(tt(ctx, 'nav.prefs'))}" title="${attr(tt(ctx, 'nav.prefs'))}" ${i18n('nav.prefs')} data-i18n-attr="aria-label title">
        <span class="pref-trigger-text" aria-hidden="true">Aa</span>
      </button>
      <div class="pref-panel" data-pref-panel hidden>
        <div class="pref-group">
          <p class="pref-label" id="pref-theme-label" ${i18n('prefs.theme')}>${esc(tt(ctx, 'prefs.theme'))}</p>
          <div class="pref-options pref-options-3" role="radiogroup" aria-labelledby="pref-theme-label">
            <button type="button" class="pref-option" role="radio" aria-checked="false" data-theme-choice="light" ${i18n('prefs.light')}>${esc(tt(ctx, 'prefs.light'))}</button>
            <button type="button" class="pref-option" role="radio" aria-checked="false" data-theme-choice="dark" ${i18n('prefs.dark')}>${esc(tt(ctx, 'prefs.dark'))}</button>
            <button type="button" class="pref-option" role="radio" aria-checked="true" data-theme-choice="system" ${i18n('prefs.system')}>${esc(tt(ctx, 'prefs.system'))}</button>
          </div>
        </div>
        <div class="pref-group">
          <p class="pref-label" id="pref-lang-label" ${i18n('prefs.language')}>${esc(tt(ctx, 'prefs.language'))}</p>
          <div class="pref-options pref-options-2" role="radiogroup" aria-labelledby="pref-lang-label">
            <button type="button" class="pref-option" role="radio" aria-checked="${lang === 'en' ? 'true' : 'false'}" data-lang-choice="en" lang="en">English</button>
            <button type="button" class="pref-option" role="radio" aria-checked="${lang === 'zh' ? 'true' : 'false'}" data-lang-choice="zh" lang="zh-CN">简体中文</button>
          </div>
        </div>
      </div>
    </div>`;
}

function renderHeader(ctx, activeNav) {
  const { config, base, hasAbout } = ctx;
  const active = (key) => (activeNav === key ? ' class="is-active" aria-current="page"' : '');
  return `<header class="site-header">
  <div class="wrap header-inner">
    <a class="brand" href="${base}" aria-label="${attr(tt(ctx, 'nav.homeLabel', { site: config.title }))}" ${i18n('nav.homeLabel', { site: config.title })} data-i18n-attr="aria-label">${esc(config.title)}</a>
    <nav class="site-nav" id="site-nav" aria-label="${attr(tt(ctx, 'nav.primary'))}" ${i18n('nav.primary')} data-i18n-attr="aria-label">
      <a href="${base}"${active('home')} ${i18n('nav.writing')}>${esc(tt(ctx, 'nav.writing'))}</a>
      <a href="${base}thoughts/"${active('thoughts')} ${i18n('nav.thoughts')}>${esc(tt(ctx, 'nav.thoughts'))}</a>
      <a href="${base}archive/"${active('archive')} ${i18n('nav.archive')}>${esc(tt(ctx, 'nav.archive'))}</a>
      <a href="${base}tags/"${active('tags')} ${i18n('nav.tags')}>${esc(tt(ctx, 'nav.tags'))}</a>
      ${hasAbout ? `<a href="${base}about/"${active('about')} ${i18n('nav.about')}>${esc(tt(ctx, 'nav.about'))}</a>` : ''}
    </nav>
    <div class="header-actions">
      <button type="button" class="search-trigger" data-search-open aria-label="${attr(tt(ctx, 'nav.searchAria'))}" ${i18n('nav.searchAria')} data-i18n-attr="aria-label">
        ${ICON.search}
        <span ${i18n('nav.search')}>${esc(tt(ctx, 'nav.search'))}</span>
        <kbd>⌘K</kbd>
      </button>
      ${renderPrefMenu(ctx)}
      <button type="button" class="icon-btn menu-btn" data-menu-toggle aria-label="${attr(tt(ctx, 'nav.menuOpen'))}" aria-expanded="false" aria-controls="site-nav" ${i18n('nav.menuOpen')} data-i18n-attr="aria-label">
        ${ICON.menu}
      </button>
    </div>
  </div>
</header>`;
}

function renderSearchDialog(ctx) {
  return `<dialog class="search-dialog" id="search-dialog" aria-labelledby="search-title">
  <div class="search-panel">
    <div class="search-head">
      ${ICON.search}
      <label class="sr-only" id="search-title" for="search-input" ${i18n('search.label')}>${esc(tt(ctx, 'search.label'))}</label>
      <input class="search-input" id="search-input" type="search" placeholder="${attr(tt(ctx, 'search.placeholder'))}" autocomplete="off" spellcheck="false" ${i18n('search.placeholder')} data-i18n-attr="placeholder">
      <kbd class="search-esc">Esc</kbd>
      <button type="button" class="search-close" data-search-close ${i18n('search.close')}>${esc(tt(ctx, 'search.close'))}</button>
    </div>
    <div class="search-results" id="search-results" role="listbox" aria-label="${attr(tt(ctx, 'search.results'))}" ${i18n('search.results')} data-i18n-attr="aria-label">
      <p class="search-hint" ${i18n('search.hint')}>${esc(tt(ctx, 'search.hint'))}</p>
    </div>
    <div class="search-foot" aria-hidden="true">
      <span ${i18n('search.footSelect')}>${esc(tt(ctx, 'search.footSelect'))}</span><span ${i18n('search.footOpen')}>${esc(tt(ctx, 'search.footOpen'))}</span><span ${i18n('search.footClose')}>${esc(tt(ctx, 'search.footClose'))}</span>
    </div>
  </div>
</dialog>`;
}

function renderFooter(ctx) {
  const { config, base, hasAbout, posts, thoughts = [] } = ctx;
  const links = [
    `<a href="${base}thoughts/" ${i18n('nav.thoughts')}>${esc(tt(ctx, 'nav.thoughts'))}</a>`,
    `<a href="${base}archive/" ${i18n('nav.archive')}>${esc(tt(ctx, 'nav.archive'))}</a>`,
    `<a href="${base}tags/" ${i18n('nav.tags')}>${esc(tt(ctx, 'nav.tags'))}</a>`,
    hasAbout ? `<a href="${base}about/" ${i18n('nav.about')}>${esc(tt(ctx, 'nav.about'))}</a>` : '',
    `<a href="${base}rss.xml" ${i18n('footer.rss')}>${esc(tt(ctx, 'footer.rss'))}</a>`,
    config.repoUrl
      ? `<a href="${attr(config.repoUrl)}" target="_blank" rel="noopener noreferrer" ${i18n('footer.github')}>${esc(tt(ctx, 'footer.github'))}</a>`
      : '',
    `<button type="button" data-search-open ${i18n('footer.search')}>${esc(tt(ctx, 'footer.search'))}</button>`,
  ]
    .filter(Boolean)
    .join('\n      ');
  const copyrightVars = { year: yearRange(ctx), author: config.author || config.title };
  const pieceCounts = [
    posts.length
      ? `<span ${pl('counts.entry', posts.length)}>${esc(tp(ctx, 'counts.entry', posts.length))}</span>`
      : '',
    thoughts.length
      ? `<span ${pl('counts.thought', thoughts.length)}>${esc(tp(ctx, 'counts.thought', thoughts.length))}</span>`
      : '',
  ]
    .filter(Boolean)
    .join(' · ');
  return `<footer class="site-footer">
  <div class="wrap footer-inner">
    <div class="footer-brand">
      <p class="footer-title">${esc(config.title)}</p>
      <p class="footer-tagline">${esc(config.footer)}</p>
    </div>
    <nav class="footer-links" aria-label="${attr(tt(ctx, 'footer.navLabel'))}" ${i18n('footer.navLabel')} data-i18n-attr="aria-label">
      ${links}
    </nav>
  </div>
  <div class="wrap footer-bottom">
    <span ${i18n('footer.copyright', copyrightVars)}>${esc(tt(ctx, 'footer.copyright', copyrightVars))}</span>
    <span><span ${i18n('footer.written')}>${esc(tt(ctx, 'footer.written'))}</span>${pieceCounts ? ` · ${pieceCounts}` : ''}</span>
  </div>
</footer>`;
}

function renderLayout(ctx, options) {
  const { config, base, origin } = ctx;
  const {
    title = '',
    titleKey = '',
    description = '',
    descriptionKey = '',
    route = '',
    content = '',
    activeNav = '',
    pageClass = '',
    isPost = false,
    noindex = false,
  } = options;
  const titleVars = titleKey ? { site: config.title } : null;
  const fullTitle = titleKey
    ? tt(ctx, titleKey, titleVars)
    : title
      ? `${title} — ${config.title}`
      : `${config.title} — ${config.subtitle}`;
  const metaDescription = descriptionKey ? tt(ctx, descriptionKey) : description || config.description;
  const canonical = origin ? `${origin}${pathUrl(base, route)}` : '';
  const liveScript = ctx.local
    ? `<script>
    window.__DAILY_LIVE__ = true;
    (function () {
      if (!('EventSource' in window)) return;
      var source = new EventSource('/__daily/events');
      source.addEventListener('reload', function () { window.location.reload(); });
    })();
  </script>`
    : '';
  return `<!doctype html>
<html lang="${attr(ctx.lang)}" data-lang="${attr(ctx.lang)}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title${titleKey ? ` ${i18n(titleKey, titleVars)}` : ''}>${esc(fullTitle)}</title>
  <meta name="description" content="${attr(metaDescription)}"${descriptionKey ? ` ${i18n(descriptionKey)} data-i18n-attr="content"` : ''}>
  <meta name="author" content="${attr(config.author)}">
  <meta name="theme-color" content="#fbfbf9">
  ${noindex ? '<meta name="robots" content="noindex">' : ''}
  ${canonical ? `<link rel="canonical" href="${attr(canonical)}">` : ''}
  <meta property="og:site_name" content="${attr(config.title)}">
  <meta property="og:title" content="${attr(fullTitle)}">
  <meta property="og:description" content="${attr(metaDescription)}">
  <meta property="og:type" content="${isPost ? 'article' : 'website'}">
  ${canonical ? `<meta property="og:url" content="${attr(canonical)}">` : ''}
  <meta name="twitter:card" content="summary">
  <link rel="icon" type="image/svg+xml" href="${base}favicon.svg">
  <link rel="alternate" type="application/rss+xml" title="${attr(config.title)}" href="${base}rss.xml">
  <link rel="stylesheet" href="${base}assets/site.css?v=${ASSET_VERSION}">
  <script>
    (function () {
      var root = document.documentElement;
      var store = function (key) {
        try { return localStorage.getItem(key); } catch (error) { return null; }
      };
      var lang = store('daily-lang');
      if (lang !== 'en' && lang !== 'zh') lang = '${ctx.lang}';
      root.lang = lang;
      root.dataset.lang = lang;
      var choice = store('daily-theme');
      if (choice !== 'light' && choice !== 'dark' && choice !== 'system') choice = 'system';
      var dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
      root.dataset.theme = choice === 'system' ? (dark ? 'dark' : 'light') : choice;
      root.dataset.themeChoice = choice;
    })();
  </script>
</head>
<body class="${attr(pageClass)}" data-base="${attr(base)}" data-search-index="${base}search.json">
  <a class="skip-link" href="#main" ${i18n('nav.skip')}>${esc(tt(ctx, 'nav.skip'))}</a>
  ${renderHeader(ctx, activeNav)}
  <main id="main">
${content}
  </main>
  ${renderFooter(ctx)}
  ${renderSearchDialog(ctx)}
  ${ctx.local ? `<div class="local-ribbon" ${i18n('local.ribbon')}>${esc(tt(ctx, 'local.ribbon'))}</div>` : ''}
  <script src="${base}assets/site.js?v=${ASSET_VERSION}" defer></script>
  ${liveScript}
</body>
</html>
`;
}

function renderTagChips(tags, base) {
  return tags
    .map((tag) => `<a class="tag-chip" href="${tagUrl(base, getTagSlug(tag))}">#${esc(tag)}</a>`)
    .join('\n          ');
}

function renderEntryRow(ctx, post, base) {
  const parts = dateParts(post.date, ctx.lang);
  const tags = post.tags
    .slice(0, 4)
    .map((tag) => `<span class="entry-tag">#${esc(tag)}</span>`)
    .join('');
  return `<li class="entry-item">
        <a class="entry-row" href="${postUrl(base, post.slug)}">
          <span class="entry-date">
            <span class="entry-day">${parts.day}</span>
            <time class="entry-month" datetime="${attr(post.date)}" ${dt('monthYearShort')}>${esc(formatMonthYearShort(post.date, ctx.lang))}</time>
          </span>
          <span class="entry-body">
            <span class="entry-title-row">
              <span class="entry-title">${esc(postTitle(ctx, post))}</span>
              ${post.draft ? `<span class="badge-draft" ${i18n('entry.draft')}>${esc(tt(ctx, 'entry.draft'))}</span>` : ''}
            </span>
            <span class="entry-excerpt">${esc(post.excerpt)}</span>
            <span class="entry-meta">
              <span class="entry-read" ${pl('counts.minRead', post.readingTime)}>${esc(tp(ctx, 'counts.minRead', post.readingTime))}</span>
              ${tags}
            </span>
          </span>
          <span class="entry-go" aria-hidden="true">${ICON.arrowRight}</span>
        </a>
      </li>`;
}

function renderEntryList(ctx, posts, base) {
  return `<ol class="entry-list">
      ${posts.map((post) => renderEntryRow(ctx, post, base)).join('\n      ')}
    </ol>`;
}

/* ---------- Thoughts ---------- */

function thoughtBodyHtml(ctx, thought, base) {
  try {
    const full = loadThought(ctx.contentDir, thought.slug);
    const { html } = renderMarkdown(full.body, {
      assetBase: pathUrl(base, 'images/'),
      basePath: base,
      lang: ctx.lang,
    });
    return html;
  } catch {
    return '';
  }
}

function renderThoughtCard(ctx, thought, base) {
  const parts = dateParts(thought.date, ctx.lang) || { day: '' };
  const html = thoughtBodyHtml(ctx, thought, base);
  const permalink = thoughtUrl(base, thought.slug);
  const tags = thought.tags
    .map((tag) => `<a class="thought-tag" href="${tagUrl(base, getTagSlug(tag))}">#${esc(tag)}</a>`)
    .join('\n            ');
  return `<li class="thought-item">
        <article class="thought-card">
          <div class="thought-side">
            <a class="thought-side-link" href="${permalink}" title="${attr(tt(ctx, 'thoughts.permalink'))}">
              <span class="thought-day">${parts.day}</span>
              <time class="thought-month-label" datetime="${attr(thought.date)}" ${dt('monthYearShort')}>${esc(formatMonthYearShort(thought.date, ctx.lang))}</time>
              ${thought.time ? `<span class="thought-time">${esc(thought.time)}</span>` : ''}
            </a>
          </div>
          <div class="thought-main">
            ${thought.draft ? `<p class="thought-flag"><span class="badge-draft" ${i18n('entry.draft')}>${esc(tt(ctx, 'entry.draft'))}</span></p>` : ''}
            <div class="thought-body prose">
${html}
            </div>
            <div class="thought-foot">
              <div class="thought-tags">
            ${tags}
              </div>
              <a class="thought-permalink" href="${permalink}" aria-label="${attr(tt(ctx, 'thoughts.permalink'))}" title="${attr(tt(ctx, 'thoughts.permalink'))}"><span ${i18n('thoughts.permalink')}>${esc(tt(ctx, 'thoughts.permalink'))}</span>${ICON.arrowRight}</a>
            </div>
          </div>
        </article>
      </li>`;
}

function renderThoughtList(ctx, thoughts, base) {
  return `<ol class="thought-list">
      ${thoughts.map((thought) => renderThoughtCard(ctx, thought, base)).join('\n      ')}
    </ol>`;
}

function renderThoughts(ctx) {
  const { thoughts, base } = ctx;
  const groups = [];
  for (const thought of thoughts) {
    const key = thought.date.slice(0, 7);
    let group = groups[groups.length - 1];
    if (!group || group.key !== key) {
      group = { key, date: `${key}-01`, thoughts: [] };
      groups.push(group);
    }
    group.thoughts.push(thought);
  }
  const months = groups
    .map((group) => {
      const monthYear = formatMonthYear(group.date, ctx.lang);
      return `<section class="thought-month" aria-label="${attr(monthYear)}">
      <h2 class="thought-month-title">
        <time class="thought-month-name" data-date="${attr(group.date)}" ${dt('monthYear')}>${esc(monthYear)}</time>
        <span class="thought-month-count" ${pl('counts.thought', group.thoughts.length)}>${esc(tp(ctx, 'counts.thought', group.thoughts.length))}</span>
      </h2>
      ${renderThoughtList(ctx, group.thoughts, base)}
    </section>`;
    })
    .join('\n    ');

  const content = `<div class="wrap thoughts-page">
  <header class="page-head">
    <div>
      <h1 class="page-title" ${i18n('thoughts.title')}>${esc(tt(ctx, 'thoughts.title'))}</h1>
      <p class="page-desc" ${i18n('thoughts.desc')}>${esc(tt(ctx, 'thoughts.desc'))}</p>
    </div>
    <div class="page-count"><strong>${thoughts.length}</strong><span ${pl('counts.thoughtUnit', thoughts.length)}>${esc(tp(ctx, 'counts.thoughtUnit', thoughts.length))}</span></div>
  </header>
  ${
    thoughts.length
      ? months
      : `<div class="empty-state"><h2 ${i18n('thoughts.emptyTitle')}>${esc(tt(ctx, 'thoughts.emptyTitle'))}</h2><p ${i18n('thoughts.emptyDesc')}>${esc(tt(ctx, 'thoughts.emptyDesc'))}</p></div>`
  }
</div>`;

  return renderLayout(ctx, {
    titleKey: 'doc.thoughts',
    descriptionKey: 'thoughts.metaDesc',
    route: 'thoughts/',
    content,
    activeNav: 'thoughts',
    pageClass: 'page-thoughts',
  });
}

function renderThoughtPage(ctx, thought, index) {
  const { thoughts, base } = ctx;
  const html = thoughtBodyHtml(ctx, thought, base);
  const kickerItems = [
    `<span class="kicker-item thought-kicker" ${i18n('thought.kicker')}>${esc(tt(ctx, 'thought.kicker'))}</span>`,
    `<time datetime="${attr(thought.date)}" ${dt('date')}>${esc(formatDate(thought.date, ctx.lang))}</time>`,
    thought.time
      ? `<span class="kicker-item"><time datetime="${attr(`${thought.date}T${thought.time}`)}">${esc(thought.time)}</time></span>`
      : '',
  ]
    .filter(Boolean)
    .join('\n            <span class="kicker-sep" aria-hidden="true">·</span>\n            ');

  const older = thoughts[index + 1];
  const newer = thoughts[index - 1];
  const postNav = `<nav class="post-nav" aria-label="${attr(tt(ctx, 'thought.navAria'))}" ${i18n('thought.navAria')} data-i18n-attr="aria-label">
      ${
        older
          ? `<a class="post-nav-item prev" href="${thoughtUrl(base, older.slug)}"><span class="post-nav-label" ${i18n('thought.older')}>${esc(tt(ctx, 'thought.older'))}</span><span class="post-nav-title">${esc(thoughtTitle(ctx, older))}</span></a>`
          : '<span class="post-nav-item is-empty" aria-hidden="true"></span>'
      }
      ${
        newer
          ? `<a class="post-nav-item next" href="${thoughtUrl(base, newer.slug)}"><span class="post-nav-label" ${i18n('thought.newer')}>${esc(tt(ctx, 'thought.newer'))}</span><span class="post-nav-title">${esc(thoughtTitle(ctx, newer))}</span></a>`
          : '<span class="post-nav-item is-empty" aria-hidden="true"></span>'
      }
    </nav>`;

  const tagsRow = thought.tags.length
    ? `<div class="post-meta post-meta-thought">
            <div class="post-tags">
              ${renderTagChips(thought.tags, base)}
            </div>
          </div>`
    : '';

  const content = `<div class="wrap post-wrap">
  <div class="post-layout">
    <div class="post-main">
      <article class="post post-thought">
        ${thought.draft ? `<div class="draft-banner" ${i18n('thought.draft')}>${esc(tt(ctx, 'thought.draft'))}</div>` : ''}
        <header class="post-header">
          <p class="post-kicker">
            ${kickerItems}
          </p>
          ${thought.title ? `<h1 class="post-title">${esc(thought.title)}</h1>` : ''}
          ${tagsRow}
        </header>
        <div class="post-body prose">
${html}
        </div>
        <footer class="post-end">
          <span class="post-end-note" ${i18n('post.filed', { date: thought.date })} data-date-format="monthDayYear">${esc(tt(ctx, 'post.filed', { date: formatMonthDayYear(thought.date, ctx.lang) }))}</span>
          <a class="post-back" href="${base}thoughts/" ${i18n('thought.backToThoughts')}>${esc(tt(ctx, 'thought.backToThoughts'))}</a>
        </footer>
      </article>
      ${postNav}
    </div>
  </div>
</div>`;

  return renderLayout(ctx, {
    title: thoughtTitle(ctx, thought),
    description: thought.excerpt || ctx.config.description,
    route: `thoughts/${thought.slug}/`,
    content,
    activeNav: 'thoughts',
    pageClass: 'page-thought',
    isPost: true,
  });
}

/* ---------- Pages ---------- */

function renderHome(ctx) {
  const { posts, tags, config, base, today } = ctx;
  const thoughts = ctx.thoughts || [];
  const parts = dateParts(today) || dateParts(todayString());
  const latest = posts[0];
  const doy = dayOfYear(today);
  const totalDays = daysInYear(parts.year);

  const latestDate = [posts[0]?.date, thoughts[0]?.date].filter(Boolean).sort().pop();
  const statItems = [];
  if (posts.length) {
    statItems.push(`<span ${pl('counts.entry', posts.length)}>${esc(tp(ctx, 'counts.entry', posts.length))}</span>`);
  }
  if (thoughts.length) {
    statItems.push(`<span ${pl('counts.thought', thoughts.length)}>${esc(tp(ctx, 'counts.thought', thoughts.length))}</span>`);
  }
  if (statItems.length) {
    statItems.push(`<span ${pl('counts.tag', tags.length)}>${esc(tp(ctx, 'counts.tag', tags.length))}</span>`);
    if (latestDate) {
      statItems.push(
        `<span ${i18n('home.updated', { date: latestDate })} data-date-format="monthDayYear">${esc(tt(ctx, 'home.updated', { date: formatMonthDayYear(latestDate, ctx.lang) }))}</span>`
      );
    }
  }
  const heroStats = statItems.length
    ? statItems.join('<span class="dot" aria-hidden="true">·</span>')
    : `<span ${i18n('home.emptyStats')}>${esc(tt(ctx, 'home.emptyStats'))}</span>`;

  const hero = `<section class="home-hero wrap">
  <p class="hero-date">
    <time datetime="${attr(today)}" ${dt('weekdayDate')}>${esc(formatWeekdayDate(today, ctx.lang))}</time>
    <span class="dot" aria-hidden="true">·</span>
    <span ${i18n('home.dayOfYear', { day: doy, total: totalDays })}>${esc(tt(ctx, 'home.dayOfYear', { day: doy, total: totalDays }))}</span>
  </p>
  <h1 class="hero-title">${esc(config.subtitle)}</h1>
  <div class="hero-row">
    <p class="hero-desc">${esc(config.description)}</p>
    <div class="hero-actions">
      ${
        latest
          ? `<a class="btn btn-primary" href="${postUrl(base, latest.slug)}"><span ${i18n('home.readLatest')}>${esc(tt(ctx, 'home.readLatest'))}</span>${ICON.arrowRight}</a>`
          : ''
      }
      <a class="text-link" href="${base}archive/" ${i18n('home.browseArchive')}>${esc(tt(ctx, 'home.browseArchive'))}</a>
    </div>
  </div>
  <p class="hero-stats">
    ${heroStats}
  </p>
</section>`;

  const logbook = posts.length
    ? renderEntryList(ctx, posts, base)
    : `<div class="empty-state">
        <h2 ${i18n('home.emptyTitle')}>${esc(tt(ctx, 'home.emptyTitle'))}</h2>
        <p ${i18n('home.emptyDesc')}>${esc(tt(ctx, 'home.emptyDesc'))}</p>
      </div>`;

  const tagIndex = tags.length
    ? `<ul class="tag-index">
        ${tags
          .slice(0, 10)
          .map(
            (tag) =>
              `<li><a href="${tagUrl(base, tag.slug)}"><span class="tag-index-name">#${esc(tag.name)}</span><span class="count">${tag.count}</span></a></li>`
          )
          .join('\n        ')}
      </ul>`
    : `<p class="rail-empty" ${i18n('home.noTags')}>${esc(tt(ctx, 'home.noTags'))}</p>`;

  const recentThoughts = thoughts.slice(0, 3);
  const thoughtsBlock = recentThoughts.length
    ? `<section class="rail-block rail-thoughts">
      <h2 class="rail-title" ${i18n('home.thoughts')}>${esc(tt(ctx, 'home.thoughts'))}</h2>
      <ul class="rail-thought-list">
        ${recentThoughts
          .map(
            (thought) => `<li>
          <a class="rail-thought" href="${thoughtUrl(base, thought.slug)}">
            <span class="rail-thought-meta"><span data-date="${attr(thought.date)}" ${dt('monthDay')}>${esc(formatMonthDay(thought.date, ctx.lang))}</span>${thought.time ? `<span class="rail-thought-time">${esc(thought.time)}</span>` : ''}${thought.draft ? `<span class="rail-thought-draft" ${i18n('entry.draft')}>${esc(tt(ctx, 'entry.draft'))}</span>` : ''}</span>
            <span class="rail-thought-text">${esc(thought.excerpt)}</span>
          </a>
        </li>`
          )
          .join('\n        ')}
      </ul>
      <a class="rail-more" href="${base}thoughts/"><span ${i18n('home.allThoughts')}>${esc(tt(ctx, 'home.allThoughts'))}</span>${ICON.arrowRight}</a>
    </section>`
    : '';

  const content = `${hero}
<section class="home-body wrap">
  <div class="logbook">
    <div class="section-head">
      <h2 class="section-title" ${i18n('home.sectionTitle')}>${esc(tt(ctx, 'home.sectionTitle'))}</h2>
      <span class="section-note" ${i18n('home.newestFirst')}>${esc(tt(ctx, 'home.newestFirst'))}</span>
    </div>
    ${logbook}
  </div>
  <aside class="home-rail" aria-label="${attr(tt(ctx, 'home.sidebarAria'))}" ${i18n('home.sidebarAria')} data-i18n-attr="aria-label">
    ${thoughtsBlock}
    <section class="rail-block">
      <h2 class="rail-title" ${i18n('home.tags')}>${esc(tt(ctx, 'home.tags'))}</h2>
      ${tagIndex}
    </section>
    <section class="rail-block">
      <h2 class="rail-title" ${i18n('home.subscribe')}>${esc(tt(ctx, 'home.subscribe'))}</h2>
      <p ${i18n('home.subscribeDesc')}>${esc(tt(ctx, 'home.subscribeDesc'))}</p>
      <a class="rss-button" href="${base}rss.xml">${ICON.rss}<span ${i18n('home.rssFeed')}>${esc(tt(ctx, 'home.rssFeed'))}</span></a>
    </section>
    <section class="rail-block">
      <h2 class="rail-title" ${i18n('home.colophon')}>${esc(tt(ctx, 'home.colophon'))}</h2>
      <p ${i18n('home.colophonDesc')}>${esc(tt(ctx, 'home.colophonDesc'))}</p>
    </section>
  </aside>
</section>`;

  return renderLayout(ctx, {
    title: '',
    description: config.description,
    route: '',
    content,
    activeNav: 'home',
    pageClass: 'page-home',
  });
}

function renderArchive(ctx) {
  const { posts, base } = ctx;
  const byYear = new Map();
  for (const post of posts) {
    const year = dateParts(post.date)?.year || 0;
    if (!byYear.has(year)) byYear.set(year, []);
    byYear.get(year).push(post);
  }
  const yearsMarkup = [...byYear.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([year, list]) => {
      const rows = list
        .map((post) => {
          const tags = post.tags
            .slice(0, 2)
            .map((tag) => `#${esc(tag)}`)
            .join(' ');
          return `<a class="archive-row" href="${postUrl(base, post.slug)}">
          <span class="archive-date" data-date="${attr(post.date)}" ${dt('monthDay')}>${esc(formatMonthDay(post.date, ctx.lang))}</span>
          <span class="archive-title">${esc(postTitle(ctx, post))}${post.draft ? ` <span class="badge-draft" ${i18n('entry.draft')}>${esc(tt(ctx, 'entry.draft'))}</span>` : ''}</span>
          <span class="archive-tags">${tags}</span>
        </a>`;
        })
        .join('\n        ');
      return `<section class="archive-year" aria-label="${year}">
      <div class="archive-year-head">
        <span class="archive-year-num">${year}</span>
        <span class="archive-year-count" ${pl('counts.entry', list.length)}>${esc(tp(ctx, 'counts.entry', list.length))}</span>
      </div>
      <div class="archive-list">
        ${rows}
      </div>
    </section>`;
    })
    .join('\n    ');

  const content = `<div class="wrap archive-page">
  <header class="page-head">
    <div>
      <h1 class="page-title" ${i18n('archive.title')}>${esc(tt(ctx, 'archive.title'))}</h1>
      <p class="page-desc" ${i18n('archive.desc')}>${esc(tt(ctx, 'archive.desc'))}</p>
    </div>
    <div class="page-count"><strong>${posts.length}</strong><span ${pl('counts.entryUnit', posts.length)}>${esc(tp(ctx, 'counts.entryUnit', posts.length))}</span></div>
  </header>
  ${
    posts.length
      ? yearsMarkup
      : `<div class="empty-state"><h2 ${i18n('archive.emptyTitle')}>${esc(tt(ctx, 'archive.emptyTitle'))}</h2><p ${i18n('archive.emptyDesc')}>${esc(tt(ctx, 'archive.emptyDesc'))}</p></div>`
  }
</div>`;

  return renderLayout(ctx, {
    titleKey: 'doc.archive',
    descriptionKey: 'archive.desc',
    route: 'archive/',
    content,
    activeNav: 'archive',
    pageClass: 'page-archive',
  });
}

function renderTagsIndex(ctx) {
  const { tags, base } = ctx;
  const rows = tags
    .map(
      (tag) => `<a class="tag-row" href="${tagUrl(base, tag.slug)}">
        <span class="tag-hash">#</span>
        <span class="tag-row-name">${esc(tag.name)}</span>
        <span class="tag-row-count" ${pl('counts.entry', tag.count)}>${esc(tp(ctx, 'counts.entry', tag.count))}</span>
        <span class="tag-row-arrow" aria-hidden="true">${ICON.arrowRight}</span>
      </a>`
    )
    .join('\n      ');

  const content = `<div class="wrap archive-page">
  <header class="page-head">
    <div>
      <h1 class="page-title" ${i18n('tags.title')}>${esc(tt(ctx, 'tags.title'))}</h1>
      <p class="page-desc" ${i18n('tags.desc')}>${esc(tt(ctx, 'tags.desc'))}</p>
    </div>
    <div class="page-count"><strong>${tags.length}</strong><span ${pl('counts.tagUnit', tags.length)}>${esc(tp(ctx, 'counts.tagUnit', tags.length))}</span></div>
  </header>
  ${
    tags.length
      ? `<div class="tag-board">\n      ${rows}\n  </div>`
      : `<div class="empty-state"><h2 ${i18n('tags.emptyTitle')}>${esc(tt(ctx, 'tags.emptyTitle'))}</h2><p ${i18n('tags.emptyDesc')}>${esc(tt(ctx, 'tags.emptyDesc'))}</p></div>`
  }
</div>`;

  return renderLayout(ctx, {
    titleKey: 'doc.tags',
    descriptionKey: 'tags.metaDesc',
    route: 'tags/',
    content,
    activeNav: 'tags',
    pageClass: 'page-tags',
  });
}

function renderTagDetail(ctx, tag) {
  const { posts, base } = ctx;
  const thoughts = ctx.thoughts || [];
  const list = posts.filter((post) => post.tags.some((name) => getTagSlug(name) === tag.slug));
  const thoughtList = thoughts.filter((thought) => thought.tags.some((name) => getTagSlug(name) === tag.slug));
  const total = list.length + thoughtList.length;
  const mixed = thoughtList.length > 0;
  const summary = mixed
    ? tp(ctx, 'tagDetail.newestMixed', total)
    : tp(ctx, 'tagDetail.newestFirst', list.length);
  const thoughtsSection = thoughtList.length
    ? `<section class="tag-thoughts" aria-label="${attr(tt(ctx, 'thoughts.title'))}">
    <div class="section-head tag-thoughts-head">
      <h2 class="section-title" ${i18n('thoughts.title')}>${esc(tt(ctx, 'thoughts.title'))}</h2>
      <span class="section-note" ${pl('counts.thought', thoughtList.length)}>${esc(tp(ctx, 'counts.thought', thoughtList.length))}</span>
    </div>
    ${renderThoughtList(ctx, thoughtList, base)}
  </section>`
    : '';
  const content = `<div class="wrap tag-detail">
  <header class="tag-detail-head">
    <a class="back-link" href="${base}tags/">${ICON.arrowLeft}<span ${i18n('tagDetail.back')}>${esc(tt(ctx, 'tagDetail.back'))}</span></a>
    <h1 class="tag-detail-title"><span class="hash">#</span>${esc(tag.name)}</h1>
    <p class="tag-detail-desc" ${mixed ? `data-i18n-plural="tagDetail.newestMixed" data-i18n-count="${total}"` : pl('tagDetail.newestFirst', list.length)}>${esc(summary)}</p>
  </header>
  ${list.length ? renderEntryList(ctx, list, base) : ''}
  ${thoughtsSection}
</div>`;

  return renderLayout(ctx, {
    title: `#${tag.name}`,
    description: mixed ? tp(ctx, 'tagDetail.mixedMetaDesc', total, { tag: tag.name }) : tp(ctx, 'tagDetail.metaDesc', list.length, { tag: tag.name }),
    route: `tags/${tag.slug}/`,
    content,
    activeNav: 'tags',
    pageClass: 'page-tag-detail',
  });
}

function renderAbout(ctx) {
  const { about } = ctx;
  const { html } = renderMarkdown(about.body, {
    assetBase: pathUrl(ctx.base, 'images/'),
    basePath: ctx.base,
    lang: ctx.lang,
  });
  const aboutTitle = about.title || tt(ctx, 'about.title');
  const content = `<div class="wrap about-page">
  <header class="page-head">
    <div>
      <h1 class="page-title"${about.title ? '' : ` ${i18n('about.title')}`}>${esc(aboutTitle)}</h1>
      <p class="page-desc">${esc(ctx.config.footer)}</p>
    </div>
  </header>
  <div class="about-body prose">
    ${html}
  </div>
</div>`;
  return renderLayout(ctx, {
    title: aboutTitle,
    description: plainText(about.body).slice(0, 120),
    route: 'about/',
    content,
    activeNav: 'about',
    pageClass: 'page-about',
  });
}

function renderPost(ctx, post, index) {
  const { posts, base } = ctx;
  const { html, headings } = renderMarkdown(post.body, {
    assetBase: pathUrl(base, 'images/'),
    basePath: base,
    lang: ctx.lang,
  });

  const tocItems = headings
    .map(
      (heading) =>
        `<li class="toc-h${heading.level}"><a href="#${attr(heading.slug)}">${esc(heading.text)}</a></li>`
    )
    .join('\n        ');

  const tocAside = headings.length
    ? `<aside class="post-toc" aria-label="${attr(tt(ctx, 'post.toc'))}" ${i18n('post.toc')} data-i18n-attr="aria-label">
      <p class="toc-label" ${i18n('post.onThisPage')}>${esc(tt(ctx, 'post.onThisPage'))}</p>
      <ul>
        ${tocItems}
      </ul>
    </aside>`
    : '';

  const tocMobile = headings.length
    ? `<details class="toc-mobile">
      <summary ${i18n('post.onThisPage')}>${esc(tt(ctx, 'post.onThisPage'))}</summary>
      <ul>
        ${tocItems}
      </ul>
    </details>`
    : '';

  const kickerItems = [
    `<time datetime="${attr(post.date)}" ${dt('date')}>${esc(formatDate(post.date, ctx.lang))}</time>`,
    post.weather ? `<span class="kicker-item">${ICON.cloud}${esc(post.weather)}</span>` : '',
    post.mood ? `<span class="kicker-item">${ICON.smile}${esc(post.mood)}</span>` : '',
    post.location ? `<span class="kicker-item">${ICON.pin}${esc(post.location)}</span>` : '',
    `<span class="kicker-item">${ICON.clock}<span ${pl('counts.minRead', post.readingTime)}>${esc(tp(ctx, 'counts.minRead', post.readingTime))}</span></span>`,
  ]
    .filter(Boolean)
    .join('\n            <span class="kicker-sep" aria-hidden="true">·</span>\n            ');

  const cover = post.cover
    ? `<figure class="post-cover"><img src="${attr(coverUrl(post.cover, base))}" alt="${attr(postTitle(ctx, post))}" loading="lazy" decoding="async"></figure>`
    : '';

  const newer = posts[index - 1];
  const older = posts[index + 1];
  const postNav = `<nav class="post-nav" aria-label="${attr(tt(ctx, 'post.navAria'))}" ${i18n('post.navAria')} data-i18n-attr="aria-label">
      ${
        older
          ? `<a class="post-nav-item prev" href="${postUrl(base, older.slug)}"><span class="post-nav-label" ${i18n('post.older')}>${esc(tt(ctx, 'post.older'))}</span><span class="post-nav-title">${esc(postTitle(ctx, older))}</span></a>`
          : '<span class="post-nav-item is-empty" aria-hidden="true"></span>'
      }
      ${
        newer
          ? `<a class="post-nav-item next" href="${postUrl(base, newer.slug)}"><span class="post-nav-label" ${i18n('post.newer')}>${esc(tt(ctx, 'post.newer'))}</span><span class="post-nav-title">${esc(postTitle(ctx, newer))}</span></a>`
          : '<span class="post-nav-item is-empty" aria-hidden="true"></span>'
      }
    </nav>`;

  const content = `<div class="reading-progress" aria-hidden="true"><span id="read-progress"></span></div>
<div class="wrap post-wrap">
  <div class="post-layout ${headings.length ? 'has-toc' : 'no-toc'}">
    ${tocAside}
    <div class="post-main">
      ${tocMobile}
      <article class="post">
        ${post.draft ? `<div class="draft-banner" ${i18n('post.draft')}>${esc(tt(ctx, 'post.draft'))}</div>` : ''}
        <header class="post-header">
          <p class="post-kicker">
            ${kickerItems}
          </p>
          <h1 class="post-title">${esc(postTitle(ctx, post))}</h1>
          <div class="post-meta">
            <div class="post-tags">
              ${post.tags.length ? renderTagChips(post.tags, base) : ''}
            </div>
            <span class="post-words" ${pl('counts.word', post.wordCount)}>${esc(tp(ctx, 'counts.word', post.wordCount))}</span>
          </div>
        </header>
        ${cover}
        <div class="post-body prose">
${html}
        </div>
        <footer class="post-end">
          <span class="post-end-note" ${i18n('post.filed', { date: post.date })} data-date-format="monthDayYear">${esc(tt(ctx, 'post.filed', { date: formatMonthDayYear(post.date, ctx.lang) }))}</span>
          <a class="post-back" href="${base}archive/" ${i18n('post.backToArchive')}>${esc(tt(ctx, 'post.backToArchive'))}</a>
        </footer>
      </article>
      ${postNav}
    </div>
  </div>
</div>`;

  return renderLayout(ctx, {
    title: postTitle(ctx, post),
    description: post.excerpt || ctx.config.description,
    route: `posts/${post.slug}/`,
    content,
    activeNav: 'home',
    pageClass: 'page-post',
    isPost: true,
  });
}

function render404(ctx) {
  const content = `<section class="wrap not-found">
  <p class="not-found-code" aria-hidden="true">404</p>
  <h1 class="not-found-title" ${i18n('notFound.title')}>${esc(tt(ctx, 'notFound.title'))}</h1>
  <p class="not-found-desc" ${i18n('notFound.desc')}>${esc(tt(ctx, 'notFound.desc'))}</p>
  <a class="btn btn-primary" href="${ctx.base}"><span ${i18n('notFound.back')}>${esc(tt(ctx, 'notFound.back'))}</span> ${ICON.arrowRight}</a>
</section>`;
  return renderLayout(ctx, {
    titleKey: 'doc.notFound',
    descriptionKey: 'notFound.metaDesc',
    route: '404.html',
    content,
    activeNav: '',
    pageClass: 'page-404',
    noindex: true,
  });
}

/* ---------- Feeds, search, static assets ---------- */

function renderRss(ctx) {
  const { config, posts, base } = ctx;
  const thoughts = ctx.thoughts || [];
  const origin = ctx.origin || 'https://example.com';
  const siteLink = `${origin}${base}`;
  const rssLink = `${origin}${base}rss.xml`;
  const entries = [
    ...posts.map((meta) => ({ meta, kind: 'post' })),
    ...thoughts.map((meta) => ({ meta, kind: 'thought' })),
  ].sort((a, b) => {
    if (a.meta.date !== b.meta.date) return a.meta.date < b.meta.date ? 1 : -1;
    const at = a.meta.time || '';
    const bt = b.meta.time || '';
    if (at !== bt) return at < bt ? 1 : -1;
    return 0;
  });
  const items = entries
    .slice(0, 30)
    .map(({ meta, kind }) => {
      const isThought = kind === 'thought';
      let body = '';
      try {
        body = isThought ? loadThought(ctx.contentDir, meta.slug).body : loadPost(ctx.contentDir, meta.slug).body;
      } catch {
        body = '';
      }
      const link = `${origin}${isThought ? thoughtUrl(base, meta.slug) : postUrl(base, meta.slug)}`;
      const { html } = renderMarkdown(body, {
        lang: ctx.lang,
        imageResolver: (src) =>
          src.startsWith('/images/') ? `${origin}${base}images/${src.slice('/images/'.length)}` : src,
        linkResolver: (href) => {
          if (base !== '/' && href.startsWith(base)) return `${origin}${href}`;
          return `${origin}${pathUrl(base, href.slice(1))}`;
        },
      });
      const pubDate = isThought
        ? new Date(`${meta.date}T${meta.time || '04:00'}:00`).toUTCString()
        : new Date(`${meta.date}T04:00:00Z`).toUTCString();
      return `<item>
      <title>${escapeXml(isThought ? thoughtTitle(ctx, meta) : postTitle(ctx, meta))}</title>
      <link>${escapeXml(link)}</link>
      <guid isPermaLink="true">${escapeXml(link)}</guid>
      <pubDate>${pubDate}</pubDate>
      <description>${escapeXml(meta.excerpt)}</description>
      <content:encoded>${cdata(html)}</content:encoded>
    </item>`;
    })
    .join('\n    ');
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/">
  <channel>
    <title>${escapeXml(config.title)}</title>
    <link>${escapeXml(siteLink)}</link>
    <description>${escapeXml(config.description)}</description>
    <language>${escapeXml(ctx.lang === 'zh' ? 'zh-CN' : 'en')}</language>
    <atom:link href="${escapeXml(rssLink)}" rel="self" type="application/rss+xml"/>
    <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>
    ${items}
  </channel>
</rss>
`;
}

function renderSitemap(ctx, routes, postBySlug, thoughtBySlug = new Map()) {
  const origin = ctx.origin || 'https://example.com';
  const urls = routes
    .filter((route) => route.path.endsWith('/'))
    .map((route) => {
      const postMatch = /^\/posts\/([^/]+)\/$/.exec(route.path);
      const thoughtMatch = /^\/thoughts\/([^/]+)\/$/.exec(route.path);
      let lastmod = ctx.today;
      if (postMatch) lastmod = postBySlug.get(decodeURIComponent(postMatch[1]))?.date;
      else if (thoughtMatch) lastmod = thoughtBySlug.get(decodeURIComponent(thoughtMatch[1]))?.date;
      else if (route.path === '/thoughts/') lastmod = (ctx.thoughts || [])[0]?.date || ctx.today;
      return `  <url><loc>${escapeXml(`${origin}${pathUrl(ctx.base, route.path.slice(1))}`)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}</url>`;
    });
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join('\n')}
</urlset>
`;
}

function renderSearchIndex(ctx) {
  const { posts, base, contentDir } = ctx;
  const thoughts = ctx.thoughts || [];
  const entries = [
    ...posts.map((meta) => ({ meta, kind: 'post' })),
    ...thoughts.map((meta) => ({ meta, kind: 'thought' })),
  ].sort((a, b) => {
    if (a.meta.date !== b.meta.date) return a.meta.date < b.meta.date ? 1 : -1;
    const at = a.meta.time || '';
    const bt = b.meta.time || '';
    if (at !== bt) return at < bt ? 1 : -1;
    return 0;
  });
  const index = entries.map(({ meta, kind }) => {
    const isThought = kind === 'thought';
    let body = '';
    try {
      body = isThought ? loadThought(contentDir, meta.slug).body : loadPost(contentDir, meta.slug).body;
    } catch {
      body = '';
    }
    return {
      title: isThought ? thoughtTitle(ctx, meta) : postTitle(ctx, meta),
      url: isThought ? thoughtUrl(base, meta.slug) : postUrl(base, meta.slug),
      date: meta.date,
      time: meta.time || '',
      kind,
      excerpt: meta.excerpt,
      tags: meta.tags,
      content: plainText(body).slice(0, 4000),
    };
  });
  return JSON.stringify(index);
}

function readAbout(contentDir) {
  const file = path.join(contentDir, 'about.md');
  try {
    const raw = fs.readFileSync(file, 'utf8');
    const parsed = parseFrontmatter(raw);
    const title = String(parsed.data.title ?? '').trim();
    return { title, body: parsed.body.replace(/^\n+/, '') };
  } catch {
    return null;
  }
}

/**
 * Render every route for the site.
 * @param {{contentDir: string, base?: string, origin?: string, local?: boolean, includeDrafts?: boolean, repoUrl?: string, today?: string}} options
 */
export function buildRoutes(options = {}) {
  const contentDir = options.contentDir;
  if (!contentDir) throw new Error('buildRoutes requires contentDir');
  const base = normalizeBase(options.base || '/');
  const origin = normalizeOrigin(options.origin || '');
  const local = Boolean(options.local);
  const includeDrafts = options.includeDrafts ?? local;
  const today = options.today || todayString();
  const config = { ...readSiteConfig(contentDir) };
  if (options.repoUrl) config.repoUrl = options.repoUrl;

  const posts = loadPosts(contentDir, { includeDrafts });
  const thoughts = loadThoughts(contentDir, { includeDrafts });
  const tags = listTags([...posts, ...thoughts]);
  const about = readAbout(contentDir);
  const ctx = {
    contentDir,
    config,
    posts,
    thoughts,
    tags,
    about,
    hasAbout: Boolean(about),
    base,
    origin,
    local,
    today,
    lang: normalizeLang(config.lang),
  };

  const routes = [];
  routes.push({ path: '/', html: renderHome(ctx) });
  routes.push({ path: '/thoughts/', html: renderThoughts(ctx) });
  routes.push({ path: '/archive/', html: renderArchive(ctx) });
  routes.push({ path: '/tags/', html: renderTagsIndex(ctx) });
  for (const tag of tags) {
    routes.push({ path: `/tags/${tag.slug}/`, html: renderTagDetail(ctx, tag) });
  }
  if (about) routes.push({ path: '/about/', html: renderAbout(ctx) });
  posts.forEach((meta, index) => {
    const full = loadPost(contentDir, meta.slug);
    routes.push({ path: `/posts/${meta.slug}/`, html: renderPost(ctx, full, index) });
  });
  thoughts.forEach((meta, index) => {
    routes.push({ path: `/thoughts/${meta.slug}/`, html: renderThoughtPage(ctx, meta, index) });
  });
  routes.push({ path: '/404.html', html: render404(ctx), status: 404 });

  const postBySlug = new Map(posts.map((post) => [post.slug, post]));
  const thoughtBySlug = new Map(thoughts.map((thought) => [thought.slug, thought]));
  routes.push({
    path: '/search.json',
    body: renderSearchIndex(ctx),
    contentType: 'application/json; charset=utf-8',
  });
  routes.push({ path: '/rss.xml', body: renderRss(ctx), contentType: 'application/rss+xml; charset=utf-8' });
  routes.push({
    path: '/sitemap.xml',
    body: renderSitemap(ctx, routes, postBySlug, thoughtBySlug),
    contentType: 'application/xml; charset=utf-8',
  });
  routes.push({
    path: '/robots.txt',
    body: `User-agent: *\nAllow: /\n${origin ? `Sitemap: ${origin}${base}sitemap.xml\n` : ''}`,
    contentType: 'text/plain; charset=utf-8',
  });
  routes.push({
    path: '/assets/site.css',
    body: `${tokensCss}\n${katexCss}\n${markdownCss}\n${siteCss}`,
    contentType: 'text/css; charset=utf-8',
  });
  routes.push({ path: '/assets/site.js', body: siteClientJs, contentType: 'text/javascript; charset=utf-8' });
  for (const font of katexFontRoutes()) routes.push(font);
  routes.push({ path: '/favicon.svg', body: faviconSvg(), contentType: 'image/svg+xml; charset=utf-8' });

  return { routes, posts, thoughts, tags, config, base, origin, local, today, lang: ctx.lang };
}

export { ASSET_VERSION, faviconSvg, postUrl, tagUrl, thoughtUrl, pathUrl };
