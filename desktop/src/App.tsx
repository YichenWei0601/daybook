import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import {
  Bold,
  CalendarDays,
  Check,
  CheckCircle2,
  CircleAlert,
  CloudSun,
  CloudUpload,
  Code,
  Columns2,
  Eye,
  EyeOff,
  Globe,
  Heading2,
  Highlighter,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListChecks,
  ListOrdered,
  LoaderCircle,
  MapPin,
  Minus,
  MonitorPlay,
  PenLine,
  Quote,
  Smile,
  SquareCode,
  Strikethrough,
  Trash2,
} from 'lucide-react';
import { dayOfYear, daysInYear } from '@daily/core/dates';
import { textStats } from '@daily/core/markdown';
import type {
  AppState,
  GitState,
  PostDraftMeta,
  PostFull,
  PostMeta,
  SiteConfig,
  UploadResult,
  ViewMode,
} from '../shared/types';
import { MarkdownEditor, type FormatAction, type MarkdownEditorHandle } from './components/MarkdownEditor';
import { Modal } from './components/Modal';
import { SettingsModal } from './components/SettingsModal';
import { Sidebar } from './components/Sidebar';
import { TagInput } from './components/TagInput';
import {
  dateParts,
  displayTitle,
  draftMetaFromPost,
  filenameForImage,
  formatDate,
  formatSavedTime,
  friendlyError,
  metaFromPostFull,
  todayString,
} from './lib/format';
import { renderPreviewMarkdown, resolvePreviewImage } from './lib/preview';

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

interface LatestSnapshot {
  slug: string | null;
  meta: PostDraftMeta | null;
  body: string;
  dirty: boolean;
  version: number;
}

interface ToastState {
  id: number;
  message: string;
  tone: 'info' | 'success' | 'error';
  actionLabel?: string;
  onAction?: () => void;
}

const VIEW_MODES: { id: ViewMode; label: string; title: string; icon: ReactNode }[] = [
  { id: 'split', label: 'Split', title: 'Split view — write on the left, live preview on the right', icon: <Columns2 size={14} /> },
  { id: 'write', label: 'Write', title: 'Focus mode — Markdown editor only', icon: <PenLine size={14} /> },
  { id: 'preview', label: 'Preview', title: 'Preview — the rendered page only', icon: <Eye size={14} /> },
];

const TOOLBAR_GROUPS: { action: FormatAction; label: string; icon: ReactNode }[][] = [
  [{ action: 'h2', label: 'Heading', icon: <Heading2 size={15} /> }],
  [
    { action: 'bold', label: 'Bold (⌘B)', icon: <Bold size={14} /> },
    { action: 'italic', label: 'Italic (⌘I)', icon: <Italic size={14} /> },
    { action: 'strike', label: 'Strikethrough (⌘⇧X)', icon: <Strikethrough size={14} /> },
    { action: 'mark', label: 'Highlight ==text==', icon: <Highlighter size={14} /> },
  ],
  [
    { action: 'quote', label: 'Quote', icon: <Quote size={14} /> },
    { action: 'code', label: 'Inline code', icon: <Code size={14} /> },
    { action: 'codeblock', label: 'Code block', icon: <SquareCode size={14} /> },
  ],
  [{ action: 'link', label: 'Link (⌘K)', icon: <Link2 size={14} /> }],
  [
    { action: 'list', label: 'Bullet list', icon: <List size={15} /> },
    { action: 'ordered', label: 'Numbered list', icon: <ListOrdered size={15} /> },
    { action: 'task', label: 'Task list', icon: <ListChecks size={15} /> },
    { action: 'hr', label: 'Divider', icon: <Minus size={15} /> },
  ],
];

function comparePosts(a: PostMeta, b: PostMeta): number {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1;
  if (a.mtimeMs !== b.mtimeMs) return b.mtimeMs - a.mtimeMs;
  return a.slug < b.slug ? 1 : -1;
}

function uploadErrorHint(result: UploadResult | null): string {
  if (!result) return '';
  const text = `${result.details || ''} ${result.message}`;
  switch (result.code) {
    case 'non-fast-forward':
      return 'New commits were pushed from somewhere else. Pull and rebase them first, and Daybook will publish again automatically.';
    case 'pull-failed':
      return 'The automatic merge hit a conflict and was undone. Open a terminal in the journal folder, resolve it with git pull --rebase, then publish again.';
    case 'commit-failed':
      return 'Git could not create the commit. Check the name and email in Settings, or read the Git output below.';
    case 'push-failed':
      if (/authentication|permission denied|could not read username|could not read password|terminal prompts disabled|publickey|access denied|403|401/i.test(text)) {
        return 'GitHub authentication failed. With an HTTPS URL, make sure the macOS keychain holds your GitHub credentials. With an SSH URL, make sure your SSH key is added to your GitHub account.';
      }
      if (/could not resolve host|network|timed out|timeout|connection|unable to access|proxy/i.test(text)) {
        return 'This looks like a network problem. Check your connection or proxy settings and try again.';
      }
      return 'Read the Git output below, fix the cause, and try again.';
    default:
      return 'Read the details below, or try again in a moment.';
  }
}

