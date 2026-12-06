// Layer 4: fixed UI — HUD, interaction hint, placeholder dialog, toasts.
// Also handles scaling the 1920x1080 stage to fit the browser window.

import { categoryFor, CATEGORY_SLOTS, SLOT_LABEL, statLineFor } from './data/items.js';

const $ = (id) => document.getElementById(id);

export function fitStage() {
  const stage = $('stage');
  const scale = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
  stage.style.transform = `translate(-50%, -50%) scale(${scale})`;
}

export function initStage() {
  fitStage();
  window.addEventListener('resize', fitStage);
}

// The health bar's pixel width scales with the player's max health instead
// of being a fixed CSS size, so it visibly grows as healthMax increases
// later in the game. 30px/point matches the original fixed 300px design at
// healthMax=10; at the new-game default of 5 that's 150px (half width).
const HEALTH_PX_PER_POINT = 30;

export function updateHud(stats) {
  $('health-bar').style.width = `${stats.healthMax * HEALTH_PX_PER_POINT}px`;
  $('health-fill').style.width = `${(stats.health / stats.healthMax) * 100}%`;
  $('health-value').textContent = `${stats.health}/${stats.healthMax}`;
  $('magic-fill').style.width = `${(stats.magic / stats.magicMax) * 100}%`;
  $('magic-value').textContent = `${stats.magic}/${stats.magicMax}`;
  $('gold-value').textContent = stats.gold.toLocaleString();
}

// The magic bar starts hidden in the HTML (index.html's #magic-stat carries
// the "hidden" class by default) — no magic-cost item exists until Ysra's
// Staff (2026-09-10). main.js's addItem reveals it for good the first time
// the player owns one, and reapplies the saved reveal state on New Game/
// Continue (via refreshAllUi) since the DOM itself always starts hidden.
export function setMagicBarVisible(visible) {
  $('magic-stat').classList.toggle('hidden', !visible);
}

// Flash + glow the health fill (remove/reflow/add pattern so it replays on
// every hit, same trick as the dialog portrait's entrance animation). Call
// this alongside updateHud() whenever the player takes damage.
export function flashHealthDamage() {
  const el = $('health-fill');
  el.classList.remove('flash-damage');
  void el.offsetWidth; // force reflow
  el.classList.add('flash-damage');
}

// ---- Placeholder dialog (full dialog system comes later) ----

const RESPONSE_ROW_H = 53; // matches .response line-height
const ARROW_BASE_TOP = 48; // first row, arrow vertically centered

// mode: 'text' (normal line + response list) or 'grid' (a vendor's Buy/Sell
// item grid has taken over the response box — see dialogGridState below).
const dialogState = { open: false, selected: 0, npc: null, onClose: null, typing: false, mode: 'text', pages: [''], page: 0, pageResponses: [], paging: false };

// ---- Typewriter effect for the NPC's dialog line ----
const TYPE_MS_PER_CHAR = 22;
let typeTimer = null;

function startTyping(text) {
  clearInterval(typeTimer);
  const el = $('dialog-line');
  el.textContent = '';
  dialogState.typing = true;
  let i = 0;
  typeTimer = setInterval(() => {
    i += 1;
    el.textContent = text.slice(0, i);
    if (i >= text.length) {
      clearInterval(typeTimer);
      typeTimer = null;
      dialogState.typing = false;
    }
  }, TYPE_MS_PER_CHAR);
}

function finishTyping() {
  if (!dialogState.typing) return;
  clearInterval(typeTimer);
  typeTimer = null;
  dialogState.typing = false;
  $('dialog-line').textContent = dialogState.pages[dialogState.page];
}

