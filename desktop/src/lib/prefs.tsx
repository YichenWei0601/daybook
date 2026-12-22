import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { appPlural, appT, normalizeLang, normalizeTheme } from '@daily/core/i18n';
import type { Lang, Prefs, ThemePref } from '../../shared/types';

const DEFAULT_PREFS: Prefs = { lang: 'en', theme: 'system' };

export type EffectiveTheme = 'light' | 'dark';

interface PrefsContextValue {
  prefs: Prefs;
  effectiveTheme: EffectiveTheme;
  lang: Lang;
  t(key: string, vars?: Record<string, string | number>): string;
  tp(key: string, count: number, vars?: Record<string, string | number>): string;
  setLang(lang: Lang): void;
  setTheme(theme: ThemePref): void;
}

const PrefsContext = createContext<PrefsContextValue>({
  prefs: DEFAULT_PREFS,
  effectiveTheme: 'light',
  lang: 'en',
  t: (key, vars) => appT('en', key, vars),
  tp: (key, count, vars) => appPlural('en', key, count, vars),
  setLang: () => {},
  setTheme: () => {},
});

function readInitialPrefs(): Prefs {
  const raw = typeof window !== 'undefined' ? window.daily?.initialPrefs : null;
  return {
    lang: normalizeLang(raw?.lang) as Lang,
    theme: normalizeTheme(raw?.theme) as ThemePref,
  };
}

export function applyDocumentPrefs(lang: Lang, effectiveTheme: EffectiveTheme, theme: ThemePref): void {
  const root = document.documentElement;
  root.lang = lang === 'zh' ? 'zh-CN' : 'en';
  root.dataset.lang = lang;
  root.dataset.theme = effectiveTheme;
  root.dataset.themeChoice = theme;
}

export function PrefsProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<Prefs>(readInitialPrefs);
  const [systemDark, setSystemDark] = useState<boolean>(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false
  );

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    setSystemDark(media.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  const effectiveTheme: EffectiveTheme =
    prefs.theme === 'system' ? (systemDark ? 'dark' : 'light') : prefs.theme;

  useEffect(() => {
    applyDocumentPrefs(prefs.lang, effectiveTheme, prefs.theme);
  }, [prefs.lang, prefs.theme, effectiveTheme]);

  const update = useCallback(async (patch: Partial<Prefs>) => {
    // Apply immediately for a responsive switch, then reconcile with the main process.
    setPrefs((prev) => ({
      lang: normalizeLang(patch.lang ?? prev.lang) as Lang,
      theme: normalizeTheme(patch.theme ?? prev.theme) as ThemePref,
    }));
    try {
      const saved = await window.daily.setPrefs(patch);
      setPrefs({
        lang: normalizeLang(saved.lang) as Lang,
        theme: normalizeTheme(saved.theme) as ThemePref,
      });
    } catch {
      /* keep the optimistic value */
    }
  }, []);

  const value = useMemo<PrefsContextValue>(() => {
    const lang = prefs.lang;
    return {
      prefs,
      effectiveTheme,
      lang,
      t: (key, vars) => appT(lang, key, vars),
      tp: (key, count, vars) => appPlural(lang, key, count, vars),
      setLang: (next: Lang) => {
        void update({ lang: next });
      },
      setTheme: (next: ThemePref) => {
        void update({ theme: next });
      },
    };
  }, [prefs, effectiveTheme, update]);

  return <PrefsContext.Provider value={value}>{children}</PrefsContext.Provider>;
}

export function usePrefs(): PrefsContextValue {
  return useContext(PrefsContext);
}
