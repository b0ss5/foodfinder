// HTTP routes: the page, menus, accounts, reviews and ratings.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import { RATING } from './db.js';
import { hashPassword, verifyPassword, newToken, hashToken, USERNAME, validPassword } from './auth.js';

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

const COOKIE = 'cm_sid';
const YEAR = 365 * 24 * 3600;
const MAX_BODY = 16 * 1024;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function cookies(req) {
  const out = {};
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

async function readJson(req) {
  if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) {
    throw new HttpError(415, 'expected application/json');
  }
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BODY) throw new HttpError(413, 'too large');
    chunks.push(c);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw new HttpError(400, 'bad json');
  }
}

export function createApp({ db, getMenus, publicDir, secureCookies = false, trustProxy = false }) {
  let community = null;
  const attempts = new Map(); // ip -> { n, reset }

  const ipOf = (req) =>
    (trustProxy && String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim()) ||
    req.socket.remoteAddress;

  function limitLogin(req) {
    const ip = ipOf(req);
    const t = Date.now();
    const a = attempts.get(ip);
    if (!a || a.reset < t) attempts.set(ip, { n: 1, reset: t + 10 * 60_000 });
    else if (++a.n > 10) throw new HttpError(429, 'Too many tries. Wait a few minutes.');
  }

  function setSession(req, res, userId) {
    const token = newToken();
    db.addSession(hashToken(token), userId);
    const secure = secureCookies || req.headers['x-forwarded-proto'] === 'https';
    res.setHeader(
      'set-cookie',
      `${COOKIE}=${token}; Path=/; Max-Age=${YEAR}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`,
    );
  }

  function clearSession(req, res) {
    const t = cookies(req)[COOKIE];
    if (t) db.dropSession(hashToken(t));
    res.setHeader('set-cookie', `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`);
  }

  const currentUser = (req) => {
    const t = cookies(req)[COOKIE];
    return t ? db.sessionUser(hashToken(t)) : null;
  };

  // Writes need an account; an anonymous one is made on first write.
  function userFor(req, res) {
    const u = currentUser(req);
    if (u) return u;
    const id = db.createUser();
    setSession(req, res, id);
    return { id, username: null };
  }

  async function hallDishes(hallId) {
    const m = await getMenus();
    const dishes = m.index.get(hallId);
    if (!dishes) throw new HttpError(404, 'unknown dining hall');
    return dishes;
  }

  function json(req, res, status, data, extra = {}) {
    const body = JSON.stringify(data);
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra });
    res.end(req.method === 'HEAD' ? undefined : body);
  }

  function send(req, res, status, body, type, { gzipped = false, ...headers } = {}) {
    headers['content-type'] = type;
    if (gzipped) {
      headers.vary = 'accept-encoding';
      if (/\bgzip\b/.test(req.headers['accept-encoding'] ?? '')) headers['content-encoding'] = 'gzip';
      else body = gunzipSync(body);
    }
    res.writeHead(status, headers);
    res.end(req.method === 'HEAD' ? undefined : body);
  }

  async function serveStatic(req, res, pathname) {
    if (pathname === '/') pathname = '/index.html';
    const file = path.normalize(path.join(publicDir, pathname));
    if (!file.startsWith(publicDir + path.sep)) return send(req, res, 403, 'forbidden', 'text/plain');
    let data;
    try {
      data = await readFile(file);
    } catch {
      return send(req, res, 404, 'not found', 'text/plain');
    }
    const ext = path.extname(file);
    const type = TYPES[ext] ?? 'application/octet-stream';
    const text = /^text\/|javascript|svg|json/.test(type);
    return send(req, res, 200, text ? gzipSync(data) : data, type, {
      gzipped: text,
      'cache-control': ext === '.woff2' ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
  }

  const routes = {
    'GET /api/menus': async (req, res) => {
      const m = await getMenus();
      send(req, res, 200, m.body, 'application/json', { gzipped: true, 'cache-control': 'public, max-age=300' });
    },

    'GET /api/community': (req, res) => {
      if (!community || Date.now() - community.at > 30_000) community = { data: db.community(), at: Date.now() };
      json(req, res, 200, community.data);
    },

    'GET /api/me': (req, res) => {
      const u = currentUser(req);
      json(req, res, 200, u ? db.me(u.id) : { user: null, prefs: {}, reviews: {}, ratings: {} });
    },

    'POST /api/session': (req, res) => {
      const u = userFor(req, res);
      json(req, res, 200, db.me(u.id));
    },

    'PUT /api/me/prefs': async (req, res) => {
      const body = await readJson(req);
      const likes = Array.isArray(body.likes)
        ? [...new Set(body.likes.filter((s) => typeof s === 'string').map((s) => s.trim().slice(0, 120)))]
            .filter(Boolean)
            .slice(0, 100)
        : [];
      const kinds = Array.isArray(body.kinds) ? body.kinds.filter((k) => k === 'hall' || k === 'eatery') : ['hall', 'eatery'];
      const sort = body.sort === 'rated' ? 'rated' : 'likes';
      const u = userFor(req, res);
      db.setPrefs(u.id, { likes, kinds, sort });
      json(req, res, 200, { ok: true });
    },

    'PUT /api/reviews/:hall': async (req, res, hallId) => {
      await hallDishes(hallId);
      const body = await readJson(req);
      const stars = body.stars == null ? null : Number(body.stars);
      if (stars !== null && !(Number.isInteger(stars) && stars >= 1 && stars <= 5)) {
        throw new HttpError(400, 'stars must be 1-5');
      }
      const text = typeof body.body === 'string' ? body.body.slice(0, 4000) : '';
      const u = userFor(req, res);
      db.setReview(u.id, hallId, { stars, public: body.public === true, body: text });
      community = null;
      json(req, res, 200, { ok: true });
    },

    'PUT /api/ratings/:hall': async (req, res, hallId) => {
      const dishes = await hallDishes(hallId);
      const body = await readJson(req);
      const dish = typeof body.dish === 'string' ? body.dish : '';
      if (!dishes.has(dish)) throw new HttpError(400, 'not on this menu');
      const value = body.value == null ? null : RATING[body.value];
      if (body.value != null && value === undefined) throw new HttpError(400, 'value must be bad, good or fav');
      const u = userFor(req, res);
      db.setRating(u.id, hallId, dish, value);
      community = null;
      json(req, res, 200, { ok: true });
    },

    'POST /api/signup': async (req, res) => {
      const { username, password } = await readJson(req);
      if (!USERNAME.test(username ?? '')) throw new HttpError(400, 'Username: 3–24 letters, numbers, . _ -');
      if (!validPassword(password)) throw new HttpError(400, 'Password: at least 8 characters');
      limitLogin(req);
      let u = currentUser(req);
      if (u?.username) throw new HttpError(409, 'Already signed in');
      if (!u) u = userFor(req, res);
      if (!db.claim(u.id, username, hashPassword(password))) throw new HttpError(409, 'That username is taken');
      json(req, res, 200, db.me(u.id));
    },

    'POST /api/login': async (req, res) => {
      const { username, password } = await readJson(req);
      limitLogin(req);
      const acct = typeof username === 'string' ? db.findByUsername(username) : null;
      if (!acct || typeof password !== 'string' || !verifyPassword(password, acct.pass)) {
        throw new HttpError(401, 'Wrong username or password');
      }
      const prev = currentUser(req);
      if (prev && !prev.username) db.mergeInto(prev.id, acct.id);
      clearSession(req, res);
      setSession(req, res, acct.id);
      json(req, res, 200, db.me(acct.id));
    },

    'POST /api/logout': (req, res) => {
      clearSession(req, res);
      json(req, res, 200, { ok: true });
    },
  };

  return async function handle(req, res) {
    const { pathname } = new URL(req.url, 'http://x');
    const method = req.method === 'HEAD' ? 'GET' : req.method;
    try {
      let route = routes[`${method} ${pathname}`];
      let param;
      if (!route) {
        const m = pathname.match(/^\/api\/(reviews|ratings)\/(\d{1,9})$/);
        if (m) {
          route = routes[`${method} /api/${m[1]}/:hall`];
          param = Number(m[2]);
        }
      }
      if (route) return await route(req, res, param);
      if (pathname.startsWith('/api/')) throw new HttpError(404, 'not found');
      if (method !== 'GET') throw new HttpError(405, 'method not allowed');
      return await serveStatic(req, res, decodeURIComponent(pathname));
    } catch (err) {
      if (!(err instanceof HttpError)) console.error(err);
      if (res.headersSent) return res.end();
      const status = err instanceof HttpError ? err.status : 500;
      json(req, res, status, { error: err instanceof HttpError ? err.message : 'server error' });
    }
  };
}
