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

function slotsFor(descr, startTs) {
  const known = SLOTS_BY_MEAL[String(descr).trim().toLowerCase()];
  if (known) return known;
  // Unknown label: place it by start time (Ithaca local hour).
  const hour = Number(
    new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      hourCycle: 'h23',
      timeZone: 'America/New_York',
    }).format(new Date(startTs * 1000)),
  );
  if (hour < 10) return ['breakfast'];
  if (hour < 16) return ['lunch'];
  if (hour < 21) return ['dinner'];
  return ['late'];
}

export function shortName(name) {
  return String(name)
    .replace(/ Dining Room at .*$/i, '')
    .replace(/( House)? Dining Room$/i, '')
    .replace(/ Dining$/i, '')
    .trim();
}

export function normalizeFeed(raw) {
  const eateries = raw?.data?.eateries;
  if (!Array.isArray(eateries)) throw new Error('unexpected feed shape');

  const dates = new Set();
  const halls = [];

  for (const e of eateries) {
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
        if (!stations.length) continue;
        dates.add(day.date);
        meals.push({
          date: day.date,
          label: ev.descr,
          slots: slotsFor(ev.descr, ev.startTimestamp),
          start: ev.start,
          end: ev.end,
          startTs: ev.startTimestamp,
          endTs: ev.endTimestamp,
          stations,
        });
      }
    }
    if (!meals.length) continue;
    meals.sort((a, b) => a.startTs - b.startTs);
    halls.push({
      id: e.id,
      name: e.name,
      short: shortName(e.name),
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
