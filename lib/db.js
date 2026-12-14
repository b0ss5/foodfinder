// Accounts, sessions, hall reviews and food ratings, in SQLite.
import { DatabaseSync } from 'node:sqlite';

export const RATING = { bad: -1, good: 1, fav: 2 };
const VALUES = new Set(Object.values(RATING));

const SCHEMA = `
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (
  id       INTEGER PRIMARY KEY,
  username TEXT UNIQUE COLLATE NOCASE,
  pass     TEXT,
  prefs    TEXT NOT NULL DEFAULT '{}',
  created  INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token   TEXT PRIMARY KEY,           -- sha256 of the cookie value
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS reviews (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  hall_id INTEGER NOT NULL,
  stars   INTEGER CHECK (stars BETWEEN 1 AND 5),
  public  INTEGER NOT NULL DEFAULT 0,
  body    TEXT NOT NULL DEFAULT '',   -- private, never leaves the owner's account
  updated INTEGER NOT NULL,
  PRIMARY KEY (user_id, hall_id)
);
CREATE TABLE IF NOT EXISTS ratings (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  hall_id INTEGER NOT NULL,
  dish    TEXT NOT NULL,
  value   INTEGER NOT NULL,           -- -1 bad, 1 good, 2 favorite
  updated INTEGER NOT NULL,
  PRIMARY KEY (user_id, hall_id, dish)
);
CREATE INDEX IF NOT EXISTS ratings_dish ON ratings(dish);
`;

const now = () => Math.floor(Date.now() / 1000);

function parsePrefs(json) {
  try {
    const p = JSON.parse(json);
    return p && typeof p === 'object' ? p : {};
  } catch {
    return {};
  }
}

export function openDb(file = ':memory:') {
  const db = new DatabaseSync(file);
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);

  const q = {
    createUser: db.prepare('INSERT INTO users (created) VALUES (?)'),
    user: db.prepare('SELECT id, username, pass, prefs FROM users WHERE id = ?'),
    byName: db.prepare('SELECT id, username, pass FROM users WHERE username = ?'),
    setCreds: db.prepare('UPDATE users SET username = ?, pass = ? WHERE id = ? AND username IS NULL'),
    setPrefs: db.prepare('UPDATE users SET prefs = ? WHERE id = ?'),
    deleteUser: db.prepare('DELETE FROM users WHERE id = ?'),
    addSession: db.prepare('INSERT INTO sessions (token, user_id, created) VALUES (?, ?, ?)'),
    session: db.prepare(
      'SELECT u.id, u.username FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?',
    ),
    dropSession: db.prepare('DELETE FROM sessions WHERE token = ?'),
    reviews: db.prepare('SELECT hall_id, stars, public, body FROM reviews WHERE user_id = ?'),
    upsertReview: db.prepare(`
      INSERT INTO reviews (user_id, hall_id, stars, public, body, updated) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (user_id, hall_id) DO UPDATE SET
        stars = excluded.stars, public = excluded.public, body = excluded.body, updated = excluded.updated`),
    ratings: db.prepare('SELECT hall_id, dish, value FROM ratings WHERE user_id = ?'),
    upsertRating: db.prepare(`
      INSERT INTO ratings (user_id, hall_id, dish, value, updated) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (user_id, hall_id, dish) DO UPDATE SET value = excluded.value, updated = excluded.updated`),
    dropRating: db.prepare('DELETE FROM ratings WHERE user_id = ? AND hall_id = ? AND dish = ?'),
    moveReviews: db.prepare(
      'INSERT OR IGNORE INTO reviews SELECT ?, hall_id, stars, public, body, updated FROM reviews WHERE user_id = ?',
    ),
    moveRatings: db.prepare(
      'INSERT OR IGNORE INTO ratings SELECT ?, hall_id, dish, value, updated FROM ratings WHERE user_id = ?',
    ),
    hallStars: db.prepare(
      'SELECT hall_id, AVG(stars) AS avg, COUNT(*) AS n FROM reviews WHERE public = 1 AND stars IS NOT NULL GROUP BY hall_id',
    ),
    dishScores: db.prepare('SELECT dish, SUM(value) AS score, COUNT(*) AS n FROM ratings GROUP BY dish'),
  };

  const tx = (fn) => {
    db.exec('BEGIN');
    try {
      const r = fn();
      db.exec('COMMIT');
      return r;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  };

  return {
    close: () => db.close(),

    createUser: () => Number(q.createUser.run(now()).lastInsertRowid),
    findByUsername: (name) => q.byName.get(name) ?? null,

    // Gives an anonymous account a username + password. False if taken.
    claim(userId, username, passHash) {
      if (q.byName.get(username)) return false;
      return q.setCreds.run(username, passHash, userId).changes === 1;
    },

    addSession: (tokenHash, userId) => q.addSession.run(tokenHash, userId, now()),
    sessionUser: (tokenHash) => q.session.get(tokenHash) ?? null,
    dropSession: (tokenHash) => q.dropSession.run(tokenHash),

    me(userId) {
      const u = q.user.get(userId);
      if (!u) return null;
      const reviews = {};
      for (const r of q.reviews.all(userId)) {
        reviews[r.hall_id] = { stars: r.stars, public: !!r.public, body: r.body };
      }
      const ratings = {};
      for (const r of q.ratings.all(userId)) (ratings[r.hall_id] ??= {})[r.dish] = r.value;
      return { user: { id: u.id, username: u.username }, prefs: parsePrefs(u.prefs), reviews, ratings };
    },

    setPrefs: (userId, prefs) => q.setPrefs.run(JSON.stringify(prefs), userId),

    setReview(userId, hallId, { stars, public: pub, body }) {
      q.upsertReview.run(userId, hallId, stars ?? null, pub ? 1 : 0, body ?? '', now());
    },

    setRating(userId, hallId, dish, value) {
      if (value == null) return q.dropRating.run(userId, hallId, dish);
      if (!VALUES.has(value)) throw new Error('bad rating');
      q.upsertRating.run(userId, hallId, dish, value, now());
    },

    // Signing in from an anonymous session: keep what was done before, without
    // overwriting anything the account already had.
    mergeInto(fromId, toId) {
      if (fromId === toId) return;
      tx(() => {
        const from = q.user.get(fromId);
        const to = q.user.get(toId);
        if (!from || !to || from.username) return;
        q.moveReviews.run(toId, fromId);
        q.moveRatings.run(toId, fromId);
        const a = parsePrefs(to.prefs);
        const b = parsePrefs(from.prefs);
        const likes = [...new Set([...(a.likes ?? []), ...(b.likes ?? [])])];
        q.setPrefs.run(JSON.stringify({ ...b, ...a, likes }), toId);
        q.deleteUser.run(fromId);
      });
    },

    community() {
      const halls = {};
      for (const r of q.hallStars.all()) halls[r.hall_id] = { avg: Math.round(r.avg * 10) / 10, n: r.n };
      const dishes = {};
      for (const r of q.dishScores.all()) dishes[r.dish] = { score: r.score, n: r.n };
      return { halls, dishes };
    },
  };
}
