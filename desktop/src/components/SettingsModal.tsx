import { useEffect, useState, type ReactNode } from 'react';
import {
  CheckCircle2,
  CircleAlert,
  CloudUpload,
  ExternalLink,
  FolderOpen,
  Globe,
  HardDrive,
  LoaderCircle,
  Monitor,
  Moon,
  NotebookPen,
  Palette,
  Sun,
} from 'lucide-react';
import { normalizeLang } from '@daily/core/i18n';
import type { AppState, GitState, Lang, SiteConfig, ThemePref } from '../../shared/types';
import { usePrefs } from '../lib/prefs';
import { Modal } from './Modal';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  config: SiteConfig;
  git: GitState;
  repoRoot: string;
  repoName: string;
  notice?: string | null;
  onGitUpdated: (git: GitState) => void;
  onConfigUpdated: (config: SiteConfig) => void;
  onRepoChosen: (state: AppState) => void;
  onToast: (message: string) => void;
}

type Message = { ok: boolean; text: string } | null;

const THEME_OPTIONS: { value: ThemePref; labelKey: string; icon: ReactNode }[] = [
  { value: 'light', labelKey: 'settings.appearance.light', icon: <Sun size={13} /> },
  { value: 'dark', labelKey: 'settings.appearance.dark', icon: <Moon size={13} /> },
  { value: 'system', labelKey: 'settings.appearance.system', icon: <Monitor size={13} /> },
];

const LANG_OPTIONS: { value: Lang; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'zh', label: '简体中文' },
];

