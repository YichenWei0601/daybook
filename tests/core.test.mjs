import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  buildRoutes,
  dateParts,
  formatDate,
  formatMonthDay,
  formatMonthDayYear,
  formatWeekdayDate,
  getTagSlug,
  loadPost,
  loadPosts,
  parseFrontmatter,
  renderMarkdown,
  savePost,
  serializePost,
  startPreviewServer,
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
  assert.match(html, /<div class="callout-title">Warning<\/div>/);
  assert.match(html, /class="task-list-item-checkbox" checked type="checkbox"/);
  assert.match(html, /class="task-list-item-checkbox" type="checkbox"/);
  assert.match(html, /<mark>highlight<\/mark>/);
  assert.match(html, /<a href="https:\/\/example\.com" target="_blank" rel="noopener noreferrer">external link<\/a>/);
  assert.match(html, /<div class="table-wrap"><table>/);
  assert.match(html, /<img src="\/daily\/images\/2026\/12\/pic\.png" alt="Sample" loading="lazy" decoding="async">/);
  assert.match(html, /<div class="code-block" data-lang="js">/);
  assert.match(html, /<code class="hljs language-js">/);
  assert.match(html, /data-copy-code>Copy<\/button>/);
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

  const home = map.get('/').html;
  assert.match(home, /<html lang="en">/);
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
  assert.ok(fs.existsSync(path.join(dist, 'assets', 'site.css')));
  assert.ok(fs.existsSync(path.join(dist, 'assets', 'site.js')));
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

test('real content directory parses cleanly and keeps drafts out of the public site', () => {
  const contentDir = path.join(projectRoot, 'content');
  const posts = loadPosts(contentDir, { includeDrafts: true });
  assert.ok(posts.length >= 5);
  for (const post of posts) {
    assert.equal(post.parseError, null, `${post.slug} has no frontmatter error`);
    assert.equal(/^\d{4}-\d{2}-\d{2}$/.test(post.date), true);
    assert.ok(post.displayTitle.length > 0);
    const full = loadPost(contentDir, post.slug);
    assert.ok(full.body.length > 0);
  }
  const publicPosts = loadPosts(contentDir, { includeDrafts: false });
  assert.equal(publicPosts.some((post) => post.draft), false);
});
