// checkmenu server: serves the page and a cached copy of Cornell's menus.
import http from 'node:http';
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync, gunzipSync } from 'node:zlib';
import { normalizeFeed } from './lib/normalize.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const CACHE_FILE = path.join(ROOT, 'data', 'menus.json');

const PORT = Number(process.env.PORT) || 3000;
const UPSTREAM =
  process.env.UPSTREAM_URL ||
  'https://admin-now.dining.cornell.edu/api/1.0/dining/eateries.json';
// FIXTURE=path/to/eateries.json serves a saved copy instead of fetching.
const FIXTURE = process.env.FIXTURE;
const TTL_MS = (Number(process.env.CACHE_MINUTES) || 20) * 60_000;

let cached = null; // { body: Buffer (gzipped JSON), at: ms }
let inflight = null;

async function loadRaw() {
  if (FIXTURE) return JSON.parse(await readFile(FIXTURE, 'utf8'));
  const res = await fetch(UPSTREAM, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`upstream ${res.status}`);
  return res.json();
}

async function refresh() {
  const feed = normalizeFeed(await loadRaw());
  const json = JSON.stringify(feed);
  cached = { body: gzipSync(json), at: Date.now() };
  mkdir(path.dirname(CACHE_FILE), { recursive: true })
    .then(() => writeFile(CACHE_FILE, json))
    .catch((err) => console.error('cache write failed:', err.message));
  return cached;
}

async function getMenus() {
  if (cached && Date.now() - cached.at < TTL_MS) return cached;
  inflight ??= refresh().finally(() => (inflight = null));
  try {
    return await inflight;
  } catch (err) {
    console.error('menu refresh failed:', err.message);
    if (cached) return cached; // stale beats nothing
    const json = await readFile(CACHE_FILE, 'utf8'); // last good copy on disk
    cached = { body: gzipSync(json), at: (await stat(CACHE_FILE)).mtimeMs };
    return cached;
  }
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
};

function send(req, res, status, body, type, extra = {}) {
  const zipped = Buffer.isBuffer(body) && extra.gzipped;
  delete extra.gzipped;
  const headers = { 'content-type': type, ...extra };
  if (zipped) {
    if (/\bgzip\b/.test(req.headers['accept-encoding'] ?? '')) {
      headers['content-encoding'] = 'gzip';
    } else {
      body = gunzipSync(body);
    }
    headers.vary = 'accept-encoding';
  }
  res.writeHead(status, headers);
  res.end(req.method === 'HEAD' ? undefined : body);
}

async function serveStatic(req, res, pathname) {
  if (pathname === '/') pathname = '/index.html';
  const file = path.normalize(path.join(PUBLIC, pathname));
  if (!file.startsWith(PUBLIC + path.sep)) return send(req, res, 403, 'forbidden', 'text/plain');
  try {
    const data = await readFile(file);
    const ext = path.extname(file);
    const longCache = ext === '.woff2';
    const text = /^text\/|javascript|svg|json/.test(TYPES[ext] ?? '');
    return send(req, res, 200, text ? gzipSync(data) : data, TYPES[ext] ?? 'application/octet-stream', {
      gzipped: text,
      'cache-control': longCache ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
  } catch {
    return send(req, res, 404, 'not found', 'text/plain');
  }
}

const server = http.createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://x');
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return send(req, res, 405, 'method not allowed', 'text/plain');
  }
  if (pathname === '/api/menus') {
    try {
      const m = await getMenus();
      return send(req, res, 200, m.body, 'application/json', {
        gzipped: true,
        'cache-control': 'public, max-age=300',
      });
    } catch (err) {
      console.error(err);
      return send(req, res, 502, JSON.stringify({ error: 'menus unavailable' }), 'application/json');
    }
  }
  return serveStatic(req, res, decodeURIComponent(pathname));
});

server.listen(PORT, () => {
  console.log(`checkmenu on http://localhost:${PORT}${FIXTURE ? ` (fixture: ${FIXTURE})` : ''}`);
});
