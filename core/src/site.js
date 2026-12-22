import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  dateParts,
  dayOfYear,
  daysInYear,
  formatDate,
  formatMonthDayYear,
  formatWeekdayDate,
  getTagSlug,
  listTags,
  loadPost,
  loadPosts,
  parseFrontmatter,
  todayString,
} from './content.js';
import { normalizeBase, normalizeOrigin, readSiteConfig } from './config.js';
import { escapeHtml as esc, plainText, renderMarkdown } from './markdown.js';
import { markdownCss, siteClientJs, siteCss, tokensCss } from './generated-assets.js';

/* ---------- Icons ---------- */

const svg = (body, extraClass = '') =>
  `<svg${extraClass ? ` class="${extraClass}"` : ''} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

const ICON = {
  search: svg('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.4-3.4"/>'),
  sun: svg(
    '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.9 4.9 1.4 1.4"/><path d="m17.7 17.7 1.4 1.4"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m4.9 19.1 1.4-1.4"/><path d="m17.7 6.3 1.4-1.4"/>',
    'icon-sun'
  ),
  moon: svg('<path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5 8.5 8.5 0 1 0 20.5 14.2Z"/>', 'icon-moon'),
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
  .update(tokensCss + markdownCss + siteCss + siteClientJs)
  .digest('hex')
  .slice(0, 8);

/* ---------- Small helpers ---------- */

const attr = (value) => esc(String(value ?? ''));

function pathUrl(base, pathname = '') {
  return `${base}${String(pathname).replace(/^\/+/, '')}`;
}

function postUrl(base, slug) {
  return pathUrl(base, `posts/${encodeURIComponent(slug)}/`);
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

function plural(count, singular, pluralForm = `${singular}s`) {
  return `${count} ${count === 1 ? singular : pluralForm}`;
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
  const years = ctx.posts.map((post) => dateParts(post.date)?.year).filter(Boolean);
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

/* ---------- Shared partials ---------- */

function renderHeader(ctx, activeNav) {
  const { config, base, hasAbout } = ctx;
  const active = (key) => (activeNav === key ? ' class="is-active" aria-current="page"' : '');
  return `<header class="site-header">
  <div class="wrap header-inner">
    <a class="brand" href="${base}" aria-label="${attr(config.title)} — home">${esc(config.title)}</a>
    <nav class="site-nav" id="site-nav" aria-label="Primary">
      <a href="${base}"${active('home')}>Writing</a>
      <a href="${base}archive/"${active('archive')}>Archive</a>
      <a href="${base}tags/"${active('tags')}>Tags</a>
      ${hasAbout ? `<a href="${base}about/"${active('about')}>About</a>` : ''}
    </nav>
    <div class="header-actions">
      <button type="button" class="search-trigger" data-search-open aria-label="Search entries">
        ${ICON.search}
        <span>Search</span>
        <kbd>⌘K</kbd>
      </button>
      <button type="button" class="icon-btn" data-theme-toggle aria-label="Toggle color theme" title="Toggle color theme">
        ${ICON.sun}${ICON.moon}
      </button>
      <button type="button" class="icon-btn menu-btn" data-menu-toggle aria-label="Open menu" aria-expanded="false" aria-controls="site-nav">
        ${ICON.menu}
      </button>
    </div>
  </div>
</header>`;
}

function renderSearchDialog() {
  return `<dialog class="search-dialog" id="search-dialog" aria-labelledby="search-title">
  <div class="search-panel">
    <div class="search-head">
      ${ICON.search}
      <label class="sr-only" id="search-title" for="search-input">Search entries</label>
      <input class="search-input" id="search-input" type="search" placeholder="Search titles, tags, and text…" autocomplete="off" spellcheck="false">
      <kbd class="search-esc">Esc</kbd>
      <button type="button" class="search-close" data-search-close>Close</button>
    </div>
    <div class="search-results" id="search-results" role="listbox" aria-label="Search results">
      <p class="search-hint">Type to search titles, tags, and text.</p>
    </div>
    <div class="search-foot" aria-hidden="true">
      <span>↑ ↓ to select</span><span>Enter to open</span><span>Esc to close</span>
    </div>
  </div>
