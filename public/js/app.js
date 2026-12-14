import { rankHalls, defaultView, SLOTS } from './rank.js';
import { suggest, words, compileLike, matchLevel, EXACT } from './match.js';

const $ = (s) => document.querySelector(s);
const LIKES_KEY = 'checkmenu.likes';
const KINDS_KEY = 'checkmenu.kinds';
const MAX_HITS = 5;
const SLOT_LABEL = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', late: 'Late night' };
const MENUS_URL = document.querySelector('meta[name="menus-url"]')?.content || 'api/menus';

const state = {
  feed: null,
  dishes: [],
  likes: load(LIKES_KEY, []),
  kinds: new Set(load(KINDS_KEY, ['hall', 'eatery'])),
  date: null,
  slot: null,
  today: null,
  items: [],
  active: -1,
};

function load(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key));
    return Array.isArray(v) ? v.filter((s) => typeof s === 'string') : fallback;
  } catch {
    return fallback;
  }
}

function save(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

// Only the places the filter lets through.
function view() {
  return { ...state.feed, halls: state.feed.halls.filter((h) => state.kinds.has(h.kind)) };
}

/* ---------- likes ---------- */

function addLike(text) {
  const t = text.replace(/\s+/g, ' ').trim();
  if (!t || !words(t).length) return;
  const key = words(t).join(' ');
  if (state.likes.some((l) => words(l).join(' ') === key)) return;
  state.likes.push(t);
  save(LIKES_KEY, state.likes);
  renderLikes();
  renderBoard();
}

function removeLike(i) {
  state.likes.splice(i, 1);
  save(LIKES_KEY, state.likes);
  renderLikes();
  renderBoard();
}

function renderLikes() {
  const ol = $('#likes');
  ol.textContent = '';
  state.likes.forEach((like, i) => {
    const li = el('li');
    li.append(el('span', 'txt', like));
    const x = el('button', 'x', '×');
    x.type = 'button';
    x.setAttribute('aria-label', `Remove ${like}`);
    x.addEventListener('click', () => removeLike(i));
    li.append(x);
    ol.append(li);
  });
}

/* ---------- autocomplete ---------- */

function highlight(name, query) {
  const frag = document.createDocumentFragment();
  const qs = words(query);
  const last = qs[qs.length - 1] ?? '';
  const done = new Set(qs.slice(0, -1));
  for (const part of name.split(/(\s+)/)) {
    const w = words(part)[0];
    if (w && (done.has(w) || (last && w.startsWith(last)))) frag.append(el('mark', null, part));
    else frag.append(part);
  }
  return frag;
}

function renderSuggestions() {
  const input = $('#q');
  const q = input.value;
  const typed = q.trim();
  const ul = $('#sugg');
  ul.textContent = '';
  const items = typed ? suggest(q, state.dishes, 6) : [];
  // Always let people keep exactly what they typed.
  if (typed && !items.some((s) => s.toLowerCase() === typed.toLowerCase())) items.push({ free: typed });
  state.items = items;
  if (state.active >= items.length) state.active = items.length - 1;

  items.forEach((item, i) => {
    const b = el('button');
    b.type = 'button';
    b.id = `s${i}`;
    b.setAttribute('role', 'option');
    b.setAttribute('aria-selected', String(i === state.active));
    if (typeof item === 'string') {
      b.append(highlight(item, q));
    } else {
      b.classList.add('free');
      b.append('“', el('b', null, item.free), '”');
    }
    b.addEventListener('pointerdown', (e) => e.preventDefault()); // keep the keyboard up
    b.addEventListener('click', () => pick(i));
    const li = el('li');
    li.append(b);
    ul.append(li);
  });
  input.setAttribute('aria-expanded', String(items.length > 0));
  if (state.active >= 0) input.setAttribute('aria-activedescendant', `s${state.active}`);
  else input.removeAttribute('aria-activedescendant');
}

function pick(i) {
  const item = state.items[i];
  if (item == null) return;
  addLike(typeof item === 'string' ? item : item.free);
  $('#q').value = '';
  state.active = -1;
  renderSuggestions();
  $('#q').focus();
}

function bindInput() {
  const q = $('#q');
  q.addEventListener('input', () => {
    state.active = -1;
    renderSuggestions();
  });
  q.addEventListener('keydown', (e) => {
    const n = state.items.length;
    if (e.key === 'ArrowDown' && n) {
      e.preventDefault();
      state.active = (state.active + 1) % n;
      renderSuggestions();
    } else if (e.key === 'ArrowUp' && n) {
      e.preventDefault();
      state.active = state.active <= 0 ? n - 1 : state.active - 1;
      renderSuggestions();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (state.active >= 0) pick(state.active);
      else if (q.value.trim()) {
        addLike(q.value);
        q.value = '';
        renderSuggestions();
      }
    } else if (e.key === 'Escape') {
      q.value = '';
      state.active = -1;
      renderSuggestions();
    }
  });
}

/* ---------- filter ---------- */

function bindKinds() {
  for (const box of document.querySelectorAll('#kinds input')) {
    box.checked = state.kinds.has(box.value);
    box.addEventListener('change', () => {
      if (box.checked) state.kinds.add(box.value);
      else state.kinds.delete(box.value);
      save(KINDS_KEY, [...state.kinds]);
      if (state.feed) setView(state.date, state.slot);
    });
  }
}

/* ---------- day + meal ---------- */

function ithacaToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
}

function slotsOn(date) {
  const have = new Set();
  for (const h of view().halls) {
    for (const m of h.meals) if (m.date === date) m.slots.forEach((s) => have.add(s));
  }
  return have;
}

