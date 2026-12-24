#!/usr/bin/env node
// End-to-end check of the Electron app against a temporary copy of the repo
// and a local bare Git remote (no network or real GitHub account required).
//
// Usage: npm run build:app && node tests/e2e-app.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, '..');
const desktopDir = path.join(projectRoot, 'desktop');
const screenshotDir = process.env.E2E_SCREENSHOT_DIR || '';

const log = (...args) => console.log('•', ...args);

function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function waitFor(check, { timeout = 12000, interval = 120, label = 'condition' } = {}) {
  const started = Date.now();
  let lastError = null;
  while (Date.now() - started < timeout) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
  throw new Error(`Timed out waiting for ${label}${lastError ? `: ${lastError.message}` : ''}`);
}

async function waitForFileContains(file, needle, options) {
  return waitFor(
    () => fs.existsSync(file) && fs.readFileSync(file, 'utf8').includes(needle),
    { label: `${path.basename(file)} to contain ${JSON.stringify(needle)}`, ...options }
  );
}

async function screenshot(page, name) {
  if (!screenshotDir) return;
  fs.mkdirSync(screenshotDir, { recursive: true });
  await page.screenshot({ path: path.join(screenshotDir, `${name}.png`) });
}

function setupFixture() {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'daily-e2e-'));
  const repo = path.join(workspace, 'repo');
  const userData = path.join(workspace, 'user-data');
  const bare = path.join(workspace, 'remote.git');
  fs.mkdirSync(repo, { recursive: true });
  fs.mkdirSync(userData, { recursive: true });

  const ignored = new Set(['node_modules', '.git', 'dist', 'dist-electron', 'release']);
  fs.cpSync(projectRoot, repo, {
    recursive: true,
    filter: (source) => {
      const base = path.basename(source);
      if (ignored.has(base)) return false;
      return true;
    },
  });

  // Swap whatever is in your journal for the fixed sample content kept under
  // tests/fixtures/content, so these checks never depend on (or touch) real posts.
  fs.rmSync(path.join(repo, 'content'), { recursive: true, force: true });
  fs.cpSync(path.join(here, 'fixtures', 'content'), path.join(repo, 'content'), { recursive: true });
  fs.mkdirSync(path.join(repo, 'content', 'images'), { recursive: true });

  git(repo, ['init', '-b', 'main']);
  // Rewrite the fake GitHub URL to a local bare repository so real pushes work offline.
  fs.mkdirSync(bare, { recursive: true });
  git(bare, ['init', '--bare', '--initial-branch=main']);
  git(repo, ['config', '--local', `url.file://${bare}.insteadOf`, 'https://github.com/testuser/daily.git']);
  return { workspace, repo, userData, bare };
}

const fixture = setupFixture();
const { repo, userData, bare } = fixture;
const port = await freePort();
log('fixture ready:', fixture.workspace);

async function launchApp() {
  const instance = await electron.launch({
    args: [desktopDir],
    cwd: desktopDir,
    env: {
      ...process.env,
      DAILY_REPO_ROOT: repo,
      DAILY_USER_DATA: userData,
      DAILY_PORT: String(port),
    },
  });

  // Capture external links instead of opening a real browser.
  await instance.evaluate(({ shell }) => {
    globalThis.__opened = [];
    shell.openExternal = async (url) => {
      globalThis.__opened.push(url);
    };
  });

  const win = await instance.firstWindow();
  win.on('pageerror', (error) => console.error('[pageerror]', error.message));
  win.on('console', (message) => {
    if (message.type() === 'error') console.error('[console.error]', message.text());
  });
  return { instance, win };
}

let { instance: app, win: page } = await launchApp();

const today = (() => {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
})();
const todayFile = path.join(repo, 'content', 'posts', `${today}.md`);
const baseUrl = `http://127.0.0.1:${port}`;

