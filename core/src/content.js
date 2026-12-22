import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { normalizeLang } from './i18n.js';
import { excerpt, textStats } from './markdown.js';
import {
  dateParts,
  formatMonthDay,
  normalizeDateValue,
  pad2,
  toDateString,
  todayString,
} from './dates.js';

export * from './dates.js';

const KNOWN_META_KEYS = new Set([
  'title',
  'date',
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
    slug,
    title: String(data.title ?? '').trim(),
    date,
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
