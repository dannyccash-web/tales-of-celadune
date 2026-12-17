// The shop (2026-12-17, Danny): the same layout as the Inventory. The vendor
// and both purses on the left; Buy / Sell tabs, the item grid with prices, and
// details for the focused item on the right. It opens over a vendor's dialogue
// (Buy or Sell in their menu) and Escape goes back to it.
//
// Presentation + keyboard only. main.js (openVendorShop) hands over:
//   vendor            { name, role, portrait }
//   tab               'buy' | 'sell' to start on
//   list(tab)         -> [{ id, def, qty, price }]
//   item(id, tab)     -> the detail view { name, image, glow, desc, effects, note }
//   purses()          -> { player, vendor }
//   onTrade(tab, id)  / onBack()
//
// KEYS. Arrows walk the grid; Up off its top row goes to the tabs. Space on an
// item lights its Buy/Sell button, Space again trades (and stays there, so
// buying three potions is three presses). Escape backs out one step.
import { $, el, replay } from './dom.js';
import { ItemGrid, drawDetail, drawTabs, ARROWS, isYes } from './itemgrid.js';

const TABS = [['buy', 'Buy'], ['sell', 'Sell']];
let h = null; // the open shop, or null
const st = { tab: 'buy', zone: 'grid' }; // zone: 'grid' | 'tabs' | 'button'
const grid = new ItemGrid($('shop-grid'), (i, again) => {
  st.zone = again ? 'button' : 'grid';
  render();
});

export const isShopOpen = () => !!h;

function render() {
  grid.setItems(h.list(st.tab));
  if (!grid.items.length) st.zone = 'tabs';
  drawTabs($('shop-tabs'), TABS, st.tab, st.zone === 'tabs', (id) => { setTab(id); render(); });
  grid.draw(st.tab, st.zone !== 'tabs');
  const { player, vendor } = h.purses();
  setPurse($('shop-gold-player'), player);
  setPurse($('shop-gold-vendor'), vendor);
  const e = grid.current;
  if (st.zone === 'tabs' || !e) {
    const n = grid.items.length;
    drawDetail($('shop-detail'), st.tab === 'buy'
      ? { name: 'For sale', desc: n ? `${n} ${n === 1 ? 'item' : 'items'}` : 'Nothing for sale right now.' }
      : { name: 'Your bag', desc: n ? `${n} ${n === 1 ? 'item' : 'items'} to sell` : 'You have nothing to sell.' });
    return;
  }
  drawDetail($('shop-detail'), h.item(e.id, st.tab), [{
    label: st.tab === 'buy' ? 'Buy' : 'Sell', price: e.price, lit: st.zone === 'button', onClick: trade,
  }]);
}

// The number blinks gold when it changes.
function setPurse(node, gold) {
  const text = Number(gold || 0).toLocaleString();
  if (node.textContent === text) return;
  const first = !node.textContent;
  node.textContent = text;
  if (!first) replay(node, 'purse-changed');
}

function setTab(id) { st.tab = id; st.zone = 'tabs'; grid.reset(); }

function trade() {
  const e = grid.current;
  if (!e) return;
  h.onTrade(st.tab, e.id);
  if (!h) return; // main.js closed the shop (Rodrigo handing over the Glaive)
  // Still have that item? Stay on the button. Otherwise back to the grid.
  const i = h.list(st.tab).findIndex((x) => x.id === e.id);
  if (i >= 0) { grid.index = i; st.zone = 'button'; } else st.zone = 'grid';
  render();
}

export function shopKey(key) {
  if (!h) return;
  const d = ARROWS[key];
  if (st.zone === 'button') {
    if (isYes(key)) { trade(); return; }
    if (key === 'Escape') { st.zone = 'grid'; render(); }
    return;
  }
  if (key === 'Escape') { const back = h.onBack; closeShop(); back?.(); return; }
  if (st.zone === 'tabs') {
    if (d?.[0]) { const t = d[0] < 0 ? 'buy' : 'sell'; if (t !== st.tab) setTab(t); }
    if ((d?.[1] > 0 || isYes(key)) && grid.items.length) { st.zone = 'grid'; grid.reset(); }
    render();
    return;
  }
  if (d) { if (grid.move(...d) === 'up') st.zone = 'tabs'; render(); return; }
  if (isYes(key)) { st.zone = 'button'; render(); }
}

export function openShop(opts) {
  h = opts;
  setTab(opts.tab || 'buy');
  st.zone = 'grid';
  $('shop-name').textContent = opts.vendor.name;
  $('shop-role').textContent = opts.vendor.role || '';
  $('shop-vendor-label').textContent = `${opts.vendor.name.split(' ')[0]}’s gold`;
  $('shop-gold-player').textContent = '';
  $('shop-gold-vendor').textContent = '';
  const art = $('shop-portrait');
  art.src = opts.vendor.portrait;
  $('dialog-window').classList.add('hidden'); // the conversation waits behind the shop
  $('shop').classList.remove('hidden');
  replay(art, 'portrait-enter');
  render();
}
export function closeShop() {
  if (!h) return;
  h = null;
  $('shop').classList.add('hidden');
  $('dialog-window').classList.remove('hidden');
}
