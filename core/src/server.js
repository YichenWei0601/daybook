import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { buildRoutes } from './site.js';

const MIME_TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.bmp': 'image/bmp',
  '.pdf': 'application/pdf',
};

function send(res, status, headers, body, isHead) {
  res.writeHead(status, headers);
  if (isHead) res.end();
  else res.end(body);
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
}

function createHandler({ contentDir, getRepoUrl }) {
  const imagesDir = path.resolve(contentDir, 'images');
  const clients = new Set();

  const broadcastReload = () => {
    const payload = `event: reload\ndata: ${Date.now()}\n\n`;
    for (const client of clients) {
      try {
        client.write(payload);
      } catch {
        clients.delete(client);
      }
    }
  };

  const handler = (req, res) => {
    const method = req.method || 'GET';
    if (method !== 'GET' && method !== 'HEAD') {
      send(res, 405, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Method Not Allowed');
      return;
    }
    const isHead = method === 'HEAD';
    let url;
    try {
      url = new URL(req.url || '/', 'http://127.0.0.1');
    } catch {
      send(res, 400, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Bad Request');
      return;
    }

    if (url.pathname === '/__daily/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.write(': connected\n\n');
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }

    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      send(res, 400, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Bad Request');
      return;
    }
    if (!pathname.startsWith('/')) pathname = `/${pathname}`;

    if (pathname === '/favicon.ico') {
      res.writeHead(302, { Location: '/favicon.svg' });
      res.end();
      return;
    }

    // Images live in content/images and are referenced as /images/...
    if (pathname.startsWith('/images/')) {
      const relative = pathname.slice('/images/'.length);
      const filePath = path.resolve(imagesDir, relative);
      const inside = filePath === imagesDir || filePath.startsWith(imagesDir + path.sep);
      if (!inside) {
        send(res, 403, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Forbidden', isHead);
        return;
      }
      fs.stat(filePath, (err, stat) => {
        if (err || !stat.isFile()) {
          send(res, 404, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Not Found', isHead);
          return;
        }
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'Content-Length': stat.size,
          'Cache-Control': 'no-cache',
        });
        if (isHead) res.end();
        else fs.createReadStream(filePath).pipe(res);
      });
      return;
    }

    let site;
    try {
      site = buildRoutes({
        contentDir,
        base: '/',
        origin: '',
        local: true,
        includeDrafts: true,
        repoUrl: typeof getRepoUrl === 'function' ? getRepoUrl() : '',
      });
    } catch (error) {
      const message = escapeHtml(error && error.stack ? error.stack : String(error));
      send(
        res,
        500,
        { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
        `<!doctype html><meta charset="utf-8"><title>Preview error</title><body style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;padding:40px;background:#fbfbf9;color:#111110;line-height:1.6"><p style="font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#8e8e87">Daybook · local preview</p><h1 style="font-family:\"Helvetica Neue\",Arial,sans-serif;font-weight:500;letter-spacing:-.02em">Could not render this page</h1><pre style="white-space:pre-wrap;font-size:13px">${message}</pre></body>`,
        isHead
      );
      return;
    }

    const routeMap = new Map(site.routes.map((route) => [route.path, route]));
    let route = routeMap.get(pathname);

    // Allow /posts/foo and /archive to work without a trailing slash.
    if (!route && !pathname.endsWith('/') && !/\.[a-z0-9]+$/i.test(pathname) && routeMap.has(`${pathname}/`)) {
      res.writeHead(302, { Location: `${url.pathname}/` });
      res.end();
      return;
    }

    let status = 200;
    if (!route) {
      route = routeMap.get('/404.html');
      status = 404;
    }

    if (route.html !== undefined) {
      send(
        res,
        status,
        {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
        },
        route.html,
        isHead
      );
      return;
    }
    send(
      res,
      status,
      {
        'Content-Type': route.contentType || 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
      },
      route.body,
      isHead
    );
  };

  return { handler, broadcastReload, clients };
}

function listen(server, port, host) {
  return new Promise((resolve, reject) => {
    const onError = (error) => {
      server.removeListener('listening', onListening);
      reject(error);
    };
    const onListening = () => {
      server.removeListener('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });
}

/**
 * Start a local, live-reloading preview server for the journal content.
 * Routes are rendered per request, so edits show up immediately.
 */
export async function startPreviewServer(options = {}) {
  const contentDir = options.contentDir;
  if (!contentDir) throw new Error('startPreviewServer requires contentDir');
  const host = options.host || '127.0.0.1';
  const basePort = Number.isInteger(options.port) ? options.port : 4321;
  const maxAttempts = basePort === 0 ? 1 : 20;
  const getRepoUrl = options.getRepoUrl;
  const { handler, broadcastReload, clients } = createHandler({ contentDir, getRepoUrl });
  const server = http.createServer(handler);
  server.on('clientError', (error, socket) => {
    try {
      socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
    } catch {
      /* ignore */
    }
  });

  let actualPort = basePort;
  let lastError = null;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const candidate = basePort === 0 ? 0 : basePort + attempt;
    try {
      await listen(server, candidate, host);
      actualPort = server.address().port;
      lastError = null;
      break;
    } catch (error) {
      lastError = error;
      if (error.code !== 'EADDRINUSE' && error.code !== 'EACCES') throw error;
    }
  }
  if (lastError) throw lastError;

  let watcher = null;
  let debounceTimer = null;
  const scheduleReload = () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => broadcastReload(), 180);
  };
  if (options.watch !== false) {
    try {
      watcher = fs.watch(contentDir, { recursive: true }, () => scheduleReload());
      watcher.on('error', () => {});
    } catch {
      watcher = null;
    }
  }

  const heartbeat = setInterval(() => {
    for (const client of clients) {
      try {
        client.write(': ping\n\n');
      } catch {
        clients.delete(client);
      }
    }
  }, 20000);
  if (heartbeat.unref) heartbeat.unref();

  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    clearTimeout(debounceTimer);
    clearInterval(heartbeat);
    if (watcher) {
      try {
        watcher.close();
      } catch {
        /* ignore */
      }
    }
    for (const client of clients) {
      try {
        client.end();
      } catch {
        /* ignore */
      }
    }
    clients.clear();
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    await new Promise((resolve) => server.close(() => resolve()));
  };

  return {
    url: `http://${host}:${actualPort}/`,
    port: actualPort,
    host,
    contentDir,
    close,
    notifyReload: scheduleReload,
  };
}
