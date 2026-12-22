#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startPreviewServer } from '@daily/core';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const contentDir = process.env.DAILY_CONTENT_DIR
  ? path.resolve(process.env.DAILY_CONTENT_DIR)
  : path.join(root, 'content');

const server = await startPreviewServer({
  contentDir,
  port: Number(process.env.PORT) || 4321,
  repoUrl: process.env.SITE_REPO_URL || '',
});

console.log(`\n  Daybook · Local preview is running`);
console.log(`  ${server.url}`);
console.log(`  Content  ${contentDir}`);
console.log(`  Markdown edits reload the browser automatically. Press Ctrl+C to stop.\n`);

const shutdown = async () => {
  await server.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
