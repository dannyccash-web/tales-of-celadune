// The one-screen Inventory (2026-12-16, Danny): worn gear + stats on the left,
// the bag on the right, and details for whatever is focused under the bag.
//
// Presentation + keyboard only. main.js owns the state and the rules; it hands
// over a `handlers` object (initInventory):
//   item(id)           -> { name, image, glow, desc, effects, note, actions }
//                         for an item in the bag
//   slot(slotName)     -> the same shape for a worn slot, plus { empty }
//   stats()            -> [[label, value], ...]
//   onAction(id, action) / onDenied()
//
// KEYS. There are no levels to enter: the arrows walk the whole screen.
//   Arrows  move through the bag; Left off the bag's edge goes to the worn
//           gear, Up off its top row goes to the tabs (Left/Right switch tab).
//   Space   on an item or slot steps into its action buttons; on a button it
//           does it.
//   Escape  backs out: buttons -> browsing -> closes the Inventory.
import { categoryFor, SLOT_LABEL } from './data/items.js';
import { $, el, itemImg, fxLine } from './dom.js';
import { ItemGrid, drawDetail, drawTabs, byKind, ARROWS, isYes } from './itemgrid.js';

const TABS = [
  ['all', 'All'], ['equipment', 'Armor'], ['weapons', 'Weapons'],
  ['magic', 'Magic'], ['items', 'Items'], ['quest', 'Quest'],
];
// The worn slots as laid out on screen: [left column, right column] per row.
const GEAR = [['head', 'mainhand'], ['clothing', 'offhand'], ['hands', 'spell'], ['feet', 'item']];

let handlers = null;
let source = { inventory: [], catalog: {}, equipment: {} };
const st = {
  open: false,
  zone: 'bag',     // 'bag' | 'tabs' | 'gear'
  tab: 'all',
  row: 0, col: 1,  // focused gear slot
  mode: 'browse',  // 'browse' | 'actions'
  action: 0,
};
const bag = new ItemGrid($('inv-bag'), (i, again) => {
  st.zone = 'bag'; st.mode = 'browse';
  if (again) enterActions(); else render();
});

const tabOf = (def) => (def.questItem ? 'quest' : categoryFor(def));
const isWorn = (id, def) => !!def.slot && source.equipment[def.slot] === id;

// What the bag shows: everything except the one copy being worn. A readied
// battle item (a stack of potions) lives in its slot as a whole.
function bagEntries(tab) {
  return source.inventory
    .map(({ id, qty }) => ({ id, def: source.catalog[id], qty }))
    .filter((e) => e.def)
    .map((e) => (isWorn(e.id, e.def) ? { ...e, qty: e.def.slot === 'item' ? 0 : e.qty - 1 } : e))
    .filter((e) => e.qty > 0 && (tab === 'all' || tabOf(e.def) === tab))
    .sort(byKind);
}

const focusedSlot = () => GEAR[st.row][st.col];
// What the detail strip is about right now.
function focusView() {
  if (!handlers) return null;
  if (st.zone === 'gear') return { slot: focusedSlot(), ...handlers.slot(focusedSlot()) };
  if (st.zone === 'bag' && bag.current) return handlers.item(bag.current.id);
  return null;
}
const actionsFor = (view) => view?.actions || [];

// ---- Rendering ----
function render() {
  bag.setItems(bagEntries(st.tab));
  if (st.zone === 'bag' && !bag.items.length) st.zone = 'tabs';
  drawTabs($('inv-tabs'), TABS, st.tab, st.zone === 'tabs', (id) => { setTab(id); st.zone = 'tabs'; render(); });
  bag.draw(st.tab, st.zone === 'bag');
  renderGear();
  renderStats();
  renderDetail();
}

function renderDetail() {
  const view = focusView();
  if (!view) {
    const n = bag.items.length;
    drawDetail($('inv-detail'), {
      name: st.tab === 'all' ? 'Everything in your bag' : TABS.find(([id]) => id === st.tab)[1],
      desc: n ? `${n} ${n === 1 ? 'item' : 'items'}` : 'Nothing here yet.',
    });
    return;
  }
  const acts = actionsFor(view);
  st.action = Math.max(0, Math.min(st.action, acts.length - 1));
  drawDetail($('inv-detail'), view.empty ? { ...view, effects: [] } : view, acts.map((a, i) => ({
    label: a.label,
    lit: st.mode === 'actions' && st.action === i,
    onClick: () => { st.mode = 'actions'; st.action = i; runAction(); },
  })));
}

// Like the bag's tiles, the worn slots are only rebuilt when they change.
function renderGear() {
  const root = $('inv-gear');
  const qtyOf = (id) => source.inventory.find((e) => e.id === id)?.qty || 0;
  const key = Object.entries(source.equipment).map(([k, id]) => `${k}:${id}:${k === 'item' ? qtyOf(id) : ''}`).join();
  if (root.dataset.built !== key) {
    root.dataset.built = key;
    root.innerHTML = '';
    buildGear(root, qtyOf);
  }
  // Light the focused slot, and (dimmer) the one the focused bag item would go into.
  const f = st.zone === 'bag' && bag.current;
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
    (v?.effects || []).forEach((fx) => pop.appendChild(fxLine(fx)));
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
  (handlers ? handlers.stats() : []).forEach(([label, value]) => {
    const cell = el('div', 'inv-stat');
    cell.append(el('div', 'inv-stat-num', value), el('div', 'inv-stat-label', label));
    root.appendChild(cell);
  });
}

// ---- Moving around ----
function setTab(id) {
  st.tab = id; st.mode = 'browse'; st.action = 0;
  bag.reset();
}
function move(dx, dy) {
  if (st.zone === 'tabs') {
    if (dy > 0) { if (bag.items.length) { st.zone = 'bag'; bag.reset(); } return; }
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
    if (!bag.items.length) { st.zone = 'tabs'; return; }
    st.zone = 'bag';
    bag.enterAtRow(st.row);
    return;
  }
  const edge = bag.move(dx, dy);
  if (edge === 'left') { st.zone = 'gear'; st.row = bag.visibleRow; st.col = 1; }
  if (edge === 'up') st.zone = 'tabs';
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
  const id = view.slot ? source.equipment[view.slot] : bag.current.id;
  const slot = source.catalog[id]?.slot;
  const before = slot && source.equipment[slot];
  st.mode = 'browse'; st.action = 0;
  handlers.onAction(id, act.id); // re-renders through updateItemsPanel()
  if (act.id === 'equip') {
    // Stay with the swap: focus whatever came off, so swapping back is one step.
    const i = bag.items.findIndex((e) => e.id === before);
    if (i >= 0) bag.index = i;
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
// Returns true when the Inventory should close.
export function inventoryKey(key) {
  const d = ARROWS[key];
  if (st.mode === 'actions') {
    const n = actionsFor(focusView()).length;
    if (key === 'Escape') { st.mode = 'browse'; st.action = 0; render(); }
    else if (d) { st.action = Math.max(0, Math.min(n - 1, st.action + d[0] + d[1])); render(); }
    else if (isYes(key)) runAction();
    return false;
  }
  if (key === 'Escape') return true;
  if (d) { move(...d); render(); return false; }
  if (isYes(key)) { if (st.zone === 'tabs') { move(0, 1); render(); } else enterActions(); }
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
