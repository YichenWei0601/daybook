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

const app = await electron.launch({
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
await app.evaluate(({ shell }) => {
  globalThis.__opened = [];
  shell.openExternal = async (url) => {
    globalThis.__opened.push(url);
  };
});

const page = await app.firstWindow();
page.on('pageerror', (error) => console.error('[pageerror]', error.message));
page.on('console', (message) => {
  if (message.type() === 'error') console.error('[console.error]', message.text());
});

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
  log('local preview server serves home, search index and 404');

  // Rich post renders the full Markdown feature set in the preview.
  await page.locator('.post-item', { hasText: 'A Year of Journaling in Markdown' }).click();
  await page.waitForSelector('.preview-inner .prose .code-block');
  assert.equal(await page.locator('.preview-inner .pv-title').innerText(), 'A Year of Journaling in Markdown');
  assert.equal(await page.locator('.preview-inner .prose .callout-tip').count(), 1);
  assert.equal(await page.locator('.preview-inner .prose table').count(), 1);
  assert.equal(await page.locator('.preview-inner .prose .code-block').count(), 1);
  assert.equal(await page.locator('.preview-inner .prose .footnotes').count(), 1);
  await screenshot(page, '02-rich-post');
  log('rich Markdown renders in live preview');

  // Create today's entry.
  await page.locator('.new-entry-btn').click();
  await waitFor(() => fs.existsSync(todayFile), { label: 'today file created' });
  await waitFor(async () => (await page.locator('#doc-title-input').inputValue()) === '', { label: 'new post loaded' });
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'doc-title-input');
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
  await page.locator('.doc-delete-btn').click();
  await page.waitForSelector('.modal-card .btn-danger');
  await page.locator('.modal-card .btn-danger').click();
  await waitFor(() => !fs.existsSync(todayFile), { timeout: 15000, label: 'post moved to trash' });
  await waitFor(() => page.locator('#doc-title-input').inputValue().then((value) => value && value !== 'Test today'), { label: 'next post opened' });
  assert.equal((await fetch(`${baseUrl}/posts/${today}/`)).status, 404);
  log('delete moves file to trash and opens next entry:', await page.locator('#doc-title-input').inputValue());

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
