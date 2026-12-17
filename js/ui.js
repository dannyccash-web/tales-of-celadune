// Layer 4: fixed UI — HUD, interaction hint, placeholder dialog, toasts.
// Also handles scaling the 1920x1080 stage to fit the browser window.

import { effectLinesFor } from './data/items.js';
import { $, el, replay, applyGlow, applyItemGlow, itemImg, fxLine } from './dom.js';
import { inventoryKey, openInventory, closeInventory } from './inventory.js';
import { menuKey, openMenu, closeMenu } from './menu.js';
import { isShopOpen, shopKey, closeShop } from './shop.js';
export { updateItemsPanel, initInventory } from './inventory.js';
export { initMenu, setVolumeSlider } from './menu.js';
export { openShop, closeShop } from './shop.js';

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

// Flash + glow the health fill. Call this alongside updateHud() whenever the
// player takes damage.
export function flashHealthDamage() { replay($('health-fill'), 'flash-damage'); }

// ---- Dialogue (one window along the bottom since 2026-12-17, Danny) ----
// Portrait on the left, name and line in the middle, replies on the right.

const dialogState = { open: false, selected: 0, npc: null, onClose: null, typing: false, pages: [''], page: 0, pageResponses: [], paging: false };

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
// A long line is split into pages that fit the window; the player reads a page,
// picks "Continue" to advance, and the real response options only appear on the
// final page. Pages are filled a sentence at a time, measured in the real
// element, so a page is never taller than the space for it. A single sentence
// that doesn't fit on its own breaks at a comma or dash if there is one.
const LINE_BOTTOM = 322; // the line may run down to here inside the 350px window
function fits(text) {
  const line = $('dialog-line');
  line.textContent = text.trim();
  return line.offsetTop + line.offsetHeight <= LINE_BOTTOM;
}
function paginate(text) {
  if (!text) return [''];
  // Sentence = body + terminator(s) + any closing quotes/brackets + trailing
  // space; the final `[^.!?]+` alt catches an un-terminated tail. Lossless.
  const sentences = text.match(/[^.!?]*[.!?]+[”’"')\]]*\s*|[^.!?]+/g) || [text];
  const pages = [];
  let cur = '';
  for (const s of sentences) {
    if (fits(cur + s)) { cur += s; continue; }
    if (cur) pages.push(cur);
    cur = s;
    while (!fits(cur)) {
      const words = cur.split(/(?<=\s)/);
      let n = words.length - 1;
      while (n > 1 && !fits(words.slice(0, n).join(''))) n -= 1;
      for (let i = n; i > n / 2; i--) if (/[,;:\u2014\u2026]\s*$/.test(words[i - 1])) { n = i; break; }
      pages.push(words.slice(0, n).join(''));
      cur = words.slice(n).join('');
    }
  }
  if (cur.trim()) pages.push(cur);
  return pages.map((p) => p.trim());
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
  // No options at all (a demon royal's "you're not leaving" line): the whole
  // reply column is hidden.
  $('dialog-replies').classList.toggle('empty', !shown?.length);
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

  // Shown first: the line is split into pages by measuring it in place.
  $('dialog').classList.remove('hidden');
  $('dialog-name').textContent = npc.name;
  $('dialog-role').textContent = npc.role || '';

  // What stands on the left: a portrait; for an unoccupied building
  // (npc.isPlace, e.g. "Your House") the things in the room; for a text-only
  // window (npc.noPortrait: headstones, locked gates) nothing at all.
  const bare = !!npc.noPortrait;
  const isPlace = !bare && !!npc.isPlace;
  $('dialog-window').classList.toggle('no-portrait', bare);
  $('portrait-frame').classList.toggle('hidden', bare || isPlace);
  $('dialog-contents').classList.toggle('hidden', !isPlace);
  if (isPlace) renderContents(npc.contents);
  else if (!bare) {
    $('dialog-portrait').src = npc.portrait;
    replay($('dialog-portrait'), 'portrait-enter'); // slides in from the left
  }

  beginPagedLine(npc.dialog.line, npc.dialog.responses);

  // Optional scene backdrop behind the dialog (e.g. the Bramblekin camp) —
  // cleared in closeDialog. Falsy npc.background = the usual dimmed world.
  setSceneBackdrop(npc.background);
}

// What's left in a room: [{ name, image }], redrawn whenever something is taken.
function renderContents(items) {
  const root = $('dialog-contents');
  root.innerHTML = '';
  root.appendChild(el('div', 'menu-cap', 'Contents'));
  if (!items?.length) { root.appendChild(el('p', 'menu-empty', 'Nothing here.')); return; }
  const row = el('div', 'contents-row');
  items.forEach((item) => {
    const cell = el('div', 'contents-item');
    const tile = el('div', 'inv-tile');
    tile.appendChild(itemImg(item));
    cell.append(tile, el('div', null, item.name));
    row.appendChild(cell);
  });
  root.appendChild(row);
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
  // The gold arrow slides to the middle of the selected reply (replies can
  // wrap onto two lines). Both live in #dialog-replies.
  const cur = nodes[dialogState.selected];
  if (cur) $('dialog-arrow').style.top = `${cur.offsetTop + cur.offsetHeight / 2 - 14}px`;
}

export function dialogKey(key) {
  if (!dialogState.open) return;
  if (isShopOpen()) { shopKey(key); return; } // the shop sits over the dialogue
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
  if (contents) renderContents(contents);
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
  clearTimeout(transferTimer);
  $('dialog-item').classList.add('hidden');
  closeShop();
  setSceneBackdrop(null);
  if (dialogState.onClose) dialogState.onClose();
}

// Item-transfer pop-out above the dialogue window: RECEIVED (drops in, with
// what the item does) and GAVE (rises out of the window). Purely the visual
// beat; the caller has already changed the inventory. It clears itself even if
// the dialogue stays open (2026-07-17, Danny).
let transferTimer = null;
function showItemTransfer(def, gave) {
  const card = $('dialog-item');
  card.innerHTML = '';
  const tile = el('div', 'inv-tile');
  tile.appendChild(itemImg(def));
  const text = el('div');
  text.append(el('div', 'menu-cap', gave ? 'Gave' : 'Received'), el('div', 'dialog-item-name', def.name));
  if (!gave) effectLinesFor(def).forEach((fx) => text.appendChild(fxLine(fx)));
  card.append(tile, text);
  card.classList.remove('hidden', 'item-received', 'item-gave');
  replay(card, gave ? 'item-gave' : 'item-received');
  clearTimeout(transferTimer);
  transferTimer = setTimeout(() => card.classList.add('hidden'), gave ? 3000 : 5000);
}
export const showReceivedItem = (def) => showItemTransfer(def, false);
export const showGaveItem = (def) => showItemTransfer(def, true);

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

// ---- Menu / Inventory panels ----
// Only one is ever open at a time. What's inside them, and their keys, live in
// menu.js and inventory.js.
let panel = null; // 'menu' | 'inventory' | null

export function isAnyPanelOpen() { return !!panel; }

export function closeAllPanels() {
  if (!panel) return;
  $(panel).classList.add('hidden');
  if (panel === 'menu') closeMenu(); else closeInventory();
  panel = null;
}

// I / M: open, close, or switch straight from one to the other.
function togglePanel(name) {
  const same = panel === name;
  closeAllPanels();
  if (same) return;
  panel = name;
  $(name).classList.remove('hidden'); // before drawing: both measure themselves
  if (name === 'menu') openMenu(); else openInventory();
}
export const toggleMenu = () => togglePanel('menu');
export const toggleInventory = () => togglePanel('inventory');

export function panelKey(key) {
  if (panel && (panel === 'menu' ? menuKey : inventoryKey)(key)) closeAllPanels();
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
// The top-right buttons, and clicking the dark backdrop to close a panel
// (there's no close button: everything is playable without a mouse).
export function initPanels() {
  $('btn-menu').addEventListener('click', toggleMenu);
  $('btn-inventory').addEventListener('click', toggleInventory);
  ['menu', 'inventory'].forEach((name) => {
    $(name).addEventListener('click', (e) => { if (e.target === $(name)) closeAllPanels(); });
  });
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
  replay($('battle-status'), 'banner-enter'); // drop the status banner in, like a toast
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
  // A royal (the Emberhold's demon family, 2026-11-20) stands in the middle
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
// The hit / lunge class comes off again when its animation ends (2026-11-20):
// left on, its finished animation kept overriding a status glow's pulse on the
// same portrait, so a poisoned foe never visibly glowed.
function replayOnce(el, cls) {
  if (!el) return;
  replay(el, cls);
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
export function shakeScreen() { replay($('battle'), 'screen-shake'); }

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
  replay(go, 'go-fade-in'); // fade the death screen in over the black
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
