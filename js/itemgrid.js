// The 8 x 4 item grid and the detail strip under it, shared by the Inventory
// (inventory.js) and the shop (shop.js). More than four rows scroll inside the
// grid; keyboard focus keeps its row in view.
import { el, itemImg, fxLine } from './dom.js';

const COLS = 8;
const ROWS = 4;

export class ItemGrid {
  // onPick(i, again): a tile was clicked; `again` if it was already the lit one.
  constructor(root, onPick) {
    this.root = root;
    this.onPick = onPick;
    this.items = []; // [{ id, def, qty, price? }]
    this.index = 0;
    this.top = 0;    // first visible row
    this.lit = false;
    // The mouse wheel scrolls natively; remember where it ended up so the next
    // key press carries on from there.
    root.addEventListener('scroll', () => {
      if (root.offsetParent) this.top = Math.round(root.scrollTop / this.rowPitch());
    });
  }

  get current() { return this.items[this.index] || null; }
  reset() { this.index = 0; this.top = 0; }

  setItems(items) {
    this.items = items;
    this.index = Math.max(0, Math.min(this.index, items.length - 1));
  }

  // `name` tells different lists apart (a tab id). Tiles are only rebuilt when
  // their contents change; moving the selection just moves classes, so nothing
  // flickers and an enchantment's pulse doesn't restart with every key press.
  draw(name, lit) {
    const { root } = this;
    this.lit = lit;
    const rows = Math.max(ROWS, Math.ceil(this.items.length / COLS));
    const key = `${name}|${this.items.map((e) => `${e.id}:${e.qty}:${e.price ?? ''}`).join()}`;
    if (root.dataset.built !== key) {
      root.dataset.built = key;
      root.innerHTML = '';
      for (let i = 0; i < rows * COLS; i++) root.appendChild(this.tile(this.items[i], i));
      root.classList.toggle('scrolls', rows > ROWS);
    }
    [...root.children].forEach((t, i) => t.classList.toggle('focused', lit && i === this.index));
    if (lit) {
      const r = Math.floor(this.index / COLS);
      if (r < this.top) this.top = r;
      if (r > this.top + ROWS - 1) this.top = r - ROWS + 1;
    }
    this.top = Math.max(0, Math.min(rows - ROWS, this.top));
    root.scrollTop = this.top * this.rowPitch();
  }

  tile(e, i) {
    const t = el('div', 'inv-tile' + (e ? '' : ' empty'));
    if (!e) return t;
    t.dataset.itemId = e.id;
    t.appendChild(itemImg(e.def));
    if (e.qty > 1 && e.qty !== Infinity) t.appendChild(el('span', 'inv-qty' + (e.price != null ? ' top' : ''), e.qty));
    if (e.price != null) {
      const p = el('span', 'inv-price', e.price);
      p.appendChild(el('span', 'coin'));
      t.appendChild(p);
    }
    if (e.def.questItem) t.appendChild(el('div', 'quest-badge'));
    t.addEventListener('click', () => {
      const again = this.lit && this.index === i;
      this.index = i;
      this.onPick(i, again);
    });
    return t;
  }

  rowPitch() {
    const t = this.root.children;
    return t.length > COLS ? (t[COLS].offsetTop - t[0].offsetTop) || 1 : 1;
  }

  // Move the selection. Returns 'left' or 'up' when that runs off the edge.
  move(dx, dy) {
    const row = Math.floor(this.index / COLS), col = this.index % COLS;
    if (dx < 0 && col === 0) return 'left';
    if (dy < 0 && row === 0) return 'up';
    if (dx && col + dx < COLS && this.index + dx < this.items.length) this.index += dx;
    if (dy < 0) this.index -= COLS;
    if (dy > 0 && row < Math.floor((this.items.length - 1) / COLS)) this.index = Math.min(this.index + COLS, this.items.length - 1);
    return null;
  }

  // Which visible row the selection is on, and entering at a visible row.
  get visibleRow() { return Math.max(0, Math.min(ROWS - 1, Math.floor(this.index / COLS) - this.top)); }
  enterAtRow(r) {
    this.index = Math.min((this.top + r) * COLS, Math.floor((this.items.length - 1) / COLS) * COLS);
  }
}

// The strip under the grid: picture, name, description, effects, buttons.
// view: { name, image?, glow?, desc, effects?, note? }
// buttons: [{ label, price?, lit, onClick }]
export function drawDetail(root, view, buttons = []) {
  const oldArt = root.querySelector('.inv-detail-art img');
  root.innerHTML = '';
  const main = el('div', 'inv-detail-main');
  const art = el('div', 'inv-detail-art');
  const text = el('div', 'inv-detail-text');
  const side = el('div', 'inv-effects');
  const foot = el('div', 'inv-foot');
  main.append(art, text, side);
  root.append(main, foot);
  if (view.image) art.appendChild(oldArt?.alt === view.name ? oldArt : itemImg(view));
  text.append(el('h2', null, view.name), el('p', null, view.desc));
  (view.effects || []).forEach((fx) => side.appendChild(fxLine(fx)));
  if (view.note) side.appendChild(el('div', 'inv-fx note', view.note));
  buttons.forEach((b) => {
    const n = el('div', 'inv-btn' + (b.lit ? ' focused' : ''), b.label);
    if (b.price != null) { n.appendChild(el('span', 'inv-btn-price', b.price)); n.appendChild(el('span', 'coin')); }
    n.addEventListener('click', b.onClick);
    foot.appendChild(n);
  });
}

// Tabs along the top of a panel: tabs is [[id, label], ...].
export function drawTabs(root, tabs, active, lit, onPick) {
  root.innerHTML = '';
  tabs.forEach(([id, label]) => {
    const t = el('div', 'inv-tab', label);
    t.classList.toggle('active', id === active);
    t.classList.toggle('focused', lit && id === active);
    t.addEventListener('click', () => onPick(id));
    root.appendChild(t);
  });
}

// Arrow key -> [dx, dy]
export const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
export const isYes = (key) => key === ' ' || key === 'Enter';

// Order items are listed in: gear by slot, then supplies, then everything
// else, quest items last. Ties keep the order they were picked up.
const SORT = ['head', 'clothing', 'hands', 'feet', 'mainhand', 'offhand', 'spell', 'item'];
const rank = (d) => (d.questItem ? 99 : SORT.includes(d.slot) ? SORT.indexOf(d.slot) : 50);
export const byKind = (a, b) => rank(a.def) - rank(b.def); // Array.sort is stable
