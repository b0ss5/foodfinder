// The profile sheet: account, foods you like, favorites, and your reviews.
import { state, changed, el, favorites, hallById } from './state.js';
import { suggest, words } from './match.js';
import { api, write } from './api.js';
import { openReview } from './review.js';

const $ = (s) => document.querySelector(s);
const dlg = $('#profile');
const LIKES_KEY = 'checkmenu.likes';
let sugg = { items: [], active: -1 };
let authMode = null; // null | 'signup' | 'login'

/* ---------- prefs (likes, filter, sort) ---------- */

export function savePrefs() {
  try {
    localStorage.setItem(LIKES_KEY, JSON.stringify(state.likes));
    localStorage.setItem('checkmenu.kinds', JSON.stringify([...state.kinds]));
    localStorage.setItem('checkmenu.sort', JSON.stringify(state.sort));
  } catch {}
  const prefs = { likes: state.likes, kinds: [...state.kinds], sort: state.sort };
  state.me.prefs = prefs;
  write('PUT', '/api/me/prefs', prefs)
    .then(() => !state.me.user && refreshMe())
    .catch(() => {}); // stays in this browser either way
}

async function refreshMe() {
  try {
    state.me = await api('GET', '/api/me');
    renderAccount();
  } catch {}
}

function addLike(text) {
  const t = text.replace(/\s+/g, ' ').trim();
  if (!t || !words(t).length) return;
  const key = words(t).join(' ');
  if (state.likes.some((l) => words(l).join(' ') === key)) return;
  state.likes.push(t);
  savePrefs();
  renderLikes();
  changed();
}

function removeLike(i) {
  state.likes.splice(i, 1);
  savePrefs();
  renderLikes();
  changed();
}

function row(text, extra, onRemove, label) {
  const li = el('li');
  const span = el('span', 'txt', text);
  if (extra) span.append(el('span', 'at', extra));
  const x = el('button', 'x', '×');
  x.type = 'button';
  x.setAttribute('aria-label', label);
  x.addEventListener('click', onRemove);
  li.append(span, x);
  return li;
}

function renderLikes() {
  const ol = $('#likes');
  ol.textContent = '';
  state.likes.forEach((like, i) => ol.append(row(like, null, () => removeLike(i), `Remove ${like}`)));
}

function renderFavs() {
  const ol = $('#favs');
  ol.textContent = '';
  for (const { hallId, dish } of favorites()) {
    const hall = hallById(hallId);
    const li = row(`★ ${dish}`, hall ? hall.short : '', async () => {
      delete state.me.ratings[hallId][dish];
      renderFavs();
      changed();
      try {
        await write('PUT', `/api/ratings/${hallId}`, { dish, value: null });
      } catch {}
    }, `Remove ${dish} from favorites`);
    ol.append(li);
  }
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
  if (typed && !items.some((s) => s.toLowerCase() === typed.toLowerCase())) items.push({ free: typed });
  sugg.items = items;
  if (sugg.active >= items.length) sugg.active = items.length - 1;
  items.forEach((item, i) => {
    const b = el('button');
    b.type = 'button';
    b.id = `s${i}`;
    b.setAttribute('role', 'option');
    b.setAttribute('aria-selected', String(i === sugg.active));
    if (typeof item === 'string') b.append(highlight(item, q));
    else {
      b.classList.add('free');
      b.append('Add “', el('b', null, item.free), '”');
    }
    b.addEventListener('pointerdown', (e) => e.preventDefault()); // keep the keyboard up
    b.addEventListener('click', () => pick(i));
    const li = el('li');
    li.append(b);
    ul.append(li);
  });
  input.setAttribute('aria-expanded', String(items.length > 0));
  if (sugg.active >= 0) input.setAttribute('aria-activedescendant', `s${sugg.active}`);
  else input.removeAttribute('aria-activedescendant');
}

function pick(i) {
  const item = sugg.items[i];
  if (item == null) return;
  addLike(typeof item === 'string' ? item : item.free);
  $('#q').value = '';
  sugg.active = -1;
  renderSuggestions();
  $('#q').focus();
}

function bindInput() {
  const q = $('#q');
  q.addEventListener('input', () => {
    sugg.active = -1;
    renderSuggestions();
  });
  q.addEventListener('keydown', (e) => {
    const n = sugg.items.length;
    if (e.key === 'ArrowDown' && n) {
      e.preventDefault();
      sugg.active = (sugg.active + 1) % n;
      renderSuggestions();
    } else if (e.key === 'ArrowUp' && n) {
      e.preventDefault();
      sugg.active = sugg.active <= 0 ? n - 1 : sugg.active - 1;
      renderSuggestions();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (sugg.active >= 0) pick(sugg.active);
      else if (q.value.trim()) {
        addLike(q.value);
        q.value = '';
        renderSuggestions();
      }
    } else if (e.key === 'Escape' && q.value) {
      e.preventDefault(); // clear the field instead of closing the sheet
      q.value = '';
      sugg.active = -1;
      renderSuggestions();
    }
  });
}

/* ---------- account ---------- */

