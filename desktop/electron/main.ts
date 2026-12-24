import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  type MenuItemConstructorOptions,
  type OpenDialogOptions,
  protocol,
  shell,
} from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  appT,
  createAnotherPost,
  createDailyPost,
  createThought,
  DEFAULT_SITE_CONFIG,
  isValidSlug,
  loadEntries,
  loadPost,
  loadThought,
  normalizeLang,
  normalizeTheme,
  postExists,
  postFilePath,
  readSiteConfig,
  savePost,
  saveThought,
  startPreviewServer,
  thoughtExists,
  thoughtFilePath,
  todayString,
  writeSiteConfig,
} from '@daily/core';
import type { Prefs } from '../shared/types';
import {
  emptyGitState,
  getGitState,
  setupGit,
  uploadChanges,
} from './git';

type PreviewServer = Awaited<ReturnType<typeof startPreviewServer>>;

const APP_NAME = 'Daybook';
const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg']);
const MAX_IMAGE_BYTES = 30 * 1024 * 1024;
const IMAGE_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
};

interface Settings {
  repoRoot?: string | null;
  lang?: string;
  theme?: string;
}

let settings: Settings = {};
let repoRoot: string | null = null;
let mainWindow: BrowserWindow | null = null;
let previewServer: PreviewServer | null = null;
let previewServerStarting: Promise<PreviewServer | null> | null = null;
let allowWindowClose = false;
let isQuitting = false;
let closeHandshake: { finish: () => void } | null = null;

if (process.env.DAILY_USER_DATA) {
  app.setPath('userData', path.resolve(process.env.DAILY_USER_DATA));
}
app.setName(APP_NAME);

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'daily-asset',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
    },
  },
]);

/* ---------- Settings store ---------- */

function settingsPath(): string {
  return path.join(app.getPath('userData'), 'settings.json');
}

function loadSettings(): Settings {
  try {
    const raw = JSON.parse(fs.readFileSync(settingsPath(), 'utf8'));
    if (raw && typeof raw === 'object') return raw as Settings;
  } catch {
    // First launch.
  }
  return {};
}

function persistSettings(): void {
  try {
    fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
    fs.writeFileSync(settingsPath(), `${JSON.stringify(settings, null, 2)}\n`, 'utf8');
  } catch (error) {
    console.error('Failed to persist settings:', error);
  }
}

/* ---------- Preferences (language + theme) ---------- */

function currentPrefs(): Prefs {
  return {
    lang: normalizeLang(settings.lang) as Prefs['lang'],
    theme: normalizeTheme(settings.theme) as Prefs['theme'],
  };
}

function tr(key: string, vars?: Record<string, string | number>): string {
  return appT(currentPrefs().lang, key, vars);
}

function windowBackground(prefs: Prefs): string {
  if (prefs.theme === 'dark') return '#0e0e0d';
  if (prefs.theme === 'light') return '#fbfbf9';
  return nativeTheme.shouldUseDarkColors ? '#0e0e0d' : '#fbfbf9';
}

/* ---------- Repo / content helpers ---------- */

function isValidRepoRoot(dir: string | null | undefined): dir is string {
  if (!dir) return false;
  try {
    const posts = path.join(dir, 'content', 'posts');
    return fs.statSync(posts).isDirectory();
  } catch {
    return false;
  }
}

function detectRepoRoot(): string | null {
  if (process.env.DAILY_REPO_ROOT) {
    const override = path.resolve(process.env.DAILY_REPO_ROOT);
    if (isValidRepoRoot(override)) return override;
  }
  if (isValidRepoRoot(settings.repoRoot)) return settings.repoRoot;
  if (!app.isPackaged) {
    const devRoot = path.resolve(app.getAppPath(), '..');
    if (isValidRepoRoot(devRoot)) return devRoot;
  }
  const documentsRoot = path.join(os.homedir(), 'Documents', 'daily');
  if (isValidRepoRoot(documentsRoot)) return documentsRoot;
  return null;
}

