#!/usr/bin/env node
// Serves the built static site (site/dist) for local verification of the exact
// output that GitHub Pages will receive.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.join(here, 'dist');
const port = Number(process.env.PORT) || 4173;
const prefix = (process.env.BASE_PATH || '/').replace(/\/+$/, '') || '';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
};

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  console.error('site/dist does not exist. Run `npm run build:site` first.');
  process.exit(1);
}

const server = http.createServer((req, res) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch {
    res.writeHead(400).end('Bad Request');
    return;
  }
  if (prefix) {
    if (pathname === prefix) {
      res.writeHead(302, { Location: `${prefix}/` }).end();
      return;
    }
    if (!pathname.startsWith(`${prefix}/`)) {
      res.writeHead(404).end('Not Found (outside base path)');
      return;
    }
    pathname = pathname.slice(prefix.length) || '/';
  }
  let filePath = path.join(distDir, pathname.replace(/^\/+/, ''));
  if (pathname.endsWith('/')) filePath = path.join(filePath, 'index.html');
  const resolved = path.resolve(filePath);
  if (!resolved.startsWith(distDir)) {
    res.writeHead(403).end('Forbidden');
    return;
  }
  fs.stat(resolved, (error, stat) => {
    if (error || !stat.isFile()) {
      const notFound = path.join(distDir, '404.html');
      if (fs.existsSync(notFound)) {
        res.writeHead(404, { 'Content-Type': MIME['.html'] });
        fs.createReadStream(notFound).pipe(res);
      } else {
        res.writeHead(404).end('Not Found');
      }
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(resolved).toLowerCase()] || 'application/octet-stream',
    });
    fs.createReadStream(resolved).pipe(res);
  });
});

server.listen(port, '127.0.0.1', () => {
  console.log(`Static site preview: http://127.0.0.1:${port}${prefix}/`);
});
