// Ranks dining halls for one day + meal against a list of liked foods.
import { compileLike, matchLevel, EXACT, SIMILAR, NONE } from './match.js';

export const SLOTS = ['breakfast', 'lunch', 'dinner', 'late'];

// Stations whose items only "count" if you named them exactly.
const SIDE_STATION = /condiment|topping|beverage|dressing/i;

const POINTS = { [EXACT]: 10, [SIMILAR]: 3, [NONE]: 0 };

export function servicesFor(hall, date, slot) {
  return hall.meals.filter((m) => m.date === date && m.slots.includes(slot));
}

export function rankHalls(feed, date, slot, likes) {
  const compiled = likes.map(compileLike).filter((l) => l.all.length);
  const ranked = [];
  const closed = [];

  for (const hall of feed.halls) {
    const services = servicesFor(hall, date, slot);
    const dishes = [];
    const seen = new Set();
    for (const s of services) {
      for (const st of s.stations) {
        for (const name of st.items) {
          if (seen.has(name)) continue;
          seen.add(name);
          dishes.push({ name, station: st.name });
        }
      }
    }
    if (!services.length) {
      closed.push(hall);
      continue;
    }

    let score = 0;
    let exactLikes = 0;
    let similarLikes = 0;
    const hitLevel = new Map();
    for (const like of compiled) {
      let best = NONE;
      for (const d of dishes) {
        let lvl = matchLevel(like, d.name);
        if (lvl === SIMILAR && SIDE_STATION.test(d.station)) lvl = NONE;
        if (lvl === NONE) continue;
        if (lvl > (hitLevel.get(d.name) ?? NONE)) hitLevel.set(d.name, lvl);
        if (lvl > best) best = lvl;
      }
      score += POINTS[best];
      if (best === EXACT) exactLikes++;
      else if (best === SIMILAR) similarLikes++;
    }

    const hits = [...hitLevel]
      .map(([name, level]) => ({ name, level }))
      .sort((a, b) => b.level - a.level || a.name.localeCompare(b.name));

    ranked.push({
      hall,
      services,
      dishes,
      hits,
      score,
      exactLikes,
      similarLikes,
      tier: !compiled.length ? 0 : exactLikes ? 1 : similarLikes ? 2 : 3,
    });
  }

  ranked.sort(
    (a, b) =>
      b.score - a.score ||
      b.hits.length - a.hits.length ||
      (a.hall.kind === 'hall' ? 0 : 1) - (b.hall.kind === 'hall' ? 0 : 1) ||
      a.hall.short.localeCompare(b.hall.short),
  );
  closed.sort((a, b) => a.short.localeCompare(b.short));
  return { ranked, closed };
}

// The meal to open on: whatever is being served now, else the next one.
export function defaultView(feed, nowSec) {
  let best = null;
  // Dining hall meal times decide; cafe hours span too much of the day.
  const halls = feed.halls.some((h) => h.kind === 'hall')
    ? feed.halls.filter((h) => h.kind === 'hall')
    : feed.halls;
  for (const hall of halls) {
    for (const m of hall.meals) {
      if (m.endTs <= nowSec) continue;
      if (!best || m.endTs < best.endTs) best = m;
    }
  }
  if (!best) return { date: feed.dates[0], slot: 'dinner' };
  const slot = SLOTS.find((s) => best.slots.includes(s)) ?? 'dinner';
  return { date: best.date, slot };
}
