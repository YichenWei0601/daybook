export type Lang = 'en' | 'zh';
export type ThemePref = 'light' | 'dark' | 'system';
/** Blog entry (`content/posts/`) or short timed thought (`content/thoughts/`). */
export type PostKind = 'post' | 'thought';
export type SidebarTab = 'entries' | 'thoughts';

export interface Prefs {
  lang: Lang;
  theme: ThemePref;
}

export interface SiteConfig {
  title: string;
  subtitle: string;
  description: string;
  author: string;
  footer: string;
  lang: string;
  repoUrl: string;
}

export interface PostMeta {
  kind: PostKind;
  slug: string;
  title: string;
  displayTitle: string;
  date: string;
  /** "HH:mm" clock time for thoughts; empty for blog entries. */
  time: string;
  tags: string[];
  mood: string;
  weather: string;
  location: string;
  draft: boolean;
  cover: string;
  extra: Record<string, unknown>;
  excerpt: string;
  wordCount: number;
  readingTime: number;
  mtimeMs: number;
  updatedAt: string;
  parseError: string | null;
}

export interface PostFull extends PostMeta {
  body: string;
}

export interface PostDraftMeta {
  kind: PostKind;
  title: string;
  date: string;
  time: string;
  tags: string[];
  mood: string;
  weather: string;
  location: string;
  draft: boolean;
  cover: string;
  extra: Record<string, unknown>;
}

export interface GitChange {
  path: string;
  status: string;
}

export interface GitState {
  isRepo: boolean;
  branch: string;
  remoteName: string;
  remoteUrl: string;
  upstream: string | null;
  hasIdentity: boolean;
  userName: string;
  userEmail: string;
  changes: GitChange[];
  changeCount: number;
  ahead: number;
  behind: number;
  hasCommits: boolean;
  lastCommit: { hash: string; subject: string; date: string } | null;
  pagesUrl: string | null;
  githubRepo: { owner: string; repo: string } | null;
}

export interface UploadResult {
  ok: boolean;
  code:
    | 'pushed'
    | 'clean'
    | 'no-remote'
    | 'no-identity'
    | 'commit-failed'
    | 'non-fast-forward'
    | 'pull-failed'
    | 'push-failed'
    | 'not-repo'
    | 'error';
  message: string;
  details?: string;
  committed?: boolean;
  pushed?: boolean;
  git?: GitState;
}

export interface SetupResult {
  ok: boolean;
  message: string;
  git?: GitState;
}

export interface AppState {
  repoRoot: string | null;
  repoName: string;
  config: SiteConfig;
  posts: PostMeta[];
  git: GitState;
  localUrl: string;
  version: string;
  platform: string;
}

export interface SavePostPayload {
  slug: string;
  meta: PostDraftMeta;
  body: string;
}

export interface SavePostResult {
  post: PostFull;
  savedAt: number;
}

export interface SaveConfigResult {
  config: SiteConfig;
}

export interface ChooseRepoResult {
  canceled?: boolean;
  error?: string;
  state?: AppState;
}

export type ViewMode = 'split' | 'write' | 'preview';

export interface DailyApi {
  initialPrefs: Prefs;
  setPrefs(patch: Partial<Prefs>): Promise<Prefs>;
  getState(): Promise<AppState>;
  chooseRepoRoot(): Promise<ChooseRepoResult>;
  openExternal(url: string): Promise<boolean>;
  revealRepo(): Promise<boolean>;
  createToday(): Promise<{ created: boolean; post: PostFull }>;
  createAnotherPost(): Promise<{ created: boolean; post: PostFull }>;
  createThought(): Promise<{ created: boolean; post: PostFull }>;
  readPost(slug: string): Promise<PostFull>;
  savePost(payload: SavePostPayload): Promise<SavePostResult>;
  deletePost(slug: string, kind?: PostKind): Promise<{ ok: boolean }>;
  saveSiteConfig(patch: Partial<SiteConfig>): Promise<SaveConfigResult>;
  pickImages(): Promise<string[]>;
  saveImageData(payload: { name: string; data: Uint8Array }): Promise<{ path: string }>;
  openLocal(slug?: string, kind?: PostKind): Promise<{ url: string }>;
  openOnline(): Promise<{ ok: boolean; url?: string }>;
  gitStatus(): Promise<GitState>;
  upload(options?: { pullRebase?: boolean }): Promise<UploadResult>;
  setupGit(payload: { name: string; email: string; remoteUrl: string }): Promise<SetupResult>;
  onMenuAction(callback: (action: string) => void): () => void;
  onBeforeClose(callback: () => void): () => void;
  closeReady(): void;
}
