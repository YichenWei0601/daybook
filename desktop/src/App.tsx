import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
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
  PanelLeftClose,
  PanelLeftOpen,
  PenLine,
  Quote,
  Smile,
  SquareCode,
  Strikethrough,
  Trash2,
  Zap,
} from 'lucide-react';
import { dayOfYear, daysInYear } from '@daily/core/dates';
import { textStats } from '@daily/core/markdown';
import type {
  AppState,
  GitState,
  PostDraftMeta,
  PostFull,
  PostMeta,
  SidebarTab,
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
  formatMonthYearShort,
  formatSavedTime,
  friendlyError,
  metaFromPostFull,
  todayString,
} from './lib/format';
import { renderPreviewMarkdown, resolvePreviewImage } from './lib/preview';
import { usePrefs } from './lib/prefs';

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';
type Translate = (key: string, vars?: Record<string, string | number>) => string;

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

const VIEW_MODE_ICONS: Record<ViewMode, ReactNode> = {
  split: <Columns2 size={14} />,
  write: <PenLine size={14} />,
  preview: <Eye size={14} />,
};

// Split view: the editor share of the usable width (the divider column is fixed).
const SPLIT_MIN = 0.25;
const SPLIT_MAX = 0.75;
const SPLIT_HANDLE_WIDTH = 11;
const SPLIT_STEP = 0.02;
const SPLIT_KEY = 'daily-split-ratio';

function clampSplitRatio(value: number): number {
  return Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, value));
}

function initialSplitRatio(): number {
  try {
    const stored = parseFloat(localStorage.getItem(SPLIT_KEY) || '');
    if (Number.isFinite(stored)) return clampSplitRatio(stored);
  } catch {
    /* ignore */
  }
  return 0.5;
}

function viewModes(t: Translate): { id: ViewMode; label: string; title: string; icon: ReactNode }[] {
  return [
    { id: 'split', label: t('view.split'), title: t('view.splitTitle'), icon: VIEW_MODE_ICONS.split },
    { id: 'write', label: t('view.write'), title: t('view.writeTitle'), icon: VIEW_MODE_ICONS.write },
    { id: 'preview', label: t('view.preview'), title: t('view.previewTitle'), icon: VIEW_MODE_ICONS.preview },
  ];
}

function toolbarGroups(t: Translate): { action: FormatAction; label: string; icon: ReactNode }[][] {
  return [
    [{ action: 'h2', label: t('toolbar.heading'), icon: <Heading2 size={15} /> }],
    [
      { action: 'bold', label: t('toolbar.bold'), icon: <Bold size={14} /> },
      { action: 'italic', label: t('toolbar.italic'), icon: <Italic size={14} /> },
      { action: 'strike', label: t('toolbar.strike'), icon: <Strikethrough size={14} /> },
      { action: 'mark', label: t('toolbar.mark'), icon: <Highlighter size={14} /> },
    ],
    [
      { action: 'quote', label: t('toolbar.quote'), icon: <Quote size={14} /> },
      { action: 'code', label: t('toolbar.code'), icon: <Code size={14} /> },
      { action: 'codeblock', label: t('toolbar.codeblock'), icon: <SquareCode size={14} /> },
    ],
    [{ action: 'link', label: t('toolbar.link'), icon: <Link2 size={14} /> }],
    [
      { action: 'list', label: t('toolbar.list'), icon: <List size={15} /> },
      { action: 'ordered', label: t('toolbar.ordered'), icon: <ListOrdered size={15} /> },
      { action: 'task', label: t('toolbar.task'), icon: <ListChecks size={15} /> },
      { action: 'hr', label: t('toolbar.hr'), icon: <Minus size={15} /> },
    ],
  ];
}

function comparePosts(a: PostMeta, b: PostMeta): number {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1;
  const at = a.time || '';
  const bt = b.time || '';
  if (at !== bt) return at < bt ? 1 : -1;
  if (a.mtimeMs !== b.mtimeMs) return b.mtimeMs - a.mtimeMs;
  return a.slug < b.slug ? 1 : -1;
}

function uploadErrorHint(result: UploadResult | null, t: Translate): string {
  if (!result) return '';
  const text = `${result.details || ''} ${result.message}`;
  switch (result.code) {
    case 'non-fast-forward':
      return t('uploadHint.nonFastForward');
    case 'pull-failed':
      return t('uploadHint.pullFailed');
    case 'commit-failed':
      return t('uploadHint.commitFailed');
    case 'push-failed':
      if (/authentication|permission denied|could not read username|could not read password|terminal prompts disabled|publickey|access denied|403|401/i.test(text)) {
        return t('uploadHint.pushAuth');
      }
      if (/could not resolve host|network|timed out|timeout|connection|unable to access|proxy/i.test(text)) {
        return t('uploadHint.pushNetwork');
      }
      return t('uploadHint.pushOther');
    default:
      return t('uploadHint.fallback');
  }
}

