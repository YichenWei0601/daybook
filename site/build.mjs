#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRoutes, normalizeBase } from '@daily/core';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const contentDir = process.env.DAILY_CONTENT_DIR
  ? path.resolve(process.env.DAILY_CONTENT_DIR)
  : path.join(root, 'content');
const outDir = path.join(here, 'dist');
const base = normalizeBase(process.env.BASE_PATH || '/');
const origin = process.env.SITE_ORIGIN || '';
const repoUrl = process.env.SITE_REPO_URL || '';

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const result = buildRoutes({
  contentDir,
  base,
  origin,
  repoUrl,
  includeDrafts: false,
});

function outputPathFor(routePath) {
  const clean = routePath.replace(/^\/+/, '');
  if (routePath.endsWith('/')) return path.join(outDir, clean, 'index.html');
  return path.join(outDir, clean);
}

let pageCount = 0;
for (const route of result.routes) {
  const target = outputPathFor(route.path);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  // route.body is a string for text assets and a Buffer for binary ones (KaTeX fonts).
  fs.writeFileSync(target, route.html !== undefined ? route.html : route.body);
  if (route.html !== undefined) pageCount += 1;
}

// Static images live in content/images and are served from /images/...
const imagesSource = path.join(contentDir, 'images');
const imagesTarget = path.join(outDir, 'images');
fs.mkdirSync(imagesTarget, { recursive: true });
if (fs.existsSync(imagesSource)) {
  fs.cpSync(imagesSource, imagesTarget, { recursive: true });
}

// Tell GitHub Pages not to run Jekyll over the build output.
fs.writeFileSync(path.join(outDir, '.nojekyll'), '', 'utf8');

const countMarkdown = (dir) => {
  try {
    return fs.readdirSync(dir).filter((name) => name.endsWith('.md')).length;
  } catch {
    return 0;
  }
};
const thoughts = result.thoughts || [];
const drafts =
  countMarkdown(path.join(contentDir, 'posts')) -
  result.posts.length +
  (countMarkdown(path.join(contentDir, 'thoughts')) - thoughts.length);

console.log(`✓ Site built → ${path.relative(root, outDir)}`);
console.log(
  `  ${pageCount} pages · ${result.posts.length} ${result.posts.length === 1 ? 'entry' : 'entries'} · ${thoughts.length} ${thoughts.length === 1 ? 'thought' : 'thoughts'} · ${result.tags.length} ${result.tags.length === 1 ? 'tag' : 'tags'}`
);
console.log(`  Base path ${base}${origin ? ` · site ${origin}${base}` : ''}`);
if (drafts > 0) console.log(`  Skipped ${drafts} ${drafts === 1 ? 'draft' : 'drafts'} (draft: true)`);
