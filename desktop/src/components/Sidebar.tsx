import { useMemo } from 'react';
import { GitBranch, PenLine, Search, Settings, X } from 'lucide-react';
import type { GitState, PostMeta, SiteConfig } from '../../shared/types';
import { dateParts, groupByMonth, todayString } from '../lib/format';

interface SidebarProps {
  config: SiteConfig;
  posts: PostMeta[];
  git: GitState;
  activeSlug: string | null;
  search: string;
  onSearchChange: (value: string) => void;
  onSelect: (slug: string) => void;
  onNewToday: () => void;
  onOpenSettings: () => void;
}

export function gitSummary(git: GitState): { text: string; tone: 'ok' | 'dirty' | 'warn' } {
  const branch = git.branch || 'main';
  if (!git.isRepo) return { text: 'Git not initialized', tone: 'warn' };
  if (!git.remoteUrl) return { text: 'GitHub not connected', tone: 'warn' };
  if (!git.hasIdentity) return { text: 'Commit name and email missing', tone: 'warn' };
  if (git.changeCount > 0) return { text: `${branch} · ${git.changeCount} unpublished`, tone: 'dirty' };
  if (git.ahead > 0) return { text: `${branch} · ${git.ahead} to push`, tone: 'dirty' };
  if (git.behind > 0) return { text: `${branch} · ${git.behind} behind remote`, tone: 'warn' };
  return { text: `${branch} · Up to date`, tone: 'ok' };
}

export function Sidebar({
  config,
  posts,
  git,
  activeSlug,
  search,
  onSearchChange,
  onSelect,
  onNewToday,
  onOpenSettings,
}: SidebarProps) {
  const todaySlug = todayString();
  const todayExists = posts.some((post) => post.slug === todaySlug);
  const summary = gitSummary(git);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return posts;
    return posts.filter((post) => {
      const haystack = [post.displayTitle, post.title, post.excerpt, ...post.tags].join(' ').toLowerCase();
      return haystack.includes(query);
    });
  }, [posts, search]);

  const groups = useMemo(() => groupByMonth(filtered), [filtered]);

  return (
    <aside className="sidebar">
      <div className="sidebar-top">
        <div className="sidebar-brand">
          <span className="sidebar-brand-name">{config.title || 'Daybook'}</span>
          <span className="sidebar-brand-count">
            {posts.length} {posts.length === 1 ? 'entry' : 'entries'}
          </span>
        </div>
      </div>

      <div className="sidebar-actions">
        <button type="button" className="new-entry-btn" onClick={onNewToday}>
          <PenLine size={15} strokeWidth={1.8} />
          <span>{todayExists ? "Open today's entry" : "Write today's entry"}</span>
          <kbd>⌘N</kbd>
        </button>
        <label className="sidebar-search">
          <Search size={14} aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Search entries"
            spellCheck={false}
            aria-label="Search entries"
          />
          {search ? (
            <button
              type="button"
              className="search-clear"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
            >
              <X size={12} />
            </button>
          ) : null}
        </label>
      </div>

      <div className="sidebar-list">
        {groups.length === 0 ? (
          <div className="sidebar-empty">
            {posts.length === 0 ? (
              <>
                <p>No entries yet</p>
                <span>Start with today&rsquo;s entry above.</span>
              </>
            ) : (
              <>
                <p>No matching entries</p>
                <span>Try a different search.</span>
              </>
            )}
          </div>
        ) : (
          groups.map((group) => (
            <section
              key={group.key}
              className="sidebar-group"
              aria-label={`${group.monthName} ${group.year}`}
            >
              <h2 className="sidebar-group-title">
                <span className="sidebar-group-month">{group.monthName}</span>
                <span className="sidebar-group-year">{group.year}</span>
                <span className="sidebar-group-count">{group.posts.length}</span>
              </h2>
              <div className="sidebar-group-list">
                {group.posts.map((post) => {
                  const parts = dateParts(post.date);
                  const active = post.slug === activeSlug;
                  return (
                    <button
                      key={post.slug}
                      type="button"
                      className={`post-item${active ? ' is-active' : ''}`}
                      onClick={() => onSelect(post.slug)}
                      aria-current={active ? 'true' : undefined}
                    >
                      <span className="post-item-date" aria-hidden="true">
                        <span className="post-item-day">{parts ? String(parts.day) : '--'}</span>
                        <span className="post-item-wd">{parts?.weekdayShort || ''}</span>
                      </span>
                      <span className="post-item-main">
                        <span className="post-item-title-row">
                          <span className="post-item-title">{post.displayTitle}</span>
                          {post.draft ? <span className="mini-draft">Draft</span> : null}
                        </span>
                        <span className="post-item-excerpt">{post.excerpt || 'No content yet'}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          ))
        )}
      </div>

      <div className="sidebar-foot">
        <button type="button" className="git-pill" onClick={onOpenSettings} title="Open Settings">
          <GitBranch size={13} />
          <span className={`git-dot tone-${summary.tone}`} aria-hidden="true" />
          <span className="git-pill-text">{summary.text}</span>
        </button>
        <button
          type="button"
          className="icon-btn sidebar-settings-btn"
          onClick={onOpenSettings}
          aria-label="Settings"
          title="Settings"
        >
          <Settings size={16} />
        </button>
      </div>
    </aside>
  );
}