// ---- Paged dialogue (2026-07-19, Danny) ----
// A long line is split into pages that fit the frame; the player reads a page,
// picks "Continue" to advance, and the real response options only appear on the
// final page. Split on sentence boundaries, packing sentences up to PAGE_CHARS.
const PAGE_CHARS = 200;
function paginate(text) {
  if (!text) return [''];
  // Sentence = body + terminator(s) + any closing quotes/brackets + trailing
  // space; the final `[^.!?]+` alt catches an un-terminated tail. Lossless by
  // construction — the OLD regex (`[^.!?]+[.!?]*(?:\s+|$)`) silently DROPPED
  // the last word of any sentence ending in a closer, e.g. `...that one.”`
  // rendered as `...that ”`, which is the "dialogue cut off mid-sentence" bug
  // (2026-07-20). Verified lossless across single/multi-page lines.
  const sentences = text.match(/[^.!?]*[.!?]+[”’"')\]]*\s*|[^.!?]+/g) || [text];
  const pages = [];
  let cur = '';
  for (const s of sentences) {
    if (cur && (cur + s).length > PAGE_CHARS) { pages.push(cur.trim()); cur = s; }
    else cur += s;
  }
  if (cur.trim()) pages.push(cur.trim());
  return pages.length ? pages : [text];
}

// Start showing a (possibly multi-page) line. `responses` are the REAL options,
// shown only once the last page is reached; earlier pages show just "Continue".
function beginPagedLine(line, responses, animate = true) {
  dialogState.pages = paginate(line);
  dialogState.page = 0;
  dialogState.pageResponses = responses;
  showDialogPage(animate);
}

function showDialogPage(animate = true) {
  const text = dialogState.pages[dialogState.page] ?? '';
  if (animate) {
    startTyping(text);
  } else {
    clearInterval(typeTimer);
    typeTimer = null;
    dialogState.typing = false;
    $('dialog-line').textContent = text;
  }
  const more = dialogState.page < dialogState.pages.length - 1;
  dialogState.paging = more;
  dialogState.selected = 0;
  const shown = more ? ['Continue'] : dialogState.pageResponses;
  renderResponses(shown);
  $('dialog-arrow').classList.toggle('hidden', !shown?.length);
  // No options at all (a demon royal's "you're not leaving" line): the empty
  // response frame is hidden too.
  $('dialog-response-box').style.visibility = shown?.length ? '' : 'hidden';
  refreshSelection();
}

export function isDialogOpen() {
  return dialogState.open;
}

// Set (or clear) the shared scene-backdrop layer — a full-stage fight/parley
// image (barn, forest, camp) that sits BELOW the vignette and UI, so the HUD
// and battle/dialog frames stay visible on top of it (2026-07-22 — this used to
// paint onto the #battle/#dialog overlay itself, which covered the HUD). Only
// one dialog OR battle is ever active at a time, so a single layer suffices.
// Passing a falsy src hides it (the dimmed game world shows through as before).
function setSceneBackdrop(src) {
  const el = $('scene-backdrop');
  if (!el) return;
  if (src) {
    el.style.backgroundImage = `url('${src}')`;
    el.classList.add('active');
  } else {
    el.style.backgroundImage = '';
    el.classList.remove('active');
  }
}

export function openDialog(npc, onClose, onResponse) {
  dialogState.open = true;
  dialogState.selected = 0;
  dialogState.npc = npc;
  dialogState.onClose = onClose || null;
  dialogState.onResponse = onResponse || null;
  dialogState.locked = !!npc.lockDialog;
  dialogState.used = new Set(); // responses picked this conversation
  dialogState.markUsed = false;

  $('dialog-name').textContent = npc.name;
  $('dialog-role').textContent = npc.role || '';

  // An unoccupied building (npc.isPlace, e.g. "Your House") has no portrait
  // — that slot shows a "Contents" list instead, built once here since which
  // mode is active doesn't change for the life of one open dialog. NPCs
  // still get the usual slide-in-from-the-right portrait.
  const portraitFrame = $('portrait-frame');
  const contentsFrame = $('dialog-contents');
  if (npc.noPortrait) {
    // Text-only windows (B1's headstones, 2026-11-16): no picture at all.
    portraitFrame.classList.add('hidden');
    contentsFrame.classList.add('hidden');
  } else if (npc.isPlace) {
    portraitFrame.classList.add('hidden');
    contentsFrame.classList.remove('hidden');
    renderContentsList(npc.contents);
  } else {
    portraitFrame.classList.remove('hidden');
    contentsFrame.classList.add('hidden');
    // Portrait: slide in quickly from the right, fading 0% -> 100% opacity.
    // Remove + reflow + re-add so the CSS animation replays on every open.
    const portrait = $('dialog-portrait');
    portrait.src = npc.portrait;
    portrait.classList.remove('portrait-enter');
    void portrait.offsetWidth; // force reflow
    portrait.classList.add('portrait-enter');
  }

  beginPagedLine(npc.dialog.line, npc.dialog.responses);

  // Name/title always live in the header above the box (dialog-name/dialog-role,
  // set above — same for every dialog now). Vendors additionally get the
  // portrait-on-the-left shop layout (see #dialog.vendor in style.css) and show
  // their own gold in the header; everyone else keeps portrait-on-the-right and
  // no gold readout.
  const isVendor = !!npc.vendor;
  $('dialog').classList.toggle('vendor', isVendor);
  $('vendor-gold').classList.toggle('hidden', !isVendor);
  if (isVendor) setVendorGold(npc.gold || 0);

  // Optional scene backdrop behind the dialog (e.g. the Bramblekin camp) —
  // cleared in closeDialog. Falsy npc.background = the usual dimmed world.
  setSceneBackdrop(npc.background);

  // Defensive reset: a dialog always opens in text mode (greeting shown,
  // grid + arrow shown, grid hidden), even if the last one was closed
  // mid-shop-grid somehow (closeDialog() also resets this).
  dialogState.mode = 'text';
  $('dialog-line').classList.remove('hidden');
  $('dialog-shop').classList.add('hidden');
  $('dialog-arrow').classList.remove('hidden');
  $('dialog-responses').classList.remove('hidden');

  $('dialog').classList.remove('hidden');
  refreshSelection();
}

// items: [{id, name}] — the "Contents" list shown in a place's dialog
// (instead of a portrait). Re-called whenever an item is taken so the list
// stays in sync with what's actually left in the room.
function renderContentsList(items) {
  const list = $('contents-list');
  list.innerHTML = '';
  if (!items || !items.length) {
    const li = document.createElement('li');
    li.className = 'contents-empty';
    li.textContent = 'Nothing here.';
    list.appendChild(li);
    return;
  }
  items.forEach((item) => {
    const li = document.createElement('li');
    li.className = 'contents-item';
    li.textContent = item.name;
    list.appendChild(li);
  });
}

function renderResponses(responses) {
  const box = $('dialog-responses');
  box.innerHTML = '';
  responses.forEach((text, i) => {
    const el = document.createElement('span');
    el.className = 'response';
    // A menu shown again after a reply grays out what the player already asked
    // (2026-11-06; see setDialogContentFilter). Still selectable.
    if (dialogState.markUsed && text !== 'Leave.' && dialogState.used?.has(text)) el.classList.add('used');
    el.textContent = text;
    el.addEventListener('click', () => { dialogState.selected = i; chooseResponse(); });
    el.addEventListener('mouseenter', () => { dialogState.selected = i; refreshSelection(); });
    box.appendChild(el);
  });
}

function refreshSelection() {
  const nodes = $('dialog-responses').querySelectorAll('.response');
  nodes.forEach((el, i) => el.classList.toggle('selected', i === dialogState.selected));
  $('dialog-arrow').style.top = `${ARROW_BASE_TOP + dialogState.selected * RESPONSE_ROW_H}px`;
}

export function dialogKey(key) {
  if (!dialogState.open) return;
  // The vendor Buy/Sell grid takes over the response box's keyboard focus
  // entirely while open — Left/Right move the tile selection, Space trades,
  // Escape returns to the Buy/Sell/Leave response list (not a full close).
  if (dialogState.mode === 'grid') { dialogGridKey(key); return; }
  // Count from what's actually rendered — mid-page that's just "Continue" (1),
  // otherwise the real response list.
  const count = $('dialog-responses').querySelectorAll('.response').length || 1;
  if (key === 'ArrowUp') { dialogState.selected = (dialogState.selected + count - 1) % count; refreshSelection(); }
  if (key === 'ArrowDown') { dialogState.selected = (dialogState.selected + 1) % count; refreshSelection(); }
  if (key === ' ' || key === 'Enter') {
    // First press while typing just reveals the rest of the line.
    if (dialogState.typing) { finishTyping(); return; }
    chooseResponse();
  }
  // A LOCKED dialog ignores Escape (2026-09-19, Orris's ambush): the player is
  // being jumped on the road and the only way out is the response that starts
  // the fight. Set via `lockDialog` on the npc view handed to openDialog.
  if (key === 'Escape') {
    if (!dialogState.locked) closeDialog();
    else dialogState.npc?.onEscape?.(); // a locked dialog may treat Escape as "trying to leave" (the demon royals)
  }
}
// The response labels currently on offer (main.js's demon-royal leave check).
export function currentResponses() { return [...(dialogState.npc?.dialog?.responses || [])]; }

function chooseResponse() {
  // Mid-line "Continue": advance to the next page rather than acting on a
  // response — the real options only live on the last page (see beginPagedLine).
  if (dialogState.paging) { dialogState.page += 1; showDialogPage(true); return; }
  // A line with NO responses is held on screen until main.js closes it (the
  // demon royals' "leaving? no" line, 2026-11-20).
  if (!dialogState.pageResponses?.length) return;
  const picked = dialogState.npc?.dialog?.responses?.[dialogState.selected];
  if (picked) dialogState.used?.add(picked);
  // Most responses are still placeholders that just close the dialog, but a
  // response can carry a real effect (e.g. Gaffer's bite, or Mirelle's
  // vegetable-crate quest) — the caller that opened the dialog decides what
  // that means, via onResponse. If onResponse returns true, the dialog stays
  // open (used for "here's a thank-you line + here's your item" flows via
  // updateDialogContent/showReceivedItem) instead of auto-closing.
  const stayOpen = dialogState.onResponse
    ? dialogState.onResponse(dialogState.npc, dialogState.selected)
    : false;
  if (!stayOpen) closeDialog();
}

// Swap the open dialog's line + responses in place, without closing/reopening
// it (portrait/contents-list slot stays put) — used when a response grants
// something and the conversation continues instead of ending: an NPC's
// follow-up thank-you line, or a place's room refreshing after an item is
// taken. responseEffects defaults to none (a plain closing line). `contents`
// is optional — pass it (a place's updated [{id,name}] list) to re-render
// the Contents list; omitted for ordinary NPC dialog.
// main.js installs a filter that sees every content swap first (2026-11-06).
// It may rewrite the content (a reply ending in just "Go back." / "Leave." is
// shown with the full menu instead) or return null to swallow it (main uses
// that to read what "Go back." would show without rendering it).
let dialogContentFilter = null;
export function setDialogContentFilter(fn) { dialogContentFilter = fn; }

export function updateDialogContent(content) {
  if (dialogContentFilter) {
    content = dialogContentFilter(dialogState.npc, content);
    if (!content) return;
  }
  const { line, responses, responseEffects, contents } = content;
  dialogState.markUsed = !!content.markUsed;
  // Only replay the typewriter effect if the line actually changed — a
  // place's room refreshing after taking an item (2026-07-09 fix, Danny:
  // "the description text only needs to build in one time") passes back the
  // same static description every call, which previously re-typed it from
  // scratch each time. An NPC's real thank-you follow-up line still animates
  // normally since it *is* new text.
  const lineChanged = line !== dialogState.npc?.dialog?.line;
  dialogState.npc = {
    ...dialogState.npc,
    dialog: { ...dialogState.npc.dialog, line, responses, responseEffects: responseEffects || [] },
    ...(contents ? { contents } : {}),
  };
  dialogState.selected = 0;
  // Page the new line the same way openDialog does. `lineChanged` gates the
  // typewriter (a place's static description that didn't change isn't re-typed,
  // per the 2026-07-09 fix) but pagination applies either way.
  beginPagedLine(line, responses, lineChanged);
  if (contents) renderContentsList(contents);
}

// Exported 2026-09-18 so main.js can close the dialog with no player input —
// Orris's ambush drops straight into a fight on a timer.
export function closeDialog() {
  dialogState.locked = false; // never leave the lock set for the next dialog
  clearInterval(typeTimer);
  typeTimer = null;
  dialogState.typing = false;
  dialogState.open = false;
  $('dialog').classList.add('hidden');
  $('dialog-response-box').style.visibility = '';
  const received = $('dialog-received');
  clearTimeout(transferTimer);
  received.classList.add('hidden');
  received.classList.remove('received-enter');
  received.classList.remove('gave');
  // A vendor visit that ends mid-grid (e.g. the player just walks off — Esc
  // in grid mode only backs out one level, so this is the only other way to
  // leave a grid open) shouldn't leave stale state for the next dialog.
  dialogGridState.open = false;
  dialogGridState.popoutOpen = false;
  $('vendor-popout').classList.remove('open');
  dialogState.mode = 'text';
  $('dialog-shop').classList.add('hidden');
  $('dialog-line').classList.remove('hidden');
  $('dialog-arrow').classList.remove('hidden');
  $('dialog-responses').classList.remove('hidden');
  $('dialog').classList.remove('vendor');
  $('vendor-gold').classList.add('hidden');
  setSceneBackdrop(null);
  if (dialogState.onClose) dialogState.onClose();
}

// Item-transfer reveal, both directions (2026-07-10): RECEIVED (caret
// pointing down, block drops in from above — the item "arriving") and GAVE
// (caret pointing up, block rises in from below — the item "leaving", e.g.
// feeding Gaffer his corn). One shared element/#dialog-received block; the
// .gave class flips the caret and the entrance animation. Caller is
// responsible for actually mutating inventory state first — this is purely
// the visual beat.
let transferTimer = null;
function showItemTransfer(itemDef, mode) {
  $('received-image').src = itemDef.image;
  applyItemGlow($('received-image'), itemDef);
  $('received-image').alt = itemDef.name;
  $('received-name').textContent = itemDef.name;
  const el = $('dialog-received');
  el.classList.toggle('gave', mode === 'gave');
  el.querySelector('.received-label').textContent = mode === 'gave' ? 'Gave' : 'Received';
  el.classList.remove('hidden');
  el.classList.remove('received-enter');
  void el.offsetWidth; // force reflow so the animation replays
  el.classList.add('received-enter');
  // The reveal is a brief beat, not a persistent panel — clear it after ~3s
  // even if the dialog stays open (2026-07-17, Danny).
  clearTimeout(transferTimer);
  transferTimer = setTimeout(() => {
    el.classList.add('hidden');
    el.classList.remove('received-enter');
    el.classList.remove('gave');
  }, 3000);
}

export function showReceivedItem(itemDef) {
  showItemTransfer(itemDef, 'received');
}

export function showGaveItem(itemDef) {
  showItemTransfer(itemDef, 'gave');
}

// ---- Info banner (shared, 2026-07-16) ----
// One top banner (battle-status styled) for every transient notice. `gold`
// gives quest events the medieval-gold heading treatment; the window itself
// is the same either way, so pop-ups read consistently across the game.
let toastTimer = null;
let toastExitTimer = null;
const TOAST_EXIT_MS = 350; // matches the toast-rise animation in style.css

// Play the shared banner's reveal: drop in, hold, then (2026-07-22) slide up +
// fade out instead of vanishing instantly. Every banner also holds 1s longer
// than the caller asked (Danny). #toast-text is populated by the caller first.
function revealBanner(ms = 2500) {
  const el = $('toast');
  el.classList.remove('hidden', 'toast-exit', 'toast-enter');
  void el.offsetWidth; // reflow so the drop-in replays
  el.classList.add('toast-enter');
  clearTimeout(toastTimer);
  clearTimeout(toastExitTimer);
  toastTimer = setTimeout(() => {
    el.classList.remove('toast-enter');
    el.classList.add('toast-exit');
    toastExitTimer = setTimeout(() => {
      el.classList.add('hidden');
      el.classList.remove('toast-exit');
    }, TOAST_EXIT_MS);
  }, ms + 1000);
}

function showBanner(text, { ms = 2500, gold = false } = {}) {
  const txt = $('toast-text');
  txt.textContent = text;
  txt.classList.toggle('banner-gold', gold);
  revealBanner(ms);
}

export function toast(message, ms = 2500) {
  showBanner(message, { ms });
}

// Inspect a piece of gear (2026-07-22): the description, then its stat modifier
// on a second line — beneficial in green, detrimental in red, mirroring how
// combat colors +N/−N damage. `statLine` is items.js's statLineFor() output
// (e.g. "2 DMG", "+1 DEF", "+1 ATK / +2 DEF", "-1 DEF"); null/omitted = just
// the description (non-gear items).
// ---- Map viewer (2026-12-02) ----
export function openMapView(src) {
  $('map-view-img').src = src;
  $('map-view').classList.remove('hidden');
  $('map-view').onclick = closeMapView; // a click closes it too
}
export function closeMapView() { $('map-view').classList.add('hidden'); }
export function isMapViewOpen() { return !$('map-view').classList.contains('hidden'); }

export function showItemInspect(description, statLine) {
  const txt = $('toast-text');
  txt.classList.remove('banner-gold');
  txt.textContent = '';
  txt.appendChild(document.createTextNode(description || ''));
  if (statLine) {
    txt.appendChild(document.createElement('br'));
    const wrap = document.createElement('span');
    wrap.className = 'item-mod';
    // Each "+1 ATK" / "2 DMG" segment (slash-separated) colored by sign:
    // a leading minus = detrimental (red), everything else beneficial (green).
    statLine.split(/\s*\/\s*/).forEach((seg, i) => {
      if (i) wrap.appendChild(document.createTextNode('   '));
      const span = document.createElement('span');
      span.className = /^-\s*\d/.test(seg.trim()) ? 'mod-neg' : 'mod-pos';
      span.textContent = seg.trim();
      wrap.appendChild(span);
    });
    txt.appendChild(wrap);
  }
  revealBanner(5500); // 5.5s: two seconds longer again (2026-11-21, Danny)
}

// Quest lifecycle events use the same banner, gold-styled as their own beat.
function showQuestToast(text) {
  showBanner(text, { ms: 4600, gold: true });
}

export function showQuestAdded(questName) {
  showQuestToast(`Quest Added: ${questName}`);
}

export function showQuestCompleted(questName) {
  showQuestToast(`Quest Completed: ${questName}`);
}

export function showQuestFailed(questName) {
  showQuestToast(`Quest Failed: ${questName}`);
}

// Big centred reveal of a fishing catch — a large picture of the item for a
// few seconds, plus the usual top banner announcing it (2026-07-16).
let catchTimer = null;
// The big drop-in reveal (image + name) used for a fishing catch — and reused
// for other "found a notable item" moments (e.g. the shipwreck portrait), where
// `caption` overrides the default "You caught: …" toast (2026-07-26).
export function showCatch(itemDef, caption) {
  const img = $('catch-image');
  const el = $('catch-reveal');
  // Clear out whatever image was showing last time BEFORE drawing the new
  // one in (2026-09-11 fix, Danny: "I'll briefly see an image of the
  // previously caught fish"). Belt-and-suspenders against any stale frame:
  // blank the <img> first so there's nothing old left to flash, then set the
  // real new src.
  img.src = '';
  img.src = itemDef.image;
  applyItemGlow(img, itemDef);
  img.alt = itemDef.name;
  $('catch-name').textContent = itemDef.name;
  el.classList.remove('hidden');
  el.classList.remove('catch-enter');
  void el.offsetWidth; // reflow so the drop-in replays
  el.classList.add('catch-enter');
  clearTimeout(catchTimer);
  catchTimer = setTimeout(() => {
    el.classList.add('hidden');
    img.src = ''; // and blank it again once hidden, so nothing lingers for next time's first frame
  }, 3800);
  toast(caption || `You caught: ${itemDef.name}!`);
}

// ---- Vendor Buy/Sell grid (2026-07-15, expanded 2026-07-16) ----
// Part of the dialogue window itself: picking "Buy" or "Sell" (an ordinary
// dialogue response, see main.js's buildVendorDialog) calls showDialogGrid(),
// which swaps the greeting (top box, right of the portrait) for the item
// grid. The Buy/Sell/Leave choices stay visible in the response box; the grid
// just takes keyboard focus (the response arrow hides). Navigation is true 2D
// (arrows move a lit selection across rows/columns); Space opens a per-item
// dropdown (#vendor-popout: Buy/Sell · Inspect · Cancel). main.js owns the
// gold/inventory mutation via onSelect and re-hands fresh lists to
// refreshDialogGrid; ui.js is presentation + nav only.
const dialogGridState = {
  open: false, kind: 'buy', items: [], playerGold: 0, vendorGold: 0,
  focus: 0, cols: 1, emptyText: '',
  onSelect: null, onInspect: null, onBack: null,
  popoutOpen: false, popoutFocus: 0,
};

export function isDialogGridOpen() { return dialogGridState.open; }

// An enchanted weapon carries a `glow` colour (items.js's generator). Any place
// an item's image is shown runs it through here, so the glow follows the item
// into the inventory grid, the received/gave reveals, the popout and the shop
// grid without each of those needing to know about enchanting. A plain item
// clears the filter, so re-using an <img> element can't leave a stale glow.
//
// 2026-10-13 (Danny): the glow now PULSES slowly. The colour rides on a CSS
// custom property (--glow) and the .enchant-glow class runs the shared
// `enchant-pulse` keyframes (style.css), so every enchanted item — and every
// enemy currently under an enchantment's effect (setEnemyGlow) — breathes in
// step with the same animation.
function applyGlow(el, color) {
  if (!el) return;
  el.style.filter = '';
  if (color) {
    el.style.setProperty('--glow', color);
    el.classList.add('enchant-glow');
  } else {
    el.style.removeProperty('--glow');
    el.classList.remove('enchant-glow');
  }
}
function applyItemGlow(img, def) { applyGlow(img, def?.glow || null); }

// An enemy hit by an enchanted weapon glows in that enchantment's colour for
// as long as the effect lasts (main.js sets/clears enemy.statusGlow and calls
// this; renderBattleEnemies re-applies it whenever the slots are rebuilt).
export function setEnemyGlow(enemy) {
  const slot = battleUiState.enemySlots.find((s) => s.enemy === enemy)?.el;
  applyGlow(slot?.querySelector('.enemy-portrait'), enemy.statusGlow || null);
  const tag = slot?.querySelector('.enemy-status');
  if (tag) fillStatusTag(tag, enemy);
}
// Small status words under an enemy's health bar (2026-11-20): Poisoned /
// Ensnared / Burning, each in its effect's colour.
function fillStatusTag(tag, enemy) {
  tag.innerHTML = '';
  const add = (txt, cls) => { const s = document.createElement('span'); s.className = cls; s.textContent = txt; tag.appendChild(s); };
  if (enemy.skipTurn) add('Ensnared', 'st-ensnared');
  if (enemy.poisoned) add('Poisoned', 'st-poisoned');
  if (enemy.burning) add('Burning', 'st-burning');
}

export function showDialogGrid({ kind, items, playerGold, vendorGold, emptyText, onSelect, onInspect, onBack }) {
  Object.assign(dialogGridState, {
    open: true, kind: kind || 'buy', items: items || [],
    playerGold: playerGold || 0, vendorGold: vendorGold || 0,
    emptyText: emptyText || '', onSelect, onInspect, onBack,
    focus: 0, popoutOpen: false, popoutFocus: 0,
  });
  dialogState.mode = 'grid';
  $('dialog-shop-label').textContent = kind === 'sell' ? 'Sell' : 'Buy';
  // Top box: grid takes the greeting's place. Bottom box: responses stay put,
  // but the arrow hides since focus is on the grid now.
  $('dialog-line').classList.add('hidden');
  $('dialog-shop').classList.remove('hidden');
  $('dialog-arrow').classList.add('hidden');
  setVendorGold(dialogGridState.vendorGold);
  renderDialogGrid();
}

function setVendorGold(g) {
  const el = $('vendor-gold-value');
  if (el) el.textContent = Number(g).toLocaleString();
}

function affordable(it) {
  return dialogGridState.kind === 'buy'
    ? dialogGridState.playerGold >= it.price      // player can pay
    : dialogGridState.vendorGold >= it.value;     // vendor can pay
}

function renderDialogGrid() {
  const items = dialogGridState.items;
  if (dialogGridState.focus >= items.length) dialogGridState.focus = Math.max(0, items.length - 1);
  const grid = $('dialog-shop-grid');
  grid.innerHTML = '';
  if (!items.length) {
    const p = document.createElement('p');
    p.className = 'items-empty';
    p.textContent = dialogGridState.emptyText;
    grid.appendChild(p);
    return;
  }
  items.forEach((it, i) => {
    const tile = buildDialogGridTile(it, i);
    tile.classList.toggle('focused', i === dialogGridState.focus);
    grid.appendChild(tile);
  });
  measureGridCols();
}

// Column count = how many tiles share the first tile's offsetTop. Needed for
// up/down (±cols) 2D navigation, since the grid is auto-fill and the count
// depends on the rendered width.
function measureGridCols() {
  const tiles = $('dialog-shop-grid').querySelectorAll('.item-tile');
  if (!tiles.length) { dialogGridState.cols = 1; return; }
  const top0 = tiles[0].offsetTop;
  let cols = 0;
  for (const t of tiles) { if (t.offsetTop === top0) cols++; else break; }
  dialogGridState.cols = Math.max(1, cols);
}

function buildDialogGridTile(it, i) {
  const buying = dialogGridState.kind === 'buy';
  const tile = document.createElement('div');
  tile.className = 'item-tile';
  // No affordability dimming (2026-07-16, Danny): every tile looks the same;
  // trying to buy/sell what can't be afforded just fires the top info banner
  // (main.js's onSelect guards) instead of screening the item back.
  const frame = document.createElement('div');
  frame.className = 'item-frame';
  const img = document.createElement('img');
  img.className = 'item-image';
  img.src = it.image; img.alt = it.name; applyItemGlow(img, it);
  frame.appendChild(img);
  const label = document.createElement('div');
  label.className = 'item-label';
  label.textContent = it.name;
  // Show a quantity in parentheses only for 2+ (Danny, 2026-07-23) — a lone
  // item gets no "(1)". Applies to both grids: sell = the player's own count,
  // buy = the vendor's remaining stock (finite items only; Infinity = unbounded).
  if (it.qty != null && it.qty !== Infinity && it.qty > 1) {
    const qty = document.createElement('span'); qty.className = 'item-qty'; qty.textContent = ` (${it.qty})`;
    label.appendChild(qty);
  }
  const price = document.createElement('div');
  price.className = 'item-price';
  price.textContent = String(buying ? it.price : it.value);
  tile.appendChild(frame);
  tile.appendChild(label);
  tile.appendChild(price);
  tile.addEventListener('mouseenter', () => { if (!dialogGridState.popoutOpen) { dialogGridState.focus = i; refreshDialogGridFocus(); } });
  tile.addEventListener('click', () => { dialogGridState.focus = i; refreshDialogGridFocus(); openVendorPopout(); });
  return tile;
}

function refreshDialogGridFocus() {
  const tiles = $('dialog-shop-grid').querySelectorAll('.item-tile');
  tiles.forEach((el, i) => el.classList.toggle('focused', i === dialogGridState.focus));
  const cur = tiles[dialogGridState.focus];
  if (cur) cur.scrollIntoView({ block: 'nearest' });
}

// Called by main.js after a trade — repaint with the new gold + item list.
// Keeps the current selection where possible.
export function refreshDialogGrid({ items, playerGold, vendorGold } = {}) {
  if (items) dialogGridState.items = items;
  if (playerGold != null) dialogGridState.playerGold = playerGold;
  if (vendorGold != null) { dialogGridState.vendorGold = vendorGold; setVendorGold(vendorGold); }
  if (dialogGridState.open) renderDialogGrid();
}

// ---- The per-item dropdown (#vendor-popout) ----
function vendorPopoutActionEls() {
  return Array.from(document.querySelectorAll('#vendor-popout .popout-action'))
    .filter((el) => !el.classList.contains('disabled'));
}

function openVendorPopout() {
  const it = dialogGridState.items[dialogGridState.focus];
  if (!it) return;
  const buying = dialogGridState.kind === 'buy';
  const trade = $('vendor-popout-trade');
  trade.textContent = buying ? 'Buy' : 'Sell';
  // Buy/Sell is always selectable — affordability is checked when confirmed,
  // and an unaffordable attempt just fires the top info banner (main.js's
  // onSelect), rather than greying the action out here.
  trade.classList.remove('disabled');
  const tile = $('dialog-shop-grid').querySelectorAll('.item-tile')[dialogGridState.focus];
  positionVendorPopout(tile);
  dialogGridState.popoutOpen = true;
  dialogGridState.popoutFocus = 0;
  $('vendor-popout').classList.add('open');
  refreshVendorPopoutFocus();
}

function closeVendorPopout() {
  dialogGridState.popoutOpen = false;
  $('vendor-popout').classList.remove('open');
}

function refreshVendorPopoutFocus() {
  const enabled = vendorPopoutActionEls();
  document.querySelectorAll('#vendor-popout .popout-action').forEach((el) => el.classList.remove('focused'));
  enabled.forEach((el, i) => el.classList.toggle('focused', i === dialogGridState.popoutFocus));
}

function runVendorPopoutAction(action) {
  const it = dialogGridState.items[dialogGridState.focus];
  closeVendorPopout();
  if (!it) return;
  if (action === 'trade') { if (dialogGridState.onSelect) dialogGridState.onSelect(it.id); }
  else if (action === 'inspect') { if (dialogGridState.onInspect) dialogGridState.onInspect(it.id); }
  // 'cancel' just closes.
}

// Same screen-space -> stage-space conversion as the inventory popout, since
// #vendor-popout also lives inside the CSS-scaled #ui. Positioned flush under
// the focused tile.
function positionVendorPopout(anchorEl) {
  if (!anchorEl) return;
  const stageRect = $('stage').getBoundingClientRect();
  const tileRect = anchorEl.getBoundingClientRect();
  const scale = stageRect.width / 1920;
  const pop = $('vendor-popout');
  pop.style.left = `${(tileRect.left - stageRect.left) / scale}px`;
  pop.style.top = `${(tileRect.bottom - stageRect.top) / scale}px`;
  pop.style.width = `${tileRect.width / scale}px`;
}

function dialogGridKey(key) {
  // Dropdown open: it owns the keys (up/down between actions, Space confirm,
  // Escape closes just the dropdown back to the grid).
  if (dialogGridState.popoutOpen) {
    const acts = vendorPopoutActionEls();
    if (key === 'Escape') { closeVendorPopout(); return; }
    if (key === 'ArrowUp') { dialogGridState.popoutFocus = (dialogGridState.popoutFocus + acts.length - 1) % acts.length; refreshVendorPopoutFocus(); return; }
    if (key === 'ArrowDown') { dialogGridState.popoutFocus = (dialogGridState.popoutFocus + 1) % acts.length; refreshVendorPopoutFocus(); return; }
    if (key === ' ' || key === 'Enter') { const el = acts[dialogGridState.popoutFocus]; if (el) runVendorPopoutAction(el.dataset.action); return; }
    return;
  }
  // Grid nav.
  const items = dialogGridState.items;
  const n = items.length;
  if (key === 'Escape') { hideDialogGrid(); return; }
  if (!n) return;
  const cols = dialogGridState.cols || 1;
  let f = dialogGridState.focus;
  if (key === 'ArrowLeft') f = Math.max(0, f - 1);
  else if (key === 'ArrowRight') f = Math.min(n - 1, f + 1);
  else if (key === 'ArrowUp') f = f - cols >= 0 ? f - cols : f;
  else if (key === 'ArrowDown') f = f + cols < n ? f + cols : f;
  else if (key === ' ' || key === 'Enter') { openVendorPopout(); return; }
  else return;
  dialogGridState.focus = f;
  refreshDialogGridFocus();
}

// Wire the dropdown's action rows for mouse users (keyboard path above goes
// through dialogGridKey). Called once from main.js boot.
export function initVendorGrid() {
  document.querySelectorAll('#vendor-popout .popout-action').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      if (el.classList.contains('disabled')) return;
      runVendorPopoutAction(el.dataset.action);
    });
  });
  document.addEventListener('click', (e) => {
    if (!dialogGridState.popoutOpen) return;
    if ($('vendor-popout').contains(e.target)) return;
    if (e.target.closest('.item-tile')) return;
    closeVendorPopout();
  });
}

