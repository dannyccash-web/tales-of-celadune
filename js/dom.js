// Small drawing helpers shared by the UI modules (ui.js, inventory.js, shop.js,
// menu.js). No game state in here.

export const $ = (id) => document.getElementById(id);

export function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

// Remove, reflow, re-add: replays a CSS animation that lives on `cls`.
export function replay(node, cls) {
  node.classList.remove(cls);
  void node.offsetWidth;
  node.classList.add(cls);
}

// An enchanted weapon carries a `glow` colour (items.js's generator). Any place
// an item's image is shown runs it through here, so the glow follows the item
// everywhere without each of those needing to know about enchanting. A plain
// item clears it, so re-using an <img> can't leave a stale glow.
//
// The glow pulses slowly (2026-10-13, Danny): the colour rides on a CSS custom
// property (--glow) and .enchant-glow runs the shared `enchant-pulse` keyframes
// (style.css), so every enchanted item, and every enemy under an enchantment's
// effect (ui.js setEnemyGlow), breathes in step.
export function applyGlow(node, color) {
  if (!node) return;
  node.style.filter = '';
  if (color) node.style.setProperty('--glow', color);
  else node.style.removeProperty('--glow');
  node.classList.toggle('enchant-glow', !!color);
}
export const applyItemGlow = (img, def) => applyGlow(img, def?.glow || null);

export function itemImg(def, cls) {
  const img = el('img', cls);
  img.src = def.image;
  img.alt = def.name || '';
  applyItemGlow(img, def);
  return img;
}

// One effect line (items.js effectLinesFor): bonuses green, drawbacks red,
// plain facts uncoloured.
export const fxLine = (fx) => el('div', `inv-fx${fx.bad ? ' bad' : fx.good ? ' good' : ''}`, fx.text);

// Scroll `box` just enough to show `row`. Plain offsetTop math, not
// scrollIntoView: that miscalculates inside the CSS-scaled #stage. `box` must
// be positioned (it's the row's offsetParent).
export function keepInView(box, row, pad = 8) {
  if (!row) return;
  const top = row.offsetTop - pad, bottom = row.offsetTop + row.offsetHeight + pad;
  if (top < box.scrollTop) box.scrollTop = top;
  else if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight;
}
