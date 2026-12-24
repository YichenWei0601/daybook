#!/usr/bin/env node
// Browser-level checks for the public website (theme, search, TOC, copy,
// mobile navigation, 404, overflow) using Electron as the Chromium engine.
//
// Usage: node tests/site-browser.mjs   (set SITE_SCREENSHOT_DIR to save screenshots)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, '..');
const helper = path.join(here, 'helpers', 'browser-main.cjs');
const screenshotDir = process.env.SITE_SCREENSHOT_DIR || '';

// The shipped content/posts/ folder starts empty; browser checks run against
// the sample entries kept under tests/fixtures/content instead.
const fixtureContentDir = fs.mkdtempSync(path.join(os.tmpdir(), 'daily-site-content-'));
fs.cpSync(path.join(here, 'fixtures', 'content'), fixtureContentDir, { recursive: true });

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

async function startServer(port) {
  const child = spawn(process.execPath, ['site/dev.mjs'], {
    cwd: projectRoot,
    env: { ...process.env, PORT: String(port), DAILY_CONTENT_DIR: fixtureContentDir },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  const started = Date.now();
  await new Promise((resolve, reject) => {
    const onData = (chunk) => {
      output += chunk.toString();
      if (output.includes('Local preview is running')) resolve();
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', (chunk) => {
      output += chunk.toString();
    });
    child.once('exit', (code) => reject(new Error(`server exited early (${code}): ${output}`)));
    const timer = setInterval(() => {
      if (Date.now() - started > 8000) {
        clearInterval(timer);
        reject(new Error(`server start timeout: ${output}`));
      }
    }, 100);
    const origResolve = resolve;
    resolve = (value) => {
      clearInterval(timer);
      origResolve(value);
    };
  });
  return child;
}

async function shot(page, name, options = {}) {
  if (!screenshotDir) return;
  fs.mkdirSync(screenshotDir, { recursive: true });
  await page.screenshot({ path: path.join(screenshotDir, `${name}.png`), ...options });
}

async function waitFor(check, { timeout = 8000, interval = 100, label = 'condition' } = {}) {
  const started = Date.now();
  let last;
  while (Date.now() - started < timeout) {
    try {
      last = await check();
      if (last) return last;
    } catch (error) {
      last = error;
    }
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
  throw new Error(`Timed out waiting for ${label}${last instanceof Error ? `: ${last.message}` : ''}`);
}

const port = await freePort();
const baseUrl = `http://127.0.0.1:${port}/`;
const server = await startServer(port);

const app = await electron.launch({
  args: [helper],
  env: { ...process.env, BROWSER_URL: baseUrl, BROWSER_WIDTH: '1440', BROWSER_HEIGHT: '1000' },
});
const page = await app.firstWindow();
const errors = [];
let expecting404 = false;
page.on('pageerror', (error) => errors.push(error.message));
page.on('console', (message) => {
  if (message.type() !== 'error') return;
  // The intentional 404-page check below logs the missing document itself.
  if (expecting404 && /404 \(Not Found\)/.test(message.text())) return;
  errors.push(message.text());
});

try {
  await page.waitForSelector('.page-home .hero-title', { timeout: 15000 });
  await page.waitForTimeout(900);

  // Desktop home: layout, no horizontal overflow, full-page screenshot.
  const layout = await page.evaluate(() => ({
    width: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    title: document.title,
    heroTitle: document.querySelector('.hero-title')?.textContent,
    entryCount: document.querySelectorAll('.entry-row').length,
  }));
  assert.ok(layout.width >= 1200, `desktop viewport (${layout.width})`);
  assert.ok(layout.scrollWidth <= layout.width, 'no horizontal overflow on home');
  assert.equal(layout.entryCount, 5);
  assert.match(layout.title, /Daybook/);
  assert.equal(await page.locator('.rail-thoughts .rail-thought').count(), 3, 'latest thoughts in the home rail (local preview includes the draft)');
  assert.match(await page.locator('.rail-thought').first().innerText(), /draft thought/i);
  assert.match(await page.locator('.rail-thought-draft').first().innerText(), /draft/i);
  assert.equal(await page.locator('.rail-thought', { hasText: 'kettle is still warm' }).count(), 1);
  await shot(page, '01-home-light', { fullPage: true });
  assert.equal(layout.heroTitle, 'Notes on ordinary days.');
  console.log('• desktop home renders:', layout.heroTitle);

  // Appearance menu: light / dark / system, persisted across reload.
  const lightBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  assert.equal(
    await page.evaluate(() => document.documentElement.dataset.themeChoice),
    'system',
    'system is the default theme choice'
  );
  await page.locator('[data-pref-toggle]').click();
  await page.waitForSelector('[data-pref-panel]:not([hidden])');
  await shot(page, '01b-prefs-panel');
  await page.locator('[data-theme-choice="dark"]').click();
  await waitFor(async () => (await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark', { label: 'dark theme' });
  await page.waitForTimeout(350);
  const darkBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  assert.notEqual(lightBg, darkBg);
  assert.equal(await page.evaluate(() => localStorage.getItem('daily-theme')), 'dark');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.themeChoice), 'dark');
  await page.locator('[data-pref-toggle]').click();
  await waitFor(async () => !(await page.locator('[data-pref-panel]').isVisible()), { label: 'prefs panel closed' });
  await page.waitForTimeout(300);
  await shot(page, '02-home-dark', { fullPage: true });
  await page.reload();
  await page.waitForSelector('.page-home .hero-title');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark', 'theme persists after reload');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.themeChoice), 'dark', 'theme choice persists after reload');

  // Light choice overrides the system appearance.
  await page.locator('[data-pref-toggle]').click();
  await page.locator('[data-theme-choice="light"]').click();
  await waitFor(async () => (await page.evaluate(() => document.documentElement.dataset.theme)) === 'light', { label: 'light theme' });
  assert.equal(await page.evaluate(() => localStorage.getItem('daily-theme')), 'light');

  // System choice follows prefers-color-scheme changes live.
  await page.locator('[data-theme-choice="system"]').click();
  await waitFor(async () => (await page.evaluate(() => localStorage.getItem('daily-theme'))) === 'system', { label: 'system choice stored' });
  await page.emulateMedia({ colorScheme: 'dark' });
  await waitFor(async () => (await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark', { label: 'system theme follows dark scheme' });
  await page.emulateMedia({ colorScheme: 'light' });
  await waitFor(async () => (await page.evaluate(() => document.documentElement.dataset.theme)) === 'light', { label: 'system theme follows light scheme' });
  await page.locator('[data-pref-toggle]').click();
  await waitFor(async () => !(await page.locator('[data-pref-panel]').isVisible()), { label: 'prefs panel closed after theme checks' });
  console.log('• appearance menu: light, dark and system (follows OS) work and persist');

  // Language: switch to Chinese and back, formatted dates included.
  await page.locator('[data-pref-toggle]').click();
  await page.locator('[data-lang-choice="zh"]').click();
  await waitFor(async () => (await page.evaluate(() => document.documentElement.lang)) === 'zh', { label: 'Chinese language' });
  assert.equal(await page.evaluate(() => localStorage.getItem('daily-lang')), 'zh');
  assert.equal(await page.locator('#site-nav a', { hasText: '文章' }).count(), 1);
  assert.equal(await page.locator('#site-nav a', { hasText: '归档' }).count(), 1);
  assert.equal(await page.locator('.hero-title').innerText(), 'Notes on ordinary days.');
  const zhHeroDate = await page.locator('.hero-date').innerText();
  assert.match(zhHeroDate, /\d{4}年\d{1,2}月\d{1,2}日 星期[一二三四五六日]/);
  assert.match(zhHeroDate, /第 \d+ 天 \/ 共 365 天/);
  const zhStats = await page.locator('.hero-stats').innerText();
  assert.match(zhStats, /5 篇/);
  assert.match(zhStats, /4 条随想/);
  assert.match(zhStats, /8 个标签/);
  assert.match(zhStats, /更新于 \d{4}年\d{1,2}月\d{1,2}日/);
  assert.match(await page.locator('.entry-read').first().innerText(), /\d+ 分钟阅读/);
  assert.equal(await page.locator('.search-trigger span').innerText(), '搜索');
  assert.equal(await page.locator('.section-title').innerText(), '文章');
  assert.match(await page.locator('.entry-month').first().innerText(), /^\d{4}年\d{1,2}月$/);
  assert.equal(await page.locator('.pref-label').first().innerText(), '主题');
  assert.equal(await page.locator('.pref-option[data-theme-choice="dark"]').innerText(), '深色');
  await page.waitForTimeout(250);
  await shot(page, '02b-home-zh', { fullPage: true });
  await page.locator('[data-pref-toggle]').click();

  await page.locator('.search-trigger').click();
  await page.waitForSelector('#search-dialog[open]');
  assert.equal(await page.locator('#search-input').getAttribute('placeholder'), '搜索标题、标签和正文…');
  await page.locator('#search-input').fill('daikon');
  await waitFor(async () => (await page.locator('.search-result').count()) >= 1, { label: 'Chinese search results' });
  assert.match(await page.locator('.search-result-date').first().innerText(), /\d{4}年\d{1,2}月\d{1,2}日/);
  await page.locator('#search-input').fill('zzzz-no-such-entry');
  await waitFor(async () => (await page.locator('.search-empty').innerText()).includes('没有找到'), { label: 'Chinese empty search state' });
  await page.keyboard.press('Escape');
  await waitFor(async () => (await page.locator('#search-dialog[open]').count()) === 0, { label: 'Chinese search closed' });

  await page.goto(`${baseUrl}posts/2026-12-18/`);
  await page.waitForSelector('.post-title');
  assert.equal(await page.locator('.toc-label').textContent(), '本页目录');
  assert.match(await page.locator('.post-kicker').innerText(), /\d{4}年\d{1,2}月\d{1,2}日/);
  assert.match(await page.locator('.post-words').innerText(), /\d+ 字/);
  const zhCopy = page.locator('.code-copy').first();
  await zhCopy.scrollIntoViewIfNeeded();
  await zhCopy.click();
  await waitFor(async () => (await zhCopy.innerText()) === '已复制', { label: 'Chinese copy feedback' });
  await page.waitForTimeout(200);
  await shot(page, '04b-post-zh', { fullPage: true });
  await page.reload();
  await page.waitForSelector('.post-title');
  assert.equal(await page.evaluate(() => document.documentElement.lang), 'zh', 'language persists after reload');
  assert.match(await page.locator('.post-back').innerText(), /返回归档/);

  // Chinese thoughts stream page.
  await page.goto(`${baseUrl}thoughts/`);
  await page.waitForSelector('.thought-item');
  assert.equal(await page.locator('.page-title').innerText(), '随想');
  assert.match(await page.locator('.thought-month-name').first().innerText(), /2026年12月/);
  assert.match(await page.locator('.page-count').innerText(), /4\s*条随想/);
  assert.equal(await page.locator('.thought-item').count(), 4);
  assert.match(await page.locator('.thought-item').first().innerText(), /11:05/);
  assert.match(await page.locator('.thought-item').first().innerText(), /草稿/);
  assert.match(await page.locator('.thought-item').nth(1).innerText(), /21:30/);
  assert.equal(await page.locator('.thought-permalink').first().innerText(), '链接');
  assert.match(await page.locator('#site-nav a', { hasText: '随想' }).getAttribute('href'), /\/thoughts\/$/);
  await page.waitForTimeout(250);
  await shot(page, '04c-thoughts-zh', { fullPage: true });
  await page.goto(`${baseUrl}posts/2026-12-18/`);
  await page.waitForSelector('.post-title');

  // Back to English for the remaining checks.
  await page.locator('[data-pref-toggle]').click();
  await page.locator('[data-lang-choice="en"]').click();
  await waitFor(async () => (await page.evaluate(() => document.documentElement.lang)) === 'en', { label: 'English language' });
  assert.equal(await page.evaluate(() => localStorage.getItem('daily-lang')), 'en');
  assert.equal(await page.locator('.toc-label').textContent(), 'On this page');
  await waitFor(async () => (await page.locator('.post-back').innerText()) === 'Back to archive →', { label: 'English post restored' });
  await page.locator('[data-pref-toggle]').click();
  await page.goto(baseUrl);
  await page.waitForSelector('.page-home .hero-title');
  console.log('• language menu switches English ⇄ 中文, formats dates and persists');

  // Search: open with button, query, keyboard selection, navigate.
  await page.locator('.search-trigger').click();
  await page.waitForSelector('#search-dialog[open]');
  await page.locator('#search-input').fill('daikon');
  await waitFor(async () => (await page.locator('.search-result').count()) >= 1, { label: 'search results' });
  assert.match(await page.locator('.search-result-title').first().innerText(), /A Pot of Soup Before the Solstice/);
  assert.ok((await page.locator('.search-result mark').count()) >= 1, 'search highlights query');
  await page.waitForTimeout(200);
  await shot(page, '03-search');
  await page.locator('#search-input').fill('zzzz-no-such-entry');
  await waitFor(async () => (await page.locator('.search-empty').innerText()).includes('No entries found'), { label: 'empty search state' });
  await page.locator('#search-input').fill('Markdown');
  await waitFor(async () => (await page.locator('.search-result').count()) >= 1);
  await page.locator('#search-input').press('Enter');
  await page.waitForURL(/\/posts\/2026-12-18\/$/);
  await page.waitForSelector('.post-title');
  assert.match(await page.locator('.post-title').innerText(), /A Year of Journaling in Markdown/);
  console.log('• search opens, highlights, handles empty state and navigates');

  // Keyboard shortcut opens search, Escape closes.
  await page.keyboard.press('/');
  await page.waitForSelector('#search-dialog[open]');
  await page.keyboard.press('Escape');
  await waitFor(async () => (await page.locator('#search-dialog[open]').count()) === 0, { label: 'search closed with escape' });

  // Search finds thoughts too, tags them as such and opens the permalink.
  await page.locator('.search-trigger').click();
  await page.waitForSelector('#search-dialog[open]');
  await page.locator('#search-input').fill('kettle');
  await waitFor(async () => (await page.locator('.search-result').count()) >= 1, { label: 'thought search results' });
  assert.equal(await page.locator('.search-result-kind').first().innerText().then((text) => text.toLowerCase()), 'thought');
  assert.match(await page.locator('.search-result-title').first().innerText(), /kettle/i);
  assert.match(await page.locator('.search-result-date').first().innerText(), /Dec 19, 2026 · 21:30/);
  await page.waitForTimeout(200);
  await shot(page, '03b-search-thought');
  await page.locator('#search-input').press('Enter');
  await page.waitForURL(/\/thoughts\/2026-12-19-2130\/$/);
  await page.waitForSelector('.post.post-thought .prose');
  console.log('• search finds thoughts, marks them as Thought and opens their permalink');
  await page.goto(`${baseUrl}posts/2026-12-18/`);
  await page.waitForSelector('.post-title');

  // Post page: TOC, copy code, reading progress, mobile TOC structure.
  // Math (KaTeX) is pre-rendered for all four delimiter styles and its fonts load.
  const math = await page.evaluate(async () => {
    await document.fonts.ready;
    const body = document.querySelector('.post-body.prose');
    return {
      katex: body.querySelectorAll('.katex').length,
      inline: body.querySelectorAll('.math-inline').length,
      display: body.querySelectorAll('.math-display').length,
      block: body.querySelectorAll('.math-block').length,
      displayMode: body.querySelectorAll('.katex-display').length,
      errors: body.querySelectorAll('.katex-error').length,
      loadedFonts: [...document.fonts]
        .filter((font) => font.family.includes('KaTeX') && font.status === 'loaded')
        .map((font) => font.family),
      tocHasMath: [...document.querySelectorAll('.post-toc a')].some((link) => /A little math/.test(link.textContent)),
    };
  });
  assert.equal(math.katex, 5, 'five formulas rendered (two inline, two display blocks, one display in a sentence)');
  assert.equal(math.inline, 2);
  assert.equal(math.display, 1);
  assert.equal(math.block, 2);
  assert.equal(math.displayMode, 3);
  assert.equal(math.errors, 0);
  assert.ok(math.loadedFonts.length > 0, `KaTeX fonts loaded (${math.loadedFonts.join(', ')})`);
  assert.ok(math.tocHasMath, 'math section appears in the TOC');
  await shot(page, '04a-post-math');
  console.log('• math renders with KaTeX for \\(…\\), $…$, \\[…\\] and $$…$$');

  const tocCount = await page.locator('.post-toc a').count();
  assert.ok(tocCount >= 3, 'TOC links present');
  const copyButton = page.locator('.code-copy').first();
  await copyButton.scrollIntoViewIfNeeded();
  await copyButton.click();
  await waitFor(async () => (await copyButton.innerText()) === 'Copied', { label: 'copy feedback' });
  await page.locator('.post-toc a', { hasText: 'A few ways I use it' }).click();
  await page.waitForTimeout(900);
  const activeToc = await page.locator('.post-toc a.is-active').innerText().catch(() => '');
  assert.match(activeToc, /A few ways I use it|A few small lessons/, 'TOC highlights current section');
  const progressWidth = await page.evaluate(() => document.getElementById('read-progress')?.style.width || '0%');
  assert.ok(parseFloat(progressWidth) > 0, `reading progress advances (${progressWidth})`);
  await shot(page, '04-post-light', { fullPage: true });
  console.log('• post page: TOC highlight, copy button, reading progress');

  // Dark post screenshot.
  await page.locator('[data-pref-toggle]').click();
  await page.locator('[data-theme-choice="dark"]').click();
  await waitFor(async () => (await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark', { label: 'dark post theme' });
  await page.waitForTimeout(300);
  await shot(page, '05-post-dark');
  await page.locator('[data-theme-choice="light"]').click();
  await waitFor(async () => (await page.evaluate(() => document.documentElement.dataset.theme)) === 'light', { label: 'light post theme' });
  await page.locator('[data-pref-toggle]').click();

  // Archive, tags, tag detail, about and 404.
  await page.goto(`${baseUrl}archive/`);
  await page.waitForSelector('.archive-year');
  assert.equal(await page.locator('.archive-row').count(), 5);
  await page.goto(`${baseUrl}tags/`);
  await page.waitForSelector('.tag-row');
  await page.locator('.tag-row', { hasText: 'Thinking' }).click();
  await page.waitForURL(/\/tags\/thinking\/$/);
  await waitFor(async () => (await page.locator('.entry-row').count()) === 2, { label: 'tag detail entries' });
  await page.goto(`${baseUrl}about/`);
  await page.waitForSelector('.about-body');
  assert.match(await page.locator('.page-title').innerText(), /About/);
  const aboutRssHref = await page.locator('.about-body a', { hasText: 'RSS' }).getAttribute('href');
  assert.equal(aboutRssHref, '/rss.xml');
  expecting404 = true;
  const notFoundResponse = await page.goto(`${baseUrl}not-a-real-page/`);
  expecting404 = false;
  assert.equal(notFoundResponse.status(), 404);
  await page.waitForSelector('.not-found-code');
  await shot(page, '06-404');
  console.log('• archive, tags, about and 404 pages work');

  // Thoughts: stream page (the local preview shows the draft, marked), permalink pages, tags.
  await page.goto(`${baseUrl}thoughts/`);
  await page.waitForSelector('.thought-item');
  assert.equal(await page.locator('.thought-item').count(), 4, 'local preview lists every thought');
  const draftThought = page.locator('.thought-item', { hasText: 'draft thought' });
  assert.equal(await draftThought.count(), 1);
  assert.equal(await draftThought.locator('.badge-draft').innerText().then((text) => text.toLowerCase()), 'draft');
  const kettleThought = page.locator('.thought-item', { hasText: 'kettle is still warm' });
  assert.match(await kettleThought.innerText(), /21:30/);
  assert.equal(await page.locator('.thought-month').count(), 1, 'thoughts grouped by month');
  const thoughtsLayout = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth }));
  assert.ok(thoughtsLayout.sw <= thoughtsLayout.w, 'no horizontal overflow on thoughts page');
  await page.waitForTimeout(650);
  await shot(page, '05b-thoughts-light', { fullPage: true });
  await kettleThought.locator('.thought-permalink').click();
  await page.waitForURL(/\/thoughts\/2026-12-19-2130\/$/);
  await page.waitForSelector('.post.post-thought .prose');
  assert.match(await page.locator('.post-kicker').innerText(), /thought/i);
  assert.match(await page.locator('.post-kicker').innerText(), /21:30/);
  assert.match(await page.locator('.post-body').innerText(), /kettle is still warm/i);
  assert.equal(await page.locator('.post-toc').count(), 0);
  assert.equal(await page.locator('.reading-progress').count(), 0);
  await page.waitForTimeout(650);
  await shot(page, '05c-thought-light', { fullPage: true });
  await page.locator('.post-nav .post-nav-item.prev').click();
  await page.waitForURL(/\/thoughts\/2026-12-19-0845\/$/);
  await page.waitForSelector('.post.post-thought .prose');
  assert.match(await page.locator('.post-body').innerText(), /keeps coming back/i);
  assert.match(await page.locator('.post-kicker').innerText(), /08:45/);
  // A draft thought is marked in local preview and hidden from the built site (checked in unit tests).
  await page.goto(`${baseUrl}thoughts/2026-12-20-1105/`);
  await page.waitForSelector('.post.post-thought .prose');
  assert.match(await page.locator('.draft-banner').innerText(), /draft · this thought is not yet on the public site\./i);
  // A tag page lists both blog entries and thoughts.
  await page.goto(`${baseUrl}tags/life/`);
  await page.waitForSelector('.thought-item');
  assert.equal(await page.locator('.entry-row').count(), 3);
  assert.equal(await page.locator('.thought-item').count(), 2);
  assert.match(await page.locator('.tag-detail-desc').innerText(), /5 pieces, newest first/);
  assert.match(await page.locator('.tag-thoughts').innerText(), /kettle is still warm/i);
  await page.waitForTimeout(650);
  await shot(page, '05d-tag-mixed', { fullPage: true });
  console.log('• thoughts: stream, permalinks, adjacent navigation, drafts and mixed tag pages work');

  // Dark thoughts screenshots.
  await page.goto(`${baseUrl}thoughts/`);
  await page.waitForSelector('.thought-item');
  await page.locator('[data-pref-toggle]').click();
  await page.locator('[data-theme-choice="dark"]').click();
  await waitFor(async () => (await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark', { label: 'dark thoughts theme' });
  await page.waitForTimeout(650);
  await shot(page, '05e-thoughts-dark', { fullPage: true });
  await page.goto(`${baseUrl}thoughts/2026-12-19-2130/`);
  await page.waitForSelector('.post.post-thought .prose');
  await page.waitForTimeout(700);
  await shot(page, '05f-thought-dark', { fullPage: true });
  await page.locator('[data-pref-toggle]').click();
  await page.locator('[data-theme-choice="light"]').click();
  await waitFor(async () => (await page.evaluate(() => document.documentElement.dataset.theme)) === 'light', { label: 'light theme after thoughts' });
  await page.locator('[data-pref-toggle]').click();

  // Mobile layout.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(baseUrl);
  await page.waitForSelector('.page-home .hero-title');
  await page.waitForTimeout(700);
  const mobile = await page.evaluate(() => ({
    width: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    menuVisible: getComputedStyle(document.querySelector('[data-menu-toggle]')).display !== 'none',
    navVisible: getComputedStyle(document.getElementById('site-nav')).display !== 'none',
  }));
  assert.ok(mobile.width <= 400, `mobile viewport (${mobile.width})`);
  assert.ok(mobile.scrollWidth <= mobile.width, `no horizontal overflow on mobile (${mobile.scrollWidth} vs ${mobile.width})`);
  assert.equal(mobile.menuVisible, true);
  assert.equal(mobile.navVisible, false);
  await shot(page, '07-mobile-home', { fullPage: true });
  // The appearance panel fits inside a phone viewport.
  await page.locator('[data-pref-toggle]').click();
  await waitFor(async () => (await page.locator('[data-pref-panel]').isVisible()) === true, { label: 'mobile prefs panel open' });
  const prefBox = await page.locator('[data-pref-panel]').boundingBox();
  assert.ok(prefBox && prefBox.x >= 0 && prefBox.x + prefBox.width <= 390, `mobile prefs panel fits (${JSON.stringify(prefBox)})`);
  await shot(page, '07b-mobile-prefs');
  await page.keyboard.press('Escape');
  await waitFor(async () => !(await page.locator('[data-pref-panel]').isVisible()), { label: 'mobile prefs panel closed' });
  await page.locator('[data-menu-toggle]').click();
  await waitFor(async () => (await page.evaluate(() => getComputedStyle(document.getElementById('site-nav')).display)) !== 'none', { label: 'mobile nav open' });
  await page.locator('#site-nav a', { hasText: 'Archive' }).click();
  await page.waitForURL(/\/archive\/$/);
  await page.waitForSelector('.archive-year');
  const mobileArchive = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth }));
  assert.ok(mobileArchive.sw <= mobileArchive.w, 'no horizontal overflow on mobile archive');
  await page.goto(`${baseUrl}posts/2026-12-18/`);
  await page.waitForSelector('.post-title');
  await page.waitForTimeout(400);
  const mobilePost = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth }));
  assert.ok(mobilePost.sw <= mobilePost.w, `no horizontal overflow on mobile post (${mobilePost.sw} vs ${mobilePost.w})`);
  assert.equal(await page.locator('.toc-mobile').isVisible(), true);
  assert.equal(await page.locator('.post-toc').isVisible(), false);
  await shot(page, '08-mobile-post', { fullPage: true });
  await page.goto(`${baseUrl}thoughts/`);
  await page.waitForSelector('.thought-item');
  await page.waitForTimeout(650);
  const mobileThoughts = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth }));
  assert.ok(mobileThoughts.sw <= mobileThoughts.w, `no horizontal overflow on mobile thoughts (${mobileThoughts.sw} vs ${mobileThoughts.w})`);
  await shot(page, '08b-mobile-thoughts', { fullPage: true });
  console.log('• mobile layout, menu navigation and mobile TOC work without overflow');

  assert.deepEqual(errors, [], 'no console or page errors');
  console.log('\n✓ Website browser checks passed');
} catch (error) {
  await shot(page, '99-failure').catch(() => {});
  console.error('\n✗ Site browser check failed:', error);
  process.exitCode = 1;
} finally {
  await app.close().catch(() => {});
  server.kill('SIGTERM');
  fs.rmSync(fixtureContentDir, { recursive: true, force: true });
}
