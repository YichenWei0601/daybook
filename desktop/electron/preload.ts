import { contextBridge, ipcRenderer } from 'electron';
import type { DailyApi, PostKind, Prefs, SavePostPayload, SiteConfig } from '../shared/types';

const api: DailyApi = {
  // Read synchronously before the page renders so the first paint already has
  // the saved language and colour theme.
  initialPrefs: ipcRenderer.sendSync('prefs:getSync') as Prefs,
  setPrefs: (patch: Partial<Prefs>) => ipcRenderer.invoke('prefs:set', patch),
  getState: () => ipcRenderer.invoke('app:getState'),
  chooseRepoRoot: () => ipcRenderer.invoke('app:chooseRepoRoot'),
  openExternal: (url: string) => ipcRenderer.invoke('app:openExternal', url),
  revealRepo: () => ipcRenderer.invoke('app:revealRepo'),
  createToday: () => ipcRenderer.invoke('posts:createToday'),
  createAnotherPost: () => ipcRenderer.invoke('posts:createAnother'),
  createThought: () => ipcRenderer.invoke('posts:createThought'),
  readPost: (slug: string) => ipcRenderer.invoke('posts:read', slug),
  savePost: (payload: SavePostPayload) => ipcRenderer.invoke('posts:save', payload),
  deletePost: (slug: string, kind?: PostKind) => ipcRenderer.invoke('posts:delete', slug, kind),
  saveSiteConfig: (patch: Partial<SiteConfig>) => ipcRenderer.invoke('site:saveConfig', patch),
  pickImages: () => ipcRenderer.invoke('images:pick'),
  saveImageData: (payload: { name: string; data: Uint8Array }) =>
    ipcRenderer.invoke('images:saveData', payload),
  openLocal: (slug?: string, kind?: PostKind) => ipcRenderer.invoke('site:openLocal', slug, kind),
  openOnline: () => ipcRenderer.invoke('site:openOnline'),
  gitStatus: () => ipcRenderer.invoke('git:status'),
  upload: (options?: { pullRebase?: boolean }) => ipcRenderer.invoke('git:upload', options),
  setupGit: (payload: { name: string; email: string; remoteUrl: string }) =>
    ipcRenderer.invoke('git:setup', payload),
  onMenuAction: (callback: (action: string) => void) => {
    const listener = (_event: unknown, action: string) => callback(action);
    ipcRenderer.on('menu:action', listener);
    return () => {
      ipcRenderer.removeListener('menu:action', listener);
    };
  },
  onBeforeClose: (callback: () => void) => {
    const listener = () => callback();
    ipcRenderer.on('app:before-close', listener);
    return () => {
      ipcRenderer.removeListener('app:before-close', listener);
    };
  },
  closeReady: () => {
    ipcRenderer.send('app:close-ready');
  },
};

contextBridge.exposeInMainWorld('daily', api);