export default function App() {
  const [appState, setAppState] = useState<AppState | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [welcomeError, setWelcomeError] = useState<string | null>(null);
  const [welcomeBusy, setWelcomeBusy] = useState(false);

  const [activeSlug, setActiveSlug] = useState<string | null>(null);
  const [meta, setMeta] = useState<PostDraftMeta | null>(null);
  const [body, setBody] = useState('');
  const [dirty, setDirty] = useState(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [editorNonce, setEditorNonce] = useState(0);

  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    try {
      const stored = localStorage.getItem('daily-view-mode');
      if (stored === 'split' || stored === 'write' || stored === 'preview') return stored;
    } catch {
      /* ignore */
    }
    return 'split';
  });
  const [search, setSearch] = useState('');

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsNotice, setSettingsNotice] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadDone, setUploadDone] = useState(false);
  const [uploadError, setUploadError] = useState<UploadResult | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const editorRef = useRef<MarkdownEditorHandle | null>(null);
  const previewScrollRef = useRef<HTMLDivElement | null>(null);
  const appStateRef = useRef<AppState | null>(null);
  appStateRef.current = appState;

  const latestRef = useRef<LatestSnapshot>({
    slug: null,
    meta: null,
    body: '',
    dirty: false,
    version: 0,
  });
  const editVersionRef = useRef(0);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savingPromiseRef = useRef<Promise<boolean> | null>(null);
  const saveNowRef = useRef<() => Promise<boolean>>(async () => true);
  const uploadInFlightRef = useRef(false);
  const loadRequestRef = useRef(0);
  const gitRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gitRefreshRef = useRef<() => Promise<void>>(async () => {});
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback(
    (
      message: string,
      options?: {
        tone?: 'info' | 'success' | 'error';
        actionLabel?: string;
        onAction?: () => void;
        duration?: number;
      }
    ) => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      setToast({
        id: Date.now(),
        message,
        tone: options?.tone || 'info',
        actionLabel: options?.actionLabel,
        onAction: options?.onAction,
      });
      toastTimerRef.current = setTimeout(
        () => setToast(null),
        options?.duration ?? (options?.actionLabel ? 5600 : 2800)
      );
    },
    []
  );

  const refreshGit = useCallback(async () => {
    try {
      const git = await window.daily.gitStatus();
      setAppState((prev) => (prev ? { ...prev, git } : prev));
    } catch {
      /* keep the previous state */
    }
  }, []);
  gitRefreshRef.current = refreshGit;

  const scheduleGitRefresh = useCallback(() => {
    if (gitRefreshTimerRef.current) clearTimeout(gitRefreshTimerRef.current);
    gitRefreshTimerRef.current = setTimeout(() => {
      gitRefreshTimerRef.current = null;
      void gitRefreshRef.current();
    }, 350);
  }, []);

  const scheduleAutosave = useCallback(() => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      void saveNowRef.current();
    }, 450);
  }, []);

  const updatePostsFromPost = useCallback((post: PostFull) => {
    const nextMeta = metaFromPostFull(post);
    setAppState((prev) => {
      if (!prev) return prev;
      const exists = prev.posts.some((item) => item.slug === post.slug);
      const posts = exists
        ? prev.posts.map((item) => (item.slug === post.slug ? nextMeta : item))
        : [nextMeta, ...prev.posts];
      posts.sort(comparePosts);
      return { ...prev, posts };
    });
  }, []);

  const saveNow = useCallback(async (): Promise<boolean> => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (savingPromiseRef.current) {
      try {
        await savingPromiseRef.current;
      } catch {
        /* previous attempt reports its own state */
      }
    }
    const current = latestRef.current;
    if (!current.slug || !current.meta || !current.dirty) return true;

    const { slug, meta: currentMeta, body: currentBody, version } = current;
    setSaveStatus('saving');
    setSaveError(null);
    const promise = (async (): Promise<boolean> => {
      try {
        const result = await window.daily.savePost({
          slug,
          meta: currentMeta,
          body: currentBody,
        });
        if (latestRef.current.slug === slug) {
          if (latestRef.current.version === version) {
            latestRef.current = { ...latestRef.current, dirty: false };
            setDirty(false);
            setSaveStatus('saved');
            setSavedAt(result.savedAt);
          }
          updatePostsFromPost(result.post);
        }
        scheduleGitRefresh();
        return true;
      } catch (error) {
        if (latestRef.current.slug === slug) {
          setSaveStatus('error');
          setSaveError(friendlyError(error));
        }
        return false;
      }
    })();

    savingPromiseRef.current = promise;
    let ok = false;
    try {
      ok = await promise;
    } finally {
      if (savingPromiseRef.current === promise) savingPromiseRef.current = null;
    }
    if (ok && latestRef.current.slug === slug && latestRef.current.dirty) {
      setSaveStatus('idle');
      scheduleAutosave();
    }
    return ok;
  }, [scheduleAutosave, scheduleGitRefresh, updatePostsFromPost]);
  saveNowRef.current = saveNow;

  const clearActive = useCallback(() => {
    editVersionRef.current += 1;
    latestRef.current = {
      slug: null,
      meta: null,
      body: '',
      dirty: false,
      version: editVersionRef.current,
    };
    setActiveSlug(null);
    setMeta(null);
    setBody('');
    setDirty(false);
    setSaveStatus('idle');
    setSavedAt(null);
    setSaveError(null);
  }, []);

  const loadPostBySlug = useCallback(
    async (slug: string): Promise<boolean> => {
      const requestId = (loadRequestRef.current += 1);
      try {
        const post = await window.daily.readPost(slug);
        if (requestId !== loadRequestRef.current) return false;
        const draft = draftMetaFromPost(post);
        editVersionRef.current += 1;
        latestRef.current = {
          slug: post.slug,
          meta: draft,
          body: post.body,
          dirty: false,
          version: editVersionRef.current,
        };
        setActiveSlug(post.slug);
        setMeta(draft);
        setBody(post.body);
        setEditorNonce((n) => n + 1);
        setDirty(false);
        setSaveStatus('saved');
        setSavedAt(post.mtimeMs);
        setSaveError(null);
        try {
          localStorage.setItem('daily-last-slug', post.slug);
        } catch {
          /* ignore */
        }
        updatePostsFromPost(post);
        return true;
      } catch (error) {
        if (requestId === loadRequestRef.current) {
          showToast(`Could not open entry: ${friendlyError(error)}`, { tone: 'error' });
        }
        return false;
      }
    },
    [showToast, updatePostsFromPost]
  );

  const initializeFromState = useCallback(
    async (state: AppState) => {
      setAppState(state);
      if (!state.repoRoot) {
        clearActive();
        return;
      }
      let lastSlug: string | null = null;
      try {
        lastSlug = localStorage.getItem('daily-last-slug');
      } catch {
        /* ignore */
      }
      const today = todayString();
      const exists = (slug: string | null): slug is string =>
        Boolean(slug) && state.posts.some((post) => post.slug === slug);
      let slug: string | null = null;
      if (exists(lastSlug)) slug = lastSlug;
      else if (exists(today)) slug = today;
      else if (state.posts.length) slug = state.posts[0].slug;

      if (slug) await loadPostBySlug(slug);
      else clearActive();
    },
    [clearActive, loadPostBySlug]
  );

  useEffect(() => {
    let cancelled = false;
    window.daily
      .getState()
      .then((state) => {
        if (!cancelled) void initializeFromState(state);
      })
      .catch((error) => {
        if (!cancelled) setBootError(friendlyError(error));
      });
    return () => {
      cancelled = true;
    };
  }, [initializeFromState]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      if (gitRefreshTimerRef.current) clearTimeout(gitRefreshTimerRef.current);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const updateMeta = useCallback(
    (patch: Partial<PostDraftMeta>) => {
      const current = latestRef.current;
      if (!current.slug || !current.meta) return;
      const next = { ...current.meta, ...patch };
      editVersionRef.current += 1;
      latestRef.current = {
        ...current,
        meta: next,
        dirty: true,
        version: editVersionRef.current,
      };
      setMeta(next);
      setDirty(true);
      setSaveStatus('idle');
      scheduleAutosave();
    },
    [scheduleAutosave]
  );

  const handleBodyChange = useCallback(
    (value: string) => {
      const current = latestRef.current;
      if (!current.slug) return;
      editVersionRef.current += 1;
      latestRef.current = {
        ...current,
        body: value,
        dirty: true,
        version: editVersionRef.current,
      };
      setBody(value);
      setDirty(true);
      setSaveStatus('idle');
      scheduleAutosave();
    },
    [scheduleAutosave]
  );

  const handleSelectPost = useCallback(
    async (slug: string) => {
      if (slug === latestRef.current.slug) return;
      const ok = await saveNowRef.current();
      if (!ok) {
        showToast('The current entry has not been saved yet. Fix the save problem first.', { tone: 'error' });
        return;
      }
      await loadPostBySlug(slug);
    },
    [loadPostBySlug, showToast]
  );

  const handleNewToday = useCallback(async () => {
    const ok = await saveNowRef.current();
    if (!ok) {
      showToast('The current entry has not been saved yet, so a new one cannot be created.', { tone: 'error' });
      return;
    }
    try {
      const result = await window.daily.createToday();
      if (latestRef.current.slug === result.post.slug) {
        editorRef.current?.focus();
        return;
      }
      updatePostsFromPost(result.post);
      await loadPostBySlug(result.post.slug);
      if (result.created) showToast('Today’s entry created');
      window.requestAnimationFrame(() => {
        const titleInput = document.getElementById('doc-title-input') as HTMLInputElement | null;
        if (titleInput && !result.post.title) titleInput.focus();
        else editorRef.current?.focus();
      });
    } catch (error) {
      showToast(`Could not create entry: ${friendlyError(error)}`, { tone: 'error' });
    }
  }, [loadPostBySlug, showToast, updatePostsFromPost]);

  const handleManualSave = useCallback(async () => {
    const ok = await saveNowRef.current();
    if (ok) showToast('Saved');
    else showToast('Save failed. Check that the journal folder is writable.', { tone: 'error' });
  }, [showToast]);

  const changeView = useCallback((mode: ViewMode) => {
    setViewMode(mode);
    try {
      localStorage.setItem('daily-view-mode', mode);
    } catch {
      /* ignore */
    }
  }, []);

  const openSettings = useCallback((notice?: string) => {
    setSettingsNotice(notice || null);
    setSettingsOpen(true);
  }, []);

  const handlePreviewClick = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      const target = event.target as HTMLElement;
      const copyButton = target.closest('[data-copy-code]') as HTMLElement | null;
      if (copyButton) {
        event.preventDefault();
        const code = copyButton.closest('.code-block')?.querySelector('code');
        if (!code) return;
        const text = code.textContent || '';
        const markCopied = () => {
          copyButton.textContent = 'Copied';
          copyButton.classList.add('is-copied');
          window.setTimeout(() => {
            copyButton.textContent = 'Copy';
            copyButton.classList.remove('is-copied');
          }, 1600);
        };
        if (navigator.clipboard?.writeText) {
          navigator.clipboard.writeText(text).then(markCopied).catch(() => {});
        }
        return;
      }
      const link = target.closest('a') as HTMLAnchorElement | null;
      if (!link) return;
      const href = link.getAttribute('href') || '';
      if (href.startsWith('#')) {
        event.preventDefault();
        const id = decodeURIComponent(href.slice(1));
        const container = previewScrollRef.current;
        const heading = container?.querySelector(`#${CSS.escape(id)}`) as HTMLElement | null;
        if (heading) heading.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      event.preventDefault();
      if (/^https?:\/\//i.test(href)) void window.daily.openExternal(href);
    },
    []
  );

  const handleImageFile = useCallback(
    async (file: File): Promise<string | null> => {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const result = await window.daily.saveImageData({
          name: filenameForImage(file),
          data: bytes,
        });
        return result.path;
      } catch (error) {
        showToast(`Could not save image: ${friendlyError(error)}`, { tone: 'error' });
        return null;
      }
    },
    [showToast]
  );

  const handlePickImages = useCallback(async () => {
    try {
      const paths = await window.daily.pickImages();
      if (paths.length) editorRef.current?.insertImages(paths);
    } catch (error) {
      showToast(`Could not insert image: ${friendlyError(error)}`, { tone: 'error' });
    }
  }, [showToast]);

  const handleOpenLocal = useCallback(async () => {
    const ok = await saveNowRef.current();
    if (!ok) {
      showToast('Save failed, so the local preview could not be opened.', { tone: 'error' });
      return;
    }
    try {
      await window.daily.openLocal(latestRef.current.slug || undefined);
    } catch (error) {
      showToast(friendlyError(error), { tone: 'error' });
    }
  }, [showToast]);

  const handleOpenOnline = useCallback(async () => {
    try {
      const result = await window.daily.openOnline();
      if (!result.ok) showToast('There is no live site yet. Connect a GitHub repository and publish first.');
    } catch (error) {
      showToast(friendlyError(error), { tone: 'error' });
    }
  }, [showToast]);

  const applyUploadResult = useCallback(
    (result: UploadResult) => {
      if (result.git) {
        const nextGit = result.git;
        setAppState((prev) => (prev ? { ...prev, git: nextGit } : prev));
      }
      if (result.ok) {
        if (result.code === 'clean') {
          showToast('Nothing new to publish');
          return;
        }
        setUploadDone(true);
        window.setTimeout(() => setUploadDone(false), 2600);
        const pagesUrl = result.git?.pagesUrl;
        showToast(
          'Published to GitHub — Pages is updating',
          pagesUrl
            ? {
                tone: 'success',
                actionLabel: 'Open live site',
                onAction: () => {
                  void window.daily.openOnline();
                },
              }
            : { tone: 'success' }
        );
        return;
      }
      if (result.code === 'no-remote' || result.code === 'no-identity') {
        openSettings(
          result.code === 'no-remote'
            ? 'Add your GitHub repository URL first, then you can publish in one click.'
            : 'Add the commit name and email, then you can publish.'
        );
        return;
      }
      setUploadError(result);
    },
    [openSettings, showToast]
  );

  const handleUpload = useCallback(
    async (options?: { pullRebase?: boolean }) => {
      if (uploadInFlightRef.current) return;
      setUploadError(null);
      const saved = await saveNowRef.current();
      if (!saved) {
        showToast('Save failed. Publishing cancelled.', { tone: 'error' });
        return;
      }
      uploadInFlightRef.current = true;
      setUploading(true);
      try {
        const git: GitState = await window.daily.gitStatus();
        setAppState((prev) => (prev ? { ...prev, git } : prev));
        if (!git.remoteUrl || !git.hasIdentity) {
          openSettings(
            !git.remoteUrl
              ? 'Add your GitHub repository URL first, then you can publish in one click.'
              : 'Add the commit name and email, then you can publish.'
          );
          return;
        }
        const result = await window.daily.upload(options);
        applyUploadResult(result);
      } catch (error) {
        setUploadError({
          ok: false,
          code: 'error',
          message: 'Something went wrong while publishing.',
          details: friendlyError(error),
        });
      } finally {
        uploadInFlightRef.current = false;
        setUploading(false);
      }
    },
    [applyUploadResult, openSettings, showToast]
  );

  const confirmDelete = useCallback(async () => {
    const slug = latestRef.current.slug;
    if (!slug || deleting) return;
    setDeleting(true);
    try {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      if (savingPromiseRef.current) {
        try {
          await savingPromiseRef.current;
        } catch {
          /* ignore */
        }
      }
      if (latestRef.current.slug === slug) {
        latestRef.current = { ...latestRef.current, dirty: false };
      }
      const order = appStateRef.current?.posts.map((post) => post.slug) || [];
      const index = order.indexOf(slug);
      const nextSlug = order[index + 1] || order[index - 1] || null;
      await window.daily.deletePost(slug);
      const nextState = await window.daily.getState();
      setAppState(nextState);
      if (nextSlug && nextState.posts.some((post) => post.slug === nextSlug)) {
        await loadPostBySlug(nextSlug);
      } else {
        clearActive();
      }
      setDeleteOpen(false);
      showToast('Moved to Trash. You can restore it from the Trash.');
    } catch (error) {
      showToast(`Could not delete: ${friendlyError(error)}`, { tone: 'error' });
    } finally {
      setDeleting(false);
    }
  }, [clearActive, deleting, loadPostBySlug, showToast]);

  const handleGitUpdated = useCallback((git: GitState) => {
    setAppState((prev) => (prev ? { ...prev, git } : prev));
  }, []);

  const handleConfigUpdated = useCallback((config: SiteConfig) => {
    setAppState((prev) => (prev ? { ...prev, config } : prev));
  }, []);

  const handleRepoChosen = useCallback(
    async (state: AppState) => {
      setSearch('');
      setUploadError(null);
      await initializeFromState(state);
    },
    [initializeFromState]
  );

  const handleWelcomeChoose = useCallback(async () => {
    if (welcomeBusy) return;
    setWelcomeBusy(true);
    setWelcomeError(null);
    try {
      const result = await window.daily.chooseRepoRoot();
      if (result.error) setWelcomeError(result.error);
      else if (result.state) await initializeFromState(result.state);
    } catch (error) {
      setWelcomeError(friendlyError(error));
    } finally {
      setWelcomeBusy(false);
    }
  }, [initializeFromState, welcomeBusy]);

  const actionsRef = useRef({
    newToday: handleNewToday,
    upload: () => handleUpload(),
    manualSave: handleManualSave,
    openLocal: handleOpenLocal,
    openSettings: () => openSettings(),
    changeView,
  });
  actionsRef.current = {
    newToday: handleNewToday,
    upload: () => handleUpload(),
    manualSave: handleManualSave,
    openLocal: handleOpenLocal,
    openSettings: () => openSettings(),
    changeView,
  };

  useEffect(() => {
    const unsubscribe = window.daily.onMenuAction((action) => {
      const actions = actionsRef.current;
      if (action === 'new-today') void actions.newToday();
      else if (action === 'save') void actions.manualSave();
      else if (action === 'upload') void actions.upload();
      else if (action === 'open-local') void actions.openLocal();
      else if (action === 'settings') actions.openSettings();
      else if (action === 'view-split') actions.changeView('split');
      else if (action === 'view-write') actions.changeView('write');
      else if (action === 'view-preview') actions.changeView('preview');
      else if (action === 'reveal') void window.daily.revealRepo();
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey)) return;
      const key = event.key.toLowerCase();
      if (key === 's') {
        event.preventDefault();
        void actionsRef.current.manualSave();
      } else if (key === 'n' && !event.shiftKey) {
        event.preventDefault();
        void actionsRef.current.newToday();
      } else if (key === 'u' && event.shiftKey) {
        event.preventDefault();
        void actionsRef.current.upload();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const flush = () => {
      if (latestRef.current.dirty) void saveNowRef.current();
    };
    const onVisibility = () => {
      if (document.hidden) flush();
    };
    window.addEventListener('blur', flush);
    document.addEventListener('visibilitychange', onVisibility);
    const unsubscribeClose = window.daily.onBeforeClose(() => {
      void Promise.resolve(saveNowRef.current())
        .catch(() => false)
        .finally(() => {
          try {
            window.daily.closeReady();
          } catch {
            /* ignore */
          }
        });
    });
    return () => {
      window.removeEventListener('blur', flush);
      document.removeEventListener('visibilitychange', onVisibility);
      unsubscribeClose();
    };
  }, []);

  const stats = useMemo(() => textStats(body), [body]);
  const previewHtml = useMemo(() => renderPreviewMarkdown(body), [body]);

  useEffect(() => {
    if (meta) {
      document.title = `${displayTitle(meta)}${dirty ? ' •' : ''} — Daybook`;
    } else {
      document.title = 'Daybook';
    }
  }, [meta, dirty]);

  /* ---------- Early screens ---------- */

  if (bootError) {
    return (
      <div className="boot-screen">
        <div className="boot-card">
          <p className="boot-wordmark">Daybook</p>
          <h1>Couldn’t open your daybook.</h1>
          <p>{bootError}</p>
          <button type="button" className="btn-primary" onClick={() => window.location.reload()}>
            Reload
          </button>
        </div>
      </div>
    );
  }

  if (!appState) {
    return (
      <div className="boot-screen">
        <div className="boot-loading">
          <span className="boot-wordmark">Daybook</span>
          <span className="boot-status">Opening your daybook…</span>
        </div>
      </div>
    );
  }

  if (!appState.repoRoot) {
    return (
      <div className="welcome-screen">
        <div className="welcome-inner">
          <p className="boot-wordmark welcome-wordmark">Daybook</p>
          <p className="welcome-kicker">A local-first Markdown daybook</p>
          <h1>Point Daybook at your journal folder.</h1>
          <p className="welcome-desc">
            Daybook reads and writes plain Markdown files on your Mac. Choose the root of your journal repository — the
            folder that contains <code>content</code> — to start writing, previewing, and publishing.
          </p>
          <pre className="welcome-code">
            <code>git clone https://github.com/&lt;your-username&gt;/daybook.git ~/Documents/daily</code>
          </pre>
          {welcomeError ? (
            <div className="welcome-error">
              <CircleAlert size={15} />
              <span>{welcomeError}</span>
            </div>
          ) : null}
          <button
            type="button"
            className="btn-primary welcome-cta"
            onClick={() => void handleWelcomeChoose()}
            disabled={welcomeBusy}
          >
            {welcomeBusy ? <LoaderCircle size={16} className="spin" /> : <PenLine size={16} />}
            Choose journal folder…
          </button>
          <p className="welcome-note">If the repository lives at ~/Documents/daily, Daybook opens it automatically next time.</p>
        </div>
      </div>
    );
  }

  const hasDoc = Boolean(activeSlug && meta);
  const parts = meta ? dateParts(meta.date) : null;
  const today = dateParts(todayString());
  const todayExists = appState.posts.some((post) => post.slug === todayString());
  const saveLabel =
    saveStatus === 'error'
      ? 'Save failed · Retry'
      : saveStatus === 'saving'
        ? 'Saving…'
        : dirty
          ? 'Editing…'
          : savedAt
            ? `Saved ${formatSavedTime(savedAt)}`
            : 'Saved';

  return (
    <div className="app-shell">
      <Sidebar
        config={appState.config}
        posts={appState.posts}
        git={appState.git}
        activeSlug={activeSlug}
        search={search}
        onSearchChange={setSearch}
        onSelect={(slug) => void handleSelectPost(slug)}
        onNewToday={() => void handleNewToday()}
        onOpenSettings={() => openSettings()}
      />

      <div className="workspace">
        {hasDoc && meta && parts ? (
          <>
            <header className="topbar">
              <div className="topbar-left">
                <span className="topbar-date">
                  <CalendarDays size={15} />
                  <span>
                    {parts.weekday} · {formatDate(meta.date)}
                  </span>
                </span>
                <button
                  type="button"
                  className={`save-state is-${saveStatus}${dirty ? ' is-dirty' : ''}`}
                  onClick={() => void handleManualSave()}
                  title={saveError || 'Click to save now (⌘S)'}
                >
                  {saveStatus === 'saving' ? (
                    <LoaderCircle size={13} className="spin" />
                  ) : saveStatus === 'error' ? (
                    <CircleAlert size={13} />
                  ) : (
                    <Check size={13} />
                  )}
                  <span>{saveLabel}</span>
                </button>
              </div>

              <div className="topbar-right">
                <div className="view-switch" role="group" aria-label="View mode">
                  {VIEW_MODES.map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      className={viewMode === mode.id ? 'is-active' : ''}
                      onClick={() => changeView(mode.id)}
                      title={mode.title}
                      aria-pressed={viewMode === mode.id}
                    >
                      {mode.icon}
                      <span>{mode.label}</span>
                    </button>
                  ))}
                </div>
                <span className="topbar-sep" aria-hidden="true" />
                {appState.git.pagesUrl ? (
                  <button
                    type="button"
                    className="topbar-ghost icon-only"
                    onClick={() => void handleOpenOnline()}
                    title={`Open live site: ${appState.git.pagesUrl}`}
                    aria-label="Open live site"
                  >
                    <Globe size={16} />
                  </button>
                ) : null}
                <button
                  type="button"
                  className="topbar-ghost"
                  onClick={() => void handleOpenLocal()}
                  title="Open the local site in your browser (⌘⇧P)"
                >
                  <MonitorPlay size={16} />
                  <span>Local preview</span>
                </button>
                <button
                  type="button"
                  className={`upload-btn${uploading ? ' is-busy' : ''}${uploadDone ? ' is-done' : ''}`}
                  onClick={() => void handleUpload()}
                  disabled={uploading}
                  title="Commit and push to GitHub (⌘⇧U)"
                >
                  {uploading ? (
                    <LoaderCircle size={16} className="spin" />
                  ) : uploadDone ? (
                    <Check size={17} />
                  ) : (
                    <CloudUpload size={16} />
                  )}
                  <span>{uploading ? 'Publishing…' : uploadDone ? 'Published' : 'Publish'}</span>
                </button>
              </div>
            </header>

            <section className="doc-head" aria-label="Entry details">
              <input
                id="doc-title-input"
                className="doc-title-input"
                value={meta.title}
                onChange={(event) => updateMeta({ title: event.target.value })}
                placeholder="Title…"
                spellCheck={false}
                aria-label="Entry title"
              />
              <div className="doc-meta-row">
                <div className="doc-meta-fields">
                  <label className="meta-field meta-weather" title="Weather">
                    <CloudSun size={15} />
                    <input
                      type="text"
                      value={meta.weather}
                      onChange={(event) => updateMeta({ weather: event.target.value })}
                      placeholder="Weather"
                      aria-label="Weather"
                    />
                  </label>
                  <label className="meta-field meta-mood" title="Mood">
                    <Smile size={15} />
                    <input
                      type="text"
                      value={meta.mood}
                      onChange={(event) => updateMeta({ mood: event.target.value })}
                      placeholder="Mood"
                      aria-label="Mood"
                    />
                  </label>
                  <label className="meta-field meta-location" title="Place">
                    <MapPin size={15} />
                    <input
                      type="text"
                      value={meta.location}
                      onChange={(event) => updateMeta({ location: event.target.value })}
                      placeholder="Place"
                      aria-label="Place"
                    />
                  </label>
                  <span className="meta-divider" aria-hidden="true" />
                  <TagInput tags={meta.tags} onChange={(tags) => updateMeta({ tags })} />
                </div>
                <div className="doc-meta-actions">
                  <button
                    type="button"
                    className={`draft-toggle${meta.draft ? ' is-draft' : ''}`}
                    onClick={() => updateMeta({ draft: !meta.draft })}
                    title={
                      meta.draft
                        ? 'Draft — not published to the public site. Click to make it public.'
                        : 'Public — appears on the site when published. Click to save as a draft.'
                    }
                    aria-pressed={meta.draft}
                  >
                    {meta.draft ? <EyeOff size={14} /> : <Globe size={14} />}
                    <span>{meta.draft ? 'Draft' : 'Public'}</span>
                  </button>
                  <button
                    type="button"
                    className="icon-btn doc-delete-btn"
                    onClick={() => setDeleteOpen(true)}
                    title="Move to Trash"
                    aria-label="Delete entry"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            </section>

            <div className={`editor-grid mode-${viewMode}`}>
              {viewMode !== 'preview' ? (
                <section className="pane pane-editor" aria-label="Markdown editor">
                  <div className="pane-bar">
                    <div className="format-toolbar" role="toolbar" aria-label="Formatting">
                      {TOOLBAR_GROUPS.map((group, groupIndex) => (
                        <div className="toolbar-group" key={groupIndex}>
                          {group.map((item) => (
                            <button
                              key={item.action}
                              type="button"
                              className="toolbar-btn"
                              onClick={() => editorRef.current?.format(item.action)}
                              title={item.label}
                              aria-label={item.label}
                            >
                              {item.icon}
                            </button>
                          ))}
                          {groupIndex === 3 ? (
                            <button
                              type="button"
                              className="toolbar-btn"
                              onClick={() => void handlePickImages()}
                              title="Insert image"
                              aria-label="Insert image"
                            >
                              <ImagePlus size={16} />
                            </button>
                          ) : null}
                        </div>
                      ))}
                    </div>
                    <span className="pane-label">Markdown</span>
                  </div>
                  <div className="editor-area">
                    <MarkdownEditor
                      key={`${activeSlug}:${editorNonce}`}
                      ref={editorRef}
                      initialDoc={body}
                      onChange={handleBodyChange}
                      onImageFile={handleImageFile}
                    />
                  </div>
                  <div className="pane-foot">
                    <span>{stats.wordCount} words</span>
                    <span>{stats.readingTime} min</span>
                    <span className="pane-foot-hint">Paste or drop an image to insert it</span>
                  </div>
                </section>
              ) : null}

              {viewMode !== 'write' ? (
                <section className="pane pane-preview" aria-label="Live preview">
                  <div className="pane-bar">
                    <span className="pane-label">Preview</span>
                    <span className="pane-preview-note">
                      {meta.draft ? 'Drafts stay off the public site' : 'Same typography as the website'}
                    </span>
                  </div>
                  <div className="preview-scroll" ref={previewScrollRef}>
                    <article className="preview-inner">
                      {meta.draft ? (
                        <div className="pv-draft">
                          <EyeOff size={13} />
                          Draft · Not shown on the public site
                        </div>
                      ) : null}
                      <header className="pv-head">
                        <div className="pv-stamp">
                          <span className="pv-stamp-day">{parts.dayPadded}</span>
                          <span className="pv-stamp-meta">
                            {parts.monthShort} {parts.year}
                            <br />
                            {parts.weekday}
                          </span>
                        </div>
                        <h1 className="pv-title">{displayTitle(meta)}</h1>
                        <div className="pv-meta">
                          <span>{formatDate(meta.date)}</span>
                          {meta.weather ? <span>{meta.weather}</span> : null}
                          {meta.mood ? <span>{meta.mood}</span> : null}
                          {meta.location ? <span>{meta.location}</span> : null}
                          <span>{stats.readingTime} min read</span>
                          <span>{stats.wordCount} words</span>
                        </div>
                        {meta.tags.length ? (
                          <div className="pv-tags">
                            {meta.tags.map((tag) => (
                              <span key={tag} className="pv-tag">
                                #{tag}
                              </span>
                            ))}
                          </div>
                        ) : null}
                      </header>
                      {meta.cover ? (
                        <img
                          className="pv-cover"
                          src={resolvePreviewImage(meta.cover)}
                          alt=""
                        />
                      ) : null}
                      {body.trim() ? (
                        <div
                          className="prose"
                          onClick={handlePreviewClick}
                          dangerouslySetInnerHTML={{ __html: previewHtml }}
                        />
                      ) : (
                        <div className="pv-empty">Write the first line on the left, and the rendered page appears here.</div>
                      )}
                    </article>
                  </div>
                </section>
              ) : null}
            </div>
          </>
        ) : (
          <div className="empty-workspace">
            {today ? (
              <div className="empty-date-card" aria-hidden="true">
                <div className="empty-day">{today.dayPadded}</div>
                <div className="empty-date-foot">
                  <span>{today.weekday}</span>
                  <span>
                    {today.monthShort} {today.year}
                  </span>
                </div>
              </div>
            ) : null}
            <div className="empty-copy">
              <p className="hero-kicker">
                {today?.weekday}, {formatDate(todayString())} · Day {dayOfYear(todayString())} of{' '}
                {daysInYear(today?.year || new Date().getFullYear())}
              </p>
              <h1>What’s worth remembering today?</h1>
              <p>
                {appState.posts.length === 0
                  ? 'No entries yet. Write the first one — it saves automatically as a Markdown file under content/posts.'
                  : 'Pick an entry on the left to keep writing, or open today’s.'}
              </p>
              <button
                type="button"
                className="new-entry-btn empty-cta"
                onClick={() => void handleNewToday()}
              >
                <PenLine size={16} />
                <span>{todayExists ? "Open today's entry" : "Write today's entry"}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      <SettingsModal
        open={settingsOpen}
        onClose={() => {
          setSettingsOpen(false);
          setSettingsNotice(null);
        }}
        config={appState.config}
        git={appState.git}
        repoRoot={appState.repoRoot}
        repoName={appState.repoName}
        notice={settingsNotice}
        onGitUpdated={handleGitUpdated}
        onConfigUpdated={handleConfigUpdated}
        onRepoChosen={(state) => void handleRepoChosen(state)}
        onToast={(message) => showToast(message, { tone: 'success' })}
      />

      <Modal
        open={deleteOpen}
        onClose={() => {
          if (!deleting) setDeleteOpen(false);
        }}
        title="Move to Trash?"
        size="sm"
        closable={!deleting}
      >
        <p className="confirm-text">
          “{meta ? displayTitle(meta) : ''}” will be removed from your entry list. The Markdown file is moved to the
          system Trash and can still be restored from there.
        </p>
        <div className="modal-actions">
          <button
            type="button"
            className="btn-ghost"
            onClick={() => setDeleteOpen(false)}
            disabled={deleting}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn-danger"
            onClick={() => void confirmDelete()}
            disabled={deleting}
          >
            {deleting ? <LoaderCircle size={15} className="spin" /> : <Trash2 size={15} />}
            Move to Trash
          </button>
        </div>
      </Modal>

      <Modal
        open={Boolean(uploadError)}
        onClose={() => setUploadError(null)}
        title="Publishing didn’t finish"
        subtitle={uploadError?.message}
        size="md"
      >
        <div className="upload-error-hint">
          <CircleAlert size={17} />
          <span>{uploadErrorHint(uploadError)}</span>
        </div>
        {uploadError?.details ? (
          <pre className="error-details">{uploadError.details}</pre>
        ) : null}
        <div className="modal-actions">
          <button type="button" className="btn-ghost" onClick={() => setUploadError(null)}>
            Close
          </button>
          {uploadError?.code === 'non-fast-forward' ? (
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                setUploadError(null);
                void handleUpload({ pullRebase: true });
              }}
            >
              Pull and publish again
            </button>
          ) : (
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                setUploadError(null);
                void handleUpload();
              }}
            >
              Try again
            </button>
          )}
        </div>
      </Modal>

      {toast ? (
        <div className={`toast tone-${toast.tone}`} role="status" key={toast.id}>
          {toast.tone === 'success' ? (
            <CheckCircle2 size={16} />
          ) : toast.tone === 'error' ? (
            <CircleAlert size={16} />
          ) : null}
          <span>{toast.message}</span>
          {toast.actionLabel ? (
            <button
              type="button"
              onClick={() => {
                toast.onAction?.();
                setToast(null);
              }}
            >
              {toast.actionLabel}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