export function SettingsModal({
  open,
  onClose,
  config,
  git,
  repoRoot,
  repoName,
  notice,
  onGitUpdated,
  onConfigUpdated,
  onRepoChosen,
  onToast,
}: SettingsModalProps) {
  const { lang, t, prefs, setLang, setTheme } = usePrefs();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [remoteUrl, setRemoteUrl] = useState('');
  const [savingGit, setSavingGit] = useState(false);
  const [gitMessage, setGitMessage] = useState<Message>(null);

  const [site, setSite] = useState<{
    title: string;
    subtitle: string;
    description: string;
    author: string;
    footer: string;
    lang: Lang;
  }>({
    title: config.title,
    subtitle: config.subtitle,
    description: config.description,
    author: config.author,
    footer: config.footer,
    lang: normalizeLang(config.lang) as Lang,
  });
  const [savingSite, setSavingSite] = useState(false);
  const [siteMessage, setSiteMessage] = useState<Message>(null);

  const [folderMessage, setFolderMessage] = useState<Message>(null);
  const [choosingFolder, setChoosingFolder] = useState(false);

  // Reset the form only when the modal is opened. Saving triggers a git prop
  // update; that must not wipe the success message or the fields being edited.
  useEffect(() => {
    if (!open) return;
    setName(git.userName || '');
    setEmail(git.userEmail || '');
    setRemoteUrl(git.remoteUrl || '');
    setGitMessage(null);
    setFolderMessage(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setSite({
      title: config.title,
      subtitle: config.subtitle,
      description: config.description,
      author: config.author,
      footer: config.footer,
      lang: normalizeLang(config.lang) as Lang,
    });
    setSiteMessage(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const createRepoUrl = `https://github.com/new?name=${encodeURIComponent(repoName || 'daybook')}`;

  async function handleSaveGit() {
    if (savingGit) return;
    setSavingGit(true);
    setGitMessage(null);
    try {
      const result = await window.daily.setupGit({ name, email, remoteUrl });
      if (result.ok && result.git) {
        onGitUpdated(result.git);
        setGitMessage({ ok: true, text: t('settings.publishing.saved') });
        onToast(t('settings.publishing.savedToast'));
      } else {
        setGitMessage({ ok: false, text: result.message || t('settings.publishing.saveFailed') });
      }
    } catch (error) {
      setGitMessage({ ok: false, text: error instanceof Error ? error.message : String(error) });
    } finally {
      setSavingGit(false);
    }
  }

  async function handleSaveSite() {
    if (savingSite) return;
    setSavingSite(true);
    setSiteMessage(null);
    try {
      const result = await window.daily.saveSiteConfig(site);
      onConfigUpdated(result.config);
      setSiteMessage({ ok: true, text: t('settings.site.saved') });
      onToast(t('settings.site.savedToast'));
    } catch (error) {
      setSiteMessage({
        ok: false,
        text: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setSavingSite(false);
    }
  }

  async function handleChooseFolder() {
    if (choosingFolder) return;
    setChoosingFolder(true);
    setFolderMessage(null);
    try {
      const result = await window.daily.chooseRepoRoot();
      if (result.error) {
        setFolderMessage({ ok: false, text: result.error });
      } else if (result.state) {
        onRepoChosen(result.state);
        onToast(t('settings.folder.changedToast'));
        onClose();
      }
    } catch (error) {
      setFolderMessage({
        ok: false,
        text: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setChoosingFolder(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('settings.title')}
      subtitle={t('settings.subtitle')}
      size="lg"
    >
      {notice ? (
        <div className="settings-notice">
          <CircleAlert size={16} />
          <span>{notice}</span>
        </div>
      ) : null}

      <section className="settings-section" aria-label={t('settings.appearance.title')}>
        <div className="settings-section-head">
          <span className="settings-icon" aria-hidden="true">
            <Palette size={17} />
          </span>
          <div>
            <h3>{t('settings.appearance.title')}</h3>
            <p>{t('settings.appearance.desc')}</p>
          </div>
        </div>

        <div className="pref-grid">
          <div className="pref-field">
            <span className="pref-field-label" id="settings-theme-label">
              {t('settings.appearance.theme')}
            </span>
            <div
              className="segmented segmented-3"
              role="radiogroup"
              aria-labelledby="settings-theme-label"
            >
              {THEME_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={prefs.theme === option.value}
                  className={`segment${prefs.theme === option.value ? ' is-active' : ''}`}
                  onClick={() => setTheme(option.value)}
                >
                  {option.icon}
                  <span>{t(option.labelKey)}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="pref-field">
            <span className="pref-field-label" id="settings-lang-label">
              {t('settings.appearance.language')}
            </span>
            <div
              className="segmented segmented-2"
              role="radiogroup"
              aria-labelledby="settings-lang-label"
            >
              {LANG_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={lang === option.value}
                  className={`segment${lang === option.value ? ' is-active' : ''}`}
                  onClick={() => setLang(option.value)}
                  lang={option.value === 'zh' ? 'zh-CN' : 'en'}
                >
                  <span>{option.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="settings-section">
        <div className="settings-section-head">
          <span className="settings-icon" aria-hidden="true">
            <CloudUpload size={17} />
          </span>
          <div>
            <h3>{t('settings.publishing.title')}</h3>
            <p>{t('settings.publishing.desc')}</p>
          </div>
        </div>

        <div className="repo-help">
          <span>{t('settings.publishing.noRepo')}</span>
          <button
            type="button"
            className="link-btn"
            onClick={() => window.daily.openExternal(createRepoUrl)}
          >
            {t('settings.publishing.createRepo')}
            <ExternalLink size={12} />
          </button>
          <span className="repo-help-note">{t('settings.publishing.repoNote')}</span>
        </div>

        <div className="form-grid">
          <label className="field">
            <span>{t('settings.publishing.name')}</span>
            <input
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={t('settings.publishing.namePlaceholder')}
              spellCheck={false}
            />
          </label>
          <label className="field">
            <span>{t('settings.publishing.email')}</span>
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              spellCheck={false}
            />
          </label>
          <label className="field field-full">
            <span>{t('settings.publishing.remote')}</span>
            <input
              type="text"
              value={remoteUrl}
              onChange={(event) => setRemoteUrl(event.target.value)}
              placeholder="https://github.com/your-username/daybook.git"
              spellCheck={false}
            />
            <small>{t('settings.publishing.remoteHelp')}</small>
          </label>
        </div>

        {git.pagesUrl ? (
          <div className="pages-line">
            <Globe size={14} />
            <span>
              {t('settings.publishing.liveSite')} <code>{git.pagesUrl}</code>
            </span>
            <button
              type="button"
              className="link-btn"
              onClick={() => window.daily.openOnline()}
            >
              {t('settings.publishing.open')}
              <ExternalLink size={12} />
            </button>
          </div>
        ) : null}

        <div className="form-actions">
          {gitMessage ? (
            <span className={`form-message ${gitMessage.ok ? 'is-ok' : 'is-error'}`}>
              {gitMessage.ok ? <CheckCircle2 size={14} /> : <CircleAlert size={14} />}
              {gitMessage.text}
            </span>
          ) : (
            <span className="form-hint">{t('settings.publishing.hint')}</span>
          )}
          <button type="button" className="btn-primary" onClick={handleSaveGit} disabled={savingGit}>
            {savingGit ? <LoaderCircle size={14} className="spin" /> : null}
            {t('settings.publishing.save')}
          </button>
        </div>
      </section>

      <section className="settings-section">
        <div className="settings-section-head">
          <span className="settings-icon" aria-hidden="true">
            <NotebookPen size={17} />
          </span>
          <div>
            <h3>{t('settings.site.title')}</h3>
            <p>{t('settings.site.desc')}</p>
          </div>
        </div>

        <div className="form-grid">
          <label className="field">
            <span>{t('settings.site.siteTitle')}</span>
            <input
              type="text"
              value={site.title}
              onChange={(event) => setSite({ ...site, title: event.target.value })}
              placeholder="Daybook"
            />
          </label>
          <label className="field">
            <span>{t('settings.site.author')}</span>
            <input
              type="text"
              value={site.author}
              onChange={(event) => setSite({ ...site, author: event.target.value })}
              placeholder={t('settings.site.authorPlaceholder')}
            />
          </label>
          <label className="field field-full">
            <span>{t('settings.site.subtitle')}</span>
            <input
              type="text"
              value={site.subtitle}
              onChange={(event) => setSite({ ...site, subtitle: event.target.value })}
              placeholder={t('settings.site.subtitlePlaceholder')}
            />
          </label>
          <label className="field field-full">
            <span>{t('settings.site.description')}</span>
            <textarea
              rows={2}
              value={site.description}
              onChange={(event) => setSite({ ...site, description: event.target.value })}
              placeholder={t('settings.site.descriptionPlaceholder')}
            />
          </label>
          <label className="field field-full">
            <span>{t('settings.site.footer')}</span>
            <input
              type="text"
              value={site.footer}
              onChange={(event) => setSite({ ...site, footer: event.target.value })}
              placeholder={t('settings.site.footerPlaceholder')}
            />
          </label>
          <div className="field field-full">
            <span>{t('settings.site.language')}</span>
            <div
              className="segmented segmented-2 segmented-inline"
              role="radiogroup"
              aria-label={t('settings.site.language')}
            >
              {LANG_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={site.lang === option.value}
                  className={`segment${site.lang === option.value ? ' is-active' : ''}`}
                  onClick={() => setSite({ ...site, lang: option.value })}
                  lang={option.value === 'zh' ? 'zh-CN' : 'en'}
                >
                  <span>{option.label}</span>
                </button>
              ))}
            </div>
            <small>{t('settings.site.languageHelp')}</small>
          </div>
        </div>

        <div className="form-actions">
          {siteMessage ? (
            <span className={`form-message ${siteMessage.ok ? 'is-ok' : 'is-error'}`}>
              {siteMessage.ok ? <CheckCircle2 size={14} /> : <CircleAlert size={14} />}
              {siteMessage.text}
            </span>
          ) : (
            <span className="form-hint">{t('settings.site.hint')}</span>
          )}
          <button type="button" className="btn-primary" onClick={handleSaveSite} disabled={savingSite}>
            {savingSite ? <LoaderCircle size={14} className="spin" /> : null}
            {t('settings.site.save')}
          </button>
        </div>
      </section>

      <section className="settings-section settings-section-last">
        <div className="settings-section-head">
          <span className="settings-icon" aria-hidden="true">
            <HardDrive size={17} />
          </span>
          <div>
            <h3>{t('settings.folder.title')}</h3>
            <p>{t('settings.folder.desc')}</p>
          </div>
        </div>
        <div className="folder-row">
          <code className="folder-path" title={repoRoot}>
            {repoRoot}
          </code>
          <div className="folder-actions">
            <button
              type="button"
              className="btn-ghost"
              onClick={() => window.daily.revealRepo()}
            >
              <FolderOpen size={14} />
              {t('settings.folder.reveal')}
            </button>
            <button
              type="button"
              className="btn-ghost"
              onClick={handleChooseFolder}
              disabled={choosingFolder}
            >
              {choosingFolder ? <LoaderCircle size={14} className="spin" /> : null}
              {t('settings.folder.change')}
            </button>
          </div>
        </div>
        {folderMessage ? (
          <span className={`form-message ${folderMessage.ok ? 'is-ok' : 'is-error'}`}>
            {folderMessage.ok ? <CheckCircle2 size={14} /> : <CircleAlert size={14} />}
            {folderMessage.text}
          </span>
        ) : null}
      </section>
    </Modal>
  );
}
