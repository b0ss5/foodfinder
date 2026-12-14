// Shared page state and a tiny change signal.
export const state = {
  feed: null,
  dishes: [],          // every dish name this week, for autocomplete
  likes: [],
  kinds: new Set(['hall', 'eatery']),
  sort: 'likes',
  date: null,
  slot: null,
  today: null,
  me: { user: null, prefs: {}, reviews: {}, ratings: {} },
  community: { halls: {}, dishes: {} },
};

const bus = new EventTarget();
export const onChange = (fn) => bus.addEventListener('change', fn);
export const changed = () => bus.dispatchEvent(new Event('change'));

export const VALUE = { bad: -1, good: 1, fav: 2 };
export const NAME_OF = { '-1': 'bad', 1: 'good', 2: 'fav' };

export const ratingOf = (hallId, dish) => state.me.ratings[hallId]?.[dish] ?? null;
export const ratingClass = (hallId, dish) => {
  const v = ratingOf(hallId, dish);
  return v == null ? '' : `r-${NAME_OF[v]}`;
};

export function favorites() {
  const out = [];
  for (const [hallId, dishes] of Object.entries(state.me.ratings)) {
    for (const [dish, v] of Object.entries(dishes)) if (v === 2) out.push({ hallId: Number(hallId), dish });
  }
  return out.sort((a, b) => a.dish.localeCompare(b.dish));
}

export const hallById = (id) => state.feed?.halls.find((h) => h.id === id);

export function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

export function icon(id, size = 20) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', `#${id}`);
  svg.append(use);
  return svg;
}