// Leave the shop grid and show `content` in the same window instead of the
// usual Buy/Sell menu (2026-12-02: Rodrigo's line when the Glaive is bought).
export function leaveDialogGrid(content) {
  if (!dialogGridState.open) { updateDialogContent(content); return; }
  dialogGridState.onBack = () => updateDialogContent(content);
  hideDialogGrid();
}

// Leaves grid mode and returns keyboard focus to the response list — used by
// Escape (dialogGridKey) and defensively by closeDialog(). onBack restores the
// Buy/Sell/Leave response content in the same window.
function hideDialogGrid() {
  if (!dialogGridState.open) return;
  const cb = dialogGridState.onBack;
  closeVendorPopout();
  dialogGridState.open = false;
  dialogState.mode = 'text';
  $('dialog-shop').classList.add('hidden');
  $('dialog-line').classList.remove('hidden');
  $('dialog-arrow').classList.remove('hidden');
  $('dialog-responses').classList.remove('hidden');
  if (cb) cb();
}

// ---- Menu / Inventory panels ----
// Both share the same tabbed-panel structure (see .panel-box in style.css);
// only one is ever open at a time, mirroring the topbar's two icon buttons.

const panelState = { menu: false, inventory: false };

export function isMenuOpen() { return panelState.menu; }
export function isInventoryOpen() { return panelState.inventory; }
export function isAnyPanelOpen() { return panelState.menu || panelState.inventory; }

function setActiveTab(panelEl, tabName) {
  panelEl.querySelectorAll('.panel-tab').forEach((el) => {
    el.classList.toggle('active', el.dataset.tab === tabName);
  });
  panelEl.querySelectorAll('.tab-pane').forEach((el) => {
    el.classList.toggle('hidden', el.dataset.pane !== tabName);
  });
  // Start each tab scrolled to the top (2026-07-26).
  const content = panelEl.querySelector('.panel-content');
  if (content) content.scrollTop = 0;
  closeItemPopout();
}

function openPanel(name) {
  panelState[name] = true;
  const root = $(name);
  root.classList.remove('hidden');
  // Always land on the top tab, tab-list focus (Level 0) — a fresh,
  // predictable starting point every time the panel opens, regardless of
  // where the player left off last time.
  const firstTab = root.querySelector('.panel-tab');
  if (firstTab) setActiveTab(root, firstTab.dataset.tab);
  audioFocusIndex = 0;
  gridFocusIndex = 0;
  sectionIndex = 0;
  travelFocusIndex = firstSelectableTravel();
  setNavLevel(root, 'tabs');
}

function closePanel(name) {
  panelState[name] = false;
  $(name).classList.add('hidden');
  closeItemPopout();
  if (name === 'menu') closeTravelConfirm();
  navLevel = 'tabs';
}

// ---- Keyboard-only navigation ----
// A panel is navigated in levels, each one step deeper than the last, and
// Escape always steps back exactly one level (I/M can still close from
// anywhere):
//   Level 0 "tabs"    Up/Down cycle the active tab. Space enters it.
//                      Escape closes the whole panel.
//   Level 1 "content"  varies per tab — Audio: Up/Down move between the
//                      Music/Effects rows, Left/Right adjust the focused
//                      one. Items: Left/Right move tile focus, Space opens
//                      the action popout (Level 2). Escape returns to the
//                      tab list (Level 0).
//   Level 2 "popout"   (Items only) Up/Down move between the popout's
//                      enabled actions, Space confirms. Escape closes just
//                      the popout, back to the item grid (Level 1).
// The gold arrow indicator lives on whichever level currently has focus:
// on the active tab at Level 0, on the focused row/tile at Level 1 — see
// setNavLevel() and the .content-mode CSS toggle.