</dialog>`;
}

function renderFooter(ctx) {
  const { config, base, hasAbout } = ctx;
  const links = [
    `<a href="${base}archive/">Archive</a>`,
    `<a href="${base}tags/">Tags</a>`,
    hasAbout ? `<a href="${base}about/">About</a>` : '',
    `<a href="${base}rss.xml">RSS</a>`,
    config.repoUrl
      ? `<a href="${attr(config.repoUrl)}" target="_blank" rel="noopener noreferrer">GitHub</a>`
      : '',
    '<button type="button" data-search-open>Search</button>',
  ]
    .filter(Boolean)
    .join('\n      ');
  return `<footer class="site-footer">
  <div class="wrap footer-inner">
    <div class="footer-brand">
      <p class="footer-title">${esc(config.title)}</p>
      <p class="footer-tagline">${esc(config.footer)}</p>
    </div>
    <nav class="footer-links" aria-label="Footer">
      ${links}
    </nav>
  </div>
  <div class="wrap footer-bottom">
    <span>© ${yearRange(ctx)} ${esc(config.author || config.title)}</span>
    <span>Written in Markdown${ctx.posts.length ? ` · ${plural(ctx.posts.length, 'entry', 'entries')}` : ''}</span>
  </div>
</footer>`;
}

function renderLayout(ctx, options) {
  const { config, base, origin } = ctx;
  const {
    title = '',
    description = '',
    route = '',
    content = '',
    activeNav = '',
    pageClass = '',
    isPost = false,
    noindex = false,
  } = options;
  const fullTitle = title ? `${title} — ${config.title}` : `${config.title} — ${config.subtitle}`;
  const metaDescription = description || config.description;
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
<html lang="${attr(config.lang || 'en')}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(fullTitle)}</title>
  <meta name="description" content="${attr(metaDescription)}">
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
      try {
        var saved = localStorage.getItem('daily-theme');
        var theme = (saved === 'dark' || saved === 'light')
          ? saved
          : (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
        document.documentElement.dataset.theme = theme;
      } catch (error) {
        document.documentElement.dataset.theme = 'light';
      }
    })();
  </script>
</head>
<body class="${attr(pageClass)}" data-base="${attr(base)}" data-search-index="${base}search.json">
  <a class="skip-link" href="#main">Skip to content</a>
  ${renderHeader(ctx, activeNav)}
  <main id="main">
${content}
  </main>
  ${renderFooter(ctx)}
  ${renderSearchDialog()}
  ${ctx.local ? '<div class="local-ribbon">Local preview · drafts visible</div>' : ''}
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

function renderEntryRow(post, base) {
  const parts = dateParts(post.date);
  const tags = post.tags
    .slice(0, 4)
    .map((tag) => `<span class="entry-tag">#${esc(tag)}</span>`)
    .join('');
  return `<li class="entry-item">
        <a class="entry-row" href="${postUrl(base, post.slug)}">
          <time class="entry-date" datetime="${attr(post.date)}">
            <span class="entry-day">${parts.day}</span>
            <span class="entry-month">${parts.monthShort} ${parts.year}</span>
          </time>
          <span class="entry-body">
            <span class="entry-title-row">
              <span class="entry-title">${esc(post.displayTitle)}</span>
              ${post.draft ? '<span class="badge-draft">Draft</span>' : ''}
            </span>
            <span class="entry-excerpt">${esc(post.excerpt)}</span>
            <span class="entry-meta">
              <span class="entry-read">${post.readingTime} min read</span>
              ${tags}
            </span>
          </span>
          <span class="entry-go" aria-hidden="true">${ICON.arrowRight}</span>
        </a>
      </li>`;
}

function renderEntryList(posts, base) {
  return `<ol class="entry-list">
      ${posts.map((post) => renderEntryRow(post, base)).join('\n      ')}
    </ol>`;
}

/* ---------- Pages ---------- */

