// The main board: day, meal, filter, sort, and the ranked list.
import { rankHalls, rankByRatings, defaultView, SLOTS } from './rank.js';
import { compileLike, matchLevel, EXACT } from './match.js';
import { state, onChange, el, icon, favorites, ratingClass } from './state.js';
import { api } from './api.js';
import { bindProfile, savePrefs, adoptPrefs } from './profile.js';
import { bindReview, openReview } from './review.js';

const $ = (s) => document.querySelector(s);
const MAX_HITS = 5;
const SLOT_LABEL = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', late: 'Late night' };

function local(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key));
    return v ?? fallback;
  } catch {
    return fallback;
  }
}

// Only the places the filter lets through.
const view = () => ({ ...state.feed, halls: state.feed.halls.filter((h) => state.kinds.has(h.kind)) });

// Likes plus favorited dishes: a favorite counts as something you like.
const allLikes = () => [...new Set([...state.likes, ...favorites().map((f) => f.dish)])];

/* ---------- controls ---------- */

function bindControls() {
  for (const box of document.querySelectorAll('#kinds input')) {
    box.addEventListener('change', () => {
      if (box.checked) state.kinds.add(box.value);
      else state.kinds.delete(box.value);
      savePrefs();
      setView(state.date, state.slot);
    });
  }
  for (const b of document.querySelectorAll('#sort button')) {
    b.addEventListener('click', () => {
      state.sort = b.dataset.sort;
      savePrefs();
      renderControls();
      renderBoard();
    });
  }
}

function renderControls() {
  for (const box of document.querySelectorAll('#kinds input')) box.checked = state.kinds.has(box.value);
  for (const b of document.querySelectorAll('#sort button')) {
    b.setAttribute('aria-checked', String(b.dataset.sort === state.sort));
  }
}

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
      b.textContent = `${d.toLocaleDateString('en-US', { weekday: 'short' })} ${d.getDate()}`;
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
  const bits = [row.hall.area, row.hall.kind === 'eatery' ? 'BRB' : null].filter(Boolean);
  meta.append(bits.join(' · ') + ' · ');
  if (last.endTs < now) meta.append(el('s', null, hoursText(row.services)));
  else if (first.startTs <= now) meta.append(el('span', 'now', `Open till ${shortTime(last.end)}`));
  else meta.append(hoursText(row.services));
  const stars = state.community.halls[row.hall.id];
  if (stars) meta.append(` · ★ ${stars.avg.toFixed(1)} (${stars.n})`);
  return meta;
}

// Full menu, compact: one wrapped line per station.
function menuFor(row, likes) {
  const wrap = el('div', 'menu');
  for (const s of row.services) {
    if (row.services.length > 1) wrap.append(el('p', 'lbl', `${s.label} · ${hoursText([s])}`));
    for (const st of s.stations) {
      const p = el('p');
      p.append(el('span', 'st', st.name));
      st.items.forEach((item, i) => {
        if (i) p.append(el('span', 'sep', ' · '));
        const mine = ratingClass(row.hall.id, item);
        const liked = !mine && likes.some((l) => matchLevel(l, item) === EXACT);
        p.append(el('span', mine || (liked ? 'exact' : ''), item));
      });
      wrap.append(p);
    }
  }
  if (!wrap.childNodes.length) wrap.append(el('p', 'lbl', 'No menu posted'));
  return wrap;
}

function hitsFor(row) {
  const ul = el('ul', 'hits');
  if (state.sort === 'rated') {
    for (const d of row.rated.slice(0, MAX_HITS)) {
      const li = el('li', 'similar');
      const name = el('span', ratingClass(row.hall.id, d.name), d.name);
      li.append(el('span', 'mk', d.score > 0 ? '+' : '−'), name, el('span', 'sc', String(d.score > 0 ? `+${d.score}` : d.score)));
      ul.append(li);
    }
    return row.rated.length ? ul : null;
  }
  for (const h of row.hits.slice(0, MAX_HITS)) {
    const li = el('li', h.level === EXACT ? 'exact' : 'similar');
    const mine = ratingClass(row.hall.id, h.name);
    li.append(el('span', 'mk', h.level === EXACT ? '=' : '≈'), mine ? el('span', mine, h.name) : h.name);
    ul.append(li);
  }
  if (row.hits.length > MAX_HITS) ul.append(el('li', 'more', `+${row.hits.length - MAX_HITS} more`));
  return row.hits.length ? ul : null;
}