const SLIDER_STEP = 5; // percent, per arrow key press
let audioFocusIndex = 0; // 0 = music, 1 = sfx
let navLevel = 'tabs'; // 'tabs' | 'content' — Level 2 (popout) is tracked separately via isPopoutOpen()

// Equipment/Weapons are a stack of subcategory sections (one per equip slot
// — see items.js's CATEGORY_SLOTS), each with its own item grid; Up/Down
// switch which section has focus (sectionIndex), Left/Right walk that
// section's grid. Magic/Items have exactly one implicit section (their
// single flat grid), so sectionIndex is simply unused/always 0 there.

function activePanelName() {
  if (panelState.menu) return 'menu';
  if (panelState.inventory) return 'inventory';
  return null;
}

function currentTabName(root) {
  const active = root.querySelector('.panel-tab.active');
  return active ? active.dataset.tab : null;
}

// Move focus between Level 0 (tab list) and Level 1 (that tab's content),
// updating which gold arrow is visible to match.
function setNavLevel(root, level) {
  navLevel = level;
  root.querySelector('.panel-tabs').classList.toggle('content-mode', level === 'content');
  refreshAudioFocus();
  refreshGridFocus();
  refreshTravelFocus();
}

function cycleTab(root, dir) {
  const tabs = Array.from(root.querySelectorAll('.panel-tab'));
  const idx = tabs.findIndex((el) => el.classList.contains('active'));
  const next = tabs[(idx + dir + tabs.length) % tabs.length];
  setActiveTab(root, next.dataset.tab);
  audioFocusIndex = 0;
  gridFocusIndex = 0;
  sectionIndex = 0;
  travelFocusIndex = firstSelectableTravel();
  refreshAudioFocus();
  refreshGridFocus();
  refreshTravelFocus();
}

function refreshAudioFocus() {
  const rows = document.querySelectorAll('#menu .slider-row');
  rows.forEach((row, i) => row.classList.toggle('focused', navLevel === 'content' && i === audioFocusIndex));
}

function adjustAudioSlider(dir) {
  const id = ['music', 'sfx'][audioFocusIndex];
  const input = $(`${id}-slider`);
  input.value = Math.max(0, Math.min(100, Number(input.value) + dir * SLIDER_STEP));
  input.dispatchEvent(new Event('input'));
}

export function panelKey(key) {
  const name = activePanelName();
  if (!name) return;
  const root = $(name);

  // Level 2: the item action popout, when open, owns the keyboard entirely.
  if (isPopoutOpen()) {
    const actions = popoutActionEls();
    if (key === 'Escape') { closeItemPopout(); return; }
    if (key === 'ArrowUp') { popoutActionIndex = (popoutActionIndex + actions.length - 1) % actions.length; refreshPopoutFocus(); return; }
    if (key === 'ArrowDown') { popoutActionIndex = (popoutActionIndex + 1) % actions.length; refreshPopoutFocus(); return; }
    if (key === ' ' || key === 'Enter') { runPopoutAction(actions[popoutActionIndex].dataset.action); return; }
    return;
  }

  // Fast-travel confirm box, when open, owns the keyboard (like the popout):
  // any arrow flips Yes/No, Space/Enter confirms, Escape backs out to the list.
  if (travelConfirm) {
    if (key === 'Escape') { closeTravelConfirm(); return; }
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(key)) {
      travelConfirm.sel = 1 - travelConfirm.sel;
      refreshTravelConfirm();
      return;
    }
    if (key === ' ' || key === 'Enter') {
      if (travelConfirm.sel === 0) confirmTravel(); else closeTravelConfirm();
    }
    return;
  }

  const tab = currentTabName(root);

  // Level 1: inside the active tab's content.
  if (navLevel === 'content') {
    if (key === 'Escape') { setNavLevel(root, 'tabs'); return; }

    // Travel: Up/Down walk the town list (skipping the one you're in),
    // Space asks to confirm the trip.
    if (tab === 'travel') {
      if (key === 'ArrowUp') { moveTravelFocus(-1); return; }
      if (key === 'ArrowDown') { moveTravelFocus(1); return; }
      if (key === ' ' || key === 'Enter') { if (travelFocusIndex >= 0) openTravelConfirm(travelFocusIndex); }
      return;
    }

    if (tab === 'audio') {
      if (key === 'ArrowUp') { audioFocusIndex = (audioFocusIndex + 1) % 2; refreshAudioFocus(); return; }
      if (key === 'ArrowDown') { audioFocusIndex = (audioFocusIndex + 1) % 2; refreshAudioFocus(); return; }
      if (key === 'ArrowLeft') { adjustAudioSlider(-1); return; }
      if (key === 'ArrowRight') { adjustAudioSlider(1); return; }
      return;
    }

    // Item grids (Items, Magic, Equipment, Weapons) all use one 2D navigator
    // (2026-08-02): Left/Right within a row, Up/Down between rows preserving the
    // column, crossing subcategory sections (Equipment/Weapons) at the grid
    // edges and clamping at the ends — no infinite subcategory scroll. Space
    // opens the focused tile's action popout.
    if (tab === 'items' || tab === 'magic' || tab === 'equipment' || tab === 'weapons') {
      if (key === 'ArrowLeft') { navGrid(-1, 0); return; }
      if (key === 'ArrowRight') { navGrid(1, 0); return; }
      if (key === 'ArrowUp') { navGrid(0, -1); return; }
      if (key === 'ArrowDown') { navGrid(0, 1); return; }
      if (key === ' ' || key === 'Enter') {
        const els = currentGridEls(tab);
        if (!els.length) return;
        const t = els[gridFocusIndex];
        if (t) openItemPopout(t.dataset.itemId, t);
      }
      return;
    }

    // Stats/Quests/Controls have no focusable content — Up/Down just scroll
    // the (possibly long) list so it doesn't get cut off (2026-07-26).
    const content = root.querySelector('.panel-content');
    if (content) {
      if (key === 'ArrowUp') { content.scrollBy({ top: -90 }); return; }
      if (key === 'ArrowDown') { content.scrollBy({ top: 90 }); return; }
    }
    return;
  }

  // Level 0: the tab list.
  if (key === 'Escape') { closeAllPanels(); return; }
  if (key === 'ArrowUp') { cycleTab(root, -1); return; }
  if (key === 'ArrowDown') { cycleTab(root, 1); return; }
  if (key === ' ' || key === 'Enter') {
    // Enter the tab's content on the first NON-EMPTY subcategory (Equipment/
    // Weapons often have empty sections), focused on its first tile.
    gridFocusIndex = 0;
    sectionIndex = firstNonEmptySection(sectionGridEls(tab));
    travelFocusIndex = firstSelectableTravel();
    setNavLevel(root, 'content');
    return;
  }
}

// ---- Fast travel (Menu > Travel, 2026-10-10) ----
// main.js owns WHICH towns are listed (the ones the player has visited) and
// what travelling does; ui.js only renders the list, runs the keyboard/mouse
// nav and the Yes/No confirm, and calls handlers.onTravel(sceneId) on Yes.
// The town the player is standing in is listed as "You are here" and can't
// be picked.
let travelDests = []; // [{ id, name, here }]
let travelFocusIndex = -1; // -1 = nothing selectable
let travelConfirm = null; // { id, name, sel: 0 = Yes, 1 = No } while the box is open
let travelHandlers = {};

function firstSelectableTravel() {
  return travelDests.findIndex((d) => !d.here);
}

function refreshTravelFocus() {
  document.querySelectorAll('#travel-list .travel-row').forEach((row, i) => {
    row.classList.toggle('focused', navLevel === 'content' && i === travelFocusIndex);
  });
}

function moveTravelFocus(dir) {
  if (travelFocusIndex < 0) return;
  // Clamp at the ends (no wrap), skipping the town you're already in.
  for (let i = travelFocusIndex + dir; i >= 0 && i < travelDests.length; i += dir) {
    if (!travelDests[i].here) { travelFocusIndex = i; break; }
  }
  refreshTravelFocus();
}

function renderTravelList() {
  const list = $('travel-list');
  if (!list) return;
  list.innerHTML = '';
  if (!travelDests.length) {
    const p = document.createElement('p');
    p.className = 'quests-empty';
    p.textContent = 'You haven’t visited any towns yet.';
    list.appendChild(p);
    return;
  }
  travelDests.forEach((d, i) => {
    const row = document.createElement('div');
    row.className = 'travel-row' + (d.here ? ' here' : '');
    const name = document.createElement('span');
    name.className = 'travel-name';
    name.textContent = d.name;
    row.appendChild(name);
    if (d.here) {
      const note = document.createElement('span');
      note.className = 'travel-note';
      note.textContent = 'You are here';
      row.appendChild(note);
    } else {
      // Mouse: a click is the same as focusing the row and pressing Space.
      row.addEventListener('click', () => {
        travelFocusIndex = i;
        setNavLevel($('menu'), 'content');
        openTravelConfirm(i);
      });
    }
    list.appendChild(row);
  });
}

// dests: [{ id, name, here }] in display order. Called by main.js whenever
// the list or the player's current scene changes.
export function updateTravelPanel(dests) {
  travelDests = dests || [];
  if (travelFocusIndex >= travelDests.length || travelDests[travelFocusIndex]?.here) {
    travelFocusIndex = firstSelectableTravel();
  }
  renderTravelList();
  refreshTravelFocus();
}

function openTravelConfirm(i) {
  const d = travelDests[i];
  if (!d || d.here) return;
  travelConfirm = { id: d.id, name: d.name, sel: 0 };
  $('travel-confirm-text').textContent = `Travel to ${d.name}?`;
  $('travel-confirm').classList.remove('hidden');
  refreshTravelConfirm();
}

function refreshTravelConfirm() {
  if (!travelConfirm) return;
  $('btn-travel-yes').classList.toggle('selected', travelConfirm.sel === 0);
  $('btn-travel-no').classList.toggle('selected', travelConfirm.sel === 1);
}

function closeTravelConfirm() {
  travelConfirm = null;
  const box = $('travel-confirm');
  if (box) box.classList.add('hidden');
}

function confirmTravel() {
  const id = travelConfirm?.id;
  closeTravelConfirm();
  if (id && travelHandlers.onTravel) travelHandlers.onTravel(id);
}

export function initTravel(handlers) {
  travelHandlers = handlers || {};
  $('btn-travel-yes').addEventListener('click', () => { if (travelConfirm) confirmTravel(); });
  $('btn-travel-no').addEventListener('click', () => closeTravelConfirm());
}

// Fade the whole stage to black (onDone fires once it's fully black), then
// back again. 0.7s each way, matching #travel-fade's CSS transition.
const TRAVEL_FADE_MS = 750;
export function travelFadeOut(onDone) {
  $('travel-fade').classList.add('show');
  setTimeout(() => { if (onDone) onDone(); }, TRAVEL_FADE_MS);
}
export function travelFadeIn(onDone) {
  $('travel-fade').classList.remove('show');
  setTimeout(() => { if (onDone) onDone(); }, TRAVEL_FADE_MS);
}

// ---- Inventory tabs (Equipment / Weapons / Magic / Items, 2026-07-09) ----
// Every owned item belongs to exactly one of these four categories (derived
// from its catalog `slot` via items.js's categoryFor()) and only ever
// renders in that one tab's grid — an equippable item like the dagger does
// NOT also show up in Items. Equipment/Weapons additionally break their
// items down into per-slot sections (Head, Clothing, Main Hand, ... — see
// renderCategoryTab, below); Magic/Items have one flat grid each. Tile
// layout within any one grid is a flattened, row-major list (not true 2D
// nav) so Left/Right can walk it without conflicting with Up/Down's
// tab-cycling (Level 0) / section-switching (Level 1) role.

// Magic/Items each have one flat grid with a fixed id; Equipment/Weapons
// instead have N per-slot grids built dynamically into their #<tab>-sections
// container (see renderCategoryTab), so they're looked up by DOM position
// (sectionIndex) rather than a fixed id — see activeGridEl().
const CATEGORY_GRID_ID = { magic: 'magic-items-grid', items: 'items-grid' };

let gridFocusIndex = 0;
let sectionIndex = 0; // which subcategory section has focus, Equipment/Weapons only
let itemsHandlers = null; // { onAction(itemId, action) }, set via initItemsPanel
let popoutActionIndex = 0;

function activeGridEl(tab) {
  if (tab === 'equipment' || tab === 'weapons') {
    const grids = Array.from(document.querySelectorAll(`#${tab}-sections .item-grid`));
    return grids[Math.min(sectionIndex, grids.length - 1)] || null;
  }
  return $(CATEGORY_GRID_ID[tab]) || null;
}

function currentGridEls(tab) {
  const grid = activeGridEl(tab);
  return grid ? Array.from(grid.querySelectorAll('.item-tile')) : [];
}

