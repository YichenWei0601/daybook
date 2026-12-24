import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { normalizeLang } from './i18n.js';
import { excerpt, textStats } from './markdown.js';
import {
  dateParts,
  formatMonthDay,
  normalizeDateValue,
  normalizeTimeValue,
  pad2,
  toDateString,
  todayString,
  toTimeString,
} from './dates.js';

export * from './dates.js';

const KNOWN_META_KEYS = new Set([
  'title',
  'date',
  'time',
  'kind',
  'tags',
  'mood',
  'weather',
  'location',
  'draft',
  'cover',
]);

export function normalizeTags(value) {
  const list = Array.isArray(value)
    ? value
    : String(value ?? '')
        .split(/[,，]/)
        .map((item) => item.trim());
  const seen = new Set();
  const tags = [];
  for (const item of list) {
    const tag = String(item ?? '').trim().replace(/^#+/, '').trim();
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    tags.push(tag);
  }
  return tags;
}

export function getTagSlug(tag) {
  const slug = String(tag || '')
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/[\s/\\]+/g, '-')
    .replace(/[^\p{L}\p{N}_-]/gu, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'tag';
}

export function parseFrontmatter(raw) {
  const normalized = String(raw ?? '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n');
  const match = normalized.match(/^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/);
  if (!match) return { data: {}, body: normalized, error: null };
  const body = normalized.slice(match[0].length);
  try {
    const parsed = YAML.parse(match[1]);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { data: {}, body, error: null };
    }
    return { data: parsed, body, error: null };
  } catch (error) {
    return { data: {}, body, error: error.message };
  }
}

export function isValidSlug(slug) {
  return (
    typeof slug === 'string' &&
    slug.length > 0 &&
    slug !== '.' &&
    slug !== '..' &&
    !/[/\\\0]/.test(slug)
  );
}

export function postFilePath(contentDir, slug) {
  if (!isValidSlug(slug)) throw new Error('Invalid post slug');
  return path.join(contentDir, 'posts', `${slug}.md`);
}

export function displayTitleFor(meta, dateStr) {
  const title = String(meta?.title || '').trim();
  if (title) return title;
  return formatMonthDay(dateStr) || 'Untitled';
}

function buildMeta({ data, slug, date, body, stat, parseError = null }) {
  const tags = normalizeTags(data.tags);
  const extra = {};
  for (const [key, value] of Object.entries(data)) {
    if (!KNOWN_META_KEYS.has(key) && value !== undefined) extra[key] = value;
  }
  const stats = textStats(body);
  const meta = {
    kind: 'post',
    slug,
    title: String(data.title ?? '').trim(),
    date,
    time: '',
    tags,
    mood: String(data.mood ?? '').trim(),
    weather: String(data.weather ?? '').trim(),
    location: String(data.location ?? '').trim(),
    draft: data.draft === true || data.draft === 'true',
    cover: String(data.cover ?? '').trim(),
    extra,
    excerpt: excerpt(body),
    wordCount: stats.wordCount,
    readingTime: stats.readingTime,
    mtimeMs: Math.round(stat.mtimeMs),
    updatedAt: new Date(stat.mtimeMs).toISOString(),
    parseError: parseError || null,
  };
  meta.displayTitle = displayTitleFor(meta, meta.date);
  return meta;
}

function readPostFile(filePath, slug) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const stat = fs.statSync(filePath);
  const parsed = parseFrontmatter(raw);
  const inferredDate = /^\d{4}-\d{2}-\d{2}/.test(slug)
    ? slug.slice(0, 10)
    : toDateString(new Date(stat.mtimeMs));
  const fallbackDate = dateParts(inferredDate) ? inferredDate : toDateString(new Date(stat.mtimeMs));
  const date = normalizeDateValue(parsed.data.date, fallbackDate);
  const body = parsed.body.replace(/^\n+/, '');
  const meta = buildMeta({
    data: parsed.data,
    slug,
    date,
    body,
    stat,
    parseError: parsed.error,
  });
  return { meta, body };
}

export function loadPost(contentDir, slug) {
  const filePath = postFilePath(contentDir, slug);
  const { meta, body } = readPostFile(filePath, slug);
  return { ...meta, body };
}