function renderHome(ctx) {
  const { posts, tags, config, base, today } = ctx;
  const parts = dateParts(today) || dateParts(todayString());
  const latest = posts[0];
  const doy = dayOfYear(today);
  const totalDays = daysInYear(parts.year);

  const hero = `<section class="home-hero wrap">
  <p class="hero-date">
    <time datetime="${attr(today)}">${esc(formatWeekdayDate(today))}</time>
    <span class="dot" aria-hidden="true">·</span>
    <span>Day ${doy} of ${totalDays}</span>
  </p>
  <h1 class="hero-title">${esc(config.subtitle)}</h1>
  <div class="hero-row">
    <p class="hero-desc">${esc(config.description)}</p>
    <div class="hero-actions">
      ${
        latest
          ? `<a class="btn btn-primary" href="${postUrl(base, latest.slug)}">Read the latest ${ICON.arrowRight}</a>`
          : ''
      }
      <a class="text-link" href="${base}archive/">Browse the archive</a>
    </div>
  </div>
  <p class="hero-stats">
    ${
      posts.length
        ? `<span>${plural(posts.length, 'entry', 'entries')}</span><span class="dot" aria-hidden="true">·</span><span>${plural(tags.length, 'tag')}</span><span class="dot" aria-hidden="true">·</span><span>Updated ${esc(formatMonthDayYear(latest.date))}</span>`
        : '<span>No entries yet — open Daybook and write the first one.</span>'
    }
  </p>
</section>`;

  const logbook = posts.length
    ? renderEntryList(posts, base)
    : `<div class="empty-state">
        <h2>Nothing here yet.</h2>
        <p>Open the Daybook app and write your first entry.</p>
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
    : '<p class="rail-empty">No tags yet.</p>';

  const content = `${hero}
<section class="home-body wrap">
  <div class="logbook">
    <div class="section-head">
      <h2 class="section-title">Writing</h2>
      <span class="section-note">Newest first</span>
    </div>
    ${logbook}
  </div>
  <aside class="home-rail" aria-label="Sidebar">
    <section class="rail-block">
      <h2 class="rail-title">Tags</h2>
      ${tagIndex}
    </section>
    <section class="rail-block">
      <h2 class="rail-title">Subscribe</h2>
      <p>New entries arrive in any RSS reader.</p>
      <a class="rss-button" href="${base}rss.xml">${ICON.rss}<span>RSS feed</span></a>
    </section>
    <section class="rail-block">
      <h2 class="rail-title">Colophon</h2>
      <p>Written in plain Markdown. Published with GitHub Pages.</p>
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
          const parts = dateParts(post.date);
          const tags = post.tags
            .slice(0, 2)
            .map((tag) => `#${esc(tag)}`)
            .join(' ');
          return `<a class="archive-row" href="${postUrl(base, post.slug)}">
          <span class="archive-date">${parts.monthShort} ${parts.dayPadded}</span>
          <span class="archive-title">${esc(post.displayTitle)}${post.draft ? ' <span class="badge-draft">Draft</span>' : ''}</span>
          <span class="archive-tags">${tags}</span>
        </a>`;
        })
        .join('\n        ');
      return `<section class="archive-year" aria-label="${year}">
      <div class="archive-year-head">
        <span class="archive-year-num">${year}</span>
        <span class="archive-year-count">${plural(list.length, 'entry', 'entries')}</span>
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
      <h1 class="page-title">Archive</h1>
      <p class="page-desc">Every entry, gathered by year.</p>
    </div>
    <div class="page-count"><strong>${posts.length}</strong><span>${posts.length === 1 ? 'entry' : 'entries'}</span></div>
  </header>
  ${
    posts.length
      ? yearsMarkup
      : '<div class="empty-state"><h2>No entries yet.</h2><p>Once you write the first one, it will show up here.</p></div>'
  }
</div>`;

  return renderLayout(ctx, {
    title: 'Archive',
    description: 'Every entry, gathered by year.',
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
        <span class="tag-row-count">${plural(tag.count, 'entry', 'entries')}</span>
        <span class="tag-row-arrow" aria-hidden="true">${ICON.arrowRight}</span>
      </a>`
    )
    .join('\n      ');

  const content = `<div class="wrap archive-page">
  <header class="page-head">
    <div>
      <h1 class="page-title">Tags</h1>
      <p class="page-desc">Browse the notebook by theme.</p>
    </div>
    <div class="page-count"><strong>${tags.length}</strong><span>${tags.length === 1 ? 'tag' : 'tags'}</span></div>
  </header>
  ${
    tags.length
      ? `<div class="tag-board">\n      ${rows}\n  </div>`
      : '<div class="empty-state"><h2>No tags yet.</h2><p>Add tags to your entries and they will gather here.</p></div>'
  }
</div>`;

  return renderLayout(ctx, {
    title: 'Tags',
    description: 'Browse all entries by theme.',
    route: 'tags/',
    content,
    activeNav: 'tags',
    pageClass: 'page-tags',
  });
}

function renderTagDetail(ctx, tag) {
  const { posts, base } = ctx;
  const list = posts.filter((post) => post.tags.some((name) => getTagSlug(name) === tag.slug));
  const content = `<div class="wrap tag-detail">
  <header class="tag-detail-head">
    <a class="back-link" href="${base}tags/">${ICON.arrowLeft}<span>All tags</span></a>
    <h1 class="tag-detail-title"><span class="hash">#</span>${esc(tag.name)}</h1>
    <p class="tag-detail-desc">${plural(list.length, 'entry', 'entries')}, newest first.</p>
  </header>
  ${renderEntryList(list, base)}
</div>`;

  return renderLayout(ctx, {
    title: `#${tag.name}`,
    description: `All entries tagged “${tag.name}” — ${plural(list.length, 'entry', 'entries')}.`,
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
  });
  const content = `<div class="wrap about-page">
  <header class="page-head">
    <div>
      <h1 class="page-title">${esc(about.title || 'About')}</h1>
      <p class="page-desc">${esc(ctx.config.footer)}</p>
    </div>
  </header>
  <div class="about-body prose">
    ${html}
  </div>
</div>`;
  return renderLayout(ctx, {
    title: about.title || 'About',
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
  });

  const tocItems = headings
    .map(
      (heading) =>
        `<li class="toc-h${heading.level}"><a href="#${attr(heading.slug)}">${esc(heading.text)}</a></li>`
    )
    .join('\n        ');

  const tocAside = headings.length
    ? `<aside class="post-toc" aria-label="Table of contents">
      <p class="toc-label">On this page</p>
      <ul>
        ${tocItems}
      </ul>
    </aside>`
    : '';

  const tocMobile = headings.length
    ? `<details class="toc-mobile">
      <summary>On this page</summary>
      <ul>
        ${tocItems}
      </ul>
    </details>`
    : '';

  const kickerItems = [
    `<time datetime="${attr(post.date)}">${esc(formatDate(post.date))}</time>`,
    post.weather ? `<span class="kicker-item">${ICON.cloud}${esc(post.weather)}</span>` : '',
    post.mood ? `<span class="kicker-item">${ICON.smile}${esc(post.mood)}</span>` : '',
    post.location ? `<span class="kicker-item">${ICON.pin}${esc(post.location)}</span>` : '',
    `<span class="kicker-item">${ICON.clock}${post.readingTime} min read</span>`,
  ]
    .filter(Boolean)
    .join('\n            <span class="kicker-sep" aria-hidden="true">·</span>\n            ');

  const cover = post.cover
    ? `<figure class="post-cover"><img src="${attr(coverUrl(post.cover, base))}" alt="${attr(post.displayTitle)}" loading="lazy" decoding="async"></figure>`
    : '';

  const newer = posts[index - 1];
  const older = posts[index + 1];
  const postNav = `<nav class="post-nav" aria-label="Adjacent entries">
      ${
        older
          ? `<a class="post-nav-item prev" href="${postUrl(base, older.slug)}"><span class="post-nav-label">← Older</span><span class="post-nav-title">${esc(older.displayTitle)}</span></a>`
          : '<span class="post-nav-item is-empty" aria-hidden="true"></span>'
      }
      ${
        newer
          ? `<a class="post-nav-item next" href="${postUrl(base, newer.slug)}"><span class="post-nav-label">Newer →</span><span class="post-nav-title">${esc(newer.displayTitle)}</span></a>`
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
        ${post.draft ? '<div class="draft-banner">Draft · This entry is not yet on the public site.</div>' : ''}
        <header class="post-header">
          <p class="post-kicker">
            ${kickerItems}
          </p>
          <h1 class="post-title">${esc(post.displayTitle)}</h1>
          <div class="post-meta">
            <div class="post-tags">
              ${post.tags.length ? renderTagChips(post.tags, base) : ''}
            </div>
            <span class="post-words">${plural(post.wordCount, 'word')}</span>
          </div>
        </header>
        ${cover}
        <div class="post-body prose">
${html}
        </div>
        <footer class="post-end">
          <span class="post-end-note">Filed ${esc(formatMonthDayYear(post.date))}</span>
          <a class="post-back" href="${base}archive/">Back to archive →</a>
        </footer>
      </article>
      ${postNav}
    </div>
  </div>
</div>`;

  return renderLayout(ctx, {
    title: post.displayTitle,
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
  <h1 class="not-found-title">This page isn’t in the daybook.</h1>
  <p class="not-found-desc">The link may be wrong, or the entry has moved.</p>
  <a class="btn btn-primary" href="${ctx.base}">Back to home ${ICON.arrowRight}</a>
</section>`;
  return renderLayout(ctx, {
    title: 'Page not found',
    description: 'The page you requested does not exist.',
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
  const origin = ctx.origin || 'https://example.com';
  const siteLink = `${origin}${base}`;
  const rssLink = `${origin}${base}rss.xml`;
  const items = posts
    .slice(0, 30)
    .map((meta) => {
      const post = loadPost(ctx.contentDir, meta.slug);
      const link = `${origin}${postUrl(base, meta.slug)}`;
      const { html } = renderMarkdown(post.body, {
        imageResolver: (src) =>
          src.startsWith('/images/') ? `${origin}${base}images/${src.slice('/images/'.length)}` : src,
        linkResolver: (href) => {
          if (base !== '/' && href.startsWith(base)) return `${origin}${href}`;
          return `${origin}${pathUrl(base, href.slice(1))}`;
        },
      });
      const pubDate = new Date(`${meta.date}T04:00:00Z`).toUTCString();
      return `<item>
      <title>${escapeXml(meta.displayTitle)}</title>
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
    <language>${escapeXml(config.lang || 'en')}</language>
    <atom:link href="${escapeXml(rssLink)}" rel="self" type="application/rss+xml"/>
    <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>
    ${items}
  </channel>
</rss>
`;
}

function renderSitemap(ctx, routes, postBySlug) {
  const origin = ctx.origin || 'https://example.com';
  const urls = routes
    .filter((route) => route.path.endsWith('/'))
    .map((route) => {
      const postMatch = /^\/posts\/([^/]+)\/$/.exec(route.path);
      const lastmod = postMatch ? postBySlug.get(decodeURIComponent(postMatch[1]))?.date : ctx.today;
      return `  <url><loc>${escapeXml(`${origin}${pathUrl(ctx.base, route.path.slice(1))}`)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}</url>`;
    });
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join('\n')}
</urlset>
`;
}

function renderSearchIndex(posts, base, contentDir) {
  const index = posts.map((meta) => {
    let body = '';
    try {
      body = loadPost(contentDir, meta.slug).body;
    } catch {
      body = '';
    }
    return {
      title: meta.displayTitle,
      url: postUrl(base, meta.slug),
      date: meta.date,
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
    const title = String(parsed.data.title ?? '').trim() || 'About';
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
  const tags = listTags(posts);
  const about = readAbout(contentDir);
  const ctx = {
    contentDir,
    config,
    posts,
    tags,
    about,
    hasAbout: Boolean(about),
    base,
    origin,
    local,
    today,
  };

  const routes = [];
  routes.push({ path: '/', html: renderHome(ctx) });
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
  routes.push({ path: '/404.html', html: render404(ctx), status: 404 });

  const postBySlug = new Map(posts.map((post) => [post.slug, post]));
  routes.push({
    path: '/search.json',
    body: renderSearchIndex(posts, base, contentDir),
    contentType: 'application/json; charset=utf-8',
  });
  routes.push({ path: '/rss.xml', body: renderRss(ctx), contentType: 'application/rss+xml; charset=utf-8' });
  routes.push({
    path: '/sitemap.xml',
    body: renderSitemap(ctx, routes, postBySlug),
    contentType: 'application/xml; charset=utf-8',
  });
  routes.push({
    path: '/robots.txt',
    body: `User-agent: *\nAllow: /\n${origin ? `Sitemap: ${origin}${base}sitemap.xml\n` : ''}`,
    contentType: 'text/plain; charset=utf-8',
  });
  routes.push({
    path: '/assets/site.css',
    body: `${tokensCss}\n${markdownCss}\n${siteCss}`,
    contentType: 'text/css; charset=utf-8',
  });
  routes.push({ path: '/assets/site.js', body: siteClientJs, contentType: 'text/javascript; charset=utf-8' });
  routes.push({ path: '/favicon.svg', body: faviconSvg(), contentType: 'image/svg+xml; charset=utf-8' });

  return { routes, posts, tags, config, base, origin, local, today };
}

export { ASSET_VERSION, faviconSvg, postUrl, tagUrl, pathUrl };