function renderWhen() {
  const days = $('#days');
  days.textContent = '';
  for (const iso of state.feed.dates) {
    if (iso < state.today) continue;
    const b = el('button');
    b.type = 'button';
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(iso === state.date));
    if (iso === state.today) b.textContent = 'Today';
    else {
      const d = new Date(`${iso}T12:00:00`);
      b.append(`${d.toLocaleDateString('en-US', { weekday: 'short' })} `, el('span', 'n', String(d.getDate())));
    }
    b.addEventListener('click', () => setView(iso, state.slot));
    days.append(b);
  }
  const slots = $('#slots');
  slots.textContent = '';
  const have = slotsOn(state.date);
  for (const s of SLOTS) {
    const b = el('button', null, SLOT_LABEL[s]);
    b.type = 'button';
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(s === state.slot));
    b.disabled = !have.has(s);
    b.addEventListener('click', () => setView(state.date, s));
    slots.append(b);
  }
  days.querySelector('[aria-selected="true"]')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
}

function setView(date, slot) {
  const have = slotsOn(date);
  if (!have.has(slot)) slot = SLOTS.find((s) => have.has(s)) ?? slot;
  state.date = date;
  state.slot = slot;
  history.replaceState(null, '', `#${date}/${slot}`);
  renderWhen();
  renderBoard();
}

/* ---------- board ---------- */

const shortTime = (t) => String(t).replace(':00', '').toLowerCase();

function hoursText(services) {
  const s = shortTime(services[0].start);
  const e = shortTime(services[services.length - 1].end);
  return `${s.slice(-2) === e.slice(-2) ? s.slice(0, -2) : s}–${e}`;
}

function metaFor(row) {
  const meta = el('p', 'meta');
  const now = Date.now() / 1000;
  const first = row.services[0];
  const last = row.services[row.services.length - 1];
  const bits = [row.hall.area];
  if (row.hall.kind === 'eatery') bits.push('BRB');
  meta.append(bits.filter(Boolean).join(' · ') + ' · ');
  if (last.endTs < now) meta.append(el('s', null, hoursText(row.services)));
  else if (first.startTs <= now) meta.append(el('span', 'now', `open til ${shortTime(last.end)}`));
  else meta.append(hoursText(row.services));
  return meta;
}

function menuFor(row, likes) {
  const wrap = el('div', 'menu');
  for (const s of row.services) {
    if (row.services.length > 1) wrap.append(el('p', 'lbl', `${s.label} ${hoursText([s])}`));
    for (const st of s.stations) {
      wrap.append(el('h3', null, st.name));
      const ul = el('ul');
      for (const item of st.items) {
        const li = el('li', null, item);
        if (likes.some((l) => matchLevel(l, item) === EXACT)) li.className = 'exact';
        ul.append(li);
      }
      wrap.append(ul);
    }
  }
  if (!wrap.childNodes.length) wrap.append(el('p', 'lbl', 'No menu posted'));
  return wrap;
}

function renderBoard() {
  const board = $('#board');
  if (!state.feed) return;
  board.textContent = '';
  if (!state.kinds.size) {
    board.append(el('p', 'status', 'Nothing selected'));
    return;
  }
  const { ranked, closed } = rankHalls(view(), state.date, state.slot, state.likes);
  const likes = state.likes.map(compileLike);
  if (!ranked.length) board.append(el('p', 'status', 'Nothing open'));

  let prevTier = null;
  ranked.forEach((row, i) => {
    if (prevTier !== null && row.tier !== prevTier) board.append(el('hr', 'rule'));
    prevTier = row.tier;

    const d = el('details', `hall t${row.tier}`);
    const sum = el('summary');
    sum.append(
      el('span', 'rank', String(i + 1)),
      el('h2', 'name', row.hall.short),
      el('span', 'tog', '+'),
      metaFor(row),
    );
    if (row.hits.length) {
      const ul = el('ul', 'hits');
      for (const h of row.hits.slice(0, MAX_HITS)) {
        const li = el('li', h.level === EXACT ? 'exact' : 'similar');
        li.append(el('span', 'mk', h.level === EXACT ? '=' : '≈'), h.name);
        ul.append(li);
      }
      if (row.hits.length > MAX_HITS) ul.append(el('li', 'more', `+${row.hits.length - MAX_HITS} more`));
      sum.append(ul);
    }
    d.append(sum);
    d.addEventListener('toggle', () => {
      if (d.open && !d.querySelector('.menu')) d.append(menuFor(row, likes));
    });
    board.append(d);
  });

  if (closed.length) {
    const p = el('p', 'closed', 'Closed ');
    p.append(el('span', null, closed.map((h) => h.short).join(', ')));
    board.append(p);
  }
}

function renderFoot() {
  const t = new Date(state.feed.generatedAt * 1000).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  $('#foot').textContent = `Menus from Cornell Dining, ${t}`;
}

/* ---------- boot ---------- */

async function boot() {
  renderLikes();
  bindInput();
  bindKinds();

  let feed;
  try {
    const res = await fetch(MENUS_URL);
    if (!res.ok) throw new Error(res.status);
    feed = await res.json();
  } catch {
    $('#board').textContent = '';
    $('#board').append(el('p', 'status', 'Menus unavailable'));
    return;
  }
  state.feed = feed;
  state.today = ithacaToday();
  state.dishes = [
    ...new Set(feed.halls.flatMap((h) => h.meals.flatMap((m) => m.stations.flatMap((s) => s.items)))),
  ];

  const [hDate, hSlot] = location.hash.slice(1).split('/');
  const def = defaultView(feed, Date.now() / 1000);
  const date = feed.dates.includes(hDate) && hDate >= state.today ? hDate : def.date;
  const slot = SLOTS.includes(hSlot) ? hSlot : def.slot;
  setView(date, slot);
  renderFoot();
}

boot();
