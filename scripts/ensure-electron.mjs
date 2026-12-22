#!/usr/bin/env node
// npm 11 can skip package install scripts by default, which leaves Electron
// without its runtime binary. Make sure it is present before dev/build.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';

const require = createRequire(import.meta.url);
let electronDir;
try {
  electronDir = path.dirname(require.resolve('electron/package.json'));
} catch {
  console.error('找不到 electron 依赖，请先在项目根目录运行 npm install。');
  process.exit(1);
}

const marker = path.join(electronDir, 'path.txt');
if (!fs.existsSync(marker) || !fs.existsSync(path.join(electronDir, 'dist'))) {
  console.log('正在下载 Electron 运行时…');
  const result = spawnSync(process.execPath, [path.join(electronDir, 'install.js')], {
    stdio: 'inherit',
  });
  if (result.status !== 0) {
    console.error('Electron 运行时下载失败，请检查网络后运行 npm run setup:electron 重试。');
    process.exit(result.status ?? 1);
  }
}
