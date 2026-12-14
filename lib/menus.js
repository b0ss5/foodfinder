// Fetches Cornell's menus, keeps a cached normalized copy (in memory and on disk).
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { normalizeFeed } from './normalize.js';

export function menuSource({ upstream, fixture, cacheFile, ttlMs }) {
  let cached = null; // { feed, body (gzipped JSON), at, index }
  let inflight = null;

  async function loadRaw() {
    if (fixture) return JSON.parse(await readFile(fixture, 'utf8'));
    const res = await fetch(upstream, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`upstream ${res.status}`);
    return res.json();
  }

  function remember(feed, at) {
    const json = JSON.stringify(feed);
    // hall id -> every dish it lists this week, for validating ratings
    const index = new Map(
      feed.halls.map((h) => [h.id, new Set(h.meals.flatMap((m) => m.stations.flatMap((s) => s.items)))]),
    );
    cached = { feed, body: gzipSync(json), at, index };
    return { json, cached };
  }

  async function refresh() {
    const { json, cached: c } = remember(normalizeFeed(await loadRaw()), Date.now());
    if (cacheFile) {
      mkdir(path.dirname(cacheFile), { recursive: true })
        .then(() => writeFile(cacheFile, json))
        .catch((err) => console.error('cache write failed:', err.message));
    }
    return c;
  }

  return async function get() {
    if (cached && Date.now() - cached.at < ttlMs) return cached;
    inflight ??= refresh().finally(() => (inflight = null));
    try {
      return await inflight;
    } catch (err) {
      console.error('menu refresh failed:', err.message);
      if (cached) return cached; // stale beats nothing
      if (!cacheFile) throw err;
      const json = await readFile(cacheFile, 'utf8'); // last good copy on disk
      return remember(JSON.parse(json), (await stat(cacheFile)).mtimeMs).cached;
    }
  };
}
