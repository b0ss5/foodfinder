// The review sheet for one dining hall: stars, public switch, private notes,
// and tap-to-rate foods.
import { state, changed, el, ratingOf, VALUE, NAME_OF, hallById } from './state.js';
import { servicesFor } from './rank.js';
import { write } from './api.js';

const $ = (s) => document.querySelector(s);
const dlg = $('#review');
let hall = null;
let mode = 'good';
let notesTimer = null;

function review() {
  return (state.me.reviews[hall.id] ??= { stars: null, public: false, body: '' });
}

let savedTimer = null;
function status(text) {
  $('#saved').textContent = text;
  clearTimeout(savedTimer);
  if (text === 'Saved') savedTimer = setTimeout(() => ($('#saved').textContent = ''), 1500);
}

async function saveReview() {
  const r = review();
  status('Saving…');
  try {
    await write('PUT', `/api/reviews/${hall.id}`, { stars: r.stars, public: r.public, body: r.body });
    status('Saved');
    changed();
  } catch (e) {
    status(e.message);
  }
}

function renderStars() {
  const box = $('#stars');
  box.textContent = '';
  const stars = review().stars ?? 0;
  for (let i = 1; i <= 5; i++) {
    const b = el('button', i <= stars ? 'on' : '', '★');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(i === stars));
    b.setAttribute('aria-label', `${i} star${i > 1 ? 's' : ''}`);
    b.addEventListener('click', () => {
      review().stars = review().stars === i ? null : i; // tap the same star again to clear
      renderStars();
      saveReview();
    });
    box.append(b);
  }
}

function renderModes() {
  for (const b of document.querySelectorAll('#modes button')) {
    b.setAttribute('aria-checked', String(b.dataset.mode === mode));
  }
}

async function rate(dish, btn) {
  const before = ratingOf(hall.id, dish);
  const next = before === VALUE[mode] ? null : VALUE[mode]; // same option again clears it
  const mine = (state.me.ratings[hall.id] ??= {});
  if (next == null) delete mine[dish];
  else mine[dish] = next;
  btn.className = next == null ? '' : `r-${NAME_OF[next]}`;
  btn.setAttribute('aria-label', next == null ? dish : `${dish}, rated ${NAME_OF[next]}`);
  status('Saving…');
  try {
    await write('PUT', `/api/ratings/${hall.id}`, { dish, value: next == null ? null : NAME_OF[next] });
    status('Saved');
    changed();
  } catch (e) {
    if (before == null) delete mine[dish];
    else mine[dish] = before;
    btn.className = before == null ? '' : `r-${NAME_OF[before]}`;
    status(e.message);
  }
}

// What to rate: this meal's menu if the hall serves it, else everything it lists
// this week. Anything rated before that is not on that list is added at the end.
function groups() {
  let services = servicesFor(hall, state.date, state.slot);
  if (!services.length) services = hall.meals;
  const byStation = new Map();
  const seen = new Set();
  for (const s of services) {
    for (const st of s.stations) {
      for (const item of st.items) {
        if (seen.has(item)) continue;
        seen.add(item);
        if (!byStation.has(st.name)) byStation.set(st.name, []);
        byStation.get(st.name).push(item);
      }
    }
  }
  const earlier = Object.keys(state.me.ratings[hall.id] ?? {}).filter((d) => !seen.has(d));
  if (earlier.length) byStation.set('Rated before', earlier.sort());
  return byStation;
}

function renderList() {
  const box = $('#rateList');
  box.textContent = '';
  const g = groups();
  if (!g.size) box.append(el('p', 'hint', 'No menu posted this week.'));
  for (const [station, items] of g) {
    box.append(el('h4', null, station));
    const ul = el('ul');
    for (const dish of items) {
      const v = ratingOf(hall.id, dish);
      const b = el('button', v == null ? '' : `r-${NAME_OF[v]}`, dish);
      b.type = 'button';
      if (v != null) b.setAttribute('aria-label', `${dish}, rated ${NAME_OF[v]}`);
      b.addEventListener('click', () => rate(dish, b));
      const li = el('li');
      li.append(b);
      ul.append(li);
    }
    box.append(ul);
  }
}

export function openReview(hallId) {
  hall = hallById(hallId);
  if (!hall) return;
  $('#reviewTitle').textContent = hall.short;
  const r = review();
  $('#pub').checked = r.public;
  $('#notes').value = r.body;
  status('');
  renderStars();
  renderModes();
  renderList();
  if (!dlg.open) dlg.showModal();
  dlg.querySelector('.sheet-body').scrollTop = 0;
}

export function bindReview() {
  dlg.querySelector('[data-close]').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg) dlg.close(); // click on the backdrop
  });
  $('#pub').addEventListener('change', (e) => {
    review().public = e.target.checked;
    saveReview();
  });
  $('#notes').addEventListener('input', (e) => {
    review().body = e.target.value;
    status('');
    clearTimeout(notesTimer);
    notesTimer = setTimeout(() => {
      notesTimer = null;
      saveReview();
    }, 700);
  });
  dlg.addEventListener('close', () => {
    if (notesTimer) {
      clearTimeout(notesTimer);
      notesTimer = null;
      saveReview();
    }
  });
  for (const b of document.querySelectorAll('#modes button')) {
    b.addEventListener('click', () => {
      mode = b.dataset.mode;
      renderModes();
    });
  }
}