function contentDir(): string {
  if (!repoRoot) throw new Error(tr('dialog.noFolder'));
  return path.join(repoRoot, 'content');
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function mimeForExtension(ext: string): string {
  return IMAGE_MIME[ext.toLowerCase()] || 'application/octet-stream';
}

function detectImageExtension(buffer: Buffer): string | null {
  if (buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return 'png';
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg';
  if (buffer.length >= 6 && buffer.subarray(0, 4).toString('ascii') === 'GIF8') return 'gif';
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

function normalizedImageExtension(name: string, buffer: Buffer): string {
  let ext = path.extname(String(name || '')).slice(1).toLowerCase();
  if (ext === 'svg' || ext === 'svgz') ext = 'svg';
  if (!IMAGE_EXTENSIONS.has(ext)) {
    const detected = detectImageExtension(buffer);
    if (!detected) throw new Error(tr('dialog.imageUnsupported'));
    ext = detected;
  }
  return ext;
}

function writeImageBuffer(name: string, raw: Buffer): string {
  if (!repoRoot) throw new Error(tr('dialog.noFolder'));
  if (raw.length === 0) throw new Error(tr('dialog.imageEmpty'));
  if (raw.length > MAX_IMAGE_BYTES) throw new Error(tr('dialog.imageTooLargeSave'));
  const ext = normalizedImageExtension(name, raw);
  const now = new Date();
  const year = String(now.getFullYear());
  const month = pad2(now.getMonth() + 1);
  const stamp = `${year}${month}${pad2(now.getDate())}-${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`;
  const random = crypto.randomBytes(3).toString('hex');
  const fileName = `${stamp}-${random}.${ext}`;
  const relativeDir = path.join('images', year, month);
  const targetDir = path.join(contentDir(), relativeDir);
  fs.mkdirSync(targetDir, { recursive: true });
  fs.writeFileSync(path.join(targetDir, fileName), raw);
  return `/images/${year}/${month}/${fileName}`;
}

/* ---------- Preview server ---------- */

async function ensurePreviewServer(): Promise<PreviewServer | null> {
  if (!repoRoot) return null;
  if (previewServer) return previewServer;
  if (previewServerStarting) return previewServerStarting;
  const currentRoot = repoRoot;
  previewServerStarting = (async () => {
    try {
      const server = await startPreviewServer({
        contentDir: path.join(currentRoot, 'content'),
        port: Number(process.env.DAILY_PORT) || 4321,
        watch: true,
      });
      if (repoRoot !== currentRoot) {
        await server.close();
        return null;
      }
      previewServer = server;
      return server;
    } catch (error) {
      console.error('Failed to start local preview server:', error);
      return null;
    } finally {
      previewServerStarting = null;
    }
  })();
  return previewServerStarting;
}

async function stopPreviewServer(): Promise<void> {
  const server = previewServer;
  previewServer = null;
  if (server) {
    try {
      await server.close();
    } catch (error) {
      console.error('Failed to stop preview server:', error);
    }
  }
}

/* ---------- State ---------- */

async function getAppState() {
  const base = {
    repoRoot,
    repoName: repoRoot ? path.basename(repoRoot) : '',
    config: { ...DEFAULT_SITE_CONFIG },
    posts: [] as ReturnType<typeof loadEntries>,
    git: emptyGitState(),
    localUrl: previewServer?.url || '',
    version: app.getVersion(),
    platform: process.platform,
  };
  if (!repoRoot) return base;
  const dir = path.join(repoRoot, 'content');
  const [posts, git] = await Promise.all([
    Promise.resolve(loadEntries(dir, { includeDrafts: true })),
    getGitState(repoRoot),
  ]);
  return {
    ...base,
    config: readSiteConfig(dir),
    posts,
    git,
    localUrl: previewServer?.url || '',
  };
}

async function switchRepoRoot(nextRoot: string): Promise<void> {
  await stopPreviewServer();
  repoRoot = nextRoot;
  settings.repoRoot = nextRoot;
  persistSettings();
  await ensurePreviewServer();
}

/* ---------- Protocol ---------- */

function registerAssetProtocol(): void {
  protocol.handle('daily-asset', async (request) => {
    try {
      if (!repoRoot) return new Response('Not found', { status: 404 });
      const url = new URL(request.url);
      if (url.host !== 'content') return new Response('Not found', { status: 404 });
      const relative = decodeURIComponent(url.pathname).replace(/^\/+/, '');
      if (!relative.startsWith('images/')) return new Response('Forbidden', { status: 403 });
      const root = path.resolve(repoRoot, 'content');
      const filePath = path.resolve(root, relative);
      if (!filePath.startsWith(root + path.sep)) return new Response('Forbidden', { status: 403 });
      const data = await fs.promises.readFile(filePath);
      return new Response(new Uint8Array(data), {
        status: 200,
        headers: {
          'Content-Type': mimeForExtension(path.extname(filePath).slice(1)),
          'Cache-Control': 'no-store',
        },
      });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}

/* ---------- IPC ---------- */

function showOpenDialog(options: OpenDialogOptions) {
  return mainWindow
    ? dialog.showOpenDialog(mainWindow, options)
    : dialog.showOpenDialog(options);
}

function registerIpc(): void {
  ipcMain.handle('app:getState', () => getAppState());

  ipcMain.on('prefs:getSync', (event) => {
    event.returnValue = currentPrefs();
  });

  ipcMain.handle('prefs:set', (_event, patch: Partial<Prefs> | undefined) => {
    const current = currentPrefs();
    const next: Prefs = {
      lang: normalizeLang(patch?.lang ?? current.lang) as Prefs['lang'],
      theme: normalizeTheme(patch?.theme ?? current.theme) as Prefs['theme'],
    };
    settings.lang = next.lang;
    settings.theme = next.theme;
    persistSettings();
    nativeTheme.themeSource = next.theme;
    buildMenu();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setBackgroundColor(windowBackground(next));
    }
    return next;
  });

  // The renderer flushes pending edits on `app:before-close`, then signals here.
  ipcMain.on('app:close-ready', (event) => {
    if (mainWindow && event.sender === mainWindow.webContents && closeHandshake) {
      closeHandshake.finish();
    }
  });

  ipcMain.handle('app:chooseRepoRoot', async () => {
    const result = await showOpenDialog({
      title: tr('dialog.chooseFolderTitle'),
      message: tr('dialog.chooseFolderMessage'),
      buttonLabel: tr('dialog.chooseFolderButton'),
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || !result.filePaths[0]) return { canceled: true };
    const chosen = path.resolve(result.filePaths[0]);
    if (!isValidRepoRoot(chosen)) {
      return { error: tr('dialog.noPosts') };
    }
    await switchRepoRoot(chosen);
    return { state: await getAppState() };
  });

  ipcMain.handle('app:openExternal', async (_event, url: string) => {
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return false;
    await shell.openExternal(url);
    return true;
  });

  ipcMain.handle('app:revealRepo', async () => {
    if (!repoRoot) return false;
    await shell.openPath(repoRoot);
    return true;
  });

  ipcMain.handle('posts:createToday', async () => {
    const result = createDailyPost(contentDir(), todayString(), { lang: currentPrefs().lang });
    return result;
  });

  ipcMain.handle('posts:createAnother', async () => {
    return createAnotherPost(contentDir(), todayString(), { lang: currentPrefs().lang });
  });

  ipcMain.handle('posts:createThought', async () => {
    return createThought(contentDir());
  });

  ipcMain.handle('posts:read', async (_event, slug: string) => {
    if (!isValidSlug(slug)) throw new Error(tr('dialog.invalidSlug'));
    const dir = contentDir();
    if (!postExists(dir, slug) && thoughtExists(dir, slug)) return loadThought(dir, slug);
    return loadPost(dir, slug);
  });

  ipcMain.handle(
    'posts:save',
    async (_event, payload: { slug: string; meta: Record<string, unknown>; body: string }) => {
      if (!payload || !isValidSlug(payload.slug)) throw new Error(tr('dialog.invalidSlug'));
      const meta = payload.meta || {};
      const dir = contentDir();
      const post =
        meta.kind === 'thought'
          ? saveThought(dir, { slug: payload.slug, meta, body: payload.body ?? '' })
          : savePost(dir, { slug: payload.slug, meta, body: payload.body ?? '' });
      return { post, savedAt: Date.now() };
    }
  );

  ipcMain.handle('posts:delete', async (_event, slug: string, kind?: string) => {
    if (!isValidSlug(slug)) throw new Error(tr('dialog.invalidSlug'));
    const dir = contentDir();
    const isThought = kind === 'thought' || (!postExists(dir, slug) && thoughtExists(dir, slug));
    const file = isThought ? thoughtFilePath(dir, slug) : postFilePath(dir, slug);
    await shell.trashItem(file);
    return { ok: true };
  });

  ipcMain.handle('site:saveConfig', async (_event, patch: Record<string, string>) => {
    const config = writeSiteConfig(contentDir(), patch || {});
    return { config };
  });

  ipcMain.handle('images:pick', async () => {
    const result = await showOpenDialog({
      title: tr('dialog.pickImagesTitle'),
      buttonLabel: tr('dialog.pickImagesButton'),
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: tr('dialog.imagesFilter'), extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg'] }],
    });
    if (result.canceled) return [];
    const saved: string[] = [];
    for (const file of result.filePaths) {
      const stat = await fs.promises.stat(file);
      if (stat.size > MAX_IMAGE_BYTES) {
        throw new Error(tr('dialog.imageTooLarge', { name: path.basename(file) }));
      }
      const data = await fs.promises.readFile(file);
      saved.push(writeImageBuffer(path.basename(file), data));
    }
    return saved;
  });

  ipcMain.handle('images:saveData', async (_event, payload: { name?: string; data?: unknown }) => {
    const rawData = payload?.data;
    let buffer: Buffer;
    if (Buffer.isBuffer(rawData)) buffer = rawData;
    else if (ArrayBuffer.isView(rawData)) {
      const view = rawData as ArrayBufferView;
      buffer = Buffer.from(view.buffer, view.byteOffset, view.byteLength);
    } else if (rawData instanceof ArrayBuffer) buffer = Buffer.from(rawData);
    else throw new Error(tr('dialog.imageReadFailed'));
    const assetPath = writeImageBuffer(payload?.name || 'image.png', buffer);
    return { path: assetPath };
  });

  ipcMain.handle('site:openLocal', async (_event, slug?: string, kind?: string) => {
    const server = await ensurePreviewServer();
    if (!server) throw new Error(tr('dialog.previewStartFailed'));
    let target = '';
    if (isValidSlug(slug || '')) {
      const dir = contentDir();
      const isThought = kind === 'thought' || (!postExists(dir, slug as string) && thoughtExists(dir, slug as string));
      target = `${isThought ? 'thoughts' : 'posts'}/${encodeURIComponent(slug as string)}/`;
    }
    const url = `${server.url}${target}`;
    await shell.openExternal(url);
    return { url };
  });

  ipcMain.handle('site:openOnline', async () => {
    if (!repoRoot) return { ok: false };
    const state = await getGitState(repoRoot);
    if (!state.pagesUrl) return { ok: false };
    await shell.openExternal(state.pagesUrl);
    return { ok: true, url: state.pagesUrl };
  });

  ipcMain.handle('git:status', async () => {
    if (!repoRoot) return emptyGitState();
    return getGitState(repoRoot);
  });

  ipcMain.handle('git:upload', async (_event, options?: { pullRebase?: boolean }) => {
    if (!repoRoot) {
      return { ok: false, code: 'not-repo', message: tr('dialog.noFolder') };
    }
    return uploadChanges(repoRoot, {
      pullRebase: Boolean(options?.pullRebase),
      lang: currentPrefs().lang,
    });
  });

  ipcMain.handle(
    'git:setup',
    async (_event, payload: { name: string; email: string; remoteUrl: string }) => {
      if (!repoRoot) {
        return { ok: false, message: tr('dialog.noFolder') };
      }
      return setupGit(repoRoot, payload || {}, currentPrefs().lang);
    }
  );
}

/* ---------- Window & menu ---------- */

function sendMenuAction(action: string): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('menu:action', action);
  }
}

function buildMenu(): void {
  const lang = currentPrefs().lang;
  const m = (key: string, vars?: Record<string, string | number>) => appT(lang, key, vars);
  const isMac = process.platform === 'darwin';
  const template: MenuItemConstructorOptions[] = [];

  if (isMac) {
    template.push({
      label: APP_NAME,
      submenu: [
        { role: 'about', label: m('menu.about', { app: APP_NAME }) },
        { type: 'separator' },
        { label: m('menu.settings'), accelerator: 'Command+,', click: () => sendMenuAction('settings') },
        { type: 'separator' },
        { role: 'hide', label: m('menu.hide', { app: APP_NAME }) },
        { role: 'hideOthers', label: m('menu.hideOthers') },
        { role: 'unhide', label: m('menu.showAll') },
        { type: 'separator' },
        { role: 'quit', label: m('menu.quitApp', { app: APP_NAME }) },
      ],
    });
  }

  template.push({
    label: m('menu.file'),
    submenu: [
      { label: m('menu.newToday'), accelerator: 'CommandOrControl+N', click: () => sendMenuAction('new-today') },
      {
        label: m('menu.newThought'),
        accelerator: 'CommandOrControl+Shift+N',
        click: () => sendMenuAction('new-thought'),
      },
      { label: m('menu.save'), accelerator: 'CommandOrControl+S', click: () => sendMenuAction('save') },
      { type: 'separator' },
      { label: m('menu.publish'), accelerator: 'CommandOrControl+Shift+U', click: () => sendMenuAction('upload') },
      {
        label: m('menu.openLocal'),
        accelerator: 'CommandOrControl+Shift+P',
        click: () => sendMenuAction('open-local'),
      },
      { type: 'separator' },
      ...(isMac
        ? []
        : ([
            { label: m('menu.settings'), accelerator: 'Control+,', click: () => sendMenuAction('settings') },
            { type: 'separator' },
            { role: 'quit', label: m('menu.quit') },
          ] as MenuItemConstructorOptions[])),
    ],
  });

  template.push({
    label: m('menu.edit'),
    submenu: [
      { role: 'undo', label: m('menu.undo') },
      { role: 'redo', label: m('menu.redo') },
      { type: 'separator' },
      { role: 'cut', label: m('menu.cut') },
      { role: 'copy', label: m('menu.copy') },
      { role: 'paste', label: m('menu.paste') },
      { role: 'selectAll', label: m('menu.selectAll') },
    ],
  });

  template.push({
    label: m('menu.view'),
    submenu: [
      { label: m('menu.splitView'), click: () => sendMenuAction('view-split') },
      { label: m('menu.write'), click: () => sendMenuAction('view-write') },
      { label: m('menu.preview'), click: () => sendMenuAction('view-preview') },
      { type: 'separator' },
      { label: m('menu.toggleSidebar'), accelerator: 'CmdOrCtrl+\\', click: () => sendMenuAction('toggle-sidebar') },
      { type: 'separator' },
      { role: 'resetZoom', label: m('menu.actualSize') },
      { role: 'zoomIn', label: m('menu.zoomIn') },
      { role: 'zoomOut', label: m('menu.zoomOut') },
      { type: 'separator' },
      { role: 'togglefullscreen', label: m('menu.toggleFullScreen') },
      ...(process.env.VITE_DEV_SERVER_URL || process.env.DAILY_DEVTOOLS
        ? ([
            { type: 'separator' },
            { role: 'reload', label: m('menu.reload') },
            { role: 'toggleDevTools', label: m('menu.devTools') },
          ] as MenuItemConstructorOptions[])
        : []),
    ],
  });

  template.push({
    label: m('menu.window'),
    submenu: isMac
      ? [
          { role: 'minimize', label: m('menu.minimize') },
          { role: 'zoom', label: m('menu.zoom') },
          { type: 'separator' },
          { role: 'front', label: m('menu.bringAll') },
        ]
      : [
          { role: 'minimize', label: m('menu.minimize') },
          { role: 'close', label: m('menu.close') },
        ],
  });

  template.push({
    role: 'help',
    label: m('menu.help'),
    submenu: [
      { label: m('menu.reveal'), click: () => sendMenuAction('reveal') },
    ],
  });

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 940,
    minWidth: 1080,
    minHeight: 700,
    title: APP_NAME,
    backgroundColor: windowBackground(currentPrefs()),
    show: false,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 18, y: 17 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const devUrl = process.env.VITE_DEV_SERVER_URL;
    const current = mainWindow?.webContents.getURL() || '';
    if (devUrl && url.startsWith(devUrl)) return;
    if (url !== current) {
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    }
  });

  // Give the renderer a moment to flush the autosave timers before closing.
  mainWindow.on('close', (event) => {
    if (allowWindowClose) return;
    event.preventDefault();
    if (closeHandshake) return;
    try {
      mainWindow?.webContents.send('app:before-close');
    } catch {
      /* fall through to the timeout */
    }
    const timer = setTimeout(() => finishCloseHandshake(), 1500);
    closeHandshake = {
      finish: () => {
        clearTimeout(timer);
        if (!closeHandshake) return;
        closeHandshake = null;
        allowWindowClose = true;
        if (isQuitting) app.quit();
        else if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
      },
    };
  });

  function finishCloseHandshake(): void {
    if (closeHandshake) closeHandshake.finish();
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
    closeHandshake = null;
    allowWindowClose = false;
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

/* ---------- Lifecycle ---------- */

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    settings = loadSettings();
    nativeTheme.themeSource = currentPrefs().theme;
    nativeTheme.on('updated', () => {
      if (mainWindow && !mainWindow.isDestroyed() && currentPrefs().theme === 'system') {
        mainWindow.setBackgroundColor(windowBackground(currentPrefs()));
      }
    });
    repoRoot = detectRepoRoot();
    if (repoRoot && !settings.repoRoot) {
      settings.repoRoot = repoRoot;
      persistSettings();
    }
    registerAssetProtocol();
    registerIpc();
    await ensurePreviewServer();
    buildMenu();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      stopPreviewServer().finally(() => app.quit());
    }
  });

  app.on('before-quit', () => {
    isQuitting = true;
    if (previewServer) {
      previewServer.close().catch(() => {});
      previewServer = null;
    }
  });
}
