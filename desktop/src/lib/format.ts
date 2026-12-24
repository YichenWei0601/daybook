import {
  dateParts,
  formatDate,
  formatMonthDay,
  formatMonthDayYear,
  formatMonthYear,
  formatMonthYearShort,
  pad2,
  todayString,
} from '@daily/core/dates';
import type { PostDraftMeta, PostFull, PostMeta } from '../../shared/types';

export {
  dateParts,
  formatDate,
  formatMonthDay,
  formatMonthDayYear,
  formatMonthYear,
  formatMonthYearShort,
  todayString,
};

export function displayTitle(
  meta: { title?: string; date?: string; kind?: string; time?: string; excerpt?: string; displayTitle?: string },
  lang = 'en'
): string {
  const title = String(meta.title || '').trim();
  if (title) return title;
  if (meta.kind === 'thought') {
    const words = String(meta.displayTitle || meta.excerpt || '').trim();
    if (words) return words;
    return `${formatMonthDay(meta.date || todayString(), lang)}${meta.time ? ` ${meta.time}` : ''}`;
  }
  return formatMonthDay(meta.date || todayString(), lang) || 'Untitled';
}

export function draftMetaFromPost(post: PostFull): PostDraftMeta {
  return {
    kind: post.kind === 'thought' ? 'thought' : 'post',
    title: post.title || '',
    date: post.date,
    time: post.time || '',
    tags: [...(post.tags || [])],
    mood: post.mood || '',
    weather: post.weather || '',
    location: post.location || '',
    draft: Boolean(post.draft),
    cover: post.cover || '',
    extra: { ...(post.extra || {}) },
  };
}

export function metaFromPostFull(post: PostFull): PostMeta {
  const { body: _body, ...meta } = post;
  return meta;
}

export function groupByMonth<T extends { date: string }>(
  posts: T[],
  lang = 'en'
): { key: string; year: number; monthName: string; posts: T[] }[] {
  const groups: { key: string; year: number; monthName: string; posts: T[] }[] = [];
  for (const post of posts) {
    const parts = dateParts(post.date, lang);
    if (!parts) continue;
    const key = `${parts.year}-${parts.monthPadded}`;
    let group = groups[groups.length - 1];
    if (!group || group.key !== key) {
      group = { key, year: parts.year, monthName: parts.monthName, posts: [] };
      groups.push(group);
    }
    group.posts.push(post);
  }
  return groups;
}

export function friendlyError(error: unknown): string {
  let message = error instanceof Error ? error.message : String(error ?? 'Unknown error');
  message = message.replace(/^Error invoking remote method '[^']+':\s*/i, '');
  message = message.replace(/^(?:Error|Uncaught Error):\s*/i, '');
  return message.trim() || 'Something went wrong.';
}

export function formatSavedTime(timestamp: number | null): string {
  if (!timestamp) return '';
  const d = new Date(timestamp);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function normalizeTagInput(value: string): string {
  return value.trim().replace(/^#+/, '').trim();
}

export function addTags(existing: string[], raw: string): string[] {
  const incoming = raw
    .split(/[,，]/)
    .map(normalizeTagInput)
    .filter(Boolean);
  if (!incoming.length) return existing;
  const seen = new Set(existing);
  const next = [...existing];
  for (const tag of incoming) {
    if (!seen.has(tag)) {
      seen.add(tag);
      next.push(tag);
    }
  }
  return next;
}

export function filenameForImage(file: File): string {
  if (file.name && /\.[a-z0-9]+$/i.test(file.name)) return file.name;
  const map: Record<string, string> = {
    'image/png': 'image.png',
    'image/jpeg': 'image.jpg',
    'image/gif': 'image.gif',
    'image/webp': 'image.webp',
    'image/avif': 'image.avif',
    'image/svg+xml': 'image.svg',
  };
  return map[file.type] || 'image.png';
}
