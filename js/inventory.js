// The one-screen Inventory (2026-12-16, Danny): worn gear + stats on the left,
// the bag on the right, and details for whatever is focused under the bag.
//
// Presentation + keyboard only. main.js owns the state and the rules; it hands
// over a `handlers` object (initInventory):
//   item(id)           -> { name, image, glow, desc, worn, rows, gains, losses, note, actions }
//                         for an item in the bag
//   slot(slotName)     -> the same shape for a worn slot, plus { label, effects, empty }
//   stats(id | null)   -> [{ label, now, next, dir }]; `id` previews wearing that item
//   onAction(id, action) / onDenied()
//
// KEYS. There are no levels to enter: the arrows walk the whole screen.
//   Arrows  move through the bag; Left off the bag's edge goes to the worn
//           gear, Up off its top row goes to the tabs (Left/Right switch tab).
//   Space   on an item or slot steps into its action buttons; on a button it
//           does it; on "Drop it?" it means yes.
//   Escape  backs out: confirm -> buttons -> browsing -> closes the Inventory.
import { categoryFor, SLOT_LABEL } from './data/items.js';
import { applyItemGlow } from './ui.js';

const $ = (id) => document.getElementById(id);
const COLS = 8;
const ROWS = 4; // rows visible at once; more than that scrolls inside the bag
const TABS = [
  ['all', 'All'], ['equipment', 'Armor'], ['weapons', 'Weapons'],
  ['magic', 'Magic'], ['items', 'Items'], ['quest', 'Quest'],
];
// The worn slots as laid out on screen: [left column, right column] per row.
const GEAR = [['head', 'mainhand'], ['clothing', 'offhand'], ['hands', 'spell'], ['feet', 'item']];
// Bag order within "All" (and every tab): gear by slot, then supplies, then
// everything else, quest items last. Ties keep the order they were picked up.
const SORT = ['head', 'clothing', 'hands', 'feet', 'mainhand', 'offhand', 'spell', 'item'];

let handlers = null;
let bag = [];      // [{ id, qty, def }] shown in the current tab
let source = { inventory: [], catalog: {}, equipment: {} };
const st = {
  open: false,
  zone: 'bag',     // 'bag' | 'tabs' | 'gear'
  tab: 'all',
  index: 0,        // focused bag tile
  top: 0,          // first visible bag row
  row: 0, col: 1,  // focused gear slot
  mode: 'browse',  // 'browse' | 'actions' | 'confirm' (Drop it? yes/no)
  action: 0,
};

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}
function itemImg(def, cls) {
  const img = el('img', cls);
  img.src = def.image;
  img.alt = def.name;
  applyItemGlow(img, def);
  return img;
}

const tabOf = (def) => (def.questItem ? 'quest' : categoryFor(def));
const isWorn = (id, def) => !!def.slot && source.equipment[def.slot] === id;

// What the bag shows: everything except the one copy being worn. A readied
// battle item (a stack of potions) lives in its slot as a whole.
function bagEntries(tab) {
  const rank = (d) => (d.questItem ? 99 : SORT.includes(d.slot) ? SORT.indexOf(d.slot) : 50);
  return source.inventory
    .map(({ id, qty }) => ({ id, def: source.catalog[id], qty }))
    .filter((e) => e.def)
    .map((e) => (isWorn(e.id, e.def) ? { ...e, qty: e.def.slot === 'item' ? 0 : e.qty - 1 } : e))
    .filter((e) => e.qty > 0 && (tab === 'all' || tabOf(e.def) === tab))
    .sort((a, b) => rank(a.def) - rank(b.def)); // stable
}

const focusedSlot = () => GEAR[st.row][st.col];
// What the detail strip is about right now.
function focusView() {
  if (!handlers) return null;
  if (st.zone === 'gear') return { slot: focusedSlot(), ...handlers.slot(focusedSlot()) };
  if (st.zone === 'bag' && bag[st.index]) return handlers.item(bag[st.index].id);
  return null;
}
// A slot's own actions, plus "Swap"/"Choose" when the bag holds something for it.
function actionsFor(view) {
  if (!view) return [];
  const acts = [...view.actions];
  if (view.slot && firstFor(view.slot) >= 0) acts.push({ id: 'browse', label: view.empty ? 'Choose' : 'Swap' });
  return acts;
}
const firstFor = (slot) => bagEntries('all').findIndex((e) => e.def.slot === slot && !e.def.questItem);

// ---- Rendering ----
function render() {
  if (!$('inv-bag')) return;
  bag = bagEntries(st.tab);
  st.index = Math.max(0, Math.min(st.index, bag.length - 1));
  if (st.zone === 'bag' && !bag.length) st.zone = 'tabs';
  const view = focusView();
  renderTabs();
  renderBag();
  renderGear();
  renderStats();
  renderDetail(view);
}

