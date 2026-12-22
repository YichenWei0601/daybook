#!/usr/bin/env node
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { createServer } from 'vite';
import electronPath from 'electron';

const here = path.dirname(fileURLToPath(import.meta.url));
const desktopDir = path.resolve(here, '..');

const server = await createServer({
  configFile: path.join(desktopDir, 'vite.config.ts'),
});
await server.listen();
const devUrl =
  server.resolvedUrls?.local?.[0] || `http://localhost:${server.config.server.port}/`;

const esbuildOptions = {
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
  sourcemap: 'inline',
  logLevel: 'info',
  define: { 'process.env.NODE_ENV': '"development"' },
};

await build(esbuildOptions);

const child = spawn(electronPath, ['.'], {
  cwd: desktopDir,
  stdio: 'inherit',
  env: {
    ...process.env,
    VITE_DEV_SERVER_URL: devUrl,
  },
});

const cleanup = async (code) => {
  try {
    await server.close();
  } catch {
    /* ignore */
  }
  process.exit(code ?? 0);
};

child.on('exit', (code) => cleanup(code ?? 0));
process.on('SIGINT', () => {
  child.kill('SIGINT');
});
process.on('SIGTERM', () => {
  child.kill('SIGTERM');
});