export function postExists(contentDir, slug) {
  try {
    return fs.statSync(postFilePath(contentDir, slug)).isFile();
  } catch {
    return false;
  }
}

/**
 * Load posts sorted newest first.
 * @param {string} contentDir
 * @param {{includeDrafts?: boolean}} [options]
 */
export function loadPosts(contentDir, options = {}) {
  const includeDrafts = options.includeDrafts !== false;
  const postsDir = path.join(contentDir, 'posts');
  let names = [];
  try {
    names = fs.readdirSync(postsDir);
  } catch {
    return [];
  }
  const posts = [];
  for (const name of names) {
    if (!name.endsWith('.md') || name.startsWith('.')) continue;
    const slug = name.slice(0, -3);
    if (!isValidSlug(slug)) continue;
    try {
      const { meta } = readPostFile(path.join(postsDir, name), slug);
      if (!includeDrafts && meta.draft) continue;
      posts.push(meta);
    } catch {
      // Skip unreadable files rather than breaking the whole site.
    }
  }
  posts.sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    if (a.mtimeMs !== b.mtimeMs) return b.mtimeMs - a.mtimeMs;
    return a.slug < b.slug ? 1 : -1;
  });
  return posts;
}

export function listTags(posts) {
  const map = new Map();
  for (const post of posts) {
    for (const tag of post.tags) {
      const slug = getTagSlug(tag);
      if (!map.has(slug)) {
        map.set(slug, { name: tag, slug, count: 0, latestDate: post.date, latestTitle: post.displayTitle });
      }
      const entry = map.get(slug);
      entry.count += 1;
    }
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'en'));
}

export function serializePost(meta, body) {
  const data = {};
  data.title = String(meta?.title ?? '').trim();
  data.date = normalizeDateValue(meta?.date, todayString());
  data.tags = normalizeTags(meta?.tags);
  const mood = String(meta?.mood ?? '').trim();
  const weather = String(meta?.weather ?? '').trim();
  const location = String(meta?.location ?? '').trim();
  const cover = String(meta?.cover ?? '').trim();
  if (mood) data.mood = mood;
  if (weather) data.weather = weather;
  if (location) data.location = location;
  if (meta?.draft) data.draft = true;
  if (cover) data.cover = cover;
  const extra = meta?.extra && typeof meta.extra === 'object' ? meta.extra : {};
  for (const [key, value] of Object.entries(extra)) {
    if (KNOWN_META_KEYS.has(key) || value === undefined) continue;
    data[key] = value;
  }
  const yamlText = YAML.stringify(data, { lineWidth: 0 }).trimEnd();
  const cleanBody = String(body ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/^\n+/, '')
    .trimEnd();
  return `---\n${yamlText}\n---\n\n${cleanBody}${cleanBody ? '\n' : ''}`;
}

export function savePost(contentDir, { slug, meta, body }) {
  const filePath = postFilePath(contentDir, slug);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const nextMeta = { ...meta, slug, date: normalizeDateValue(meta?.date, todayString()) };
  const serialized = serializePost(nextMeta, body);
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmpPath, serialized, 'utf8');
  fs.renameSync(tmpPath, filePath);
  return loadPost(contentDir, slug);
}

export function deletePost(contentDir, slug) {
  fs.unlinkSync(postFilePath(contentDir, slug));
}

export const DAILY_TEMPLATE_BODIES = {
  en: `## What happened today


## A thought or two


## For tomorrow
`,
  zh: `## 今天发生了什么


## 一点想法


## 明天想做的事
`,
};

export const DAILY_TEMPLATE_BODY = DAILY_TEMPLATE_BODIES.en;

export function dailyTemplateBody(lang = 'en') {
  return DAILY_TEMPLATE_BODIES[normalizeLang(lang)] || DAILY_TEMPLATE_BODY;
}

export function createDailyPost(contentDir, date = todayString(), options = {}) {
  const safeDate = dateParts(date) ? date : todayString();
  const slug = safeDate;
  if (postExists(contentDir, slug)) {
    return { created: false, post: loadPost(contentDir, slug) };
  }
  const meta = {
    title: '',
    date: safeDate,
    tags: [],
    mood: '',
    weather: '',
    location: '',
    draft: false,
    cover: '',
    extra: {},
  };
  const body = options.body || dailyTemplateBody(options.lang);
  const post = savePost(contentDir, { slug, meta, body });
  return { created: true, post };
}

