#!/usr/bin/env node
import http from 'node:http';
import { createReadStream, promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const port = Number(process.env.PORT || process.argv[2] || 4321);
const host = process.env.HOST || '127.0.0.1';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

async function statOrNull(filePath) {
  try {
    return await fs.stat(filePath);
  } catch {
    return null;
  }
}

async function sendFile(req, res, filePath, statusCode, logLine) {
  const stat = await statOrNull(filePath);
  if (!stat || !stat.isFile()) {
    res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Internal Server Error');
    return;
  }
  const type = MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
  res.writeHead(statusCode, {
    'content-type': type,
    'content-length': stat.size,
    'cache-control': 'no-cache',
  });
  logLine(res.statusCode);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = createReadStream(filePath);
  stream.on('error', () => {
    res.destroy();
  });
  stream.pipe(res);
}

const server = http.createServer(async (req, res) => {
  const started = Date.now();
  const method = req.method || 'GET';
  const logLine = (status) => {
    console.log(`${status} ${method} ${req.url} ${Date.now() - started}ms`);
  };

  try {
    if (method !== 'GET' && method !== 'HEAD') {
      res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8', allow: 'GET, HEAD' });
      res.end('Method Not Allowed');
      logLine(405);
      return;
    }

    if (method === 'GET') {
      const indexStat = await statOrNull(path.join(dist, 'index.html'));
      if (!indexStat) {
        res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('还没有构建产物，请先运行 npm run build（或 npm run dev）。');
        logLine(503);
        return;
      }
    }

    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Bad Request');
      logLine(400);
      return;
    }

    const filePath = path.resolve(dist, `.${pathname}`);
    if (filePath !== dist && !filePath.startsWith(`${dist}${path.sep}`)) {
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      logLine(403);
      return;
    }

    const stat = await statOrNull(filePath);
    if (stat?.isDirectory()) {
      if (!url.pathname.endsWith('/')) {
        res.writeHead(301, { location: `${url.pathname}/${url.search}` });
        res.end();
        logLine(301);
        return;
      }
      const indexPath = path.join(filePath, 'index.html');
      const indexStat = await statOrNull(indexPath);
      if (indexStat?.isFile()) {
        await sendFile(req, res, indexPath, 200, logLine);
        return;
      }
    } else if (stat?.isFile()) {
      await sendFile(req, res, filePath, 200, logLine);
      return;
    }

    const notFoundPath = path.join(dist, '404.html');
    const notFoundStat = await statOrNull(notFoundPath);
    if (notFoundStat?.isFile()) {
      await sendFile(req, res, notFoundPath, 404, logLine);
      return;
    }
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    logLine(404);
  } catch (error) {
    console.error(error);
    if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Internal Server Error');
    logLine(500);
  }
});

server.listen(port, host, () => {
  console.log(`BB 预览已启动：http://localhost:${port}/`);
  console.log('按 Ctrl+C 停止（内容来自 dist/，修改后请重新 npm run build）。');
});
