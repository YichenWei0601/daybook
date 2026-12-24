import { useMemo } from 'react';
import { GitBranch, PanelLeftClose, PenLine, Plus, Search, Settings, X, Zap } from 'lucide-react';
import type { GitState, PostMeta, SidebarTab, SiteConfig } from '../../shared/types';
import { dateParts, displayTitle, formatMonthYear, groupByMonth, todayString } from '../lib/format';
import { usePrefs } from '../lib/prefs';

interface SidebarProps {
  config: SiteConfig;
  posts: PostMeta[];
  git: GitState;
  activeSlug: string | null;
  tab: SidebarTab;
  onTabChange: (tab: SidebarTab) => void;
  search: string;
  onSearchChange: (value: string) => void;
  onSelect: (slug: string) => void;
  onNewToday: () => void;
  onNewAnother: () => void;
  onNewThought: () => void;
  onOpenSettings: () => void;
  onToggle: () => void;
}

type Translate = (key: string, vars?: Record<string, string | number>) => string;

export function gitSummary(git: GitState, t: Translate): { text: string; tone: 'ok' | 'dirty' | 'warn' } {
  const branch = git.branch || 'main';
  if (!git.isRepo) return { text: t('sidebar.git.notRepo'), tone: 'warn' };
  if (!git.remoteUrl) return { text: t('sidebar.git.noRemote'), tone: 'warn' };
  if (!git.hasIdentity) return { text: t('sidebar.git.noIdentity'), tone: 'warn' };
  if (git.changeCount > 0) return { text: t('sidebar.git.unpublished', { branch, count: git.changeCount }), tone: 'dirty' };
  if (git.ahead > 0) return { text: t('sidebar.git.toPush', { branch, count: git.ahead }), tone: 'dirty' };
  if (git.behind > 0) return { text: t('sidebar.git.behind', { branch, count: git.behind }), tone: 'warn' };
  return { text: t('sidebar.git.synced', { branch }), tone: 'ok' };
}