function reviewButton(hall) {
  const r = state.me.reviews[hall.id];
  const done = !!(r?.stars || r?.body) || !!Object.keys(state.me.ratings[hall.id] ?? {}).length;
  const b = el('button', `icon rv${done ? ' done' : ''}`);
  b.type = 'button';
  b.setAttribute('aria-label', `Review ${hall.short}`);
  b.append(icon('i-review', 19));
  b.addEventListener('click', (e) => {
    e.preventDefault(); // don't open/close the row
    e.stopPropagation();
    openReview(hall.id);
  });
  return b;
}

function renderBoard() {
  const board = $('#board');
  if (!state.feed) return;
  const openIds = new Set([...board.querySelectorAll('details[open]')].map((d) => d.dataset.id));
  board.textContent = '';
  if (!state.kinds.size) {
    board.append(el('p', 'status', 'Pick dining halls, eateries, or both.'));
    return;
  }
  const likes = allLikes();
  const compiled = likes.map(compileLike);
  const { ranked, closed } =
    state.sort === 'rated'
      ? rankByRatings(view(), state.date, state.slot, state.community.dishes, state.community.halls)
      : rankHalls(view(), state.date, state.slot, likes);
  if (!ranked.length) board.append(el('p', 'status', 'Nothing open'));
  if (state.sort === 'rated' && ranked.length && !ranked.some((r) => r.tier === 1)) {
    board.append(el('p', 'status', 'No ratings for this meal yet.'));
  }

  let prevTier = null;
  for (const row of ranked) {
    if (prevTier !== null && row.tier !== prevTier) board.append(el('hr', 'rule'));
    prevTier = row.tier;

    const d = el('details', `hall t${row.tier}`);
    d.dataset.id = row.hall.id;
    const sum = el('summary');
    const head = el('div', 'head');
    head.append(el('h2', 'name', row.hall.short), reviewButton(row.hall));
    sum.append(head, el('span', 'tog'), metaFor(row));
    const hits = hitsFor(row);
    if (hits) sum.append(hits);
    d.append(sum);
    d.addEventListener('toggle', () => {
      if (d.open && !d.querySelector('.menu')) d.append(menuFor(row, compiled));
    });
    if (openIds.has(String(row.hall.id))) d.open = true;
    board.append(d);
  }

  if (closed.length) {
    const p = el('p', 'closed', 'Closed: ');
    p.append(el('b', null, closed.map((h) => h.short).join(', ')));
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
  $('#foot').textContent = `Menus from Cornell Dining, updated ${t}`;
}

async function loadCommunity() {
  try {
    state.community = await api('GET', '/api/community');
  } catch {}
}

/* ---------- boot ---------- */

async function boot() {
  state.likes = local('checkmenu.likes', []).filter((s) => typeof s === 'string');
  state.kinds = new Set(local('checkmenu.kinds', ['hall', 'eatery']));
  state.sort = local('checkmenu.sort', 'likes') === 'rated' ? 'rated' : 'likes';
  bindProfile();
  bindReview();
  bindControls();
  renderControls();

  const [feed, me] = await Promise.all([
    api('GET', 'api/menus').catch(() => null),
    api('GET', 'api/me').catch(() => null),
    loadCommunity(),
  ]);
  if (me) {
    state.me = me;
    if (me.user) adoptPrefs(); // the account's prefs beat this browser's
    renderControls();
  }
  if (!feed) {
    $('#board').textContent = '';
    $('#board').append(el('p', 'status', 'Menus unavailable right now.'));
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

  onChange(() => {
    renderBoard();
    loadCommunity().then(() => state.sort === 'rated' && renderBoard());
  });
}

boot();