function renderTabs() {
  const root = $('inv-tabs');
  root.innerHTML = '';
  TABS.forEach(([id, label]) => {
    const t = el('div', 'inv-tab', label);
    t.classList.toggle('active', st.tab === id);
    t.classList.toggle('focused', st.zone === 'tabs' && st.tab === id);
    t.addEventListener('click', () => { setTab(id); st.zone = 'tabs'; render(); });
    root.appendChild(t);
  });
}

// The tiles are only rebuilt when their contents change; moving the selection
// just moves classes, so nothing flickers and the enchantment pulse on glowing
// items doesn't restart with every key press.
function changed(root, key) {
  if (root.dataset.built === key) return false;
  root.dataset.built = key;
  root.innerHTML = '';
  return true;
}
function renderBag() {
  const root = $('inv-bag');
  const rows = Math.max(ROWS, Math.ceil(bag.length / COLS));
  if (changed(root, `${st.tab}|${bag.map((e) => `${e.id}:${e.qty}`).join()}`)) buildBag(root, rows);
  [...root.children].forEach((t, i) => t.classList.toggle('focused', st.zone === 'bag' && i === st.index));
  // Keep the focused row in view, moving by whole rows. Plain scrollTop math,
  // not scrollIntoView: that miscalculates inside the CSS-scaled #stage.
  if (st.zone === 'bag') {
    const r = Math.floor(st.index / COLS);
    if (r < st.top) st.top = r;
    if (r > st.top + ROWS - 1) st.top = r - ROWS + 1;
  }
  st.top = Math.max(0, Math.min(rows - ROWS, st.top));
  root.scrollTop = st.top * rowPitch(root);
}
function buildBag(root, rows) {
  for (let i = 0; i < rows * COLS; i++) {
    const e = bag[i];
    const t = el('div', 'inv-tile' + (e ? '' : ' empty'));
    if (e) {
      t.dataset.itemId = e.id;
      t.appendChild(itemImg(e.def));
      if (e.qty > 1) t.appendChild(el('span', 'inv-qty', e.qty));
      if (e.def.questItem) t.appendChild(el('div', 'quest-badge'));
      t.addEventListener('click', () => {
        const again = st.zone === 'bag' && st.index === i;
        st.zone = 'bag'; st.index = i; st.mode = 'browse';
        if (again) enterActions(); else render();
      });
    }
    root.appendChild(t);
  }
  root.classList.toggle('scrolls', rows > ROWS);
}
function rowPitch(root) {
  const t = root.children;
  return t.length > COLS ? t[COLS].offsetTop - t[0].offsetTop : 1;
}

function renderGear() {
  const root = $('inv-gear');
  const qtyOf = (id) => source.inventory.find((e) => e.id === id)?.qty || 0;
  const key = Object.entries(source.equipment).map(([k, id]) => `${k}:${id}:${k === 'item' ? qtyOf(id) : ''}`).join();
  if (changed(root, key)) buildGear(root, qtyOf);
  // Light the focused slot, and (dimmer) the one the focused bag item would go into.
  const f = st.zone === 'bag' && bag[st.index];
  [...root.children].forEach((cell) => {
    const slot = cell.dataset.slot;
    cell.classList.toggle('focused', st.zone === 'gear' && slot === focusedSlot());
    cell.classList.toggle('target', !!f && f.def.slot === slot && !f.def.questItem);
  });
}
function buildGear(root, qtyOf) {
  GEAR.forEach((pair, r) => pair.forEach((slot, c) => {
    const v = handlers ? handlers.slot(slot) : null;
    const id = source.equipment[slot];
    const def = id && source.catalog[id];
    const cell = el('div', `inv-slot ${c ? 'right' : 'left'}${def ? '' : ' empty'}`);
    cell.dataset.slot = slot;
    const tile = el('div', 'inv-tile' + (def ? '' : ' empty'));
    if (def) {
      tile.appendChild(itemImg(def));
      if (slot === 'item' && qtyOf(id) > 1) tile.appendChild(el('span', 'inv-qty', qtyOf(id)));
    }
    const pop = el('div', 'inv-callout');
    pop.appendChild(el('div', 'inv-callout-slot', SLOT_LABEL[slot]));
    pop.appendChild(el('div', 'inv-callout-name', def ? def.name : 'Empty'));
    (v?.effects || []).forEach((fx) => pop.appendChild(el('div', `inv-fx${fx.bad ? ' bad' : ''}`, fx.text)));
    cell.append(tile, pop);
    cell.addEventListener('click', () => {
      const again = st.zone === 'gear' && st.row === r && st.col === c;
      st.zone = 'gear'; st.row = r; st.col = c; st.mode = 'browse';
      if (again) enterActions(); else render();
    });
    root.appendChild(cell);
  }));
}

