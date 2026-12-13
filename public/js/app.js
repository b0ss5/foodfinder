import { rankHalls, defaultView, SLOTS } from './rank.js';
import { suggest, words, compileLike, matchLevel, EXACT } from './match.js';

const $ = (s) => document.querySelector(s);
const LIKES_KEY = 'checkmenu.likes';
const MAX_HITS = 5;
const SLOT_LABEL = { breakfast: 'breakfast', lunch: 'lunch', dinner: 'dinner', late: 'late night' };

const state = {
  feed: null,
  dishes: [],
  likes: loadLikes(),
  date: null,
  slot: null,
  today: null,
  sugg: [],
  active: -1,
};

/* ---------- letters ---------- */

// Each letter gets a small, stable tilt so the board looks hand-set.
function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function letters(el, text) {
  el.textContent = '';
  el.setAttribute('aria-label', text);
  const parts = String(text).toUpperCase().split(/(\s+)/);
  let i = 0;
  for (const part of parts) {
    if (!part) continue;
    if (/^\s+$/.test(part)) {
      el.append(' ');
      continue;
    }
    const w = document.createElement('span');
    w.className = 'w';
    w.setAttribute('aria-hidden', 'true');
    for (const ch of part) {
      const h = hash(text + '|' + i++);
      const c = document.createElement('span');
      c.className = 'c';
      c.textContent = ch;
      c.style.setProperty('--r', `${((h % 1000) / 1000 - 0.5) * 2.6}deg`);
      c.style.setProperty('--y', `${(((h >> 10) % 1000) / 1000 - 0.5) * 0.05}em`);
      w.append(c);
    }
    el.append(w);
  }
  return el;
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

/* ---------- likes ---------- */

function loadLikes() {
  try {
    const v = JSON.parse(localStorage.getItem(LIKES_KEY));
    return Array.isArray(v) ? v.filter((s) => typeof s === 'string') : [];
  } catch {
    return [];
  }
}

function saveLikes() {
  try {
    localStorage.setItem(LIKES_KEY, JSON.stringify(state.likes));
  } catch {}
}

function addLike(text) {
  const t = text.replace(/\s+/g, ' ').trim();
  if (!t || !words(t).length) return;
  const key = words(t).join(' ');
  if (state.likes.some((l) => words(l).join(' ') === key)) return;
  state.likes.push(t);
  saveLikes();
  renderLikes();
  renderBoard();
}

function removeLike(i) {
  state.likes.splice(i, 1);
  saveLikes();
  renderLikes();
  renderBoard();
}

function renderLikes() {
  const ol = $('#likes');
  ol.textContent = '';
  state.likes.forEach((like, i) => {
    const li = el('li');
    li.append(letters(el('span', 'txt'), like));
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
    if (w && (done.has(w) || (last && w.startsWith(last)))) {
      frag.append(el('mark', null, part));
    } else {
      frag.append(part);
    }
  }
  return frag;
}

function renderSuggestions() {
  const q = $('#q').value;
  const ul = $('#sugg');
  ul.textContent = '';
  state.sugg = q.trim() ? suggest(q, state.dishes, 6) : [];
  const typed = q.trim();
  const items = [...state.sugg];
  // Always let people keep exactly what they typed.
  if (typed && !items.some((s) => s.toLowerCase() === typed.toLowerCase())) {
    items.push({ free: typed });
  }
  state.items = items;
  if (state.active >= items.length) state.active = items.length - 1;
  items.forEach((item, i) => {
    const li = el('li');
    const b = el('button');
    b.type = 'button';
    b.id = `s${i}`;
    b.setAttribute('role', 'option');
    b.setAttribute('aria-selected', String(i === state.active));
    if (typeof item === 'string') {
      b.append(el('span', 'glyph', '+'), el('span'));
      b.lastChild.append(highlight(item, q));
    } else {
      b.classList.add('free');
      const s = el('span');
      s.append('just “', el('b', null, item.free), '”');
      b.append(el('span', 'glyph', '+'), s);
    }
    b.addEventListener('pointerdown', (e) => e.preventDefault()); // keep keyboard up
    b.addEventListener('click', () => pick(i));
    li.append(b);
    ul.append(li);
  });
  const input = $('#q');
  input.setAttribute('aria-expanded', String(items.length > 0));
  if (state.active >= 0) input.setAttribute('aria-activedescendant', `s${state.active}`);
  else input.removeAttribute('aria-activedescendant');
}

function pick(i) {
  const item = state.items?.[i];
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
    const n = state.items?.length ?? 0;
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

/* ---------- day + meal ---------- */

function dateLabel(iso) {
  const d = new Date(`${iso}T12:00:00`);
  const wd = d.toLocaleDateString('en-US', { weekday: 'short' });
  return { wd, day: d.getDate() };
}

function ithacaToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
}

function slotsOn(date) {
  const have = new Set();
  for (const h of state.feed.halls) {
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
    if (iso === state.today) b.textContent = 'today';
    else {
      const { wd, day } = dateLabel(iso);
      b.append(`${wd} `, el('span', 'd', String(day)));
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

function shortTime(t) {
  return String(t).replace(':00', '').toLowerCase();
}

function hoursText(services) {
  const first = services[0];
  const last = services[services.length - 1];
  const s = shortTime(first.start);
  const e = shortTime(last.end);
  const sameHalf = s.slice(-2) === e.slice(-2);
  return `${sameHalf ? s.slice(0, -2) : s}–${e}`;
}

function metaFor(row) {
  const meta = el('p', 'meta');
  const now = Date.now() / 1000;
  const first = row.services[0];
  const last = row.services[row.services.length - 1];
  meta.append(`${row.hall.area} · `);
  if (last.endTs < now) {
    meta.append(el('s', null, hoursText(row.services)));
  } else if (first.startTs <= now) {
    meta.append(el('span', 'now', `til ${shortTime(last.end)}`));
  } else {
    meta.append(hoursText(row.services));
  }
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
  return wrap;
}

function renderBoard() {
  const board = $('#board');
  if (!state.feed) return;
  const { ranked, closed } = rankHalls(state.feed, state.date, state.slot, state.likes);
  const likes = state.likes.map(compileLike);
  board.textContent = '';

  if (!ranked.length) {
    board.append(letters(el('p', 'status'), 'nothing served'));
  }

  let prevTier = null;
  ranked.forEach((row, i) => {
    if (prevTier !== null && row.tier !== prevTier) {
      board.append(el('div', 'rule'));
    }
    prevTier = row.tier;

    const d = el('details', `hall t${row.tier}`);
    const sum = el('summary');
    sum.append(
      el('span', 'rank', String(i + 1)),
      letters(el('h2', 'name'), row.hall.short),
      el('span', 'tog', '+'),
      metaFor(row),
    );
    if (row.hits.length) {
      const ul = el('ul', 'hits');
      row.hits.slice(0, MAX_HITS).forEach((h) => {
        ul.append(el('li', h.level === EXACT ? 'exact' : 'similar', h.name));
      });
      if (row.hits.length > MAX_HITS) ul.append(el('li', 'more', `+${row.hits.length - MAX_HITS}`));
      sum.append(ul);
    }
    d.append(sum);
    d.addEventListener('toggle', () => {
      if (d.open && !d.querySelector('.menu')) d.append(menuFor(row, likes));
    });
    board.append(d);
  });

  if (closed.length) {
    const p = el('p', 'closed', 'closed  ');
    p.append(el('b', null, closed.map((h) => h.short).join(' · ')));
    board.append(p);
  }
}

function renderFoot() {
  const foot = $('#foot');
  const t = new Date(state.feed.generatedAt * 1000).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
  foot.textContent = `menus via cornell dining · ${t}`;
}

/* ---------- boot ---------- */

async function boot() {
  for (const n of document.querySelectorAll('[data-letters]')) letters(n, n.dataset.letters);
  renderLikes();
  bindInput();

  let feed;
  try {
    const res = await fetch('/api/menus');
    if (!res.ok) throw new Error(res.status);
    feed = await res.json();
  } catch {
    $('#board').textContent = '';
    $('#board').append(letters(el('p', 'status'), 'menus are down'));
    return;
  }
  state.feed = feed;
  state.today = ithacaToday();
  state.dishes = [...new Set(feed.halls.flatMap((h) => h.meals.flatMap((m) => m.stations.flatMap((s) => s.items))))];

  const [hDate, hSlot] = location.hash.slice(1).split('/');
  const def = defaultView(feed, Date.now() / 1000);
  const date = feed.dates.includes(hDate) && hDate >= state.today ? hDate : def.date;
  const slot = SLOTS.includes(hSlot) ? hSlot : def.slot;
  setView(date, slot);
  renderFoot();
}

boot();