// All the grids in the current tab, in display order. Magic/Items have exactly
// one; Equipment/Weapons have one per subcategory section (Head/Clothing/… or
// Main Hand/Off Hand).
function sectionGridEls(tab) {
  if (tab === 'equipment' || tab === 'weapons') {
    return Array.from(document.querySelectorAll(`#${tab}-sections .item-grid`));
  }
  const g = $(CATEGORY_GRID_ID[tab]);
  return g ? [g] : [];
}
function tilesOf(gridEl) {
  return gridEl ? Array.from(gridEl.querySelectorAll('.item-tile')) : [];
}
// Column count of a grid, read from the live layout (tiles sharing the first
// tile's offsetTop = the top row). The item grid is a fixed 5-col CSS grid, but
// deriving it keeps this correct if that ever changes. Only valid while the
// panel is visible (offsetTop is 0 for a hidden pane) — nav only runs when open.
function gridColsOf(gridEl) {
  const tiles = tilesOf(gridEl);
  if (tiles.length <= 1) return Math.max(1, tiles.length);
  const top0 = tiles[0].offsetTop;
  let c = 0;
  for (const t of tiles) { if (t.offsetTop === top0) c++; else break; }
  return Math.max(1, c);
}
function firstNonEmptySection(grids) {
  for (let i = 0; i < grids.length; i++) if (tilesOf(grids[i]).length) return i;
  return 0;
}

// True 2D grid navigation (2026-08-02, Danny): Left/Right move within the
// focused row (clamped at its ends); Up/Down move by whole rows, PRESERVING the
// column (row 1 item 4 + Down -> row 2 item 4). At a grid's top/bottom edge,
// Up/Down cross into the adjacent subcategory section (skipping empty ones),
// landing in the same column — and CLAMP (no wrap) at the very first/last
// section, so you can't scroll subcategories forever. (dx OR dy, never both.)
function navGrid(dx, dy) {
  const tab = currentTabName($(activePanelName()));
  const grids = sectionGridEls(tab);
  if (!grids.length) return;
  let sec = Math.min(sectionIndex, grids.length - 1);
  if (!tilesOf(grids[sec]).length) { sec = firstNonEmptySection(grids); sectionIndex = sec; }
  const tiles = tilesOf(grids[sec]);
  if (!tiles.length) return;
  const cols = gridColsOf(grids[sec]);
  const i = Math.min(gridFocusIndex, tiles.length - 1);
  const row = Math.floor(i / cols), col = i % cols;

  if (dx) {
    const rowStart = row * cols;
    const rowEnd = Math.min(rowStart + cols, tiles.length) - 1; // last item in this (possibly partial) row
    gridFocusIndex = Math.max(rowStart, Math.min(rowEnd, i + dx));
    refreshGridFocus();
    return;
  }
  if (dy < 0) { // Up
    if (row > 0) {
      gridFocusIndex = (row - 1) * cols + col;
    } else {
      let ps = -1;
      for (let s = sec - 1; s >= 0; s--) if (tilesOf(grids[s]).length) { ps = s; break; }
      if (ps >= 0) {
        sectionIndex = ps;
        const t2 = tilesOf(grids[ps]), c2 = gridColsOf(grids[ps]);
        const lastRow = Math.floor((t2.length - 1) / c2);
        gridFocusIndex = Math.min(lastRow * c2 + col, t2.length - 1);
      } // else: top of the first section — clamp (stay put)
    }
    refreshGridFocus();
    return;
  }
  if (dy > 0) { // Down
    const lastRow = Math.floor((tiles.length - 1) / cols);
    if (row < lastRow) {
      gridFocusIndex = Math.min((row + 1) * cols + col, tiles.length - 1);
    } else {
      let ns = -1;
      for (let s = sec + 1; s < grids.length; s++) if (tilesOf(grids[s]).length) { ns = s; break; }
      if (ns >= 0) {
        sectionIndex = ns;
        const t2 = tilesOf(grids[ns]);
        gridFocusIndex = Math.min(col, t2.length - 1);
      } // else: bottom of the last section — clamp (stay put)
    }
    refreshGridFocus();
    return;
  }
}

// Clears focus across every tile in the tab (all sections, for Equipment/
// Weapons — only one section is ever focused at a time) then marks the
// currently-focused one, if the panel is at Level 1 content.
function refreshGridFocus() {
  const name = activePanelName();
  if (!name) return;
  const tab = currentTabName($(name));
  const allSelector = (tab === 'equipment' || tab === 'weapons')
    ? `#${tab}-sections .item-tile`
    : `#${CATEGORY_GRID_ID[tab]} .item-tile`;
  document.querySelectorAll(allSelector).forEach((el) => el.classList.remove('focused'));
  if (navLevel !== 'content') return;
  const els = currentGridEls(tab);
  els.forEach((el, i) => el.classList.toggle('focused', i === gridFocusIndex));
  // Scroll the focused tile into view so keyboard nav can reach content below
  // the fold (2026-07-26 — the panel content area is fixed-height + scrollable,
  // but the mouse-only scrollbar didn't help a controller/keyboard player).
  // Landing on the first tile of an Equipment/Weapons section scrolls that
  // section's header in too, so the header + its items show together.
  const cur = els[gridFocusIndex];
  if (cur) {
    // Landing on the first tile of an Equipment/Weapons section: reveal the
    // range from the section header down through the (tall) tile, so both show.
    const header = (tab === 'equipment' || tab === 'weapons') && gridFocusIndex === 0
      ? cur.closest('.item-grid')?.previousElementSibling : null;
    scrollIntoPanel(cur, header);
  }
}

// Scroll a panel's `.panel-content` so `el` (its full height) is visible; if
// `topEl` is given, keep ITS top visible too (e.g. a section header above a
// tall tile). Uses offset math, NOT el.scrollIntoView, because the game runs
// inside a CSS-scaled #stage which makes scrollIntoView mis-compute the scroll
// (2026-07-26). offsetTop is in the element's own un-transformed space, so this
// is scale-independent.
function scrollIntoPanel(el, topEl) {
  const c = el && el.closest('.panel-content');
  if (!c) return;
  const offTop = (n) => { let t = 0; for (let x = n; x && x !== c && c.contains(x); x = x.offsetParent) t += x.offsetTop; return t; };
  const top = offTop(topEl || el);
  const bottom = offTop(el) + el.offsetHeight;
  const pad = 16;
  if (top < c.scrollTop + pad) c.scrollTop = Math.max(0, top - pad);
  else if (bottom > c.scrollTop + c.clientHeight - pad) c.scrollTop = bottom - c.clientHeight + pad;
}

// Renders the whole Inventory panel — Equipment/Weapons as per-slot
// subcategory sections, Magic/Items as one flat grid each — from inventory
// state + the item catalog. inventory: [{id, qty}], catalog:
// { id: {name, image, description, questItem, slot?, heal?, damage?,
// attackBonus?, defenseBonus?} }. equipment (2026-07-08): { slot: itemId |
// null } — used only to mark which tile is currently equipped (a gold-
// outlined frame + .equipped-badge) and to feed openItemPopout()'s
// Equip/Unequip toggle; still read straight off the tile's dataset, same as
// the existing quest flag, keeping this module presentation-only
// (categoryFor()/CATEGORY_SLOTS/statLineFor() are small pure functions,
// imported for their logic, not game data — same spirit).
export function updateItemsPanel(inventory, catalog, equipment = {}) {
  renderCategoryTab('equipment', inventory, catalog, equipment);
  renderCategoryTab('weapons', inventory, catalog, equipment);
  renderCategoryGrid('magic', inventory, catalog, equipment);
  renderCategoryGrid('items', inventory, catalog, equipment);
  const name = activePanelName();
  if (name) {
    const count = currentGridEls(currentTabName($(name))).length;
    if (count) gridFocusIndex = Math.min(gridFocusIndex, count - 1);
  }
  refreshGridFocus();
}

// Equipment/Weapons (2026-07-09 rework): one header+grid section per equip
// slot (items.js's CATEGORY_SLOTS), each listing every owned item for that
// slot — sections always render (even empty) so the tab's layout stays
// stable as items are gained/equipped.
function renderCategoryTab(tab, inventory, catalog, equipment) {
  const container = $(`${tab}-sections`);
  if (!container) return;
  container.innerHTML = '';

  (CATEGORY_SLOTS[tab] || []).forEach((slot) => {
    const section = document.createElement('div');
    section.className = 'category-section';

    const header = document.createElement('div');
    header.className = 'category-section-header';
    header.textContent = SLOT_LABEL[slot] || slot;
    section.appendChild(header);

    const grid = document.createElement('div');
    grid.className = 'item-grid';
    const entries = inventory.filter((entry) => catalog[entry.id]?.slot === slot);
    if (!entries.length) {
      const p = document.createElement('p');
      p.className = 'items-empty';
      p.textContent = 'Nothing here yet.';
      grid.appendChild(p);
    } else {
      entries.forEach((entry) => grid.appendChild(buildItemTile(entry, catalog[entry.id], equipment)));
    }
    section.appendChild(grid);
    container.appendChild(section);
  });
}

// Magic/Items: a single flat grid, unchanged in spirit from before the
// Equipment/Weapons rework — just filtered to that one category.
function renderCategoryGrid(category, inventory, catalog, equipment) {
  const grid = $(CATEGORY_GRID_ID[category]);
  if (!grid) return;
  grid.innerHTML = '';

  const entries = inventory.filter((entry) => {
    const def = catalog[entry.id];
    return def && categoryFor(def) === category;
  });

  if (!entries.length) {
    const p = document.createElement('p');
    p.className = 'items-empty';
    p.textContent = 'Nothing here yet.';
    grid.appendChild(p);
    return;
  }

  entries.forEach((entry) => grid.appendChild(buildItemTile(entry, catalog[entry.id], equipment)));
}

// Shared tile builder for every grid (Equipment/Weapons sections and the
// flat Magic/Items grids alike). Click support finds its own grid/section at
// click time (rather than being passed an index) so the same tile works
// whether it lives in a per-slot section or a flat grid.
function buildItemTile(entry, def, equipment) {
  const equipped = !!def.slot && equipment[def.slot] === entry.id;

  const tile = document.createElement('div');
  tile.className = 'item-tile';
  tile.dataset.itemId = entry.id;
  tile.dataset.itemName = def.name;
  tile.dataset.quest = (def.questItem || def.spell) ? '1' : ''; // spells can't be discarded either
  tile.dataset.slot = def.slot || '';
  tile.dataset.equipped = equipped ? '1' : '';
  // Consumables (heal / restoreMagic / vitality / arcana) get a dedicated "Use" popout
  // row — their primary action is Equip/Unequip (battle Use slot, 2026-07-10),
  // so out-of-battle use needs its own entry. Same dataset-only pattern as
  // quest/slot.
  tile.dataset.usable = (def.heal || def.fullHeal || def.restoreMagic || def.vitality || def.arcana) ? '1' : '';
  tile.classList.toggle('equipped', equipped);

  const frame = document.createElement('div');
  frame.className = 'item-frame';
  const img = document.createElement('img');
  img.className = 'item-image';
  img.src = def.image;
  applyItemGlow(img, def);
  img.alt = def.name;
  frame.appendChild(img);
  if (def.questItem) {
    const badge = document.createElement('div');
    badge.className = 'quest-badge';
    frame.appendChild(badge);
  } else if (equipped) {
    // Equipped gear gets the same corner-ribbon treatment as quest items,
    // but with a black checkmark instead of a star (2026-07-09, Danny's
    // mockup) — see .equipped-badge in style.css.
    const badge = document.createElement('div');
    badge.className = 'equipped-badge';
    frame.appendChild(badge);
  }

  const label = document.createElement('div');
  label.className = 'item-label';
  // The tile shows the item's *name* — kept consistent with how it's
  // named everywhere else (the received-item reveal, Inspect's description).
  label.textContent = def.name;
  // Show the quantity only when the player holds 2+ (Danny, 2026-07-23) — a
  // single item gets no "(1)" suffix.
  if (entry.qty > 1) {
    const qty = document.createElement('span');
    qty.className = 'item-qty';
    qty.textContent = ` (${entry.qty})`;
    label.appendChild(qty);
  }

  tile.appendChild(frame);
  tile.appendChild(label);

  const stat = statLineFor(def);
  if (stat) {
    const statEl = document.createElement('div');
    statEl.className = 'item-stat';
    statEl.textContent = stat;
    tile.appendChild(statEl);
  }

  tile.addEventListener('click', () => {
    const grid = tile.closest('.item-grid');
    const tab = tile.closest('.tab-pane')?.dataset.pane;
    if (tab === 'equipment' || tab === 'weapons') {
      const grids = Array.from(document.querySelectorAll(`#${tab}-sections .item-grid`));
      sectionIndex = Math.max(0, grids.indexOf(grid));
    }
    const tiles = Array.from(grid.querySelectorAll('.item-tile'));
    gridFocusIndex = Math.max(0, tiles.indexOf(tile));
    // Clicking a tile is a mouse shortcut for "enter this tab's content,
    // then open its popout" in one step, so keep nav-level state in sync
    // for anyone mixing mouse and keyboard/controller input.
    setNavLevel($('inventory'), 'content');
    openItemPopout(entry.id, tile);
  });

  return tile;
}