function renderStats() {
  const root = $('inv-stats');
  root.innerHTML = '';
  const previewId = st.zone === 'bag' ? bag[st.index]?.id : null;
  (handlers ? handlers.stats(previewId) : []).forEach((s) => {
    const cell = el('div', 'inv-stat');
    const line = el('div', 'inv-stat-num', s.now);
    if (s.next != null && s.next !== s.now) line.appendChild(el('span', s.dir < 0 ? 'down' : 'up', `→ ${s.next}`));
    cell.append(line, el('div', 'inv-stat-label', s.label));
    root.appendChild(cell);
  });
}

function renderDetail(view) {
  const root = $('inv-detail');
  const oldArt = root.querySelector('.inv-detail-art img');
  root.innerHTML = '';
  const main = el('div', 'inv-detail-main');
  const art = el('div', 'inv-detail-art');
  const text = el('div', 'inv-detail-text');
  const cmp = el('div', 'inv-compare');
  main.append(art, text, cmp);
  const foot = el('div', 'inv-foot');
  const btns = el('div', 'inv-actions');
  const keys = el('div', 'inv-keys');
  foot.append(btns, keys);
  root.append(main, foot);

  if (!view) {
    const label = TABS.find(([id]) => id === st.tab)[1];
    text.appendChild(el('h2', null, st.tab === 'all' ? 'Everything in your bag' : label));
    text.appendChild(el('p', null, bag.length ? `${bag.length} ${bag.length === 1 ? 'item' : 'items'}` : 'Nothing here yet.'));
    hint(keys, bag.length ? [['← →', 'Switch'], ['↓', 'Items'], ['Esc', 'Close']] : [['← →', 'Switch'], ['Esc', 'Close']]);
    return;
  }

  if (view.image) art.appendChild(oldArt?.alt === view.name ? oldArt : itemImg(view));
  text.appendChild(el('h2', null, view.name));
  text.appendChild(el('p', null, view.desc));
  if (view.worn) {
    const r = el('div', 'inv-cmp-row');
    r.append(el('span', null, 'Now using'), el('strong', null, view.worn));
    cmp.appendChild(r);
  }
  (view.rows || []).forEach((row) => {
    const r = el('div', 'inv-cmp-row');
    const val = el('strong');
    val.append(document.createTextNode(`${row.from} → `), el('span', row.dir < 0 ? 'down' : row.dir > 0 ? 'up' : null, row.to));
    r.append(el('span', null, row.label), val);
    cmp.appendChild(r);
  });
  (view.gains || []).forEach((fx) => cmp.appendChild(el('div', `inv-fx${fx.bad ? ' bad' : ''}`, fx.text)));
  (view.losses || []).forEach((fx) => cmp.appendChild(el('div', 'inv-fx lost', `Lose: ${fx.text}`)));
  if (view.note) cmp.appendChild(el('div', 'inv-fx note', view.note));

  if (st.mode === 'confirm') {
    btns.appendChild(el('span', 'inv-ask', `Drop ${view.name}?`));
    ['Yes', 'No'].forEach((label, i) => btns.appendChild(button(label, i, () => { st.action = i; confirmChoice(); })));
    hint(keys, [['Space', st.action === 0 ? 'Yes' : 'No'], ['Esc', 'No']]);
    return;
  }
  const acts = actionsFor(view);
  st.action = Math.max(0, Math.min(st.action, acts.length - 1));
  acts.forEach((a, i) => btns.appendChild(button(a.label, i, () => { st.mode = 'actions'; st.action = i; runAction(); })));
  if (st.mode === 'actions') hint(keys, [...(acts.length > 1 ? [['← →', 'Choose']] : []), ['Space', acts[st.action]?.label || ''], ['Esc', 'Back']]);
  else hint(keys, [['Arrows', 'Move'], ...(acts.length ? [['Space', 'Select']] : []), ['Esc', 'Close']]);
}
function button(label, i, onClick) {
  const b = el('div', 'inv-btn', label);
  b.classList.toggle('focused', st.mode !== 'browse' && st.action === i);
  b.addEventListener('click', onClick);
  return b;
}
function hint(root, pairs) {
  pairs.forEach(([k, what]) => { root.append(el('span', 'inv-key', k), el('span', 'inv-key-what', what)); });
}

