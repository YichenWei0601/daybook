import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  CircleAlert,
  CloudUpload,
  ExternalLink,
  FolderOpen,
  Globe,
  HardDrive,
  LoaderCircle,
  NotebookPen,
} from 'lucide-react';
import type { AppState, GitState, SiteConfig } from '../../shared/types';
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
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [remoteUrl, setRemoteUrl] = useState('');
  const [savingGit, setSavingGit] = useState(false);
  const [gitMessage, setGitMessage] = useState<Message>(null);

  const [site, setSite] = useState({
    title: config.title,
    subtitle: config.subtitle,
    description: config.description,
    author: config.author,
    footer: config.footer,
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
        setGitMessage({ ok: true, text: 'Publishing settings saved. Close Settings and press Publish to push.' });
        onToast('Publishing settings saved');
      } else {
        setGitMessage({ ok: false, text: result.message || 'Could not save. Check the fields above.' });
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
      setSiteMessage({ ok: true, text: 'Site details saved. The local preview updates immediately.' });
      onToast('Site details saved');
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
        onToast('Journal folder changed');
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
      title="Settings"
      subtitle="Publishing to GitHub and the details shown on your public site."
      size="lg"
    >
      {notice ? (
        <div className="settings-notice">
          <CircleAlert size={16} />
          <span>{notice}</span>
        </div>
      ) : null}

      <section className="settings-section">
        <div className="settings-section-head">
          <span className="settings-icon" aria-hidden="true">
            <CloudUpload size={17} />
          </span>
          <div>
            <h3>Publishing to GitHub</h3>
            <p>Set this up once. Pressing Publish uses these details to commit and push.</p>
          </div>
        </div>

        <div className="repo-help">
          <span>No GitHub repository yet?</span>
          <button
            type="button"
            className="link-btn"
            onClick={() => window.daily.openExternal(createRepoUrl)}
          >
            Create an empty repository
            <ExternalLink size={12} />
          </button>
          <span className="repo-help-note">
            GitHub Pages needs a public repository on the free plan. Leave README, .gitignore, and License unchecked.
          </span>
        </div>

        <div className="form-grid">
          <label className="field">
            <span>Commit name</span>
            <input
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Your name (shown in commit history)"
              spellCheck={false}
            />
          </label>
          <label className="field">
            <span>Commit email</span>
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              spellCheck={false}
            />
          </label>
          <label className="field field-full">
            <span>GitHub repository URL</span>
            <input
              type="text"
              value={remoteUrl}
              onChange={(event) => setRemoteUrl(event.target.value)}
              placeholder="https://github.com/your-username/daybook.git"
              spellCheck={false}
            />
            <small>
              HTTPS and SSH addresses both work (for example git@github.com:username/daybook.git). Pushing uses the Git
              credentials or SSH key already on this Mac.
            </small>
          </label>
        </div>

        {git.pagesUrl ? (
          <div className="pages-line">
            <Globe size={14} />
            <span>
              Live site: <code>{git.pagesUrl}</code>
            </span>
            <button
              type="button"
              className="link-btn"
              onClick={() => window.daily.openOnline()}
            >
              Open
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
            <span className="form-hint">Stored only in this repository&rsquo;s .git/config, never uploaded anywhere else.</span>
          )}
          <button type="button" className="btn-primary" onClick={handleSaveGit} disabled={savingGit}>
            {savingGit ? <LoaderCircle size={14} className="spin" /> : null}
            Save publishing settings
          </button>
        </div>
      </section>

      <section className="settings-section">
        <div className="settings-section-head">
          <span className="settings-icon" aria-hidden="true">
            <NotebookPen size={17} />
          </span>
          <div>
            <h3>Site details</h3>
            <p>Shown on the public site&rsquo;s home page, footer, and browser title.</p>
          </div>
        </div>

        <div className="form-grid">
          <label className="field">
            <span>Site title</span>
            <input
              type="text"
              value={site.title}
              onChange={(event) => setSite({ ...site, title: event.target.value })}
              placeholder="Daybook"
            />
          </label>
          <label className="field">
            <span>Author</span>
            <input
              type="text"
              value={site.author}
              onChange={(event) => setSite({ ...site, author: event.target.value })}
              placeholder="Your name"
            />
          </label>
          <label className="field field-full">
            <span>Subtitle</span>
            <input
              type="text"
              value={site.subtitle}
              onChange={(event) => setSite({ ...site, subtitle: event.target.value })}
              placeholder="The big headline on the home page"
            />
          </label>
          <label className="field field-full">
            <span>Short description</span>
            <textarea
              rows={2}
              value={site.description}
              onChange={(event) => setSite({ ...site, description: event.target.value })}
              placeholder="A sentence about this notebook"
            />
          </label>
          <label className="field field-full">
            <span>Footer text</span>
            <input
              type="text"
              value={site.footer}
              onChange={(event) => setSite({ ...site, footer: event.target.value })}
              placeholder="Written in Markdown, one day at a time."
            />
          </label>
        </div>

        <div className="form-actions">
          {siteMessage ? (
            <span className={`form-message ${siteMessage.ok ? 'is-ok' : 'is-error'}`}>
              {siteMessage.ok ? <CheckCircle2 size={14} /> : <CircleAlert size={14} />}
              {siteMessage.text}
            </span>
          ) : (
            <span className="form-hint">The About page lives in content/about.md and can be edited in any text editor.</span>
          )}
          <button type="button" className="btn-primary" onClick={handleSaveSite} disabled={savingSite}>
            {savingSite ? <LoaderCircle size={14} className="spin" /> : null}
            Save site details
          </button>
        </div>
      </section>

      <section className="settings-section settings-section-last">
        <div className="settings-section-head">
          <span className="settings-icon" aria-hidden="true">
            <HardDrive size={17} />
          </span>
          <div>
            <h3>Journal folder</h3>
            <p>Every entry, image, and site setting lives in this local folder.</p>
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
              Reveal in Finder
            </button>
            <button
              type="button"
              className="btn-ghost"
              onClick={handleChooseFolder}
              disabled={choosingFolder}
            >
              {choosingFolder ? <LoaderCircle size={14} className="spin" /> : null}
              Change folder…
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
