// Food-name matching. Shared by the browser and the tests.
//
// A "like" is free text ("smoked gouda mac n cheese"). Against a dish it
// matches at one of two levels:
//   EXACT   - every meaningful word of the like is in the dish
//   SIMILAR - the like's core food (its head noun) is in the dish
// "smoked gouda mac n cheese" -> core "mac and cheese"
// "steamed baby carrots"      -> core "carrot"

export const NONE = 0;
export const SIMILAR = 1;
export const EXACT = 2;

const STOP = new Set(['a', 'an', 'the', 'of', 'in', 'on', 'or', 'style', 'w']);

// Spellings that should count as the same word.
const SYNONYMS = {
  macaroni: 'mac',
  parm: 'parmesan',
  parmigiana: 'parmesan',
  bbq: 'barbecue',
  barbeque: 'barbecue',
  pierogy: 'pierogi',
  perogi: 'pierogi',
  donut: 'doughnut',
  chickn: 'chicken',
  cheesesteak: 'cheese steak',
  homefry: 'home fry',
  stirfry: 'stir fry',
};

// Two-word foods whose last word alone would mean something else.
const COMPOUNDS = new Set([
  'ice cream', 'grilled cheese', 'french toast', 'french fry', 'home fry',
  'hot dog', 'corn dog', 'hash brown', 'sweet potato', 'egg roll',
  'spring roll', 'pad thai', 'fried rice', 'stir fry', 'lo mein',
  'chow mein', 'sloppy joe', 'pot pie', 'pot roast', 'bok choy',
  'cream cheese', 'sour cream', 'soft serve', 'frozen yogurt',
  'cheese steak', 'green bean', 'black bean', 'brussel sprout',
  'apple pie', 'egg salad', 'tuna salad', 'chicken salad', 'potato salad',
  'pasta salad', 'fruit salad', 'cinnamon roll', 'meat loaf',
]);

function singular(w) {
  if (w.length < 4 || /(ss|us|is)$/.test(w)) return w;
  if (w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (/(ches|shes|xes|zes|oes)$/.test(w)) return w.slice(0, -2);
  if (w.endsWith('s')) return w.slice(0, -1);
  return w;
}

// Ordered word list, "and" kept so "mac and cheese" stays recognisable.
export function words(text) {
  const s = String(text)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/w\//g, ' with ')
    .replace(/['’]/g, '')
    .replace(/[&+]/g, ' and ');
  const out = [];
  for (let w of s.split(/[^a-z0-9]+/)) {
    if (!w || STOP.has(w)) continue;
    if (w === 'n') w = 'and';
    w = singular(w);
    const syn = SYNONYMS[w];
    if (syn) out.push(...syn.split(' '));
    else out.push(w);
  }
  return out;
}

const content = (ws) => ws.filter((w) => w !== 'and' && w !== 'with');

function headOf(ws) {
  // Anything after "with" is a garnish: "mac and cheese with bacon".
  const cut = ws.indexOf('with');
  const t = (cut > 0 ? ws.slice(0, cut) : ws).filter((w) => w !== 'with');
  while (t.length && t[t.length - 1] === 'and') t.pop();
  const n = t.length;
  if (!n) return [];
  if (n >= 3 && t[n - 2] === 'and') return [t[n - 3], t[n - 1]];
  if (n >= 2 && COMPOUNDS.has(`${t[n - 2]} ${t[n - 1]}`)) return [t[n - 2], t[n - 1]];
  return [t[n - 1]];
}

export function compileLike(text) {
  const ws = words(text);
  const all = [...new Set(content(ws))];
  const head = [...new Set(headOf(ws))];
  return {
    text,
    all,
    // No separate similar tier when the core is the whole like ("carrots").
    head: head.length && head.length < all.length ? head : null,
  };
}

const dishCache = new Map();
export function dishWords(name) {
  let set = dishCache.get(name);
  if (!set) {
    set = new Set(content(words(name)));
    dishCache.set(name, set);
  }
  return set;
}

const hasAll = (set, list) => list.length > 0 && list.every((w) => set.has(w));

export function matchLevel(like, dishName) {
  const set = dishWords(dishName);
  if (hasAll(set, like.all)) return EXACT;
  if (like.head && hasAll(set, like.head)) return SIMILAR;
  return NONE;
}

// Autocomplete: dishes whose words start with what has been typed so far.
// The last typed word may be partial ("smoked gou").
export function suggest(query, dishNames, limit = 7) {
  const q = words(query);
  if (!q.length) return [];
  const done = content(q.slice(0, -1));
  const last = q[q.length - 1];
  const raw = String(query).trim().toLowerCase();
  const scored = [];
  for (const name of dishNames) {
    const set = dishWords(name);
    if (!done.every((w) => set.has(w))) continue;
    let hit = false;
    for (const w of set) {
      if (w.startsWith(last)) { hit = true; break; }
    }
    if (!hit && last !== 'and') continue;
    const lower = name.toLowerCase();
    const score =
      (lower.startsWith(raw) ? 0 : lower.includes(raw) ? 1 : 2) * 100 + set.size;
    scored.push([score, name]);
  }
  scored.sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1]));
  return scored.slice(0, limit).map((s) => s[1]);
}
