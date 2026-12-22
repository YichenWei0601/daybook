import fs from 'node:fs';
import path from 'node:path';
import { normalizeLang } from './i18n.js';

export const DEFAULT_SITE_CONFIG = {
  title: 'Daybook',
  subtitle: 'Notes on ordinary days.',
  description:
    'A quiet record of what I saw, read, and thought about today. Written in Markdown, kept locally, published to the open web.',
  author: 'Owei',
  footer: 'Written in Markdown, one day at a time.',
  lang: 'en',
  repoUrl: '',
};

export const EDITABLE_CONFIG_KEYS = [
  'title',
  'subtitle',
  'description',
  'author',
  'footer',
  'lang',
  'repoUrl',
];

export function normalizeBase(base) {
  if (!base) return '/';
  let value = String(base).trim();
  if (!value.startsWith('/')) value = `/${value}`;
  if (!value.endsWith('/')) value = `${value}/`;
  return value.replace(/\/{2,}/g, '/');
}

export function normalizeOrigin(origin) {
  if (!origin) return '';
  return String(origin).trim().replace(/\/+$/, '');
}

export function readSiteConfig(contentDir) {
  const file = path.join(contentDir, 'site.json');
  let raw = {};
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    raw = {};
  }
  const config = { ...DEFAULT_SITE_CONFIG };
  for (const key of Object.keys(DEFAULT_SITE_CONFIG)) {
    if (raw[key] !== undefined && raw[key] !== null) {
      config[key] = typeof DEFAULT_SITE_CONFIG[key] === 'string' ? String(raw[key]) : raw[key];
    }
  }
  config.lang = normalizeLang(config.lang);
  return config;
}

export function writeSiteConfig(contentDir, patch) {
  const file = path.join(contentDir, 'site.json');
  let existing = {};
  try {
    existing = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    existing = {};
  }
  const next = { ...DEFAULT_SITE_CONFIG, ...existing };
  next.lang = normalizeLang(next.lang);
  for (const key of EDITABLE_CONFIG_KEYS) {
    if (patch && patch[key] !== undefined && patch[key] !== null) {
      next[key] = key === 'lang' ? normalizeLang(patch[key]) : String(patch[key]);
    }
  }
  fs.mkdirSync(contentDir, { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  return next;
}