// Register the handler for popout actions (Use/Inspect/Remove). Cancel is
// handled locally and never reaches the handler.
export function initItemsPanel(handlers) {
  itemsHandlers = handlers;
  $('item-popout').querySelectorAll('.popout-action').forEach((el) => {
    el.addEventListener('click', () => {
      if (el.classList.contains('disabled')) return;
      runPopoutAction(el.dataset.action);
    });
  });
  // Outside click closes the popout (tile clicks handle opening it themselves).
  document.addEventListener('click', (e) => {
    if (!isPopoutOpen()) return;
    if ($('item-popout').contains(e.target)) return;
    if (e.target.closest('.item-tile')) return;
    closeItemPopout();
  });
}

function isPopoutOpen() {
  return $('item-popout').classList.contains('open');
}

function popoutActionEls() {
  return Array.from(document.querySelectorAll('#item-popout .popout-action')).filter(
    (el) => !el.classList.contains('disabled') && !el.classList.contains('hidden')
  );
}

function refreshPopoutFocus() {
  const enabled = popoutActionEls();
  document.querySelectorAll('#item-popout .popout-action').forEach((el) => el.classList.remove('focused'));
  enabled.forEach((el, i) => el.classList.toggle('focused', i === popoutActionIndex));
}

let popoutItemId = null;

// The popout's top button changes meaning per item (read straight off the
// tile's own dataset — set in updateItemsPanel() — so this module still
// never needs to import the item catalog): Equip/Unequip for gear
// (dataset.slot set), Use for potions... but ui.js can't tell "has a heal
// amount" from the tile alone, so a tile with no slot always gets a plain
// "Use" button — main.js's onItemAction() is what actually knows whether
// that does anything (heals, or the "nothing happens yet" stub).
function primaryActionFor(anchorEl) {
  const slot = anchorEl.dataset.slot;
  if (slot) return anchorEl.dataset.equipped === '1'
    ? { label: 'Unequip', action: 'unequip' }
    : { label: 'Equip', action: 'equip' };
  return { label: 'Use', action: 'use' };
}

function openItemPopout(itemId, anchorEl) {
  popoutItemId = itemId;
  popoutActionIndex = 0;
  // No title row (2026-07-09) — the item's name already shows on the tile
  // itself, directly above where the popout expands from.
  const primary = primaryActionFor(anchorEl);
  const primaryEl = $('popout-primary');
  primaryEl.textContent = primary.label;
  primaryEl.dataset.action = primary.action;
  // Use / Inspect / Equip (2026-12-06): an item with no slot has only "Use"
  // (top row); a slotted one shows Equip/Unequip below Inspect, plus "Use" on
  // top when it's a consumable.
  const noSlot = primary.action === 'use';
  primaryEl.classList.toggle('hidden', noSlot);
  $('popout-use').classList.toggle('hidden', !noSlot && anchorEl.dataset.usable !== '1');
  // An equipped item can't be removed out from under itself — unequip it
  // first, same spirit as the existing quest-item restriction below.
  document.querySelector('#item-popout .popout-action[data-action="remove"]')
    .classList.toggle('disabled', anchorEl.dataset.quest === '1' || anchorEl.dataset.equipped === '1');
  positionPopout(anchorEl);
  $('item-popout').classList.add('open');
  refreshPopoutFocus();
}

function closeItemPopout() {
  const el = $('item-popout');
  if (el) el.classList.remove('open');
  popoutItemId = null;
}

function runPopoutAction(action) {
  if (action !== 'cancel' && itemsHandlers?.onAction) itemsHandlers.onAction(popoutItemId, action);
  closeItemPopout();
}

// #stage is CSS-scaled (see fitStage) rather than laid out at native
// resolution, so an anchor tile's screen-space getBoundingClientRect has to
// be converted back into 1920x1080 "stage space" before being applied as an
// inline position on #item-popout, which lives inside #ui (itself inset:0 of
// the scaled #stage and therefore already in that same coordinate system).
// Width is matched to the tile itself (2026-07-09, was a fixed min-width) so
// the popout visually reads as that tile's own frame expanding downward,
// flush against its left/right edges, rather than a separate floating menu.
function positionPopout(anchorEl) {
  const stageRect = $('stage').getBoundingClientRect();
  const tileRect = anchorEl.getBoundingClientRect();
  const scale = stageRect.width / 1920;
  const x = (tileRect.left - stageRect.left) / scale;
  const y = (tileRect.bottom - stageRect.top) / scale;
  const width = tileRect.width / scale;
  const popout = $('item-popout');
  popout.style.left = `${x}px`;
  popout.style.top = `${y}px`;
  popout.style.width = `${width}px`;
}

export function toggleMenu() {
  if (panelState.menu) { closePanel('menu'); return; }
  closePanel('inventory');
  openPanel('menu');
}

export function toggleInventory() {
  if (panelState.inventory) { closePanel('inventory'); return; }
  closePanel('menu');
  openPanel('inventory');
}

// ---- Save modal (2026-11-19, Danny) ----
// "Save game?" Yes/No over a dark backdrop. main.js decides whether saving is
// allowed (openSaveModal is only called when it is), does the save in onYes
// (returning true on success) and keeps the world paused while isSaveOpen().
// After Yes the box shows "Game saved" for SAVE_DONE_MS, then closes itself.
const SAVE_DONE_MS = 1800;
// 2026-11-21: a third button, "Load Last Save" (sel 2), under Yes/No. It asks
// "Load your last save? Anything since then will be lost." (phase
// 'confirmLoad', Yes/No again) before main.js's onLoad reloads. Dimmed and
// skipped when there's no save (canLoad false).
let saveModal = null; // { sel: 0 Yes / 1 No / 2 Load, phase: 'ask' | 'confirmLoad' | 'done', onYes, onLoad, canLoad, timer }
export function isSaveOpen() { return !!saveModal; }
function renderSaveModal() {
  $('btn-save-yes').classList.toggle('selected', saveModal?.sel === 0);
  $('btn-save-no').classList.toggle('selected', saveModal?.sel === 1);
  $('btn-save-load').classList.toggle('selected', saveModal?.sel === 2);
  $('btn-save-load').classList.toggle('disabled', !saveModal?.canLoad);
}
export function openSaveModal({ onYes, onLoad, canLoad }) {
  if (saveModal) return;
  saveModal = { sel: 0, phase: 'ask', onYes, onLoad, canLoad: !!canLoad, timer: null };
  const root = $('save-modal');
  root.classList.remove('saved', 'confirm-load');
  $('save-modal-text').textContent = 'Save game?';
  $('save-modal-buttons').classList.remove('hidden');
  root.classList.remove('hidden');
  renderSaveModal();
}
function askLoad() {
  if (!saveModal?.canLoad) return;
  saveModal.phase = 'confirmLoad'; saveModal.sel = 1; // default to No: loading throws progress away
  $('save-modal').classList.add('confirm-load');
  $('save-modal-text').textContent = 'Load your last save? Anything since then will be lost.';
  renderSaveModal();
}
function closeSaveModal() {
  if (!saveModal) return;
  if (saveModal.timer) clearTimeout(saveModal.timer);
  saveModal = null;
  $('save-modal').classList.add('hidden');
}
function chooseSave(sel) {
  if (!saveModal) return;
  if (saveModal.phase === 'confirmLoad') {
    if (sel === 1) { // back to the save question
      saveModal.phase = 'ask'; saveModal.sel = 2;
      $('save-modal').classList.remove('confirm-load');
      $('save-modal-text').textContent = 'Save game?';
      renderSaveModal(); return;
    }
    const onLoad = saveModal.onLoad;
    closeSaveModal(); onLoad?.(); return;
  }
  if (saveModal.phase !== 'ask') return;
  if (sel === 2) { askLoad(); return; }
  if (sel === 1) { closeSaveModal(); return; }
  const ok = saveModal.onYes?.() !== false;
  saveModal.phase = 'done';
  $('save-modal').classList.add('saved');
  $('save-modal-buttons').classList.add('hidden');
  $('save-modal-text').textContent = ok ? 'Game saved.' : 'The game could not be saved.';
  saveModal.timer = setTimeout(closeSaveModal, SAVE_DONE_MS);
}
export function saveKey(key) {
  if (!saveModal || saveModal.phase === 'done') return;
  const s = saveModal;
  if (s.phase === 'ask') {
    // Left/Right flip Yes/No; Down drops to Load Last Save (if there is one), Up comes back.
    if (key === 'ArrowLeft' || key === 'ArrowRight') { s.sel = s.sel === 2 ? 0 : 1 - s.sel; renderSaveModal(); return; }
    if (key === 'ArrowDown') { if (s.canLoad) s.sel = 2; renderSaveModal(); return; }
    if (key === 'ArrowUp') { if (s.sel === 2) s.sel = 0; renderSaveModal(); return; }
  } else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(key)) { s.sel = 1 - s.sel; renderSaveModal(); return; }
  if (key === ' ' || key === 'Enter') { chooseSave(s.sel); return; }
  if (key === 'Escape') chooseSave(1);
}
export function initSaveModal({ onRequest }) {
  $('btn-save').addEventListener('click', () => onRequest());
  $('btn-save-yes').addEventListener('click', () => chooseSave(0));
  $('btn-save-no').addEventListener('click', () => chooseSave(1));
  $('btn-save-load').addEventListener('click', () => { if (saveModal?.phase === 'ask') chooseSave(2); });
  $('save-modal').addEventListener('click', (e) => { if (e.target === $('save-modal')) chooseSave(1); });
}
// Set a Menu > Audio slider from code (loading a save), firing its normal
// handler so the audio level follows.
export function setVolumeSlider(id, v) {
  const input = $(`${id}-slider`);
  if (!input) return;
  input.value = Math.round(Math.max(0, Math.min(1, v)) * 100);
  input.dispatchEvent(new Event('input'));
}

export function closeAllPanels() {
  closePanel('menu');
  closePanel('inventory');
}

function initSlider(id, initial, onChange) {
  const input = $(`${id}-slider`);
  const fill = $(`${id}-fill`);
  const thumb = $(`${id}-thumb`);
  const value = $(`${id}-value`);
  const apply = (pct) => {
    fill.style.width = `${pct}%`;
    thumb.style.left = `${pct}%`;
    value.textContent = `${pct}%`;
  };
  input.value = Math.round(initial * 100);
  apply(Number(input.value));
  input.addEventListener('input', () => {
    const pct = Number(input.value);
    apply(pct);
    onChange(pct / 100);
  });
}

export function updateStatsPanel(stats) {
  // Level/XP removed 2026-07-22 — progression is gear-driven.
  // main.js passes GEAR-INCLUSIVE values (the effective total). Show just the
  // number — no "(+N)" annotation (2026-08-03, Danny): the displayed value
  // already reflects equipped gear, so e.g. +1 armor + +1 hood just reads "3".
  $('stat-attack').textContent = stats.attack;
  $('stat-defense').textContent = stats.defense;
  $('stat-speed').textContent = stats.speed;
}

// ---- Stats tab > Damage subsection (2026-09-11, Danny) ----
// Pure rendering — main.js's refreshDamagePanel()/damageSlotSummary() build
// the {name, damage, effects} data for Main Hand / Off Hand / Magic; this
// just draws it, same read-only-list treatment as the Quests tab above.
function renderDamageRow(list, slotLabel, entry) {
  const row = document.createElement('div');
  row.className = 'damage-row';

  const slot = document.createElement('div');
  slot.className = 'damage-slot';
  slot.textContent = slotLabel;
  row.appendChild(slot);

  const info = document.createElement('div');
  info.className = 'damage-info';

  const name = document.createElement('div');
  name.className = 'damage-name';
  name.textContent = entry.name;
  info.appendChild(name);

  const value = document.createElement('div');
  value.className = 'damage-value';
  value.textContent = `${entry.damage} damage`;
  info.appendChild(value);

  if (entry.effects && entry.effects.length) {
    const fx = document.createElement('div');
    fx.className = 'damage-effects';
    fx.textContent = entry.effects.join(' \u00b7 ');
    info.appendChild(fx);
  }

  row.appendChild(info);
  list.appendChild(row);
}

export function updateDamagePanel(data) {
  const list = $('damage-list');
  if (!list) return; // defensive — panel not in the DOM for some reason
  list.innerHTML = '';
  renderDamageRow(list, 'Main Hand', data.mainhand);
  renderDamageRow(list, 'Off Hand', data.offhand);
  renderDamageRow(list, 'Magic', data.magic);
}

// ---- Quests tab (Menu) ----
// Read-only list — no Level 1 interactive content, so panelKey()'s "no
// interactive rows yet" fallthrough already covers keyboard nav here.

function renderQuestRow(quest, def) {
  const row = document.createElement('div');
  row.className = 'quest-row';

  const text = document.createElement('div');
  text.className = 'quest-text';
  const name = document.createElement('div');
  name.className = 'quest-name';
  name.textContent = def.name;
  const desc = document.createElement('div');
  desc.className = 'quest-desc';
  desc.textContent = def.description;
  text.append(name, desc);

  const icon = document.createElement('span');
  icon.className = 'quest-icon';
  if (quest.status === 'completed') { icon.classList.add('done'); icon.textContent = '✓'; }
  else if (quest.status === 'failed') { icon.classList.add('failed'); icon.textContent = '✕'; }

  row.append(text, icon);
  return row;
}