export function Sidebar({
  config,
  posts,
  git,
  activeSlug,
  tab,
  onTabChange,
  search,
  onSearchChange,
  onSelect,
  onNewToday,
  onNewAnother,
  onNewThought,
  onOpenSettings,
  onToggle,
}: SidebarProps) {
  const { lang, t, tp } = usePrefs();
  const todaySlug = todayString();
  const summary = gitSummary(git, t);

  const entries = useMemo(() => posts.filter((post) => post.kind !== 'thought'), [posts]);
  const thoughts = useMemo(() => posts.filter((post) => post.kind === 'thought'), [posts]);
  const todayExists = entries.some((post) => post.slug === todaySlug);
  const visible = tab === 'thoughts' ? thoughts : entries;

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return visible;
    return visible.filter((post) => {
      const haystack = [post.displayTitle, post.title, post.excerpt, post.time, ...post.tags].join(' ').toLowerCase();
      return haystack.includes(query);
    });
  }, [visible, search]);

  const groups = useMemo(() => groupByMonth(filtered, lang), [filtered, lang]);
  const searching = search.trim().length > 0;

  return (
    <aside className="sidebar">
      <div className="sidebar-top">
        <div className="sidebar-brand">
          <span className="sidebar-brand-name">{config.title || 'Daybook'}</span>
          <div className="sidebar-brand-tools">
            <span className="sidebar-brand-count">{tp('counts.entries', entries.length)}</span>
            <button
              type="button"
              className="sidebar-collapse-btn"
              onClick={onToggle}
              title={t('sidebar.collapse')}
              aria-label={t('sidebar.collapse')}
            >
              <PanelLeftClose size={15} />
            </button>
          </div>
        </div>
      </div>

      <div className="sidebar-actions">
        <div className="new-entry-row">
          <button type="button" className="new-entry-btn" onClick={onNewToday}>
            <PenLine size={15} strokeWidth={1.8} />
            <span>{todayExists ? t('empty.openToday') : t('empty.writeToday')}</span>
            <kbd>⌘N</kbd>
          </button>
          <button
            type="button"
            className="new-entry-extra"
            onClick={onNewAnother}
            title={t('sidebar.anotherEntryTitle')}
            aria-label={t('sidebar.anotherEntry')}
          >
            <Plus size={16} />
          </button>
        </div>
        <button
          type="button"
          className="new-thought-btn"
          onClick={onNewThought}
          title={t('sidebar.newThoughtTitle')}
          aria-label={t('sidebar.newThought')}
        >
          <Zap size={15} strokeWidth={1.8} />
          <span>{t('sidebar.newThought')}</span>
          <kbd>⌘⇧N</kbd>
        </button>
        <label className="sidebar-search">
          <Search size={14} aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder={tab === 'thoughts' ? t('sidebar.searchThoughtsPlaceholder') : t('sidebar.searchPlaceholder')}
            spellCheck={false}
            aria-label={tab === 'thoughts' ? t('sidebar.searchThoughtsAria') : t('sidebar.searchAria')}
          />
          {search ? (
            <button
              type="button"
              className="search-clear"
              onClick={() => onSearchChange('')}
              aria-label={t('sidebar.clearSearch')}
            >
              <X size={12} />
            </button>
          ) : null}
        </label>
        <div className="sidebar-tabs" role="tablist" aria-label={t('sidebar.tabsAria')}>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'entries'}
            className={`sidebar-tab${tab === 'entries' ? ' is-active' : ''}`}
            onClick={() => onTabChange('entries')}
          >
            <span>{t('sidebar.tabEntries')}</span>
            <span className="sidebar-tab-count">{entries.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'thoughts'}
            className={`sidebar-tab${tab === 'thoughts' ? ' is-active' : ''}`}
            onClick={() => onTabChange('thoughts')}
          >
            <span>{t('sidebar.tabThoughts')}</span>
            <span className="sidebar-tab-count">{thoughts.length}</span>
          </button>
        </div>
      </div>

      <div className="sidebar-list">
        {groups.length === 0 ? (
          <div className="sidebar-empty">
            {searching ? (
              <>
                <p>{t('sidebar.noMatches')}</p>
                <span>{t('sidebar.noMatchesHint')}</span>
              </>
            ) : tab === 'thoughts' ? (
              <>
                <p>{t('sidebar.noThoughts')}</p>
                <span>{t('sidebar.noThoughtsHint')}</span>
              </>
            ) : (
              <>
                <p>{t('sidebar.noEntries')}</p>
                <span>{t('sidebar.noEntriesHint')}</span>
              </>
            )}
          </div>
        ) : (
          groups.map((group) => {
            const monthYear = formatMonthYear(group.posts[0].date, lang);
            return (
              <section key={group.key} className="sidebar-group" aria-label={monthYear}>
                <h2 className="sidebar-group-title">
                  {lang === 'zh' ? (
                    <span className="sidebar-group-month">{monthYear}</span>
                  ) : (
                    <>
                      <span className="sidebar-group-month">{group.monthName}</span>
                      <span className="sidebar-group-year">{group.year}</span>
                    </>
                  )}
                  <span className="sidebar-group-count">{group.posts.length}</span>
                </h2>
                <div className="sidebar-group-list">
                  {group.posts.map((post) => {
                    const parts = dateParts(post.date, lang);
                    const active = post.slug === activeSlug;
                    const isThought = post.kind === 'thought';
                    return (
                      <button
                        key={post.slug}
                        type="button"
                        className={`post-item${isThought ? ' post-item-thought' : ''}${active ? ' is-active' : ''}`}
                        onClick={() => onSelect(post.slug)}
                        aria-current={active ? 'true' : undefined}
                      >
                        <span className="post-item-date" aria-hidden="true">
                          <span className="post-item-day">{parts ? String(parts.day) : '--'}</span>
                          <span className="post-item-wd">{parts?.weekdayShort || ''}</span>
                        </span>
                        <span className="post-item-main">
                          <span className="post-item-title-row">
                            {isThought ? (
                              <span className="post-item-time">{post.time || '--:--'}</span>
                            ) : (
                              <span className="post-item-title">{displayTitle(post, lang)}</span>
                            )}
                            {post.draft ? <span className="mini-draft">{t('doc.draft')}</span> : null}
                          </span>
                          <span className="post-item-excerpt">{post.excerpt || t('sidebar.noContent')}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })
        )}
      </div>

      <div className="sidebar-foot">
        <button type="button" className="git-pill" onClick={onOpenSettings} title={t('sidebar.openSettings')}>
          <GitBranch size={13} />
          <span className={`git-dot tone-${summary.tone}`} aria-hidden="true" />
          <span className="git-pill-text">{summary.text}</span>
        </button>
        <button
          type="button"
          className="icon-btn sidebar-settings-btn"
          onClick={onOpenSettings}
          aria-label={t('sidebar.settings')}
          title={t('sidebar.settings')}
        >
          <Settings size={16} />
        </button>
      </div>
    </aside>
  );
}
