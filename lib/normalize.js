// Turns Cornell Dining's eateries.json into the compact shape the page uses.

const SLOTS_BY_MEAL = {
  breakfast: ['breakfast'],
  brunch: ['breakfast', 'lunch'],
  lunch: ['lunch'],
  'late lunch': ['lunch'],
  dinner: ['dinner'],
  'late night': ['late'],
  'available all day': ['breakfast', 'lunch', 'dinner', 'late'],
};

// Ithaca-local hour as a fraction, e.g. 17.5 for 5:30pm.
function localHour(ts) {
  const parts = new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: 'numeric',
    hourCycle: 'h23',
    timeZone: 'America/New_York',
  }).formatToParts(new Date(ts * 1000));
  const get = (t) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return get('hour') + get('minute') / 60;
}

const WINDOWS = [
  ['breakfast', 6, 10.5],
  ['lunch', 10.5, 16],
  ['dinner', 16, 21],
  ['late', 21, 27],
];

// Slots an open-hours block overlaps: a cafe open 8am-3pm is breakfast + lunch.
function slotsByHours(startTs, endTs) {
  const s = localHour(startTs);
  const e = s + (endTs - startTs) / 3600;
  const out = WINDOWS.filter(([, a, b]) => s < b && e > a).map(([k]) => k);
  return out.length ? out : ['lunch'];
}

function slotsFor(descr, startTs, endTs) {
  return SLOTS_BY_MEAL[String(descr).trim().toLowerCase()] ?? slotsByHours(startTs, endTs);
}

export function shortName(name) {
  return String(name)
    .replace(/ Dining Room at .*$/i, '')
    .replace(/( House)? Dining Room$/i, '')
    .replace(/ Dining$/i, '')
    .trim();
}

// 'hall' = all-you-care-to-eat dining room (swipes)
// 'eatery' = everything else that takes BRBs (Meal Plan - Debit)
export function kindOf(e) {
  const types = (e.eateryTypes ?? []).map((t) => String(t.descr).toLowerCase());
  if (types.includes('dining room')) return 'hall';
  const pays = (e.payMethods ?? []).map((p) => String(p.descrshort ?? p.descr).toLowerCase());
  if (pays.some((p) => p.includes('meal plan - debit') || p.includes('brb'))) return 'eatery';
  return null;
}

function fixedStations(e) {
  const by = new Map();
  for (const it of e.diningItems ?? []) {
    const name = String(it.item ?? '').trim();
    if (!name) continue;
    const cat = String(it.category ?? '').trim() || 'Menu';
    if (!by.has(cat)) by.set(cat, []);
    if (!by.get(cat).includes(name)) by.get(cat).push(name);
  }
  return [...by].map(([name, items]) => ({ name, items }));
}

export function normalizeFeed(raw) {
  const eateries = raw?.data?.eateries;
  if (!Array.isArray(eateries)) throw new Error('unexpected feed shape');

  const dates = new Set();
  const halls = [];

  for (const e of eateries) {
    const kind = kindOf(e);
    if (!kind) continue;
    const fixed = fixedStations(e);
    const meals = [];
    for (const day of e.operatingHours ?? []) {
      for (const ev of day.events ?? []) {
        const stations = (ev.menu ?? [])
          .map((m) => ({
            name: String(m.category ?? '').trim(),
            items: (m.items ?? [])
              .map((it) => String(it.item ?? '').replace(/\s+/g, ' ').trim())
              .filter(Boolean),
          }))
          .filter((s) => s.items.length);
        const daily = stations.length > 0;
        // Dining halls without a posted menu for this meal are skipped;
        // eateries list the same items whenever they are open.
        if (!daily && kind === 'hall') continue;
        dates.add(day.date);
        meals.push({
          date: day.date,
          label: ev.descr || 'Open',
          slots: daily
            ? slotsFor(ev.descr, ev.startTimestamp, ev.endTimestamp)
            : slotsByHours(ev.startTimestamp, ev.endTimestamp),
          start: ev.start,
          end: ev.end,
          startTs: ev.startTimestamp,
          endTs: ev.endTimestamp,
          stations: daily ? stations : fixed,
        });
      }
    }
    if (!meals.length && kind === 'hall') continue;
    meals.sort((a, b) => a.startTs - b.startTs);
    halls.push({
      id: e.id,
      name: e.name,
      short: shortName(e.name),
      kind,
      area: e.campusArea?.descrshort ?? '',
      lat: e.latitude ?? e.coordinates?.latitude ?? null,
      lng: e.longitude ?? e.coordinates?.longitude ?? null,
      meals,
    });
  }

  return {
    generatedAt: Math.floor(Date.now() / 1000),
    dates: [...dates].sort(),
    halls,
  };
}