// quests: [{id, status}], catalog: { id: {name, description} } — see
// js/data/quests.js. Active quests list first; completed/failed quests sink
// below a "Completed" subhead (failed ones marked with a red X instead of a
// green check, but still grouped there per Danny's spec).
export function updateQuestsPanel(quests, catalog) {
  const list = $('quest-list');
  list.innerHTML = '';

  if (!quests.length) {
    const p = document.createElement('p');
    p.className = 'quests-empty';
    p.textContent = 'No quests yet.';
    list.appendChild(p);
    return;
  }

  const active = quests.filter((q) => q.status === 'active');
  const resolved = quests.filter((q) => q.status === 'completed' || q.status === 'failed');

  active.forEach((q) => {
    const def = catalog[q.id];
    if (def) list.appendChild(renderQuestRow(q, def));
  });

  if (resolved.length) {
    const heading = document.createElement('div');
    heading.className = 'section-subhead';
    heading.textContent = 'Completed';
    list.appendChild(heading);
    resolved.forEach((q) => {
      const def = catalog[q.id];
      if (def) list.appendChild(renderQuestRow(q, def));
    });
  }
}

export function initPanels(audio) {
  ['menu', 'inventory'].forEach((name) => {
    const root = $(name);
    root.querySelectorAll('.panel-tab').forEach((tabEl) => {
      // A mouse click on a tab is a shortcut for "select this tab, back at
      // the tab list" (Level 0) — the slider/item content underneath still
      // works by direct click/drag regardless of nav level, so clicking a
      // tab doesn't need to also "enter" it the way Space does.
      tabEl.addEventListener('click', () => {
        setActiveTab(root, tabEl.dataset.tab);
        audioFocusIndex = 0;
        gridFocusIndex = 0;
        sectionIndex = 0;
        setNavLevel(root, 'tabs');
      });
    });
    // Clicking the dark backdrop (outside the panel box) closes it too —
    // there's no close button (I/M toggle, or Escape, close it instead, so
    // the panel stays fully controller/keyboard-navigable).
    root.addEventListener('click', (e) => { if (e.target === root) closePanel(name); });
  });

  $('btn-menu').addEventListener('click', toggleMenu);
  $('btn-inventory').addEventListener('click', toggleInventory);

  initSlider('music', audio.getMusicVolume(), audio.setMusicVolume);
  initSlider('sfx', audio.getSfxVolume(), audio.setSfxVolume);
}

// ---- Battle (2026-07-08, action row reworked to slot-based 2026-07-09) ----
// Turn-based combat overlay — main.js owns the actual fight (whose turn,
// hit/miss/damage via js/battle.js's dice), this module only renders it and
// reports back which action/target the player picked. The action row is the
// mockup's five labeled diamond slots — Main Hand / Off Hand / Magic / Use /
// Flee — each showing the equipped item's art + a sub-label, all filled per
// player turn by showBattleActions(). `mode` gates battleKey() so key
// mashing during an enemy's turn (nothing to respond to) or before the
// first turn is a no-op:
//   'idle'   nothing to do — waiting on an enemy turn (see main.js's
//            runQueue/ENEMY_TURN_DELAY_MS pacing).
//   'action' the action row has focus. Space reports the selected slot's
//            data-action through handlers.onAction(action).
//   'target' Main/Off Hand was chosen — Left/Right cycle alive enemies,
//            Space confirms (handlers.onConfirmTarget), Escape cancels back
//            to 'action' without spending the turn.
const battleUiState = {
  open: false,
  mode: 'idle',
  handlers: null, // { onAction(action), onConfirmTarget(enemy), onCancelTarget() }
  enemies: [], // live object refs shared with main.js's battleState.enemies — health mutates in place, so re-rendering always reflects the current fight
  enemySlots: [], // [{ el, enemy }], in render order — rebuilt each renderBattleEnemies() call
  actionIndex: 0,
  targetIndex: 0,
};

export function isBattleOpen() { return battleUiState.open; }

export function openBattle({ enemies, onAction, onConfirmTarget, onCancelTarget, background }) {
  battleUiState.open = true;
  battleUiState.mode = 'idle';
  battleUiState.handlers = { onAction, onConfirmTarget, onCancelTarget };
  battleUiState.actionIndex = 0;
  renderBattleEnemies(enemies);
  // Optional scene backdrop behind the fight (barn interior, forest, camp) —
  // cleared in closeBattle. Falsy = the usual dimmed game world (2026-07-22).
  setSceneBackdrop(background);
  $('battle').classList.remove('hidden');
  replayClass($('battle-status'), 'banner-enter'); // drop the status banner in, like a toast
}

export function closeBattle() {
  battleUiState.open = false;
  battleUiState.mode = 'idle';
  battleUiState.handlers = null;
  setSceneBackdrop(null);
  $('battle').classList.add('hidden');
}

// Status line with auto-colored damage numbers (per the mockup: "+1 damage
// done" green, "−2 damage taken" red): any +N / −N / -N token in the text is
// wrapped in a .dmg-pos/.dmg-neg span. Built with DOM nodes, not innerHTML,
// so message text can never inject markup.
export function setBattleMessage(text) {
  const el = $('battle-message');
  el.textContent = '';
  String(text).split(/([+−-]\d+)/g).forEach((part) => {
    if (/^\+\d+$/.test(part)) {
      const span = document.createElement('span');
      span.className = 'dmg-pos';
      span.textContent = part;
      el.appendChild(span);
    } else if (/^[−-]\d+$/.test(part)) {
      const span = document.createElement('span');
      span.className = 'dmg-neg';
      span.textContent = part;
      el.appendChild(span);
    } else if (part) {
      el.appendChild(document.createTextNode(part));
    }
  });
}

// Rebuilds the enemy row from scratch every call (health, defeated state,
// and — if we're mid target-select — which one's highlighted all change
// together). Cheap enough at 1-4 enemies to not bother diffing. Structure
// per slot (matched to the mockup): a cropping window the portrait fills
// top-anchored (big art, cropped at the bottom), the health bar overlapping
// the portrait's bottom edge, and the name centered below.
export function renderBattleEnemies(enemies) {
  battleUiState.enemies = enemies;
  const box = $('battle-enemies');
  box.innerHTML = '';
  // A royal (the Molten Deep's demon family, 2026-11-20) stands in the middle
  // with everyone else at their sides, alternating right / left, and sits
  // BEHIND them (its big portrait is wider than a slot). The slot list is
  // built in this visual order, so targeting Left/Right follows the screen.
  const royal = enemies.find((e) => e.royal);
  let ordered = enemies;
  if (royal) {
    const others = enemies.filter((e) => e !== royal);
    const left = [], right = [];
    others.forEach((e, i) => (i % 2 ? left : right).push(e));
    ordered = [...left.reverse(), royal, ...right];
  }
  battleUiState.enemySlots = ordered.map((enemy) => {
    const slot = document.createElement('div');
    slot.className = enemy.royal ? 'enemy-slot royal' : 'enemy-slot';

    // Once an enemy's death dissolve has played (main.js sets deathPlayed when
    // it calls killEnemy), it renders as an EMPTY slot — the column stays for
    // layout so survivors don't jump, but there's no portrait/bar/name. A
    // dead-but-not-yet-dissolved enemy still renders its portrait so killEnemy
    // has something to animate.
    if (enemy.health <= 0 && enemy.deathPlayed) {
      box.appendChild(slot);
      return { el: slot, enemy };
    }

    const bar = document.createElement('div');
    bar.className = 'bar enemy-health-bar';
    const bg = document.createElement('div');
    bg.className = 'bar-bg';
    const fill = document.createElement('div');
    fill.className = 'bar-fill health';
    fill.style.width = `${Math.max(0, (enemy.health / enemy.maxHealth) * 100)}%`;
    bg.appendChild(fill);
    bar.appendChild(bg);
    const hpText = document.createElement('span');
    hpText.className = 'enemy-health-value';
    hpText.textContent = `${Math.max(0, enemy.health)}/${enemy.maxHealth}`;
    bar.appendChild(hpText);

    const name = document.createElement('span');
    name.className = 'enemy-name';
    name.textContent = enemy.name;

    // Ground shadow oval + (targeted-only) gold ring, both behind the art.
    const shadow = document.createElement('div');
    shadow.className = 'enemy-shadow';
    const ring = document.createElement('div');
    ring.className = 'enemy-ring';

    // Bare <img> (no clipping container) so the target glow can't be cut off;
    // sized by max-width/height + bottom-anchored via CSS.
    const portrait = document.createElement('img');
    portrait.className = 'enemy-portrait';
    portrait.src = enemy.portrait;
    portrait.alt = enemy.name;
    applyGlow(portrait, enemy.statusGlow || null);

    // Still frozen from a Nythsurge a moment ago? Re-add the frost (the slot
    // DOM is rebuilt on every render).
    if (enemy.frostUntil && enemy.frostUntil > performance.now()) {
      requestAnimationFrame(() => addFrost(slot, enemy));
    }
    // Order matters for stacking: shadow (back) -> ring -> portrait (front).
    // The portrait is bottom-justified again (2026-07-31), so the ground shadow
    // + gold ring keep their fixed CSS baseline (top:640) — no per-image
    // re-anchoring needed.
    const status = document.createElement('div');
    status.className = 'enemy-status';
    fillStatusTag(status, enemy);
    slot.append(name, bar, status, shadow, ring, portrait);
    box.appendChild(slot);
    return { el: slot, enemy };
  });
  refreshTargetFocus();
}

// ---- Battle-feel hooks (2026-07-21) ----
// main.js calls these AFTER renderBattleEnemies (which rebuilds the slot DOM),
// passing the live enemy object so we can find its freshly-built slot.
function slotFor(enemy) {
  return battleUiState.enemySlots.find((s) => s.enemy === enemy)?.el || null;
}
function replayClass(el, cls) {
  if (!el) return;
  el.classList.remove(cls);
  void el.offsetWidth; // reflow so the CSS animation restarts
  el.classList.add(cls);
}

// The hit / lunge class comes off again when its animation ends (2026-11-20):
// left on, its finished animation kept overriding a status glow's pulse on the
// same portrait, so a poisoned foe never visibly glowed.
function replayOnce(el, cls) {
  if (!el) return;
  replayClass(el, cls);
  const done = (e) => { if (e.target.classList?.contains('enemy-portrait')) { el.classList.remove(cls); el.removeEventListener('animationend', done); } };
  el.addEventListener('animationend', done);
}
export function reactEnemyHit(enemy) { replayOnce(slotFor(enemy), 'hit'); }

// Nythsurge frost (2026-11-06): an icy layer cut to the portrait's own shape
// (CSS mask of the same image), screen-blended so the art goes pale blue-white,
// then thawing over FROST_MS. enemy.frostUntil lets a re-render pick it up again.
const FROST_MS = 2600;
export function frostEnemies(enemies) {
  const until = performance.now() + FROST_MS;
  for (const e of enemies) { e.frostUntil = until; const s = slotFor(e); if (s) addFrost(s, e); }
}
function addFrost(slot, enemy) {
  const img = slot.querySelector('.enemy-portrait');
  if (!img || slot.querySelector('.enemy-frost')) return;
  const left = Math.max(0, enemy.frostUntil - performance.now());
  if (!left) return;
  const place = () => {
    const f = document.createElement('div');
    f.className = 'enemy-frost';
    const url = `url("${img.getAttribute('src')}")`;
    f.style.webkitMaskImage = url;
    f.style.maskImage = url;
    f.style.width = `${img.offsetWidth}px`;
    f.style.height = `${img.offsetHeight}px`;
    f.style.animationDuration = `${left}ms`;
    slot.appendChild(f);
  };
  if (img.complete && img.offsetWidth) place(); else img.addEventListener('load', place, { once: true });
}

// Vaelward's screen-edge glow, on while the ward is up.
export function setWardGlow(on) { $('ward-glow')?.classList.toggle('on', !!on); }
export function enemyAttackAnim(enemy) { replayOnce(slotFor(enemy), 'attacking'); }
export function shakeScreen() { replayClass($('battle'), 'screen-shake'); }

// Dissolve an enemy's portrait into ~22 ember/ash motes: the portrait gets
// .dying (CSS fade/lift/blur), and the particles are appended to the slot
// (which isn't animated) so they drift independently. Uses offset math, not
// getBoundingClientRect, so it's correct under #stage's CSS scale.
export function killEnemy(enemy) {
  const slot = slotFor(enemy);
  if (!slot) return;
  const win = slot.querySelector('.enemy-portrait');
  slot.classList.add('dying');
  if (!win) return;
  const ww = win.offsetWidth;
  const wh = win.offsetHeight;
  const baseL = win.offsetLeft - ww / 2; // undo the img's translateX(-50%)
  const baseT = win.offsetTop;
  for (let i = 0; i < 22; i += 1) {
    const p = document.createElement('div');
    p.className = 'death-particle';
    p.style.left = `${baseL + Math.random() * ww}px`;
    p.style.top = `${baseT + Math.random() * wh * 0.7}px`;
    const ang = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI; // upward fan
    const dist = 45 + Math.random() * 95;
    p.style.setProperty('--dx', `${Math.cos(ang) * dist}px`);
    p.style.setProperty('--dy', `${Math.sin(ang) * dist - 25}px`); // bias upward
    p.style.setProperty('--dur', `${0.5 + Math.random() * 0.4}s`);
    const sz = 6 + Math.random() * 10;
    p.style.width = `${sz}px`;
    p.style.height = `${sz}px`;
    p.style.background = Math.random() < 0.55
      ? 'radial-gradient(circle at 35% 30%, #ffe6a6, #c8892f 75%)'
      : 'rgba(180, 178, 170, 0.9)';
    slot.appendChild(p);
    setTimeout(() => p.remove(), 1100);
  }
}