// ---- Moving around ----
function setTab(id) {
  st.tab = id; st.index = 0; st.top = 0; st.mode = 'browse'; st.action = 0;
}
function move(dx, dy) {
  if (st.zone === 'tabs') {
    if (dy > 0) { if (bag.length) { st.zone = 'bag'; st.index = 0; } return; }
    const i = TABS.findIndex(([id]) => id === st.tab) + dx;
    if (i < 0) { st.zone = 'gear'; st.row = 0; st.col = 1; return; }
    if (dx && i < TABS.length) setTab(TABS[i][0]);
    return;
  }
  if (st.zone === 'gear') {
    if (dy) { st.row = Math.max(0, Math.min(GEAR.length - 1, st.row + dy)); return; }
    if (dx < 0) { st.col = 0; return; }
    if (st.col === 0) { st.col = 1; return; }
    // Off the right edge: into the bag at the same height, or the tabs if it's empty.
    if (!bag.length) { st.zone = 'tabs'; return; }
    st.zone = 'bag';
    st.index = Math.min((st.top + st.row) * COLS, Math.floor((bag.length - 1) / COLS) * COLS);
    return;
  }
  const row = Math.floor(st.index / COLS), col = st.index % COLS;
  if (dx < 0 && col === 0) { st.zone = 'gear'; st.row = Math.max(0, Math.min(GEAR.length - 1, row - st.top)); st.col = 1; return; }
  if (dx) { if (col + dx < COLS && st.index + dx < bag.length) st.index += dx; return; }
  if (dy < 0 && row === 0) { st.zone = 'tabs'; return; }
  if (dy < 0) { st.index -= COLS; return; }
  if (row < Math.floor((bag.length - 1) / COLS)) st.index = Math.min(st.index + COLS, bag.length - 1);
}

// ---- Acting ----
function enterActions() {
  const acts = actionsFor(focusView());
  if (!acts.length) { handlers.onDenied?.(); render(); return; }
  st.mode = 'actions'; st.action = 0;
  render();
}
function runAction() {
  const view = focusView();
  const act = actionsFor(view)[st.action];
  if (!act) return;
  if (act.id === 'drop') { st.mode = 'confirm'; st.action = 0; render(); return; }
  if (act.id === 'browse') { // jump to the first thing in the bag that fits this slot
    const slot = view.slot;
    const def = bagEntries('all')[firstFor(slot)].def;
    setTab(tabOf(def));
    st.index = bagEntries(st.tab).findIndex((e) => e.def.slot === slot);
    st.zone = 'bag';
    render();
    return;
  }
  const id = view.slot ? source.equipment[view.slot] : bag[st.index].id;
  const slot = source.catalog[id]?.slot;
  const before = slot && source.equipment[slot];
  st.mode = 'browse'; st.action = 0;
  handlers.onAction(id, act.id); // re-renders through updateInventory()
  if (act.id === 'equip') {
    // Stay with the swap: focus whatever came off, so swapping back is one step.
    const i = bag.findIndex((e) => e.id === before);
    if (i >= 0) st.index = i;
    render();
    const cell = document.querySelector(`.inv-slot[data-slot="${slot}"]`);
    if (cell) { // brief glow (style.css); taken off again so reopening doesn't replay it
      cell.classList.add('just-equipped');
      setTimeout(() => cell.classList.remove('just-equipped'), 900);
    }
    return;
  }
  render();
}
function confirmChoice() {
  const yes = st.action === 0;
  const id = bag[st.index]?.id;
  st.mode = 'browse'; st.action = 0;
  if (yes && id) handlers.onAction(id, 'remove');
  render();
}

// Returns true when the Inventory should close.
export function inventoryKey(key) {
  const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[key];
  const yes = key === ' ' || key === 'Enter';
  if (st.mode === 'confirm') {
    if (key === 'Escape') { st.action = 1; confirmChoice(); }
    else if (d) { st.action = 1 - st.action; render(); }
    else if (yes) confirmChoice();
    return false;
  }
  if (st.mode === 'actions') {
    const n = actionsFor(focusView()).length;
    if (key === 'Escape') { st.mode = 'browse'; st.action = 0; render(); }
    else if (d) { st.action = Math.max(0, Math.min(n - 1, st.action + d[0] + d[1])); render(); }
    else if (yes) runAction();
    return false;
  }
  if (key === 'Escape') return true;
  if (d) { move(...d); render(); return false; }
  if (yes) { if (st.zone === 'tabs') { move(0, 1); render(); } else enterActions(); }
  return false;
}

// Always opens on "All" with the first item lit.
export function openInventory() {
  st.open = true;
  setTab('all');
  st.zone = 'bag'; st.row = 0; st.col = 1;
  render();
}
export function closeInventory() { st.open = false; st.mode = 'browse'; }

export function initInventory(h) { handlers = h; }

// Called by main.js whenever the inventory or equipment changes.
export function updateItemsPanel(inventory, catalog, equipment = {}) {
  source = { inventory, catalog, equipment };
  if (st.open) render();
}

// The mouse wheel scrolls the bag natively; remember where it ended up so the
// next key press carries on from there.
$('inv-bag')?.addEventListener('scroll', () => {
  if (st.open) st.top = Math.round($('inv-bag').scrollTop / rowPitch($('inv-bag')));
});