/**
 * Start an additional blog entry on the same day: `YYYY-MM-DD-2`, `YYYY-MM-DD-3`, …
 * @param {string} contentDir
 * @param {string} [date]
 * @param {{body?: string, lang?: string}} [options]
 */
export function createAnotherPost(contentDir, date = todayString(), options = {}) {
  const safeDate = dateParts(date) ? date : todayString();
  let slug = '';
  for (let n = 2; n < 1000; n += 1) {
    const candidate = `${safeDate}-${n}`;
    if (!postExists(contentDir, candidate)) {
      slug = candidate;
      break;
    }
  }
  if (!slug) throw new Error('Too many entries for this day');
  const meta = {
    title: '',
    date: safeDate,
    tags: [],
    mood: '',
    weather: '',
    location: '',
    draft: false,
    cover: '',
    extra: {},
  };
  const body = options.body || dailyTemplateBody(options.lang);
  const post = savePost(contentDir, { slug, meta, body });
  return { created: true, post };
}

/* ---------- Thoughts (short, timestamped notes) ---------- */

const THOUGHT_TIME_IN_SLUG = /^\d{4}-\d{2}-\d{2}-(\d{2})(\d{2})(?:-\d+)?$/;

export function thoughtFilePath(contentDir, slug) {
  if (!isValidSlug(slug)) throw new Error('Invalid thought slug');
  return path.join(contentDir, 'thoughts', `${slug}.md`);
}

function timeFromThoughtSlug(slug) {
  const match = THOUGHT_TIME_IN_SLUG.exec(String(slug || ''));
  return match ? normalizeTimeValue(`${match[1]}:${match[2]}`) : '';
}

function buildThoughtMeta({ data, slug, date, time, body, stat, parseError = null }) {
  const tags = normalizeTags(data.tags);
  const extra = {};
  for (const [key, value] of Object.entries(data)) {
    if (!KNOWN_META_KEYS.has(key) && value !== undefined) extra[key] = value;
  }
  const stats = textStats(body);
  const title = String(data.title ?? '').trim();
  const meta = {
    kind: 'thought',
    slug,
    title,
    displayTitle: title || excerpt(body, 72) || `${formatMonthDay(date)}${time ? ` ${time}` : ''}`,
    date,
    time,
    tags,
    mood: '',
    weather: '',
    location: '',
    draft: data.draft === true || data.draft === 'true',
    cover: '',
    extra,
    excerpt: excerpt(body),
    wordCount: stats.wordCount,
    readingTime: stats.readingTime,
    mtimeMs: Math.round(stat.mtimeMs),
    updatedAt: new Date(stat.mtimeMs).toISOString(),
    parseError: parseError || null,
  };
  return meta;
}

function readThoughtFile(filePath, slug) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const stat = fs.statSync(filePath);
  const parsed = parseFrontmatter(raw);
  const inferredDate = /^\d{4}-\d{2}-\d{2}/.test(slug)
    ? slug.slice(0, 10)
    : toDateString(new Date(stat.mtimeMs));
  const fallbackDate = dateParts(inferredDate) ? inferredDate : toDateString(new Date(stat.mtimeMs));
  const date = normalizeDateValue(parsed.data.date, fallbackDate);
  const time =
    normalizeTimeValue(parsed.data.time) || timeFromThoughtSlug(slug) || toTimeString(new Date(stat.mtimeMs));
  const body = parsed.body.replace(/^\n+/, '');
  const meta = buildThoughtMeta({
    data: parsed.data,
    slug,
    date,
    time,
    body,
    stat,
    parseError: parsed.error,
  });
  return { meta, body };
}

export function loadThought(contentDir, slug) {
  const filePath = thoughtFilePath(contentDir, slug);
  const { meta, body } = readThoughtFile(filePath, slug);
  return { ...meta, body };
}

export function thoughtExists(contentDir, slug) {
  try {
    return fs.statSync(thoughtFilePath(contentDir, slug)).isFile();
  } catch {
    return false;
  }
}

/**
 * Load thoughts sorted newest first (by date, then clock time, then file edit time).
 * @param {string} contentDir
 * @param {{includeDrafts?: boolean}} [options]
 */