function aliveSlots() {
  return battleUiState.enemySlots.filter((s) => s.enemy.health > 0);
}

function actionEls() {
  return Array.from($('battle-actions').querySelectorAll('.battle-action'));
}

function refreshActionFocus() {
  actionEls().forEach((el, i) => {
    const focused = battleUiState.mode === 'action' && i === battleUiState.actionIndex;
    el.classList.toggle('focused', focused);
    // The detail card shows ONLY on the focused action, and only if that
    // action actually has detail data (a weapon/item — not Flee or a blank slot).
    const card = el.querySelector('.battle-action-detail');
    if (card) card.classList.toggle('hidden', !(focused && card.dataset.has === '1'));
  });
}

// Fill (or clear) one action's floating detail card from a { name, desc, stats }
// object. stats: [{ label, value, tone? }] — tone 'pos'/'neg' colors the value
// green/red (per the mockup's "+1" / "-5"). Visibility is left to
// refreshActionFocus (only the focused card is shown).
function populateActionDetail(el, detail) {
  const card = el.querySelector('.battle-action-detail');
  if (!card) return;
  if (!detail) { card.dataset.has = ''; card.classList.add('hidden'); return; }
  card.dataset.has = '1';
  card.querySelector('.ba-detail-name').textContent = detail.name || '';
  card.querySelector('.ba-detail-desc').textContent = detail.desc || '';
  const stats = card.querySelector('.ba-detail-stats');
  stats.textContent = '';
  (detail.stats || []).forEach((s, i) => {
    if (i) stats.appendChild(document.createTextNode(' ')); // en-space between stats
    stats.appendChild(document.createTextNode(`${s.label} `));
    const val = document.createElement('span');
    val.textContent = s.value;
    if (s.tone === 'pos') val.className = 'stat-pos';
    else if (s.tone === 'neg') val.className = 'stat-neg';
    stats.appendChild(val);
  });
}

function refreshTargetFocus() {
  battleUiState.enemySlots.forEach((s) => s.el.classList.remove('targeted'));
  if (battleUiState.mode !== 'target') return;
  const alive = aliveSlots();
  const s = alive[battleUiState.targetIndex];
  if (s) s.el.classList.add('targeted');
}

// Called by main.js's runQueue() whenever it's actually the player's turn —
// fills every action slot (icon art in the circle, disabled state, detail
// card) and hands the action row keyboard focus. `slots` is keyed by
// data-action: { mainhand: {image, detail}, offhand: {image, detail},
// magic: {disabled}, item: {image, disabled, detail}, flee: {image} }. A
// slot with no image renders a blank circle; a disabled slot is skipped when
// toggling. `detail` (optional) fills the floating card shown while focused.
export function showBattleActions(slots) {
  battleUiState.mode = 'action';
  battleUiState.actionIndex = 0; // Main Hand — never disabled (unarmed still works)
  actionEls().forEach((el) => {
    const cfg = slots[el.dataset.action] || {};
    el.classList.toggle('disabled', !!cfg.disabled);
    const img = el.querySelector('.battle-action-img');
    if (cfg.image) {
      img.src = cfg.image;
      img.classList.remove('hidden');
      // Enchanted weapons glow here exactly as in the inventory (2026-10-10).
      applyItemGlow(img, cfg);
    } else {
      applyItemGlow(img, null);
      img.classList.add('hidden');
      img.removeAttribute('src');
    }
    populateActionDetail(el, cfg.detail);
  });
  // Should never start on a disabled slot (Main Hand is always enabled), but
  // guard anyway so focus can't land on a blank circle.
  if (actionEls()[battleUiState.actionIndex]?.classList.contains('disabled')) cycleAction(1);
  refreshActionFocus();
}

// A weapon slot was chosen — hand focus to the enemy row. Reads its own
// alive list off battleUiState.enemies (not an argument) so it can't go
// stale relative to what's actually rendered. Returns false if there's no
// one to target (callers must then re-show the action menu themselves —
// same "no action left without a live keyboard handler" rule as
// showPlayerActions in main.js).
export function startTargeting() {
  if (!aliveSlots().length) return false;
  battleUiState.mode = 'target';
  battleUiState.targetIndex = 0;
  refreshTargetFocus();
  refreshActionFocus(); // clears the action row's highlight while targeting
  return true;
}

// Left/Right skip disabled action slots (an empty Off Hand, Use with no
// potions) so keyboard focus can never land on one; Flee is never disabled,
// so this can't spin forever.
function cycleAction(dir) {
  const els = actionEls();
  let i = battleUiState.actionIndex;
  for (let n = 0; n < els.length; n += 1) {
    i = (i + dir + els.length) % els.length;
    if (!els[i].classList.contains('disabled')) break;
  }
  battleUiState.actionIndex = i;
  refreshActionFocus();
}

export function battleKey(key) {
  if (!battleUiState.open) return;
  const h = battleUiState.handlers;

  if (battleUiState.mode === 'target') {
    const alive = aliveSlots();
    // Tell main.js the intent that put us into targeting is off (2026-09-20) —
    // without this, a pendingAttackSlot/pendingUseItem survives the cancel and
    // hijacks the next attack (or the next FIGHT). See startBattle's note.
    if (key === 'Escape') { h?.onCancelTarget?.(); battleUiState.mode = 'action'; refreshTargetFocus(); refreshActionFocus(); return; }
    if (key === 'ArrowLeft') { battleUiState.targetIndex = (battleUiState.targetIndex - 1 + alive.length) % alive.length; refreshTargetFocus(); return; }
    if (key === 'ArrowRight') { battleUiState.targetIndex = (battleUiState.targetIndex + 1) % alive.length; refreshTargetFocus(); return; }
    if (key === ' ' || key === 'Enter') {
      const target = alive[battleUiState.targetIndex]?.enemy;
      if (!target) return;
      battleUiState.mode = 'idle';
      refreshTargetFocus();
      h?.onConfirmTarget?.(target);
    }
    return;
  }

  if (battleUiState.mode !== 'action') return; // an enemy turn is resolving — nothing to do yet
  if (key === 'ArrowLeft') { cycleAction(-1); return; }
  if (key === 'ArrowRight') { cycleAction(1); return; }
  if (key === ' ' || key === 'Enter') {
    const el = actionEls()[battleUiState.actionIndex];
    if (!el || el.classList.contains('disabled')) return;
    battleUiState.mode = 'idle';
    refreshActionFocus();
    h?.onAction?.(el.dataset.action);
  }
}

// Mouse support for the action row + enemy targeting, mirroring how the
// dialog responses and item tiles work (click, or hover to move keyboard
// focus without selecting). Action slots are static HTML so this only
// needs to run once; enemy slots are rebuilt every renderBattleEnemies()
// call, so their clicks are handled via delegation on the container instead.
export function initBattle() {
  actionEls().forEach((el, i) => {
    el.addEventListener('click', () => {
      if (battleUiState.mode !== 'action' || el.classList.contains('disabled')) return;
      battleUiState.actionIndex = i;
      battleKey(' ');
    });
    el.addEventListener('mouseenter', () => {
      if (battleUiState.mode !== 'action' || el.classList.contains('disabled')) return;
      battleUiState.actionIndex = i;
      refreshActionFocus();
    });
  });
  $('battle-enemies').addEventListener('click', (e) => {
    if (battleUiState.mode !== 'target') return;
    const slotEl = e.target.closest('.enemy-slot');
    const idx = slotEl ? aliveSlots().findIndex((s) => s.el === slotEl) : -1;
    if (idx === -1) return;
    battleUiState.targetIndex = idx;
    battleKey(' ');
  });
}

// ---- Game Over ----
// Shown when the player's health hits 0 in battle (main.js's endBattle()).
// The only way out is Try Again — no Escape/backdrop-click dismissal, since
// there's nothing to "cancel" back to.

let gameOverHandlers = null;

export function isGameOverOpen() {
  return !$('game-over').classList.contains('hidden');
}

// Fade the screen to black over 2s, then run `onDone` (2026-07-31, Danny). Used
// on death before the Game Over screen fades in. Removing `.hidden` shows the
// overlay at opacity 0; a forced reflow then `.show` runs the CSS transition
// from 0 -> 1.
export function startDeathFade(onDone) {
  const fade = $('death-fade');
  fade.classList.remove('hidden', 'show');
  void fade.offsetWidth; // reflow so the opacity transition starts from 0
  fade.classList.add('show');
  setTimeout(() => { if (onDone) onDone(); }, 2000);
}

export function showGameOver() {
  const go = $('game-over');
  go.classList.remove('hidden');
  replayClass(go, 'go-fade-in'); // fade the death screen in over the black
}

export function hideGameOver() {
  $('game-over').classList.add('hidden');
  // Clear the fade-to-black so the reloaded scene isn't left blacked out.
  const fade = $('death-fade');
  fade.classList.add('hidden');
  fade.classList.remove('show');
}

export function initGameOver(handlers) {
  gameOverHandlers = handlers;
  $('btn-try-again').addEventListener('click', () => gameOverHandlers?.onRestart?.());
}

// ---- Victory screen (2026-07-21) ----
// Presentation only: main.js computes the reward list (with display name/image
// per entry) and passes onReward to actually grant each one. The rewards are
// revealed AND granted one at a time on a timer, each row dropping in with the
// same motion as the dialog receive-reveal; addGold/addItem inside onReward
// play their own SFX. Once the last lands, the window auto-closes after a beat
// and calls onClose (which runs the battle's own onEnd). Space/Enter/Escape
// skips: grant everything remaining at once and close.
const victoryState = { open: false, rewards: [], els: [], idx: 0, onReward: null, onClose: null, timer: null };
const VICTORY_REVEAL_MS = 900; // was 1500 (2026-11-21, Danny: spoils faster)
const VICTORY_CLOSE_MS = 1600;

export function isVictoryOpen() { return victoryState.open; }

export function showVictory({ rewards, onReward, onClose, background }) {
  clearTimeout(victoryState.timer);
  victoryState.open = true;
  // Show the spoils over the battle's backdrop image (a light scrim keeps the
  // text readable) instead of a black screen (2026-07-28). Cleared in closeVictory.
  const vEl = $('victory');
  if (background) {
    vEl.style.background = `linear-gradient(rgba(0,0,0,0.4), rgba(0,0,0,0.4)), url("${background}") center / cover no-repeat`;
  } else {
    vEl.style.background = '';
  }
  victoryState.rewards = rewards || [];
  victoryState.els = [];
  victoryState.idx = 0;
  victoryState.onReward = onReward || null;
  victoryState.onClose = onClose || null;

  const list = $('victory-rewards');
  list.innerHTML = '';
  victoryState.rewards.forEach((r) => {
    const li = document.createElement('li');
    li.className = 'victory-reward pending';
    const frame = document.createElement('div');
    frame.className = 'victory-reward-frame';
    if (r.kind === 'gold') {
      const coin = document.createElement('div');
      coin.className = 'coin victory-coin';
      frame.appendChild(coin);
    } else {
      const img = document.createElement('img');
      img.src = r.image || '';
      img.alt = r.name || '';
      applyGlow(img, r.glow || null);
      frame.appendChild(img);
    }
    const label = document.createElement('span');
    label.className = 'victory-reward-label';
    label.textContent = r.kind === 'gold'
      ? `${r.amount} Gold`
      : (r.qty > 1 ? `${r.name} ×${r.qty}` : r.name);
    li.append(frame, label);
    list.appendChild(li);
    victoryState.els.push(li);
  });

  $('victory').classList.remove('hidden');
  victoryState.timer = setTimeout(revealNextReward, 450); // let the screen settle first
}

function revealNextReward() {
  const vs = victoryState;
  if (!vs.open) return;
  if (vs.idx >= vs.rewards.length) {
    vs.timer = setTimeout(closeVictory, VICTORY_CLOSE_MS);
    return;
  }
  const li = vs.els[vs.idx];
  li.classList.remove('pending');
  li.classList.add('revealed');
  vs.onReward?.(vs.rewards[vs.idx]); // grants it (plays the gold/item SFX)
  vs.idx += 1;
  vs.timer = setTimeout(revealNextReward, VICTORY_REVEAL_MS);
}

function closeVictory() {
  const vs = victoryState;
  if (!vs.open) return;
  clearTimeout(vs.timer);
  vs.open = false;
  const vEl = $('victory');
  vEl.classList.add('hidden');
  vEl.style.background = ''; // drop the inline battle-bg so the CSS default returns
  const cb = vs.onClose;
  vs.onClose = null;
  if (cb) cb();
}

export function victoryKey(key) {
  if (!victoryState.open) return;
  if (key !== ' ' && key !== 'Enter' && key !== 'Escape') return;
  clearTimeout(victoryState.timer);
  while (victoryState.idx < victoryState.rewards.length) {
    const li = victoryState.els[victoryState.idx];
    li.classList.remove('pending');
    li.classList.add('revealed');
    victoryState.onReward?.(victoryState.rewards[victoryState.idx]);
    victoryState.idx += 1;
  }
  closeVictory();
}
