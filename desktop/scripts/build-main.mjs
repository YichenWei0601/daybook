#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = path.dirname(fileURLToPath(import.meta.url));
const desktopDir = path.resolve(here, '..');
const dev = process.argv.includes('--dev');

await build({
  entryPoints: {
    main: path.join(desktopDir, 'electron/main.ts'),
    preload: path.join(desktopDir, 'electron/preload.ts'),
  },
  outdir: path.join(desktopDir, 'dist-electron'),
  outExtension: { '.js': '.cjs' },
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  external: ['electron'],
  sourcemap: dev ? 'inline' : false,
  minify: false,
  logLevel: 'info',
  define: {
    'process.env.NODE_ENV': JSON.stringify(dev ? 'development' : 'production'),
  },
});