export function loadThoughts(contentDir, options = {}) {
  const includeDrafts = options.includeDrafts !== false;
  const thoughtsDir = path.join(contentDir, 'thoughts');
  let names = [];
  try {
    names = fs.readdirSync(thoughtsDir);
  } catch {
    return [];
  }
  const thoughts = [];
  for (const name of names) {
    if (!name.endsWith('.md') || name.startsWith('.')) continue;
    const slug = name.slice(0, -3);
    if (!isValidSlug(slug)) continue;
    try {
      const { meta } = readThoughtFile(path.join(thoughtsDir, name), slug);
      if (!includeDrafts && meta.draft) continue;
      thoughts.push(meta);
    } catch {
      // Skip unreadable files rather than breaking the whole site.
    }
  }
  thoughts.sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    if (a.time !== b.time) return a.time < b.time ? 1 : -1;
    if (a.mtimeMs !== b.mtimeMs) return b.mtimeMs - a.mtimeMs;
    return a.slug < b.slug ? 1 : -1;
  });
  return thoughts;
}

/** Newest first across both blog entries and thoughts. */
export function compareEntries(a, b) {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1;
  const at = a.time || '';
  const bt = b.time || '';
  if (at !== bt) return at < bt ? 1 : -1;
  if (a.mtimeMs !== b.mtimeMs) return b.mtimeMs - a.mtimeMs;
  return a.slug < b.slug ? 1 : -1;
}

/** Blog entries and thoughts together, newest first. */
export function loadEntries(contentDir, options = {}) {
  return [...loadPosts(contentDir, options), ...loadThoughts(contentDir, options)].sort(compareEntries);
}

export function serializeThought(meta, body) {
  const data = {};
  const title = String(meta?.title ?? '').trim();
  if (title) data.title = title;
  data.date = normalizeDateValue(meta?.date, todayString());
  data.time = normalizeTimeValue(meta?.time, '12:00');
  const tags = normalizeTags(meta?.tags);
  if (tags.length) data.tags = tags;
  if (meta?.draft) data.draft = true;
  const extra = meta?.extra && typeof meta.extra === 'object' ? meta.extra : {};
  for (const [key, value] of Object.entries(extra)) {
    if (KNOWN_META_KEYS.has(key) || value === undefined) continue;
    data[key] = value;
  }
  const yamlText = YAML.stringify(data, { lineWidth: 0 }).trimEnd();
  const cleanBody = String(body ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/^\n+/, '')
    .trimEnd();
  return `---\n${yamlText}\n---\n\n${cleanBody}${cleanBody ? '\n' : ''}`;
}

export function saveThought(contentDir, { slug, meta, body }) {
  const filePath = thoughtFilePath(contentDir, slug);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const nextMeta = { ...meta, kind: 'thought', slug, date: normalizeDateValue(meta?.date, todayString()) };
  const serialized = serializeThought(nextMeta, body);
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmpPath, serialized, 'utf8');
  fs.renameSync(tmpPath, filePath);
  return loadThought(contentDir, slug);
}

export function deleteThought(contentDir, slug) {
  fs.unlinkSync(thoughtFilePath(contentDir, slug));
}

/**
 * Create a timestamped thought: `content/thoughts/YYYY-MM-DD-HHmm.md`.
 * @param {string} contentDir
 * @param {{now?: Date, date?: string, time?: string, title?: string, body?: string, tags?: string[]|string, draft?: boolean}} [options]
 */
export function createThought(contentDir, options = {}) {
  const now = options.now instanceof Date ? options.now : new Date();
  const date = options.date && dateParts(String(options.date)) ? String(options.date) : toDateString(now);
  const time = normalizeTimeValue(options.time) || toTimeString(now);
  const baseSlug = `${date}-${time.replace(':', '')}`;
  let slug = baseSlug;
  for (let n = 2; thoughtExists(contentDir, slug) && n < 1000; n += 1) {
    slug = `${baseSlug}-${n}`;
  }
  const meta = {
    title: String(options.title ?? '').trim(),
    date,
    time,
    tags: normalizeTags(options.tags),
    draft: options.draft === true,
  };
  const thought = saveThought(contentDir, { slug, meta, body: String(options.body ?? '') });
  return { created: true, post: thought };
}
