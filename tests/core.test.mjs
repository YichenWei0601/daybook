import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  appPlural,
  appT,
  buildRoutes,
  createAnotherPost,
  createDailyPost,
  createThought,
  dailyTemplateBody,
  dateParts,
  formatDate,
  formatMonthDay,
  formatMonthDayYear,
  formatMonthYear,
  formatMonthYearShort,
  formatWeekdayDate,
  getTagSlug,
  loadEntries,
  loadPost,
  loadPosts,
  loadThought,
  loadThoughts,
  normalizeLang,
  normalizeTheme,
  normalizeTimeValue,
  parseFrontmatter,
  plainText,
  excerpt,
  renderMarkdown,
  savePost,
  saveThought,
  serializePost,
  serializeThought,
  sitePlural,
  siteT,
  startPreviewServer,
  thoughtFilePath,
  toTimeString,
  writeSiteConfig,
  dayOfYear,
  daysInYear,
} from '@daily/core';

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, '..');

function makeContentDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'daily-core-test-'));
  fs.mkdirSync(path.join(dir, 'posts'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'images', '2026', '12'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'site.json'),
    JSON.stringify({
      title: 'Test Daybook',
      subtitle: 'Notes from the test.',
      description: 'Test description',
      author: 'Tester',
      footer: 'Footer line',
      lang: 'en',
    })
  );
  fs.writeFileSync(
    path.join(dir, 'about.md'),
    '---\ntitle: About this site\n---\n\nThis is the about page. See [RSS](/rss.xml).\n'
  );
  fs.writeFileSync(
    path.join(dir, 'posts', '2026-12-20.md'),
    `---
title: Published entry
date: 2026-12-20
tags: [Thinking, Daily]
mood: Calm
weather: Clear
location: Study
---

This is the opening line, with ==highlight== and an image, plus [RSS](/rss.xml), [Archive](/archive/) and [prefixed archive](/daily/archive/).

## First section

![Sample image](/images/2026/12/pic.png)

> [!NOTE]
> A note.

- [x] Done
- [ ] Not done

\`\`\`js
const answer = 42;
\`\`\`
`
  );
  fs.writeFileSync(
    path.join(dir, 'posts', '2026-12-21.md'),
    `---
title: Still a draft
date: 2026-12-21
tags: [Drafts]
draft: true
---

Draft body.
`
  );
  fs.writeFileSync(path.join(dir, 'images', '2026', '12', 'pic.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]));
  return dir;
}

test('date helpers format English dates, weekdays, day-of-year and reject invalid dates', () => {
  const parts = dateParts('2026-12-22');
  assert.equal(parts.weekday, 'Tuesday');
  assert.equal(parts.weekdayShort, 'Tue');
  assert.equal(parts.monthName, 'December');
  assert.equal(parts.monthShort, 'Dec');
  assert.equal(formatDate('2026-12-22'), 'December 22, 2026');
  assert.equal(formatMonthDay('2026-12-22'), 'Dec 22');
  assert.equal(formatMonthDayYear('2026-12-22'), 'Dec 22, 2026');
  assert.equal(formatWeekdayDate('2026-12-22'), 'Tuesday, December 22, 2026');
  assert.equal(dayOfYear('2026-12-22'), 356);
  assert.equal(daysInYear(2026), 365);
  assert.equal(daysInYear(2028), 366);
  assert.equal(dateParts('2026-02-30'), null);
});

test('frontmatter round-trips through savePost / loadPost', () => {
  const contentDir = fs.mkdtempSync(path.join(os.tmpdir(), 'daily-save-test-'));
  const meta = {
    title: 'Title: with colon # and symbols',
    date: '2026-12-22',
    tags: ['testing', ' writing ', 'testing', '#tag'],
    mood: 'Happy',
    weather: '',
    location: 'Home',
    draft: true,
    cover: '/images/2026/12/cover.png',
    extra: { customField: 'keep-me' },
  };
  const serialized = serializePost(meta, 'First line of the body\n\n## Section\nContent.\n');
  assert.match(serialized, /^---\n/);
  const parsed = parseFrontmatter(serialized);
  assert.equal(parsed.error, null);
  assert.equal(parsed.data.title, meta.title);
  assert.equal(parsed.data.date, '2026-12-22');
  assert.deepEqual(parsed.data.tags, ['testing', 'writing', 'tag']);
  assert.equal(parsed.data.draft, true);
  assert.equal(parsed.data.weather, undefined);
  assert.equal(parsed.data.customField, 'keep-me');

  const saved = savePost(contentDir, { slug: '2026-12-22', meta, body: 'First line of the body\n\n## Section\nContent.' });
  assert.equal(saved.title, meta.title);
  assert.deepEqual(saved.tags, ['testing', 'writing', 'tag']);
  assert.equal(saved.draft, true);
  assert.equal(saved.displayTitle, meta.title);
  assert.equal(saved.extra.customField, 'keep-me');
  assert.match(fs.readFileSync(path.join(contentDir, 'posts', '2026-12-22.md'), 'utf8'), /keep-me/);
});

test('loadPosts filters drafts and sorts newest first', () => {
  const contentDir = makeContentDir();
  const all = loadPosts(contentDir, { includeDrafts: true });
  assert.deepEqual(all.map((post) => post.slug), ['2026-12-21', '2026-12-20']);
  const published = loadPosts(contentDir, { includeDrafts: false });
  assert.deepEqual(published.map((post) => post.slug), ['2026-12-20']);
  assert.equal(published[0].displayTitle, 'Published entry');
  assert.equal(published[0].readingTime >= 1, true);
  assert.equal(getTagSlug('Monthly Notes/2026'), 'monthly-notes-2026');
  assert.equal(getTagSlug('思考 笔记'), '思考-笔记');
});

test('markdown renderer covers headings, callouts, tasks, tables, code and image rewriting', () => {
  const source = `## First Section Hello

### Subsection

## First Section Hello

> [!WARNING]
> Mind the step.

- [x] Done
- [ ] Not done

==highlight== and an [external link](https://example.com) plus a note[^1].

| A | B |
| --- | --- |
| 1 | 2 |

![Sample](/images/2026/12/pic.png)

\`\`\`js
const answer = 42;
\`\`\`

[^1]: Footnote text.
`;
  const { html, headings } = renderMarkdown(source, { assetBase: '/daily/images/' });
  assert.match(html, /<h2 id="first-section-hello">/);
  assert.match(html, /<h2 id="first-section-hello-2">/);
  assert.equal(headings.length, 3);
  assert.deepEqual(headings.map((h) => h.slug), ['first-section-hello', 'subsection', 'first-section-hello-2']);
  assert.match(html, /<blockquote class="callout callout-warning">/);
  assert.match(html, /<div class="callout-title" data-i18n="callout.warning">Warning<\/div>/);
  assert.match(html, /class="task-list-item-checkbox" checked type="checkbox"/);
  assert.match(html, /class="task-list-item-checkbox" type="checkbox"/);
  assert.match(html, /<mark>highlight<\/mark>/);
  assert.match(html, /<a href="https:\/\/example\.com" target="_blank" rel="noopener noreferrer">external link<\/a>/);
  assert.match(html, /<div class="table-wrap"><table>/);
  assert.match(html, /<img src="\/daily\/images\/2026\/12\/pic\.png" alt="Sample" loading="lazy" decoding="async">/);
  assert.match(html, /<div class="code-block" data-lang="js">/);
  assert.match(html, /<code class="hljs language-js">/);
  assert.match(html, /data-copy-code data-i18n="code.copy">Copy<\/button>/);
  assert.match(html, /class="footnotes"/);

  const custom = renderMarkdown('![Image](/images/a.png)', {
    imageResolver: (src) => `daily-asset://content${src}`,
  });
  assert.match(custom.html, /src="daily-asset:\/\/content\/images\/a\.png"/);

  // Root-relative links are rewritten for project Pages base paths.
  const linked = renderMarkdown('[RSS](/rss.xml) [Relative](../about/) [External](https://example.com) [Anchor](#x)', {
    basePath: '/daily/',
  });
  assert.match(linked.html, /href="\/daily\/rss\.xml"/);
  assert.match(linked.html, /href="\.\.\/about\/"/);
  assert.match(linked.html, /href="#x"/);
  assert.match(linked.html, /href="https:\/\/example\.com"/);
});

test('markdown renders LaTeX math with \\(...\\), \\[...\\], $...$ and $$...$$', () => {
  const source = [
    String.raw`Inline \(a^2 + b^2 = c^2\) and $x_1 + x_2$ side by side.`,
    '',
    String.raw`\[ E = mc^2 \]`,
    '',
    '$$',
    String.raw`\int_0^1 x^2 \, dx = \frac{1}{3}`,
    '$$',
    '',
    String.raw`Inline display $$y = mx + b$$ inside a sentence.`,
    '',
    '$$\\begin{aligned}',
    'a &= b + c \\\\',
    'd &= e - f',
    '\\end{aligned}$$',
    '',
    String.raw`\[`,
    'z = 1',
    '\\]',
  ].join('\n');
  const { html } = renderMarkdown(source);

  // inline: \(...\) and $...$; block: \[...\], multi-line $$...$$, single-line aligned $$...$$
  assert.equal((html.match(/class="math math-inline"/g) || []).length, 2);
  assert.equal((html.match(/class="math math-block"/g) || []).length, 4);
  // display math written inside a sentence still renders in display mode
  assert.equal((html.match(/class="math math-display"/g) || []).length, 1);
  assert.equal((html.match(/class="katex"/g) || []).length, 7);
  assert.equal((html.match(/class="katex-display"/g) || []).length, 5);
  assert.doesNotMatch(html, /katex-error/);
  // The delimiters themselves never leak into the output.
  assert.doesNotMatch(html, /\\\(|\\\)|\\\[|\\\]|\$\$/);
  // Display blocks are standalone blocks, not wrapped in a paragraph.
  assert.doesNotMatch(html, /<p>\s*<div class="math math-block">/);

  const annotations = [...html.matchAll(/<annotation encoding="application\/x-tex">([\s\S]*?)<\/annotation>/g)].map(
    (match) => match[1]
  );
  assert.deepEqual(annotations, [
    'a^2 + b^2 = c^2',
    'x_1 + x_2',
    'E = mc^2',
    '\\int_0^1 x^2 \\, dx = \\frac{1}{3}',
    'y = mx + b',
    '\\begin{aligned}\na &amp;= b + c \\\\\nd &amp;= e - f\n\\end{aligned}',
    'z = 1',
  ]);
  // MathML + HTML output makes formulas accessible to screen readers.
  assert.match(html, /<span class="katex-mathml"><math xmlns="http:\/\/www\.w3\.org\/1998\/Math\/MathML"/);
  assert.match(html, /<span class="katex-html" aria-hidden="true">/);

  // Headings keep the formula source for the table of contents and anchors.
  const heading = renderMarkdown(String.raw`## The $E = mc^2$ idea`);
  assert.equal(heading.headings[0].text, 'The E = mc^2 idea');
  assert.equal(heading.headings[0].slug, 'the-e-mc2-idea');
  assert.match(heading.html, /<h2 id="the-e-mc2-idea">The <span class="math math-inline">/);

  // Math works in callouts, lists and quotes too.
  const nested = renderMarkdown('> [!TIP]\n> Formula $a^2$ here.\n\n- item with \\(b\\)\n- item with \\[c\\]\n');
  assert.equal((nested.html.match(/class="katex"/g) || []).length, 3);
  assert.match(nested.html, /<div class="callout-title" data-i18n="callout.tip">Tip<\/div>/);
});

test('markdown leaves currency, code and invalid TeX safe from math rendering', () => {
  // $5 and $10 are prices, \$ is an escaped dollar, and code stays literal.
  const plain = renderMarkdown(
    'It costs $5 and $10 today, so $USD is fine. Escaped \\$20 too.\n\nRun `$x^2$` and `\\(y\\)` as code.\n\n```tex\n$$x^2$$\n\\[y\\]\n```'
  );
  assert.equal((plain.html.match(/class="katex"/g) || []).length, 0);
  assert.doesNotMatch(plain.html, /math-inline|math-block|math-display/);
  assert.match(plain.html, /It costs \$5 and \$10 today, so \$USD is fine\. Escaped \$20 too\./);
  assert.match(plain.html, /<code>\$x\^2\$<\/code>/);
  assert.match(plain.html, /<code>\\\(y\\\)<\/code>/);
  assert.match(plain.html, /\$\$x\^2\$\$/);
  // Unclosed delimiters stay as ordinary text.
  const unclosed = renderMarkdown('An unclosed $x + 1 and a lone \\( here.');
  assert.equal((unclosed.html.match(/class="katex"/g) || []).length, 0);
  assert.match(unclosed.html, /An unclosed \$x \+ 1 and a lone \( here\./);

  // Invalid TeX renders as an inline error instead of breaking the page.
  const broken = renderMarkdown(String.raw`Broken $\frac{1}$ here, still readable.`);
  assert.match(broken.html, /katex-error/);
  assert.match(broken.html, /still readable\./);
  assert.doesNotMatch(broken.html, /class="katex"/);
});

test('plain text, excerpts and search index strip math delimiters', () => {
  const text = plainText(String.raw`Area $\pi r^2$ and \(\alpha = \frac{1}{2}\), also \[E = mc^2\].`);
  assert.doesNotMatch(text, /\$|\\\(|\\\)|\\\[|\\\]|\\frac/);
  assert.match(text, /Area\s+pi\s+r\^2\s+and\s+alpha\s+frac\s+1 2/);
  assert.match(text, /also\s+E\s+mc\^2/);
  assert.match(excerpt(String.raw`$$\frac{a}{b}$$ is a fraction.`), /^frac a b is a fraction\.$/);
});

test('sourceLines option annotates blocks with their 1-based Markdown lines', () => {
  const source = [
    'First paragraph',
    'continues here.',
    '',
    '## Heading',
    '',
    '> [!TIP]',
    '> Callout body.',
    '',
    '- item one',
    '- item two',
    '',
    '| A | B |',
    '| --- | --- |',
    '| 1 | 2 |',
    '',
    '```js',
    'const a = 1;',
    '```',
    '',
    '$$',
    'x = 1',
    '$$',
  ].join('\n');
  const { html } = renderMarkdown(source, { sourceLines: true });
  assert.match(html, /<p data-source-line="1" data-source-end-line="2">First paragraph/);
  assert.match(html, /<h2 id="heading" data-source-line="4" data-source-end-line="4">Heading<\/h2>/);
  assert.match(html, /<blockquote class="callout callout-tip" data-source-line="6" data-source-end-line="7">/);
  assert.match(html, /<p data-source-line="6" data-source-end-line="7">Callout body\.<\/p>/);
  assert.match(html, /<li data-source-line="9" data-source-end-line="9">item one<\/li>/);
  assert.match(html, /<li data-source-line="10" data-source-end-line="11">item two<\/li>/);
  assert.match(html, /<table data-source-line="12" data-source-end-line="14">/);
  assert.match(html, /<div class="code-block" data-lang="js" data-source-line="16" data-source-end-line="18">/);
  assert.match(html, /<div class="math math-block" data-source-line="20" data-source-end-line="22">/);

  // Every start line exists in the source, and the first one is the paragraph's first line.
  const lines = source.split('\n');
  for (const match of html.matchAll(/data-source-line="(\d+)"/g)) {
    const n = Number(match[1]);
    assert.ok(n >= 1 && n <= lines.length, `line ${n} is inside the document`);
    assert.ok(lines[n - 1].trim().length > 0, `line ${n} is not blank`);
  }
  assert.equal(lines[0], 'First paragraph');

  // Nothing editor-specific leaks into the normal render used by the website and feeds.
  assert.doesNotMatch(renderMarkdown(source).html, /data-source-line/);
});

test('buildRoutes renders base-aware links, feeds, search, tags and drafts', () => {
  const contentDir = makeContentDir();
  const result = buildRoutes({
    contentDir,
    base: '/daily',
    origin: 'https://user.github.io/',
    today: '2026-12-22',
    repoUrl: 'https://github.com/user/daily',
  });
  const map = new Map(result.routes.map((route) => [route.path, route]));
  assert.ok(map.has('/'));
  assert.ok(map.has('/archive/'));
  assert.ok(map.has('/tags/'));
  assert.ok(map.has('/tags/thinking/'));
  assert.ok(map.has('/about/'));
  assert.ok(map.has('/posts/2026-12-20/'));
  assert.ok(!map.has('/posts/2026-12-21/'), 'draft is excluded from the public build');
  assert.ok(map.has('/404.html'));
  assert.ok(map.has('/assets/site.css'));
  assert.ok(map.has('/assets/site.js'));
  assert.ok(map.has('/favicon.svg'));
  assert.ok(map.has('/search.json'));
  assert.ok(map.has('/rss.xml'));
  assert.ok(map.has('/sitemap.xml'));
  assert.ok(map.has('/robots.txt'));

  // KaTeX stylesheet + woff2 fonts ship with the site assets.
  const css = map.get('/assets/site.css').body;
  assert.match(css, /@font-face\{[^}]*font-family:KaTeX_Main/);
  assert.match(css, /url\(fonts\/KaTeX_Main-Regular\.woff2\)/);
  assert.doesNotMatch(css, /\.(woff|ttf)\)/, 'only woff2 font sources are shipped');
  const fontNames = [...new Set([...css.matchAll(/url\(fonts\/([^)]+)\)/g)].map((match) => match[1]))];
  assert.ok(fontNames.length >= 15, `KaTeX font faces in CSS (${fontNames.length})`);
  for (const name of fontNames) {
    const fontRoute = map.get(`/assets/fonts/${name}`);
    assert.ok(fontRoute && Buffer.isBuffer(fontRoute.body), `font route exists for ${name}`);
    assert.equal(fontRoute.contentType, 'font/woff2');
  }
  assert.equal(
    map.get('/assets/fonts/KaTeX_Main-Regular.woff2').body.subarray(0, 4).toString('latin1'),
    'wOF2',
    'embedded font is a real woff2 file'
  );

  const home = map.get('/').html;
  assert.match(home, /<html lang="en" data-lang="en">/);
  assert.match(home, /href="\/daily\/assets\/site\.css\?v=/);
  assert.match(home, /href="\/daily\/posts\/2026-12-20\/"/);
  assert.match(home, /data-search-index="\/daily\/search\.json"/);
  assert.match(home, /href="\/daily\/archive\/"/);
  assert.match(home, /Test Daybook/);
  assert.match(home, /Notes from the test\./);
  assert.match(home, /Tuesday, December 22, 2026/);
  assert.match(home, /Day 356 of 365/);
  assert.match(home, /1 entry/);
  assert.match(home, /href="https:\/\/github\.com\/user\/daily"/);
  assert.doesNotMatch(home, /Still a draft/);
  assert.doesNotMatch(home, /Local preview · drafts visible/);

  const post = map.get('/posts/2026-12-20/').html;
  assert.match(post, /<link rel="canonical" href="https:\/\/user\.github\.io\/daily\/posts\/2026-12-20\/">/);
  assert.match(post, /src="\/daily\/images\/2026\/12\/pic\.png"/);
  assert.match(post, /href="#first-section"/);
  assert.match(post, /class="post-toc"/);
  assert.match(post, /href="\/daily\/tags\/thinking\/"/);
  assert.match(post, /class="callout callout-note"/);
  assert.match(post, /data-copy-code/);
  assert.match(post, /href="\/daily\/rss\.xml"/);
  assert.match(post, /href="\/daily\/archive\/"/);
  assert.doesNotMatch(post, /\/daily\/daily\//);

  const tagHtml = map.get('/tags/thinking/').html;
  assert.match(tagHtml, /<span class="hash">#<\/span>Thinking/);
  assert.match(tagHtml, /href="\/daily\/posts\/2026-12-20\/"/);
  assert.match(tagHtml, /1 entry, newest first/);

  const aboutHtml = map.get('/about/').html;
  assert.match(aboutHtml, /This is the about page\./);
  assert.match(aboutHtml, /<a href="\/daily\/rss\.xml">RSS<\/a>/);

  const search = JSON.parse(map.get('/search.json').body);
  assert.equal(search.length, 1);
  assert.equal(search[0].url, '/daily/posts/2026-12-20/');
  assert.match(search[0].content, /This is the opening line/);
  assert.deepEqual(search[0].tags, ['Thinking', 'Daily']);

  const rss = map.get('/rss.xml').body;
  assert.match(rss, /<link>https:\/\/user\.github\.io\/daily\/posts\/2026-12-20\/<\/link>/);
  assert.match(rss, /<content:encoded><!\[CDATA\[/);
  assert.match(rss, /https:\/\/user\.github\.io\/daily\/images\/2026\/12\/pic\.png/);
  assert.match(rss, /<title>Published entry<\/title>/);
  assert.match(rss, /<language>en<\/language>/);
  assert.match(rss, /href="https:\/\/user\.github\.io\/daily\/rss\.xml"/);
  assert.match(rss, /href="https:\/\/user\.github\.io\/daily\/archive\/"/);
  assert.doesNotMatch(rss, /\/daily\/daily\//);

  const sitemap = map.get('/sitemap.xml').body;
  assert.match(sitemap, /<loc>https:\/\/user\.github\.io\/daily\/posts\/2026-12-20\/<\/loc>/);
  assert.match(sitemap, /<loc>https:\/\/user\.github\.io\/daily\/tags\/thinking\/<\/loc>/);
  assert.doesNotMatch(sitemap, /\/assets\/fonts\//, 'fonts are not listed in the sitemap');
  assert.match(map.get('/robots.txt').body, /Sitemap: https:\/\/user\.github\.io\/daily\/sitemap\.xml/);

  const notFound = map.get('/404.html');
  assert.equal(notFound.status, 404);
  assert.match(notFound.html, /This page isn’t in the daybook\./);
  assert.match(notFound.html, /<meta name="robots" content="noindex">/);
  assert.match(notFound.html, /href="\/daily\/assets\/site\.css/);

  // Local preview mode: drafts are visible, marked, and live-reload is wired in.
  const local = buildRoutes({ contentDir, local: true, base: '/', today: '2026-12-22' });
  const localMap = new Map(local.routes.map((route) => [route.path, route]));
  assert.ok(localMap.has('/posts/2026-12-21/'));
  const draftHtml = localMap.get('/posts/2026-12-21/').html;
  assert.match(draftHtml, /Draft · This entry is not yet on the public site\./);
  assert.match(draftHtml, /Local preview · drafts visible/);
  assert.match(draftHtml, /new EventSource\('\/__daily\/events'\)/);
  assert.match(localMap.get('/').html, /Still a draft/);
});

test('preview server serves live routes, images, port fallback and safe 404s', async () => {
  const contentDir = makeContentDir();
  const server = await startPreviewServer({ contentDir, port: 0, watch: false });
  try {
    assert.match(server.url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
    const home = await fetch(server.url);
    assert.equal(home.status, 200);
    assert.match(await home.text(), /Test Daybook/);

    const draft = await fetch(`${server.url}posts/2026-12-21/`);
    assert.equal(draft.status, 200);
    const draftHtml = await draft.text();
    assert.match(draftHtml, /Draft · This entry is not yet on the public site\./);

    const redirect = await fetch(`${server.url}archive`, { redirect: 'manual' });
    assert.equal(redirect.status, 302);
    assert.equal(redirect.headers.get('location'), '/archive/');

    const image = await fetch(`${server.url}images/2026/12/pic.png`);
    assert.equal(image.status, 200);
    assert.equal(image.headers.get('content-type'), 'image/png');
    assert.equal((await image.arrayBuffer()).byteLength, 7);

    const font = await fetch(`${server.url}assets/fonts/KaTeX_Main-Regular.woff2`);
    assert.equal(font.status, 200);
    assert.equal(font.headers.get('content-type'), 'font/woff2');
    assert.equal(Buffer.from(await font.arrayBuffer()).subarray(0, 4).toString('latin1'), 'wOF2');
    const css = await (await fetch(`${server.url}assets/site.css`)).text();
    assert.match(css, /@font-face\{[^}]*font-family:KaTeX_Main/);
    assert.match(css, /\.prose \.math-block/);

    const traversal = await fetch(`${server.url}images/%2e%2e/%2e%2e/about.md`);
    assert.ok([403, 404].includes(traversal.status), `traversal blocked (${traversal.status})`);

    const favicon = await fetch(`${server.url}favicon.ico`, { redirect: 'manual' });
    assert.equal(favicon.status, 302);
    assert.equal(favicon.headers.get('location'), '/favicon.svg');

    const missing = await fetch(`${server.url}does-not-exist/`);
    assert.equal(missing.status, 404);
    assert.match(await missing.text(), /This page isn’t in the daybook\./);

    // A second server asked to use the same port falls back to the next free one.
    const second = await startPreviewServer({ contentDir, port: server.port, watch: false });
    try {
      assert.notEqual(second.port, server.port);
      assert.equal((await fetch(second.url)).status, 200);
    } finally {
      await second.close();
    }
  } finally {
    await server.close();
  }
});

test('static site build honors BASE_PATH, SITE_ORIGIN and SITE_REPO_URL', () => {
  const env = {
    ...process.env,
    BASE_PATH: '/daily/',
    SITE_ORIGIN: 'https://user.github.io',
    SITE_REPO_URL: 'https://github.com/user/daily',
    // Build from the sample entries under tests/fixtures; the shipped content/
    // folder starts empty.
    DAILY_CONTENT_DIR: path.join(here, 'fixtures', 'content'),
  };
  const output = execFileSync(process.execPath, ['site/build.mjs'], {
    cwd: projectRoot,
    env,
    encoding: 'utf8',
  });
  assert.match(output, /Base path \/daily\//);
  const dist = path.join(projectRoot, 'site', 'dist');
  const indexHtml = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  assert.match(indexHtml, /href="\/daily\/assets\/site\.css\?v=/);
  assert.match(indexHtml, /href="\/daily\/archive\/"/);
  assert.match(indexHtml, /href="\/daily\/posts\/2026-12-21\/"/);
  assert.match(indexHtml, /https:\/\/github\.com\/user\/daily/);
  assert.ok(fs.existsSync(path.join(dist, 'posts', '2026-12-21', 'index.html')));
  const postHtml = fs.readFileSync(path.join(dist, 'posts', '2026-12-21', 'index.html'), 'utf8');
  assert.match(postHtml, /href="\/daily\/assets\/site\.css\?v=/);
  assert.match(postHtml, /<link rel="canonical" href="https:\/\/user\.github\.io\/daily\/posts\/2026-12-21\/">/);
  assert.ok(fs.existsSync(path.join(dist, 'thoughts', 'index.html')), 'thoughts stream page is built');
  assert.ok(fs.existsSync(path.join(dist, 'thoughts', '2026-12-19-2130', 'index.html')), 'thought permalink page is built');
  assert.equal(fs.existsSync(path.join(dist, 'thoughts', '2026-12-20-1105')), false, 'draft thought is not built');
  const builtThought = fs.readFileSync(path.join(dist, 'thoughts', '2026-12-19-2130', 'index.html'), 'utf8');
  assert.match(builtThought, /Kettle|kettle/);
  assert.match(builtThought, /href="\/daily\/assets\/site\.css\?v=/);
  assert.match(fs.readFileSync(path.join(dist, 'thoughts', 'index.html'), 'utf8'), /href="\/daily\/thoughts\/2026-12-19-2130\/"/);
  assert.ok(fs.existsSync(path.join(dist, 'assets', 'site.css')));
  assert.ok(fs.existsSync(path.join(dist, 'assets', 'site.js')));
  const builtFont = path.join(dist, 'assets', 'fonts', 'KaTeX_Main-Regular.woff2');
  assert.ok(fs.existsSync(builtFont), 'KaTeX woff2 fonts are written to dist/assets/fonts');
  assert.equal(fs.readFileSync(builtFont).subarray(0, 4).toString('latin1'), 'wOF2');
  assert.match(fs.readFileSync(path.join(dist, 'assets', 'site.css'), 'utf8'), /url\(fonts\/KaTeX_Main-Regular\.woff2\)/);
  assert.ok(fs.existsSync(path.join(dist, 'search.json')));
  assert.ok(fs.existsSync(path.join(dist, 'rss.xml')));
  assert.ok(fs.existsSync(path.join(dist, '404.html')));
  assert.ok(fs.existsSync(path.join(dist, '.nojekyll')));
  const search = JSON.parse(fs.readFileSync(path.join(dist, 'search.json'), 'utf8'));
  assert.equal(search[0].url.startsWith('/daily/posts/'), true);

  // Restore the default (root-based) build used for local preview.
  execFileSync(process.execPath, ['site/build.mjs'], {
    cwd: projectRoot,
    env: { ...process.env, BASE_PATH: '', SITE_ORIGIN: '', SITE_REPO_URL: '' },
    encoding: 'utf8',
  });
  assert.match(fs.readFileSync(path.join(dist, 'index.html'), 'utf8'), /href="\/assets\/site\.css\?v=/);
});

test('Chinese dates, language helpers and templates localize correctly', () => {
  const parts = dateParts('2026-12-22', 'zh');
  assert.equal(parts.weekday, '星期二');
  assert.equal(parts.weekdayShort, '周二');
  assert.equal(parts.monthName, '12月');
  assert.equal(parts.monthShort, '12月');
  assert.equal(formatDate('2026-12-22', 'zh'), '2026年12月22日');
  assert.equal(formatMonthDay('2026-12-22', 'zh'), '12月22日');
  assert.equal(formatMonthDayYear('2026-12-22', 'zh'), '2026年12月22日');
  assert.equal(formatWeekdayDate('2026-12-22', 'zh'), '2026年12月22日 星期二');
  assert.equal(formatMonthYear('2026-12-22', 'zh'), '2026年12月');
  assert.equal(formatMonthYear('2026-12-22'), 'December 2026');
  assert.equal(formatMonthYearShort('2026-12-22'), 'Dec 2026');
  assert.equal(formatMonthYearShort('2026-12-22', 'zh'), '2026年12月');

  assert.equal(normalizeLang('zh-CN'), 'zh');
  assert.equal(normalizeLang('ZH'), 'zh');
  assert.equal(normalizeLang('fr'), 'en');
  assert.equal(normalizeLang(undefined), 'en');
  assert.equal(normalizeTheme('dark'), 'dark');
  assert.equal(normalizeTheme('nonsense'), 'system');

  assert.equal(siteT('zh', 'nav.writing'), '文章');
  assert.equal(siteT('en', 'home.dayOfYear', { day: 356, total: 365 }), 'Day 356 of 365');
  assert.equal(siteT('zh', 'home.dayOfYear', { day: 356, total: 365 }), '第 356 天 / 共 365 天');
  assert.equal(siteT('zh', 'missing.key'), 'missing.key');
  assert.equal(sitePlural('en', 'counts.entry', 1), '1 entry');
  assert.equal(sitePlural('en', 'counts.entry', 3), '3 entries');
  assert.equal(sitePlural('zh', 'counts.entry', 3), '3 篇');
  assert.equal(sitePlural('zh', 'counts.tagUnit', 2), '个标签');
  assert.equal(appT('zh', 'topbar.publish'), '发布');
  assert.equal(appT('en', 'topbar.publish'), 'Publish');
  assert.equal(appPlural('en', 'counts.words', 2), '2 words');
  assert.equal(appPlural('zh', 'counts.words', 2), '2 字');

  assert.match(dailyTemplateBody('zh'), /今天发生了什么/);
  assert.match(dailyTemplateBody('en'), /What happened today/);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'daily-zh-template-'));
  const createdZh = createDailyPost(dir, '2026-12-22', { lang: 'zh' });
  assert.equal(createdZh.created, true);
  assert.match(createdZh.post.body, /今天发生了什么/);
  const dirEn = fs.mkdtempSync(path.join(os.tmpdir(), 'daily-en-template-'));
  const createdEn = createDailyPost(dirEn, '2026-12-22');
  assert.match(createdEn.post.body, /What happened today/);
});

test('markdown callouts and copy buttons follow the requested language', () => {
  const source = '> [!TIP]\n> Bring a notebook.\n\n```js\nconst a = 1;\n```\n';
  const zh = renderMarkdown(source, { lang: 'zh' });
  assert.match(zh.html, /<div class="callout-title" data-i18n="callout.tip">提示<\/div>/);
  assert.match(zh.html, /data-copy-code data-i18n="code.copy">复制<\/button>/);
  const en = renderMarkdown(source, { lang: 'en' });
  assert.match(en.html, /<div class="callout-title" data-i18n="callout.tip">Tip<\/div>/);
  assert.match(en.html, /data-copy-code data-i18n="code.copy">Copy<\/button>/);
});

test('buildRoutes renders Chinese chrome when site.json lang is zh', () => {
  const contentDir = makeContentDir();
  const saved = writeSiteConfig(contentDir, { lang: 'zh-CN', title: '测试日志' });
  assert.equal(saved.lang, 'zh');
  assert.equal(JSON.parse(fs.readFileSync(path.join(contentDir, 'site.json'), 'utf8')).lang, 'zh');
  // writeSiteConfig merges defaults for keys the fixture left out; keep the fixture's copy.
  writeSiteConfig(contentDir, {
    title: 'Test Daybook',
    subtitle: 'Notes from the test.',
    description: 'Test description',
    author: 'Tester',
    footer: 'Footer line',
    lang: 'zh',
  });

  const result = buildRoutes({ contentDir, base: '/daily', today: '2026-12-22' });
  const map = new Map(result.routes.map((route) => [route.path, route]));
  const home = map.get('/').html;
  assert.match(home, /<html lang="zh" data-lang="zh">/);
  assert.match(home, /<title>Test Daybook — Notes from the test\.<\/title>/);
  assert.match(home, />文章<\/a>/);
  assert.match(home, />归档<\/a>/);
  assert.match(home, />标签<\/a>/);
  assert.match(home, />关于<\/a>/);
  assert.match(home, /2026年12月22日 星期二/);
  assert.match(home, /第 356 天 \/ 共 365 天/);
  assert.match(home, /1 篇/);
  assert.match(home, /更新于 2026年12月20日/);
  assert.match(home, /data-lang-choice="zh"/);
  assert.match(home, /data-i18n="nav.writing">文章</);
  assert.match(home, /浏览归档/);
  assert.match(home, /订阅/);
  assert.match(home, /本站说明/);
  // Content stays exactly as written, even when the interface is Chinese.
  assert.match(home, /Published entry/);
  assert.match(home, /Notes from the test\./);
  assert.doesNotMatch(home, /Local preview/);

  const post = map.get('/posts/2026-12-20/').html;
  assert.match(post, />复制<\/button>/);
  assert.match(post, /data-i18n="callout.note">说明<\/div>/);
  assert.match(post, /1 分钟阅读/);
  assert.match(post, /记于 2026年12月20日/);
  assert.match(post, /返回归档 →/);
  assert.match(post, /Published entry/);

  const archive = map.get('/archive/').html;
  assert.match(archive, /<title data-i18n="doc.archive" data-i18n-vars="\{&quot;site&quot;:&quot;Test Daybook&quot;\}">归档 — Test Daybook<\/title>/);
  assert.match(archive, /data-i18n-date="monthDay">12月20日</);

  const tags = map.get('/tags/').html;
  assert.match(tags, /<title data-i18n="doc.tags"[^>]*>标签 — Test Daybook<\/title>/);
  assert.match(tags, /data-i18n-plural="counts.entry" data-i18n-count="1">1 篇</);
  assert.match(tags, /按主题浏览这本日志。/);

  const tagDetail = map.get('/tags/thinking/').html;
  assert.match(tagDetail, /1 篇文章，最新在前。/);
  assert.match(tagDetail, /全部标签/);

  const notFound = map.get('/404.html').html;
  assert.match(notFound, /<title data-i18n="doc.notFound"[^>]*>页面未找到 — Test Daybook<\/title>/);
  assert.match(notFound, /这本日志里没有这一页。/);

  const rss = map.get('/rss.xml').body;
  assert.match(rss, /<language>zh-CN<\/language>/);

  const siteJs = map.get('/assets/site.js').body;
  assert.match(siteJs, /var SITE_STRINGS = \{/);
  assert.match(siteJs, /文章/);
  assert.match(siteJs, /跟随系统/);

  writeSiteConfig(contentDir, { lang: 'en' });
});

test('real content directory and sample fixtures parse cleanly; drafts stay out of the public site', () => {
  // The shipped journal may be empty (first day) or hold the user's own entries;
  // either way every file in it must parse.
  const contentDir = path.join(projectRoot, 'content');
  assert.equal(fs.existsSync(path.join(contentDir, 'posts')), true, 'content/posts exists even when empty');
  assert.equal(fs.existsSync(path.join(contentDir, 'thoughts')), true, 'content/thoughts exists even when empty');
  for (const post of loadPosts(contentDir, { includeDrafts: true })) {
    assert.equal(post.parseError, null, `${post.slug} has no frontmatter error`);
    assert.equal(/^\d{4}-\d{2}-\d{2}$/.test(post.date), true);
    assert.ok(post.displayTitle.length > 0);
  }
  for (const thought of loadThoughts(contentDir, { includeDrafts: true })) {
    assert.equal(thought.parseError, null, `${thought.slug} has no frontmatter error`);
    assert.equal(/^\d{4}-\d{2}-\d{2}$/.test(thought.date), true);
    assert.equal(/^\d{2}:\d{2}$/.test(thought.time), true);
    assert.ok(thought.displayTitle.length > 0);
  }

  // Sample entries live under tests/fixtures/content and never ship in content/.
  const fixtureDir = path.join(here, 'fixtures', 'content');
  const posts = loadPosts(fixtureDir, { includeDrafts: true });
  assert.ok(posts.length >= 5);
  for (const post of posts) {
    assert.equal(post.parseError, null, `${post.slug} has no frontmatter error`);
    assert.equal(/^\d{4}-\d{2}-\d{2}$/.test(post.date), true);
    assert.ok(post.displayTitle.length > 0);
    const full = loadPost(fixtureDir, post.slug);
    assert.ok(full.body.length > 0);
  }
  const publicPosts = loadPosts(fixtureDir, { includeDrafts: false });
  assert.equal(publicPosts.some((post) => post.draft), false);

  const thoughts = loadThoughts(fixtureDir, { includeDrafts: true });
  assert.ok(thoughts.length >= 3);
  for (const thought of thoughts) {
    assert.equal(thought.parseError, null, `${thought.slug} has no frontmatter error`);
    assert.equal(thought.kind, 'thought');
    assert.equal(/^\d{4}-\d{2}-\d{2}$/.test(thought.date), true);
    assert.equal(/^\d{2}:\d{2}$/.test(thought.time), true);
    assert.ok(loadThought(fixtureDir, thought.slug).body.length > 0);
  }
  const publicThoughts = loadThoughts(fixtureDir, { includeDrafts: false });
  assert.equal(publicThoughts.some((thought) => thought.draft), false);
  assert.ok(thoughts.some((thought) => thought.draft), 'fixtures include a draft thought to exercise filtering');
});

test('a journal with no entries yet renders first-day empty states across the site', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'daily-empty-test-'));
  fs.mkdirSync(path.join(dir, 'posts'), { recursive: true });
  // Only the placeholder that keeps the empty directory in Git is present.
  fs.writeFileSync(path.join(dir, 'posts', '.gitkeep'), '');

  const result = buildRoutes({ contentDir: dir, base: '/daily', origin: 'https://user.github.io', today: '2026-12-22' });
  assert.equal(result.posts.length, 0);
  assert.equal(result.tags.length, 0);
  const map = new Map(result.routes.map((route) => [route.path, route]));
  assert.equal([...map.keys()].some((routePath) => routePath.startsWith('/posts/')), false, 'no post routes before the first entry');
  assert.equal(map.has('/about/'), false, 'no About page without about.md');
  assert.equal(map.get('/').status, undefined);

  const home = map.get('/').html;
  assert.match(home, /Day 356 of 365/);
  assert.match(home, /Nothing here yet\./);
  assert.match(home, /No entries yet — open Daybook and write the first one\./);
  assert.match(home, /Open the Daybook app and write your first entry\./);
  assert.match(home, /No tags yet\./);
  assert.doesNotMatch(home, /Read the latest/);
  assert.doesNotMatch(home, /Nov 30|Dec 21|Soup/);

  assert.match(map.get('/archive/').html, /No entries yet\./);
  assert.match(map.get('/tags/').html, /No tags yet\./);
  assert.deepEqual(JSON.parse(map.get('/search.json').body), []);
  const rss = map.get('/rss.xml').body;
  assert.match(rss, /<channel>/);
  assert.doesNotMatch(rss, /<item>/);
  const sitemap = map.get('/sitemap.xml').body;
  assert.doesNotMatch(sitemap, /\/posts\//);
  assert.match(sitemap, /\/daily\/archive\//);

  // The same first-day journal in Chinese.
  writeSiteConfig(dir, { lang: 'zh' });
  const zhHome = new Map(buildRoutes({ contentDir: dir, today: '2026-12-22' }).routes.map((route) => [route.path, route])).get('/').html;
  assert.match(zhHome, /这里还是空的。/);
  assert.match(zhHome, /还没有文章——打开 Daybook，写下第一篇吧。/);
  assert.match(zhHome, /第 356 天 \/ 共 365 天/);
});

test('time helpers normalize clock values', () => {
  assert.equal(toTimeString(new Date(2026, 0, 1, 9, 5)), '09:05');
  assert.equal(normalizeTimeValue('15:30'), '15:30');
  assert.equal(normalizeTimeValue('9:05'), '09:05');
  assert.equal(normalizeTimeValue('15:30:00'), '15:30');
  assert.equal(normalizeTimeValue('1530'), '15:30');
  assert.equal(normalizeTimeValue('25:00', 'fallback'), 'fallback');
  assert.equal(normalizeTimeValue('', 'fallback'), 'fallback');
});

test('thoughts round-trip: timed slugs, clock time, tags, drafts and sorting', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'daily-thought-test-'));
  fs.mkdirSync(path.join(dir, 'posts'), { recursive: true });

  const first = createThought(dir, {
    now: new Date(2026, 11, 24, 15, 30),
    tags: ['Thinking', ' flash '],
    body: 'First **thought** line.\n',
  });
  assert.equal(first.created, true);
  assert.equal(first.post.kind, 'thought');
  assert.equal(first.post.slug, '2026-12-24-1530');
  assert.equal(first.post.date, '2026-12-24');
  assert.equal(first.post.time, '15:30');
  assert.deepEqual(first.post.tags, ['Thinking', 'flash']);
  assert.equal(first.post.displayTitle, 'First thought line.');
  const raw = fs.readFileSync(thoughtFilePath(dir, '2026-12-24-1530'), 'utf8');
  assert.match(raw, /^---\n/);
  assert.match(raw, /date: 2026-12-24/);
  assert.match(raw, /time: "?15:30"?/);
  assert.match(raw, /First \*\*thought\*\* line\./);
  assert.doesNotMatch(raw, /mood:|weather:|location:|tags: \[\]/);

  // A second thought in the same minute gets a numeric suffix.
  const second = createThought(dir, { now: new Date(2026, 11, 24, 15, 30), body: 'Second thought in the same minute.' });
  assert.equal(second.post.slug, '2026-12-24-1530-2');
  assert.equal(second.post.time, '15:30');

  const earlier = createThought(dir, { date: '2026-12-23', time: '8:05', body: 'An earlier thought.' });
  assert.equal(earlier.post.slug, '2026-12-23-0805');
  assert.equal(earlier.post.time, '08:05');

  // Hand-written thought: time comes from the slug when frontmatter leaves it out.
  fs.writeFileSync(path.join(dir, 'thoughts', '2026-12-22-1430.md'), '---\ndate: 2026-12-22\n---\n\nHand-written thought.\n');
  assert.equal(loadThought(dir, '2026-12-22-1430').time, '14:30');
  assert.equal(loadThought(dir, '2026-12-22-1430').kind, 'thought');

  // Editing keeps tags/drafts/extra fields through saveThought.
  const saved = saveThought(dir, {
    slug: '2026-12-23-0805',
    meta: {
      date: '2026-12-23',
      time: '08:05',
      tags: ['Life', 'Life', ' ', 'Weather'],
      draft: true,
      extra: { pinned: true },
    },
    body: 'Edited thought body.',
  });
  assert.equal(saved.draft, true);
  assert.deepEqual(saved.tags, ['Life', 'Weather']);
  assert.equal(saved.extra.pinned, true);
  assert.equal(saved.body, 'Edited thought body.\n');
  const serialized = serializeThought({ date: '2026-12-24', time: '9:05', tags: [] }, 'x');
  assert.match(serialized, /time: "?09:05"?/);
  assert.doesNotMatch(serialized, /tags:|draft:/);
  assert.equal(parseFrontmatter(serialized).error, null);

  const all = loadThoughts(dir, { includeDrafts: true });
  assert.deepEqual(all.map((t) => t.slug), [
    '2026-12-24-1530-2',
    '2026-12-24-1530',
    '2026-12-23-0805',
    '2026-12-22-1430',
  ]);
  assert.equal(all.every((t) => t.kind === 'thought'), true);
  assert.equal(all.find((t) => t.slug === '2026-12-23-0805').draft, true);
  const publicThoughts = loadThoughts(dir, { includeDrafts: false });
  assert.deepEqual(publicThoughts.map((t) => t.slug), ['2026-12-24-1530-2', '2026-12-24-1530', '2026-12-22-1430']);

  // Blog entries and thoughts share one newest-first list.
  createDailyPost(dir, '2026-12-24');
  const entries = loadEntries(dir, { includeDrafts: true });
  assert.deepEqual(entries.map((e) => `${e.kind}:${e.slug}`), [
    'thought:2026-12-24-1530-2',
    'thought:2026-12-24-1530',
    'post:2026-12-24',
    'thought:2026-12-23-0805',
    'thought:2026-12-22-1430',
  ]);
  const postMeta = entries.find((e) => e.kind === 'post');
  assert.equal(postMeta.time, '');
  assert.equal(postMeta.kind, 'post');
});

test('createAnotherPost adds -2, -3 entries on the same day alongside the daily entry', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'daily-another-test-'));
  const first = createDailyPost(dir, '2026-12-24', { lang: 'en' });
  assert.equal(first.created, true);
  assert.equal(first.post.slug, '2026-12-24');
  assert.equal(first.post.kind, 'post');
  assert.equal(first.post.time, '');
  assert.equal(createDailyPost(dir, '2026-12-24').created, false, 'today entry is reused, not duplicated');

  const another = createAnotherPost(dir, '2026-12-24', { lang: 'en' });
  assert.equal(another.created, true);
  assert.equal(another.post.slug, '2026-12-24-2');
  assert.equal(another.post.date, '2026-12-24');
  assert.match(another.post.body, /What happened today/);
  const third = createAnotherPost(dir, '2026-12-24', { lang: 'zh' });
  assert.equal(third.post.slug, '2026-12-24-3');
  assert.match(third.post.body, /今天发生了什么/);

  const slugs = loadPosts(dir, { includeDrafts: true }).map((p) => p.slug);
  assert.deepEqual(slugs.sort(), ['2026-12-24', '2026-12-24-2', '2026-12-24-3']);
  assert.equal(loadPosts(dir, { includeDrafts: true }).every((p) => p.kind === 'post' && p.time === ''), true);
});

test('buildRoutes serves the thoughts stream, permalinks, tags, search, RSS and sitemap', () => {
  const contentDir = makeContentDir();
  fs.mkdirSync(path.join(contentDir, 'thoughts'), { recursive: true });
  fs.writeFileSync(
    path.join(contentDir, 'thoughts', '2026-12-19-2130.md'),
    '---\ndate: 2026-12-19\ntime: "21:30"\ntags: [Thinking]\n---\n\nA quiet **thought** with $x^2$.\n'
  );
  fs.writeFileSync(
    path.join(contentDir, 'thoughts', '2026-12-19-0845.md'),
    '---\ndate: 2026-12-19\ntags: [Life]\n---\n\nMorning thought from the slug time.\n'
  );
  fs.writeFileSync(
    path.join(contentDir, 'thoughts', '2026-12-18-1000.md'),
    '---\ndate: 2026-12-18\ntime: "10:00"\ntags: [Thinking]\ndraft: true\n---\n\nSecret draft thought.\n'
  );

  const result = buildRoutes({
    contentDir,
    base: '/daily',
    origin: 'https://user.github.io/',
    today: '2026-12-22',
  });
  const map = new Map(result.routes.map((route) => [route.path, route]));
  assert.deepEqual(result.thoughts.map((t) => t.slug), ['2026-12-19-2130', '2026-12-19-0845']);

  // Stream page: public thoughts only, grouped, with markdown + KaTeX rendered.
  assert.ok(map.has('/thoughts/'));
  assert.ok(map.has('/thoughts/2026-12-19-2130/'));
  assert.ok(map.has('/thoughts/2026-12-19-0845/'));
  assert.ok(!map.has('/thoughts/2026-12-18-1000/'), 'draft thought is excluded from the public build');
  const stream = map.get('/thoughts/').html;
  assert.match(stream, /<title[^>]*>Thoughts — Test Daybook<\/title>/);
  assert.match(stream, /href="\/daily\/thoughts\/2026-12-19-2130\/"/);
  assert.equal((stream.match(/class="thought-item"/g) || []).length, 2);
  assert.match(stream, /A quiet <strong>thought<\/strong>/);
  assert.match(stream, /class="katex"/);
  assert.match(stream, /08:45/);
  assert.match(stream, /href="\/daily\/tags\/life\/"/);
  assert.doesNotMatch(stream, /Secret draft thought/);
  assert.match(stream, /href="\/daily\/thoughts\/"/);
  assert.match(stream, />Thoughts<\/a>/);

  // Home: thoughts count, recent-thoughts rail and nav link.
  const home = map.get('/').html;
  assert.match(home, /2 thoughts/);
  assert.match(home, /class="rail-block rail-thoughts"/);
  assert.match(home, /href="\/daily\/thoughts\/2026-12-19-2130\/"/);
  assert.match(home, /href="\/daily\/thoughts\/"[^>]*>Thoughts<\/a>/);
  assert.match(home, /A quiet thought with x\^2/);
  assert.match(home, /href="\/daily\/thoughts\/"><span[^>]*>All thoughts<\/span>/);

  // Single thought permalink page.
  const single = map.get('/thoughts/2026-12-19-2130/').html;
  assert.match(single, /<link rel="canonical" href="https:\/\/user\.github\.io\/daily\/thoughts\/2026-12-19-2130\/">/);
  assert.match(single, /class="post post-thought"/);
  assert.match(single, /Thought · December 19, 2026 · 21:30|Thought<\/span>[\s\S]*December 19, 2026[\s\S]*21:30/);
  assert.match(single, /class="katex"/);
  assert.match(single, /href="\/daily\/thoughts\/2026-12-19-0845\/"/, 'older thought link');
  assert.match(single, /Back to thoughts →/);
  assert.match(single, /href="\/daily\/tags\/thinking\/"/);

  // Tag pages gather both entries and thoughts.
  const tagHtml = map.get('/tags/thinking/').html;
  assert.match(tagHtml, /class="entry-row"/);
  assert.match(tagHtml, /class="thought-item"/);
  assert.match(tagHtml, /A quiet <strong>thought<\/strong>/);
  assert.match(tagHtml, /2 pieces, newest first\./);
  assert.doesNotMatch(tagHtml, /Secret draft thought/);
  assert.equal(result.tags.find((tag) => tag.slug === 'thinking').count, 2);

  // Search index and RSS include thoughts with their kind and clock time.
  const search = JSON.parse(map.get('/search.json').body);
  const thoughtHit = search.find((item) => item.url === '/daily/thoughts/2026-12-19-2130/');
  assert.equal(thoughtHit.kind, 'thought');
  assert.equal(thoughtHit.time, '21:30');
  assert.equal(thoughtHit.date, '2026-12-19');
  assert.match(thoughtHit.content, /A quiet thought/);
  assert.equal(search.find((item) => item.url === '/daily/posts/2026-12-20/').kind, 'post');
  assert.equal(search.some((item) => item.url === '/daily/thoughts/2026-12-18-1000/'), false);

  const rss = map.get('/rss.xml').body;
  assert.match(rss, /<link>https:\/\/user\.github\.io\/daily\/thoughts\/2026-12-19-2130\/<\/link>/);
  assert.match(rss, /<title>A quiet /);
  assert.doesNotMatch(rss, /Secret draft thought/);

  const sitemap = map.get('/sitemap.xml').body;
  assert.match(sitemap, /<loc>https:\/\/user\.github\.io\/daily\/thoughts\/<\/loc>/);
  assert.match(sitemap, /<loc>https:\/\/user\.github\.io\/daily\/thoughts\/2026-12-19-2130\/<\/loc><lastmod>2026-12-19<\/lastmod>/);
  assert.doesNotMatch(sitemap, /2026-12-18-1000/);

  // Local preview shows drafts; Chinese chrome translates the thoughts pages.
  const local = new Map(buildRoutes({ contentDir, local: true, today: '2026-12-22' }).routes.map((route) => [route.path, route]));
  assert.ok(local.has('/thoughts/2026-12-18-1000/'));
  assert.match(local.get('/thoughts/2026-12-18-1000/').html, /Secret draft thought/);
  assert.match(local.get('/thoughts/2026-12-18-1000/').html, /Draft · This thought is not yet on the public site\./);
  assert.match(local.get('/thoughts/').html, /Secret draft thought/);

  writeSiteConfig(contentDir, { lang: 'zh' });
  const zh = new Map(buildRoutes({ contentDir, base: '/daily', today: '2026-12-22' }).routes.map((route) => [route.path, route]));
  const zhStream = zh.get('/thoughts/').html;
  assert.match(zhStream, /<title[^>]*>随想 — Test Daybook<\/title>/);
  assert.match(zhStream, /href="\/daily\/thoughts\/"[^>]*>随想<\/a>/);
  assert.match(zhStream, /一闪而过的念头，随手记下。/);
  assert.match(zhStream, /2 条随想/);
  assert.match(zh.get('/thoughts/2026-12-19-2130/').html, /随想/);
  assert.match(zh.get('/thoughts/2026-12-19-2130/').html, /返回随想 →/);
  assert.match(zh.get('/').html, /2 条随想/);
  writeSiteConfig(contentDir, { lang: 'en' });
});
