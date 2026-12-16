/**
 * OutageZero — Zero-Dependency Local Dev Server
 * Loads `.env.local`, serves static files, and routes `/api/investigate` + `/api/eval-results`.
 */

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import investigateHandler from '../api/investigate.js';
import evalResultsHandler from '../api/eval-results.js';
import probeUrlHandler from '../api/probe-url.js';

const ROOT = process.cwd();
const PORT = Number(process.env.PORT || 3010);

// Load .env.local if present
const envPath = path.join(ROOT, '.env.local');
if (fs.existsSync(envPath)) {
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (!(key in process.env)) process.env[key] = val;
  }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon'
};

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const pathname = urlObj.pathname;

  if (pathname === '/api/investigate') {
    await investigateHandler(req, res);
    return;
  }
  if (pathname === '/api/eval-results') {
    evalResultsHandler(req, res);
    return;
  }
  if (pathname === '/api/probe-url') {
    await probeUrlHandler(req, res);
    return;
  }

  let relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  relPath = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, '');

  const filePath = path.join(ROOT, relPath);
  if (!filePath.startsWith(ROOT) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('Not Found');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  res.statusCode = 200;
  res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
  fs.createReadStream(filePath).pipe(res);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`OutageZero dev server listening on http://127.0.0.1:${PORT}`);
});