export default function App() {
  const { lang, t, tp } = usePrefs();
  const viewModesList = viewModes(t);
  const toolbarGroupList = toolbarGroups(t);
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
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>(() => {
    try {
      return localStorage.getItem('daily-sidebar-tab') === 'thoughts' ? 'thoughts' : 'entries';
    } catch {
      return 'entries';
    }
  });
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('daily-sidebar-collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [splitRatio, setSplitRatio] = useState<number>(initialSplitRatio);
  const [resizing, setResizing] = useState(false);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsNotice, setSettingsNotice] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadDone, setUploadDone] = useState(false);
  const [uploadError, setUploadError] = useState<UploadResult | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const editorRef = useRef<MarkdownEditorHandle | null>(null);
  // After a new entry or thought loads, focus lands once the fresh editor has mounted.
  const pendingFocusRef = useRef<{ slug: string; target: 'title' | 'editor' } | null>(null);
  const previewScrollRef = useRef<HTMLDivElement | null>(null);
  const splitGridRef = useRef<HTMLDivElement | null>(null);
  const splitDragRef = useRef<{ startX: number; startRatio: number; usable: number; pointerId: number } | null>(null);
  // A preview double-click that needs the editor pane back before it can jump.
  const pendingRevealRef = useRef<{ line: number; endLine: number } | null>(null);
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
        setSidebarTab(post.kind === 'thought' ? 'thoughts' : 'entries');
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
          showToast(t('toast.openFailed', { error: friendlyError(error) }), { tone: 'error' });
        }
        return false;
      }
    },
    [showToast, t, updatePostsFromPost]
  );

  // Focus after a newly created entry/thought has rendered. The editor mounts in a
  // child effect, which runs before this parent effect, so the fresh view is ready.
  useEffect(() => {
    const pending = pendingFocusRef.current;
    if (!pending || !activeSlug || pending.slug !== activeSlug) return;
    pendingFocusRef.current = null;
    if (pending.target === 'title') {
      const titleInput = document.getElementById('doc-title-input') as HTMLInputElement | null;
      if (titleInput) {
        titleInput.focus();
        return;
      }
    }
    editorRef.current?.focus();
  }, [activeSlug, editorNonce]);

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

  // Boot once with the freshly loaded state. The callback identity changes whenever
  // the UI language changes, so read it through a ref instead of re-initializing.
  const initializeRef = useRef(initializeFromState);
  initializeRef.current = initializeFromState;
  useEffect(() => {
    let cancelled = false;
    window.daily
      .getState()
      .then((state) => {
        if (!cancelled) void initializeRef.current(state);
      })
      .catch((error) => {
        if (!cancelled) setBootError(friendlyError(error));
      });
    return () => {
      cancelled = true;
    };
  }, []);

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
        showToast(t('toast.unsavedFirst'), { tone: 'error' });
        return;
      }
      await loadPostBySlug(slug);
    },
    [loadPostBySlug, showToast, t]
  );

  const handleNewToday = useCallback(async () => {
    const ok = await saveNowRef.current();
    if (!ok) {
      showToast(t('toast.unsavedNew'), { tone: 'error' });
      return;
    }
    try {
      const result = await window.daily.createToday();
      if (latestRef.current.slug === result.post.slug) {
        editorRef.current?.focus();
        return;
      }
      updatePostsFromPost(result.post);
      pendingFocusRef.current = { slug: result.post.slug, target: result.post.title ? 'editor' : 'title' };
      await loadPostBySlug(result.post.slug);
      if (result.created) showToast(t('toast.todayCreated'));
    } catch (error) {
      showToast(t('toast.createFailed', { error: friendlyError(error) }), { tone: 'error' });
    }
  }, [loadPostBySlug, showToast, t, updatePostsFromPost]);

  const handleManualSave = useCallback(async () => {
    const ok = await saveNowRef.current();
    if (ok) showToast(t('toast.saved'));
    else showToast(t('toast.saveFailed'), { tone: 'error' });
  }, [showToast, t]);

  const handleNewAnother = useCallback(async () => {
    const ok = await saveNowRef.current();
    if (!ok) {
      showToast(t('toast.unsavedNew'), { tone: 'error' });
      return;
    }
    try {
      const result = await window.daily.createAnotherPost();
      updatePostsFromPost(result.post);
      pendingFocusRef.current = { slug: result.post.slug, target: 'title' };
      await loadPostBySlug(result.post.slug);
      if (result.created) showToast(t('toast.anotherCreated'));
    } catch (error) {
      showToast(t('toast.createFailed', { error: friendlyError(error) }), { tone: 'error' });
    }
  }, [loadPostBySlug, showToast, t, updatePostsFromPost]);

  const handleNewThought = useCallback(async () => {
    const ok = await saveNowRef.current();
    if (!ok) {
      showToast(t('toast.unsavedNew'), { tone: 'error' });
      return;
    }
    try {
      const result = await window.daily.createThought();
      updatePostsFromPost(result.post);
      pendingFocusRef.current = { slug: result.post.slug, target: 'editor' };
      await loadPostBySlug(result.post.slug);
      if (result.created) showToast(t('toast.thoughtCreated'));
    } catch (error) {
      showToast(t('toast.createFailed', { error: friendlyError(error) }), { tone: 'error' });
    }
  }, [loadPostBySlug, showToast, t, updatePostsFromPost]);

  const changeView = useCallback((mode: ViewMode) => {
    setViewMode(mode);
    try {
      localStorage.setItem('daily-view-mode', mode);
    } catch {
      /* ignore */
    }
  }, []);

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((value) => !value);
  }, []);

  // Remember whether the navigation sidebar is hidden, across restarts.
  useEffect(() => {
    try {
      localStorage.setItem('daily-sidebar-collapsed', sidebarCollapsed ? '1' : '0');
    } catch {
      /* ignore */
    }
  }, [sidebarCollapsed]);

  // Remember which list (entries or thoughts) the sidebar was showing.
  useEffect(() => {
    try {
      localStorage.setItem('daily-sidebar-tab', sidebarTab);
    } catch {
      /* ignore */
    }
  }, [sidebarTab]);

  // Persist the split ratio once a drag has settled.
  useEffect(() => {
    if (resizing) return;
    try {
      localStorage.setItem(SPLIT_KEY, splitRatio.toFixed(4));
    } catch {
      /* ignore */
    }
  }, [splitRatio, resizing]);

  // Drag the divider between editor and preview. Listening on the window keeps
  // the drag alive when the pointer leaves the narrow handle column.
  useEffect(() => {
    if (!resizing) return undefined;
    document.body.classList.add('is-resizing');
    const onMove = (event: PointerEvent) => {
      const drag = splitDragRef.current;
      if (!drag || event.pointerId !== drag.pointerId) return;
      const next = drag.startRatio + (event.clientX - drag.startX) / drag.usable;
      setSplitRatio(clampSplitRatio(next));
    };
    const stop = (event?: PointerEvent) => {
      const drag = splitDragRef.current;
      if (drag && event && event.pointerId !== drag.pointerId) return;
      splitDragRef.current = null;
      setResizing(false);
    };
    const onBlur = () => stop();
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    window.addEventListener('blur', onBlur);
    return () => {
      document.body.classList.remove('is-resizing');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
      window.removeEventListener('blur', onBlur);
      splitDragRef.current = null;
    };
  }, [resizing]);

  const handleSplitPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      const grid = splitGridRef.current;
      if (!grid) return;
      event.preventDefault();
      const rect = grid.getBoundingClientRect();
      splitDragRef.current = {
        startX: event.clientX,
        startRatio: splitRatio,
        usable: Math.max(1, rect.width - SPLIT_HANDLE_WIDTH),
        pointerId: event.pointerId,
      };
      setResizing(true);
    },
    [splitRatio]
  );

  const handleSplitReset = useCallback(() => setSplitRatio(0.5), []);

  const handleSplitKeyDown = useCallback((event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 0.1 : SPLIT_STEP;
    switch (event.key) {
      case 'ArrowLeft':
        event.preventDefault();
        setSplitRatio((value) => clampSplitRatio(value - step));
        break;
      case 'ArrowRight':
        event.preventDefault();
        setSplitRatio((value) => clampSplitRatio(value + step));
        break;
      case 'Home':
        event.preventDefault();
        setSplitRatio(SPLIT_MIN);
        break;
      case 'End':
        event.preventDefault();
        setSplitRatio(SPLIT_MAX);
        break;
      case 'Enter':
        event.preventDefault();
        setSplitRatio(0.5);
        break;
      default:
        break;
    }
  }, []);

  // A preview double-click while the editor was hidden (Preview view) asks for
  // the editor back; jump once the editor pane has mounted.
  useEffect(() => {
    const pending = pendingRevealRef.current;
    if (!pending || viewMode === 'preview') return undefined;
    pendingRevealRef.current = null;
    const frame = requestAnimationFrame(() => editorRef.current?.revealLine(pending.line, pending.endLine));
    return () => cancelAnimationFrame(frame);
  }, [viewMode]);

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
          copyButton.textContent = t('code.copied');
          copyButton.classList.add('is-copied');
          window.setTimeout(() => {
            copyButton.textContent = t('code.copy');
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
    [t]
  );

  // Double-clicking a block in the preview moves the editor to the matching source lines.
  const handlePreviewDoubleClick = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      const target = event.target as HTMLElement;
      if (target.closest('a, button, input, summary, [data-copy-code]')) return;
      const root = event.currentTarget;
      let block = target.closest('[data-source-line]') as HTMLElement | null;
      if (block && !root.contains(block)) block = null;
      if (!block) {
        // Double-clicks in the gaps between blocks snap to the last block above the pointer.
        const blocks = Array.from(root.querySelectorAll<HTMLElement>('[data-source-line]'));
        block = blocks.filter((element) => element.getBoundingClientRect().top <= event.clientY).pop() || null;
      }
      if (!block) return;
      const line = Number(block.dataset.sourceLine);
      if (!Number.isFinite(line) || line < 1) return;
      const endLine = Number(block.dataset.sourceEndLine) || line;
      if (viewMode === 'preview') {
        pendingRevealRef.current = { line, endLine };
        changeView('split');
        return;
      }
      editorRef.current?.revealLine(line, endLine);
    },
    [changeView, viewMode]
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
        showToast(t('toast.imageSaveFailed', { error: friendlyError(error) }), { tone: 'error' });
        return null;
      }
    },
    [showToast, t]
  );

  const handlePickImages = useCallback(async () => {
    try {
      const paths = await window.daily.pickImages();
      if (paths.length) editorRef.current?.insertImages(paths);
    } catch (error) {
      showToast(t('toast.imageInsertFailed', { error: friendlyError(error) }), { tone: 'error' });
    }
  }, [showToast, t]);

  const handleOpenLocal = useCallback(async () => {
    const ok = await saveNowRef.current();
    if (!ok) {
      showToast(t('toast.previewSaveFailed'), { tone: 'error' });
      return;
    }
    try {
      await window.daily.openLocal(latestRef.current.slug || undefined, latestRef.current.meta?.kind || undefined);
    } catch (error) {
      showToast(friendlyError(error), { tone: 'error' });
    }
  }, [showToast, t]);

  const handleOpenOnline = useCallback(async () => {
    try {
      const result = await window.daily.openOnline();
      if (!result.ok) showToast(t('toast.noLiveSite'));
    } catch (error) {
      showToast(friendlyError(error), { tone: 'error' });
    }
  }, [showToast, t]);

  const applyUploadResult = useCallback(
    (result: UploadResult) => {
      if (result.git) {
        const nextGit = result.git;
        setAppState((prev) => (prev ? { ...prev, git: nextGit } : prev));
      }
      if (result.ok) {
        if (result.code === 'clean') {
          showToast(t('toast.nothingToPublish'));
          return;
        }
        setUploadDone(true);
        window.setTimeout(() => setUploadDone(false), 2600);
        const pagesUrl = result.git?.pagesUrl;
        showToast(
          t('toast.published'),
          pagesUrl
            ? {
                tone: 'success',
                actionLabel: t('toast.openLiveSite'),
                onAction: () => {
                  void window.daily.openOnline();
                },
              }
            : { tone: 'success' }
        );
        return;
      }
      if (result.code === 'no-remote' || result.code === 'no-identity') {
        openSettings(result.code === 'no-remote' ? t('toast.noticeNoRemote') : t('toast.noticeNoIdentity'));
        return;
      }
      setUploadError(result);
    },
    [openSettings, showToast, t]
  );

  const handleUpload = useCallback(
    async (options?: { pullRebase?: boolean }) => {
      if (uploadInFlightRef.current) return;
      setUploadError(null);
      const saved = await saveNowRef.current();
      if (!saved) {
        showToast(t('toast.publishCancelled'), { tone: 'error' });
        return;
      }
      uploadInFlightRef.current = true;
      setUploading(true);
      try {
        const git: GitState = await window.daily.gitStatus();
        setAppState((prev) => (prev ? { ...prev, git } : prev));
        if (!git.remoteUrl || !git.hasIdentity) {
          openSettings(!git.remoteUrl ? t('toast.noticeNoRemote') : t('toast.noticeNoIdentity'));
          return;
        }
        const result = await window.daily.upload(options);
        applyUploadResult(result);
      } catch (error) {
        setUploadError({
          ok: false,
          code: 'error',
          message: t('toast.publishError'),
          details: friendlyError(error),
        });
      } finally {
        uploadInFlightRef.current = false;
        setUploading(false);
      }
    },
    [applyUploadResult, openSettings, showToast, t]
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
      const kind = latestRef.current.meta?.kind === 'thought' ? 'thought' : 'post';
      const order =
        appStateRef.current?.posts
          .filter((post) => (post.kind === 'thought' ? 'thought' : 'post') === kind)
          .map((post) => post.slug) || [];
      const index = order.indexOf(slug);
      const nextSlug = order[index + 1] || order[index - 1] || null;
      await window.daily.deletePost(slug, kind);
      const nextState = await window.daily.getState();
      setAppState(nextState);
      if (nextSlug && nextState.posts.some((post) => post.slug === nextSlug)) {
        await loadPostBySlug(nextSlug);
      } else {
        clearActive();
      }
      setDeleteOpen(false);
      showToast(t('toast.movedToTrash'));
    } catch (error) {
      showToast(t('toast.deleteFailed', { error: friendlyError(error) }), { tone: 'error' });
    } finally {
      setDeleting(false);
    }
  }, [clearActive, deleting, loadPostBySlug, showToast, t]);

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
    newThought: handleNewThought,
    upload: () => handleUpload(),
    manualSave: handleManualSave,
    openLocal: handleOpenLocal,
    openSettings: () => openSettings(),
    changeView,
    toggleSidebar,
  });
  actionsRef.current = {
    newToday: handleNewToday,
    newThought: handleNewThought,
    upload: () => handleUpload(),
    manualSave: handleManualSave,
    openLocal: handleOpenLocal,
    openSettings: () => openSettings(),
    changeView,
    toggleSidebar,
  };

  useEffect(() => {
    const unsubscribe = window.daily.onMenuAction((action) => {
      const actions = actionsRef.current;
      if (action === 'new-today') void actions.newToday();
      else if (action === 'new-thought') void actions.newThought();
      else if (action === 'save') void actions.manualSave();
      else if (action === 'upload') void actions.upload();
      else if (action === 'open-local') void actions.openLocal();
      else if (action === 'settings') actions.openSettings();
      else if (action === 'view-split') actions.changeView('split');
      else if (action === 'view-write') actions.changeView('write');
      else if (action === 'view-preview') actions.changeView('preview');
      else if (action === 'toggle-sidebar') actions.toggleSidebar();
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
      } else if (key === 'n' && event.shiftKey) {
        event.preventDefault();
        void actionsRef.current.newThought();
      } else if (key === 'n' && !event.shiftKey) {
        event.preventDefault();
        void actionsRef.current.newToday();
      } else if (key === 'u' && event.shiftKey) {
        event.preventDefault();
        void actionsRef.current.upload();
      } else if (key === '\\') {
        event.preventDefault();
        actionsRef.current.toggleSidebar();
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
  const previewHtml = useMemo(() => renderPreviewMarkdown(body, lang), [body, lang]);

  useEffect(() => {
    if (meta) {
      document.title = `${displayTitle(meta, lang)}${dirty ? ' •' : ''} — Daybook`;
    } else {
      document.title = 'Daybook';
    }
  }, [meta, dirty, lang]);

  /* ---------- Early screens ---------- */

  if (bootError) {
    return (
      <div className="boot-screen">
        <div className="boot-card">
          <p className="boot-wordmark">Daybook</p>
          <h1>{t('app.bootErrorTitle')}</h1>
          <p>{bootError}</p>
          <button type="button" className="btn-primary" onClick={() => window.location.reload()}>
            {t('app.reload')}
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
          <span className="boot-status">{t('app.opening')}</span>
        </div>
      </div>
    );
  }

  if (!appState.repoRoot) {
    return (
      <div className="welcome-screen">
        <div className="welcome-inner">
          <p className="boot-wordmark welcome-wordmark">Daybook</p>
          <p className="welcome-kicker">{t('welcome.kicker')}</p>
          <h1>{t('welcome.title')}</h1>
          <p className="welcome-desc">{t('welcome.desc')}</p>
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
            {t('welcome.cta')}
          </button>
          <p className="welcome-note">{t('welcome.note')}</p>
        </div>
      </div>
    );
  }

  const hasDoc = Boolean(activeSlug && meta);
  const parts = meta ? dateParts(meta.date, lang) : null;
  const today = dateParts(todayString(), lang);
  const todayExists = appState.posts.some((post) => post.slug === todayString());
  const saveLabel =
    saveStatus === 'error'
      ? t('topbar.saveFailed')
      : saveStatus === 'saving'
        ? t('topbar.saving')
        : dirty
          ? t('topbar.editing')
          : savedAt
            ? t('topbar.savedAt', { time: formatSavedTime(savedAt) })
            : t('topbar.saved');

  const isThought = meta?.kind === 'thought';
  const metaActions = meta ? (
    <div className="doc-meta-actions">
      <button
        type="button"
        className={`draft-toggle${meta.draft ? ' is-draft' : ''}`}
        onClick={() => updateMeta({ draft: !meta.draft })}
        title={meta.draft ? t('doc.draftTitle') : t('doc.publicTitle')}
        aria-pressed={meta.draft}
      >
        {meta.draft ? <EyeOff size={14} /> : <Globe size={14} />}
        <span>{meta.draft ? t('doc.draft') : t('doc.public')}</span>
      </button>
      <button
        type="button"
        className="doc-delete-btn"
        onClick={() => setDeleteOpen(true)}
        title={t('doc.deleteTitle')}
        aria-label={t('doc.deleteAria')}
      >
        <Trash2 size={14} />
        <span>{t('doc.delete')}</span>
      </button>
    </div>
  ) : null;

  return (
    <div className={`app-shell${sidebarCollapsed ? ' sidebar-collapsed' : ''}`}>
      {sidebarCollapsed ? null : (
        <Sidebar
          config={appState.config}
          posts={appState.posts}
          git={appState.git}
          activeSlug={activeSlug}
          tab={sidebarTab}
          onTabChange={setSidebarTab}
          search={search}
          onSearchChange={setSearch}
          onSelect={(slug) => void handleSelectPost(slug)}
          onNewToday={() => void handleNewToday()}
          onNewAnother={() => void handleNewAnother()}
          onNewThought={() => void handleNewThought()}
          onOpenSettings={() => openSettings()}
          onToggle={toggleSidebar}
        />
      )}

      <div className="workspace">
        {hasDoc && meta && parts ? (
          <>
            <header className="topbar">
              <div className="topbar-left">
                {sidebarCollapsed ? (
                  <button
                    type="button"
                    className="topbar-ghost icon-only sidebar-show-btn"
                    onClick={toggleSidebar}
                    title={t('sidebar.show')}
                    aria-label={t('sidebar.show')}
                  >
                    <PanelLeftOpen size={16} />
                  </button>
                ) : null}
                <span className="topbar-date">
                  <CalendarDays size={15} />
                  <span>
                    {parts.weekday} · {formatDate(meta.date, lang)}
                    {isThought && meta.time ? ` · ${meta.time}` : ''}
                  </span>
                </span>
                <button
                  type="button"
                  className={`save-state is-${saveStatus}${dirty ? ' is-dirty' : ''}`}
                  onClick={() => void handleManualSave()}
                  title={saveError || t('topbar.saveNow')}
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
                <div className="view-switch" role="group" aria-label={t('view.groupLabel')}>
                  {viewModesList.map((mode) => (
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
                    title={t('topbar.openLiveWithUrl', { url: appState.git.pagesUrl })}
                    aria-label={t('topbar.openLive')}
                  >
                    <Globe size={16} />
                  </button>
                ) : null}
                <button
                  type="button"
                  className="topbar-ghost"
                  onClick={() => void handleOpenLocal()}
                  title={t('topbar.localPreviewTitle')}
                >
                  <MonitorPlay size={16} />
                  <span>{t('topbar.localPreview')}</span>
                </button>
                <button
                  type="button"
                  className={`upload-btn${uploading ? ' is-busy' : ''}${uploadDone ? ' is-done' : ''}`}
                  onClick={() => void handleUpload()}
                  disabled={uploading}
                  title={t('topbar.publishTitle')}
                >
                  {uploading ? (
                    <LoaderCircle size={16} className="spin" />
                  ) : uploadDone ? (
                    <Check size={17} />
                  ) : (
                    <CloudUpload size={16} />
                  )}
                  <span>
                    {uploading ? t('topbar.publishing') : uploadDone ? t('topbar.published') : t('topbar.publish')}
                  </span>
                </button>
              </div>
            </header>

            {isThought ? (
              <section className="doc-head doc-head-thought" aria-label={t('topbar.entryDetails')}>
                <div className="doc-meta-row thought-meta-row">
                  <div className="doc-meta-fields">
                    <span className="thought-kind">
                      <Zap size={14} />
                      <span>{t('doc.thought')}</span>
                      {meta.time ? <span className="thought-time">{meta.time}</span> : null}
                    </span>
                    <span className="meta-divider" aria-hidden="true" />
                    <TagInput tags={meta.tags} onChange={(tags) => updateMeta({ tags })} />
                  </div>
                  {metaActions}
                </div>
              </section>
            ) : (
              <section className="doc-head" aria-label={t('topbar.entryDetails')}>
                <input
                  id="doc-title-input"
                  className="doc-title-input"
                  value={meta.title}
                  onChange={(event) => updateMeta({ title: event.target.value })}
                  placeholder={t('doc.titlePlaceholder')}
                  spellCheck={false}
                  aria-label={t('doc.titleAria')}
                />
                <div className="doc-meta-row">
                  <div className="doc-meta-fields">
                    <label className="meta-field meta-weather" title={t('doc.weather')}>
                      <CloudSun size={15} />
                      <input
                        type="text"
                        value={meta.weather}
                        onChange={(event) => updateMeta({ weather: event.target.value })}
                        placeholder={t('doc.weather')}
                        aria-label={t('doc.weather')}
                      />
                    </label>
                    <label className="meta-field meta-mood" title={t('doc.mood')}>
                      <Smile size={15} />
                      <input
                        type="text"
                        value={meta.mood}
                        onChange={(event) => updateMeta({ mood: event.target.value })}
                        placeholder={t('doc.mood')}
                        aria-label={t('doc.mood')}
                      />
                    </label>
                    <label className="meta-field meta-location" title={t('doc.place')}>
                      <MapPin size={15} />
                      <input
                        type="text"
                        value={meta.location}
                        onChange={(event) => updateMeta({ location: event.target.value })}
                        placeholder={t('doc.place')}
                        aria-label={t('doc.place')}
                      />
                    </label>
                    <span className="meta-divider" aria-hidden="true" />
                    <TagInput tags={meta.tags} onChange={(tags) => updateMeta({ tags })} />
                  </div>
                  {metaActions}
                </div>
              </section>
            )}

            <div
              className={`editor-grid mode-${viewMode}${resizing ? ' is-resizing' : ''}`}
              ref={splitGridRef}
              style={
                viewMode === 'split'
                  ? ({ gridTemplateColumns: `${splitRatio}fr ${SPLIT_HANDLE_WIDTH}px ${1 - splitRatio}fr` } as CSSProperties)
                  : undefined
              }
            >
              {viewMode !== 'preview' ? (
                <section className="pane pane-editor" aria-label={t('editor.paneAria')}>
                  <div className="pane-bar">
                    <div className="format-toolbar" role="toolbar" aria-label={t('toolbar.groupLabel')}>
                      {toolbarGroupList.map((group, groupIndex) => (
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
                              title={t('toolbar.image')}
                              aria-label={t('toolbar.image')}
                            >
                              <ImagePlus size={16} />
                            </button>
                          ) : null}
                        </div>
                      ))}
                    </div>
                    <div className="pane-bar-side">
                      <span className="pane-label">{t('editor.label')}</span>
                      {viewMode === 'split' ? (
                        <button
                          type="button"
                          className="pane-bar-btn"
                          onClick={() => changeView('preview')}
                          title={t('view.collapseEditor')}
                          aria-label={t('view.collapseEditor')}
                        >
                          <PanelLeftClose size={15} />
                        </button>
                      ) : null}
                    </div>
                  </div>
                  <div className="editor-area">
                    <MarkdownEditor
                      key={`${activeSlug}:${editorNonce}`}
                      ref={editorRef}
                      initialDoc={body}
                      lang={lang}
                      placeholder={isThought ? t('editor.thoughtPlaceholder') : undefined}
                      onChange={handleBodyChange}
                      onImageFile={handleImageFile}
                    />
                  </div>
                  <div className="pane-foot">
                    <span>{tp('counts.words', stats.wordCount)}</span>
                    <span>{tp('counts.minShort', stats.readingTime)}</span>
                    <span className="pane-foot-hint">{t('editor.hint')}</span>
                  </div>
                </section>
              ) : null}

              {viewMode === 'split' ? (
                <div
                  className={`split-handle${resizing ? ' is-dragging' : ''}`}
                  role="separator"
                  aria-orientation="vertical"
                  aria-label={t('view.dividerTitle')}
                  aria-valuemin={Math.round(SPLIT_MIN * 100)}
                  aria-valuemax={Math.round(SPLIT_MAX * 100)}
                  aria-valuenow={Math.round(splitRatio * 100)}
                  tabIndex={0}
                  title={t('view.dividerTitle')}
                  onPointerDown={handleSplitPointerDown}
                  onDoubleClick={handleSplitReset}
                  onKeyDown={handleSplitKeyDown}
                >
                  <span className="split-handle-grip" aria-hidden="true" />
                </div>
              ) : null}

              {viewMode !== 'write' ? (
                <section className="pane pane-preview" aria-label={t('previewPane.aria')}>
                  <div className="pane-bar">
                    <div className="pane-bar-side">
                      {viewMode === 'preview' ? (
                        <button
                          type="button"
                          className="pane-bar-btn pane-bar-btn-labeled"
                          onClick={() => changeView('split')}
                          title={t('view.showEditorTitle')}
                          aria-label={t('view.showEditor')}
                        >
                          <PanelLeftOpen size={15} />
                          <span>{t('view.showEditor')}</span>
                        </button>
                      ) : null}
                      <span className="pane-label">{t('previewPane.label')}</span>
                    </div>
                    <span className="pane-preview-note">
                      {meta.draft ? t('previewPane.noteDraft') : t('previewPane.notePublic')}
                    </span>
                  </div>
                  <div className="preview-scroll" ref={previewScrollRef}>
                    <article className="preview-inner">
                      {meta.draft ? (
                        <div className="pv-draft">
                          <EyeOff size={13} />
                          {t('previewPane.draftBanner')}
                        </div>
                      ) : null}
                      <header className={`pv-head${isThought ? ' pv-head-thought' : ''}`}>
                        <div className="pv-stamp">
                          <span className="pv-stamp-day">{parts.dayPadded}</span>
                          <span className="pv-stamp-meta">
                            {formatMonthYearShort(meta.date, lang)}
                            <br />
                            {parts.weekday}
                          </span>
                        </div>
                        {isThought ? (
                          <div className="pv-meta">
                            <span className="pv-kind">{t('doc.thought')}</span>
                            <span>{formatDate(meta.date, lang)}</span>
                            {meta.time ? <span className="pv-time">{meta.time}</span> : null}
                          </div>
                        ) : (
                          <>
                            <h1 className="pv-title">{displayTitle(meta, lang)}</h1>
                            <div className="pv-meta">
                              <span>{formatDate(meta.date, lang)}</span>
                              {meta.weather ? <span>{meta.weather}</span> : null}
                              {meta.mood ? <span>{meta.mood}</span> : null}
                              {meta.location ? <span>{meta.location}</span> : null}
                              <span>{tp('counts.minRead', stats.readingTime)}</span>
                              <span>{tp('counts.words', stats.wordCount)}</span>
                            </div>
                          </>
                        )}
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
                          onDoubleClick={handlePreviewDoubleClick}
                          title={t('previewPane.jumpTitle')}
                          dangerouslySetInnerHTML={{ __html: previewHtml }}
                        />
                      ) : (
                        <div className="pv-empty">{t('previewPane.empty')}</div>
                      )}
                    </article>
                  </div>
                </section>
              ) : null}
            </div>
          </>
        ) : (
          <>
            {sidebarCollapsed ? (
              <button
                type="button"
                className="topbar-ghost icon-only sidebar-show-btn sidebar-show-floating"
                onClick={toggleSidebar}
                title={t('sidebar.show')}
                aria-label={t('sidebar.show')}
              >
                <PanelLeftOpen size={16} />
              </button>
            ) : null}
            <div className="empty-workspace">
              {today ? (
                <div className="empty-date-card" aria-hidden="true">
                  <div className="empty-day">{today.dayPadded}</div>
                  <div className="empty-date-foot">
                    <span>{today.weekday}</span>
                    <span>{formatMonthYearShort(todayString(), lang)}</span>
                  </div>
                </div>
              ) : null}
              <div className="empty-copy">
                <p className="hero-kicker">
                  {t('empty.kicker', {
                    weekday: today?.weekday || '',
                    date: formatDate(todayString(), lang),
                    day: dayOfYear(todayString()),
                    total: daysInYear(today?.year || new Date().getFullYear()),
                  })}
                </p>
                <h1>{t('empty.title')}</h1>
                <p>{appState.posts.length === 0 ? t('empty.descNoPosts') : t('empty.descPick')}</p>
                <button
                  type="button"
                  className="new-entry-btn empty-cta"
                  onClick={() => void handleNewToday()}
                >
                  <PenLine size={16} />
                  <span>{todayExists ? t('empty.openToday') : t('empty.writeToday')}</span>
                </button>
              </div>
            </div>
          </>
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
        title={t('deleteModal.title')}
        size="sm"
        closable={!deleting}
      >
        <p className="confirm-text">
          {t('deleteModal.text', { title: meta ? displayTitle(meta, lang) : '' })}
        </p>
        <div className="modal-actions">
          <button
            type="button"
            className="btn-ghost"
            onClick={() => setDeleteOpen(false)}
            disabled={deleting}
          >
            {t('deleteModal.cancel')}
          </button>
          <button
            type="button"
            className="btn-danger"
            onClick={() => void confirmDelete()}
            disabled={deleting}
          >
            {deleting ? <LoaderCircle size={15} className="spin" /> : <Trash2 size={15} />}
            {t('deleteModal.confirm')}
          </button>
        </div>
      </Modal>

      <Modal
        open={Boolean(uploadError)}
        onClose={() => setUploadError(null)}
        title={t('uploadModal.title')}
        subtitle={uploadError?.message}
        size="md"
      >
        <div className="upload-error-hint">
          <CircleAlert size={17} />
          <span>{uploadErrorHint(uploadError, t)}</span>
        </div>
        {uploadError?.details ? (
          <pre className="error-details">{uploadError.details}</pre>
        ) : null}
        <div className="modal-actions">
          <button type="button" className="btn-ghost" onClick={() => setUploadError(null)}>
            {t('uploadModal.close')}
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
              {t('uploadModal.pullAgain')}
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
              {t('uploadModal.retry')}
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

