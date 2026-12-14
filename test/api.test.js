import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from '../lib/db.js';
import { menuSource } from '../lib/menus.js';
import { createApp } from '../lib/app.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
let server, base, db;

before(async () => {
  db = openDb(':memory:');
  const getMenus = menuSource({ fixture: path.join(ROOT, 'test/fixtures/eateries.json'), ttlMs: 60_000 });
  server = http.createServer(createApp({ db, getMenus, publicDir: path.join(ROOT, 'public') }));
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

// A tiny cookie-keeping client, one per simulated browser.
function browser() {
  let cookie = '';
  return async (method, url, body) => {
    const res = await fetch(base + url, {
      method,
      headers: { ...(cookie && { cookie }), ...(body && { 'content-type': 'application/json' }) },
      body: body && JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, data: await res.json().catch(() => null) };
  };
}

test('no account until something is saved', async () => {
  const b = browser();
  const me = await b('GET', '/api/me');
  assert.equal(me.data.user, null);
  assert.equal((await b('PUT', '/api/me/prefs', { likes: ['bagel', 'bagel', ' '], kinds: ['hall'] })).status, 200);
  const after = await b('GET', '/api/me');
  assert.equal(after.data.user.username, null);
  assert.deepEqual(after.data.prefs, { likes: ['bagel'], kinds: ['hall'], sort: 'likes' });
});

test('reviews: stars public, notes private, food ratings validated', async () => {
  const b = browser();
  assert.equal((await b('PUT', '/api/reviews/1', { stars: 4, public: true, body: 'my notes' })).status, 200);
  assert.equal((await b('PUT', '/api/reviews/1', { stars: 9 })).status, 400);
  assert.equal((await b('PUT', '/api/reviews/999', { stars: 3 })).status, 404);
  assert.equal((await b('PUT', '/api/ratings/1', { dish: 'Smoked Gouda Macaroni & Cheese', value: 'fav' })).status, 200);
  assert.equal((await b('PUT', '/api/ratings/1', { dish: 'Not A Real Dish', value: 'good' })).status, 400);
  assert.equal((await b('PUT', '/api/ratings/1', { dish: 'Simply Steamed Baby Carrots', value: 'meh' })).status, 400);

  const me = (await b('GET', '/api/me')).data;
  assert.deepEqual(me.reviews['1'], { stars: 4, public: true, body: 'my notes' });
  assert.deepEqual(me.ratings['1'], { 'Smoked Gouda Macaroni & Cheese': 2 });

  const other = browser();
  const c = (await other('GET', '/api/community')).data;
  assert.equal(c.halls['1'].avg, 4);
  assert.equal(c.dishes['Smoked Gouda Macaroni & Cheese'].score, 2);
  assert.ok(!JSON.stringify(c).includes('my notes'));
  assert.equal((await other('GET', '/api/me')).data.reviews['1'], undefined);
});

test('private stars are not counted publicly; clearing a rating removes it', async () => {
  const b = browser();
  await b('PUT', '/api/reviews/2', { stars: 1, public: false });
  await b('PUT', '/api/ratings/2', { dish: 'Roasted Carrots', value: 'bad' });
  await b('PUT', '/api/ratings/2', { dish: 'Roasted Carrots', value: null });
  const c = (await b('GET', '/api/community')).data;
  assert.equal(c.halls['2'], undefined);
  assert.equal(c.dishes['Roasted Carrots'], undefined);
});

test('sign up keeps anonymous data; sign in elsewhere merges', async () => {
  const phone = browser();
  await phone('PUT', '/api/reviews/3', { stars: 5 });
  const up = await phone('POST', '/api/signup', { username: 'bigred', password: 'hunter2hunter2' });
  assert.equal(up.status, 200);
  assert.equal(up.data.user.username, 'bigred');
  assert.equal(up.data.reviews['3'].stars, 5);
  assert.equal((await browser()('POST', '/api/signup', { username: 'BIGRED', password: 'whatever123' })).status, 409);

  const laptop = browser();
  await laptop('PUT', '/api/me/prefs', { likes: ['pierogi'] });
  await laptop('PUT', '/api/reviews/4', { stars: 2 });
  assert.equal((await laptop('POST', '/api/login', { username: 'bigred', password: 'nope' })).status, 401);
  const inn = await laptop('POST', '/api/login', { username: 'bigred', password: 'hunter2hunter2' });
  assert.equal(inn.status, 200);
  assert.equal(inn.data.reviews['3'].stars, 5);
  assert.equal(inn.data.reviews['4'].stars, 2);
  assert.deepEqual(inn.data.prefs.likes, ['pierogi']);

  await laptop('POST', '/api/logout');
  assert.equal((await laptop('GET', '/api/me')).data.user, null);
});

test('writes must be JSON', async () => {
  const res = await fetch(base + '/api/reviews/1', { method: 'PUT', body: 'stars=5', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  assert.equal(res.status, 415);
});
