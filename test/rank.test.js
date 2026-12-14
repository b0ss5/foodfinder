import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeFeed, shortName } from '../lib/normalize.js';
import { rankHalls, defaultView } from '../public/js/rank.js';

const raw = JSON.parse(readFileSync(new URL('./fixtures/eateries.json', import.meta.url)));
const feed = normalizeFeed(raw);
const DATE = '2026-12-16';

test('normalize keeps dining halls with menus and BRB eateries', () => {
  assert.deepEqual(feed.halls.map((h) => [h.id, h.kind]), [
    [1, 'hall'], [2, 'hall'], [3, 'hall'], [4, 'hall'], [5, 'hall'], [6, 'hall'],
    [8, 'eatery'], [10, 'eatery'],
  ]);
  assert.deepEqual(feed.dates, [DATE]);
  const both = feed.halls.find((h) => h.id === 1);
  assert.equal(both.short, 'Both Exact');
  assert.deepEqual(both.meals[0].slots, ['dinner']);
});

test('short names', () => {
  assert.equal(shortName('Becker House Dining Room'), 'Becker');
  assert.equal(shortName("Jansen's Dining Room at Bethe House"), "Jansen's");
  assert.equal(shortName('Morrison Dining'), 'Morrison');
  assert.equal(shortName('104West!'), '104West!');
});

test('one like: exact halls first, similar second, rest after', () => {
  const { ranked } = rankHalls(feed, DATE, 'dinner', ['smoked gouda mac n cheese']);
  const order = ranked.map((r) => [r.hall.id, r.tier]);
  assert.deepEqual(order.slice(0, 2).map((o) => o[1]), [1, 1]);
  assert.deepEqual(new Set(order.slice(0, 2).map((o) => o[0])), new Set([1, 2]));
  assert.deepEqual(new Set(order.slice(2, 4).map((o) => o[0])), new Set([3, 4]));
  assert.deepEqual(order.slice(2, 4).map((o) => o[1]), [2, 2]);
  assert.deepEqual(order[4], [5, 3]);
});

test('two likes: both exact > exact + similar > both similar > one similar > none', () => {
  const { ranked, closed } = rankHalls(feed, DATE, 'dinner', [
    'smoked gouda mac n cheese',
    'steamed baby carrots',
  ]);
  assert.deepEqual(ranked.map((r) => r.hall.id), [1, 2, 3, 4, 5]);
  assert.deepEqual(ranked.map((r) => r.tier), [1, 1, 2, 2, 3]);
  // a carrot on the condiment bar does not count as "similar"
  assert.equal(ranked[4].hits.length, 0);
  assert.deepEqual(closed.filter((h) => h.kind === 'hall').map((h) => h.id), [6]);
});

test('hits list exact matches before similar ones', () => {
  const { ranked } = rankHalls(feed, DATE, 'dinner', ['smoked gouda mac n cheese', 'steamed baby carrots']);
  const gouda = ranked.find((r) => r.hall.id === 2);
  assert.deepEqual(gouda.hits.map((h) => [h.name, h.level]), [
    ['Smoked Gouda Macaroni & Cheese', 2],
    ['Roasted Carrots', 1],
  ]);
});

test('no likes: every open place, halls before eateries, no tiers', () => {
  const { ranked, closed } = rankHalls(feed, DATE, 'lunch', []);
  assert.deepEqual(ranked.map((r) => [r.hall.id, r.tier]), [[6, 0], [8, 0]]);
  assert.ok(closed.some((h) => h.id === 10));
});

test('eateries use their fixed item list during open hours', () => {
  const cafe = feed.halls.find((h) => h.id === 8);
  assert.deepEqual(cafe.meals[0].slots, ['breakfast', 'lunch']);
  assert.deepEqual(cafe.meals[0].stations.map((s) => s.name), ['Bakery', 'Coffee']);
  const { ranked } = rankHalls(feed, DATE, 'breakfast', ['smoked gouda mac n cheese']);
  assert.deepEqual(ranked.map((r) => [r.hall.id, r.tier]), [[8, 2]]);
  const { ranked: dinner } = rankHalls(feed, DATE, 'dinner', []);
  assert.ok(!dinner.some((r) => r.hall.id === 8));
});

test('opens on the meal being served now', () => {
  const dinnerStart = raw.data.eateries[0].operatingHours[0].events[0].startTimestamp;
  assert.deepEqual(defaultView(feed, dinnerStart + 60), { date: DATE, slot: 'dinner' });
  assert.deepEqual(defaultView(feed, dinnerStart - 20000), { date: DATE, slot: 'lunch' });
});

test('rating sort: halls serving the best-rated dishes first', async () => {
  const { rankByRatings } = await import('../public/js/rank.js');
  const scores = {
    'Hamburger': { score: 5, n: 3 },
    'Chipotle Macaroni & Cheese': { score: 2, n: 1 },
    'Roasted Carrots': { score: -3, n: 3 },
  };
  const { ranked } = rankByRatings(feed, DATE, 'dinner', scores, { 5: { avg: 5, n: 1 } });
  const ids = ranked.map((r) => r.hall.id);
  // 4 and 5 both serve the well-rated hamburger; 5 wins the tie on public stars
  assert.deepEqual(ids.slice(0, 3), [5, 4, 3]);
  assert.equal(ranked.find((r) => r.hall.id === 2).tier, 3); // only a badly rated dish
  assert.deepEqual(ranked[0].rated.map((d) => d.name), ['Hamburger']);
});
