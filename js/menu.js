// The Menu (2026-12-17, Danny): three tabs. Quests (list on the left, the
// selected one on the right), Map (fast travel on the Map of Celadune) and
// Settings (sound + the controls reference).
//
// Presentation + keyboard only. main.js hands over (initMenu):
//   quests()      -> [{ id, status, name, desc, giver?: { name, place, portrait },
//                       progress?: { label, have, need, tiles: [{ image, done }] } }]
//                    (a tile with no image draws as a question mark)
//   places()      -> { stops: [{ id, name, x, y, here }], here: { x, y } | null }
//   onTravel(id)
//   audio         getMusicVolume / setMusicVolume / getSfxVolume / setSfxVolume
//
// KEYS. Up/Down move through the list, Left/Right change tab (except on a
// volume slider, where they change the volume; Up off the first slider goes to
// the tabs). On the Map, Space lights the Travel button and Space again goes.
// Escape backs out one step, then closes the Menu.
import { $, el, keepInView } from './dom.js';
import { drawTabs, ARROWS, isYes } from './itemgrid.js';
import { MAP_SIZE } from './data/map.js';

const TABS = [['quests', 'Quests'], ['map', 'Map'], ['settings', 'Settings']];
const SLIDERS = ['music', 'sfx'];
const SLIDER_STEP = 5; // percent per key press

let h = null;
const st = { open: false, tab: 'quests', zone: 'list', index: 0 }; // zone: 'list' | 'tabs' | 'button' (Map)
let quests = [];
let places = { stops: [], here: null };

function render() {
  drawTabs($('menu-tabs'), TABS, st.tab, st.zone === 'tabs', (id) => { setTab(id); render(); });
  TABS.forEach(([id]) => $(`menu-${id}`).classList.toggle('hidden', id !== st.tab));
  if (st.tab === 'quests') renderQuests();
  if (st.tab === 'map') renderMap();
  if (st.tab === 'settings') {
    SLIDERS.forEach((id, i) => $(`${id}-row`).classList.toggle('focused', st.zone === 'list' && i === st.index));
  }
}

// ---- Quests ----
const MARKS = { completed: ['✓', 'done'], failed: ['✕', 'failed'] };

function renderQuests() {
  const list = $('quest-list');
  list.innerHTML = '';
  if (!quests.length) list.appendChild(el('p', 'menu-empty', 'No quests yet.'));
  let heading = '';
  quests.forEach((q, i) => {
    const group = q.status === 'active' ? 'Active' : 'Completed';
    if (group !== heading) { heading = group; list.appendChild(el('div', 'menu-cap', group)); }
    const row = el('div', `menu-row${q.status === 'active' ? '' : ' resolved'}${i === st.index ? ' selected' : ''}${i === st.index && st.zone === 'list' ? ' focused' : ''}`);
    const text = el('div');
    text.appendChild(el('div', null, q.name));
    if (q.status === 'active' && q.giver) text.appendChild(el('div', 'menu-row-sub', q.giver.name));
    row.appendChild(text);
    const mark = MARKS[q.status];
    if (mark) row.appendChild(el('span', `quest-mark ${mark[1]}`, mark[0]));
    else if (q.progress) row.appendChild(el('span', 'quest-count', `${q.progress.have} of ${q.progress.need}`));
    row.addEventListener('click', () => { st.zone = 'list'; st.index = i; render(); });
    list.appendChild(row);
  });
  if (st.index === 0) list.scrollTop = 0; // keep the heading above the first row in view
  else keepInView(list, list.querySelector('.selected'), 12);
  renderQuestDetail(quests[st.index]);
}

function renderQuestDetail(q) {
  const root = $('quest-detail');
  root.innerHTML = '';
  if (!q) return;
  const head = el('div', 'quest-head');
  if (q.giver?.portrait) {
    const frame = el('div', 'quest-portrait');
    const img = el('img');
    img.src = q.giver.portrait; img.alt = q.giver.name;
    frame.appendChild(img);
    head.appendChild(frame);
  }
  const text = el('div');
  text.appendChild(el('h2', null, q.name));
  if (q.giver) text.appendChild(el('div', 'quest-giver', `${q.giver.name} · ${q.giver.place}`));
  text.appendChild(el('p', null, q.desc));
  const mark = MARKS[q.status];
  if (mark) text.appendChild(el('div', `quest-result ${mark[1]}`, q.status));
  head.appendChild(text);
  root.appendChild(head);
  if (q.status !== 'active' || !q.progress) return;
  const p = q.progress;
  const bar = el('div', 'quest-progress');
  bar.append(el('div', 'menu-cap', p.label), el('div', 'quest-progress-count', `${p.have} of ${p.need}`));
  const tiles = el('div', 'quest-tiles');
  p.tiles.forEach((t) => {
    const tile = el('div', `inv-tile${t.done ? '' : ' undone'}`);
    if (t.image) { const img = el('img'); img.src = t.image; img.alt = ''; tile.appendChild(img); }
    else tile.appendChild(el('span', 'quest-unknown', '?'));
    tiles.appendChild(tile);
  });
  root.append(bar, tiles);
}

// ---- Map ----
const firstStop = () => places.stops.findIndex((s) => !s.here);