function link(text, fn) {
  const b = el('button', 'link', text);
  b.type = 'button';
  b.addEventListener('click', fn);
  return b;
}

function renderAccount() {
  const box = $('#account');
  box.textContent = '';
  const u = state.me.user;
  if (u?.username) {
    box.append(el('span', null, 'Signed in as '), el('span', 'who', u.username));
    box.append(
      link('Sign out', async () => {
        try {
          await api('POST', '/api/logout');
        } catch {}
        state.me = { user: null, prefs: {}, reviews: {}, ratings: {} };
        renderAll();
        changed();
      }),
    );
    return;
  }
  box.append(el('span', null, u ? 'Saved to this browser.' : 'Nothing saved yet.'));
  box.append(link('Create account', () => toggleAuth('signup')), link('Sign in', () => toggleAuth('login')));
  if (authMode) box.append(authForm());
}

function toggleAuth(m) {
  authMode = authMode === m ? null : m;
  renderAccount();
  $('#account input')?.focus();
}

function authForm() {
  const f = el('form');
  const user = el('input');
  user.type = 'text';
  user.name = 'username';
  user.placeholder = 'Username';
  user.autocomplete = 'username';
  user.autocapitalize = 'off';
  user.spellcheck = false;
  user.required = true;
  const pass = el('input');
  pass.type = 'password';
  pass.name = 'password';
  pass.placeholder = authMode === 'signup' ? 'Password (8+ characters)' : 'Password';
  pass.autocomplete = authMode === 'signup' ? 'new-password' : 'current-password';
  pass.required = true;
  const err = el('p', 'err');
  const go = el('button', 'btn', authMode === 'signup' ? 'Create account' : 'Sign in');
  go.type = 'submit';
  f.append(user, pass, err, go);
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    go.disabled = true;
    err.textContent = '';
    try {
      state.me = await write('POST', authMode === 'signup' ? '/api/signup' : '/api/login', {
        username: user.value.trim(),
        password: pass.value,
      });
      authMode = null;
      adoptPrefs();
      renderAll();
      changed();
    } catch (ex) {
      err.textContent = ex.message;
      go.disabled = false;
    }
  });
  return f;
}

// After signing in, the account's saved prefs win.
export function adoptPrefs() {
  const p = state.me.prefs ?? {};
  if (Array.isArray(p.likes)) state.likes = [...p.likes];
  if (Array.isArray(p.kinds) && p.kinds.length) state.kinds = new Set(p.kinds);
  if (p.sort) state.sort = p.sort;
}

/* ---------- reviews tab ---------- */

function renderReviews() {
  const ul = $('#myReviews');
  ul.textContent = '';
  const halls = [...(state.feed?.halls ?? [])].filter((h) => h.kind === 'hall' || state.me.reviews[h.id]);
  const has = (h) => {
    const r = state.me.reviews[h.id];
    return !!(r && (r.stars || r.body)) || !!Object.keys(state.me.ratings[h.id] ?? {}).length;
  };
  halls.sort((a, b) => Number(has(b)) - Number(has(a)) || a.short.localeCompare(b.short));
  for (const h of halls) {
    const r = state.me.reviews[h.id];
    const rated = Object.keys(state.me.ratings[h.id] ?? {}).length;
    const b = el('button', has(h) ? '' : 'none');
    b.type = 'button';
    b.append(el('span', 'nm', h.short));
    const st = el('span', 'st');
    if (r?.stars) {
      st.append('★'.repeat(r.stars), el('span', 'off', '★'.repeat(5 - r.stars)));
      st.setAttribute('aria-label', `${r.stars} stars`);
    }
    b.append(st);
    const bits = [];
    if (r?.stars) bits.push(r.public ? 'Public' : 'Private');
    if (rated) bits.push(`${rated} food${rated > 1 ? 's' : ''} rated`);
    if (r?.body) bits.push(r.body);
    b.append(el('span', 'note', bits.join(' · ') || 'Not reviewed'));
    b.addEventListener('click', () => openReview(h.id));
    const li = el('li');
    li.append(b);
    ul.append(li);
  }
}

/* ---------- sheet ---------- */

function showTab(name) {
  for (const t of ['food', 'reviews']) {
    $(`#tab-${t}`).setAttribute('aria-selected', String(t === name));
    $(`#pane-${t}`).hidden = t !== name;
  }
  if (name === 'reviews') renderReviews();
}

function renderAll() {
  renderAccount();
  renderLikes();
  renderFavs();
  if (!$('#pane-reviews').hidden) renderReviews();
}

export function openProfile() {
  renderAll();
  dlg.showModal();
}

export function bindProfile() {
  $('#profileBtn').addEventListener('click', openProfile);
  dlg.querySelector('[data-close]').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg) dlg.close();
  });
  $('#tab-food').addEventListener('click', () => showTab('food'));
  $('#tab-reviews').addEventListener('click', () => showTab('reviews'));
  bindInput();
  // Ratings made in a hall review show up here right away.
  document.querySelector('#review').addEventListener('close', () => dlg.open && renderAll());
}
