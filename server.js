// checkmenu server. Configuration is all environment variables (see README).
import http from 'node:http';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './lib/db.js';
import { menuSource } from './lib/menus.js';
import { createApp } from './lib/app.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DATA = process.env.DATA_DIR || path.join(ROOT, 'data');
const PORT = Number(process.env.PORT) || 3000;
const FIXTURE = process.env.FIXTURE;

mkdirSync(DATA, { recursive: true });
const db = openDb(path.join(DATA, 'checkmenu.db'));
const getMenus = menuSource({
  upstream: process.env.UPSTREAM_URL || 'https://admin-now.dining.cornell.edu/api/1.0/dining/eateries.json',
  fixture: FIXTURE,
  cacheFile: path.join(DATA, 'menus.json'),
  ttlMs: (Number(process.env.CACHE_MINUTES) || 20) * 60_000,
});

const handle = createApp({
  db,
  getMenus,
  publicDir: path.join(ROOT, 'public'),
  secureCookies: process.env.COOKIE_SECURE === '1',
  trustProxy: process.env.TRUST_PROXY === '1',
});

http.createServer(handle).listen(PORT, () => {
  console.log(`checkmenu on http://localhost:${PORT}${FIXTURE ? ` (fixture: ${FIXTURE})` : ''}`);
});