function renderMap() {
  const pins = $('map-pins');
  const list = $('travel-list');
  pins.innerHTML = '';
  list.innerHTML = '';
  const at = (node, p) => {
    node.style.left = `${(p.x / MAP_SIZE.w) * 100}%`;
    node.style.top = `${(p.y / MAP_SIZE.h) * 100}%`;
    pins.appendChild(node);
    return node;
  };
  const pin = (p, name, cls) => {
    const n = at(el('div', `map-pin ${cls}`), p);
    n.appendChild(el('div', 'map-pin-label', name));
    return n;
  };
  // The delay keeps the bounce going smoothly when the map is redrawn.
  const youAreHere = (p) => { at(el('div', 'map-here'), p).style.animationDelay = `-${Math.round(performance.now() % 1200)}ms`; };
  if (!places.stops.length) list.appendChild(el('p', 'menu-empty', 'You haven’t visited any towns yet.'));
  places.stops.forEach((s, i) => {
    const on = i === st.index && !s.here;
    const pick = () => {
      if (s.here) return;
      const again = st.zone !== 'tabs' && st.index === i;
      st.index = i; st.zone = again ? 'button' : 'list';
      render();
    };
    if (s.here) youAreHere(s);
    else pin(s, s.name, on ? 'selected' : '').addEventListener('click', pick);
    const row = el('div', `menu-row${s.here ? ' here' : ''}${on ? ' selected' : ''}${on && st.zone !== 'tabs' ? ' focused' : ''}`);
    row.appendChild(el('div', null, s.name));
    if (s.here) row.appendChild(el('span', 'quest-count', 'You are here'));
    row.addEventListener('click', pick);
    list.appendChild(row);
  });
  // Somewhere that isn't a travel stop: just mark the spot.
  if (places.here) youAreHere(places.here);
  const btn = $('btn-travel');
  btn.classList.toggle('hidden', st.index < 0);
  btn.classList.toggle('focused', st.zone === 'button');
}

function travel() {
  const s = places.stops[st.index];
  if (s && !s.here) h.onTravel(s.id);
}

// ---- Moving around ----
function setTab(id) {
  st.tab = id;
  st.zone = 'tabs';
  st.index = id === 'map' ? firstStop() : 0;
}
const canEnter = () => (st.tab === 'quests' ? quests.length > 0 : st.tab === 'map' ? st.index >= 0 : true);

function cycleTab(dir) {
  const i = TABS.findIndex(([id]) => id === st.tab) + dir;
  if (TABS[i]) setTab(TABS[i][0]);
}

// Up/Down through the current list. Up off the top goes to the tabs.
function moveList(dy) {
  const n = st.tab === 'quests' ? quests.length : st.tab === 'map' ? places.stops.length : SLIDERS.length;
  let i = st.index + dy;
  while (st.tab === 'map' && places.stops[i]?.here) i += dy; // you can't travel to where you are
  if (i < 0) { st.zone = 'tabs'; return; }
  if (i < n) st.index = i;
}

// Returns true when the Menu should close.
export function menuKey(key) {
  const d = ARROWS[key];
  if (st.zone === 'button') {
    if (isYes(key)) { travel(); return false; }
    if (key === 'Escape') { st.zone = 'list'; render(); }
    return false;
  }
  if (key === 'Escape') return true;
  if (st.zone === 'tabs') {
    if (d?.[0]) cycleTab(d[0]);
    else if ((d?.[1] > 0 || isYes(key)) && canEnter()) st.zone = 'list';
  } else if (d?.[0]) {
    if (st.tab === 'settings') { nudge(SLIDERS[st.index], d[0]); return false; }
    cycleTab(d[0]);
  } else if (d) moveList(d[1]);
  else if (isYes(key) && st.tab === 'map') st.zone = 'button';
  render();
  return false;
}

// Opens on Quests with the first one selected. The game is paused underneath,
// so everything is read once here.
export function openMenu() {
  st.open = true;
  quests = h.quests();
  places = h.places();
  setTab('quests');
  if (quests.length) st.zone = 'list';
  render();
}
export function closeMenu() { st.open = false; }

// ---- Volume ----
function nudge(id, dir) {
  const input = $(`${id}-slider`);
  input.value = Math.max(0, Math.min(100, Number(input.value) + dir * SLIDER_STEP));
  input.dispatchEvent(new Event('input'));
}
function initSlider(id, initial, onChange) {
  const input = $(`${id}-slider`);
  const apply = () => {
    $(`${id}-fill`).style.width = `${input.value}%`;
    $(`${id}-thumb`).style.left = `${input.value}%`;
    $(`${id}-value`).textContent = `${input.value}%`;
  };
  input.value = Math.round(initial * 100);
  apply();
  input.addEventListener('input', () => { apply(); onChange(Number(input.value) / 100); });
}
// Set a volume from code (loading a save); its normal handler follows.
export function setVolumeSlider(id, v) {
  const input = $(`${id}-slider`);
  input.value = Math.round(Math.max(0, Math.min(1, v)) * 100);
  input.dispatchEvent(new Event('input'));
}

export function initMenu(handlers) {
  h = handlers;
  initSlider('music', h.audio.getMusicVolume(), h.audio.setMusicVolume);
  initSlider('sfx', h.audio.getSfxVolume(), h.audio.setSfxVolume);
  $('btn-travel').addEventListener('click', travel);
}