try {
  await page.waitForSelector('.app-shell', { timeout: 20000 });
  await waitFor(() => page.locator('#doc-title-input').inputValue(), { label: 'initial post' });
  assert.equal(await page.locator('.post-item').count(), 5, 'five sample posts');
  log('app launched with initial post:', await page.locator('#doc-title-input').inputValue());
  await screenshot(page, '01-home');

  // Local preview server responds with the live content.
  const homeResponse = await fetch(`${baseUrl}/`);
  assert.equal(homeResponse.status, 200);
  const homeHtml = await homeResponse.text();
  assert.match(homeHtml, /Daybook/);
  assert.match(homeHtml, /A Pot of Soup Before the Solstice/);
  assert.equal((await fetch(`${baseUrl}/search.json`)).status, 200);
  assert.equal((await fetch(`${baseUrl}/nope/`)).status, 404);
  // The local preview server (main process) serves KaTeX fonts and math HTML too.
  const previewFont = await fetch(`${baseUrl}/assets/fonts/KaTeX_Main-Regular.woff2`);
  assert.equal(previewFont.status, 200);
  assert.equal(previewFont.headers.get('content-type'), 'font/woff2');
  assert.equal(Buffer.from(await previewFont.arrayBuffer()).subarray(0, 4).toString('latin1'), 'wOF2');
  const previewMathHtml = await (await fetch(`${baseUrl}/posts/2026-12-18/`)).text();
  assert.equal((previewMathHtml.match(/class="katex"/g) || []).length, 5, 'local preview serves rendered math');
  log('local preview server serves home, search index, 404 and KaTeX math assets');

  // Rich post renders the full Markdown feature set in the preview.
  await page.locator('.post-item', { hasText: 'A Year of Journaling in Markdown' }).click();
  await page.waitForSelector('.preview-inner .prose .code-block');
  assert.equal(await page.locator('.preview-inner .pv-title').innerText(), 'A Year of Journaling in Markdown');
  assert.equal(await page.locator('.preview-inner .prose .callout-tip').count(), 1);
  assert.equal(await page.locator('.preview-inner .prose table').count(), 1);
  assert.equal(await page.locator('.preview-inner .prose .code-block').count(), 1);
  assert.equal(await page.locator('.preview-inner .prose .footnotes').count(), 1);
  // LaTeX math: \(...\), $...$, \[...\] and $$...$$ all render with KaTeX.
  assert.equal(await page.locator('.preview-inner .prose .katex').count(), 5, 'all five formulas render');
  assert.equal(await page.locator('.preview-inner .prose .math-block').count(), 2);
  assert.equal(await page.locator('.preview-inner .prose .math-inline').count(), 2);
  assert.equal(await page.locator('.preview-inner .prose .math-display .katex-display').count(), 1);
  assert.equal(await page.locator('.preview-inner .prose .katex-error').count(), 0);
  const mathFont = await page.evaluate(async () => {
    await document.fonts.ready;
    const node = document.querySelector('.preview-inner .prose .katex');
    return {
      family: getComputedStyle(node).fontFamily,
      loaded: [...document.fonts]
        .filter((font) => font.family.includes('KaTeX') && font.status === 'loaded')
        .map((font) => font.family),
    };
  });
  assert.match(mathFont.family, /KaTeX_Main/, 'KaTeX stylesheet applies to preview math');
  assert.ok(mathFont.loaded.length > 0, `KaTeX fonts load in the app (${mathFont.loaded.join(', ')})`);
  await screenshot(page, '02-rich-post');
  log('rich Markdown (including KaTeX math) renders in live preview');

  // Double-click a block in the preview -> the editor jumps to its Markdown source lines.
  assert.ok((await page.locator('.preview-inner .prose [data-source-line]').count()) >= 15, 'preview blocks carry source lines');
  const codeIntro = page.locator('.preview-inner .prose p', { hasText: 'Code blocks are useful too' });
  await codeIntro.scrollIntoViewIfNeeded();
  await codeIntro.dblclick();
  await waitFor(
    async () =>
      (await page.locator('.editor-host .cm-jump-target').first().innerText().catch(() => '')).startsWith(
        'Code blocks are useful too'
      ),
    { label: 'paragraph jump highlight in editor' }
  );
  assert.equal(
    await page.evaluate(() => Boolean(document.activeElement?.closest('.editor-host'))),
    true,
    'editor is focused after the jump'
  );
  // CodeMirror finishes measuring the new highlight before it scrolls; wait for it to settle.
  const jumpOffset = await waitFor(
    async () => {
      const offset = await page.evaluate(() => {
        const line = document.querySelector('.editor-host .cm-jump-target');
        const scroller = document.querySelector('.editor-host .cm-scroller');
        if (!line || !scroller) return null;
        const lr = line.getBoundingClientRect();
        const sr = scroller.getBoundingClientRect();
        return Math.abs(lr.top + lr.height / 2 - (sr.top + sr.height / 2));
      });
      return typeof offset === 'number' && offset < 120 ? offset : null;
    },
    { label: 'jumped line scrolled near the centre of the editor' }
  );
  assert.ok(jumpOffset < 120, `jumped line is centred (${Math.round(jumpOffset)}px off)`);
  const mathHeading = page.locator('.preview-inner .prose h2', { hasText: 'A little math' });
  await mathHeading.scrollIntoViewIfNeeded();
  await mathHeading.dblclick();
  await waitFor(
    async () =>
      (await page.locator('.editor-host .cm-jump-target').first().innerText().catch(() => '')) === '## A little math',
    { label: 'heading jump highlight in editor' }
  );
  await page.locator('.preview-inner .prose .code-block', { hasText: 'git push' }).locator('pre').dblclick();
  await waitFor(
    async () =>
      (await page.locator('.editor-host .cm-jump-target').first().innerText().catch(() => '')) === '```bash',
    { label: 'code block jump highlight in editor' }
  );
  await screenshot(page, '02a-preview-jump');
  log('double-clicking preview blocks jumps the editor to their Markdown source');

  // Create today's entry.
  await page.locator('.new-entry-btn').click();
  await waitFor(() => fs.existsSync(todayFile), { label: 'today file created' });
  await waitFor(async () => (await page.locator('#doc-title-input').inputValue()) === '', { label: 'new post loaded' });
  await waitFor(() => page.evaluate(() => document.activeElement?.id === 'doc-title-input'), { label: 'new post title focused' });
  const newFileInitial = fs.readFileSync(todayFile, 'utf8');
  assert.match(newFileInitial, /^---\ntitle: ""\ndate: \d{4}-\d{2}-\d{2}/);
  await screenshot(page, '03-new-today');

  // Title, meta and body edits autosave to disk and update preview.
  await page.locator('#doc-title-input').fill('Test today');
  await page.locator('.meta-weather input').fill('Clear');
  await page.locator('.tag-input input').fill('testing');
  await page.locator('.tag-input input').press('Enter');
  await page.locator('.cm-content').click();
  await page.keyboard.press('Meta+ArrowDown');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('Trying the new journal app today.');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('## Small note');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('First thing.');

  await waitForFileContains(todayFile, 'First thing.');
  await waitForFileContains(todayFile, 'title: Test today');
  await waitForFileContains(todayFile, 'Clear');
  await waitForFileContains(todayFile, 'testing');
  await waitFor(async () => (await page.locator('.preview-inner .pv-title').innerText()) === 'Test today');
  assert.equal(await page.locator('.preview-inner .prose h2', { hasText: 'Small note' }).count(), 1);
  assert.match(await page.locator('.preview-inner .pv-meta').innerText(), /CLEAR/i);
  assert.match(await page.locator('.preview-inner .pv-tags').innerText(), /#testing/);
  await waitFor(
    () => page.locator('.save-state').innerText().then((text) => text.includes('Saved')),
    { label: 'saved indicator' }
  );
  log('metadata + body autosave and update preview');

  // Toolbar formatting + keyboard typing.
  await page.getByRole('button', { name: 'Bold (⌘B)' }).click();
  await page.keyboard.insertText('bold test');
  await waitFor(
    () => page.locator('.preview-inner .prose strong', { hasText: 'bold test' }).count().then((n) => n === 1),
    { label: 'bold preview' }
  );
  await waitForFileContains(todayFile, '**bold test**');
  log('toolbar formatting works');

  // Image via clipboard paste event.
  const pixelPng =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const pasteResult = await page.evaluate((base64) => {
    const bytes = Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0));
    const file = new File([bytes], 'pixel.png', { type: 'image/png' });
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(file);
    const event = new ClipboardEvent('paste', {
      clipboardData: dataTransfer,
      bubbles: true,
      cancelable: true,
    });
    const target = document.querySelector('.cm-content');
    target.focus();
    target.dispatchEvent(event);
    return { prevented: event.defaultPrevented };
  }, pixelPng);
  assert.equal(pasteResult.prevented, true, 'image paste is intercepted');
  await waitForFileContains(todayFile, '/images/');
  await waitFor(
    () =>
      page.evaluate(() => {
        const img = document.querySelector('.preview-inner .prose img');
        return Boolean(img && img.getAttribute('src')?.startsWith('daily-asset://content/images/') && img.complete && img.naturalWidth > 0);
      }),
    { label: 'preview image loaded through daily-asset protocol' }
  );
  const imageDirs = path.join(repo, 'content', 'images');
  const imageFiles = fs.readdirSync(imageDirs, { recursive: true }).filter((f) => String(f).endsWith('.png'));
  assert.equal(imageFiles.length, 1, 'one image saved into content/images/YYYY/MM');
  log('pasted image saved to content/images and loads in preview');

  // Sidebar search.
  await page.locator('.sidebar-search input').fill('Desk');
  await waitFor(() => page.locator('.post-item').count().then((n) => n === 1), { label: 'search filter' });
  assert.match(await page.locator('.post-item').innerText(), /Resetting the Desk/);
  await page.locator('.sidebar-search input').fill('');
  await waitFor(() => page.locator('.post-item').count().then((n) => n === 6), { label: 'search cleared' });
  log('sidebar search filters entries');

  // View modes.
  await page.getByRole('button', { name: 'Write', exact: true }).click();
  assert.equal(await page.locator('.pane-preview').count(), 0);
  assert.equal(await page.locator('.pane-editor').count(), 1);
  await screenshot(page, '04-write-mode');
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  assert.equal(await page.locator('.pane-editor').count(), 0);
  assert.equal(await page.locator('.pane-preview').count(), 1);
  await page.getByRole('button', { name: 'Split', exact: true }).click();
  assert.equal(await page.locator('.pane-editor').count(), 1);
  assert.equal(await page.locator('.pane-preview').count(), 1);
  log('view mode switching works');

  // Split view: drag the middle divider to resize; double-click resets; keyboard nudges.
  const handle = page.locator('.split-handle');
  const beforeEditor = await page.locator('.pane-editor').boundingBox();
  const handleBox = await handle.boundingBox();
  assert.ok(handleBox && handleBox.width >= 8, 'split divider sits between the panes');
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + 140);
  await page.mouse.down();
  await page.mouse.move(handleBox.x + handleBox.width / 2 + 140, handleBox.y + 150, { steps: 10 });
  await page.mouse.up();
  await waitFor(
    async () => (await page.locator('.pane-editor').boundingBox()).width > beforeEditor.width + 110,
    { label: 'editor pane widened by drag' }
  );
  const afterEditor = await page.locator('.pane-editor').boundingBox();
  const afterPreview = await page.locator('.pane-preview').boundingBox();
  assert.ok(
    Math.abs(afterEditor.width - (beforeEditor.width + 140)) <= 14,
    `drag follows the pointer (${Math.round(afterEditor.width - beforeEditor.width)}px for a 140px drag)`
  );
  const ratio = await waitFor(
    async () => {
      const stored = await page.evaluate(() => parseFloat(localStorage.getItem('daily-split-ratio') || '0'));
      return stored > 0.55 && stored <= 0.75 ? stored : null;
    },
    { label: 'split ratio persisted after drag' }
  );
  assert.equal(await handle.getAttribute('aria-valuenow'), String(Math.round(ratio * 100)));
  assert.equal(await page.evaluate(() => document.body.classList.contains('is-resizing')), false);
  await screenshot(page, '04a-split-resized');
  await handle.dblclick();
  await waitFor(async () => (await handle.getAttribute('aria-valuenow')) === '50', { label: 'divider reset to 50/50' });
  await handle.focus();
  await page.keyboard.press('ArrowLeft');
  assert.equal(await handle.getAttribute('aria-valuenow'), '48');
  await page.keyboard.press('Shift+ArrowRight');
  assert.equal(await handle.getAttribute('aria-valuenow'), '58');
  await page.keyboard.press('Enter');
  await waitFor(async () => (await handle.getAttribute('aria-valuenow')) === '50', { label: 'divider reset from keyboard' });
  log('split divider drags, resets on double-click and steps with arrow keys');

  // Collapse the editor pane: the preview fills the workspace; Show editor brings it back.
  await page.locator('.pane-editor .pane-bar-btn').click();
  await waitFor(() => page.locator('.pane-editor').count().then((n) => n === 0), { label: 'editor pane collapsed' });
  assert.equal(await page.locator('.split-handle').count(), 0);
  const fullPreview = await page.locator('.pane-preview').boundingBox();
  assert.ok(fullPreview.width > afterPreview.width + 150, 'collapsed preview takes the full width');
  assert.equal(await page.getByRole('button', { name: 'Preview', exact: true }).getAttribute('aria-pressed'), 'true');
  await screenshot(page, '04b-editor-collapsed');
  // Double-clicking in Preview view brings the editor back and jumps to the block.
  await page.locator('.preview-inner .prose h2', { hasText: 'Small note' }).dblclick();
  await waitFor(() => page.locator('.pane-editor').count().then((n) => n === 1), {
    label: 'editor restored by preview double-click',
  });
  await waitFor(
    async () =>
      (await page.locator('.editor-host .cm-jump-target').first().innerText().catch(() => '')) === '## Small note',
    { label: 'pending jump highlight after restore' }
  );
  await page.locator('.pane-editor .pane-bar-btn').click();
  await waitFor(() => page.locator('.pane-editor').count().then((n) => n === 0), { label: 'editor collapsed again' });
  const showEditor = page.locator('.pane-preview .pane-bar-btn');
  assert.equal((await showEditor.innerText()).trim(), 'Show editor');
  await showEditor.click();
  await waitFor(() => page.locator('.pane-editor').count().then((n) => n === 1), { label: 'editor expanded again' });
  assert.equal(await page.locator('.pane-preview .pane-bar-btn').count(), 0);
  assert.equal(await page.locator('.split-handle').count(), 1);
  log('editor pane collapses to preview and expands from Show editor or a preview double-click');

  // Hide the navigation sidebar: editor + preview take the whole window, and a button brings it back.
  const editorWithSidebar = await page.locator('.pane-editor').boundingBox();
  const previewWithSidebar = await page.locator('.pane-preview').boundingBox();
  const sidebarBox = await page.locator('.sidebar').boundingBox();
  const viewWidth = await page.evaluate(() => window.innerWidth);
  assert.equal(await page.locator('.sidebar-collapse-btn').getAttribute('aria-label'), 'Collapse sidebar');
  await page.locator('.sidebar-collapse-btn').click();
  await waitFor(() => page.locator('.sidebar').count().then((n) => n === 0), { label: 'sidebar hidden' });
  assert.equal(await page.locator('.app-shell.sidebar-collapsed').count(), 1);
  assert.equal(await page.evaluate(() => localStorage.getItem('daily-sidebar-collapsed')), '1');
  const editorNoSidebar = await page.locator('.pane-editor').boundingBox();
  const previewNoSidebar = await page.locator('.pane-preview').boundingBox();
  const gained = editorNoSidebar.width - editorWithSidebar.width;
  assert.ok(gained > sidebarBox.width * 0.4, `editor pane grows when sidebar hides (gained ${gained}px of ${sidebarBox.width}px)`);
  assert.ok(
    previewNoSidebar.width - previewWithSidebar.width > sidebarBox.width * 0.4,
    'preview pane also grows when sidebar hides'
  );
  assert.ok(editorNoSidebar.x < 5 && previewNoSidebar.x + previewNoSidebar.width > viewWidth - 6, 'panes span the full window');
  const showSidebar = page.locator('.topbar .sidebar-show-btn');
  assert.equal(await showSidebar.getAttribute('aria-label'), 'Show sidebar');
  await screenshot(page, '04c-sidebar-collapsed');
  await showSidebar.click();
  await waitFor(() => page.locator('.sidebar').count().then((n) => n === 1), { label: 'sidebar restored' });
  assert.equal(await page.locator('.app-shell.sidebar-collapsed').count(), 0);
  assert.equal(await page.evaluate(() => localStorage.getItem('daily-sidebar-collapsed')), '0');
  const editorRestored = await page.locator('.pane-editor').boundingBox();
  assert.ok(Math.abs(editorRestored.width - editorWithSidebar.width) < 2, 'editor width restores with the sidebar');
  // ⌘\ toggles the sidebar from the keyboard (also the View → Toggle Sidebar accelerator).
  await page.locator('.topbar-date').click();
  await page.keyboard.press('Meta+Backslash');
  await waitFor(() => page.locator('.sidebar').count().then((n) => n === 0), { label: 'sidebar hidden by shortcut' });
  assert.equal(await page.locator('.app-shell.sidebar-collapsed').count(), 1);
  await page.keyboard.press('Meta+Backslash');
  await waitFor(() => page.locator('.sidebar').count().then((n) => n === 1), { label: 'sidebar shown by shortcut' });
  assert.equal(await page.evaluate(() => localStorage.getItem('daily-sidebar-collapsed')), '0');
  log('navigation sidebar hides via button/⌘\\ so editor + preview go full width, and restores again');

  // Switching posts flushes pending edits first.
  await page.locator('.cm-content').click();
  await page.keyboard.press('Meta+ArrowDown');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('Unsaved line before switching.');
  await page.locator('.post-item', { hasText: 'Giving the Weekend Back to Myself' }).click();
  await waitFor(async () => (await page.locator('#doc-title-input').inputValue()) === 'Giving the Weekend Back to Myself');
  const afterSwitch = fs.readFileSync(todayFile, 'utf8');
  assert.match(afterSwitch, /Unsaved line before switching\./);
  await page.locator('.post-item', { hasText: 'Test today' }).click();
  await waitFor(async () => (await page.locator('#doc-title-input').inputValue()) === 'Test today');
  log('switching posts flushes pending edits');

  // Local preview button opens the live server URL for the current post.
  await page.getByRole('button', { name: 'Local preview' }).click();
  const opened = await waitFor(async () => {
    const urls = await app.evaluate(() => globalThis.__opened);
    const match = urls.find((url) => url.includes(`/posts/${today}/`));
    return match || null;
  }, { label: 'local preview URL opened' });
  assert.equal(opened, `${baseUrl}/posts/${today}/`);
  const postHtml = await (await fetch(opened)).text();
  assert.match(postHtml, /Test today/);
  assert.match(postHtml, /bold test/);
  log('local preview button opens', opened);

  // Settings: validation, then valid GitHub configuration.
  await page.locator('.sidebar-settings-btn').click();
  await page.waitForSelector('.modal-card');
  await page.getByPlaceholder('Your name (shown in commit history)').fill('Test User');
  await page.getByRole('button', { name: 'Save publishing settings' }).click();
  await waitFor(
    () => page.locator('.settings-section .form-message.is-error').first().innerText().then((text) => text.includes('email')),
    { label: 'validation error' }
  );
  await page.getByPlaceholder('you@example.com').fill('tester@example.com');
  await page.getByPlaceholder('https://github.com/your-username/daybook.git').fill('https://github.com/testuser/daily.git');
  await page.getByRole('button', { name: 'Save publishing settings' }).click();
  await waitFor(
    () => page.locator('.settings-section .form-message.is-ok').first().innerText().then((text) => text.includes('Publishing settings saved')),
    { label: 'git setup saved' }
  );
  assert.equal(git(repo, ['config', '--local', 'user.name']), 'Test User');
  assert.equal(git(repo, ['config', '--local', 'user.email']), 'tester@example.com');
  assert.equal(git(repo, ['config', '--get', 'remote.origin.url']), 'https://github.com/testuser/daily.git');
  await screenshot(page, '05-settings');
  await page.locator('.modal-close').click();
  await waitFor(() => page.locator('.modal-card').count().then((n) => n === 0));
  log('Git settings validated and stored locally');

  // First upload: whole project gets committed and pushed.
  await page.locator('.upload-btn').click();
  await waitFor(
    () => page.locator('.toast').innerText().then((text) => text.includes('Published to GitHub')).catch(() => false),
    { timeout: 20000, label: 'first upload toast' }
  );
  const firstCommitFiles = git(bare, ['show', '--name-only', '--format=', 'main']).split('\n');
  assert.ok(firstCommitFiles.includes('.github/workflows/deploy.yml'), 'first commit has Pages workflow');
  assert.ok(firstCommitFiles.includes('site/build.mjs'), 'first commit has site source');
  assert.ok(firstCommitFiles.includes(`content/posts/${today}.md`), 'first commit has today post');
  assert.equal(git(bare, ['log', '-1', '--format=%s', 'main']), 'Journal: initialize Daybook site and entries');
  assert.equal(git(bare, ['rev-list', '--count', 'main']), '1');
  await waitFor(
    () => page.locator('.git-pill-text').innerText().then((text) => text.includes('Up to date')),
    { label: 'sidebar git synced after first upload' }
  );
  assert.equal(await page.locator('.topbar-ghost.icon-only').count(), 1, 'online site button appears');
  await screenshot(page, '06-after-upload');
  log('first upload pushes the whole project');

  // Second upload: only content/ is committed.
  await page.locator('.cm-content').click();
  await page.keyboard.press('Meta+ArrowDown');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('Second update.');
  await waitForFileContains(todayFile, 'Second update.');
  await page.locator('.upload-btn').click();
  await waitFor(
    () => page.locator('.git-pill-text').innerText().then((text) => text.includes('Up to date')),
    { timeout: 20000, label: 'synced after second upload' }
  );
  await waitFor(() => git(bare, ['rev-list', '--count', 'main']) === '2', { label: 'second commit' });
  const secondFiles = git(bare, ['show', '--name-only', '--format=', 'main']).split('\n');
  assert.deepEqual(secondFiles, [`content/posts/${today}.md`]);
  assert.equal(git(bare, ['log', '-1', '--format=%s', 'main']), `Journal: update ${today}`);
  await waitFor(() => page.locator('.toast').count().then((n) => n === 0), { timeout: 8000 }).catch(() => {});
  log('subsequent upload commits only content/');

  // Non-fast-forward: another clone pushes first, app recovers with pull --rebase.
  const otherClone = path.join(fixture.workspace, 'other-clone');
  execFileSync('git', ['clone', bare, otherClone], { encoding: 'utf8' });
  git(otherClone, ['config', 'user.name', 'Other']);
  git(otherClone, ['config', 'user.email', 'other@example.com']);
  fs.writeFileSync(path.join(otherClone, 'remote-note.md'), 'from another clone\n');
  git(otherClone, ['add', 'remote-note.md']);
  git(otherClone, ['commit', '-m', 'remote: add note']);
  git(otherClone, ['push', 'origin', 'main']);

  await page.locator('.cm-content').click();
  await page.keyboard.press('Meta+ArrowDown');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('Third update.');
  await waitForFileContains(todayFile, 'Third update.');
  await page.locator('.upload-btn').click();
  await page.waitForSelector('.modal-card .upload-error-hint', { timeout: 20000 });
  assert.match(await page.locator('.modal-head-text h2').innerText(), /Publishing didn/);
  await screenshot(page, '07-upload-conflict');
  await page.getByRole('button', { name: 'Pull and publish again' }).click();
  await waitFor(
    () => page.locator('.modal-card').count().then((n) => n === 0),
    { timeout: 20000, label: 'conflict modal closed after retry' }
  );
  await waitFor(
    () => page.locator('.git-pill-text').innerText().then((text) => text.includes('Up to date')),
    { timeout: 20000, label: 'synced after pull rebase' }
  );
  assert.ok(git(bare, ['ls-tree', '-r', '--name-only', 'main']).split('\n').includes('remote-note.md'));
  assert.match(git(bare, ['show', 'main:content/posts/' + `${today}.md`]), /Third update\./);
  log('non-fast-forward recovered with pull --rebase');

  // Site settings update site.json and local preview.
  await page.locator('.sidebar-settings-btn').click();
  await page.waitForSelector('.modal-card');
  const siteTitleInput = page.locator('.modal-card label.field', { hasText: 'Site title' }).locator('input');
  await siteTitleInput.fill('Test Daybook');
  await page.getByRole('button', { name: 'Save site details' }).click();
  await waitFor(
    () => page.locator('.settings-section .form-message.is-ok').last().innerText().then((text) => text.includes('Site details saved')),
    { label: 'site config saved' }
  );
  const siteJson = JSON.parse(fs.readFileSync(path.join(repo, 'content', 'site.json'), 'utf8'));
  assert.equal(siteJson.title, 'Test Daybook');
  await page.locator('.modal-close').click();
  await waitFor(() => page.locator('.sidebar-brand-name').innerText().then((text) => text === 'Test Daybook'));
  const updatedHome = await (await fetch(`${baseUrl}/`)).text();
  assert.match(updatedHome, /Test Daybook/);
  log('site settings update site.json and local preview');

  // Online site button opens the derived GitHub Pages URL.
  await page.locator('.topbar-ghost.icon-only').click();
  const onlineUrl = await waitFor(async () => {
    const urls = await app.evaluate(() => globalThis.__opened);
    return urls.find((url) => url === 'https://testuser.github.io/daily/') || null;
  }, { label: 'online site URL opened' });
  assert.equal(onlineUrl, 'https://testuser.github.io/daily/');
  log('online site button opens GitHub Pages URL');

  // Delete current post -> moved to trash and next post opened.
  assert.match(await page.locator('.doc-delete-btn').innerText(), /^delete$/i, 'delete button carries a visible label');
  await page.locator('.doc-delete-btn').click();
  await page.waitForSelector('.modal-card .btn-danger');
  await page.locator('.modal-card .btn-danger').click();
  await waitFor(() => !fs.existsSync(todayFile), { timeout: 15000, label: 'post moved to trash' });
  await waitFor(() => page.locator('#doc-title-input').inputValue().then((value) => value && value !== 'Test today'), { label: 'next post opened' });
  assert.equal((await fetch(`${baseUrl}/posts/${today}/`)).status, 404);
  log('delete moves file to trash and opens next entry:', await page.locator('#doc-title-input').inputValue());

  // Thoughts: short timestamped notes live beside blog entries in their own tab.
  const thoughtsDir = path.join(repo, 'content', 'thoughts');
  const fixtureThoughts = new Set(fs.readdirSync(thoughtsDir));
  assert.equal(fixtureThoughts.size, 4, 'four sample thoughts');
  assert.deepEqual(await page.locator('.sidebar-tab span:first-child').allInnerTexts(), ['Entries', 'Thoughts']);
  assert.deepEqual(await page.locator('.sidebar-tab-count').allInnerTexts(), ['5', '4']);
  assert.match(await page.locator('.sidebar-tab.is-active').innerText(), /Entries/);
  assert.equal(await page.locator('.new-thought-btn span').innerText(), 'New thought');
  assert.equal(await page.locator('.new-entry-extra').getAttribute('aria-label'), 'Another entry today');
  assert.equal(await page.locator('.post-item-thought').count(), 0, 'entries tab lists only blog posts');
  await page.locator('.sidebar-tab', { hasText: 'Thoughts' }).click();
  await waitFor(() => page.locator('.post-item').count().then((n) => n === 4), { label: 'thoughts tab list' });
  assert.equal(await page.locator('.post-item-thought').count(), 4);
  assert.match(await page.locator('.post-item').first().innerText(), /11:05/, 'thought rows show their clock time');
  assert.equal(await page.locator('.post-item').first().locator('.mini-draft').count(), 1, 'draft thought is flagged');
  assert.equal(await page.locator('.sidebar-search input').getAttribute('placeholder'), 'Search thoughts');
  await page.locator('.sidebar-search input').fill('kettle');
  await waitFor(() => page.locator('.post-item').count().then((n) => n === 1), { label: 'thought search filter' });
  assert.match(await page.locator('.post-item').innerText(), /kettle is still warm/i);
  await page.locator('.search-clear').click();
  await waitFor(() => page.locator('.post-item').count().then((n) => n === 4), { label: 'thought search cleared' });
  await page.locator('.sidebar-tab', { hasText: 'Entries' }).click();
  await waitFor(() => page.locator('.post-item').count().then((n) => n === 5), { label: 'entries tab list' });
  log('sidebar splits entries and thoughts into tabs with their own counts and search');

  // New thought: quick capture with no title, weather or mood fields.
  await page.locator('.new-thought-btn').click();
  await waitFor(() => fs.readdirSync(thoughtsDir).length === 5, { label: 'new thought file created' });
  const firstThoughtFile = fs.readdirSync(thoughtsDir).find((name) => !fixtureThoughts.has(name));
  const firstThoughtSlug = firstThoughtFile.replace(/\.md$/, '');
  const firstThoughtTime = `${firstThoughtSlug.slice(11, 13)}:${firstThoughtSlug.slice(13, 15)}`;
  assert.match(firstThoughtFile, new RegExp(`^${today}-\\d{4}\\.md$`), 'thought file is named date-HHmm');
  await page.waitForSelector('.doc-head-thought');
  assert.equal(await page.locator('#doc-title-input').count(), 0, 'thoughts have no title field');
  assert.equal(
    await page.locator('.doc-head-thought .meta-weather, .doc-head-thought .meta-mood, .doc-head-thought .meta-location').count(),
    0,
    'thoughts skip weather, mood and place'
  );
  assert.match(await page.locator('.thought-kind').innerText(), /thought/i);
  assert.equal(await page.locator('.thought-kind .thought-time').innerText(), firstThoughtTime);
  assert.match(await page.locator('.topbar-date').innerText(), new RegExp(`·\\s*${firstThoughtTime}`));
  await waitFor(() => page.locator('.sidebar-tab.is-active').innerText().then((text) => text.includes('Thoughts')), { label: 'sidebar switches to thoughts' });
  await waitFor(() => page.locator('.sidebar-tab-count').nth(1).innerText().then((text) => text === '5'), { label: 'thought count updated' });
  assert.equal(await page.locator('.post-item.is-active .post-item-time').innerText(), firstThoughtTime);
  await waitFor(
    () => page.locator('.toast').innerText().then((text) => text.includes('New thought created')).catch(() => false),
    { label: 'new thought toast' }
  );
  await waitFor(() => page.locator('.editor-host .cm-placeholder').count().then((n) => n === 1), { label: 'thought placeholder' });
  assert.equal(await page.locator('.editor-host .cm-placeholder').innerText(), 'What’s on your mind? Jot it down…');
  await waitFor(() => page.evaluate(() => Boolean(document.activeElement?.closest('.editor-host'))), { label: 'thought editor focused' });
  await page.keyboard.insertText('A quick thought about **small things** and $x^2$.');
  const firstThoughtPath = path.join(thoughtsDir, firstThoughtFile);
  await waitForFileContains(firstThoughtPath, 'A quick thought about **small things**');
  const firstThoughtSaved = fs.readFileSync(firstThoughtPath, 'utf8');
  assert.match(
    firstThoughtSaved,
    new RegExp(`^---\\ndate: ${today}\\ntime: ${firstThoughtTime}\\n---\\n\\nA quick thought`),
    'thought frontmatter keeps date and clock time'
  );
  await waitFor(() => page.locator('.preview-inner .prose strong', { hasText: 'small things' }).count().then((n) => n === 1), { label: 'thought preview' });
  assert.equal(await page.locator('.preview-inner .pv-head-thought').count(), 1);
  assert.equal(await page.locator('.preview-inner .pv-title').count(), 0);
  assert.match(await page.locator('.preview-inner .pv-kind').innerText(), /thought/i);
  assert.equal(await page.locator('.preview-inner .pv-time').innerText(), firstThoughtTime);
  assert.equal(await page.locator('.preview-inner .prose .katex').count(), 1, 'math renders inside thoughts');
  // Tags work on thoughts too.
  await page.locator('.doc-head-thought .tag-input input').fill('Quick');
  await page.locator('.doc-head-thought .tag-input input').press('Enter');
  await waitForFileContains(firstThoughtPath, '- Quick');
  assert.match(fs.readFileSync(firstThoughtPath, 'utf8'), /tags:\n\s+- Quick/);
  await waitFor(() => page.locator('.preview-inner .pv-tag', { hasText: '#Quick' }).count().then((n) => n === 1), { label: 'thought tag in preview' });
  await page.waitForTimeout(150);
  await screenshot(page, '07b-thought');
  log('new thought opens a title-less quick editor with clock time, autosave, tags and live preview');

  // ⌘⇧N starts another thought; the second one gets a -2 suffix when it shares the minute.
  await page.locator('.topbar-date').click();
  await page.keyboard.press('Meta+Shift+N');
  await waitFor(() => fs.readdirSync(thoughtsDir).length === 6, { label: 'second thought created by shortcut' });
  const secondThoughtFile = fs.readdirSync(thoughtsDir).find((name) => !fixtureThoughts.has(name) && name !== firstThoughtFile);
  const secondThoughtSlug = secondThoughtFile.replace(/\.md$/, '');
  const secondThoughtTime = `${secondThoughtSlug.slice(11, 13)}:${secondThoughtSlug.slice(13, 15)}`;
  assert.match(secondThoughtFile, new RegExp(`^${today}-\\d{4}(?:-\\d+)?\\.md$`), 'second thought slug');
  assert.notEqual(secondThoughtSlug, firstThoughtSlug);
  await waitFor(() => page.locator('.post-item').count().then((n) => n === 6), { label: 'second thought listed' });
  await waitFor(async () => (await page.locator('.thought-kind .thought-time').innerText()) === secondThoughtTime, { label: 'second thought loaded' });
  assert.equal(await page.locator('.post-item').count(), 6);
  assert.equal(await page.locator('.post-item.is-active .post-item-time').innerText(), secondThoughtTime);
  assert.match(await page.locator('.post-item.is-active').innerText(), /No content yet/);
  log(`⌘⇧N creates another thought (${secondThoughtFile})`);

  // Open the first thought from the list; Local preview uses its /thoughts/ permalink.
  await page.locator('.post-item', { hasText: 'A quick thought' }).click();
  await waitFor(() => page.locator('.preview-inner .prose strong', { hasText: 'small things' }).count().then((n) => n === 1), { label: 'first thought reloaded' });
  assert.equal(await page.locator('.thought-kind .thought-time').innerText(), firstThoughtTime);
  await page.getByRole('button', { name: 'Local preview', exact: true }).click();
  const thoughtUrl = await waitFor(async () => {
    const urls = await app.evaluate(() => globalThis.__opened);
    return urls.find((url) => url.includes(`/thoughts/${firstThoughtSlug}/`)) || null;
  }, { label: 'thought local preview URL opened' });
  assert.equal(thoughtUrl, `${baseUrl}/thoughts/${firstThoughtSlug}/`);
  const thoughtHtml = await (await fetch(thoughtUrl)).text();
  assert.match(thoughtHtml, /post-thought/);
  assert.match(thoughtHtml, /<strong>small things<\/strong>/);
  assert.match(thoughtHtml, new RegExp(firstThoughtTime));
  const thoughtsIndexHtml = await (await fetch(`${baseUrl}/thoughts/`)).text();
  assert.match(thoughtsIndexHtml, /A quick thought about/);
  assert.match(thoughtsIndexHtml, /kettle is still warm/);
  log('thought local preview opens', thoughtUrl, 'and the /thoughts/ stream lists notes');

  // "+" beside Write today's entry adds a second blog entry for the same day (-2 slug).
  await page.locator('.new-entry-extra').click();
  const secondPostFile = path.join(repo, 'content', 'posts', `${today}-2.md`);
  await waitFor(() => fs.existsSync(secondPostFile), { label: 'second post for today created' });
  await waitFor(async () => (await page.locator('#doc-title-input').inputValue()) === '', { label: 'second post loaded' });
  assert.equal(await page.locator('.doc-head-thought').count(), 0);
  await waitFor(() => page.evaluate(() => document.activeElement?.id === 'doc-title-input'), { label: 'second post title focused' });
  await waitFor(() => page.locator('.sidebar-tab.is-active').innerText().then((text) => text.includes('Entries')), { label: 'sidebar switches back to entries' });
  await waitFor(() => page.locator('.sidebar-tab-count').nth(0).innerText().then((text) => text === '6'), { label: 'entries count updated' });
  assert.match(await page.locator('.sidebar-brand-count').innerText(), /^6 entries$/i);
  await waitFor(
    () => page.locator('.toast').innerText().then((text) => text.includes('Another entry for today created')).catch(() => false),
    { label: 'another entry toast' }
  );
  await screenshot(page, '07c-another-entry');
  // Remove the extra entry again so the journal stays at five sample posts.
  await page.locator('.doc-delete-btn').click();
  await page.waitForSelector('.modal-card .btn-danger');
  await page.locator('.modal-card .btn-danger').click();
  await waitFor(() => !fs.existsSync(secondPostFile), { timeout: 15000, label: 'extra post moved to trash' });
  await waitFor(() => page.locator('#doc-title-input').inputValue().then((value) => Boolean(value)), { label: 'post reopened after deleting extra entry' });
  await waitFor(() => page.locator('.sidebar-tab-count').nth(0).innerText().then((text) => text === '5'), { label: 'entries count back to five' });
  log('+ creates another entry for today (posts/YYYY-MM-DD-2.md) and deleting it returns to the previous entry');

  // Delete the empty shortcut thought: it is trashed from content/thoughts and the next thought opens.
  await page.locator('.sidebar-tab', { hasText: 'Thoughts' }).click();
  await waitFor(() => page.locator('.post-item').count().then((n) => n === 6), { label: 'thoughts tab after extra post' });
  await page.locator('.post-item', { hasText: 'No content yet' }).click();
  await waitFor(() => page.locator('.post-item.is-active').innerText().then((text) => text.includes('No content yet')), { label: 'second thought reloaded' });
  await waitFor(() => page.locator('.editor-host .cm-placeholder').count().then((n) => n === 1), { label: 'empty thought placeholder' });
  await page.locator('.doc-delete-btn').click();
  await page.waitForSelector('.modal-card .btn-danger');
  await page.locator('.modal-card .btn-danger').click();
  await waitFor(() => !fs.existsSync(path.join(thoughtsDir, secondThoughtFile)), { timeout: 15000, label: 'thought moved to trash' });
  await waitFor(() => page.locator('.post-item').count().then((n) => n === 5), { label: 'thought list after delete' });
  assert.equal(await page.locator('.doc-head-thought').count(), 1, 'next thought opens after deleting a thought');
  assert.equal(await page.locator('#doc-title-input').count(), 0);
  await waitFor(() => page.locator('.preview-inner .prose strong', { hasText: 'small things' }).count().then((n) => n === 1), { label: 'first thought opened after delete' });
  assert.match(await page.locator('.post-item.is-active').innerText(), /A quick thought/);
  assert.equal((await fetch(`${baseUrl}/thoughts/${secondThoughtSlug}/`)).status, 404);
  log('deleting a thought trashes content/thoughts/<slug>.md and opens the next thought');
  await page.locator('.sidebar-tab', { hasText: 'Entries' }).click();
  await waitFor(() => page.locator('.post-item').count().then((n) => n === 5), { label: 'entries tab restored' });

  // Appearance & language: dark theme and Chinese UI apply instantly and persist.
  const lightBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  await page.locator('.sidebar-settings-btn').click();
  await page.waitForSelector('.modal-card');
  const appearanceSection = page.locator('.settings-section').nth(0);
  assert.equal(await appearanceSection.locator('h3').innerText(), 'Appearance & language');
  await appearanceSection.getByRole('radio', { name: 'Dark', exact: true }).click();
  await waitFor(() => page.evaluate(() => document.documentElement.dataset.theme === 'dark'), { label: 'dark app theme' });
  await page.waitForTimeout(250);
  const darkBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  assert.notEqual(darkBg, lightBg, 'dark theme changes the app background');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.themeChoice), 'dark');
  await screenshot(page, '05b-settings-dark-en');

  await appearanceSection.getByRole('radio', { name: '简体中文', exact: true }).click();
  await waitFor(() => page.evaluate(() => document.documentElement.lang === 'zh-CN' && document.documentElement.dataset.lang === 'zh'), { label: 'Chinese app language' });
  await waitFor(() => page.locator('.modal-head-text h2').innerText().then((text) => text === '设置'), { label: 'Chinese settings heading' });
  assert.equal(await appearanceSection.locator('h3').innerText(), '外观与语言');
  assert.equal(await page.locator('.sidebar-brand-count').innerText(), '5 篇');
  assert.equal(await page.locator('.new-entry-btn span').innerText(), '写今天的文章');
  assert.match(await page.locator('.sidebar-group-title').first().innerText(), /2026年12月/);
  assert.equal(await page.locator('.post-item-wd').first().innerText(), '周一');

  // Prefs are stored in userData/settings.json before the IPC call resolves.
  await waitFor(
    () => {
      try {
        const saved = JSON.parse(fs.readFileSync(path.join(userData, 'settings.json'), 'utf8'));
        return saved.lang === 'zh' && saved.theme === 'dark';
      } catch {
        return false;
      }
    },
    { label: 'prefs written to settings.json' }
  );
  await page.locator('.modal-close').click();
  await waitFor(() => page.locator('.modal-card').count().then((n) => n === 0));

  // Thought controls are translated too: tabs, quick capture, editor header and preview.
  assert.deepEqual(await page.locator('.sidebar-tab span:first-child').allInnerTexts(), ['日志', '随想']);
  assert.deepEqual(await page.locator('.sidebar-tab-count').allInnerTexts(), ['5', '5']);
  assert.equal(await page.locator('.new-thought-btn span').innerText(), '记一条随想');
  assert.equal(await page.locator('.new-entry-extra').getAttribute('aria-label'), '再写一篇');
  await page.locator('.sidebar-tab', { hasText: '随想' }).click();
  await waitFor(() => page.locator('.post-item-thought').count().then((n) => n === 5), { label: 'Chinese thoughts tab' });
  await page.locator('.post-item-thought', { hasText: 'kettle' }).click();
  await waitFor(async () => (await page.locator('.thought-kind .thought-time').innerText().catch(() => '')) === '21:30', { label: 'kettle thought opened in Chinese UI' });
  assert.equal(await page.locator('.doc-head-thought').count(), 1);
  assert.match(await page.locator('.thought-kind').innerText(), /随想/);
  assert.match(await page.locator('.preview-inner .pv-kind').innerText(), /随想/);
  await waitFor(() => page.locator('.preview-inner .prose').innerText().then((text) => /kettle/i.test(text)), { label: 'kettle thought preview in Chinese UI' });
  assert.equal(await page.locator('.sidebar-tab.is-active span:first-child').innerText(), '随想');
  await page.waitForTimeout(200);
  await screenshot(page, '06b1-thought-zh-dark');
  await page.locator('.sidebar-tab', { hasText: '日志' }).click();
  await waitFor(() => page.locator('.post-item').count().then((n) => n === 5), { label: 'Chinese entries tab' });
  log('thought tabs, quick capture and preview are translated');

  // Main UI, preview and Markdown output are Chinese while entry content is untouched.
  assert.deepEqual(await page.locator('.view-switch button').allInnerTexts(), ['分屏', '写作', '预览']);
  assert.equal(await page.locator('.topbar-ghost span').innerText(), '本地预览');
  assert.ok(['发布', '已发布'].includes(await page.locator('.upload-btn span').innerText()));
  assert.equal(await page.getByRole('button', { name: '加粗 (⌘B)' }).count(), 1);
  assert.equal(await page.locator('.pane-foot-hint').innerText(), '粘贴或拖入图片即可插入');
  assert.equal(await page.locator('.pane-editor .pane-bar-btn').getAttribute('title'), '收起编辑栏');
  assert.equal(await page.locator('.split-handle').getAttribute('aria-label'), '拖动调整宽度 · 双击恢复对半');
  await page.locator('.post-item', { hasText: 'A Year of Journaling in Markdown' }).click();
  await page.waitForSelector('.preview-inner .prose .code-block');
  await waitFor(async () => (await page.locator('.preview-inner .pv-title').innerText()) === 'A Year of Journaling in Markdown');
  assert.equal(await page.locator('.preview-inner .prose .callout-title').first().innerText(), '提示');
  assert.equal(await page.locator('.preview-inner .prose .code-copy').first().innerText(), '复制');
  assert.equal(
    await page.locator('.preview-inner .prose').getAttribute('title'),
    '双击任意段落，跳到左侧对应的 Markdown 源码'
  );
  assert.match(await page.locator('.preview-inner .pv-meta').innerText(), /分钟阅读/);
  assert.match(await page.locator('.preview-inner .pv-meta').innerText(), /\d+ 字/);
  assert.match(await page.locator('.pv-stamp-meta').innerText(), /2026年12月/);
  await waitFor(() => page.locator('.save-state').innerText().then((text) => text.includes('已保存')), { label: 'Chinese saved indicator' });
  await page.waitForTimeout(250);
  await screenshot(page, '06b-app-zh-dark');
  log('appearance & language: dark theme and Chinese UI apply instantly');

  // Sidebar controls are translated; leave the sidebar hidden to check it survives a relaunch.
  assert.equal(await page.locator('.sidebar-collapse-btn').getAttribute('aria-label'), '收起侧栏');
  assert.equal(await page.locator('.sidebar-collapse-btn').getAttribute('title'), '收起侧栏');
  await page.locator('.sidebar-collapse-btn').click();
  await waitFor(() => page.locator('.sidebar').count().then((n) => n === 0), { label: 'sidebar hidden in Chinese UI' });
  assert.equal(await page.locator('.topbar .sidebar-show-btn').getAttribute('aria-label'), '显示侧栏');
  assert.equal(await page.locator('.topbar .sidebar-show-btn').getAttribute('title'), '显示侧栏');
  assert.equal(await page.evaluate(() => localStorage.getItem('daily-sidebar-collapsed')), '1');
  await page.waitForTimeout(200);
  await screenshot(page, '06b2-sidebar-collapsed-zh-dark');

  // Relaunch with the same user data: language and theme are restored before paint.
  await app.close();
  ({ instance: app, win: page } = await launchApp());
  await page.waitForSelector('.app-shell', { timeout: 20000 });
  await waitFor(() => page.locator('#doc-title-input').inputValue(), { label: 'post loaded after relaunch' });
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark', 'dark theme restored on relaunch');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.themeChoice), 'dark');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.lang), 'zh', 'Chinese language restored on relaunch');
  assert.equal(await page.evaluate(() => document.documentElement.lang), 'zh-CN');
  assert.equal(await page.locator('.sidebar').count(), 0, 'hidden sidebar stays hidden after relaunch');
  assert.equal(await page.locator('.app-shell.sidebar-collapsed').count(), 1);
  assert.equal(await page.locator('.topbar .sidebar-show-btn').getAttribute('aria-label'), '显示侧栏');
  assert.deepEqual(await page.locator('.view-switch button').allInnerTexts(), ['分屏', '写作', '预览']);
  await page.waitForTimeout(300);
  await screenshot(page, '06c-relaunch-zh-dark');
  await page.locator('.topbar .sidebar-show-btn').click();
  await waitFor(() => page.locator('.sidebar').count().then((n) => n === 1), { label: 'sidebar restored after relaunch' });
  assert.equal(await page.evaluate(() => localStorage.getItem('daily-sidebar-collapsed')), '0');
  assert.equal(await page.locator('.new-entry-btn span').innerText(), '写今天的文章');
  assert.equal(await page.locator('.sidebar-brand-count').innerText(), '5 篇');
  assert.deepEqual(await page.locator('.sidebar-tab span:first-child').allInnerTexts(), ['日志', '随想']);
  assert.equal(await page.locator('.sidebar-tab.is-active span:first-child').innerText(), '日志');
  assert.equal(await page.locator('.sidebar-tab-count').nth(1).innerText(), '5');
  log('language, theme and the hidden sidebar persist across app relaunch');

  // Site language controls the website's default interface language.
  await page.locator('.sidebar-settings-btn').click();
  await page.waitForSelector('.modal-card');
  const siteSection = page.locator('.settings-section').nth(2);
  assert.equal(await siteSection.locator('h3').innerText(), '站点信息');
  await siteSection.getByRole('radio', { name: '简体中文', exact: true }).click();
  await siteSection.getByRole('button', { name: '保存站点信息' }).click();
  await waitFor(
    () => siteSection.locator('.form-message.is-ok').innerText().then((text) => text.includes('站点信息已保存')),
    { label: 'Chinese site details saved' }
  );
  assert.equal(JSON.parse(fs.readFileSync(path.join(repo, 'content', 'site.json'), 'utf8')).lang, 'zh');
  const zhHome = await (await fetch(`${baseUrl}/`)).text();
  assert.match(zhHome, /<html lang="zh"/);
  assert.match(zhHome, />文章</);
  assert.match(zhHome, /第 \d+ 天 \/ 共 \d+ 天/);
  assert.match(zhHome, /data-lang-choice="zh"/);
  await screenshot(page, '06d-settings-zh-dark');
  log('site language saves to site.json and local preview renders Chinese');

  // Switch site and app back to English, theme back to System.
  await siteSection.getByRole('radio', { name: 'English', exact: true }).click();
  await siteSection.getByRole('button', { name: '保存站点信息' }).click();
  await waitFor(
    () => {
      try {
        return JSON.parse(fs.readFileSync(path.join(repo, 'content', 'site.json'), 'utf8')).lang === 'en';
      } catch {
        return false;
      }
    },
    { label: 'site.json switched back to English' }
  );
  await waitFor(
    () => page.locator('.settings-section').nth(2).locator('.form-message.is-ok').innerText().then((text) => text.includes('站点信息已保存')),
    { label: 'site details saved message' }
  );
  assert.equal(JSON.parse(fs.readFileSync(path.join(repo, 'content', 'site.json'), 'utf8')).lang, 'en');
  const enHome = await (await fetch(`${baseUrl}/`)).text();
  assert.match(enHome, /<html lang="en"/);
  assert.match(enHome, />Writing</);

  const appearanceAgain = page.locator('.settings-section').nth(0);
  await appearanceAgain.getByRole('radio', { name: 'English', exact: true }).click();
  await waitFor(() => page.evaluate(() => document.documentElement.dataset.lang === 'en' && document.documentElement.lang === 'en'), { label: 'English app restored' });
  await appearanceAgain.getByRole('radio', { name: 'System', exact: true }).click();
  await waitFor(() => page.evaluate(() => document.documentElement.dataset.themeChoice === 'system'), { label: 'system theme restored' });
  const savedSettings = JSON.parse(fs.readFileSync(path.join(userData, 'settings.json'), 'utf8'));
  assert.equal(savedSettings.lang, 'en');
  assert.equal(savedSettings.theme, 'system');
  await page.locator('.modal-close').click();
  await waitFor(() => page.locator('.modal-card').count().then((n) => n === 0));
  assert.equal(await page.locator('.topbar-ghost span').innerText(), 'Local preview');
  assert.deepEqual(await page.locator('.sidebar-tab span:first-child').allInnerTexts(), ['Entries', 'Thoughts']);
  assert.equal(await page.locator('.new-thought-btn span').innerText(), 'New thought');
  log('app and site language switch back to English; theme back to System');

  await screenshot(page, '08-final');
  console.log('\n✓ Electron app e2e checks passed');
} catch (error) {
  await screenshot(page, '99-failure').catch(() => {});
  console.error('\n✗ E2E failed:', error);
  process.exitCode = 1;
} finally {
  await app.close().catch(() => {});
  if (!process.env.E2E_KEEP) {
    fs.rmSync(fixture.workspace, { recursive: true, force: true });
  } else {
    console.log('kept fixture at', fixture.workspace);
  }
}
