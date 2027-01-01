// Tales of Celadune — entry point.
// Loads assets, builds the world for the current scene, runs the game loop.

import sceneD1 from './data/d1.js';
import sceneD1B from './data/d1b.js';
import sceneD2 from './data/d2.js';
import sceneD3 from './data/d3.js';
import sceneD4 from './data/d4.js';
import sceneD4B from './data/d4b.js';
import sceneC4 from './data/c4.js';
import sceneC1 from './data/c1.js';
import sceneC1B from './data/c1b.js';
import sceneC1C from './data/c1c.js';
import sceneC1D from './data/c1d.js';
import sceneC2 from './data/c2.js';
import sceneC3 from './data/c3.js';
import sceneC3B from './data/c3b.js';
import sceneC3C from './data/c3c.js';
import sceneC3D from './data/c3d.js';
import sceneB4 from './data/b4.js';
import sceneB4B from './data/b4b.js';
import sceneB4C from './data/b4c.js';
import sceneB4D from './data/b4d.js';
import sceneB4E from './data/b4e.js';
import sceneB4F from './data/b4f.js';
import sceneB3 from './data/b3.js';
import sceneB2 from './data/b2.js';
import sceneB1 from './data/b1.js';
import sceneB1B from './data/b1b.js';
import sceneB1C from './data/b1c.js';
import sceneB1D from './data/b1d.js';
import sceneB1E from './data/b1e.js';
import sceneB2B from './data/b2b.js';
import sceneB2C from './data/b2c.js';
import sceneB2D from './data/b2d.js';
import { World } from './world.js';
import * as ui from './ui.js';
import * as audio from './audio.js';
import ITEMS, { effectLinesFor, SLOT_LABEL, isEnchantable, ENCHANTS } from './data/items.js';
import QUESTS from './data/quests.js';
import MAP from './data/map.js';
import ENEMIES from './data/enemies.js';
import { byKind } from './itemgrid.js';
import * as battle from './battle.js';

// Attack/Defense/Speed start at 1/1/1 (Danny's spec) — real combat stats.
// Speed drives battle.js's turn order + the player's initiative chance
// (Speed 1 -> 50% to act first, 2 -> 75%, 3 -> 100%). Luck was REMOVED from
// the game on 2026-11-17 (Danny: it wasn't doing much); fishing keeps the odds
// a starting player had, loot and chest gold have no bonus any more.
// Level/XP removed 2026-07-22 (Danny) — the game has no experience/leveling
// loop; progression is gear-driven (weapons/armor + vitality potions).
const stats = {
  health: 5, healthMax: 5, magic: 0, magicMax: 5, gold: 0,
  attack: 1, defense: 1, speed: 1,
};
// The canonical fresh-start stats, used to reset on New Game (2026-07-22).
const NEW_GAME_STATS = { ...stats };
const state = { started: false };

// Inventory *state* — what the player actually has, [{id, qty}], referencing
// js/data/items.js (the game-wide catalog) by id. Kept here alongside stats
// rather than in world/ui, which stay presentation-only.
const inventory = [];

// The magic bar's one-time reveal (2026-09-10, Ysra's Staff — see addItem()
// below). Starts false; flips true forever the moment the player owns their
// first magic-cost item, persisted across saves from then on. MUST live at
// module scope (not inside boot()) since addItem() — a module-level function
// — reads it; a `let` inside boot() would be out of scope here (2026-09-11
// fix: it was accidentally declared inside boot() alongside the other
// per-run flags, which threw "magicRevealed is not defined" on EVERY single
// addItem() call, game-wide — not just in "Your House," where Danny first
// noticed it as an infinite-item duplication bug: addItem's inventory
// mutation ran fine, but the ReferenceError right after it aborted
// everything downstream, including the caller code that refreshes a
// dialog's response list — so a "Take X" option never actually went away).
let magicRevealed = false;

// Equip *state* (2026-07-08) — one item id per slot, or null. Equipping
// never removes the item from `inventory`; it's just a separate pointer, so
// the item still shows up (with an "Equipped" marker) in its own category
// tab's grid (Equipment or Weapons — see items.js's categoryFor(), 2026-07-09).
// Only items whose catalog entry has a matching `slot` can go in a given
// slot — see js/data/items.js's schema comment.
// 'item' (2026-07-10) is the battle Use slot — an Items-category consumable
// equipped from the Items tab, consumed from the battle UI's Use diamond.
// 'spell' (2026-11-05): the spell the battle Magic slot casts (Magic tab).
const equipment = { head: null, clothing: null, feet: null, hands: null, mainhand: null, offhand: null, item: null, spell: null };

function refreshItemsUi() {
  ui.updateItemsPanel(inventory, ITEMS, equipment);
}

// Saving is MANUAL since 2026-11-19 (Danny): the top-right S diamond (or the
// S key) opens "Save game?" and only a Yes writes the save. The ~60
// requestAutosave() calls sprinkled through the mutators are kept as harmless
// no-ops (autosaveHook stays null) so a future autosave option has its hooks.
let autosaveHook = null;
function requestAutosave() { if (autosaveHook) autosaveHook(); }

// Death outside a fight (2026-09-20). checkBattleEnd() only runs from
// runQueue/playerFlee, and damagePlayer never checked for death itself — so an
// out-of-battle damage source (today: a dialog's `{ damage: n }` effect, e.g.
// Old Gaffer's bite) could take the player to 0 HP with no Game Over at all.
// They just kept walking on an empty bar until the next fight fired an instant
// defeat. boot() installs the real handler; mid-battle deaths still go through
// endBattle('defeat') and this hook stands down for them.
let deathHook = null;

// `silent` skips the bag SFX — used by vendor trades, which play the coin
// exchange sound (via addGold/spendGold) instead so the transaction reads as
// money changing hands, not an item being rummaged out of a bag.
function addItem(id, qty = 1, silent = false) {
  const existing = inventory.find((it) => it.id === id);
  if (existing) existing.qty += qty; else inventory.push({ id, qty });
  refreshItemsUi();
  if (!silent) audio.sfx(audio.SFX.item);
  // First-ever magical item (2026-09-10, Ysra's Staff): the HUD's magic bar
  // starts hidden — no magicCost item existed until now — and reveals for
  // good the moment the player owns one, persisted via magicRevealed so it
  // doesn't hide again on a later save/load. See main.js's boot/saveGame/
  // loadGame/resetToNewGame and ui.setMagicBarVisible.
  if (!magicRevealed && ITEMS[id]?.magicCost > 0) {
    magicRevealed = true;
    ui.setMagicBarVisible(true);
  }
  requestAutosave();
}

function removeItem(id, qty = 1, silent = false) {
  const existing = inventory.find((it) => it.id === id);
  if (!existing) return;
  existing.qty -= qty;
  if (existing.qty <= 0) {
    inventory.splice(inventory.indexOf(existing), 1);
    // An item that's fully gone can't stay equipped (e.g. drinking the last
    // equipped Health Potion) — clear any slot still pointing at it.
    Object.keys(equipment).forEach((slot) => {
      if (equipment[slot] === id) equipment[slot] = null;
    });
  }
  refreshItemsUi();
  if (!silent) audio.sfx(audio.SFX.item);
  requestAutosave();
}

// equipItem/unequipItem are the only two ways `equipment` changes — mirrors
// the addItem/removeItem/addGold/damagePlayer pattern of centralizing a
// piece of state's mutation + its UI refresh + its SFX in one place.
// refreshItemsUi() alone is enough to update the display (2026-07-09,
// dropped the separate ui.updateEquipmentPanel call now that Equipment/
// Weapons no longer have standalone slot boxes — equip state shows via the
// checkmark badge on the item's own tile, which updateItemsPanel already
// re-renders from `equipment`).
function equipItem(id) {
  const def = ITEMS[id];
  if (!def?.slot) return;
  equipment[def.slot] = id;
  refreshItemsUi();
  audio.sfx(audio.SFX.item);
  // The demon-royal weapons (2026-12-02): the frame loop drains 1 HP every 5s.
  if (def.bloodDrain) {
    const the = /’s /.test(def.name) ? def.name : `The ${def.name}`; // "Morvessa’s Diadem", not "The Morvessa’s Diadem"
    ui.toast(def.wornLine ? def.wornLine : def.slot === 'head'
      ? `${the} tightens cold around your brow. Every moment you wear it, it takes a little more.`
      : `${the} burns in your grip. Every moment you hold it, it takes a little more.`);
  }
  requestAutosave();
}

function unequipItem(slot) {
  if (!equipment[slot]) return;
  equipment[slot] = null;
  refreshItemsUi();
  audio.sfx(audio.SFX.item);
  requestAutosave();
}

// Effective Attack/Defense = base stat + every equipped item's bonus (most
// items grant +0 today — no armor with real bonuses exists yet, but the
// math is here so future gear just needs attackBonus/defenseBonus fields).
// weaponDamage(slot) is what a successful player attack with that weapon
// slot deals: the equipped weapon's damage (flat or {min,max} — rolled by
// the caller via battle.rollDamage), or 1 (unarmed) for a bare main hand.
// An empty off hand can't attack at all — its action slot is disabled in
// the battle UI (see showPlayerActions), so the unarmed fallback here only
// ever applies to mainhand in practice.
function equipmentBonus(field) {
  return Object.values(equipment).reduce((sum, id) => {
    if (!id) return sum;
    return sum + (ITEMS[id]?.[field] || 0);
  }, 0);
}
// Attack/Defense scores are base stat + equipped gear only.
function effectiveAttack() { return stats.attack + equipmentBonus('attackBonus'); }
function effectiveDefense() { return stats.defense + equipmentBonus('defenseBonus'); }
// Speed including gear (leather boots' speedBonus, 2026-07-26). Capped at 3
// (the movement/initiative curves top out there). Drives BOTH overworld
// movement (moveMultForSpeed) and battle initiative (playerInitiativeChance).
function effectiveSpeed() { return Math.min(3, stats.speed + equipmentBonus('speedBonus')); }

// Speed drives two things (Danny, 2026-07-20):
//  1) Overworld movement — a multiplier on PLAYER_SPEED: 1 -> ×1.0, 2 -> ×1.25,
//     3 -> ×1.5. Speed 3 is the cap, so higher values still give ×1.5, and it's
//     floored at ×1.0 for speed <= 1.
//  2) Battle initiative (D&D-style "advantage") — the chance the player's whole
//     block acts before the enemies. Rolled ONCE at the start of a fight (not
//     per round): speed 1 -> 50%, 2 -> 75%, 3 -> 100%. chance = 0.25 + 0.25*speed,
//     clamped to [0,1].
function moveMultForSpeed(speed) {
  const s = Math.max(1, Math.min(3, speed));
  return 1 + 0.25 * (s - 1);
}
function playerInitiativeChance(speed = effectiveSpeed()) {
  // Speed 1 -> 50%, 2 -> 75%, 3 -> 100% (2026-07-22, Danny — the player used to
  // always act last at Speed 1, which was punishing with only 5 HP).
  return Math.max(0, Math.min(1, 0.25 + 0.25 * speed));
}
function weaponDamage(slot = 'mainhand', targetId = null) {
  const item = equipment[slot] && ITEMS[equipment[slot]];
  const dmg = item?.damage ?? 1;
  // A flat bonus applied to both ends of the {min,max} range against specific
  // enemies (2026-09-12, Mara's cutlass vs. the sea creatures that trapped
  // her aboard the Maiden's Grace) - see items.js's bonusDamageVs and
  // buildMaraHollowmastDialog. No-ops for the unarmed flat-number fallback
  // (no `item`, so no bonusDamageVs to check).
  // `tags` (2026-11-12, the Mireman King's Trident): match on an enemy catalog
  // flag instead of a list of ids, e.g. tags: ['fire'] hits any enemy with
  // `fire: true` in enemies.js. Either list can be empty.
  const bv = item?.bonusDamageVs;
  if (bv && targetId && ((bv.ids || []).includes(targetId) || (bv.tags || []).some((t) => ENEMIES[targetId]?.[t]))) {
    return { min: dmg.min + item.bonusDamageVs.amount, max: dmg.max + item.bonusDamageVs.amount };
  }
  return dmg;
}

// Centralized gold/health mutators (mirroring addItem/removeItem) so every
// gold change or point of damage plays its sound from one place, regardless
// of source — collectibles today, shops/battle later.
function addGold(amount) {
  stats.gold += amount;
  ui.updateHud(stats);
  audio.sfx(audio.SFX.gold);
  requestAutosave();
}

// Spend gold (e.g. the Bramblekin toll) — clamped at 0, same HUD + coin SFX
// as addGold so a payment is felt the same way a pickup is.
function spendGold(amount) {
  stats.gold = Math.max(0, stats.gold - amount);
  ui.updateHud(stats);
  audio.sfx(audio.SFX.gold);
  requestAutosave();
}

// Total `damageReduction` across everything equipped (2026-09-19 — the Small
// Shield is the first and only source). Kept as a sum so a second piece of
// protective gear just works.
function equipmentDamageReduction() {
  return Object.values(equipment)
    .filter(Boolean)
    .reduce((n, id) => n + (ITEMS[id]?.damageReduction || 0), 0);
}

// The ONE place the player loses health, so gear that soaks damage belongs
// here: Danny's spec is "reduces ANY damage the player receives", so this
// applies to every source, not just enemy swings. Returns what actually landed
// after the soak so callers can say so — resolveEnemyTurn uses it to report a
// fully-absorbed hit as a hit, rather than "−0 damage taken".
// ⚠️ BALANCE: at this tier a flat −2 is a lot. Most D/C-row enemies roll 1-4,
// so a Small Shield negates roughly half of all incoming damage and zeroes a
// highwayman's 2-3 outright. That is exactly what was asked for; if it plays
// too strong, the floor below is the knob (Math.max(1, ...) makes every hit
// sting for at least 1).
// `fire: true` = fire damage: each piece of gear with `fireReduction` (the
// Coldforge set, 2026-11-19) takes that much more off.
function damagePlayer(amount, { fire = false } = {}) {
  const soak = equipmentDamageReduction() + (fire ? equipmentBonus('fireReduction') : 0);
  const dealt = Math.max(0, amount - soak);
  stats.health = Math.max(0, stats.health - dealt);
  ui.updateHud(stats);
  if (dealt > 0) ui.flashHealthDamage();
  audio.sfx(audio.SFX.hurt);
  requestAutosave(); // no-ops mid-battle (the hook guards on that)
  if (stats.health <= 0 && deathHook) deathHook();
  return dealt;
}

// Restore health, clamped to healthMax. Returns how much was ACTUALLY restored
// (0 if already full) so callers can tailor their message. Mirrors damagePlayer
// as the centralized health-up mutator (well drink, and future heal sources).
function healPlayer(amount) {
  const before = stats.health;
  stats.health = Math.min(stats.healthMax, stats.health + amount);
  ui.updateHud(stats);
  requestAutosave(); // no-ops mid-battle (the hook guards on that)
  return stats.health - before;
}

// Quest *state* — which quests the player has been given and their status,
// [{id, status}] (status: 'active' | 'completed' | 'failed'), referencing
// js/data/quests.js (the catalog) by id. Started only via startQuest() so a
// quest is never added twice.
const quests = [];

function startQuest(id) {
  if (quests.find((q) => q.id === id)) return; // already have it — no duplicates
  const def = QUESTS[id];
  if (!def) return;
  quests.push({ id, status: 'active' });
  ui.showQuestAdded(def.name);
  audio.sfx(audio.SFX.questAdded);
  requestAutosave(); // no-op: saving is manual (2026-11-20)
}

// The one way a quest resolves to 'completed' (2026-07-10, first real user:
// Brenna's barn_rat turn-in) — mirrors startQuest: state change + panel
// refresh + the top-center banner, all in one place.
function completeQuest(id) {
  const q = quests.find((entry) => entry.id === id);
  if (!q || q.status !== 'active') return;
  q.status = 'completed';
  ui.showQuestCompleted(QUESTS[id]?.name || id);
  audio.sfx(audio.SFX.questComplete);
  requestAutosave();
}

// The other terminal state a quest can resolve to (2026-09-10, first real
// user: Lily's gull, told to give up hope) — mirrors completeQuest exactly,
// but with the `denied` sound instead of the triumphant quest-complete jingle
// (no "won" fanfare for an outcome the player just chose to accept as a loss).
function failQuest(id) {
  const q = quests.find((entry) => entry.id === id);
  if (!q || q.status !== 'active') return;
  q.status = 'failed';
  ui.showQuestFailed(QUESTS[id]?.name || id);
  audio.sfx(audio.SFX.denied);
  requestAutosave();
}

function questStatus(id) {
  return quests.find((q) => q.id === id)?.status || 'none';
}

// An NPC's dialog can vary by quest status (e.g. Mirelle offers the crate
// once, then asks about its status on later visits instead of handing over
// a second one) via an optional dialogByQuestStatus map on the NPC — see
// js/data/d3.js. Falls back to the NPC's plain `dialog` if no variant
// matches the current status (including 'none', before the quest exists).
// `isQuestReady(questId)` (2026-07-10, optional) reports whether an active
// quest's world condition is met (e.g. the barn rat being dead — see
// QUEST_READY in boot()); when it is, an optional `readyToComplete`
// pseudo-status variant takes precedence over the plain 'active' one, so
// the turn-in conversation (thanks + reward + completeQuest effect) can
// live in scene data like every other variant.
function resolveNpcDialog(npc, isQuestReady) {
  if (!npc.dialogByQuestStatus) return npc.dialog;
  for (const [questId, variants] of Object.entries(npc.dialogByQuestStatus)) {
    const status = questStatus(questId);
    if (status === 'active' && variants.readyToComplete && isQuestReady?.(questId)) {
      return variants.readyToComplete;
    }
    const variant = variants[status];
    if (variant) return variant;
  }
  return npc.dialog;
}

const input = { up: false, down: false, left: false, right: false };

const KEYMAP = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
};

function loadImages(sources, onProgress) {
  let loaded = 0;
  const total = sources.length;
  // A single dropped request used to stop the whole game at the loading
  // screen (2026-11-06, Danny hit it on a file that was fine on the server).
  // Retry each image up to 3 more times, with a cache-busting query and a
  // growing pause, before giving up. The map stays keyed by the plain src.
  const RETRIES = 3;
  return Promise.all(sources.map((src) => new Promise((resolve, reject) => {
    const attempt = (n) => {
      const img = new Image();
      img.onload = () => { loaded += 1; onProgress?.(loaded, total); resolve([src, img]); };
      img.onerror = () => {
        if (n >= RETRIES) { reject(new Error(`Failed to load ${src}`)); return; }
        setTimeout(() => attempt(n + 1), 400 * (n + 1));
      };
      img.src = n === 0 ? src : `${src}${src.includes('?') ? '&' : '?'}retry=${n}`;
    };
    attempt(0);
  }))).then(Object.fromEntries);
}

// Every scene in the game, keyed by the ids that exits point at. Adding a
// scene = write its data file, import it, and register it here — the
// transition system below handles everything else.
// Scenes that exist but aren't finished yet (2026-10-20, Danny): walking into
// one gets the usual "isn't ready yet" toast, and they never appear in fast
// travel. Remove an id from this set to open that scene up.
const LOCKED_SCENES = new Set([]); // B4 opened 2026-11-04, B3 2026-11-05, B2 2026-11-08, B1 2026-11-13 (Danny). Add an id to lock a scene again.
const SCENES = { D1: sceneD1, D1B: sceneD1B, D2: sceneD2, D3: sceneD3, D4: sceneD4, D4B: sceneD4B, C4: sceneC4, C1: sceneC1, C1B: sceneC1B, C1C: sceneC1C, C1D: sceneC1D, C2: sceneC2, C3: sceneC3, C3B: sceneC3B, C3C: sceneC3C, C3D: sceneC3D, B4: sceneB4, B4B: sceneB4B, B4C: sceneB4C, B4D: sceneB4D, B4E: sceneB4E, B4F: sceneB4F, B3: sceneB3, B2: sceneB2, B1: sceneB1, B1B: sceneB1B, B1C: sceneB1C, B1D: sceneB1D, B1E: sceneB1E, B2B: sceneB2B, B2C: sceneB2C, B2D: sceneB2D };

async function boot() {
  // 3D preview (?3d): the farm has its own layout in 3D (js/data/d3_3d.js,
  // 2026-12-28): new terrain, buildings, doors and routes. Swap it into the
  // D3 scene before anything is loaded or built.
  if (new URLSearchParams(location.search).has('3d')) {
    let farm3d = null;
    try {
      farm3d = await import('./data/d3_3d.js');
      farm3d.applySceneOverrides(sceneD3);
    } catch (err) {
      console.error('[3d] could not load the 3D farm layout:', err);
    }
    try {   // Millmere too (js/data/d2_3d.js, 2026-12-30)
      const village3d = await import('./data/d2_3d.js');
      village3d.applySceneOverrides(sceneD2);
      // both maps are bigger in 3D: their roads in and out (2026-12-31)
      farm3d?.applyNeighborOverrides?.(SCENES);
      village3d.applyNeighborOverrides?.(SCENES);
    } catch (err) {
      console.error('[3d] could not load the 3D Millmere layout:', err);
    }
  }
  // Preload assets for EVERY registered scene up front — scene switches are
  // instant walk-off-the-edge transitions, so nothing may load mid-game.
  const sources = [
    'assets/images/Player_Overhead_1.png',
    // Bramblekin battle portraits — their fights start dynamically (not via a
    // scene `battles` entry), so preload them so nothing pops in mid-fight.
    'assets/images/Bramblekin.png',
    'assets/images/Bramblekin_Chief.png',
    // Per-fight/parley scene backdrops (2026-07-22) — preloaded so they don't
    // pop in when a battle/dialog overlay opens.
    'assets/images/barn_interior.jpg',
    'assets/images/forest_background.jpg',
    'assets/images/bramblekin_camp.jpg',
    'assets/images/beach_background.jpg', // cragclaw/mireman battle backdrop (2026-07-25)
    'assets/images/cave_background.jpg', // cave battle backdrop (2026-07-26)
    'assets/images/boat_background.jpg', // Maiden's Grace deck fights, C1 (2026-10-10)
    'assets/images/boat_background_2.jpg', // Maiden's Grace below-deck fights, C1C/C1D (2026-10-10)
    'assets/images/C2_Combat_Background.jpg', // every C2 fight (2026-10-10)
    'assets/images/marigold_rusk_painting.png', // shown large in the shipwreck catch-reveal
    'assets/images/metallic_ore.png', // shown large in the cave-ore catch-reveal
    'assets/images/gull.png', // Lily's gull (C1B) — shown large in its own catch-reveal
    // Treasure chests (2026-07-24): the overhead world sprite + the picture
    // shown in the open-chest window. Preloaded so neither pops in.
    'assets/images/treasure_chest_overhead.png',
    'assets/images/treasure_chest.png',
    // D1 enemy portraits (cragclaw charges via aggro, mireman via ambush — so
    // neither is in a scene `battles` list the preloader scans; add them here).
    'assets/images/cragclaw.png',
    'assets/images/mireman.png',
    'assets/images/queen_cragclaw.png',
    'assets/images/rootweaver.png', // D4 rootweaver — an ambush enemy, not in a `battles` list
    'assets/images/cave_bat.png', // D4B cave bat — an ambush enemy, not in a `battles` list
    'assets/images/necrotic_bat.png', // B1B necrotic bat/rat — ambush enemies
    'assets/images/necrotic_rat.png',
    'assets/images/maelis_graymantle.png', // Maelis's ghost in B1B speaks on approach
    'assets/images/cave_spider.png', // D4B cave spider — a roaming creature enemy (aggro, not in `battles`)
    'assets/images/mireman_king.png', // C1D Mireman King — roaming creature boss (aggro, not in `battles`)
    'assets/images/thornback_boar.png', // C2 thornback boars — roaming creature enemies (aggro, not in `battles`)
    'assets/images/highwayman_1.png', // C2's scripted ambush — started from code, in no `battles` list
    'assets/images/highwayman_2.png',
    'assets/images/orris_fenwick_1.png', // his dialog opens on approach, so preload BOTH portraits (same as Edras)
    'assets/images/orris_fenwick_2.png',
    'assets/images/Edras Holloweye.png', // D4B hermit — dialog auto-opens on approach, so preload the portrait
    'assets/images/osric_graymantle.png', // D2 graveyard ghost — appears the instant his headstone is read
    'assets/images/Corn.png', // the D3 cornfield's dialog picture
    'assets/images/kazharoth_unburnt.png', // Emberhold royals — their dialogs open on approach too
    'assets/images/sythra_embercoil.png',
    'assets/images/vargoth_ashcleaver.png',
    'assets/images/slagkin_stalker.png', // Emberhold fire creatures (not in any `battles` list)
    'assets/images/slagkin_brute.png',
    'assets/images/cinderwing.png', // Kazharoth's summons
    'assets/images/emberwisp.png',
    'assets/images/B1B_Battle_Background.jpg', // the crypt's battle backdrop (scene battleBackground)
    'assets/images/B1C_Battle_Background.jpg', // the lab's battle backdrop
    'assets/images/B1D_Battle_Background.jpg', // the Builder's Halls' battle backdrop
    'assets/images/B1E_Battle_Background.jpg', // the Soul Engine's battle backdrop
    'assets/images/gravewright.png', // B1C creature portraits
    'assets/images/kindled_husk.png',
    'assets/images/ossuary_amalgam.png',
    'assets/images/B4C_Battle_Background.jpg', // Emberhold battle backdrops (scene battleBackground)
    'assets/images/B4D_Battle_Background.jpg',
    'assets/images/B4E_Battle_Background.jpg',
    'assets/images/B4F_Battle_Background.jpg',
    'assets/images/dessa_flintmere.png', // B4B: Dessa runs up and her dialog opens on its own
    'assets/images/hagen_ironshale.png', // B4C: Hagen hurries over and his dialog opens on its own
    'assets/images/ysra_nineshells.png', // C1B's Drownweft — fought via dialogue/theft-trigger, not a `battles` list
    // Temple of Aeluna (2026-10-15): the Gloamkin are roaming creatures and
    // Morrowvane is fought from his dialogue, so none are in a `battles` list.
    'assets/images/gloamkin_moonwretch.png',
    'assets/images/gloamkin_sentinel.png',
    'assets/images/Morrowvane_the_Eclipsed.png',
    'assets/images/queen_morvessa.png', // B1E's queen: her challenge opens on approach
    'assets/images/C3B1_Battle_Background.jpg',
    'assets/images/C3B2_Battle_Background.jpg',
    'assets/images/C3B3_Battle_Background.jpg',
    ...Object.values(SCENES).flatMap((scene) => [
      scene.background,
      // Places (isPlace: true, e.g. "Your House") have no sprite — they're
      // always atHome and never rendered as a walking body — so skip them.
      ...scene.npcs.filter((n) => n.sprite).map((n) => n.sprite),
      ...scene.npcs.filter((n) => n.home).map((n) => n.home.interior),
      // Sprite-marked interactables (2026-09-10, e.g. C1B's gull) — drawn as
      // a static ground image (world.js), so preload same as any other sprite.
      ...(scene.interactables || []).filter((it) => it.sprite).map((it) => it.sprite),
      // Static scenery props (2026-09-20, e.g. C3's lakewarden raft) — plain
      // decorative images drawn by world.js, so preload like any other sprite.
      ...(scene.props || []).map((pr) => pr.sprite),
      // Pre-made floor-symbol glow image (2026-12-12, B1D's medallions).
      ...(scene.glyphGlow ? [scene.glyphGlow.image] : []),
      // Every enemy portrait a scene's battles could use — battle art
      // shouldn't pop in mid-fight.
      ...(scene.battles || []).flatMap((b) => b.enemies).map((id) => ENEMIES[id].portrait),
    ]),
  ];
  // ---- Loading screen (2026-09-11) ----
  // Drives the fixed overlay in index.html (a sibling of #stage, so it's
  // laid out correctly from first paint — see #stage's CSS comment) while
  // every scene's assets preload below. Elements are looked up defensively
  // so a missing DOM node never blocks boot() from finishing.
  const loadingScreen = document.getElementById('loading-screen');
  const loadingFill = document.getElementById('loading-bar-fill');
  const loadingStatus = document.getElementById('loading-status');
  const uniqueSources = [...new Set(sources)];
  const setLoadingProgress = (loaded, total) => {
    const pct = total ? Math.round((loaded / total) * 100) : 100;
    if (loadingFill) loadingFill.style.width = `${pct}%`;
    if (loadingStatus) loadingStatus.textContent = `Loading assets… ${loaded} / ${total}`;
  };
  setLoadingProgress(0, uniqueSources.length);
  const images = await loadImages(uniqueSources, setLoadingProgress);

  // Canvas text (NPC name labels) needs the webfont ready before first draw
  try { await document.fonts.load('22px MedievalSharp'); } catch { /* fallback font */ }
  if (loadingStatus) loadingStatus.textContent = 'Ready';

  const canvas = document.getElementById('game');
  const caveDarkEl = document.getElementById('cave-dark'); // darkening overlay for torchless dark scenes

  // One World instance PER SCENE, created on first visit and kept for the
  // whole session — so per-scene state (battle `defeated` flags, collected
  // interactables, NPC positions mid-routine) persists when the player
  // leaves and comes back. `world` is the live one; everything below
  // closes over the binding, not a specific instance.
  const worlds = {};
  let world;
  let currentSceneId = 'D3'; // tracks the active scene for autosave (2026-07-22)
  // Per-scene flags to re-apply when a World is (re)built from a loaded save —
  // collected interactables, cleared battles/ambushes, and slain camp members.
  // Set by loadGame(); consumed the first time each scene's World is created.
  let pendingWorldFlags = null;
  // Elowen's blessing is limited to ONCE PER VISIT (2026-07-31, Danny): the
  // player must leave the scene and come back for another. Reset on every scene
  // entry (enterScene, below) — NOT persisted, so it's a per-visit gate.
  // Declared up here (before enterScene's first call at boot) to avoid a TDZ.
  let elowenBlessedThisVisit = false;
  // Where to drop the player when they leave the cave/dungeon they're in — the
  // EXACT overworld spot they entered from (2026-07-26). Captured in enterCave,
  // consumed in exitCave, and persisted in the save so quitting inside a cave
  // and continuing still exits to the right place.
  let caveReturn = null;
  // Fast travel (2026-10-10). A TOWN is any scene whose data carries `travel:
  // {name, x, y}` (so far D2 Millmere and C1 Tidewrack Harbor). Setting foot in
  // one adds it here (enterScene); Menu > Map lists exactly these. Persisted
  // in the save. Declared up here, before enterScene's first call at boot, to
  // avoid a TDZ (the magicRevealed lesson, 2026-09-11).
  const visitedTowns = new Set();
  // Arlen Talwyn intercepts the player at Kingsreach's east gate only once
  // (2026-11-05). Declared up here because enterScene (first called during
  // boot) reads it. Persisted in the save flags.
  let arjunMet = false;
  // Corporal Adwin Thornwick stops the player once at West Kingsreach's south
  // gate (B1, 2026-11-15), same pattern as Arlen. Persisted.
  let adeMet = false;
  // Cairnfolk Cave (B4B, 2026-11-17). b4bBridgeFixed: Ketta has rebuilt the
  // chasm bridge (opens the world gate 'b4b_bridge'). dessaMet: Dessa has run
  // up and said hello once. Both persisted. orlaFedThisVisit: Orla's broth is
  // once per visit, reset on every scene entry.
  let b4bBridgeFixed = false;
  let dessaMet = false;
  // Hagen Ironshale (B4C, 2026-11-20) runs over to warn the player once. Persisted.
  let hagenMet = false;
  // Brigid Fallow (B2's north gate, 2026-12-02) stops the player once. Persisted.
  let brigidMet = false;
  // Sir Bastian lets the player into the keep once they hand him a royal summons (2026-12-19).
  let keepSummonsGiven = false;
  // The court (2026-12-19): the king, Namira, Dame Elspeth, Cecily, Godfrey, and Skitter's move.
  let kingIntroduced = false;     // the king has recognized the player
  let namiraApproached = false;   // Namira has walked over after the king's quest
  let namiraClueFound = false;    // the chalk circle in the princess's room
  let namiraLeft = false;         // she has gone to the Collegium (castle + shop empty)
  let elspethApproached = false;  // Elspeth has told her story; she roams the hall after
  let skitterHired = false;       // Skitter took Godfrey's job (still in Tidewrack)
  let skitterInCastle = false;    // ...and has moved into the castle basement
  // Lady Maelis Graymantle (B1, 2026-11-30) took Osric's locket and went down
  // into the mausoleum, which opens the Land of the Dead (B1B-B1E). Persisted.
  let maelisGone = false;
  let orlaFedThisVisit = false;
  // Sabine Dawnveil's blessing at the High Temple (B1, 2026-11-15) is once per
  // visit, like Elowen's. Not persisted; reset on every scene entry.
  let sorayaBlessedThisVisit = false;
  // Namira Vesper's two Ithrel (2026-11-05). nkemiStone: 'none' | 'given'
  // (she's studying it) | 'ready' (next B3 entry) | 'learned'. nkemiStaff:
  // 'none' | 'broken' (gem freed, not yet paid for) | 'learned'.
  let nkemiStone = 'none';
  let nkemiStaff = 'none';
  // ---- Crafting takes time (2026-12-02, Danny) ----
  // Anything an NPC makes for the player is measured in AREAS: the player has to
  // visit `need` other scenes before it's ready. crafts[key] = { scene, need,
  // away, ...extra }; `away` counts every scene entry other than `scene` (the
  // place the item is picked up) since the order. Persisted. A finished craft
  // stays in the table until its pickup code calls craftDone (stock unlocks,
  // like Durgan's gauntlets, never do: they just stay ready).
  //   Kenric's pastry, Perrin's stew: 1 area. Orris's enchantments, Namira's
  //   Ithrel, Sorcha's longsword, Durgan's Coldforge pieces: 3. The Infernal Glaive: 5.
  let crafts = {};
  let craftCountPaused = false; // loadGame's own enterScene isn't a trip
  // Orris's first enchantment is free; every one after costs gold (2026-12-02).
  let orrisEnchants = 0;
  // Rodrigo and the three royal weapons (reworked 2026-12-02): the player shows
  // him one at a time and lets him keep it (rodrigoWeaponsGiven). glaiveStage:
  // 'none' | 'forging' (he has all three; craft 'infernal_glaive') | 'shown'
  // (he's said it's on the rack) | 'bought'.
  let glaiveStage = 'none';
  let rodrigoWeaponsGiven = [];
  function craftStart(key, scene, need, extra = {}) { crafts[key] = { scene, need, away: 0, ...extra }; }
  function craftOrdered(key) { return !!crafts[key]; }
  function craftIsReady(key) { const c = crafts[key]; return !!c && c.away >= c.need; }
  function craftBusy(key) { return craftOrdered(key) && !craftIsReady(key); }
  function craftDone(key) { delete crafts[key]; }
  // How many more areas: "one more place", "two more places"...
  function craftLeft(key) { const c = crafts[key]; return c ? Math.max(0, c.need - c.away) : 0; }
  let fastTraveling = false; // true for the whole fade-out / swap / fade-in
  // The Menu's Map tab: every travel stop the player has visited, pinned on the
  // map, and where they are now (a cave with no spot of its own counts as the
  // place it's entered from).
  function mapPlaces() {
    const stops = Object.keys(SCENES)
      .filter((id) => SCENES[id].travel && MAP[id] && visitedTowns.has(id) && !LOCKED_SCENES.has(id))
      .map((id) => ({ id, name: SCENES[id].travel.name, ...MAP[id], here: id === currentSceneId }));
    let at = currentSceneId;
    while (at && !MAP[at]) at = SCENES[at]?.returns;
    return { stops, here: stops.some((s) => s.here) ? null : MAP[at] || null };
  }
  // ---- The Menu's Quests tab ----
  // Active quests first, then the finished ones. Each quest names its giver in
  // quests.js (npc id + scene); their name and portrait come from scene data.
  function questViews() {
    return [...quests]
      .filter((q) => QUESTS[q.id])
      .sort((a, b) => (a.status !== 'active') - (b.status !== 'active'))
      .map((q) => {
        const def = QUESTS[q.id];
        const npc = def.giver && (SCENES[def.giver.scene].npcs.find((n) => n.id === def.giver.npc) || def.giver);
        const place = def.giver && (def.giver.place || SCENES[def.giver.scene].travel?.name || SCENES[def.giver.scene].name);
        return {
          id: q.id, status: q.status, name: def.name, desc: def.description,
          giver: npc?.name ? { name: npc.name, portrait: npc.portrait, place } : null,
          progress: q.status === 'active' ? questProgress(q.id) : null,
        };
      });
  }
  // How far along a quest is, as pictures. `needs` in quests.js covers "bring me
  // these things"; anything counted some other way is worked out here.
  function questProgress(id) {
    const tally = (label, tiles) => ({ label, tiles, need: tiles.length, have: tiles.filter((t) => t.done).length });
    if (id === 'c2_thornbacks') {
      const slain = thornbacksSlain();
      return tally('Thornback boars slain', Array.from({ length: THORNBACKS_NEEDED }, (_, i) => ({ image: ENEMIES.thornback_boar.portrait, done: i < slain })));
    }
    if (id === 'b1_horse_treats') {
      const stable = Object.keys(HORSES).map((h) => SCENES.B1.npcs.find((n) => n.id === h));
      return tally('Horses fed', stable.map((n) => ({ image: n.portrait, done: horsesFed.includes(n.id) })));
    }
    if (id === 'harlan_gruel') {
      const veg = gruelHeld().flatMap((v) => Array(v.qty).fill(ITEMS[v.id].image));
      return tally('For the pot', Array.from({ length: GRUEL_NEEDED }, (_, i) => ({ image: veg[i], done: i < veg.length })));
    }
    // What's still missing is a question mark: nobody knows what they are yet.
    if (id === 'rodrigo_strange_weapons') {
      return tally('Strange weapons', ROYAL_WEAPONS.map((_, i) => {
        const given = rodrigoWeaponsGiven[i];
        return { image: given && ITEMS[given].image, done: !!given };
      }));
    }
    const needs = QUESTS[id].needs;
    if (!needs || (id === 'perrin_feast' && craftOrdered('perrin_stew'))) return null;
    return tally(needs.length === 1 && needs[0].qty > 1 ? needs[0].label : 'To bring', needs.flatMap(({ item, qty = 1 }) => {
      const have = inventory.find((e) => e.id === item)?.qty || 0;
      return Array.from({ length: qty }, (_, i) => ({ image: ITEMS[item].noArt ? null : ITEMS[item].image, done: i < have }));
    }));
  }
  function applyWorldFlags(w, f) {
    if (!f) return;
    // `collected` is a list of interactable IDs (2026-09-20). Plain numbers are
    // still tolerated so saves written before that change — which stored the
    // ARRAY INDEX — keep restoring correctly.
    (f.collected || []).forEach((key) => {
      const it = typeof key === 'number' ? w.interactables[key] : w.interactables.find((x) => x.id === key);
      if (it) it.collected = true;
    });
    (f.battles || []).forEach((id) => { const b = w.battles.find((x) => x.id === id); if (b) b.defeated = true; });
    (f.ambushes || []).forEach((id) => { const a = w.ambushes.find((x) => x.id === id); if (a) a.defeated = true; });
    (f.npcsDefeated || []).forEach((id) => { const n = w.npcs.find((x) => x.id === id); if (n) n.defeated = true; });
    // Bought off rather than beaten (2026-09-20) — currently just Ysra
    // Nine-Shells, paid 25 gold for Lily's gull. It lives on the live npc, so
    // without its own snapshot entry the payment didn't survive a reload: she
    // came back hostile and chasing, with the player's gold gone.
    (f.npcsAppeased || []).forEach((id) => {
      const n = w.npcs.find((x) => x.id === id);
      if (n) { n.appeased = true; n.chaseTalk = false; n._chasing = false; }
    });
    // Restore vendor inventory/purse (2026-07-31) so bought-out limited stock
    // stays depleted and resold items stay buyable across a save.
    (f.vendors || []).forEach((s) => {
      const n = w.npcs.find((x) => x.id === s.id);
      if (!n) return;
      if (s.stockLeft) n.stockLeft = { ...s.stockLeft };
      if (s.stockBase) n.stockBase = { ...s.stockBase };
      if (s.resale) n.resale = { ...s.resale };
      if (s.gold != null) n.gold = s.gold;
    });
    (f.doors || []).forEach((s) => {
      const d = (w.doors || []).find((x) => x.id === s.id);
      if (d) { d.t = d.target = 1; d.dir = s.dir || 1; }
    });
    (f.fields || []).forEach((s) => {
      const ff = (w.forcefields || []).find((x) => x.id === s.id);
      if (ff) { ff.on = !!s.on; ff.a = s.on ? 1 : 0; w._nav = null; }
    });
    // Restore chest state (2026-07-24): locked/emptied + remaining gold/items.
    (f.chests || []).forEach((s) => {
      const c = w.chests.find((x) => x.id === s.id);
      if (!c) return;
      c.locked = !!s.locked;
      c.gold = s.gold || 0;
      c.items = (s.items || []).map((e) => ({ ...e }));
      c.emptied = !!s.emptied;
    });
    // Remaining loot in unoccupied buildings — Your House (isPlace) and any
    // lockpicked home (npc._house) — so a burgled/emptied room stays emptied
    // across a save (2026-07-23, Danny: no re-taking the same items).
    for (const [npcId, items] of Object.entries(f.places || {})) {
      const n = w.npcs.find((x) => x.id === npcId);
      if (!n) continue;
      if (n.isPlace) n.items = [...items];
      else n._house = { isPlace: true, id: `${n.id}_house`, name: `${n.name}’s House`, description: 'You slip inside. No one’s home — best make it quick.', home: n.home, items: [...items] };
    }
  }
  function enterScene(id) {
    // Count this trip toward every pending craft picked up somewhere else.
    if (!craftCountPaused && id !== currentSceneId) {
      for (const c of Object.values(crafts)) if (c.scene !== id && c.away < c.need) c.away += 1;
    }
    const fresh = !worlds[id];
    if (fresh) worlds[id] = new World(canvas, SCENES[id], images);
    world = worlds[id];
    currentSceneId = id;
    window.world = world; // debug handle follows the active scene
    elowenBlessedThisVisit = false; // per-visit blessing gate resets each scene entry (2026-07-31)
    sorayaBlessedThisVisit = false;
    orlaFedThisVisit = false;
    if (SCENES[id]?.travel) visitedTowns.add(id); // a town, once entered, is a fast-travel destination
    if (fresh && pendingWorldFlags) applyWorldFlags(world, pendingWorldFlags[id]);
    // Re-sync Lily's chase-then-talk state on every C1 (re)entry — covers a
    // fresh World built from a save where her quest was already resolved
    // last session (chaseTalk otherwise defaults to true off the scene data).
    if (id === 'C1' && questStatus('c1_lily_gull') !== 'active' && questStatus('c1_lily_gull') !== 'none') stopLilyChase();
    // Same idea for Orris: a save made after his rescue must find him revealed
    // and wandering rather than hidden and about to be robbed all over again.
    if (id === 'C2') revealOrrisIfRescued();
    // Same idea for C3: a save made after a crossing must find the raft (and
    // the Lakewarden standing on it) at the dock the player left it at.
    if (id === 'C3') applyFerrySide();
    // Lily's gull is gone from Ysra's cave if the player gave up on it (2026-10-10).
    if (id === 'C1B') applyGullSacrifice();
    // Arlen only intercepts once; after that he just stands guard.
    // (Namira's stone used to be ready on the next B3 entry; since 2026-12-02 it's
    // the craft 'nkemi_stone', three areas.)
    if (id === 'B3' && arjunMet) { const a = world.npcs.find((n) => n.id === 'arjun_talwar'); if (a) { a.chaseTalk = false; a._chasing = false; } }
    if (id === 'B4B') applyB4BState();
    if (id === 'B1E') applyMorvessaState(world);
    if (id === 'B2') applyBastianState();
    // Namira leaves for the Collegium once she has asked the player to meet her
    // there and they walk out of the castle (2026-12-19).
    if (!namiraLeft && questStatus('namira_wyrmcrest') === 'active' && !['B2B', 'B2C', 'B2D'].includes(id)) namiraLeft = true;
    // Skitter moves in the first time the player comes back down to the basement after hiring him.
    if (id === 'B2D' && skitterHired) skitterInCastle = true;
    applyCastleResidents(id);
    if (id === 'B2' && brigidMet) { const b = world.npcs.find((n) => n.id === 'brigid_fallow'); if (b) { b.chaseTalk = false; b._chasing = false; } }
    if (id === 'B4C' && hagenMet) { const h = world.npcs.find((n) => n.id === 'hagen_ironshale'); if (h) { h.chaseTalk = false; h._chasing = false; } }
    if (id === 'B1') applyMaelisState();
    if (id === 'B1' && adeMet) { const a = world.npcs.find((n) => n.id === 'ade_thornwick'); if (a) { a.chaseTalk = false; a._chasing = false; } }
    // Mara Hollowmast doesn't appear in town until rescued from C1D (2026-09-12)
    // - reuses `.defeated` purely as a presence gate (world.js: a defeated npc
    // "doesn't render, collide, aggro, or take interaction", exactly what
    // "hasn't arrived yet" needs, with no new engine plumbing). Applied on
    // every FRESH build of C1 - new game, a freshly loaded save, or just the
    // first visit this session - so her presence always matches
    // maraHollowmastRescued regardless of how C1 got (re)built.
    if (fresh && id === 'C1') {
      const maraTown = world.npcs.find((n) => n.id === 'mara_hollowmast_town');
      if (maraTown) maraTown.defeated = !maraHollowmastRescued;
      applyGarrickRescueState(world.npcs.find((n) => n.id === 'garrick_hollowmast'));
    }
    world.openShops(); // every shopkeeper behind their counter on arrival (2026-12-17)
    // 3D test only (the 3D overrides set it): listed villagers start out and
    // about, spread through town, on every arrival (2026-12-31)
    if (world.scene.spreadOnArrival) {
      const sc = world.scene, keep = [sc.spawn, sc.travel].filter(Boolean);
      for (const e of sc.exits || []) {
        const side = e.edge === 'left' || e.edge === 'right';
        const m = side ? (e.yMin + e.yMax) / 2 : (e.xMin + e.xMax) / 2;
        keep.push(e.edge === 'left' ? { x: 0, y: m } : e.edge === 'right' ? { x: sc.width, y: m } : e.edge === 'top' ? { x: m, y: 0 } : { x: m, y: sc.height });
      }
      world.spreadOutdoors(sc.spreadOnArrival, keep);
    }
    // Vertical "Level" HUD indicator (2026-09-11) — shown only inside a
    // scene that declares its own `level` (so far just C1C, the ship
    // dungeon's Level 1); hidden everywhere else.
  }
  enterScene('D3');
  window.quests = quests; // debug handle

  // Walking off a scene edge: the player reappears on the OPPOSITE edge of
  // the target scene with their cross-axis position preserved (exit D3's
  // east edge mid-path -> enter D4's west edge at the same height), per the
  // design spec. 20px inset keeps the 36px collider fully inside the new
  // scene so the return exit doesn't immediately re-trigger.
  // Bramblekin toll (D4) — resets every time the player (re)enters D4, so the
  // Chief shakes travelers down again on each return. `campTollPaid`: paid the
  // 5-gold toll (or won the fight) — the camp unseals, sentries step aside.
  // `campEntered`: agreed at a gate to see the Chief and was let in — now the
  // membrane flips from "can't enter" to "can't leave" (world.js). Reset on
  // every fresh D4 arrival, and campEntered also clears on respawn (the player
  // wakes up outside the camp).
  let campTollPaid = false;
  let campEntered = false;
  // `campQuestDone`: completed the Chief's rootweaver-heart favor — grants
  // PERMANENT passage (unlike paying, which re-blocks on each D4 visit).
  // `campHostile`: the player drew steel on a camp member, so every Bramblekin
  // now attacks on sight (world.js's checkCampAggro). Both persist across D4
  // re-entry (they're not reset in switchScene) — a favor stays done, and the
  // camp stays angry once blood's been drawn. `campEntryGate`: which gate the
  // player entered through, so accepting the favor sets them back down just
  // outside that same gate.
  let campQuestDone = false;
  let campHostile = false;
  let campEntryGate = null;
  // Highway robbery, literally (2026-09-11, Danny: "every time the player
  // visits, the Bramblekin should try to get them to pay more and more").
  // `campTollTier` counts how many times the toll's been PAID (not merely
  // visited) and never resets on a fresh D4 arrival — unlike campTollPaid,
  // which re-arms every visit so the toll has to be paid again, the tier
  // persists so the price keeps climbing each time the player caves and
  // pays. campToll() reads it; the favor quest and drawing steel don't touch
  // it (a permanent-passage favor or a dead Chief means no more haggling).
  let campTollTier = 0;
  const CAMP_FEE_BASE = 10; // first-visit price (raised 5 -> 10, Danny 2026-07-25)
  const CAMP_FEE_STEP = 8; // the squeeze, per subsequent payment
  const CAMP_FEE_CAP = 40; // still "achievable" this early — extortion, not a wall
  function campToll() { return Math.min(CAMP_FEE_BASE + campTollTier * CAMP_FEE_STEP, CAMP_FEE_CAP); }
  const CAMP_QUEST_REWARD = 10; // gold the Chief pays on top of safe passage
  const BRAMBLEKIN_BG = 'assets/images/bramblekin_camp.jpg'; // backdrop for any Bramblekin parley (2026-07-22)
  const randInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;

  // Vegetable-delivery quest progress (2026-07-16): set when the player hands
  // Mirelle's crate to Bram at the tavern (who pays 5 gold for her). It's the
  // quest's `readyToComplete` condition — Mirelle then offers to be paid back
  // (or lied to). Session-scoped, never reset (quest progress, not per-scene).
  let vegetableDeliveredToTavern = false;
  // Mirelle's run became three legs (2026-11-03): which tavern the current
  // crate is for (1 Millmere, 2 Tidewrack, 3 Kingsreach), and how it ended
  // ('honest' after paying her all three times, 'lied' the moment the player
  // pockets a payment). Old saves load as leg 1 / no outcome.
  let mirelleStage = 1;
  let mirelleOutcome = null;

  // The two stationary gate sentries step to their gate's `aside` spot when the
  // toll's paid (so the player passes freely) and back to their post on a fresh
  // D4 visit. `_post` remembers where they stood so the reset is exact.
  function stepSentriesAside() {
    for (const s of world.npcs.filter((n) => n.sentry)) {
      const gate = world.scene.camp?.gates.find((g) => g.id === s.gate);
      if (gate?.aside) { s._post = s._post || { x: s.x, y: s.y }; s.x = gate.aside.x; s.y = gate.aside.y; }
    }
  }
  function resetCampSentries() {
    for (const s of world.npcs.filter((n) => n.sentry)) {
      if (s._post) { s.x = s._post.x; s.y = s._post.y; }
    }
  }

  // Set the player down just outside the camp (the gate they came in through) —
  // used when they accept the Chief's favor or step out with the quest still
  // open, so agreeing to hunt rootweavers doesn't strand them inside the
  // sealed membrane (2026-07-17).
  function teleportOutsideCamp() {
    campEntered = false;
    const gates = world.scene.camp?.gates || [];
    const gate = gates.find((g) => g.id === campEntryGate) || gates[0];
    if (gate?.outside) { world.player.x = gate.outside.x; world.player.y = gate.outside.y; }
  }

  // Draw steel on a single camp member (a gate guard, a wanderer via aggro, or
  // the Chief). Turns the whole camp hostile (every Bramblekin now attacks on
  // sight) and starts a one-on-one fight with just that NPC — winning marks it
  // slain (gone for good, on the cached World). Fighting does NOT buy passage:
  // it just makes the camp hostile, and a hostile camp's membrane is open, so
  // the player fights or dodges their way through rather than being waved past.
  // Resolves the LIVE world npc by id (the dialog gets a shallow copy, so
  // mutating that wouldn't stick). Deferred a tick so the dialog closes first.
  function fightCampMember(npcId) {
    campHostile = true;
    const live = world.npcs.find((n) => n.id === npcId);
    const enemyId = npcId === 'bramblekin_chief' ? 'bramblekin_chief' : 'bramblekin';
    setTimeout(() => startBattle([enemyId], (result) => {
      if (result === 'victory' && live) {
        live.defeated = true;
        // Killing the Chief outright auto-completes his favor quest (2026-09-23,
        // Danny) — there's no one left standing to hand a rootweaver heart to.
        // Starts it first if it was never formally accepted (same "complete even
        // if never started" shape as Calder's painting/Mara's summons turn-ins),
        // grants no reward gold (that's the peaceful bargain's payout, not a
        // kill's), and settles the camp for good so the surviving guards stop
        // asking for toll (mirrors turnInHeart's permanent-passage flags).
        if (npcId === 'bramblekin_chief') {
          if (questStatus('rootweaver_favor') !== 'active') startQuest('rootweaver_favor');
          completeQuest('rootweaver_favor');
          campQuestDone = true;
          campTollPaid = true;
        }
      }
    }), 0);
  }

  const EDGE_INSET = 20;
  // Neighbouring scenes' road mouths don't always line up to the pixel (C2's
  // west mouth is wider than C1's east one, 2026-10-12). If the mirrored
  // arrival point lands inside an obstacle, slide along the edge to the
  // nearest clear spot, so the player never arrives stuck in a wall.
  function settleArrival(edge) {
    const p = world.player, s = world.scene;
    if (!world.blockersAt(p.x, p.y, p).length) return;
    const alongY = edge === 'left' || edge === 'right';
    for (let d = 2; d <= 800; d += 2) {
      for (const k of [d, -d]) {
        const x = alongY ? p.x : p.x + k, y = alongY ? p.y + k : p.y;
        if (x < 20 || y < 20 || x > s.width - 20 || y > s.height - 20) continue;
        if (!world.blockersAt(x, y, p).length) { p.x = x; p.y = y; return; }
      }
    }
  }

  function switchScene(exit) {
    let { x: px, y: py, rotation } = world.player;
    // `toBand: [min, max]` on an exit (2026-10-17, B1<->B2): the neighbour's
    // matching band, when the two scenes' roads meet the shared edge at
    // different heights. The crossing point is mapped proportionally from
    // this exit's band onto that one, so the player arrives on the road
    // instead of being slid to the nearest corner of it by settleArrival.
    if (Array.isArray(exit.toBand)) {
      const horiz = exit.edge === 'left' || exit.edge === 'right';
      const lo = horiz ? exit.yMin : exit.xMin, hi = horiz ? exit.yMax : exit.xMax;
      const t = Math.min(1, Math.max(0, ((horiz ? py : px) - lo) / Math.max(1, hi - lo)));
      const v = Math.round(exit.toBand[0] + t * (exit.toBand[1] - exit.toBand[0]));
      if (horiz) py = v; else px = v;
    }
    enterScene(exit.to);
    // Re-arm the Bramblekin toll on every fresh arrival into D4 (sentries back
    // on post, camp resealed).
    if (exit.to === 'D4') { campTollPaid = false; campEntered = false; resetCampSentries(); }
    const s = world.scene;
    if (exit.edge === 'right') { world.player.x = EDGE_INSET; world.player.y = py; }
    if (exit.edge === 'left') { world.player.x = s.width - EDGE_INSET; world.player.y = py; }
    if (exit.edge === 'bottom') { world.player.y = EDGE_INSET; world.player.x = px; }
    if (exit.edge === 'top') { world.player.y = s.height - EDGE_INSET; world.player.x = px; }
    world.player.rotation = rotation; // keep facing across the boundary
    settleArrival(exit.edge);
    // Cross-fade to the new scene's own track (2026-09-09 fix, Danny: walking
    // C1 -> D1 left C1's music playing). This was ALWAYS missing here — every
    // overworld scene sharing one generic track just hid it until a scene
    // (C1) got a track of its own. enterCave()/exitCave() already did this;
    // switchScene() (the walk-off-edge path) never did. play() is a no-op
    // when the target track is already playing, so this is safe on every
    // overworld-to-overworld hop too.
    audio.play(sceneMusicTrack(exit.to), 1200);
  }

  // ---- Caves / dungeons (2026-07-26) ----
  // Interact-based scene entry (not walk-off-edge). enterCave captures the
  // player's EXACT overworld position so exitCave can drop them right back
  // there. The cave is a normal scene in SCENES (own bg/collision), cached per
  // session like every other. Reusable for any cave/dungeon: an overworld
  // interactable carries `cave: '<sceneId>'`, and the cave's exit interactable
  // carries `caveExit: true`.
  // `at` (2026-09-15, added for C3's cave mouth): an entrance interactable can
  // carry `enterAt: {x,y}` to drop the player at a SPECIFIC point in the target
  // scene instead of that scene's own `spawn`. Needed as soon as a cave has more
  // than one mouth — D4B's `spawn` is its bottom-right entrance beside D4, so
  // arriving from C3's south-east bluff has to land at D4B's top-left streak
  // instead. Falls back to `spawn` when omitted, so every existing cave is
  // unaffected.
  function enterCave(caveId, at) {
    if (!SCENES[caveId]) { ui.toast('The way in is blocked.'); return; }
    caveReturn = { scene: currentSceneId, x: world.player.x, y: world.player.y, rotation: world.player.rotation };
    audio.sfx(audio.SFX.door);
    enterScene(caveId);
    world.player.x = at?.x ?? world.scene.spawn.x;
    world.player.y = at?.y ?? world.scene.spawn.y;
    world.player.rotation = at?.rotation ?? Math.PI; // enterAt may set the facing (2026-12-19)
    audio.play(sceneMusicTrack(caveId), 1200); // cross-fade to the cave theme
  }
  // `overridePos` (2026-09-11, added for C1C's ship dungeon): a cave/dungeon
  // exit interactable can carry `exitTo: {x,y}` to drop the player at a
  // FIXED point on the overworld scene instead of the generic captured-entry
  // caveReturn every other cave uses (Danny's spec for the Maiden's Grace's
  // Top Deck ladder — a specific spot, not wherever "Below Deck" was
  // triggered from). Falls back to the normal caveReturn/`returns` chain
  // when no override is given, so every existing cave is unaffected.
  function exitCave(overridePos) {
    // Fall back to the cave's declared overworld (`returns`) spawn if the
    // captured entry position is somehow missing.
    // `exitTo.scene` (2026-09-15): a cave with more than one mouth can't rely on
    // its single `returns` field — D4B now opens onto BOTH D4 and C3 — so an
    // exit interactable may name its own destination scene. Defaults to
    // `returns` when omitted, so C1C's ladders and every other cave are
    // unaffected.
    const back = overridePos
      ? { scene: overridePos.scene || world.scene.returns, x: overridePos.x, y: overridePos.y }
      : (caveReturn || { scene: world.scene.returns || 'D1' });
    audio.sfx(audio.SFX.door);
    enterScene(back.scene && SCENES[back.scene] ? back.scene : 'D1');
    world.player.x = back.x ?? world.scene.spawn.x;
    world.player.y = back.y ?? world.scene.spawn.y;
    if (back.rotation != null) world.player.rotation = back.rotation;
    audio.play(sceneMusicTrack(currentSceneId), 1200); // cross-fade back to the overworld theme
    caveReturn = null;
  }

  // ---- Save system (2026-07-22; reworked 2026-09-20; MANUAL since 2026-11-19) ----
  // One localStorage slot, SAVE_KEY, written ONLY when the player says Yes to
  // "Save game?" (the top-right S diamond or the S key). The start screen's
  // Continue reads it. It holds everything: scene + position + facing, stats,
  // inventory, equipment, quests, every story flag, the per-scene world
  // snapshot (kills, chests, pickups, looted houses, vendor stock/resale/purse),
  // the per-visit blessing/broth gates, and the Music/Effects volumes.
  //
  // 100% MANUAL (Danny, 2026-11-20): nothing else ever saves. No checkpoint on
  // entering a scene, winning a fight or getting a quest. Continue on the title
  // screen AND Continue after dying both load this one save. Dying with no save
  // at all starts a new game. The old second storage slot
  // (celadune_checkpoint_v1) is gone; boot clears it.
  const SAVE_KEY = 'celadune_save_v1';
  try { localStorage.removeItem('celadune_checkpoint_v1'); } catch { /* storage blocked */ }
  const SAVE_VERSION = 1;

  function hasSave() {
    try { return !!localStorage.getItem(SAVE_KEY); } catch { return false; }
  }

  function snapshotWorlds() {
    // Seed from the per-scene state the LOADED save carried, so scenes that
    // haven't been instantiated this session survive the next write instead of
    // being silently dropped (2026-09-20 fix; Danny: "I'll kill an enemy, but
    // when I restart the game later and choose continue, the enemy has
    // returned"). `worlds` only holds scenes actually walked into since the
    // last load — loadGame() empties it — so the old `const out = {}` meant
    // every UNVISITED scene's kills, chests, collectibles, looted houses and
    // vendor stock were erased from the save the next time anything saved.
    // It took two restarts to notice, which is what made it look intermittent.
    // It was also an item-duplication bug: `inventory` is global while chest
    // loot is per-scene, so a dropped scene handed back a refilled chest while
    // the player still had everything they'd taken out of it.
    // Live worlds below overwrite their own entries; everything else rides along.
    const out = JSON.parse(JSON.stringify(pendingWorldFlags || {}));
    for (const [id, w] of Object.entries(worlds)) {
      // Remaining loot in unoccupied buildings: Your House (isPlace, items on
      // the npc itself) and any lockpicked home (items on npc._house). Only
      // recorded once the room's actually been opened/looted.
      const places = {};
      for (const n of w.npcs) {
        if (n.isPlace) places[n.id] = n.items;
        else if (n._house) places[n.id] = n._house.items;
      }
      out[id] = {
        // Keyed by ID, not array index (2026-09-20) — an index silently
        // mis-restored every existing save the moment a scene's interactables
        // array was reordered or had an entry inserted. Every interactable in
        // every scene has a unique id (verified), so this is lossless.
        collected: w.interactables.filter((it) => it.collected).map((it) => it.id),
        battles: w.battles.filter((b) => b.defeated).map((b) => b.id),
        ambushes: w.ambushes.filter((a) => a.defeated).map((a) => a.id),
        // A ghost already walking off (`leaving`) counts as gone: saving during
        // Maelis's fade-out must not bring her back on load (2026-12-10).
        npcsDefeated: w.npcs.filter((n) => n.defeated || n.leaving).map((n) => n.id),
        npcsAppeased: w.npcs.filter((n) => n.appeased).map((n) => n.id),
        // Vendor inventory + purse (2026-07-31, Danny): limited stock counts
        // (npc.stockLeft), items resold to the vendor (npc.resale), and the
        // vendor's own coin (npc.gold) — so a shop you've bought out STAYS
        // bought out across a save/reload, no farming the same limited stock.
        vendors: w.npcs.filter((n) => n.vendor).map((n) => ({ id: n.id, stockLeft: n.stockLeft, stockBase: n.stockBase, resale: n.resale, gold: n.gold })),
        // Chest state (2026-07-24): unlocked/emptied flags + remaining loot, so a
        // picked-open or half-looted chest returns exactly as left it.
        chests: (w.chests || []).map((c) => ({ id: c.id, locked: c.locked, gold: c.gold, items: c.items, emptied: c.emptied })),
        // Open gates (2026-12-05): which leaves are open and which way each swung.
        doors: (w.doors || []).filter((d) => d.target === 1).map((d) => ({ id: d.id, dir: d.dir })),
        // Forcefields (2026-12-12, B1D): on/off by id.
        fields: (w.forcefields || []).map((ff) => ({ id: ff.id, on: ff.on })),
        places,
      };
    }
    return out;
  }

  // The whole game state as a plain object (what a save holds).
  function buildSaveData() {
      return {
        v: SAVE_VERSION,
        scene: currentSceneId,
        player: { x: world.player.x, y: world.player.y, rotation: world.player.rotation },
        stats: { ...stats },
        inventory: inventory.map((e) => ({ ...e })),
        equipment: { ...equipment },
        quests: quests.map((q) => ({ ...q })),
        flags: { campQuestDone, campHostile, campTollTier, gafferHappy, thrumhornFed, clucksworthFed, eggathaFed, orrisRescued, orrisDeparted, wellDrinks, cornPicked, vegetableDeliveredToTavern, mirelleStage, mirelleOutcome, calderToldStory, calderToldDangers, maraMet, maraToldTruth, lilyGullThanked, magicRevealed, maraHollowmastRescued, maraCutlassGiven, lockboxAcceptedFrom, lockboxGivenTo , ferrySide, lakewardenPaid, arjunMet, adeMet, b4bBridgeFixed, dessaMet, hagenMet, brigidMet, keepSummonsGiven, kingIntroduced, namiraApproached, namiraClueFound, namiraLeft, elspethApproached, skitterHired, skitterInCastle, maelisGone, nkemiStone, nkemiStaff, crafts: JSON.parse(JSON.stringify(crafts)), orrisEnchants, glaiveStage, rodrigoWeaponsGiven: [...rodrigoWeaponsGiven], horsesFed: [...horsesFed], visitedTowns: [...visitedTowns] },
        caveReturn, // where to exit to if saved inside a cave/dungeon
        // Per-visit gates (reset on every scene entry): saved so a reload in
        // the temple can't hand out a second blessing.
        visit: { elowenBlessedThisVisit, sorayaBlessedThisVisit, orlaFedThisVisit },
        session: { mateoMet, mateoLectureIndex, creatureFleeHintShown },
        audio: { music: audio.getMusicVolume(), sfx: audio.getSfxVolume() },
        worlds: snapshotWorlds(),
      };
  }
  // Manual save (the Save modal's Yes). Returns false if storage refused it.
  function saveGame() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(buildSaveData())); return true; }
    catch { return false; }
  }

  function refreshAllUi() {
    ui.updateHud(stats);
    ui.setMagicBarVisible(magicRevealed);
    refreshItemsUi();
    syncMirelleQuestText();
  }

  // Wipe every bit of run state back to a pristine start and drop the player at
  // the D3 spawn. Used by New Game (and as loadGame's fallback).
  function resetToNewGame() {
    if (liveSong) stopPerformanceNow();
    Object.assign(stats, NEW_GAME_STATS);
    inventory.length = 0;
    for (const k of Object.keys(equipment)) equipment[k] = null;
    quests.length = 0;
    campTollPaid = false; campEntered = false; campQuestDone = false;
    campHostile = false; campEntryGate = null; campTollTier = 0;
    gafferHappy = false; thrumhornFed = false; clucksworthFed = false; eggathaFed = false; orrisRescued = false; orrisDeparted = false; orrisLeaving = false; wellDrinks = 0; cornPicked = 0; vegetableDeliveredToTavern = false; mirelleStage = 1; mirelleOutcome = null;
    ferrySide = 'mainland'; // the C3 raft starts moored on the near shore
    lakewardenPaid = false;
    calderToldStory = false; calderToldDangers = false; maraMet = false; maraToldTruth = null;
    lilyGullThanked = false;
    magicRevealed = false;
    maraHollowmastRescued = false;
    maraCutlassGiven = false;
    arjunMet = false;
    adeMet = false;
    b4bBridgeFixed = false; dessaMet = false; hagenMet = false; brigidMet = false; keepSummonsGiven = false; maelisGone = false;
    kingIntroduced = false; namiraApproached = false; namiraClueFound = false; namiraLeft = false; elspethApproached = false; skitterHired = false; skitterInCastle = false;
    nkemiStone = 'none'; nkemiStaff = 'none'; horsesFed = [];
    crafts = {}; orrisEnchants = 0; glaiveStage = 'none'; rodrigoWeaponsGiven = [];
    lockboxAcceptedFrom = null; lockboxGivenTo = null;
    caveReturn = null;
    visitedTowns.clear();
    for (const k of Object.keys(worlds)) delete worlds[k];
    pendingWorldFlags = null;
    mateoMet = false; mateoLectureIndex = 0; creatureFleeHintShown = false;
    enterScene('D3');
    world.player.x = world.scene.spawn.x;
    world.player.y = world.scene.spawn.y;
    refreshAllUi();
  }

  // Loads the manual save. Returns false on a missing or unrecognized save so
  // the caller can fall back. `keepAudio` (Continue after dying): leave the
  // volume sliders where the player has them rather than resetting them to
  // the saved values.
  function loadGame({ keepAudio = false } = {}) {
    if (liveSong) stopPerformanceNow();
    let data;
    // "Glave" became "Glaive" on 2026-12-03 (item id, craft key and the
    // glaiveStage flag); rewrite an older save's spelling before parsing.
    try { data = JSON.parse((localStorage.getItem(SAVE_KEY) || 'null').replace(/glave/g, 'glaive').replace(/Glave/g, 'Glaive')); } catch { data = null; }
    if (!data) return false;
    // Schema guard (2026-09-20): `v` was written but never checked, so a save
    // from an older shape would silently half-merge. Bump SAVE_VERSION when the
    // shape changes and old saves get cleanly rejected instead.
    if (data.v !== SAVE_VERSION) return false;
    Object.assign(stats, NEW_GAME_STATS, data.stats || {});
    delete stats.luck; // Luck was removed 2026-11-17; older saves still carry it
    inventory.length = 0; (data.inventory || []).forEach((e) => inventory.push({ ...e }));
    // Wendell's 25-gold map (2026-12-02 to 12-17): everyone has the map in the
    // Menu now, so a save that bought one gets its money back.
    const boughtMap = inventory.findIndex((e) => e.id === 'map_of_celadune');
    if (boughtMap >= 0) { inventory.splice(boughtMap, 1); stats.gold += 25; }
    for (const k of Object.keys(equipment)) equipment[k] = null;
    Object.assign(equipment, data.equipment || {});
    // something that can't be worn any more comes off (2027-01-01: the crown
    // and the diadem are quest items again); it stays in the bag
    for (const k of Object.keys(equipment)) if (equipment[k] && ITEMS[equipment[k]]?.slot !== k) equipment[k] = null;
    quests.length = 0; (data.quests || []).forEach((q) => quests.push({ ...q }));
    const f = data.flags || {};
    campQuestDone = !!f.campQuestDone; campHostile = !!f.campHostile;
    campTollTier = f.campTollTier || 0;
    gafferHappy = !!f.gafferHappy; thrumhornFed = !!f.thrumhornFed; clucksworthFed = !!f.clucksworthFed; eggathaFed = !!f.eggathaFed; orrisRescued = !!f.orrisRescued; orrisDeparted = !!f.orrisDeparted; orrisLeaving = false;
    ferrySide = f.ferrySide === 'island' ? 'island' : 'mainland';
    lakewardenPaid = !!f.lakewardenPaid;
    wellDrinks = f.wellDrinks || 0;
    cornPicked = f.cornPicked || 0;
    calderToldStory = !!f.calderToldStory; calderToldDangers = !!f.calderToldDangers;
    maraMet = !!f.maraMet;
    maraToldTruth = f.maraToldTruth ?? null;
    lilyGullThanked = !!f.lilyGullThanked;
    magicRevealed = !!f.magicRevealed;
    maraHollowmastRescued = !!f.maraHollowmastRescued;
    maraCutlassGiven = !!f.maraCutlassGiven;
    arjunMet = !!f.arjunMet;
    adeMet = !!f.adeMet;
    b4bBridgeFixed = !!f.b4bBridgeFixed;
    dessaMet = !!f.dessaMet;
    hagenMet = !!f.hagenMet;
    brigidMet = !!f.brigidMet;
    keepSummonsGiven = !!f.keepSummonsGiven;
    kingIntroduced = !!f.kingIntroduced; namiraApproached = !!f.namiraApproached; namiraClueFound = !!f.namiraClueFound;
    namiraLeft = !!f.namiraLeft; elspethApproached = !!f.elspethApproached; skitterHired = !!f.skitterHired; skitterInCastle = !!f.skitterInCastle;
    maelisGone = !!f.maelisGone;
    nkemiStone = f.nkemiStone || 'none';
    nkemiStaff = f.nkemiStaff || 'none';
    crafts = (f.crafts && typeof f.crafts === 'object') ? JSON.parse(JSON.stringify(f.crafts)) : {};
    // Saves from before Orris charged had his one free enchant if he'd left C2.
    orrisEnchants = f.orrisEnchants ?? (orrisDeparted ? 1 : 0);
    glaiveStage = ['forging', 'shown', 'bought'].includes(f.glaiveStage) ? f.glaiveStage : 'none';
    rodrigoWeaponsGiven = Array.isArray(f.rodrigoWeaponsGiven) ? f.rodrigoWeaponsGiven.filter((id) => ITEMS[id]) : [];
    horsesFed = Array.isArray(f.horsesFed) ? f.horsesFed.filter((h) => HORSES[h]) : [];
    lockboxAcceptedFrom = f.lockboxAcceptedFrom || null;
    lockboxGivenTo = f.lockboxGivenTo || null;
    // Saves from before 2026-10-12 that already handed Roderick the lockbox
    // never got the counting-house quest; add it quietly on load.
    if (lockboxGivenTo === 'roderick' && !quests.some((q) => q.id === 'kingsreach_counting_house')
      && quests.some((q) => q.id === 'c1_lockbox')) {
      quests.push({ id: 'kingsreach_counting_house', status: 'active' });
    }
    // 2026-11-23: the shared c1_lockbox quest became two (Roderick's
    // c1_lockbox_crown, Wynne's c1_lockbox_wynne). An old save's entry becomes
    // the one it was accepted from (or, once finished, given to).
    const oldBox = quests.find((q) => q.id === 'c1_lockbox');
    if (oldBox) {
      const who = oldBox.status === 'completed' ? lockboxGivenTo : lockboxAcceptedFrom;
      oldBox.id = who === 'wynne' ? 'c1_lockbox_wynne' : 'c1_lockbox_crown';
    }
    // The cutlass used to be Mara's thank-you in the hold; a save that already
    // has it counts as given.
    if (maraHollowmastRescued && (inventory.some((e) => e.id === 'cutlass') || Object.values(equipment).includes('cutlass'))) maraCutlassGiven = true;
    caveReturn = data.caveReturn || null;
    vegetableDeliveredToTavern = !!f.vegetableDeliveredToTavern;
    mirelleStage = [1, 2, 3].includes(f.mirelleStage) ? f.mirelleStage : 1;
    mirelleOutcome = f.mirelleOutcome || null;
    // Visited towns. Saves from before fast travel existed have no list, so
    // backfill from the per-scene world snapshot, which has an entry for every
    // scene the player has ever entered (see snapshotWorlds' seeding).
    visitedTowns.clear();
    // Union with the world snapshot too, so a scene that BECOMES a stop later
    // (the Cairnfolk Cave, 2026-11-19) counts if the player had been there.
    const townSource = [...(Array.isArray(f.visitedTowns) ? f.visitedTowns : []), ...Object.keys(data.worlds || {})];
    townSource.forEach((id) => { if (SCENES[id]?.travel) visitedTowns.add(id); });
    // Per-visit camp state always starts fresh on a load (toll re-armed, not
    // mid-entry) — only the permanent flags above persist.
    campTollPaid = false; campEntered = false; campEntryGate = null;
    for (const k of Object.keys(worlds)) delete worlds[k];
    pendingWorldFlags = data.worlds || {};
    craftCountPaused = true; // restoring where the player stood isn't a trip
    enterScene(data.scene && SCENES[data.scene] ? data.scene : 'D3');
    craftCountPaused = false;
    const p = data.player || {};
    world.player.x = p.x ?? world.scene.spawn.x;
    world.player.y = p.y ?? world.scene.spawn.y;
    if (p.rotation != null) world.player.rotation = p.rotation;
    // Per-visit gates (enterScene just reset them) and session-only niceties.
    const v = data.visit || {};
    elowenBlessedThisVisit = !!v.elowenBlessedThisVisit;
    sorayaBlessedThisVisit = !!v.sorayaBlessedThisVisit;
    orlaFedThisVisit = !!v.orlaFedThisVisit;
    const ses = data.session || {};
    mateoMet = !!ses.mateoMet; mateoLectureIndex = ses.mateoLectureIndex || 0; creatureFleeHintShown = !!ses.creatureFleeHintShown;
    if (!keepAudio && data.audio) applySavedAudio(data.audio);
    refreshAllUi();
    return true;
  }

  // Debug handle for scene transitions (mirrors window.world/battleDebug —
  // and like them, NOT named after any element id). Lets automation drive
  // world.update + consume pendingExit manually, since rAF freezes in
  // hidden tabs (see the live-testing notes in CLAUDE.md).
  window.sceneDebug = {
    switchScene,
    enterScene,
    worlds,
    sceneIds: Object.keys(SCENES),
    hasScene: (id) => !!SCENES[id],
    // Fast travel (2026-10-10): visited towns + a direct trigger for automation.
    visitedTowns: () => [...visitedTowns],
    fastTravel: (id) => fastTravel(id),
  };

  // Same idea for C3's ferry cutscene (2026-09-20). It advances off the frame
  // loop's dt, and rAF is frozen in a hidden tab, so a backgrounded automation
  // run starts the crossing and then sits there forever looking like a bug.
  // `update(dt)` lets a test step it by hand. (Not named after an element id,
  // same rule as sceneDebug/battleDebug.)
  window.ferryDebug = {
    start: () => startFerry(),
    update: (dt) => updateFerry(dt),
    state: () => ferry,
    side: () => ferrySide,
    docks: () => FERRY_DOCKS,
  };

  ui.initStage();
  ui.initPanels();
  ui.initMenu({ audio, quests: questViews, places: mapPlaces, onTravel: (id) => fastTravel(id) });
  ui.initSaveModal({ onRequest: () => requestSave() });

  // ---- Manual save (2026-11-19, Danny) ----
  // The S diamond / S key. Pauses the game (ui.isSaveOpen() is part of the
  // frame loop's modalLock) and asks "Save game?". Refused, with the denied
  // sound, while anything owns the player: a conversation, a fight, the
  // victory or death screens, fishing, the Lakewarden's raft, a song, a fade.
  // Opening it from the Inventory/Menu just closes them first.
  function requestSave() {
    if (!state.started || ui.isSaveOpen()) return;
    const busy = ui.isDialogOpen() || ui.isBattleOpen() || battleState.active || ui.isVictoryOpen() || ui.isGameOverOpen()
      || deathFading || fastTraveling || fishing || (ferry && !ferry.empty) || !!liveSong || !!morvessaReveal;
    if (busy) { audio.sfx(audio.SFX.denied); ui.toast('You can’t save right now.'); return; }
    ui.closeAllPanels();
    for (const k of Object.keys(input)) input[k] = false; // no held key carries through the pause
    ui.openSaveModal({ onYes: () => saveGame(), onLoad: loadLastSave, canLoad: hasSave() });
  }
  // Menu "Load Last Save" (2026-11-21): reload the last manual save, the same
  // way the death screen's Continue does.
  function loadLastSave() {
    if (!loadGame({ keepAudio: true })) { audio.sfx(audio.SFX.denied); ui.toast('There’s no save to load.'); return; }
    audio.play(sceneMusicTrack(currentSceneId), 800);
    ui.toast('Last save loaded.');
  }

  // ---- Fast travel (Menu > Map, 2026-10-10) ----
  // Confirmed in the menu -> close the menu, teleport whoosh, fade to black,
  // swap to the town and set the player down at its `travel` point, fade back.
  // The player (and the world) stay frozen for the whole trip (fastTraveling
  // is part of the frame loop's modalLock). Nothing is saved (saving is manual).
  function fastTravel(id) {
    const dest = SCENES[id]?.travel;
    if (fastTraveling || !dest || !visitedTowns.has(id) || id === currentSceneId || LOCKED_SCENES.has(id)) return;
    // Mid-crossing on the Lakewarden's raft: the cutscene owns the player.
    if (ferry && !ferry.empty) {
      ui.closeAllPanels();
      audio.sfx(audio.SFX.denied);
      ui.toast('Not while you’re out on the water.');
      return;
    }
    // Inside the Bramblekin camp without passage: you agreed to see the Chief,
    // and the camp doesn't let you leave without paying (see world.js's
    // membrane). Fast travel mustn't be the loophole.
    if (world.scene.camp && campEntered && !(campTollPaid || campQuestDone || campHostile)) {
      ui.closeAllPanels();
      audio.sfx(audio.SFX.denied);
      ui.toast('The Bramblekin won’t let you slip away without paying.');
      return;
    }
    ui.closeAllPanels();
    fastTraveling = true;
    for (const k of Object.keys(input)) input[k] = false; // no held key carries over
    audio.sfx(audio.SFX.teleport);
    ui.travelFadeOut(() => {
      caveReturn = null; // travelling out of a cave/dungeon leaves it behind
      enterScene(id);
      world.player.x = dest.x;
      world.player.y = dest.y;
      world.player.rotation = 0; // facing south, toward the viewer
      audio.play(sceneMusicTrack(id), 1200);
      ui.travelFadeIn(() => { fastTraveling = false; });
    });
  }
  ui.updateHud(stats);
  ui.initInventory({ item: bagItemView, slot: wornSlotView, stats: statRow, onAction: onItemAction, onDenied: () => audio.sfx(audio.SFX.denied) });
  refreshItemsUi();
  ui.initGameOver({ onRestart: () => continueFromDeath() });
  ui.initBattle();

  // Start screen: theme music now (or on first gesture if autoplay is blocked),
  // then cross-fade to the overworld track when the game starts.
  audio.play(audio.TRACKS.theme);
  const retryTheme = () => {
    if (!state.started && !audio.nowPlaying()) audio.play(audio.TRACKS.theme);
  };
  window.addEventListener('pointerdown', retryTheme);
  window.addEventListener('keydown', retryTheme);

  // The looped track for a scene (2026-07-26; generalized 2026-09-09 from a
  // cave-only special case): a scene can declare `music: '<TRACKS key>'` to
  // play a track of its own (caves use 'cave', C1 uses 'c1' for its own
  // theme) — looked up directly in audio.TRACKS. Anything without a
  // recognized key falls back to the generic overworld theme. Used on
  // begin/continue and on cave enter/exit so the ambience always matches
  // the scene.
  function sceneMusicTrack(sceneId) {
    const key = SCENES[sceneId]?.music;
    return (key && audio.TRACKS[key]) || audio.TRACKS.overworld;
  }

  // Begin play: hide the start screen, cross-fade to the scene's track (cave
  // theme if a save is continued straight into a cave). Run state is set up by
  // startNewGame()/continueGame() around this.
  function beginPlay() {
    if (state.started) return;
    state.started = true;
    document.getElementById('start-screen').classList.add('hidden');
    audio.play(sceneMusicTrack(currentSceneId), 1500);
  }
  // New Game erases the save (the player confirmed that over an existing one).
  // Nothing is written until they choose to save.
  function startNewGame() {
    try { localStorage.removeItem(SAVE_KEY); } catch { /* storage blocked */ }
    resetToNewGame();
    beginPlay();
  }
  function continueGame() {
    if (!loadGame()) { startNewGame(); return; }
    beginPlay();
  }
  function applySavedAudio(a) {
    if (Number.isFinite(a.music)) ui.setVolumeSlider('music', a.music);
    if (Number.isFinite(a.sfx)) ui.setVolumeSlider('sfx', a.sfx);
  }
  // The title screen already plays at the saved volume.
  try { const sv = JSON.parse(localStorage.getItem(SAVE_KEY)); if (sv?.audio) applySavedAudio(sv.audio); } catch { /* no save */ }

  const btnContinue = document.getElementById('btn-continue');
  const btnNewGame = document.getElementById('btn-new-game');
  const btnConfirmNew = document.getElementById('btn-confirm-newgame');
  const btnCancelNew = document.getElementById('btn-cancel-newgame');
  const confirmOverlay = document.getElementById('newgame-confirm');
  btnContinue.classList.toggle('disabled', !hasSave());

  // ---- Start-screen keyboard selection (2026-07-24, Danny) ----
  // Arrow keys move a visible highlight between the buttons; Enter/Space
  // activates the highlighted one — no mouse needed. `startSel` indexes into
  // whichever button set is currently showing (main screen vs. the erase
  // confirm). Selecting just .click()s the button so all the existing click
  // handlers stay the single source of truth.
  let startSel = 0;
  function startButtonSet() {
    if (!confirmOverlay.classList.contains('hidden')) return [btnConfirmNew, btnCancelNew];
    return hasSave() ? [btnNewGame, btnContinue] : [btnNewGame]; // Continue hidden from nav w/o a save
  }
  function renderStartSelection() {
    const set = startButtonSet();
    startSel = Math.max(0, Math.min(startSel, set.length - 1));
    for (const b of [btnNewGame, btnContinue, btnConfirmNew, btnCancelNew]) b.classList.remove('selected');
    set[startSel]?.classList.add('selected');
  }
  function moveStartSelection(dir) {
    const set = startButtonSet();
    startSel = (startSel + dir + set.length) % set.length;
    renderStartSelection();
  }
  function activateStartSelection() { startButtonSet()[startSel]?.click(); }

  btnContinue.addEventListener('click', () => { if (hasSave()) continueGame(); });
  btnNewGame.addEventListener('click', () => {
    if (hasSave()) { confirmOverlay.classList.remove('hidden'); startSel = 1; renderStartSelection(); } // default to the safe Cancel
    else startNewGame();
  });
  btnConfirmNew.addEventListener('click', () => {
    confirmOverlay.classList.add('hidden');
    startNewGame();
  });
  btnCancelNew.addEventListener('click', () => {
    confirmOverlay.classList.add('hidden');
    startSel = hasSave() ? 1 : 0; renderStartSelection(); // back to the main screen
  });
  // Initial highlight: Continue if a save exists (the likely intent), else New Game.
  startSel = hasSave() ? 1 : 0;
  renderStartSelection();

  // Loading screen has done its job — the start screen underneath is now
  // fully interactive (buttons wired, keyboard nav ready). Fade it out, then
  // drop it from layout after the transition so it can never intercept a
  // click (2026-09-11).
  if (loadingScreen) {
    loadingScreen.classList.add('fade-out');
    setTimeout(() => loadingScreen.classList.add('hidden'), 650);
  }

  // Continue from the death screen (2026-11-20, Danny): load the last manual
  // save, exactly like Continue on the title screen. Never saved at all = a
  // fresh new game on the farm.
  function continueFromDeath() {
    pendingDefeatCallback = null;
    deathFading = false;      // clear the fade lock (hideGameOver also clears the black overlay)
    ui.hideGameOver();
    if (!loadGame({ keepAudio: true })) resetToNewGame();
    audio.play(sceneMusicTrack(currentSceneId), 800);
  }

  // Gaffer only warms up once he's been fed (session state, not persisted —
  // matches how the world's `defeated`/`collected` flags reset per World).
  let gafferHappy = false;
  let orrisRescued = false; // C2's highwaymen have been beaten and Orris freed (2026-09-18)
  let orrisDeparted = false; // he's enchanted one weapon and left for Kingsreach (2026-10-20) — persisted
  let orrisLeaving = false;  // set by applyEnchant; he goes the moment that dialog closes
  let thrumhornFed = false; // C2's thrumhorn has been fed corn (2026-09-16) — persisted like gafferHappy
  let clucksworthFed = false; // B3's rooster has had a chestnut (2026-11-11) — persisted; changes his greeting
  let eggathaFed = false;     // B3's hen has had a chestnut (2026-11-11) — persisted; changes her greeting

  // Calder Rusk's conversation progress (2026-07-25): he only offers his
  // keepsake quest once the player has heard BOTH his backstory and his warning
  // about the creatures. Persisted (flags), so the offer stays available across
  // a save. See buildCalderDialog().
  let calderToldStory = false;
  let calderToldDangers = false;
  // Mara has introduced herself (2026-08-03): once true, her pre-quest line
  // drops the full self-introduction for a shorter "back again?" line, so going
  // back from her lore aside (or re-approaching) doesn't re-introduce her.
  let maraMet = false;
  // How the player ended Mara's quest (2026-10-13): true = handed her things
  // back, false = lied and kept them, null = not yet. Her later lines and the
  // visit-the-king offer depend on it.
  let maraToldTruth = null;
  // Toby's one-time thank-you for Lily's gull (C1, 2026-09-10): once she's
  // been reunited with it, the NEXT time the player talks to her father he
  // thanks them + pays a few gold — but only once. See buildTobyDialog().
  let lilyGullThanked = false;
  // Mara Hollowmast rescued from the Maiden's Grace's flooded hold (C1D,
  // 2026-09-12): permanent, persisted flag - once true she's gone from C1D
  // for good (marked defeated there) and present in C1 living with Garrick
  // (enterScene un-hides `mara_hollowmast_town`, which otherwise starts
  // hidden). See buildMaraHollowmastDialog().
  let maraHollowmastRescued = false;
  // Garrick has handed over Mara's old cutlass (2026-11-23) — persisted.
  let maraCutlassGiven = false;
  // The Maiden's Grace lockbox quest (2026-09-13) — 'roderick'/'wynne'/null.
  // See buildRoderickDialog/buildWynneDialog and applyResponseEffect's
  // roderickLockboxAccept/wynneLockboxAccept/giveLockboxToRoderick/
  // giveLockboxToWynne.
  let lockboxAcceptedFrom = null;
  let lockboxGivenTo = null;
  // One-time (session) tutorial nudge the first time a roaming creature charges
  // the player, teaching Flee + the give-up-when-far mechanic (2026-07-26).
  let creatureFleeHintShown = false;

  // Drinking is limited: the well runs dry after WELL_MAX_DRINKS drinks
  // (2026-07-28, Danny). Persisted in the save flags so the total carries across
  // sessions ("after drinking 5 times in the game").
  let wellDrinks = 0;
  // Ears picked from the D3 cornfield (2026-11-24), capped at CORN_MAX; persisted.
  let cornPicked = 0;

  // A response can carry an optional effect (dialog.responseEffects, parallel
  // to dialog.responses) — damage (Gaffer's bite), a plain toast message,
  // startQuest (adds a quest + fires the "Quest Added" banner), addGold /
  // completeQuest (Brenna's turn-in, 2026-07-10), grantItem (e.g. Mirelle's
  // vegetable crate), feedGaffer (the corn hand-off), and/or followUp (a
  // reply line that keeps the dialog open — the generic version of
  // grantItem's thankYou). grantItem/feedGaffer/followUp return true so
  // ui.chooseResponse() keeps the dialog open instead of closing.
  function applyResponseEffect(npc, index) {
    return runResponseEffect(npc, npc.dialog.responseEffects?.[index]);
  }

  // "Go back." / "Leave." endings show the whole menu instead (2026-11-06,
  // Danny): when a reply's only options are exactly those two, the reply line
  // stays and the options become what "Go back." would have shown, with the
  // ones already asked this conversation grayed (ui.js .used). The target is
  // either a stored snapshot ({goBack}) or a menu-rebuild effect (calderMenu,
  // nkemiMenu, ...), which is run with its render captured instead of shown.
  let captureContent = null;
  ui.setDialogContentFilter((npc, content) => {
    if (captureContent) { captureContent.content = content; return null; }
    const r = content.responses;
    if (r?.length === 2 && r[0] === 'Go back.' && r[1] === 'Leave.' && npc) {
      const back = content.responseEffects?.[0];
      let target = null;
      if (back?.goBack) target = back.goBack;
      else if (back) {
        captureContent = {};
        try { runResponseEffect(npc, back); } finally { target = captureContent.content; captureContent = null; }
      }
      if (target?.responses?.length) {
        return { ...content, responses: target.responses, responseEffects: target.responseEffects || [], markUsed: true };
      }
    }
    return content;
  });

  function runResponseEffect(npc, effect) {
    if (!effect) return;
    // "Go back." on a follow-up line — restore the dialog content the
    // follow-up replaced (captured below), so the player can revisit the
    // other response options instead of only leaving (2026-07-10).
    if (effect.goBack) {
      ui.updateDialogContent(effect.goBack);
      return true;
    }
    // Temple blessing (2026-07-28): 1 gold for +1 HP. Keeps the dialog open with
    // a Go-back/Leave follow-up so the player can be blessed again. Free (and
    // skipped) if already at full health; blocked with the denied sound if broke.
    if (effect.blessing && npc.id === 'soraya_dawnveil') {
      // High Priestess Sabine (B1, 2026-11-15): 5 gold restores ALL health,
      // once per visit. Same shape as Elowen's below.
      const prev = { line: npc.dialog.line, responses: npc.dialog.responses, responseEffects: npc.dialog.responseEffects };
      const backTo = { responses: ['Go back.', 'Leave.'], responseEffects: [{ goBack: prev }, null] };
      const cleanedBack = { responses: ['Go back.', 'Leave.'], responseEffects: [{ goBack: stripBlessingOption(prev) }, null] };
      if (sorayaBlessedThisVisit) {
        ui.updateDialogContent({ line: 'Aeluna has heard your name once already today, child. She does not forget it between one hour and the next. Come back another day.', ...cleanedBack });
        return true;
      }
      if (stats.health >= stats.healthMax) {
        ui.updateDialogContent({ line: 'Sabine looks you over and shakes her head. You are whole, child. Keep your coin. The goddess mends what is broken, and you are not.', ...backTo });
        return true;
      }
      if (stats.gold < SORAYA_BLESSING_COST) {
        audio.sfx(audio.SFX.denied);
        ui.updateDialogContent({ line: `The temple asks ${SORAYA_BLESSING_COST} gold for a full blessing, and you are short of it. The coin keeps the lamps lit. Come back when you can spare it.`, ...backTo });
        return true;
      }
      spendGold(SORAYA_BLESSING_COST);
      healPlayer(stats.healthMax - stats.health);
      sorayaBlessedThisVisit = true;
      ui.updateDialogContent({ line: 'Sabine lifts her staff and speaks a single word in the old tongue. Light pours down through the dome like the first hour of morning, and every hurt you carry is simply gone. (Health fully restored.)', ...cleanedBack });
      return true;
    }
    if (effect.blessing) {
      const prev = { line: npc.dialog.line, responses: npc.dialog.responses, responseEffects: npc.dialog.responseEffects };
      const backTo = { responses: ['Go back.', 'Leave.'], responseEffects: [{ goBack: prev }, null] };
      // Already blessed this visit (2026-07-31) — deny, and hand back a menu
      // WITHOUT the blessing option so it can't be re-picked until they return.
      if (elowenBlessedThisVisit) {
        const cleanedBack = { responses: ['Go back.', 'Leave.'], responseEffects: [{ goBack: stripBlessingOption(prev) }, null] };
        ui.updateDialogContent({ line: 'One blessing to a visit, traveler — the shrine gives freely, but not without measure. Walk the road a while and return; my door stays open.', ...cleanedBack });
        return true;
      }
      if (stats.health >= stats.healthMax) {
        // Not consumed (no wound to mend) — the option stays available.
        ui.updateDialogContent({ line: 'Elowen studies you a moment, then smiles. You carry no wound today, traveler — keep your coin. Go steady, and come back if the road bloodies you.', ...backTo });
        return true;
      }
      if (stats.gold < 1) {
        // Not consumed (couldn't pay) — the option stays available.
        audio.sfx(audio.SFX.denied);
        ui.updateDialogContent({ line: 'A blessing asks only a single coin for the shrine, traveler — and your purse is bare. Come back when fortune allows; the doors are always open.', ...backTo });
        return true;
      }
      spendGold(1); // deducts 1 gold + coin SFX + autosave
      healPlayer(1);
      elowenBlessedThisVisit = true; // one blessing per visit — reset on the next scene entry
      // Go-back now returns to a menu with the blessing option removed.
      const cleanedBack = { responses: ['Go back.', 'Leave.'], responseEffects: [{ goBack: stripBlessingOption(prev) }, null] };
      ui.updateDialogContent({ line: 'Elowen presses a cool palm to your brow and murmurs a soft prayer. A gentle warmth spreads through you, and your hurts ease. (Restored 1 HP.)', ...cleanedBack });
      return true;
    }
    // ---- Calder Rusk's keepsake-quest flow (2026-07-25) ----
    // Story / dangers each set a flag (so the quest offer can unlock once both
    // are heard) and reply with a "Go back." that REBUILDS his menu (calderMenu)
    // rather than restoring a stale snapshot, so the newly-available offer shows.
    if (effect.tellStory) {
      calderToldStory = true;
      requestAutosave(); // persist conversation progress
      ui.updateDialogContent({
        line: CALDER_STORY,
        responses: ['Go back.', 'Leave.'],
        responseEffects: [{ calderMenu: true }, null],
      });
      return true;
    }
    if (effect.tellDangers) {
      calderToldDangers = true;
      requestAutosave();
      // This IS the conversation that reveals the quest (reverted
      // 2026-09-11, Danny: "you still have to engage him in conversation
      // before getting the quest... it shouldn't be an option to say I'll
      // bring it back to you as soon as you speak with him" — the earlier
      // one-click version put the offer in the very first greeting, before
      // the player had been told anything). Accept/decline shows right
      // here, same as the original design — the shortening that's left is
      // just a clearer, more general label ("Why are you out here by
      // yourself?" instead of the old ambiguous "Anything I should watch
      // out for?") and no forced "Who are you?" detour first.
      ui.updateDialogContent({
        line: CALDER_DANGERS,
        responses: ['I’ll bring it back to you.', 'Not just now.'],
        responseEffects: [{ acceptKeepsake: true }, { calderMenu: true }],
      });
      return true;
    }
    if (effect.calderMenu) { ui.updateDialogContent(buildCalderDialog()); return true; }
    if (effect.acceptKeepsake) {
      startQuest('calder_keepsake');
      ui.updateDialogContent({
        line: 'You’ve a good heart, or a greedy one — either way, bless you for it. It’s in the aft cabin, or what the sea left of it. Come back the moment you have it.',
        responses: ['Leave.'],
      });
      return true;
    }
    if (effect.maelisLocket) {
      if (!inventory.some((e) => e.id === 'osric_locket')) return;
      removeItem('osric_locket', 1, true);
      ui.showGaveItem(ITEMS.osric_locket);
      if (questStatus('osric_locket') !== 'active') startQuest('osric_locket');
      completeQuest('osric_locket');
      maelisGone = true; // she goes when this window closes (openNpcDialog's onClose)
      ui.updateDialogContent({ line: MAELIS_TAKES, responses: ['Follow her.'] });
      return true;
    }
    if (effect.namiraRegalia) {
      if (questStatus('namira_regalia') === 'none') startQuest('namira_regalia');
      ui.updateDialogContent({ line: regaliaLine(regaliaHeld()), responses: ['Go back.', 'Leave.'], responseEffects: [{ goBack: effect.back || buildVendorDialog(npc) }, null] });
      return true;
    }
    // ---- Castle Aldermoor court (2026-12-19) ----
    if (effect.kingIntro) {
      kingIntroduced = true;
      if (questStatus('visit_the_king') === 'active') completeQuest('visit_the_king');
      requestAutosave();
      ui.updateDialogContent({ line: KING_RECOGNIZE, responses: ['It suits me. It’s quiet, mostly.'], responseEffects: [{ kingStory: true }] });
      return true;
    }
    if (effect.kingStory) { ui.updateDialogContent({ line: KING_STORY, responses: ['What would you have me do?'], responseEffects: [{ kingPlead: true }] }); return true; }
    if (effect.kingPlead) { ui.updateDialogContent({ line: KING_PLEA, responses: ['I’ll find her.', 'I need time to think.'], responseEffects: [{ kingAccept: true }, { kingWait: true }] }); return true; }
    if (effect.kingAccept) {
      startQuest('find_the_princess');
      applyCastleResidents('B2B');
      ui.updateDialogContent({ line: KING_THANKS, responses: ['Leave.'] });
      return true;
    }
    if (effect.kingWait) { ui.updateDialogContent({ line: KING_WAIT, responses: ['Leave.'] }); return true; }
    if (effect.namiraHelp) { ui.updateDialogContent({ line: NAMIRA_ASK, responses: ['I’ll look around.', 'Not right now.'], responseEffects: [{ namiraAccept: true }, { namiraLater: true }] }); return true; }
    if (effect.namiraAccept) { startQuest('namira_clues'); ui.updateDialogContent({ line: NAMIRA_THANKS, responses: ['Leave.'] }); return true; }
    if (effect.namiraLater) { ui.updateDialogContent({ line: NAMIRA_LATER, responses: ['Leave.'] }); return true; }
    if (effect.namiraClue) {
      completeQuest('namira_clues');
      ui.updateDialogContent({ line: NAMIRA_SYMBOL, responses: ['I’ll meet you there.', 'Not yet.'], responseEffects: [{ namiraWyrmcrest: true }, { namiraLater: true }] });
      return true;
    }
    if (effect.namiraWyrmcrest) { startQuest('namira_wyrmcrest'); ui.updateDialogContent({ line: NAMIRA_GO, responses: ['Leave.'] }); return true; }
    if (effect.elspethOthers) { ui.updateDialogContent({ line: ELSPETH_ASK, responses: ['I’ll find them.', 'Not right now.'], responseEffects: [{ elspethAccept: true }, { elspethLater: true }] }); return true; }
    if (effect.elspethAccept) { startQuest('elspeth_companions'); ui.updateDialogContent({ line: ELSPETH_GRATEFUL, responses: ['Leave.'] }); return true; }
    if (effect.elspethLater) { ui.updateDialogContent({ line: ELSPETH_LATER, responses: ['Leave.'] }); return true; }
    if (effect.godfreyRats) { ui.updateDialogContent({ line: GODFREY_RATS, responses: ['I’ll find you a rat catcher.', 'Not right now.'], responseEffects: [{ godfreyAccept: true }, { godfreyLater: true }] }); return true; }
    if (effect.godfreyAccept) { startQuest('godfrey_rats'); ui.updateDialogContent({ line: GODFREY_ACCEPT, responses: ['Leave.'] }); return true; }
    if (effect.godfreyLater) { ui.updateDialogContent({ line: GODFREY_LATER, responses: ['Leave.'] }); return true; }
    if (effect.godfreyTurnIn) {
      completeQuest('godfrey_rats');
      for (const v of ['carrot', 'cabbage', 'corn']) addItem(v, 1, true);
      ui.showReceivedItem(ITEMS.cabbage);
      requestAutosave();
      ui.updateDialogContent({ line: GODFREY_REWARD, responses: ['Leave.'] });
      return true;
    }
    if (effect.skitterHire) { skitterHired = true; requestAutosave(); ui.updateDialogContent({ line: SKITTER_YES, responses: ['Leave.'] }); return true; }
    if (effect.bastianSummons) {
      removeItem('royal_summons', 1, true);
      ui.showGaveItem(ITEMS.royal_summons);
      keepSummonsGiven = true;
      applyBastianState();
      requestAutosave();
      ui.updateDialogContent({ line: BASTIAN_GIVEN, responses: ['Leave.'] });
      return true;
    }
    if (effect.giveCalderPainting) {
      removeItem('marisol_rusk_painting', 1, true);
      ui.showGaveItem(ITEMS.marisol_rusk_painting);
      // Complete the quest even if it was never formally started — the player
      // may have found the portrait before asking Calder about it (2026-07-28).
      if (questStatus('calder_keepsake') !== 'active') startQuest('calder_keepsake');
      completeQuest('calder_keepsake');
      requestAutosave();
      // No coin to give — instead he points the player to his stashed gold in
      // the hidden cave (2026-07-26). The gold is the chest in D1B.
      ui.updateDialogContent({
        line: 'Marigold… there you are, my love. I thought the sea had her too. I— I owe you more than I can say, and not a copper to pay it with. But listen: when the ship went down I stashed what gold I saved in a cave, and the cragclaws and miremen have kept me from it ever since. You’ve steel enough for them — so take it, all of it, it’s yours. The cave’s to the south, along the cliff face, between the beach and the muddy pond. Find it, and you’ll find my fortune.',
        responses: ['Leave.'],
      });
      return true;
    }
    // ---- Sorcha's smithing quest (D2, 2026-08-03) ----
    if (effect.sorchaOffer) {
      ui.updateDialogContent({
        line: 'Weapons? Give me good iron and I’ll forge you a blade a king would envy. Trouble is I’m near out — the ore carts come light and late these days. Bring me two chunks of metallic ore and I’ll turn them into something worth carrying.',
        responses: ['I’ll bring you some ore.', 'Go back.'],
        responseEffects: [{ sorchaAccept: true }, { sorchaMenu: true }],
      });
      return true;
    }
    if (effect.sorchaMenu) { ui.updateDialogContent(buildVendorDialog(npc)); return true; }
    // ---- Kenric's pastry for Adaline (D2, 2026-11-11) ----
    if (effect.kwameMenu) { ui.updateDialogContent(buildVendorDialog(npc)); return true; }
    if (effect.kwameOffer) {
      ui.updateDialogContent({ line: KWAME_OFFER, responses: ['I’ll find you an egg.', 'Not right now.'], responseEffects: [{ kwameAccept: true }, { kwameMenu: true }] });
      return true;
    }
    if (effect.kwameAccept) {
      startQuest('kwame_pastry');
      ui.updateDialogContent({ line: KWAME_ACCEPT, responses: ['Leave.'] });
      return true;
    }
    if (effect.kwameTurnIn) {
      removeItem('egg', 1, true);
      ui.showGaveItem(ITEMS.egg);
      craftStart('kwame_pastry', 'D2', 1); // baked while the player is away (2026-12-02)
      requestAutosave();
      ui.updateDialogContent({ line: KWAME_BAKING, responses: ['Leave.'] });
      return true;
    }
    if (effect.kwamePickup) {
      if (!craftIsReady('kwame_pastry')) {
        ui.updateDialogContent({ line: KWAME_NOT_YET, responses: ['Leave.'] });
        return true;
      }
      craftDone('kwame_pastry');
      addItem('kwame_pastry', 1, true);
      ui.showReceivedItem(ITEMS.kwame_pastry); // the reveal shows what you're now carrying
      requestAutosave();
      ui.updateDialogContent({ line: KWAME_BAKED, responses: ['I’ll take it to her.'] });
      return true;
    }
    if (effect.adalinePastry) {
      removeItem('kwame_pastry', 1, true);
      ui.showGaveItem(ITEMS.kwame_pastry);
      completeQuest('kwame_pastry');
      requestAutosave();
      ui.updateDialogContent({ line: ADALINE_DELIGHTED, responses: ['Leave.'] });
      return true;
    }
    // ---- Rodrigo and the Infernal Glaive (2026-12-02) ----
    if (effect.rodrigoMenu) { ui.updateDialogContent(buildVendorDialog(npc)); return true; }
    // "Can you tell me anything about this weapon?" -> "Sure. Which one?" ->
    // the royal weapons actually in the bag. Same reaction to each.
    if (effect.rodrigoAsk) {
      const held = ROYAL_WEAPONS.filter((id) => inventory.some((it) => it.id === id));
      ui.updateDialogContent({
        line: 'Sure. Which one?',
        responses: [...held.map((id) => ITEMS[id].name), 'Never mind.'],
        responseEffects: [...held.map((id) => ({ rodrigoShow: id })), { rodrigoMenu: true }],
      });
      return true;
    }
    if (effect.rodrigoShow) {
      const id = effect.rodrigoShow;
      ui.updateDialogContent({
        line: rodrigoWeaponsGiven.length ? RODRIGO_SHOCK_AGAIN : RODRIGO_SHOCK,
        responses: ['Keep it.', 'I’d rather hold on to it.'],
        responseEffects: [{ rodrigoKeep: id }, { followUp: RODRIGO_KEEP_NO, noBack: true }],
      });
      return true;
    }
    if (effect.rodrigoKeep) {
      const id = effect.rodrigoKeep;
      if (!inventory.some((it) => it.id === id) || rodrigoWeaponsGiven.includes(id)) { ui.updateDialogContent(buildVendorDialog(npc)); return true; }
      removeItem(id, 1, true); // auto-unequips it
      ui.showGaveItem(ITEMS[id]);
      rodrigoWeaponsGiven.push(id);
      if (questStatus('rodrigo_strange_weapons') === 'none') startQuest('rodrigo_strange_weapons');
      let line;
      if (ROYAL_WEAPONS.every((w) => rodrigoWeaponsGiven.includes(w))) {
        completeQuest('rodrigo_strange_weapons');
        glaiveStage = 'forging';
        craftStart('infernal_glaive', 'B1', 5);
        line = RODRIGO_HAVE_ALL;
      } else {
        line = rodrigoWeaponsGiven.length === 1 ? RODRIGO_BRING_MORE : RODRIGO_BRING_MORE_AGAIN;
      }
      requestAutosave();
      ui.updateDialogContent({ line, responses: ['Leave.'] });
      return true;
    }
    if (effect.rodrigoGlaive) {
      if (!craftIsReady('infernal_glaive')) { ui.updateDialogContent({ line: RODRIGO_NOT_YET, responses: ['Leave.'] }); return true; }
      glaiveStage = 'shown';
      requestAutosave();
      ui.updateDialogContent({
        line: `Finished. Come and look. I call it the Infernal Glaive. The hunger’s gone, I hammered every scrap of it out, but the fire stayed, and it will set anything alight, even things that are made of fire. Nothing in Aldermoor hits harder. Nothing in Aldermoor ever will. It’s on the rack. ${ITEMS.infernal_glaive.price} gold, and before you say a word: you could not pay anyone else to make it at any price.`,
        responses: ['Go back.', 'Leave.'],
        responseEffects: [{ rodrigoMenu: true }, null],
      });
      return true;
    }
    // ---- Durgan Coldforge (2026-11-06) ----
    if (effect.durganMenu) { ui.updateDialogContent(buildVendorDialog(npc)); return true; }
    if (effect.durganOffer) {
      const id = effect.durganOffer;
      ui.updateDialogContent({ line: DURGAN_PIECES[id].offer, responses: ['I’ll bring you the ore.', 'Not now.'], responseEffects: [{ durganAccept: id }, { durganMenu: true }] });
      return true;
    }
    if (effect.durganAccept) {
      startQuest(effect.durganAccept);
      ui.updateDialogContent({ line: 'Three. Not two. Go.', responses: ['Leave.'] });
      return true;
    }
    if (effect.durganTurnIn) {
      const id = effect.durganTurnIn;
      removeItem('metallic_ore', DURGAN_ORE, true);
      ui.showGaveItem(ITEMS.metallic_ore);
      completeQuest(id); // unlocks the piece in his Buy stock (questStock) once forged
      craftStart(`durgan_${id}`, 'B3', 3); // three areas (2026-12-02)
      requestAutosave();
      ui.updateDialogContent({ line: DURGAN_PIECES[id].done, responses: ['Leave.'] });
      return true;
    }
    // ---- Namira Vesper (2026-11-05) ----
    if (effect.nkemiMenu) { ui.updateDialogContent(buildVendorDialog(npc)); return true; }
    const nkemiBack = { responses: ['Go back.', 'Leave.'], responseEffects: [{ nkemiMenu: true }, null] };
    if (effect.nkemiStoneShow) {
      ui.updateDialogContent({ line: NKEMI_STONE_AMAZED, responses: ['Give it to her.', 'I’d rather keep it.'], responseEffects: [{ nkemiStoneGive: true }, { nkemiStoneKeep: true }] });
      return true;
    }
    if (effect.nkemiStoneKeep) { ui.updateDialogContent({ line: NKEMI_STONE_KEEP, ...nkemiBack }); return true; }
    if (effect.nkemiStoneGive) {
      removeItem('mysterious_rock', 1, true);
      ui.showGaveItem(ITEMS.mysterious_rock);
      nkemiStone = 'given';
      craftStart('nkemi_stone', 'B3', 3); // three areas (2026-12-02)
      // The rock has reached someone in Kingsreach who can read it.
      if (questStatus('kingsreach_rock') === 'none') startQuest('kingsreach_rock');
      completeQuest('kingsreach_rock');
      requestAutosave();
      ui.updateDialogContent({ line: NKEMI_STONE_TAKEN, responses: ['Leave.'] });
      return true;
    }
    if (effect.nkemiStoneReady) {
      // A 'given' stone with no craft record is from an older save: ready.
      if (craftBusy('nkemi_stone')) { ui.updateDialogContent({ line: NKEMI_STONE_WAIT, ...nkemiBack }); return true; }
      craftDone('nkemi_stone');
      nkemiStone = 'ready';
      ui.updateDialogContent({ line: NKEMI_STONE_READY, responses: [`Pay ${VAELWARD_PRICE} gold.`, 'Not yet.'], responseEffects: [{ nkemiBuy: 'vaelward' }, { nkemiMenu: true }] });
      return true;
    }
    if (effect.nkemiStaffShow) {
      ui.updateDialogContent({ line: NKEMI_STAFF_SHOW, responses: ['Break it.', 'Keep the staff.'], responseEffects: [{ nkemiStaffBreak: true }, { nkemiStaffKeep: true }] });
      return true;
    }
    if (effect.nkemiStaffKeep) { ui.updateDialogContent({ line: NKEMI_STAFF_KEEP, ...nkemiBack }); return true; }
    if (effect.nkemiStaffBreak) {
      removeItem('staff', 1, true); // auto-unequips it
      ui.showGaveItem(ITEMS.staff);
      audio.sfx(audio.SFX.punch);
      nkemiStaff = 'broken';
      craftStart('nkemi_staff', 'B3', 3); // three areas to draw the stone clean (2026-12-02)
      requestAutosave();
      ui.updateDialogContent({ line: NKEMI_STAFF_BROKEN, responses: ['Leave.'] });
      return true;
    }
    if (effect.nkemiStaffOffer) {
      if (craftBusy('nkemi_staff')) { ui.updateDialogContent({ line: NKEMI_STAFF_WAIT, ...nkemiBack }); return true; }
      craftDone('nkemi_staff');
      ui.updateDialogContent({ line: NKEMI_STAFF_OFFER, responses: [`Pay ${NYTHSURGE_PRICE} gold.`, 'Not yet.'], responseEffects: [{ nkemiBuy: 'nythsurge' }, { nkemiMenu: true }] });
      return true;
    }
    if (effect.nkemiBuy) {
      const id = effect.nkemiBuy;
      const price = SPELL_PRICE[id];
      if (stats.gold < price) {
        audio.sfx(audio.SFX.denied);
        ui.updateDialogContent({ line: `I don’t open these on credit. Come back with ${price} gold. (You’re ${price - stats.gold} gold short.)`, ...nkemiBack });
        return true;
      }
      spendGold(price);
      if (id === 'vaelward') nkemiStone = 'learned'; else nkemiStaff = 'learned';
      learnSpell(id);
      requestAutosave();
      ui.updateDialogContent({ line: NKEMI_LEARNED[id], responses: ['Leave.'] });
      return true;
    }
    // ---- Harlan Brewick's hearty gruel (2026-12-17) ----
    if (effect.harlanMenu) {
      ui.updateDialogContent(buildVendorDialog(world.npcs.find((n) => n.id === npc.id) || npc));
      return true;
    }
    if (effect.harlanOffer) {
      ui.updateDialogContent({
        line: GRUEL_OFFER,
        responses: ['I’ll find you three things.', 'Not right now.'],
        responseEffects: [{ harlanAccept: true }, { harlanMenu: true }],
      });
      return true;
    }
    if (effect.harlanAccept) {
      startQuest('harlan_gruel');
      ui.updateDialogContent({
        line: 'Good! Whatever you can lay hands on. The gruel doesn’t judge. People judge the gruel, mind, but never to its face.',
        responses: ['Go back.', 'Leave.'],
        responseEffects: [{ harlanMenu: true }, null],
      });
      return true;
    }
    if (effect.harlanGive) {
      let picked = effect.harlanGive;
      const left = gruelHeld(picked), need = GRUEL_NEEDED - picked.length;
      // Only one kind in the bag: nothing to choose, hand over three.
      if (!picked.length && left.length === 1) picked = Array(GRUEL_NEEDED).fill(left[0].id);
      if (picked.length < GRUEL_NEEDED) {
        ui.updateDialogContent({
          line: picked.length ? `${GRUEL_PICKED[picked[picked.length - 1]]} ${need === 1 ? 'One more.' : 'Two more.'}` : 'Have you, now! Let’s see what we’re working with. Which ones can you spare?',
          responses: [...left.map((v) => `${GRUEL_PICK[v.id]}.${v.qty > 1 ? ` (${v.qty})` : ''}`), 'Never mind.'],
          responseEffects: [...left.map((v) => ({ harlanGive: [...picked, v.id] })), { harlanMenu: true }],
        });
        return true;
      }
      picked.forEach((id) => removeItem(id, 1, true));
      ui.showGaveItem(ITEMS[picked[GRUEL_NEEDED - 1]]);
      completeQuest('harlan_gruel'); // puts the gruel in his Buy stock (questStock)
      requestAutosave();
      ui.updateDialogContent({
        line: `${picked.every((id) => id === picked[0]) ? GRUEL_SAME[picked[0]] : 'Look at that. A proper mixture. It won’t know what hit it.'} Into the pot they go, with some barley and whatever this is. Stir, stir, don’t look directly at it, and there! Three bowls of hearty gruel, fresh on the menu. What, free? You brought the food, friend, but I brought the courage.`,
        responses: ['Go back.', 'Leave.'],
        responseEffects: [{ harlanMenu: true }, null],
      });
      return true;
    }
    if (effect.sorchaAccept) {
      startQuest('sorcha_ore');
      ui.updateDialogContent({
        line: 'Good. Metallic ore — you’ll know it by the weight and the shine. The deep places have it, if you’ve the stomach for what guards it. Bring me two and we’ll talk steel.',
        responses: ['Leave.'],
      });
      return true;
    }
    if (effect.sorchaTurnIn) {
      removeItem('metallic_ore', 2, true); // two since 2026-12-21 (Danny)
      ui.showGaveItem(ITEMS.metallic_ore);
      completeQuest('sorcha_ore');
      craftStart('sorcha_longsword', 'D2', 3); // forged over three areas (2026-12-02)
      requestAutosave(); // persist the completion (the longsword unlocks off it)
      ui.updateDialogContent({
        line: 'Now THAT’S proper iron. A longsword takes days, mind: the forging, the folding, the quench, the grind. Come back later. When it’s on the rack it’s yours, for a fair price. What, you didn’t think I was going to give it away, did you? Steel like that pays for the coal, and then some.',
        responses: ['Leave.'],
      });
      return true;
    }
    // ---- Mara Vellorne's stolen-belongings quest (C4, 2026-08-02) ----
    // "Why send so far?" — her lore aside. Marks her as met (drops the self-
    // intro thereafter) and offers a Go-back that REBUILDS her menu (so it comes
    // back to the shorter returning line, not the full introduction).
    if (effect.maraLore) {
      maraMet = true;
      requestAutosave();
      ui.updateDialogContent({
        line: 'When a king reaches past his own borders, it means he doesn’t trust the trouble to anyone within them. Vaelanor’s a long ride, but the coin was good and Vozhik gets restless. And now look at us — waylaid by shrubbery.',
        responses: ['Go back.', 'Leave.'],
        responseEffects: [{ maraMenu: true }, null],
      });
      return true;
    }
    if (effect.maraMenu) { ui.updateDialogContent(buildMaraDialog()); return true; }
    if (effect.maraAccept) {
      startQuest('mara_belongings');
      ui.updateDialogContent({
        line: 'Bless you. The clearing’s east, through the trees — you’ll not miss the thorn-things, nor the chest they’re hoarding. Bring back what’s ours and you’ll have a fair share of it. You have my word.',
        responses: ['Leave.'],
      });
      return true;
    }
    // Honest turn-in: a gold reward, and she INSISTS the player keep the royal
    // summons (the northward-pull hook). The summons is NOT removed.
    if (effect.maraHandOver) {
      if (questStatus('mara_belongings') !== 'active') startQuest('mara_belongings');
      addGold(MARA_REWARD);
      completeQuest('mara_belongings');
      maraToldTruth = true;
      requestAutosave();
      // A second summons (2026-12-18, Danny: you only ever need one). If the
      // player already got Edmund's at the counting house, Mara takes hers back.
      const summonsHeld = inventory.find((e) => e.id === 'royal_summons')?.qty || 0;
      if (summonsHeld >= 2) {
        removeItem('royal_summons', 1, true);
        ui.showGaveItem(ITEMS.royal_summons);
        ui.updateDialogContent({
          line: MARA_TWO_SUMMONS,
          responses: ['I’ll take it to the king.', 'Not yet.'],
          responseEffects: [{ maraKing: true }, { followUp: 'Then keep yours close until you’re ready. Kingsreach isn’t going anywhere, more’s the pity.', noBack: true }],
        });
        return true;
      }
      // 2026-10-13 (Danny): Mara's quest now ends by pointing the player at the
      // king; agreeing starts `visit_the_king`.
      ui.updateDialogContent({
        line: 'Honest to a fault — the world could stand more of your sort. Here, for your trouble. And the summons… no. You keep it. Vozhik and I are in no shape to ride on, and whatever’s festering in Aldermoor won’t wait for us to mend. Take it to Kingsreach yourself. Put it in King Aldric’s hand and tell him Vaelanor answered, just not the way he expected. Will you go?',
        responses: ['I’ll take it to the king.', 'Not yet.'],
        responseEffects: [{ maraKing: true }, { followUp: 'Then keep it close until you’re ready. It’s no use to anyone at the bottom of a Bramblekin’s sack.', noBack: true }],
      });
      return true;
    }
    // Lie and keep everything (the summons included) — still completes the quest.
    if (effect.maraLie) {
      if (questStatus('mara_belongings') !== 'active') startQuest('mara_belongings');
      completeQuest('mara_belongings');
      maraToldTruth = false;
      requestAutosave();
      ui.updateDialogContent({
        line: 'Nothing at all? Ah… a shame, that. Thank you for looking, truly. We’ll manage. But without the summons, the king will think Vaelanor never answered him. If your road takes you north, would you go to Kingsreach and see King Aldric for me? Tell him his summons was stolen on the road, and that we’re coming as soon as we’re able.',
        responses: ['I’ll tell the king.', 'Not yet.'],
        responseEffects: [{ maraKing: true }, { followUp: 'Well, if you change your mind, Kingsreach isn’t going anywhere. Neither, it seems, are we.', noBack: true }],
      });
      return true;
    }
    if (effect.maraKing) {
      startQuest('visit_the_king');
      requestAutosave();
      ui.updateDialogContent({
        line: maraToldTruth === false
          ? 'You’re kinder than I deserve, after losing the thing. Kingsreach sits north of here, under the castle walls. Tell him we’re sorry, and that we’re coming.'
          : 'Thank you. Kingsreach sits north of here, under the castle walls; follow the roads up and you can’t miss the towers. Vozhik will be glad to hear it. Well. Vozhik will be something.',
        responses: ['Leave.'],
      });
      return true;
    }
    // ---- Tidewrack Harbor, C1 (2026-09-02) ----
    if (effect.perrinAccept) {
      startQuest('perrin_feast');
      ui.updateDialogContent({ line: 'Ha! That’s the spirit. Cragclaw eggs and a crimson sailback — bring me both and I’ll have the pot on before you’ve shut the door.', responses: ['Leave.'] });
      return true;
    }
    if (effect.perrinTurnIn) {
      removeItem('queen_cragclaw_eggs', 1, true);
      removeItem('crimson_sailback', 1, true);
      ui.showGaveItem(ITEMS.crimson_sailback);
      craftStart('perrin_stew', 'C1', 1); // it simmers while the player's away (2026-12-02)
      requestAutosave();
      ui.updateDialogContent({ line: 'Look at the colour on that sailback. Into the pot it goes, eggs and all. Now, a proper stew wants time. It has to simmer down slow until the whole harbour can smell it. Come back later, once it’s done.', responses: ['Leave.'] });
      return true;
    }
    if (effect.perrinPickup) {
      if (!craftIsReady('perrin_stew')) {
        ui.updateDialogContent({ line: 'Not yet. Smell that? That’s nearly. Nearly isn’t done. Give it a while longer.', responses: ['Leave.'] });
        return true;
      }
      craftDone('perrin_stew');
      // Reward reworked 2026-10-11 (Danny): a crock of the stew itself plus a
      // Vitality Potion, instead of the old 15 gold.
      addItem('seafood_stew', 1, true);
      addItem('vitality_potion', 1);
      ui.showReceivedItem(ITEMS.seafood_stew);
      completeQuest('perrin_feast');
      ui.updateDialogContent({ line: 'There you are! It’s done. By sundown this whole harbour’ll be crowded round my door with bowls in hand, and for one night nobody’ll be talking about that ship. Here, the first crock’s yours. Don’t mind the smell, everyone says it smells like low tide in a boot. One bowl and you’ll be right as rain. And take this Vitality Potion too. A traveller paid for a winter of suppers with it, and you’ve earned it more than I have. (Received a Vitality Potion.)', responses: ['Leave.'] });
      return true;
    }
    // ---- The Maiden's Grace lockbox: two separate quests (2026-11-23) ----
    // Roderick's c1_lockbox_crown and Wynne's c1_lockbox_wynne. Whoever gets
    // the lockbox completes their quest (started on the spot if it never was);
    // the other's quest, if the player had taken it, FAILS. Roderick then
    // offers c1_crown_coin.
    if (effect.roderickLockboxAccept) {
      startQuest('c1_lockbox_crown');
      ui.updateDialogContent({ line: RODERICK_ACCEPT, responses: ['Leave.'] });
      return true;
    }
    if (effect.wynneLockboxAccept) {
      startQuest('c1_lockbox_wynne');
      ui.updateDialogContent({ line: WYNNE_ACCEPT, responses: ['Leave.'] });
      return true;
    }
    if (effect.giveLockboxToRoderick) {
      const LOCKBOX_RODERICK_GOLD = 25;
      removeItem('lockbox', 1, true);
      lockboxGivenTo = 'roderick';
      if (questStatus('c1_lockbox_crown') === 'none') startQuest('c1_lockbox_crown');
      completeQuest('c1_lockbox_crown');
      failQuest('c1_lockbox_wynne'); // no-op unless the player had taken her quest
      addGold(LOCKBOX_RODERICK_GOLD);
      ui.showGaveItem(ITEMS.lockbox);
      ui.updateDialogContent({
        line: RODERICK_THANKS + ' (Gained ' + LOCKBOX_RODERICK_GOLD + ' gold.) ' + RODERICK_COIN_OFFER,
        responses: ['I’ll carry it.', 'Not right now.'],
        responseEffects: [{ roderickCoinAccept: true }, null],
      });
      return true;
    }
    if (effect.roderickCoinOffer) {
      ui.updateDialogContent({ line: RODERICK_COIN_OFFER, responses: ['I’ll carry it.', 'Not right now.'], responseEffects: [{ roderickCoinAccept: true }, null] });
      return true;
    }
    if (effect.roderickCoinAccept) {
      startQuest('c1_crown_coin');
      addItem('crown_coin_purse', 1, true);
      ui.showReceivedItem(ITEMS.crown_coin_purse);
      ui.updateDialogContent({ line: RODERICK_COIN_GIVEN, responses: ['Leave.'] });
      return true;
    }
    if (effect.giveLockboxToWynne) {
      removeItem('lockbox', 1, true);
      lockboxGivenTo = 'wynne';
      if (questStatus('c1_lockbox_wynne') === 'none') startQuest('c1_lockbox_wynne');
      completeQuest('c1_lockbox_wynne');
      failQuest('c1_lockbox_crown');
      stats.defense += 1;
      ui.showGaveItem(ITEMS.lockbox);
      ui.updateDialogContent({ line: WYNNE_THANKS, responses: ['Leave.'] });
      return true;
    }
    // ---- Garrick Hollowmast's search for Mara (2026-11-23) ----
    if (effect.garrickMenu) { ui.updateDialogContent(buildGarrickDialog()); return true; }
    if (effect.garrickStory) {
      ui.updateDialogContent({ line: GARRICK_STORY, responses: ['I’ll search the ship for her.', 'Not right now.'], responseEffects: [{ garrickAccept: true }, { garrickMenu: true }] });
      return true;
    }
    if (effect.garrickAccept) {
      startQuest('c1_find_mara');
      if (!maraCutlassGiven) {
        maraCutlassGiven = true;
        addItem('cutlass', 1, true);
        ui.showReceivedItem(ITEMS.cutlass);
      }
      ui.updateDialogContent({ line: GARRICK_ACCEPT, responses: ['Leave.'] });
      return true;
    }
    if (effect.garrickThankCutlass) { // rescued before he ever asked: the cutlass is his thanks
      maraCutlassGiven = true;
      addItem('cutlass', 1, true);
      ui.showReceivedItem(ITEMS.cutlass);
      ui.updateDialogContent({ line: GARRICK_LATE_CUTLASS, responses: ['Leave.'] });
      return true;
    }
    // ---- Cairnfolk Cave (B4B, 2026-11-17) ----
    if (effect.kettaMenu) { ui.updateDialogContent(buildKettaDialog()); return true; }
    if (effect.kettaCross) {
      if (kettaPiecesHeld() === KETTA_PIECES.length) {
        ui.updateDialogContent({ line: KETTA_CROSS_HAVE, responses: ['Here are your pieces.', 'Never mind.'], responseEffects: [{ kettaFix: true }, { kettaMenu: true }] });
      } else {
        ui.updateDialogContent({ line: KETTA_CROSS, responses: ['I’ll find the pieces.', 'Never mind.'], responseEffects: [{ kettaAccept: true }, { kettaMenu: true }] });
      }
      return true;
    }
    if (effect.kettaAccept) {
      startQuest('b4b_bridge');
      ui.updateDialogContent({ line: KETTA_ACCEPT, responses: ['Leave.'] });
      return true;
    }
    if (effect.kettaFix) {
      for (const id of KETTA_PIECES) removeItem(id, 1, true);
      ui.showGaveItem(ITEMS.bridge_winch_gear);
      if (questStatus('b4b_bridge') === 'none') startQuest('b4b_bridge');
      completeQuest('b4b_bridge');
      b4bBridgeFixed = true;
      applyB4BState();
      audio.sfx(audio.SFX.door, 0.8);
      requestAutosave();
      ui.updateDialogContent({ line: KETTA_FIX, responses: ['Leave.'] });
      return true;
    }
    if (effect.orlaMenu) { ui.updateDialogContent(buildOrlaDialog(npc)); return true; }
    if (effect.orlaBroth) {
      const back = { responses: ['Go back.', 'Leave.'], responseEffects: [{ orlaMenu: true }, null] };
      if (orlaFedThisVisit) { ui.updateDialogContent({ line: ORLA_ALREADY, ...back }); return true; }
      orlaFedThisVisit = true;
      const healed = healPlayer(stats.healthMax);
      ui.updateDialogContent({ line: healed > 0 ? ORLA_BROTH : ORLA_BROTH_FULL, ...back });
      return true;
    }
    // ---- Matthias Hazelden's chestnuts (C3, 2026-10-10) ----
    if (effect.mateoMenu) { ui.updateDialogContent(buildMateoDialog(true)); return true; }
    if (effect.mateoLecture) {
      const line = MATEO_RHAPSODIES[mateoLectureIndex % MATEO_RHAPSODIES.length];
      mateoLectureIndex++;
      ui.updateDialogContent({
        line,
        responses: ['Tell me another.', 'Please stop.', 'Leave.'],
        responseEffects: [{ mateoLecture: true }, { mateoMenu: true }, null],
      });
      return true;
    }
    if (effect.mateoOffer) {
      ui.updateDialogContent({
        line: `Want? Want is such a grasping word. I wish to gather. Ten chestnuts — ten, the fingers of two hands, the count of a full and honest harvest. With ten I can begin my treatise on the chestnut as the hidden axle of the world. With nine I could only begin a pamphlet, and I refuse to write a pamphlet. Bring me ${MATEO_NEEDED} and I will give you something that deepens the spirit the way a chestnut deepens a stew.`,
        responses: ['Fine. Ten chestnuts.', 'I’d rather not.'],
        responseEffects: [{ mateoAccept: true }, { followUp: 'A pity. The chestnuts will wait. They are very good at waiting. It is, in many ways, their whole point.' }],
      });
      return true;
    }
    if (effect.mateoAccept) {
      // No hints about where the chestnuts are (Danny, 2026-10-10): finding
      // them all is meant to be the challenge.
      startQuest('mateo_chestnuts');
      ui.updateDialogContent({
        line: 'Splendid. Splendid! Ten, then. Bring them to me and you will find me here, among the husks, where I always am. And please — I beg you — do not eat them on the way.',
        responses: ['Leave.'],
      });
      return true;
    }
    if (effect.mateoTurnIn) {
      removeItem('chestnut', MATEO_NEEDED, true);
      addItem('arcana_potion', 1, true);
      ui.showReceivedItem(ITEMS.arcana_potion);
      completeQuest('mateo_chestnuts');
      ui.updateDialogContent({
        line: 'Ten. A full harvest, counted out by honest hands. Take this — an Arcana Potion, brewed by a hedge-witch who owed me for a winter of chestnuts. It will deepen the well of you, the way a good root deepens the soil. Now, if you will excuse me, I have a treatise to begin. Chapter one is on the husk. Chapter two is also on the husk.',
        responses: ['Leave.'],
      });
      return true;
    }
    if (effect.wendellMenu) { ui.updateDialogContent(buildWendellDialog(true)); return true; }
    if (effect.wendellRead) {
      const pages = [...WENDELL_PAGES, questStatus('wendell_quills') === 'completed' ? WENDELL_LAST_DONE : WENDELL_LAST];
      ui.updateDialogContent({
        line: pages[wendellPage++ % pages.length],
        responses: ['Read me another.', 'Let’s talk about something else.', 'Leave.'],
        responseEffects: [{ wendellRead: true }, { wendellMenu: true }, null],
      });
      return true;
    }
    if (effect.wendellThought) {
      ui.updateDialogContent({
        line: WENDELL_THOUGHTS[wendellThought++ % WENDELL_THOUGHTS.length],
        responses: ['What else?', 'Let’s talk about something else.', 'Leave.'],
        responseEffects: [{ wendellThought: true }, { wendellMenu: true }, null],
      });
      return true;
    }
    if (effect.wendellOffer) {
      ui.updateDialogContent({
        line: 'I didn’t stop. The road did. The guards have the king’s road blocked until the princess is found, and they won’t lift a pole for an old man with a notebook. I could bear that if I could write. But my supplies come in by that same road, and there’s a whole crate of quills sitting in a wagon on the wrong side of the barricade. Ink I have. Paper I have. Bring me three good feathers and I’ll cut my own. I’ve a little gold put by, and a magic potion I was saving for somewhere interesting.',
        responses: ['I’ll bring you three feathers.', 'Not right now.'],
        responseEffects: [{ wendellAccept: true }, { wendellMenu: true }],
      });
      return true;
    }
    if (effect.wendellAccept) {
      startQuest('wendell_quills');
      const have = inventory.find((it) => it.id === 'feather')?.qty || 0;
      ui.updateDialogContent(have >= WENDELL_FEATHERS ? buildWendellDialog() : {
        line: 'You will? Splendid! Any bird will do, though I’m partial to a gull. They’re used to travel. I once wrote half a chapter with a crow’s, and it came out terribly gloomy.',
        responses: ['Leave.'],
      });
      return true;
    }
    if (effect.wendellTurnIn) {
      removeItem('feather', WENDELL_FEATHERS, true);
      addItem('magic_potion', 1, true);
      addGold(WENDELL_GOLD);
      completeQuest('wendell_quills');
      ui.showReceivedItem(ITEMS.magic_potion);
      ui.updateDialogContent({
        line: `Oh, look at them! Gull, if I’m any judge, and there’s still a little sea air in them. One to finish the last chapter. One for the chapter after that. And one to keep sharp for the morning they open that road. Here, the gold and the potion, as promised. (You received ${WENDELL_GOLD} gold.)`,
        responses: ['Leave.'],
      });
      return true;
    }
    if (effect.tobyAccept) {
      startQuest('toby_net');
      ui.updateDialogContent({ line: 'You will? Thank you. Three sea bass. The water off the beach is still full of them, even if my net isn’t.', responses: ['Leave.'] });
      return true;
    }
    if (effect.tobyTurnIn) {
      removeItem('sea_bass', 3, true);
      ui.showGaveItem(ITEMS.sea_bass);
      addGold(6);
      completeQuest('toby_net');
      ui.updateDialogContent({ line: 'Three good bass. That’s supper for us and the neighbours besides. It’s not much I can give you, but take it. Whatever tore my net is still out there, mind. Keep your eyes open on the water.', responses: ['Leave.'] });
      return true;
    }
    // ---- Lily Farrow's lost-gull quest (2026-09-10) ----
    if (effect.lilyAccept) {
      startQuest('c1_lily_gull');
      ui.updateDialogContent({ line: 'Really?? Okay — okay. Start by the old lighthouse, that’s where I saw her last. Please hurry?', responses: ['Leave.'] });
      return true;
    }
    // The sad ending: tell her the bird’s probably dead. Fails the quest and
    // stops her chasing the player from here on (she has her answer, however
    // much she didn’t want it).
    if (effect.lilyGiveUp) {
      failQuest('c1_lily_gull');
      stopLilyChase();
      ui.updateDialogContent({ line: '…Oh. I— I see. Thank you for looking, at least. I just… I really thought…', responses: ['Leave.'] });
      return true;
    }
    // The hopeful ending (for now): the quest stays open, feathers and all.
    if (effect.lilyKeepLooking) {
      ui.updateDialogContent({ line: 'You mean it? Okay. Okay! I knew you wouldn’t give up on her.', responses: ['Leave.'] });
      return true;
    }
    // The real happy ending: the gull, alive, handed back. Lily has no money
    // of her own to pay with — just a "mysterious" rock from the beach —
    // which is what actually completes the quest.
    if (effect.lilyTurnIn) {
      const lilyQ = quests.find((q) => q.id === 'c1_lily_gull');
      if (lilyQ && lilyQ.status === 'failed') lilyQ.status = 'active'; // late rescue after giving up
      removeItem('lily_gull', 1, true);
      addItem('mysterious_rock', 1, true);
      ui.showReceivedItem(ITEMS.mysterious_rock);
      completeQuest('c1_lily_gull');
      stopLilyChase();
      ui.updateDialogContent({
        line: 'You found her, you found her, YOU FOUND HER! Thank you thank you THANK YOU! Here — I want you to have this. I found it on the beach and I just KNOW it’s magic, even if Papa says it’s just a rock.',
        responses: ['Leave.'],
      });
      return true;
    }
    // ---- Ysra Nine-Shells's confrontation (2026-09-10) ----
    // Refusing to answer draws steel — no dialog update needed, fightYsra
    // closes this window itself (mirrors fightCampMember's shape).
    if (effect.ysraAttack) {
      fightYsra();
      return;
    }
    if (effect.morvessaAttack) {
      fightMorvessa();
      return;
    }
    if (effect.morrowvaneAttack) {
      fightMorrowvane();
      return;
    }
    if (effect.ysraRefuseGull) {
      ui.updateDialogContent({
        line: 'The gull? That’s mine now — I need her for the ritual. Find your own offering to the tide.',
        responses: ['Leave.'],
      });
      return true;
    }
    // The peaceful (and only non-combat) way to get the gull: pay her off.
    // No fight means no staff/gold drop — a real trade-off against fighting.
    if (effect.ysraOfferGold) {
      if (stats.gold < YSRA_PRICE) {
        audio.sfx(audio.SFX.denied);
        ui.updateDialogContent({
          line: `${YSRA_PRICE} gold, I said — and that’s not it. Come back when your purse is worth my time.`,
          responses: ['Leave.'],
        });
        return true;
      }
      spendGold(YSRA_PRICE);
      const live = world.npcs.find((n) => n.id === 'ysra_nineshells');
      if (live) { live.appeased = true; live.chaseTalk = false; live._chasing = false; }
      // The physical gull sprite in the cave is hers to trade, not the
      // player's to pick up separately — mark it collected so it stops
      // offering itself once she's handed the real item over here.
      const gullSpot = world.interactables.find((it) => it.id === 'c1b_gull');
      if (gullSpot) gullSpot.collected = true;
      addItem('lily_gull', 1, true);
      ui.showReceivedItem(ITEMS.lily_gull);
      ui.updateDialogContent({
        line: '...Fine. FINE. Take the wretched thing — now GET OUT of my cave!',
        responses: ['Leave.'],
      });
      return true;
    }
    // ---- Senna's uneasy Drownweft mention (2026-09-10) ----
    // A passing, half-finished mention that shuts down hard if pressed —
    // deliberate contrast with Aldous's willing, detailed warning (his own
    // chatter entry, c1.js). `prev` captures the chatter-topics menu she was
    // just on so "Go back." returns to it, same pattern as Elowen's blessing.
    if (effect.sennaDrownweftMention) {
      const prev = { line: npc.dialog.line, responses: npc.dialog.responses, responseEffects: npc.dialog.responseEffects };
      ui.updateDialogContent({
        line: 'Just… don’t go wandering near the sea caves after dark. There’s something out there. Something old.',
        responses: ['What is it, exactly?', 'Go back.', 'Leave.'],
        responseEffects: [{ sennaDrownweftRefuse: true }, { goBack: prev }, null],
      });
      return true;
    }
    if (effect.sennaDrownweftRefuse) {
      ui.updateDialogContent({ line: 'No. I’ve said my piece — don’t ask me about her again.', responses: ['Leave.'] });
      return true;
    }
    // Vendor Buy/Sell: swap the response box into the item grid, in place —
    // the dialog window stays open (portrait/name/role untouched), matching
    // how every other in-dialog choice behaves.
    if (effect.playSong) {
      const song = SONGS[effect.playSong];
      if (stats.gold < song.price) {
        audio.sfx(audio.SFX.denied);
        ui.updateDialogContent({ line: SONG_BROKE[effect.playSong], responses: ['Leave.'] });
        return true;
      }
      spendGold(song.price);
      setTimeout(() => startPerformance(effect.playSong), 0);
      return false; // close the dialog; the song takes over
    }
    if (effect.shop) {
      openVendorShop(npc, effect.shop);
      return true; // stay open — we're managing the response box ourselves
    }
    // Bramblekin Chief toll: pay it (deduct the fee, mark paid this visit, step
    // the sentries aside, swap in a parting line).
    if (effect.payToll) {
      spendGold(campToll());
      campTollPaid = true;
      campTollTier++; // next visit costs more
      stepSentriesAside();
      ui.updateDialogContent({
        line: 'Pleasure doing business. The camp’s yours to cross — this once. Wander back through and we’ll dance again.',
        responses: ['Leave.'],
      });
      return true;
    }
    // Draw steel on the Chief — the whole camp turns hostile and a fight with
    // just the Chief begins (his guards join in only if the player then wanders
    // within range of them, per the aggro rules).
    if (effect.drawSteel) {
      fightCampMember(npc.id);
      return; // falsy — ui closes the dialog, then the battle opens
    }
    // Accept the Chief's favor when you can't pay: start the rootweaver-heart
    // quest and get set down just outside the camp so you can go hunt.
    if (effect.acceptFavor) {
      startQuest('rootweaver_favor');
      teleportOutsideCamp();
      return; // falsy — dialog closes
    }
    // Step back out of the camp with the favor still open (no heart yet) — a
    // graceful exit from inside the sealed membrane.
    if (effect.leaveCamp) {
      teleportOutsideCamp();
      return;
    }
    // Hand the Chief the rootweaver heart: complete the favor, take the gold,
    // and earn PERMANENT safe passage (campQuestDone never resets).
    if (effect.turnInHeart) {
      removeItem('rootweaver_heart', 1, true);
      ui.showGaveItem(ITEMS.rootweaver_heart);
      addGold(CAMP_QUEST_REWARD);
      completeQuest('rootweaver_favor');
      campQuestDone = true;
      campTollPaid = true;
      stepSentriesAside();
      requestAutosave(); // persist the permanent-passage flag (set after the mutators above)
      ui.updateDialogContent({
        line: 'A deal’s a deal. The camp’s open to you — for good, this time. Now get out of my firelight.',
        responses: ['Leave.'],
      });
      return true;
    }
    // Mirelle's vegetable run (reworked 2026-11-03) — see MIRELLE_RUNS.
    if (effect.mirelleMenu) { ui.updateDialogContent(buildMirelleDialog()); return true; }
    if (effect.mirelleTakeCrate) {
      const run = MIRELLE_RUNS[mirelleStage - 1];
      addItem('vegetable_crate', 1);
      ui.showReceivedItem(ITEMS.vegetable_crate);
      startQuest('vegetable_delivery'); // no-op after the first leg
      syncMirelleQuestText();
      ui.updateDialogContent({ line: run.thanks, responses: ['Leave.'] });
      return true;
    }
    if (effect.mirelleDecline) {
      ui.updateDialogContent({ line: 'Whenever you’re ready, dear. The crate will keep a day or two.', responses: ['Leave.'] });
      return true;
    }
    // At the tavern: the keeper takes the crate and pays Mirelle's share to
    // the player, to carry back to her.
    if (effect.deliverVegetables) {
      const run = MIRELLE_RUNS[mirelleStage - 1];
      removeItem('vegetable_crate', 1, true);
      ui.showGaveItem(ITEMS.vegetable_crate);
      addGold(run.pay);
      vegetableDeliveredToTavern = true;
      requestAutosave(); // persist the delivery flag (set after the mutators above)
      ui.updateDialogContent({ line: run.keeperLine, responses: ['Leave.'] });
      return true;
    }
    // Back at Mirelle: hand the coin over honestly...
    if (effect.giveMirelleGold) {
      const run = MIRELLE_RUNS[mirelleStage - 1];
      if (stats.gold < run.pay) {
        audio.sfx(audio.SFX.denied);
        ui.updateDialogContent({
          line: `(You count out your purse. You’ve spent some of it, and you’re ${run.pay - stats.gold} gold short of what the tavern paid.)`,
          responses: ['Go back.', 'Leave.'], responseEffects: [{ mirelleMenu: true }, null],
        });
        return true;
      }
      spendGold(run.pay);
      vegetableDeliveredToTavern = false;
      if (mirelleStage < MIRELLE_RUNS.length) {
        mirelleStage += 1;
        syncMirelleQuestText();
        requestAutosave();
        const next = MIRELLE_RUNS[mirelleStage - 1];
        ui.updateDialogContent({
          line: run.honestLine,
          responses: [next.acceptLabel, 'Not right now.'],
          responseEffects: [{ mirelleTakeCrate: true }, { mirelleDecline: true }],
        });
        return true;
      }
      mirelleOutcome = 'honest';
      addItem('vitality_potion', 1);
      ui.showReceivedItem(ITEMS.vitality_potion);
      completeQuest('vegetable_delivery');
      ui.updateDialogContent({ line: run.honestLine, responses: ['Leave.'] });
      return true;
    }
    // ...or pocket it and claim the tavern never paid. Ends the run for good.
    if (effect.lieToMirelle) {
      const run = MIRELLE_RUNS[mirelleStage - 1];
      vegetableDeliveredToTavern = false;
      mirelleOutcome = 'lied';
      completeQuest('vegetable_delivery');
      ui.updateDialogContent({ line: run.lieLine, responses: ['Leave.'] });
      return true;
    }
    // Hand Darius the Moonscale Trout: he pays 20 gold (double its market
    // value) and the fish quest completes.
    if (effect.giveDariusFish) {
      removeItem('rare_fish', 1, true);
      ui.showGaveItem(ITEMS.rare_fish);
      addGold(20);
      completeQuest('rare_fish');
      ui.updateDialogContent({
        line: 'Would you look at that — a Moonscale, big as my forearm! Here, twenty gold, and cheap at the price. You’ve made an old fisherman’s year.',
        responses: ['Leave.'],
      });
      return true;
    }
    // ...or pocket it and claim the tavern stiffed you. Quest completes either
    // way — Mirelle's none the wiser.
    if (effect.lieToMirelle) {
      completeQuest('vegetable_delivery');
      ui.updateDialogContent({
        line: 'Not a copper? That old skinflint. Ah well — thank you for carrying them all the same, dear. Least the stew got made.',
        responses: ['Leave.'],
      });
      return true;
    }
    if (effect.damage) damagePlayer(effect.damage);
    // Hand an item over on turn-in (generic fetch-quest reward, 2026-07-19):
    // removes it and plays the "Gave" reveal, then addGold/completeQuest/
    // followUp below finish the exchange. `heal` is a full/large restore used
    // as a priestess "blessing".
    if (effect.takeItem) { removeItem(effect.takeItem, effect.takeQty ?? 1, true); ui.showGaveItem(ITEMS[effect.takeItem]); }
    // The only health change in the file that goes through no mutator at all,
    // so it needs its own autosave nudge (2026-09-20). Potions get one for free
    // via removeItem; this one had nothing.
    if (effect.heal) { stats.health = Math.min(stats.healthMax, stats.health + effect.heal); ui.updateHud(stats); requestAutosave(); }
    if (effect.startQuest) startQuest(effect.startQuest);
    if (effect.addGold) addGold(effect.addGold);
    if (effect.completeQuest) completeQuest(effect.completeQuest);
    if (effect.grantItem) {
      addItem(effect.grantItem, effect.qty ?? 1);
      ui.showReceivedItem(ITEMS[effect.grantItem]);
      if (effect.thankYou) {
        // Leave-only on purpose: going "back" from here would re-run the
        // one-time grant response. Same reasoning as followUp's noBack.
        ui.updateDialogContent({ line: effect.thankYou, responses: ['Leave.'] });
      }
      return true;
    }
    if (effect.feedCinder) {
      removeItem('apple', 1);
      audio.sfx(audio.DIALOGUE_SFX.cinder); // fed animals make their sound (2026-10-12)
      ui.showGaveItem(ITEMS.apple); // the GAVE reveal
      ui.updateDialogContent({
        line: 'Cinder takes the apple from your palm with enormous delicacy, like a lady accepting a teacup. Then she bites it in half with a crunch you feel in your molars, sprays juice across your boots, and chews with her eyes closed in deep private joy. When she is done she sniffs your other hand, just in case it has been holding out on her.',
        responses: ['Pet Cinder.', 'Leave.'],
        responseEffects: [{ followUp: CINDER_PET_LINE }, null],
      });
      return true;
    }
    if (effect.noApple) {
      audio.sfx(audio.SFX.denied);
      ui.updateDialogContent({
        line: 'Cinder sniffs your empty hand. Then your other hand. Then your pockets, your satchel and, to be thorough, your ear. Finding no apple anywhere, she lets out a long, heavy sigh through her nose — not cross, just quietly let down, which is somehow worse — and rests her chin on your shoulder anyway.',
        responses: ['Leave.'],
      });
      return true;
    }
    // B1's horses (2026-11-15): a carrot or apple each time; GAVE reveal + snort.
    if (effect.feedHorse) {
      const id = effect.feedHorse; const H = HORSES[id];
      if (!horseHas(H.treat)) { audio.sfx(audio.SFX.denied); ui.updateDialogContent({ line: H.none, responses: ['Leave.'] }); return true; }
      removeItem(H.treat, 1);
      audio.sfx(HORSE_SNORT);
      ui.showGaveItem(ITEMS[H.treat]);
      const firstSet = !horsesFed.includes(id);
      if (firstSet) horsesFed = [...horsesFed, id];
      let line = H.fed(ITEMS[H.treat].name.toLowerCase());
      if (firstSet && !horsesLeft().length && questStatus('b1_horse_treats') !== 'completed') line += ' (That’s all three horses fed. Tamsin will want to hear.)';
      ui.updateDialogContent({ line, responses: [H.options[0][0], H.options[1][0], 'Leave.'], responseEffects: [{ followUp: H.options[0][1] }, { followUp: H.options[1][1] }, null] });
      return true;
    }
    if (effect.tamsinMenu) { ui.updateDialogContent(buildTamsinDialog()); return true; }
    if (effect.tamsinOffer) {
      ui.updateDialogContent({ line: TAMSIN_OFFER, responses: ['I’ll see to it.', 'Not right now.'], responseEffects: [{ tamsinAccept: true }, { tamsinMenu: true }] });
      return true;
    }
    if (effect.tamsinAccept) {
      startQuest('b1_horse_treats');
      ui.updateDialogContent({ line: TAMSIN_ACCEPT, responses: ['Leave.'] });
      return true;
    }
    if (effect.tamsinTurnIn) {
      if (questStatus('b1_horse_treats') === 'none') startQuest('b1_horse_treats');
      addGold(TAMSIN_GOLD);
      addItem('health_potion', 1, true);
      ui.showReceivedItem(ITEMS.health_potion);
      completeQuest('b1_horse_treats');
      ui.updateDialogContent({ line: TAMSIN_THANKS, responses: ['Leave.'] });
      return true;
    }
    // Kingsreach's chickens (2026-11-11): a chestnut each. Clucksworth crows
    // about it; Eggatha lays an egg (the RECEIVED reveal shows the egg, since
    // the reveal slot only holds one item).
    if (effect.feedChicken) {
      const id = effect.feedChicken;
      removeItem('chestnut', 1);
      audio.sfx(audio.DIALOGUE_SFX[id]); // fed animals make their sound
      const C = CHICKENS[id];
      let line;
      if (id === 'dame_eggatha') {
        line = C.feedFirst; // only ever reached once: after that she refuses (eggathaDone)
        eggathaFed = true;
        addItem('egg', 1, true);
        ui.showReceivedItem(ITEMS.egg);
      } else {
        line = clucksworthFed ? C.feedAgain : C.feedFirst;
        clucksworthFed = true;
        ui.showGaveItem(ITEMS.chestnut);
      }
      requestAutosave();
      ui.updateDialogContent({ line, responses: [C.options[0][0], C.options[1][0], 'Leave.'], responseEffects: [{ followUp: C.options[0][1] }, { followUp: C.options[1][1] }, null] });
      return true;
    }
    // Dame Eggatha lays ONE egg, ever (2026-11-11, Danny). Offer her another
    // chestnut and she declines it; the chestnut stays in your bag.
    if (effect.eggathaDone) {
      ui.updateDialogContent({ line: CHICKENS.dame_eggatha.done, responses: ['Leave.'] });
      return true;
    }
    if (effect.noChestnut) {
      audio.sfx(audio.SFX.denied);
      ui.updateDialogContent({ line: CHICKENS[effect.noChestnut].noChestnut, responses: ['Leave.'] });
      return true;
    }
    if (effect.orrisFightNow) { startOrrisAmbush(); return true; }
    // Edmund Fairlock closes Roderick's `kingsreach_counting_house` (2026-11-05).
    if (effect.edmundCoin) {
      if (questStatus('c1_crown_coin') === 'active' && inventory.some((e) => e.id === 'crown_coin_purse')) {
        removeItem('crown_coin_purse', 1, true);
        ui.showGaveItem(ITEMS.crown_coin_purse);
        completeQuest('c1_crown_coin');
        if (inventory.some((e) => e.id === 'royal_summons')) {
          // Already carrying a summons (Mara's, from the C4 chest): the Crown's
          // thanks come as two potions instead (2026-12-18, Danny).
          addItem('vitality_potion', 1, true);
          addItem('arcana_potion', 1, true);
          ui.showReceivedItem(ITEMS.vitality_potion);
          ui.updateDialogContent({ line: EDMUND_COIN_HAVE_SUMMONS, responses: ['Leave.'] });
        } else {
          addItem('royal_summons', 1, true);
          ui.showReceivedItem(ITEMS.royal_summons);
          ui.updateDialogContent({ line: EDMUND_COIN_SUMMONS, responses: ['Leave.'] });
        }
      }
      return true;
    }
    if (effect.edmundSettle) {
      if (questStatus('kingsreach_counting_house') === 'active') {
        completeQuest('kingsreach_counting_house');
        addGold(EDMUND_FINDERS_FEE);
      }
      ui.updateDialogContent({ line: EDMUND_SETTLE_LINE, responses: ['Leave.'] });
      return true;
    }
    // Enchanting, simplified 2026-11-04 to weapon -> reagent -> explain +
    // confirm (Danny). Every menu is rebuilt from live inventory at the moment
    // it opens, so a step can never offer something the player no longer has.
    if (effect.orrisMenu) { ui.updateDialogContent(buildOrrisDialog()); return true; }
    if (effect.orrisWeapon) { ui.updateDialogContent(orrisReagentMenu(effect.orrisWeapon)); return true; }
    if (effect.orrisPick) {
      ui.updateDialogContent(orrisExplainMenu(effect.orrisPick.weaponId, effect.orrisPick.reagentId));
      return true;
    }
    if (effect.orrisEnchant) {
      applyEnchant(effect.orrisEnchant.weaponId, effect.orrisEnchant.reagentId);
      return true;
    }
    if (effect.orrisPickup) {
      if (!craftIsReady('orris_enchant')) { ui.updateDialogContent({ line: ORRIS_NOT_YET, responses: ['Leave.'] }); return true; }
      const id = crafts.orris_enchant.item;
      craftDone('orris_enchant');
      if (ITEMS[id]) {
        addItem(id, 1, true);
        audio.sfx(audio.SFX.magic);
        ui.showReceivedItem(ITEMS[id]);
      }
      refreshItemsUi();
      requestAutosave();
      ui.updateDialogContent({ line: ORRIS_CITY_DONE, responses: ['Leave.'] });
      return true;
    }
    // The rock is a LEAD, not a reagent: his marvelling line is unchanged, and
    // as of 2026-09-20 it also starts the Kingsreach quest (once — startQuest
    // no-ops on a quest the player already has).
    // effect.orrisRock is the weapon id the player picked in step 2 (or null
    // when offered on the no-weapon screen); Go back returns to that menu,
    // which no longer lists the rock now that the quest exists.
    if ('orrisRock' in effect) {
      startQuest('kingsreach_rock');
      const back = effect.orrisRock ? { orrisWeapon: effect.orrisRock } : { orrisMenu: true };
      ui.updateDialogContent({
        line: currentSceneId === 'B3' ? ORRIS_ROCK_LINE_CITY : ORRIS_ROCK_LINE,
        responses: ['Go back.', 'Leave.'],
        responseEffects: [back, null],
      });
      return true;
    }
    // ---- The Lakewarden's crossing (C3, 2026-09-20) ----
    if (effect.lakewardenMenu) { ui.updateDialogContent(buildLakewardenDialog()); return true; }
    if (effect.lakewardenFerryOffer) {
      ui.updateDialogContent({
        line: LAKEWARDEN_WARNING,
        responses: ['Pay the fifty gold.', 'Not yet.'],
        responseEffects: [{ lakewardenPayFerry: true }, { lakewardenMenu: true }],
      });
      return true;
    }
    if (effect.lakewardenPayFerry) {
      if (stats.gold < LAKEWARDEN_FARE) {
        audio.sfx(audio.SFX.denied);
        ui.updateDialogContent({
          line: 'Fifty gold, I said. Come back when your purse agrees with me.',
          responses: ['Leave.'],
        });
        return true;
      }
      spendGold(LAKEWARDEN_FARE);
      lakewardenPaid = true; // one-time toll — every crossing after this is free
      setTimeout(startFerry, 120);
      return;
    }
    if (effect.lakewardenFerry) {
      // Deliberately NOT `return true`: the dialog has to close so the crossing
      // is visible. startFerry is deferred a beat so the close animation isn't
      // fighting the first frame of the cutscene (same shape as fightYsra).
      setTimeout(startFerry, 120);
      return;
    }
    if (effect.noCorn) {
      audio.sfx(audio.SFX.denied);
      ui.updateDialogContent({
        line: 'You pat yourself down. No corn. Not so much as a kernel. The thrumhorn watches the entire search with its whole face, from the first hopeful pocket to the last empty one, and when you come up with nothing it keeps watching anyway, in case you were joking. You have never been looked at like this by anything. Nera sells corn, if it helps.',
        responses: ['Leave.'],
      });
      return true;
    }
    if (effect.feedThrumhorn) {
      removeItem('corn', 1);
      const firstTime = !thrumhornFed;
      thrumhornFed = true;
      audio.sfx(audio.DIALOGUE_SFX.thrumhorn); // fed animals make their sound (2026-10-12)
      requestAutosave(); // persist that the thrumhorn's been fed (corn already removed)
      ui.showGaveItem(ITEMS.corn); // the GAVE reveal
      ui.updateDialogContent({
        line: firstTime
          ? 'You offer the corn. The thrumhorn considers it. It considers you. Then, with the serene confidence of an animal that has never once in its life been told no, it takes the corn, most of your sleeve, and makes a determined attempt on the strap of your pack before you can get any of it back. It chews. It swallows. It hums — a deep, rolling, structural sort of hum, the kind you feel in your knees. From somewhere over by the tents, without looking up, a voice says: “She does that.”'
          : 'The thrumhorn spots the corn from an implausible distance and arrives at a speed it has clearly been hiding from everyone. Your sleeve, what is left of it, is taken as a service charge.',
        responses: ['Pet the thrumhorn.', 'Leave.'],
        responseEffects: [{ followUp: THRUMHORN_PET_LINE }, null],
      });
      return true;
    }
    if (effect.tovanAccept) {
      startQuest('c2_thornbacks');
      ui.updateDialogContent({
        line: 'North of the road, past where the grass goes thin, under that rock face. That is where they came from and that is where they went back to. Go careful. They do not bluff and they do not tire.',
        responses: ['Leave.'],
      });
      return true;
    }
    if (effect.tovanTurnIn) {
      if (questStatus('c2_thornbacks') === 'none') startQuest('c2_thornbacks');
      addGold(15);
      addItem('health_potion', 1);
      completeQuest('c2_thornbacks');
      ui.updateDialogContent({
        line: 'All three. I will take your word and I will take it gladly. Here — fifteen, which is most of what we have, and something of Nera\u2019s for the road. It is not what the herd was worth. It is what we have got.',
        responses: ['Leave.'],
      });
      return true;
    }
    if (effect.feedGaffer) {
      removeItem('cabbage', 1);
      gafferHappy = true;
      audio.sfx(audio.DIALOGUE_SFX.gaffer); // fed animals make their sound (2026-10-12)
      requestAutosave(); // persist that Gaffer's been fed (cabbage already removed)
      ui.showGaveItem(ITEMS.cabbage); // the GAVE reveal — mirror of receiving
      ui.updateDialogContent({
        line: 'Gaffer sees the cabbage and goes very still, the way a cat does before it does something regrettable. Then he hits it like a battering ram. Leaves fly. The stalk goes. A small piece of your glove goes. When it is over he looks up at you, chewing, with an expression of total, slightly unhinged devotion. You have a goat now. You did not ask for a goat.',
        responses: ['Pet Gaffer.', 'Leave.'],
        responseEffects: [{ followUp: GAFFER_HAPPY_PET_LINE }, null],
      });
      return true;
    }
    if (effect.noCabbage) {
      audio.sfx(audio.SFX.denied);
      ui.updateDialogContent({
        line: 'You hold out an empty hand. Gaffer looks at it. He looks at you. Then, holding your gaze the entire time, he leans over, takes one slow, deliberate bite out of the fence post, and chews it at you. The message could not be clearer if he had written it down.',
        responses: ['Leave.'],
      });
      return true;
    }
    // ---- Mara Hollowmast's rescue (C1D, 2026-09-12; corrected 2026-09-12 —
    // miremen attack not mutiny, she can climb but is hurt, no sheath/father
    // mention, an explicit accept/refuse choice over the cutlass, and no
    // cutscene — see finalizeMaraHollowmastRescue() above) ----
    if (effect.maraHollowmastStory) {
      ui.updateDialogContent({
        line: MARA_HOLD_STORY,
        responses: ['Garrick sent me. Let’s get you home.', 'Leave.'],
        responseEffects: [{ maraHollowmastThanks: true }, null],
      });
      return true;
    }
    if (effect.maraHollowmastThanks) {
      const hasCutlass = inventory.some((it) => it.id === 'cutlass') || Object.values(equipment).includes('cutlass');
      ui.updateDialogContent(hasCutlass ? {
        line: MARA_HOLD_SEES_CUTLASS,
        responses: ['Offer her the cutlass back.', 'Let’s go.'],
        responseEffects: [{ maraHollowmastOffer: true }, { maraHollowmastGo: true }],
      } : {
        line: MARA_HOLD_THANKS,
        responses: ['Let’s go.'],
        responseEffects: [{ maraHollowmastGo: true }],
      });
      return true;
    }
    if (effect.maraHollowmastOffer) {
      finalizeMaraHollowmastRescue();
      ui.updateDialogContent({ line: MARA_HOLD_KEEP_IT, responses: ['Leave.'] });
      return true;
    }
    if (effect.maraHollowmastGo) {
      finalizeMaraHollowmastRescue();
      ui.updateDialogContent({ line: MARA_HOLD_LEAVES, responses: ['Leave.'] });
      return true;
    }
    // A demon royal's last word before the fight (2026-11-20): the only
    // response closes the dialog, and the close starts the battle.
    if (effect.demonLeave) { demonLeave(npc); return true; }
    if (effect.demonLine) {
      ui.updateDialogContent({ line: effect.demonLine, responses: ['Fight.'], responseEffects: [null] });
      return true;
    }
    if (effect.message) ui.toast(effect.message);
    if (effect.followUp) {
      // NPC replied to the player's response — offer at least "Go back."
      // (restores the options they came from) and "Leave.". Effects that
      // must not be re-runnable set noBack: true (e.g. Brenna's quest
      // accept, where going back would show the already-answered offer).
      const prev = { line: npc.dialog.line, responses: npc.dialog.responses, responseEffects: npc.dialog.responseEffects };
      // Nested chatter (see chatterEffect): the follow-up questions come first.
      const more = effect.more || [];
      const responses = [...more.map((c) => c.q), ...(effect.noBack ? ['Leave.'] : ['Go back.', 'Leave.'])];
      const responseEffects = [...more.map(chatterEffect), ...(effect.noBack ? [null] : [{ goBack: prev }, null])];
      ui.updateDialogContent({ line: effect.followUp, responses, responseEffects });
      return true;
    }
  }

  const GAFFER_HAPPY_PET_LINE = 'Gaffer leans into your hand and bleats contentedly. His beard smells of cabbage and questionable decisions.';

  // Gaffer's dialog is built dynamically instead of via quest variants —
  // it depends on session state (fed or not) and inventory (holding corn),
  // not on a quest. Unfed with corn in your bag: a "Feed Gaffer some corn."
  // option appears (and petting still bites). Once fed, he's a friend for
  // life: petting is safe and the flavor text warms up.
  function buildGafferDialog(npc) {
    if (gafferHappy) {
      return {
        line: 'Gaffer looks up mid-chew, ears flopping. For a goat, the expression is downright friendly.',
        responses: ['Pet Gaffer.', 'Leave.'],
        responseEffects: [{ followUp: GAFFER_HAPPY_PET_LINE }, null],
      };
    }
    // 2026-10-12 (Danny): Gaffer wants CABBAGE now, and the feed option is
    // always on the list (the thrumhorn pattern) so a player can discover it.
    // Unfed, petting still bites.
    const hasCabbage = inventory.some((it) => it.id === 'cabbage');
    return {
      line: npc.dialog.line,
      responses: ['Pet Gaffer.', 'Feed Gaffer a cabbage.', 'Leave.'],
      responseEffects: [
        { damage: 1, message: 'Gaffer nips you! -1 health.' },
        hasCabbage ? { feedGaffer: true } : { noCabbage: true },
        null,
      ],
    };
  }

  // ---- The Lakewarden's ferry, C3 (2026-09-20; fare reworked 2026-09-24/25) --
  // He originally stated a fare (a silver lotus) that couldn't yet be obtained
  // — the lotus glade is still walled off by forest — so he relented and rowed
  // anyway after a warning (2026-09-20). 2026-09-24: that was replaced with an
  // actual flat 50-gold fee (LAKEWARDEN_FARE) instead of waiting on the lotus.
  // 2026-09-25 (Danny: "charge a 50 gold fee one time, then take players back
  // and forth to the temple as necessary"): the fee is now ONE-TIME, tracked by
  // `lakewardenPaid` — see buildLakewardenDialog below. **When the lotus lands,
  // a real fare-item gate can replace `lakewardenPaid` in `lakewardenFerryOffer`
  // below.**
  //
  // The crossing is a real animated cutscene, driven off the frame loop's dt
  // in `updateFerry()` — NOT an NPC routine that gets polled for arrival. That
  // is deliberate: Mara Hollowmast's cutscene worked that way, froze the game,
  // and was scrapped (2026-09-12, round 3). This one has no dependency on
  // steering, collision or pathfinding: it lerps three sprites between two
  // hard-coded poses on a timer and cannot fail to finish.
  //
  // Poses per side. `raft`/`warden` are where those two sit at rest; `ride` is
  // where the player stands on the raft; `land` is the dock point they step
  // on and off at. The player always rides the raft's DOCK-FACING half at the
  // destination, so stepping off is a clean straight line; boarding passes the
  // Lakewarden, which reads as squeezing past the ferryman.
  const FERRY_DOCKS = {
    mainland: {
      raft: { x: 1545, y: 1302 }, warden: { x: 1528, y: 1300 },
      ride: { x: 1583, y: 1318 }, land: { x: 1432, y: 1305 },
    },
    island: {
      raft: { x: 1920, y: 1302 }, warden: { x: 1903, y: 1300 },
      ride: { x: 1958, y: 1318 }, land: { x: 2030, y: 1300 },
    },
  };
  // ~7.3s end to end. The crossing itself is 375px in 4.2s (~89px/s), which is
  // deliberately slower than the player's own 130px/s walk — a man poling a
  // raft should not outpace walking — but not so slow that going back and
  // forth becomes a chore.
  const FERRY_PHASES = [
    { name: 'settle', s: 0.35 }, // a beat after the dialog closes, before anything moves
    { name: 'board',  s: 1.20 }, // player steps from the dock onto the raft
    { name: 'cross',  s: 4.20 }, // raft + Lakewarden + player glide across
    { name: 'land',   s: 1.20 }, // player steps off onto the far dock
    { name: 'rest',   s: 0.35 }, // a beat before control comes back
  ];
  const FERRY_BOB = 3; // px of vertical sway on the raft mid-crossing

  let ferrySide = 'mainland'; // which dock the raft (and the Lakewarden) is at — persisted
  // The 50-gold fare is a ONE-TIME toll (2026-09-25, Danny: "charge a 50 gold
  // fee one time, then take players back and forth to the temple as
  // necessary") — once true, buildLakewardenDialog stops asking for gold on
  // the mainland side (the island-side return trip was always free).
  let lakewardenPaid = false;
  let ferry = null;           // the live crossing: { from, to, phase, t, startPlayer, walking }

  function lakewardenNpc() { return world.npcs.find((n) => n.id === 'lakewarden'); }
  function ferryRaft() { return world.props.find((pr) => pr.sprite.includes('lakewarden_raft')); }

  // Put the raft + the Lakewarden at whichever dock the save says, without any
  // animation. Called on every fresh build of C3 (enterScene), the same way
  // revealOrrisIfRescued re-applies Orris's state.
  function applyFerrySide() {
    const pose = FERRY_DOCKS[ferrySide] || FERRY_DOCKS.mainland;
    const raft = ferryRaft();
    if (raft) { raft.x = pose.raft.x; raft.y = pose.raft.y; }
    const lw = lakewardenNpc();
    if (lw) { lw.x = pose.warden.x; lw.y = pose.warden.y; }
  }

  function startFerry() {
    const lw = lakewardenNpc();
    const raft = ferryRaft();
    if (!lw || !raft) return; // not on C3 somehow — fail closed rather than lock the player
    const from = ferrySide === 'island' ? 'island' : 'mainland';
    const to = from === 'mainland' ? 'island' : 'mainland';
    ferry = {
      from, to, phase: 0, t: 0, walking: false,
      startPlayer: { x: world.player.x, y: world.player.y },
    };
  }

  // He comes to YOU (2026-10-10, Danny: "travel back and forth to whichever
  // dock the player is standing on" — otherwise the player can be stranded on
  // the shore the raft isn't at). Walking onto the dock the raft ISN'T at
  // sends him poling over EMPTY: same timed lerp as a real crossing, but the
  // board/land phases are skipped and the player is never moved or locked, so
  // they just wait on the dock (or wander off) while he comes. Checked every
  // frame on C3 from the frame loop.
  const FERRY_CALL_RANGE = 170; // px from a dock's landing point that counts as "on the dock"
  function maybeCallFerry() {
    if (ferry || currentSceneId !== 'C3') return;
    const lw = lakewardenNpc(), raft = ferryRaft();
    if (!lw || !raft) return;
    const other = ferrySide === 'island' ? 'mainland' : 'island';
    const land = FERRY_DOCKS[other].land;
    if (Math.hypot(world.player.x - land.x, world.player.y - land.y) > FERRY_CALL_RANGE) return;
    ferry = { from: ferrySide === 'island' ? 'island' : 'mainland', to: other, phase: 0, t: 0, walking: false, empty: true };
    ui.toast('The Lakewarden sees you on the dock and poles his raft across to meet you.');
  }

  // Smoothstep, so the raft eases off the dock and settles against the far one
  // instead of starting and stopping dead.
  const ease = (u) => u * u * (3 - 2 * u);
  const lerp = (a, b, u) => a + (b - a) * u;

  function updateFerry(dt) {
    if (!ferry) return;
    const A = FERRY_DOCKS[ferry.from], B = FERRY_DOCKS[ferry.to];
    const p = world.player, lw = lakewardenNpc(), raft = ferryRaft();
    if (!lw || !raft) { // scene swapped out mid-crossing
      if (ferry.empty) ferrySide = ferry.to; // he still gets where he was going
      ferry = null; return;
    }

    ferry.t += dt;
    let phase = FERRY_PHASES[ferry.phase];
    // An empty crossing (he's coming to fetch the player) only poles across.
    const skip = (ph) => ferry.empty && ph && (ph.name === 'board' || ph.name === 'land');
    while (phase && (ferry.t >= phase.s || skip(phase))) {
      if (skip(phase)) { ferry.phase += 1; phase = FERRY_PHASES[ferry.phase]; continue; }
      ferry.t -= phase.s;
      ferry.phase += 1;
      phase = FERRY_PHASES[ferry.phase];
    }
    if (!phase) { finishFerry(); return; }

    const u = ease(Math.min(1, ferry.t / phase.s));
    ferry.walking = false;

    if (phase.name === 'settle') {
      // hold everything at the near dock
    } else if (phase.name === 'board') {
      p.x = lerp(ferry.startPlayer.x, A.ride.x, u);
      p.y = lerp(ferry.startPlayer.y, A.ride.y, u);
      p.rotation = Math.atan2(A.ride.y - ferry.startPlayer.y, A.ride.x - ferry.startPlayer.x) - Math.PI / 2;
      ferry.walking = true;
    } else if (phase.name === 'cross') {
      const bob = Math.sin(ferry.t * 2.2) * FERRY_BOB;
      raft.x = lerp(A.raft.x, B.raft.x, u);   raft.y = lerp(A.raft.y, B.raft.y, u) + bob;
      lw.x = lerp(A.warden.x, B.warden.x, u); lw.y = lerp(A.warden.y, B.warden.y, u) + bob;
      if (!ferry.empty) {
        p.x = lerp(A.ride.x, B.ride.x, u);      p.y = lerp(A.ride.y, B.ride.y, u) + bob;
        // Face the way the raft is going, so the player isn't riding backwards.
        p.rotation = (B.raft.x > A.raft.x ? -1 : 1) * (Math.PI / 2);
      }
    } else if (phase.name === 'land') {
      raft.x = B.raft.x; raft.y = B.raft.y;
      lw.x = B.warden.x; lw.y = B.warden.y;
      p.x = lerp(B.ride.x, B.land.x, u);
      p.y = lerp(B.ride.y, B.land.y, u);
      p.rotation = Math.atan2(B.land.y - B.ride.y, B.land.x - B.ride.x) - Math.PI / 2;
      ferry.walking = true;
    } else if (phase.name === 'rest') {
      if (!ferry.empty) { p.x = B.land.x; p.y = B.land.y; }
    }
    if (ferry.empty) return; // the player is walking freely — leave their state alone
    // Keep the walk-flip mirroring running while the player is actually
    // stepping (world.update zeroes both every frame while input is locked).
    p.moving = ferry.walking;
    p.walkTimer = ferry.walking ? p.walkTimer + dt : 0;
  }

  function finishFerry() {
    const to = ferry.to;
    const empty = ferry.empty;
    ferry = null;
    ferrySide = to;
    applyFerrySide();
    if (empty) { requestAutosave(); return; }
    const pose = FERRY_DOCKS[to];
    world.player.x = pose.land.x;
    world.player.y = pose.land.y;
    world.player.moving = false;
    world.player.walkTimer = 0;
  }

  // ---- The Lakewarden's dialogue (state-built: which shore he's on) ----------
  const LAKEWARDEN_GREETING = 'Far enough, traveller. You have come to the end of the dock, and most who come this far only ever look. I am the Lakewarden. This water is mine to keep and the crossing with it, and I do not row for the asking.';
  const LAKEWARDEN_TEMPLE = 'The Temple of Aeluna. A sanctuary, once — dawn and moonlight and doors that were never shut, and the sick who were carried up those steps walked back down them whole. Then evil found its way in, and it did not leave when the temple’s people did. Those who survived did the only thing left to do: they tore the river out of its old bed and let the water climb until the temple stood alone on its stone, moated in on every side. I am the one charged with keeping it that way — with making certain that whatever still moves in those halls stays on that side of the water, and never finds its way to yours. That is the whole of my title, traveller. Not warden of the lake. Warden of what the lake is holding back.';
  const LAKEWARDEN_WARNING = 'You want to go where I have spent my whole charge keeping people out of. That is your business once you are past this dock, not mine. But you will hear this first, because I will only say it once. What overran that temple never left it — it only went quiet, and quiet things get patient with enough years to practice. Keep to the stone. Do not go below. And when you want off that island, come back to this dock and call for me — I will not come looking for you. Now. I do not pole a raft across open water for strangers out of the goodness of my heart, not at my age. Fifty gold, and I will take you across. Not a copper less.';
  const LAKEWARDEN_ISLAND = 'The stones are that way. Mind what I told you. I will be here when you want off — I am always here.';
  const LAKEWARDEN_FARE = 50;
  const LAKEWARDEN_UNWORTHY = 'No. Only the worthy may cross to that island, and I have seen nothing yet to tell me you are one of them. Do not take it hard. Most who stand where you are standing are not, and most of them are still alive because of it.';
  // Shown on the mainland side once LAKEWARDEN_FARE has already been paid once
  // (2026-09-25) — the fee is a one-time toll, not a per-crossing charge.
  const LAKEWARDEN_RETURN_MAINLAND = 'Back on my dock again. No charge this time, traveller — I said I’d take you across, and a Lakewarden’s word is the one thing that water hasn’t worn down yet. Climb aboard when you’re ready. Mind yourself in there, same as before.';

  // ---- Captain Alys Stoneward (B4, 2026-10-16) ----
  // Her ordinary lines + chatter come from b4.js. While the player carries
  // King Aldric's royal summons (Mara Vellorne's, from C4) she gets one more
  // option: she reads the seal and points them at the castle. No quest state
  // changes here; the visit_the_king turn-in still belongs to the castle.
  const ABENA_SUMMONS_LINE = 'That is the king\u2019s own seal. So you are expected, then. Go west to Kingsreach and up to the castle, and show that at the gate. And keep it close. There are people in that camp who would pay a great deal for a piece of paper that gets them past a soldier.';
  function buildAbenaDialog(npc) {
    const d = withChatter(npc.dialog, npc);
    if (!inventory.some((it) => it.id === 'royal_summons')) return d;
    const responses = [...d.responses];
    const effects = d.responseEffects ? [...d.responseEffects] : responses.map(() => null);
    const at = Math.max(0, responses.length - 1);
    responses.splice(at, 0, 'Show her the royal summons.');
    effects.splice(at, 0, { followUp: ABENA_SUMMONS_LINE });
    return { ...d, responses, responseEffects: effects };
  }

  // Sir Bastian Crowe at the keep doors (B2, 2026-11-17). With the royal
  // summons in the bag he notes the player's name for the chamberlain; the
  // keep stays shut (visit_the_king has no turn-in until the King's scene).
  // ---- Sir Bastian Crowe guards the keep doors (B2, 2026-12-19, Danny) ----
  // He stops the player whenever they step into the covered gate passage (the
  // chaseTalk aggroZone in b2.js). Until they hand him a royal summons the
  // keep doors won't open. After that he stands aside by the doors (the south
  // edge of the passage), stops intercepting, and the doors open. The visit_the_king
  // quest stays active: the summons is for the king, Bastian only checks it.
  const BASTIAN_STOP = 'Halt. Sir Bastian Crowe, captain of the Kingsguard. No one is to see the king without a royal summons. Not today, not for anyone. If you have one, show me. If not, turn around. …Wait. You look familiar. Were you one of the royal guard, once?';
  const BASTIAN_FAMILIAR = 'I thought so. You had the east doors, years back, before they made me captain. Good at it, too. It changes nothing, mind. Old faces don’t get past me any easier than new ones. No summons, no king.';
  const BASTIAN_STOP_AGAIN = 'You again. The answer hasn’t changed: no summons, no king. Turn around.';
  const BASTIAN_GIVEN = 'The king’s own seal. (He takes the royal summons and reads it twice.) Very well. You are expected, though nobody saw fit to tell me. Go on in, and mind your manners before the king.';
  const BASTIAN_AFTER = 'The king is expecting you. Go on in. I have my eye on you all the same.';
  const BASTIAN_ASIDE = { x: 2230, y: 1525 }; // the passage's south edge, beside the keep doors
  let bastianStopped = false; // session only: a shorter line after the first stop
  function applyBastianState() {
    const b = world.npcs.find((n) => n.id === 'bastian_crowe');
    if (!b || !keepSummonsGiven) return;
    b.chaseTalk = false; b._chasing = false;
    b.patrol = [{ ...BASTIAN_ASIDE }, { ...BASTIAN_ASIDE }]; b.patrolIndex = 0;
  }
  function buildBastianDialog(npc) {
    if (keepSummonsGiven) return withChatter({ line: BASTIAN_AFTER, responses: ['Leave.'] }, npc);
    const line = bastianStopped ? BASTIAN_STOP_AGAIN : BASTIAN_STOP;
    bastianStopped = true;
    let d = withChatter({ line, responses: ['Leave.'] }, npc);
    if (line === BASTIAN_STOP) {
      const fx = d.responseEffects ? [...d.responseEffects] : d.responses.map(() => null);
      d = { ...d, responses: ['I was, once.', ...d.responses], responseEffects: [{ followUp: BASTIAN_FAMILIAR }, ...fx] };
    }
    if (!inventory.some((it) => it.id === 'royal_summons' && it.qty > 0)) return d;
    const effects = d.responseEffects ? [...d.responseEffects] : d.responses.map(() => null);
    return { ...d, responses: ['Give him the royal summons.', ...d.responses], responseEffects: [{ bastianSummons: true }, ...effects] };
  }

  // Dame Rosalind Oakhart (B2) thinks the player looks familiar (2026-12-21, Danny).
  // Asked the first time you speak to her each session.
  const ROSALIND_FIRST = 'Dame Rosalind Oakhart, Kingsguard. Move along, unless you have business at the castle. …Hold on. I know your face. Were you one of the royal guard, once?';
  const ROSALIND_FAMILIAR = 'I knew it. The east doors, the winter the river froze. You had the night watch and never once nodded off on it, which made you rare. The king could use more like you now. Mind yourself out there.';
  const ROSALIND_AGAIN = 'Back again. You still stand like you’re on the night watch. What is it?';
  let rosalindAsked = false;
  function buildRosalindDialog(npc) {
    if (rosalindAsked) return withChatter({ line: ROSALIND_AGAIN, responses: ['Leave.'] }, npc);
    rosalindAsked = true;
    const d = withChatter({ line: ROSALIND_FIRST, responses: ['Leave.'] }, npc);
    const fx = d.responseEffects ? [...d.responseEffects] : d.responses.map(() => null);
    return { ...d, responses: ['I was, once.', ...d.responses], responseEffects: [{ followUp: ROSALIND_FAMILIAR }, ...fx] };
  }

  // Namira and the demon/undead regalia (2026-12-21, Danny): shown Kazharoth's
  // crown or Morvessa's diadem, she can feel the Ithrel in it but can't draw it
  // out herself; she'll meet the player at the Collegium at Wyrmcrest
  // (namira_regalia, no turn-in until Wyrmcrest is built).
  const REGALIA_IDS = ['kazharoth_crown', 'morvessas_diadem'];
  function regaliaHeld() { return REGALIA_IDS.filter((id) => inventory.some((it) => it.id === id && it.qty > 0)); }
  function regaliaLine(held) {
    const both = held.length > 1;
    const what = both ? 'Kazharoth’s crown AND Morvessa’s diadem' : held[0] === 'kazharoth_crown' ? 'the crown of Kazharoth' : 'Morvessa’s diadem';
    return `Where did you get ${both ? 'those' : 'that'}? No, put ${both ? 'them' : 'it'} down. Gently. That’s ${what}. (She doesn’t touch ${both ? 'either' : 'it'}.) There’s Ithrel set deep in the metal, and it’s awake, I can feel it from here. And it’s far beyond me. I can’t lift it out, not with what I have in this shop. I’m going up to the Collegium at Wyrmcrest soon. Meet me there and bring ${both ? 'them' : 'it'}. With the Collegium’s wards and its old tools we can draw the Ithrel out, and set its magic in you.`;
  }
  function withRegalia(d) {
    const held = regaliaHeld();
    if (!held.length || d.responses[d.responses.length - 1] !== 'Leave.') return d;
    const label = held.length > 1 ? 'Show her the crown and the diadem.' : held[0] === 'kazharoth_crown' ? 'Show her Kazharoth’s crown.' : 'Show her Morvessa’s diadem.';
    const fx = d.responseEffects ? [...d.responseEffects] : d.responses.map(() => null);
    const at = d.responses.length - 1;
    const back = { ...d };
    return { ...d, responses: [...d.responses.slice(0, at), label, 'Leave.'], responseEffects: [...fx.slice(0, at), { namiraRegalia: true, back }, null] };
  }

  // ---- Castle Aldermoor court (2026-12-19, Danny) ----
  // King Aldric (B2B) doesn't recognize the player at first; "Introduce yourself."
  // and he remembers them from his guard, asks after the farm, tells what has
  // happened and begs them to find his daughter (find_the_princess). Introducing
  // completes visit_the_king if it's active. Once the quest is given, Namira and
  // then Dame Elspeth walk over (chaseTalk over the whole hall), each with her own
  // quest. Godfrey (B2D) wants a rat catcher; Skitter (C1) takes the job and moves
  // into the basement. Cecily (B2C) is plain scene data plus chatter.
  const KING_DAZED = '(The king doesn’t look up.) Another petitioner. Whatever it is, the chamberlain can hear it. I have nothing left to give anyone.';
  const KING_RECOGNIZE = '(He looks up, and for a moment the years fall off him.) Wait. I know that face. You stood guard at these very doors, one of mine, and the steadiest of them. Then you laid down your sword for a quiet life on a farm. How have you been? Is the quiet life all you hoped it would be?';
  const KING_STORY = 'Good. Someone in this kingdom should have some peace. (His face falls.) You’ll have heard by now. Six winters ago the fever took my Seraphine. Now my daughter is gone, taken in the night by my own court wizard, Cassian Vey, a man I trusted for thirty years. I sent twenty of my best riders after her. Only one came back. I had stopped hoping. And then you walked in.';
  const KING_PLEA = 'Find her. Bring my daughter home. I have no army left to send, only you. You served me once, and I have no right to ask it of you now. But I am asking. Please.';
  const KING_THANKS = 'Thank you. Thank you. Go carefully, and bring her home. Whatever you need from this castle is yours.';
  const KING_WAIT = 'I understand. I won’t command it. I’ll be here. I’m always here now.';
  const KING_DECIDE = 'You came back. Have you decided?';
  const KING_WAITING = 'Any word of my daughter? …No. Not yet. Forgive me. I ask everyone who walks through those doors.';
  const KING_DONE = 'You brought her home. There is nothing I could give you that would be enough. Thank you.';
  function buildKingDialog() {
    if (!kingIntroduced) return { line: KING_DAZED, responses: ['Introduce yourself.', 'Leave.'], responseEffects: [{ kingIntro: true }, null] };
    const q = questStatus('find_the_princess');
    if (q === 'none') return { line: KING_DECIDE, responses: ['I’ll find her.', 'Not yet.'], responseEffects: [{ kingAccept: true }, { kingWait: true }] };
    if (q === 'completed') return { line: KING_DONE, responses: ['Leave.'] };
    return { line: KING_WAITING, responses: ['Leave.'] };
  }

  const NAMIRA_WAITING = 'I’ve come to see the king. Something about this whole business doesn’t add up, and he needs to hear it from someone who actually knew Cassian Vey. He isn’t seeing anyone, so I wait.';
  const NAMIRA_PLEA = 'You spoke to him. Good. He’ll listen to you. I studied with Cassian Vey, the court wizard, at the Collegium at Wyrmcrest, up in the mountains north-west of here. I’ve known him twenty years. He would never do this. Never. Something doesn’t add up.';
  const NAMIRA_ASK = 'I need eyes. They won’t let me wander the castle, but you can walk where you like now. Look around, her rooms upstairs most of all. Anything out of place, anything that shouldn’t be there. Then come and tell me.';
  const NAMIRA_THANKS = 'Thank you. I’ll be right here.';
  const NAMIRA_LATER = 'Then I’ll keep waiting. I’m good at it by now.';
  const NAMIRA_LOOKING = 'Anything yet? Her rooms are upstairs. Look closely.';
  const NAMIRA_CLUE_ASK = 'You’re back. Did you find anything?';
  const NAMIRA_SYMBOL = 'A circle in chalk, ringed with symbols, and someone tried to scrub it away? Describe them again. (She listens, and goes very still.) I don’t know it. That frightens me more than anything else you could have said. It isn’t anything we were taught at the Collegium, not in twenty years. I need the Collegium’s library. Meet me at Wyrmcrest, and we’ll find out what happened in that room.';
  const NAMIRA_GO = 'Good. I’ll close up the Lantern and go ahead of you. The Collegium is up in the mountains north-west of the castle. Don’t be long.';
  const NAMIRA_REOFFER = 'That symbol. I can’t stop thinking about it. Will you meet me at the Collegium at Wyrmcrest?';
  const NAMIRA_SOON = 'I’ll see you at Wyrmcrest. Don’t be long.';
  let namiraAskedOnce = false; // session only: skip the long plea the second time
  function buildNamiraCastleDialog() {
    if (questStatus('find_the_princess') === 'none') return { line: NAMIRA_WAITING, responses: ['Leave.'] };
    if (!namiraApproached) { namiraApproached = true; requestAutosave(); applyCastleResidents('B2B'); }
    const c1 = questStatus('namira_clues'), c2 = questStatus('namira_wyrmcrest');
    if (c1 === 'none') {
      if (namiraAskedOnce) return { line: NAMIRA_ASK, responses: ['I’ll look around.', 'Not right now.'], responseEffects: [{ namiraAccept: true }, { namiraLater: true }] };
      namiraAskedOnce = true;
      return { line: NAMIRA_PLEA, responses: ['What do you need?'], responseEffects: [{ namiraHelp: true }] };
    }
    if (c1 === 'active') {
      if (!namiraClueFound) return { line: NAMIRA_LOOKING, responses: ['Leave.'] };
      return { line: NAMIRA_CLUE_ASK, responses: ['I found a symbol drawn on the princess’s floor.', 'Leave.'], responseEffects: [{ namiraClue: true }, null] };
    }
    if (c2 === 'none') return { line: NAMIRA_REOFFER, responses: ['I’ll meet you there.', 'Not yet.'], responseEffects: [{ namiraWyrmcrest: true }, { namiraLater: true }] };
    return { line: NAMIRA_SOON, responses: ['Leave.'] };
  }

  const ELSPETH_WAITING = 'Dame Elspeth Varrick, Knight of the Crown. I rode north with the king’s riders, and I came back alone. I’ve told him what I can, but he hasn’t been able to hear all of it yet. So I wait until he can.';
  const ELSPETH_STORY = 'You’re the one he asked. Then you should hear it from me, not from rumor. We took the north passage into the mountains, then turned east. A blizzard came down on us, worse than any I’ve known, as if the cold itself was against us. Then something attacked us in the snow. I never saw it. Not once. Not who, not what. I barely got out, and I came back to tell the king.';
  const ELSPETH_ASK = 'I don’t know. That’s what eats at me. Nineteen good knights, and I left them in the snow. If you go north… find them. Find out what happened to them. Please.';
  const ELSPETH_GRATEFUL = 'Thank you. Whatever you find, come and tell me. Even if the news is bad.';
  const ELSPETH_LATER = 'I understand. It isn’t a small thing to ask. I’ll be here.';
  const ELSPETH_AGAIN = 'If you’re going north, I’d ask one thing of you. Find my companions, or find out what became of them.';
  const ELSPETH_ACTIVE = 'Any sign of them? …No. Keep your blade close up there. Whatever found us in that snow didn’t want to be seen.';
  const ELSPETH_THANKS = 'You found them. I’d give you anything for that, and I’m ashamed to say I have nothing to give. A knight’s thanks will have to do. You have all of mine.';
  const ELSPETH_ROAM = [
    { do: 'goto', x: 800, y: 1580 }, { do: 'wait', s: 5, face: Math.PI / 2 }, { do: 'goto', x: 1550, y: 1580 }, { do: 'goto', x: 2300, y: 1580 },
    { do: 'wait', s: 4 }, { do: 'goto', x: 2300, y: 1400 }, { do: 'goto', x: 1550, y: 1400 }, { do: 'goto', x: 800, y: 1400 }, { do: 'wait', s: 4, face: Math.PI / 2 },
  ];
  let elspethToldOnce = false; // session only
  function buildElspethDialog() {
    if (questStatus('find_the_princess') === 'none') return { line: ELSPETH_WAITING, responses: ['Leave.'] };
    if (!elspethApproached) { elspethApproached = true; requestAutosave(); applyCastleResidents('B2B'); }
    const q = questStatus('elspeth_companions');
    if (q === 'completed') return { line: ELSPETH_THANKS, responses: ['Leave.'] };
    if (q === 'active') return { line: ELSPETH_ACTIVE, responses: ['Leave.'] };
    const line = elspethToldOnce ? ELSPETH_AGAIN : ELSPETH_STORY;
    elspethToldOnce = true;
    return { line, responses: ['What happened to the others?'], responseEffects: [{ elspethOthers: true }] };
  }

  const GODFREY_HELLO = 'Ah, a new face! Come in, come in, mind the pots. Godfrey Honeyhorn, royal cook. Hungry? You look hungry. Everyone looks hungry to me.';
  const GODFREY_RATS = '(He glances round and lowers his voice.) Rats. In the pantry, in the cellar, bold as you like. I can’t tell the chamberlain, she’d never let me hear the end of it. And the king, with everything he’s carrying? A cook who can’t keep rats out of his own kitchen? I’d die of shame. If you happened to know a rat catcher, someone who can keep quiet about it…';
  const GODFREY_ACCEPT = 'Bless you! Quietly, mind. Not a word upstairs.';
  const GODFREY_LATER = 'No, no, of course. Not a word to anyone, mind!';
  const GODFREY_WAITING = 'Any luck finding a rat catcher? Quietly, mind. One of them ran right across my bread board this morning.';
  const GODFREY_SKITTER_HERE = 'There you are! That little Rootkin of yours turned up with a sack of traps, and the pantry’s been quiet ever since. Have you come to hear me say thank you?';
  const GODFREY_REWARD = 'Thank you, friend, truly. Here, from my own stores, one of every vegetable I’ve got. Don’t tell the chamberlain I gave them away. (Gained a carrot, a cabbage and an ear of corn.)';
  const GODFREY_AFTER = 'Not a whisker in the pantry since Skitter came. And he eats like a horse. I love him for it.';
  function buildGodfreyDialog(npc) {
    const q = questStatus('godfrey_rats');
    if (q === 'completed') return withChatter({ line: GODFREY_AFTER, responses: ['Leave.'] }, npc);
    if (q === 'active' && skitterInCastle) return { line: GODFREY_SKITTER_HERE, responses: ['I found you a rat catcher.', 'Leave.'], responseEffects: [{ godfreyTurnIn: true }, null] };
    const d = withChatter({ line: q === 'active' ? GODFREY_WAITING : GODFREY_HELLO, responses: ['Leave.'] }, npc);
    if (q === 'active') return d;
    const effects = d.responseEffects ? [...d.responseEffects] : d.responses.map(() => null);
    return { ...d, responses: [...d.responses.slice(0, -1), 'Anything troubling you?', 'Leave.'], responseEffects: [...effects.slice(0, -1), { godfreyRats: true }, null] };
  }

  const SKITTER_YES = 'The CASTLE? Castle Aldermoor? Rats with royal manners! Yes! Yes, yes, yes. I’ll pack my traps. Tell the cook Skitter Nabbins is coming!';
  const SKITTER_PACKING = 'Packing, packing! The good traps, the better traps, and the trap I don’t talk about. I’ll be at the castle by the time you get there, you’ll see.';
  function withSkitterJob(d) {
    if (skitterHired && !skitterInCastle) return { line: SKITTER_PACKING, responses: ['Leave.'] };
    if (questStatus('godfrey_rats') !== 'active' || skitterHired) return d;
    const effects = d.responseEffects ? [...d.responseEffects] : d.responses.map(() => null);
    return { ...d, responses: ['The castle cook needs a rat catcher. Want the job?', ...d.responses], responseEffects: [{ skitterHire: true }, ...effects] };
  }

  function applyCastleResidents(id) {
    const find = (nid) => world.npcs.find((n) => n.id === nid);
    if (id === 'B2B') {
      const kq = questStatus('find_the_princess') !== 'none';
      const nam = find('namira_castle'), els = find('elspeth_varrick');
      if (nam) {
        nam.defeated = namiraLeft;
        nam.chaseTalk = kq && !namiraApproached && !namiraLeft;
        if (!nam.chaseTalk) nam._chasing = false;
      }
      if (els) {
        els.chaseTalk = kq && namiraApproached && !elspethApproached;
        if (!els.chaseTalk) els._chasing = false;
        if (elspethApproached && els.routine !== ELSPETH_ROAM) { els.routine = ELSPETH_ROAM; els.routineIndex = 0; els.timer = 0; }
      }
    }
    if (id === 'B2C') {
      const clue = world.interactables.find((i) => i.id === 'b2c_chalk_circle');
      if (clue) clue.inactive = !(questStatus('namira_clues') === 'active' && !namiraClueFound);
    }
    if (id === 'B2D') { const sk = find('skitter_castle'); if (sk) sk.defeated = !skitterInCastle; }
    if (id === 'B3') { const nk = find('nkemi_vesper'); if (nk) nk.defeated = namiraLeft; }
    if (id === 'C1') { const sk = find('skitter_nabbins'); if (sk) sk.defeated = skitterInCastle; }
  }

  // The chalk circle under the princess's rug (B2C), Namira's clue.
  function openClue(item) {
    namiraClueFound = true;
    item.inactive = true;
    requestAutosave();
    ui.openDialog({
      id: item.id, name: 'Chalk Marks', role: '', noPortrait: true,
      dialog: { line: 'Half hidden under the edge of the rug, someone has drawn a circle on the floor in chalk, ringed with symbols you don’t recognize. Someone has tried hard to scrub it away, and not quite managed. You fix the shape in your memory for Namira.', responses: ['Step back.'] },
    }, null, () => {});
  }
  // A note on the door when its owner has moved away (2026-12-19).
  function doorNoteNear() {
    const p = world.player;
    const near = (d) => Math.hypot(d.x - p.x, d.y - p.y) < 79;
    if (currentSceneId === 'B3' && namiraLeft && near({ x: 407, y: 1404 })) return 'A note is pinned to the door of the Violet Lantern: “Closed. Gone north to the Collegium at Wyrmcrest. — N. Vesper”';
    if (currentSceneId === 'C1' && skitterInCastle && near({ x: 1235, y: 1793 })) return 'A sign is nailed to the shed door, in very large letters: “GONE TO THE CASTLE. ROYAL RAT CATCHER NOW. RATS BEWARE.”';
    return null;
  }

  function buildLakewardenDialog() {
    // Still poling over to fetch the player (2026-10-10) — finish that first.
    if (ferry) {
      return { line: 'Patience, traveller. Let me tie off before you start climbing aboard.', responses: ['Leave.'] };
    }
    if (ferrySide === 'island') {
      return {
        line: LAKEWARDEN_ISLAND,
        responses: ['Take me back across.', 'Leave.'],
        responseEffects: [{ lakewardenFerry: true }, null],
      };
    }
    // The temple isn't finished (2026-10-20, Danny), so he won't take anyone
    // across yet: asking gets "only the worthy". The fare/warning path
    // (lakewardenFerryOffer -> lakewardenPayFerry) is left in place, unused —
    // point the first response back at { lakewardenFerryOffer: true } to reopen it.
    return {
      line: LAKEWARDEN_GREETING,
      responses: ['Will you take me across?', 'What stands across the water?', 'Leave.'],
      responseEffects: [{ followUp: LAKEWARDEN_UNWORTHY }, { followUp: LAKEWARDEN_TEMPLE }, null],
    };
  }

  // ---- Orris Fenwick: the caravan-rest ambush, then enchanting (2026-09-18) --
  // Orris sits `hidden` on C2's road until the player crosses his talkRange,
  // which fires world.pendingApproach -> openNpcDialog -> buildOrrisDialog.
  // Before the rescue that returns the ambush cry and arms a timer; the fight
  // then starts on its own. Danny's spec: a total ambush, no way to decline.
  // The two faces of Orris: mid-robbery, and afterwards. openNpcDialog spreads
  // the live npc, so swapping `portrait` on the instance is all it takes.
  const ORRIS_PORTRAIT_AMBUSH = 'assets/images/orris_fenwick_1.png';
  const ORRIS_PORTRAIT_SAFE = 'assets/images/orris_fenwick_2.png';

  // ---- Cairnfolk Cave (B4B, 2026-11-17) ----
  // Ketta Slatebrook keeps the chasm bridge, and keeps it broken: she took the
  // middle span apart so nothing crosses from the frozen side. Asking to cross
  // gets you her quest (b4b_bridge): bring back the winch gear, the iron pins
  // and the haul rope she threw down the side tunnels. Handing them over opens
  // the world gate 'b4b_bridge' (the span is drawn and stops blocking).
  const KETTA_PIECES = ['bridge_winch_gear', 'bridge_pins', 'bridge_rope'];
  const KETTA_GREET = 'Don’t touch the winch. Don’t touch the rails. Ketta Slatebrook. I keep this bridge, such as it is. It hasn’t carried anyone across in a hundred years.';
  const KETTA_WHY = 'Because someone took it apart long before my time. The middle span folds up, and whoever did it pulled the pins, stripped the winch gear, cut the haul rope and scattered the lot through the deep tunnels. Nobody wrote down why. I’m putting it back together, just in case we ever need it. Whether anyone should actually use it is another question.';
  const KETTA_OTHER = 'The upper galleries. Nobody’s set foot over there in living memory, and now they’re frozen solid. A season ago the frost came down out of the mountain, and there’s something moving in it. Things that go tink, tink, tink against the ice. Whoever took my bridge apart knew something was over there. I’d dearly like to know what.';
  const KETTA_CROSS = 'Cross? ...You actually mean it. You’re mad, you know that? Well, I want her working anyway, in case we ever need to get across in a hurry. Or back. The winch gear, the iron pins and the haul rope are out there somewhere, scattered through the tunnels below us. Bring me all three and I’ll set the span. What you do with it after that is your business. I’d think hard about it.';
  const KETTA_CROSS_HAVE = 'Cross? ...Wait. Is that the winch gear? And the pins? And the haul rope? Nobody’s seen those in a hundred years, and you just walk in carrying them. That’s either very clever or very worrying. Hand them over, then, and I’ll set the span. What you do with it after that is your business. I’d think hard about it.';
  const KETTA_ACCEPT = 'They’ll be below us, down the root tunnel where it gets hot. Watch yourself down there, Hagen says it’s gone bad. Don’t come back missing anything, I’ve only got the one bridge.';
  const KETTA_FIX = 'You found all of it. Fine. Fine! Give me a minute. (She seats the pins, fits the gear to the winch and runs the rope, and the middle span comes down across the chasm with a long wooden groan.) There. First time in a hundred years. She’ll hold. I still don’t know if we should be glad.';
  const KETTA_AFTER = 'She’s down and she’s holding. If you cross, go carefully. If you hear tink, tink, tink, run. Don’t stop to wave.';
  function kettaPiecesHeld() { return KETTA_PIECES.filter((id) => inventory.some((it) => it.id === id && it.qty > 0)).length; }
  function buildKettaDialog() {
    const st = questStatus('b4b_bridge');
    const other = { followUp: KETTA_OTHER };
    if (st === 'completed') return { line: KETTA_AFTER, responses: ['What’s on the other side?', 'Leave.'], responseEffects: [other, null] };
    if (st === 'active') {
      const n = kettaPiecesHeld();
      if (n === KETTA_PIECES.length) {
        return { line: 'You’re back, and you’re carrying something heavy. Tell me that’s the winch gear.', responses: ['Here are your pieces.', 'What’s on the other side?', 'Leave.'], responseEffects: [{ kettaFix: true }, other, null] };
      }
      const line = n === 0
        ? 'Still alive? Good. The winch gear, the iron pins and the haul rope. All three, or the span stays up.'
        : `You’ve got ${n} of the three pieces. The span needs all of them. I need the winch gear, the iron pins and the haul rope.`;
      return { line, responses: ['What’s on the other side?', 'Leave.'], responseEffects: [other, null] };
    }
    return {
      line: KETTA_GREET,
      responses: ['Why doesn’t it work?', 'What’s on the other side?', 'I want to cross the bridge.', 'Leave.'],
      responseEffects: [{ followUp: KETTA_WHY }, other, { kettaCross: true }, null],
    };
  }
  // The rebuilt span: open the gate on the live World (also on every B4B entry,
  // so a fresh World built from a save matches). Dessa only runs up once.
  function applyB4BState() {
    if (currentSceneId !== 'B4B' || !world) return;
    if (b4bBridgeFixed) world.openGates.add('b4b_bridge');
    if (dessaMet) { const d = world.npcs.find((n) => n.id === 'dessa_flintmere'); if (d) { d.chaseTalk = false; d._chasing = false; } }
  }
  // Dessa Flintmere, eight, runs straight up to the first visitor in a year.
  const DESSA_FIRST = 'A VISITOR! You’re a real one, right? From up top? Ma said nobody comes down anymore, and I said somebody will, and you came! I’m Dessa! Dessa Flintmere! Do you want to see my bird? I carved it. It’s a bird. Mostly.';
  const DESSA_AGAIN = 'You came back! Do you want to know something? I know loads of things. Ask me anything. Ask me two things.';
  function buildDessaDialog(npc) {
    const first = !dessaMet;
    if (first) {
      dessaMet = true;
      const live = world.npcs.find((n) => n.id === 'dessa_flintmere');
      if (live) { live.chaseTalk = false; live._chasing = false; }
      requestAutosave();
    }
    return withChatter({ line: first ? DESSA_FIRST : DESSA_AGAIN, responses: ['Leave.'] }, npc);
  }
  // Hagen Ironshale (B4C, 2026-11-20): the foreman of the lower works runs over
  // the first time he sees the player (chaseTalk, like Dessa), then goes back
  // to wandering his chamber.
  const HAGEN_FIRST = 'Oi! You there! Stop! What in the deep are you doing down here? Didn’t anyone up top tell you? This level’s shut. Lava’s been seeping up through the floor, and the fire-things came with it. Bats with burning wings, little floating embers, and worse further down. We’ve had to stop all work and pull everyone out. I’m Hagen Ironshale. I run the lower works, or I did. Now I mostly stand here and keep folk away from it.';
  const HAGEN_AGAIN = 'Still here? I can’t stop you, I suppose. Keep to the upper tunnels if you’ve any sense, and if something starts to glow, don’t wait to see what it is.';
  function buildHagenDialog(npc) {
    const first = !hagenMet;
    if (first) {
      hagenMet = true;
      const live = world.npcs.find((n) => n.id === 'hagen_ironshale');
      if (live) { live.chaseTalk = false; live._chasing = false; }
      requestAutosave();
    }
    return withChatter({ line: first ? HAGEN_FIRST : HAGEN_AGAIN, responses: ['Leave.'] }, npc);
  }
  // ---- Brigid Fallow, B2's north gate (2026-12-02, Danny) ----
  // The first time the player heads up the north road she runs over and warns
  // them off (chaseTalk + aggroZone in b2.js); then she just paces her post.
  const BRIGID_FIRST = 'Hold it! Not that way. That road runs north into the mountains, and nobody goes up it now. When the princess was taken, the king sent his guards up that road to search for her. Twenty of them, the best we had. Only one came back, and she won’t say what she saw up there. I can’t stop you. But I’m telling you it’s dangerous, and I’d rather not be the one who watched you go.';
  const BRIGID_AGAIN = 'Hands where I can see them, feet on the road. You know what I think of that north road. I won’t say it twice.';
  function buildBrigidDialog(npc) {
    const first = !brigidMet;
    if (first) {
      brigidMet = true;
      const live = world.npcs.find((n) => n.id === 'brigid_fallow');
      if (live) { live.chaseTalk = false; live._chasing = false; }
      requestAutosave();
    }
    return withChatter({ line: first ? BRIGID_FIRST : BRIGID_AGAIN, responses: ['Leave.'] }, npc);
  }
  // Orla Gravelmoot's broth: a full heal, once per visit.
  const ORLA_BROTH = 'Here, love. Mushroom broth, hot, with a bit of root in it for the strength. Drink it all. (You feel warm right through, and your wounds stop aching.)';
  const ORLA_BROTH_FULL = 'You’re hale enough already, but nobody leaves my table hungry. Drink up. (It’s good broth. It tastes like nice dirt.)';
  const ORLA_ALREADY = 'You’ve had your bowl, and I’ve the whole cave to feed. Come back another time and there’ll be more.';
  function buildOrlaDialog(npc) {
    const base = withChatter(resolveNpcDialog(npc, isQuestReady), npc);
    const at = base.responses.length - 1; // before the trailing "Leave."
    const responses = [...base.responses]; const effects = base.responseEffects ? [...base.responseEffects] : responses.map(() => null);
    responses.splice(at, 0, 'Could I have some broth?');
    effects.splice(at, 0, { orlaBroth: true });
    return { ...base, responses, responseEffects: effects };
  }

  // ---- Arlen Talwyn, Kingsreach's east gate (B3, 2026-11-05) ----
  // The first time the player comes near, he steps out and stops them (the
  // chaseTalk contact in world.js opens this). Opening it once sets arjunMet
  // and switches chaseTalk off, so after that he only stands guard and talks
  // when spoken to. The royal summons adds its own line.
  const ARJUN_KING = 'His daughter is gone. The court wizard, Cassian Vey, took the princess out of the castle and vanished with her, and nobody has seen either of them since. The king sent twenty riders after them. Only one came back. He hasn\u2019t left the keep since, and he hasn\u2019t opened its doors to anyone.';
  const ARJUN_ALERT = 'Because nobody knows what the wizard will do next. If he could walk out of the castle with the princess, he could walk back in. So the roads are sealed, the gates are watched, and every stranger gets a long look. No offense meant. You\u2019re a stranger.';
  const ARJUN_SUMMONS = 'That\u2019s the king\u2019s own seal. So you\u2019re expected, or somebody is. The castle\u2019s at the west end of the high street. Show that at the gate, and keep it out of sight until you do. There are people in this city who\u2019d trade a great deal for a paper that opens doors.';
  const ARJUN_PASS = 'Then pass, and welcome to Kingsreach. Keep your blade sheathed inside the walls and we\u2019ll get along fine.';
  function buildArjunDialog(npc) {
    const first = !arjunMet;
    if (first) {
      arjunMet = true;
      const live = world.npcs.find((n) => n.id === 'arjun_talwar');
      if (live) { live.chaseTalk = false; live._chasing = false; }
      requestAutosave();
    }
    const responses = ['Why is the king so upset?', 'Why are the guards on high alert?'];
    const effects = [{ followUp: ARJUN_KING }, { followUp: ARJUN_ALERT }];
    if (inventory.some((it) => it.id === 'royal_summons')) {
      responses.push('Show him the royal summons.');
      effects.push({ followUp: ARJUN_SUMMONS });
    }
    if (first) { responses.push('I\u2019m only passing through.'); effects.push({ followUp: ARJUN_PASS, noBack: true }); }
    else { responses.push('Leave.'); effects.push(null); }
    const line = first
      ? 'Halt! State your business in Kingsreach. ...Sorry. Habit. They moved me off the King\u2019s Road to watch this gate, and my orders came with me: everyone gets stopped, everyone gets asked.'
      : 'Still here, still watching the road. Go on through. The city\u2019s yours, as long as you behave in it.';
    return { line, responses, responseEffects: effects };
  }

  // ---- Corporal Adwin Thornwick, West Kingsreach's south gate (B1, 2026-11-15) ----
  // Same shape as Arlen at the east gate: the first time the player comes near
  // he steps up and stops them (chaseTalk); opening it once sets adeMet and
  // switches chaseTalk off. He watches the coast road, since the Maiden's Grace
  // came into Tidewrack crawling with miremen.
  const ADE_CITY = 'The princess is gone. The court wizard, Cassian Vey, took her out of the castle and vanished, and of the twenty riders the king sent after them, only one came back. Since then every gate in Kingsreach is doubled and every stranger gets a long look. Today, that’s you.';
  const ADE_COAST = 'Because of what’s been coming up from the coast. A ship drifted into Tidewrack a while back with its crew gone and miremen in the hold. I’d rather ask a hundred honest travellers their business than wave through one thing that walked up out of the sea.';
  const ADE_SUMMONS = 'The king’s seal. Well. That’s not something I see every day at this gate. The castle’s east of here, through the castle town. Keep that paper close and show it to the guard at the keep, nobody else.';
  const ADE_PASS = 'Then go on through. West Kingsreach is quiet, mostly. Stables to the west, the forge up north, and the temple’s the blue dome. Stay out of the graveyard after dark. Ask anyone why.';
  // ---- Lady Maelis Graymantle and the way into the Land of the Dead (2026-11-30, Danny) ----
  // Maelis stands in the west mausoleum's doorway (B1). While the player carries
  // Osric's silver locket she asks if they are a friend of the dead; giving her
  // the locket completes osric_locket, she says "Come with me." and fades into
  // the mausoleum when the window closes (by any route). After that she is gone
  // for good (maelisGone, persisted) and the mausoleum's door interactable
  // (b1_mausoleum, `inactive` until then) leads down to B1B.
  const MAELIS_ASK = 'The skeleton’s head turns, slow as a door on a rusted hinge. The cold light in her eyes settles on you, then drops to your pack, as if something in it is calling to her. Her jaw works, and a voice like wind through a crack in a tomb says: ...You carry something of his. ...Are you a friend of the dead?';
  const MAELIS_TAKES = 'You hold out the silver locket. Her finger bones close around it, and the cold light in her eyes flares bright. ...Osric. ...He kept it. All this time, he kept it. She holds it to the place where her heart was. ...A friend of the dead, then. ...The way below is mine to keep, and the dead down there do not rest. ...Come with me.';
  function applyMaelisState() {
    const m = world.npcs.find((n) => n.id === 'maelis_graymantle');
    if (m && maelisGone) { m.defeated = true; m.proximityTalk = false; }
    const door = world.interactables.find((it) => it.id === 'b1_mausoleum');
    if (door) door.inactive = !maelisGone;
  }
  function vanishMaelis() {
    const m = world.npcs.find((n) => n.id === 'maelis_graymantle');
    if (m && !m.defeated && !m.atHome) {
      m.proximityTalk = false;
      m.alpha = 1;
      m.fading = 'out'; // world.js fades her out (FADE_S) and stops drawing her
    }
    const door = world.interactables.find((it) => it.id === 'b1_mausoleum');
    if (door) door.inactive = false;
    audio.sfx(audio.SFX.door);
    ui.toast('Maelis drifts back into the mausoleum. The door stands open behind her.');
  }
  function buildMaelisDialog(npc) {
    if (inventory.some((e) => e.id === 'osric_locket')) {
      return {
        line: MAELIS_ASK,
        responses: ['Give her the silver locket.', 'Who are you?', 'Back away slowly.'],
        responseEffects: [
          { maelisLocket: true },
          { followUp: 'The jaw grinds. Dust sifts from the empty sockets. ...Maelis. ...Maelis Graymantle. The finger does not waver from you for a moment.' },
          null,
        ],
      };
    }
    return npc.dialog;
  }

  function buildAdeDialog(npc) {
    const first = !adeMet;
    if (first) {
      adeMet = true;
      const live = world.npcs.find((n) => n.id === 'ade_thornwick');
      if (live) { live.chaseTalk = false; live._chasing = false; }
      requestAutosave();
    }
    const responses = ['What’s happened in the city?', 'Why watch the coast road?'];
    const effects = [{ followUp: ADE_CITY }, { followUp: ADE_COAST }];
    if (inventory.some((it) => it.id === 'royal_summons')) {
      responses.push('Show him the royal summons.');
      effects.push({ followUp: ADE_SUMMONS });
    }
    if (first) { responses.push('Just passing through.'); effects.push({ followUp: ADE_PASS, noBack: true }); }
    else { responses.push('Leave.'); effects.push(null); }
    const line = first
      ? 'Hold there. You came up the coast road? Then you’ll answer a question or two before you go any further. Corporal Thornwick, King’s Guard. Nothing personal, I stop everyone.'
      : 'Still standing here, still watching that road. You’re fine to pass. You’ve got an honest face, for someone who walks into caves for a living.';
    return { line, responses, responseEffects: effects };
  }

  // ---- Edmund Fairlock, the counting house (B3, 2026-11-05) ----
  // His ordinary dialog + chatter, with one extra opening response while
  // Roderick Vane's `kingsreach_counting_house` is active.
  const EDMUND_FINDERS_FEE = 10;
  const EDMUND_SETTLE_LINE = 'The Maiden\u2019s Grace lockbox? Recovered? Oh, that is a whole column I can close. Let me just... yes. Here. The Crown pays a finder\u2019s fee on recovered goods, and for once I actually have the coin to pay it. (Gained ' + EDMUND_FINDERS_FEE + ' gold.)';
  // 2026-11-23: Roderick's Bag of Crowns (c1_crown_coin) is delivered here
  // too; Edmund rewards it with a royal summons (or, if the player already
  // carries one, a fee).
  const EDMUND_COIN_SUMMONS = 'From Roderick Vane? A hundred crowns, and the seal unbroken. Do you know how rare that is? Most of what’s sent to this office arrives lighter than it left. The Crown notices loyalty, and so do I. Here: a royal summons, with my mark on it. Take it up to the castle. The king has need of people who can be trusted. (Received a Royal Summons.)';
  const EDMUND_COIN_HAVE_SUMMONS = 'From Roderick Vane? A hundred crowns, and the seal unbroken. I’d have written you a summons to the castle for this, but I see you already carry one. Then take these from the Crown’s own stores instead. One to strengthen the body, one to deepen the well. Loyal hands should be strong hands. (Received a Vitality Potion and an Arcana Potion.)';
  function buildEdmundDialog(npc) {
    const base = withChatter(resolveNpcDialog(npc, isQuestReady), npc);
    const add = [], eff = [];
    if (questStatus('c1_crown_coin') === 'active' && inventory.some((e) => e.id === 'crown_coin_purse')) { add.push('Roderick Vane sent these crowns for the counting house.'); eff.push({ edmundCoin: true }); }
    if (questStatus('kingsreach_counting_house') === 'active') { add.push('Roderick Vane sends word: the lockbox is settled.'); eff.push({ edmundSettle: true }); }
    if (!add.length) return base;
    return {
      ...base,
      responses: [...add, ...base.responses],
      responseEffects: [...eff, ...(base.responseEffects || base.responses.map(() => null))],
    };
  }

  function orrisNpc() { return world.npcs.find((n) => n.id === 'orris_fenwick'); }

  // Reveal him as an ordinary NPC: visible, second portrait, no longer
  // buttonholing, free to wander. Called on victory and on any entry to C2 with
  // orrisRescued already set.
  function revealOrris() {
    const o = orrisNpc();
    if (!o) return;
    o.hidden = false;
    o.proximityTalk = false;
    o._talkArmed = false;
    o.portrait = ORRIS_PORTRAIT_SAFE;
  }
  function revealOrrisIfRescued() {
    if (orrisRescued) revealOrris();
    if (orrisDeparted) hideOrris();
  }
  // Gone for good once he's enchanted something (he's moving on to Kingsreach).
  // `hidden` = not drawn, not talkable, no collision, not moving.
  function hideOrris() {
    const o = orrisNpc();
    if (!o) return;
    o.hidden = true;
    o.proximityTalk = false;
  }

  function startOrrisAmbush() {
    const o = orrisNpc();
    if (o) o.hidden = false; // they're all over him now — show him for the fight
    ui.closeDialog();
    startBattle(['highwayman_a', 'highwayman_b'], (result) => {
      if (result === 'victory') {
        orrisRescued = true;
        revealOrris();
        // Back to Orris once the spoils screen is done — the thank-you IS the
        // hand-off, so it shouldn't wait for the player to walk over and talk.
        setTimeout(() => { const n = orrisNpc(); if (n) openNpcDialog(n); }, 700);
      } else if (result === 'fled') {
        // He's still being robbed. Hide him again and re-arm, so coming back
        // down the road runs the whole ambush a second time.
        const n = orrisNpc();
        if (n) { n.hidden = true; n._talkArmed = false; }
      }
    }, 'assets/images/forest_background.jpg');
  }

  // THE AMBUSH DIALOG. Danny's spec: the player cannot run, flee, or close the
  // window — the ONLY way out is the one response, which starts the fight.
  // `lockDialog` tells ui.js to ignore Escape while this is open (see
  // dialogKey), and there is no timer and no second response, so the fight is
  // the only exit that exists.
  function buildOrrisAmbushDialog() {
    const o = orrisNpc();
    if (o) o.portrait = ORRIS_PORTRAIT_AMBUSH;
    return {
      line: 'You there — YES, you, do not walk on, do not — these two have my cart and my tools and one of them has a knife against my ribs and is making a point of letting me feel it. I have nothing worth this. I have told them. They do not care. Please.',
      responses: ['Draw your weapon.'],
      responseEffects: [{ orrisFightNow: true }],
      lockDialog: true,
    };
  }

  // ---- Enchanting -----------------------------------------------------------
  // A weapon qualifies only if it does nothing but damage (items.js's
  // isEnchantable — Mara's Cutlass is out, its bonusDamageVs disqualifies it),
  // and the reagent has to be in the player's bag. Both lists are built off
  // live inventory, so the conversation can never offer something that isn't
  // there. The enchanted weapon is a separate catalog id: remove the plain one,
  // add the variant, and re-equip if the plain one was in hand.
  //
  // The chosen weapon + reagent ride INSIDE the response effects through the
  // whole conversation ({ orrisPick: { weaponId, reagentId } } and so on)
  // rather than in a module-level "pending" holder, so backing out of a menu
  // or walking away mid-flow can't leave a half-made selection lying around.

  function enchantableWeaponsHeld() {
    return inventory.filter((it) => isEnchantable(ITEMS[it.id])).map((it) => ITEMS[it.id]);
  }
  function reagentsHeld() {
    return Object.values(ENCHANTS).filter((e) => inventory.some((it) => it.id === e.reagentId));
  }

  // The conversation runs WEAPON -> REAGENT -> EXPLAIN + CONFIRM -> done
  // (simplified 2026-11-04, Danny). He opens by asking what you'd like
  // enchanted; the first menu is the plain weapons in the bag (isEnchantable —
  // nothing already enchanted or carrying another modifier). Picking one asks
  // what to bind into it, listing only the reagents actually held. Picking a
  // reagent gets a plain-spoken explanation of what the weapon will do (snare,
  // poison — no numbers) and a yes/no. Yes enchants it, and he leaves for
  // Kingsreach. Every menu is rebuilt from live inventory when it opens.
  function buildOrrisDialog() {
    if (!orrisRescued) return buildOrrisAmbushDialog();
    // One blade on the bench at a time (2026-12-02): while he's working, the
    // only business is asking after it.
    if (craftOrdered('orris_enchant')) {
      const name = ITEMS[crafts.orris_enchant.item]?.name || 'blade';
      return {
        line: craftIsReady('orris_enchant')
          ? `There you are! Your ${name} has been sitting on my bench looking pleased with itself for days.`
          : `Ah! Your ${name} is on the bench. One blade at a time, I\u2019m afraid \u2014 bindings sulk if you crowd them.`,
        responses: ['Is my weapon ready?', 'Leave.'],
        responseEffects: [{ orrisPickup: true }, null],
      };
    }
    const weapons = enchantableWeaponsHeld();
    const responses = [];
    const effects = [];
    for (const w of weapons) {
      responses.push(`My ${w.name}.`);
      effects.push({ orrisWeapon: w.id });
    }
    // No plain weapon means step 2 can't be reached, so the rock (normally a
    // step-2 option) is offered here instead — otherwise a player carrying it
    // without a plain weapon could never get the Kingsreach quest.
    if (!weapons.length && orrisRockOffered()) {
      responses.push('Show him the strange rock.');
      effects.push({ orrisRock: null });
    }
    responses.push('Leave.');
    effects.push(null);
    if (currentSceneId === 'B3') {
      const free = orrisEnchants === 0;
      const cityLine = weapons.length
        ? (free
          ? 'You found me! Welcome to the workshop. I still owe you, so the first one is free. So: what would you like enchanted?'
          : 'Welcome back to the workshop! I have to charge now, I\u2019m afraid \u2014 reagents, candles, rent \u2014 but only for my time. So: what would you like enchanted?')
        : 'You found me! The bench is set up. Bring me something plain and honest that only knows how to be sharp, and we\u2019ll see what it can learn.';
      return { line: cityLine, responses, responseEffects: effects };
    }
    // On the Windmarch road (C2), once the highwaymen are beaten (2026-12-07,
    // Danny): no enchanting out here any more. He thanks the player, asks them
    // to visit his Kingsreach workshop, and promises the first enchantment free
    // (orrisEnchants === 0 makes the fee 0). He leaves the moment this closes.
    if (!orrisDeparted) { orrisDeparted = true; orrisLeaving = true; requestAutosave(); }
    return { line: ORRIS_THANKS, responses: ['Leave.'] };
  }

  // Lily Farrow's rock is NOT a reagent (2026-09-19) — it's a lead. It sits in
  // the step-2 list (2026-11-04, Danny) while the player carries it and hasn't
  // yet been given the Kingsreach quest; once the quest exists it drops off.
  function orrisRockOffered() {
    return inventory.some((it) => it.id === 'mysterious_rock') && questStatus('kingsreach_rock') === 'none';
  }

  // Step 2 — what to bind into the chosen weapon. Only reagents in the bag,
  // plus the strange rock (see orrisRockOffered).
  function orrisReagentMenu(weaponId) {
    const wName = ITEMS[weaponId].name;
    const reagents = reagentsHeld();
    const rock = orrisRockOffered();
    const rockResp = rock ? ['The strange rock.'] : [];
    const rockFx = rock ? [{ orrisRock: weaponId }] : [];
    if (!reagents.length) {
      return {
        line: `The ${wName}. Good, honest steel. But I need something to bind INTO it \u2014 a thing with a nature strong enough to lend. A rootweaver\u2019s heart. A spider\u2019s fang. An embercore. A graveheart. Bring me one of those and come back.`,
        responses: [...rockResp, 'Go back.', 'Leave.'],
        responseEffects: [...rockFx, { orrisMenu: true }, null],
      };
    }
    return {
      line: `The ${wName}. Good, honest steel. And what shall I bind into it?`,
      responses: [...reagents.map((e) => `The ${ITEMS[e.reagentId].name}.`), ...rockResp, 'Never mind.'],
      responseEffects: [...reagents.map((e) => ({ orrisPick: { weaponId, reagentId: e.reagentId } })), ...rockFx, { orrisMenu: true }],
    };
  }

  // Step 3 — what it will do, in his words (no numbers), and a yes/no. Both the
  // weapon and the reagent are spent by applyEnchant.
  const ORRIS_EXPLAIN = {
    rootweaver_heart: (w) => `A rootweaver’s heart — oh, you absolute menace. That thing grew by taking hold, and it will teach the habit to your ${w}. Now and then, when you land a blow, roots will burst out of the ground and snare whatever you hit, and it will lose its next move fighting them off.`,
    embercore: (w) => `An embercore! Feel that, it’s still burning in there. Bind it into your ${w} and now and then a blow will set whatever you hit on fire, and it keeps burning every turn until it drops. Wood goes up faster. Anything that’s already made of fire just laughs at it, mind.`,
    graveheart: (w) => `A graveheart. Ugh \u2014 listen, it\u2019s still beating. Bind five of them into your ${w} and it will drink from every death it sees. Whenever something falls in a fight while you\u2019re holding it, a little of that life comes to you instead. Not much. Enough to notice. It\u2019s the hardest binding I do, and I charge like it.`,
    spider_fang: (w) => `A spider’s fang, and still charged — see the bead on the tip? Bind it into your ${w} and every so often a cut will leave poison in the wound, and it keeps eating at the creature, turn after turn, until it drops. Some things will not take poison at all — wood and root just shrug it off.`,
  };

  // Materials and fee scale together (2026-12-02, Danny): one rootweaver heart
  // and the smallest fee, two spider fangs, three embercores; four gravehearts
  // and the biggest fee of all (2026-12-07).
  // The first enchantment is free (the reagents are still needed).
  const COUNT_WORD = ['none', 'one', 'two', 'three', 'four', 'five'];
  const REAGENT_PLURAL = { rootweaver_heart: 'rootweaver hearts', spider_fang: 'spider fangs', embercore: 'embercores', graveheart: 'gravehearts' };
  function orrisCostLine(reagentId) {
    const ench = ENCHANTS[reagentId];
    const mats = ench.need > 1 ? `${COUNT_WORD[ench.need]} ${REAGENT_PLURAL[reagentId]}` : `one ${ITEMS[reagentId].name.toLowerCase()}`;
    const fee = orrisEnchants === 0 ? 'and since I still owe you, no fee' : `and ${ench.price} gold for my time`;
    return `It takes ${mats}, all spent in the binding, ${fee}. And binding is slow work, so come back later for it.`;
  }
  function orrisExplainMenu(weaponId, reagentId) {
    const ench = ENCHANTS[reagentId];
    const have = inventory.find((it) => it.id === reagentId)?.qty || 0;
    const base = `${ORRIS_EXPLAIN[reagentId](ITEMS[weaponId].name)} ${orrisCostLine(reagentId)}`;
    if (have < ench.need) {
      return {
        line: `${base} You have ${COUNT_WORD[have] || have}. Bring me the rest.`,
        responses: ['Not yet.'],
        responseEffects: [{ orrisWeapon: weaponId }],
      };
    }
    return {
      line: `${base} Shall I?`,
      responses: ['Do it.', 'Not yet.'],
      responseEffects: [{ orrisEnchant: { weaponId, reagentId } }, { orrisWeapon: weaponId }],
    };
  }

  // The rock: he marvels, and sends the player on. Kingsreach is the city beside
  // Castle Aldermoor (overworld B3, "Town" on the grid) — named here for the
  // first time, so anything else that needs to name it should use this.
  const ORRIS_ROCK_LINE = 'He goes quiet, which he does not do. He holds it up, turns it, and holds it up again. \u201cWhere did you \u2014 no. No, do not tell me on the road.\u201d He gives it back with both hands, the way you hand back something that is not yours. \u201cI have bound hearts and fangs and ore and once, memorably, a tooth. I cannot read this at all, and I can tell you it is very rare indeed, and those two facts sitting together are keeping me up tonight. Take it to Kingsreach \u2014 the city under the castle walls. There are people there who read things for a living. Do not sell it to the first one who offers.\u201d';

  // In his Kingsreach workshop (2026-11-05) the rock line points across the
  // street instead of up the road — this re-homes the `kingsreach_rock` hook.
  const ORRIS_ROCK_LINE_CITY = 'He goes quiet, which he does not do. He holds it up, turns it, and holds it up again. \u201cWhere did you \u2014 no. Don\u2019t tell me.\u201d He gives it back with both hands, the way you hand back something that is not yours. \u201cI have bound hearts and fangs and ore and once, memorably, a tooth. I cannot read this at all. It is very rare indeed, and those two facts sitting together are going to keep me up tonight. There are people in this city who have been everywhere and forgotten none of it. Start with old Merriweather, along the high street. Do not sell it to the first one who offers.\u201d';
  const ORRIS_CITY_DONE = 'There. Mind the edge \u2014 it remembers now. The bench is here whenever you have something worth binding.';
  const ORRIS_CITY_TAKEN = 'Leave it with me. Go on, off you go \u2014 bindings sulk if you watch them. Come back later.';
  const ORRIS_NOT_YET = 'Not yet! It\u2019s still taking. You can hear it if you put your ear to the bench, a sort of slow grumble. Come back later.';

  // His thanks after the highwaymen (2026-12-07): he leaves C2 for Kingsreach
  // the moment this dialog closes.
  const ORRIS_THANKS = 'Oh, thank you. Thank you. I was certain that was the end of me and my tools both. Orris Fenwick \u2014 I bind things into blades. I was on my way to Kingsreach to set up a proper workshop, and I\u2019m going there now, before anyone else gets ideas. Come and find me there with a weapon you\u2019d like enchanted. The first one is on me \u2014 it\u2019s the least I owe you.';

  // Hands the weapon and reagents over (and the fee, after the first); the
  // enchanted weapon is ready three areas later at his Kingsreach workshop
  // (craft 'orris_enchant', 2026-12-02).
  function applyEnchant(weaponId, reagentId) {
    const ench = ENCHANTS[reagentId];
    const enchantedId = `${weaponId}_${ench.id}`;
    const def = ITEMS[enchantedId];
    if (!def) { ui.toast('Nothing happens.'); return; }
    if (craftOrdered('orris_enchant')) { ui.updateDialogContent(buildOrrisDialog()); return; } // one blade at a time
    const have = inventory.find((it) => it.id === reagentId)?.qty || 0;
    if (have < ench.need || !inventory.some((it) => it.id === weaponId)) { ui.updateDialogContent(buildOrrisDialog()); return; }
    const fee = orrisEnchants === 0 ? 0 : ench.price;
    if (stats.gold < fee) {
      audio.sfx(audio.SFX.denied);
      ui.updateDialogContent({ line: `I wish I could do it for nothing, I truly do. ${fee} gold. (You\u2019re ${fee - stats.gold} gold short.)`, responses: ['Go back.', 'Leave.'], responseEffects: [{ orrisWeapon: weaponId }, null] });
      return;
    }
    if (fee) spendGold(fee);
    removeItem(weaponId, 1, true); // auto-unequips it
    removeItem(reagentId, ench.need, true);
    ui.showGaveItem(ITEMS[weaponId]);
    orrisEnchants += 1;
    craftStart('orris_enchant', 'B3', 3, { item: enchantedId });
    // Enchanting only happens at his Kingsreach bench (2026-12-07).
    ui.updateDialogContent({ line: ORRIS_CITY_TAKEN, responses: ['Leave.'] });
    refreshItemsUi();
    requestAutosave();
  }

  // ---- The Reedwalkers' thornback boars, C2 (2026-09-16) ----
  // Unlike every other quest here, this one isn't completed by handing
  // something over — it's a live headcount of the scene's own creatures. The
  // three boars are `creature` npcs in c2.js carrying enemyId 'thornback_boar';
  // killing one sets `defeated` on it (see the pendingAggro victory branch),
  // which persists per-World and in the save. So "are they dead yet" is just a
  // filter over the live world, with no counter to keep in sync and nothing
  // extra to store. Reuse this shape for any future "clear out the X" quest.
  //
  // FIXED 2026-11-12 (a playtester killed the boars and Tovan still said they
  // were alive): C3's south-west glade has three thornback boars of its own
  // (added 2026-10-12), identical to C2's, and the old count only looked at
  // C2's live world. Kill the C3 three and Tovan kept saying "There are still
  // 3 of them". The quest now counts thornback boars slain in C2 AND C3, read
  // from snapshotWorlds() so scenes not built this session count too (their
  // kills ride in the loaded save's per-scene data). Any three will do.
  const THORNBACKS_NEEDED = 3;
  function thornbacksSlain() {
    const snap = snapshotWorlds();
    let n = 0;
    for (const id of ['C2', 'C3']) {
      n += (snap[id]?.npcsDefeated || []).filter((nid) => nid.startsWith('thornback')).length;
    }
    return n;
  }
  function thornbacksLeft() {
    return Math.max(0, THORNBACKS_NEEDED - thornbacksSlain());
  }

  const THRUMHORN_PET_LINE = 'The thrumhorn leans its great warm head into your hands, closes its eyes, and hums until your teeth buzz. It leans further. It keeps leaning. You are, you realise, now the only thing holding up a very large animal, and it has no intention of discussing the matter.';

  function buildTovanDialog() {
    const status = questStatus('c2_thornbacks');
    const left = thornbacksLeft();
    if (status === 'completed') {
      return {
        line: 'Nera has been out to the ridge twice since, just to stand there and look at it. That is the first time in a week she has walked anywhere without checking behind her. We will move on in a few days, I think. North, maybe. Somewhere the grass is not so expensive.',
        responses: ['Leave.'],
      };
    }
    if (status === 'active' && left === 0) {
      return {
        line: 'You went up there. I watched you go and I did not expect you back, and here you are. All three of them?',
        responses: ['All three. The road\u2019s clear.', 'Not yet.'],
        responseEffects: [{ tovanTurnIn: true }, { followUp: 'Take your time. We are not going anywhere.', noBack: true }],
      };
    }
    if (status === 'active') {
      const tally = left === 1
        ? 'One of them is still up there. One is enough — it only takes one to finish what the others started.'
        : `There are still ${left} of them up in that grass, by my count. Do not go at them in the open if you can help it.`;
      return { line: tally, responses: ['Leave.'] };
    }
    if (left === 0) {
      // The player cleared them before ever being asked: let them say so and
      // turn in on the spot rather than accept-then-come-back-again.
      return {
        line: 'We had eleven thrumhorns coming down this road. We have one. Thornbacks took the rest, three of them, before dawn. Wait. You have blood on you that is not yours, and you came from the north. Were those our boars?',
        responses: ['Three thornbacks. They\u2019re dead.', 'Leave.'],
        responseEffects: [{ tovanTurnIn: true }, null],
      };
    }
    return {
      line: 'We had eleven thrumhorns coming down this road. We have one. They came out of the open ground north of the road before dawn — thornbacks, three of them, big as carts and twice as stubborn. We heard the whole of it and could not do a thing in the dark but hold on to the one that ran the right way. They will be back for her. And anyone walking this road after dark is going the same way as my herd. I cannot pay you much. I can pay you what we have.',
      responses: ['I\u2019ll deal with the boars.', 'Leave.'],
      responseEffects: [{ tovanAccept: true }, null],
    };
  }

  // The thrumhorn — pet it, and feed it corn if you're carrying any. Same shape
  // as Cinder the horse; `thrumhornFed` persists in the save like gafferHappy,
  // so a fed thrumhorn stays friendly across sessions. The feed option is
  // HIDDEN without corn in the bag (the Gaffer/Cinder convention, not an
  // oversight) — Nera is standing ten feet away selling corn, which is the
  // intended way a player discovers it. The first feeding gets its own longer
  // gag; every one after that gets the short version.
  function buildThrumhornDialog() {
    // The feed option is ALWAYS on the list, sitting right under Pet (Danny,
    // 2026-09-17 — twice). It was previously hidden unless the player already
    // had corn, which is the Gaffer/Cinder convention, and the result was that
    // the feature looked like it had never been built: you can't discover a
    // choice that only appears once you've guessed what it wants. Without corn
    // it still fires — you just get the denied sound and a line about it.
    const hasCorn = inventory.some((it) => it.id === 'corn');
    const responses = ['Pet the thrumhorn.', 'Feed the thrumhorn some corn.'];
    const effects = [{ followUp: THRUMHORN_PET_LINE }, hasCorn ? { feedThrumhorn: true } : { noCorn: true }];
    responses.push('Leave.');
    effects.push(null);
    const line = thrumhornFed
      ? 'The thrumhorn picks your scent up before you are anywhere near and swings that heavy head around to find you, humming already.'
      : 'The last of the Reedwalkers\u2019 herd stands chest-deep in the grass, jaw working sideways, watching you come with enormous unbothered eyes. Somewhere under all that wool it is humming.';
    return { line, responses, responseEffects: effects };
  }

  // Popout actions from the Items tab. Inspect/Remove are unchanged; the
  // primary action (top button) is Equip/Unequip for gear (def.slot set),
  // ---- Inventory view models (2026-12-16, the one-screen Inventory) ----
  // js/inventory.js draws these; the rules about what can be done with an item
  // live here. (It used to compare gear with what's worn; Danny had that taken
  // out on 2026-12-17.)

  // What an item in the bag shows: what it does and what can be done with it.
  function bagItemView(id) {
    const def = ITEMS[id];
    const actions = [];
    if (isConsumable(def)) actions.push({ id: 'use', label: 'Use' });
    const wornId = def.slot ? equipment[def.slot] : null;
    if (def.slot && wornId !== id) actions.push({ id: 'equip', label: 'Equip' });
    const view = { name: def.name, image: def.image, glow: def.glow, desc: def.description, effects: effectLinesFor(def), actions };
    if (def.questItem) view.note = 'Quest item';
    else if (wornId === id) view.note = 'You already have one equipped.';
    return view;
  }

  function wornSlotView(slot) {
    const id = equipment[slot];
    const def = id && ITEMS[id];
    if (!def) {
      const isHand = slot === 'mainhand' || slot === 'offhand';
      return {
        name: SLOT_LABEL[slot], empty: true, actions: [],
        desc: slot === 'item' ? 'Nothing readied. An item here can be used during a fight.'
          : slot === 'spell' ? 'No spell readied.' : isHand ? 'Empty. A bare hand still hits for 1.' : 'Nothing worn here.',
        effects: isHand ? [{ text: '1 damage' }] : [],
      };
    }
    const actions = [];
    if (isConsumable(def)) actions.push({ id: 'use', label: 'Use' });
    actions.push({ id: 'unequip', label: 'Unequip' });
    return { name: def.name, image: def.image, glow: def.glow, desc: def.description, effects: effectLinesFor(def), actions };
  }

  // The stat row: gear-inclusive numbers.
  function statRow() {
    const d = weaponDamage('mainhand');
    return [
      ['Attack', effectiveAttack()], ['Defense', effectiveDefense()], ['Speed', effectiveSpeed()],
      ['Damage', typeof d === 'object' ? `${d.min}–${d.max}` : `${d}`],
    ];
  }

  // What the Inventory's buttons do. (Nothing can be dropped: there's no limit
  // on what the player can carry. 2026-12-17, Danny)
  function onItemAction(itemId, action) {
    const def = ITEMS[itemId];
    if (!def) return;
    if (action === 'equip') { equipItem(itemId); return; }
    if (action === 'unequip') { unequipItem(def.slot); return; }
    if (action === 'use' && isConsumable(def)) ui.toast(usePotion(itemId).message);
  }

  // An item is "usable" (gets a Use action + the battle Use slot) if it has any
  // consume-on-use effect: heal (HP), restoreMagic (MP), vitality (max HP), or
  // arcana (max MP, 2026-10-10).
  function isConsumable(def) {
    return !!(def && (def.heal || def.fullHeal || def.restoreMagic || def.vitality || def.arcana));
  }

  // Shared by the Items-tab "Use" action and the battle Potion action —
  // consumes one, restores HP (capped at max), and reports back what
  // happened as a {ok, message} pair rather than showing it itself: the two
  // call sites display it differently (a toast outside battle, the battle
  // status line during one — see playerUseItem()) and firing a toast from
  // in here unconditionally used to visually collide with the battle status
  // bar, which sits in roughly the same spot.
  function usePotion(itemId) {
    const entry = inventory.find((it) => it.id === itemId);
    if (!entry || entry.qty < 1) return { ok: false, message: 'You have none of those.' };
    const def = ITEMS[itemId];
    if (def.fullHeal) {
      // Perrin's Seafood Stew (2026-10-11): straight back to full health.
      const before = stats.health;
      removeItem(itemId, 1);
      stats.health = stats.healthMax;
      ui.updateHud(stats);
      return { ok: true, message: `${def.eatLine} +${stats.health - before} health — you’re fully restored.` };
    }
    if (def.heal) {
      const before = stats.health;
      removeItem(itemId, 1);
      stats.health = Math.min(stats.healthMax, stats.health + def.heal);
      ui.updateHud(stats);
      return { ok: true, message: `You ${itemId === 'health_potion' ? 'drink a' : 'eat the'} ${def.name}. +${stats.health - before} health.` };
    }
    if (def.restoreMagic) {
      const before = stats.magic;
      removeItem(itemId, 1);
      stats.magic = Math.min(stats.magicMax, stats.magic + def.restoreMagic);
      ui.updateHud(stats);
      return { ok: true, message: `You drink a ${def.name}. +${stats.magic - before} magic.` };
    }
    if (def.vitality) {
      // Permanent max-HP boost — the new capacity fills in immediately so the
      // player feels it (the HUD bar also widens: it scales with healthMax).
      removeItem(itemId, 1);
      // Restores ALL health too (2026-11-12, Danny), not just the new point.
      stats.healthMax += def.vitality;
      stats.health = stats.healthMax;
      ui.updateHud(stats);
      return { ok: true, message: `You drink a ${def.name}. Maximum health increased by ${def.vitality}, and you’re fully restored!` };
    }
    if (def.arcana) {
      // Permanent max-magic boost (2026-10-10, the Arcana Potion) — the magic
      // twin of vitality. The new point fills in immediately, and the HUD's
      // magic bar is revealed for good if it was still hidden (it normally
      // waits for the first magic-cost weapon), since raising a stat the
      // player can't see would read as nothing happening.
      removeItem(itemId, 1);
      stats.magicMax += def.arcana;
      stats.magic = stats.magicMax; // restores ALL magic too (2026-11-12, Danny)
      if (!magicRevealed) { magicRevealed = true; ui.setMagicBarVisible(true); }
      ui.updateHud(stats);
      return { ok: true, message: `You drink an ${def.name}. Maximum magic increased by ${def.arcana}, and your magic is fully restored!` };
    }
    return { ok: false, message: 'Nothing happens.' };
  }

  // Builds the dialog "view" for an unoccupied building (a place, not an
  // NPC) — blank role, its description standing in for a dialogue line, and
  // one "Take {item name}" response per item still in the room (plus
  // Leave.). `place.items` is the WORLD's own copy of the room's remaining
  // item ids (js/world.js shallow-copies each npc off scene data, so
  // reassigning it here — always via non-mutating .filter(), never
  // .splice()/.push() — never touches the original scene module data).
  function buildPlaceView(place) {
    const contents = place.items.map((id) => ITEMS[id]).filter(Boolean); // drawn with their pictures
    const takeResponses = place.items.map((id) => `Take ${ITEMS[id]?.name || id}`);
    const takeEffects = place.items.map((id) => ({ takeItem: id }));
    return {
      ...place,
      role: '',
      contents,
      dialog: {
        line: place.description,
        responses: [...takeResponses, 'Leave.'],
        responseEffects: [...takeEffects, null],
      },
    };
  }

  // A "Take X" response removes that item from the room, grants it to the
  // player (same received-item reveal as Mirelle's vegetable crate), and
  // rebuilds the room's dialog in place — same "stay open, refresh content"
  // mechanism as the quest-thank-you flow (see ui.updateDialogContent()).
  function applyPlaceResponse(place, npcView, index) {
    const effect = npcView.dialog.responseEffects?.[index];
    if (!effect?.takeItem) return; // Leave. (or nothing) — close normally
    // Belt-and-suspenders (2026-09-11): only grant if the item's still here.
    // Guards against a stale response list (e.g. the response UI failing to
    // refresh for any reason) letting the same "Take X" be clicked twice —
    // this is exactly the shape of bug that let addItem()'s now-fixed
    // magicRevealed ReferenceError turn into unlimited duplication here.
    if (!place.items.includes(effect.takeItem)) return true;
    place.items = place.items.filter((id) => id !== effect.takeItem);
    addItem(effect.takeItem, 1);
    ui.showReceivedItem(ITEMS[effect.takeItem]);
    const refreshed = buildPlaceView(place);
    ui.updateDialogContent({
      line: refreshed.dialog.line,
      responses: refreshed.dialog.responses,
      responseEffects: refreshed.dialog.responseEffects,
      contents: refreshed.contents,
    });
    return true; // keep browsing the room
  }

  // ---- Lockpicking (2026-07-23) ----
  // A locked, NON-vendor building can be picked open if the player carries
  // lockpicks. Picking consumes one lockpick and opens the building as an
  // unoccupied "place" (exactly like Your House) stocked with a small stash of
  // common items to take. Vendor shops can't be picked. (Chests / dungeon doors
  // will reuse this down the road.)
  const COMMON_HOUSE_ITEMS = ['bread', 'corn', 'fishing_bait', 'health_potion', 'torch', 'old_boot'];

  // Deterministic 2-3 item stash per building (seeded by id) so a given house
  // always holds the same loot and never rerolls when reopened.
  function rollHouseStash(seed) {
    let h = 0;
    for (const ch of String(seed)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const count = 2 + (h % 2); // 2 or 3 items
    const pool = [...COMMON_HOUSE_ITEMS];
    const out = [];
    for (let i = 0; i < count && pool.length; i++) {
      h = (h * 1103515245 + 12345) >>> 0;
      out.push(pool.splice(h % pool.length, 1)[0]);
    }
    return out;
  }

  // Enter a picked-open building. Reuses the Your-House "place" machinery: the
  // stash lives on npc._house (a place object cached on the live World npc, so
  // taking items persists for the session — a re-picked house stays emptied).
  function openLockpickedHouse(npc) {
    if (!npc._house) {
      npc._house = {
        isPlace: true,
        id: `${npc.id}_house`,
        name: `${npc.name}’s House`,
        description: 'You slip inside. No one’s home — best make it quick.',
        home: npc.home,
        items: rollHouseStash(npc.id),
      };
    }
    audio.sfx(audio.SFX.door);
    world.interior = images[npc.home.interior];
    ui.openDialog(
      buildPlaceView(npc._house),
      () => { audio.sfx(audio.SFX.door); world.interior = null; },
      (npcView, index) => applyPlaceResponse(npc._house, npcView, index),
    );
  }

  // Locked-door prompt: offer to spend a lockpick. Yes -> consume one + enter;
  // No/Escape -> just close (the door stays locked, the game proceeds as usual).
  function openLockpickPrompt(npc) {
    const view = {
      id: 'locked_door', name: 'Locked Door', role: '',
      portrait: 'assets/images/lockpicks.png',
      dialog: {
        line: 'The door is locked tight. You could work it open with one of your lockpicks.',
        responses: ['Pick the lock.', 'Leave it.'],
      },
    };
    ui.openDialog(view, null, (v, index) => {
      if (index === 0) {
        removeItem('lockpicks', 1);
        setTimeout(() => openLockpickedHouse(npc), 0); // let this prompt close first
      }
      return; // falsy -> close the prompt either way
    });
  }

  // ---- Treasure chests (2026-07-24) ----
  // A chest is a world sprite (see world.js) with a `locked` state + a stash of
  // gold and/or items. Interacting:
  //   - locked + you have lockpicks -> the lockpick prompt (spend one, it opens)
  //   - locked + no lockpicks       -> denied ("you need a lockpick")
  //   - open                        -> the contents window (below)
  // The open state (locked=false) and remaining loot persist on the live World
  // chest instance for the session and are snapshotted by the save system, so a
  // half-looted chest comes back exactly as you left it. Emptied -> removed.
  function openChest(chest) {
    if (chest.locked) {
      if (inventory.some((it) => it.id === 'lockpicks')) {
        openChestLockpickPrompt(chest);
      } else {
        audio.sfx(audio.SFX.denied);
        ui.toast('The chest is locked. You’d need a lockpick to open it.');
      }
      return;
    }
    openChestContents(chest);
  }

  function openChestLockpickPrompt(chest) {
    const view = {
      id: 'locked_chest', name: 'Locked Chest', role: '',
      portrait: 'assets/images/treasure_chest.png',
      dialog: {
        line: 'The chest is locked fast. You could work it open with one of your lockpicks.',
        responses: ['Pick the lock.', 'Leave it.'],
      },
    };
    ui.openDialog(view, null, (v, index) => {
      if (index === 0) {
        removeItem('lockpicks', 1);
        chest.locked = false; // stays open for good
        audio.sfx(audio.SFX.door); // the lid creaks open
        // The lockpick spend routes through removeItem, whose debounced
        // autosave fires after this returns and so captures locked=false too
        // (2026-09-20; before the hook was live this had to wait for the next
        // scene-entry save, and quitting here re-locked the chest).
        setTimeout(() => openChestContents(chest), 0); // let this prompt close first
      }
      return; // falsy -> close the prompt either way
    });
  }

  // The open-chest window: a picture of the chest with one "Take …" response per
  // stashed item (and the gold), a "Take everything." shortcut, and "Leave.".
  // Reuses the dialog window + updateDialogContent refresh (same "stay open,
  // rebuild in place" pattern as Your House / the well). Taking the last of the
  // loot marks the chest emptied (world.js then stops drawing/colliding it).
  function openChestContents(chest) {
    const CHEST_LINE = 'You lift the lid. Inside the chest you find:';
    function build() {
      const responses = [], acts = [];
      if (chest.gold > 0) { responses.push(`Take ${chest.gold} gold`); acts.push({ gold: true }); }
      for (const entry of chest.items) {
        const nm = ITEMS[entry.id]?.name || entry.id;
        responses.push(entry.qty > 1 ? `Take ${nm} (x${entry.qty})` : `Take ${nm}`);
        acts.push({ itemId: entry.id });
      }
      if (acts.length > 1) { responses.push('Take everything.'); acts.push({ all: true }); }
      responses.push('Leave.'); acts.push(null);
      return { responses, acts };
    }
    let { responses, acts } = build();
    audio.sfx(audio.SFX.door); // lid opening
    ui.openDialog(
      { id: 'chest', name: 'Chest', role: '', portrait: 'assets/images/treasure_chest.png',
        dialog: { line: CHEST_LINE, responses } },
      null,
      (v, index) => {
        const act = acts[index];
        if (!act) return; // Leave. -> close
        if (act.all) {
          for (const entry of [...chest.items]) addItem(entry.id, entry.qty);
          chest.items = [];
          if (chest.gold > 0) { const g = chest.gold; chest.gold = 0; addGold(g); }
        } else if (act.gold) {
          const g = chest.gold; chest.gold = 0; addGold(g);
        } else if (act.itemId) {
          const entry = chest.items.find((e) => e.id === act.itemId);
          if (entry) {
            chest.items = chest.items.filter((e) => e.id !== act.itemId);
            addItem(entry.id, entry.qty);
            ui.showReceivedItem(ITEMS[entry.id]);
          }
        }
        if (chest.gold <= 0 && chest.items.length === 0) {
          chest.emptied = true; // world.js removes it from here on
          // If the last thing taken was an ITEM, its received-item reveal just
          // fired — keep the window OPEN so the animation plays out instead of
          // being cut off by an immediate close (2026-08-03, Danny). The chest's
          // empty now, so Leave. is the only option. (Gold / Take-everything
          // have no per-item reveal, so they just close.)
          if (act.itemId) {
            ui.updateDialogContent({ line: 'You take the last of it. The chest is empty now.', responses: ['Leave.'] });
            acts = [null]; // the only option now is Leave. (the old list kept re-running the last take, so Leave never closed)
            return true;
          }
          ui.toast('The chest is empty.');
          return; // falsy -> close the window (the take's autosave captures emptied=true)
        }
        ({ responses, acts } = build());
        ui.updateDialogContent({ line: CHEST_LINE, responses });
        return true; // keep the chest open
      },
    );
  }

  // Which active quests' world conditions are currently satisfied — feeds
  // resolveNpcDialog's readyToComplete pseudo-status. Lives here (not in
  // scene data) because conditions read live world state.
  const QUEST_READY = {
    barn_rat: () => !!world.battles.find((b) => b.id === 'old_barn_rats')?.defeated,
    vegetable_delivery: () => vegetableDeliveredToTavern,
    rare_fish: () => inventory.some((it) => it.id === 'rare_fish'),
    elowen_offering: () => inventory.some((it) => it.id === 'bread'),
    osric_boot: () => inventory.some((it) => it.id === 'old_boot'),
  };
  const isQuestReady = (id) => QUEST_READY[id]?.() ?? false;

  // ---- Bramblekin toll-camp dialog (D4, 2026-07-11) ----
  // Guard chit-chat and the Chief's toll are state-built (they depend on
  // whether the toll's been paid this visit), like Gaffer's dialog — routed
  // through openNpcDialog's branches below. The gate confrontation is a
  // separate, gate-triggered dialog (openGateConfrontation).
  function buildBramblekinDialog(npc) {
    if (campTollPaid || campQuestDone) return { line: npc.paidLine || 'Toll’s paid. Move along, then.', responses: ['Leave.'] };
    return { line: npc.line, responses: ['Leave.'] };
  }

  // The Chief's dialog (2026-07-17 rework). Once passage is granted (paid this
  // visit or the favor's done for good) he just waves you on. Otherwise the
  // options depend on the rootweaver-favor quest and your purse:
  //   - no quest, can pay -> Pay / Do the favor (rootweaver heart) / Draw steel
  //   - no quest, too poor -> Accept the favor / Refuse (Draw steel) [pay is off the table]
  //   - favor active, holding a heart -> Turn it in / Draw steel
  //   - favor active, no heart -> (Pay, if now affordable) / step out / Draw steel
  // "Draw steel" is always available — the player can fight the Chief anytime.
  function buildChiefDialog() {
    if (campTollPaid || campQuestDone) {
      return {
        line: 'You again. You’ve squared your debt — I remember your ugly face. Move along before I dream up a second toll.',
        responses: ['Leave.'],
      };
    }
    const fee = campToll();
    const hasHeart = inventory.some((it) => it.id === 'rootweaver_heart');
    const q = questStatus('rootweaver_favor');
    if (q === 'active') {
      if (hasHeart) {
        return {
          line: '...you actually did it. A rootweaver’s heart. Hand it here and the camp’s yours to cross — I’m even good for a little gold.',
          responses: ['Hand over the heart.', 'Draw steel.'],
          responseEffects: [{ turnInHeart: true }, { drawSteel: true }],
        };
      }
      const responses = [];
      const effects = [];
      if (stats.gold >= fee) { responses.push(`Pay ${fee} gold.`); effects.push({ payToll: true }); }
      responses.push('I’ll be back with the heart.'); effects.push({ leaveCamp: true });
      responses.push('Draw steel.'); effects.push({ drawSteel: true });
      return {
        line: 'No heart, no bargain. The rootweavers still choke my woods — go bring me one’s heart, and don’t come whining back till you have it.',
        responses,
        responseEffects: effects,
      };
    }
    // Flavor scales with how many times this purse has already been picked
    // (2026-09-11) — the Chief openly gloats about raising the price on a
    // repeat visitor instead of just quoting a bigger number.
    const greeting = campTollTier === 0
      ? `${fee} gold to cross my camp — that’s the toll.`
      : campTollTier === 1
        ? `Back again, are you? Price of doing business just went up — ${fee} gold this time.`
        : `You keep coming back with a full purse, so I keep charging more. ${fee} gold. Don’t look so wounded about it.`;
    if (stats.gold >= fee) {
      return {
        line: `${greeting} Pay it and go, or do me a service instead: the rootweavers choke my woods, so bring me the heart of one and you’ll pass with a little gold besides. Or we settle it with steel. Your pick.`,
        responses: [`Pay ${fee} gold.`, 'Do you a favor. (Rootweaver heart)', 'Draw steel.'],
        responseEffects: [{ payToll: true }, { acceptFavor: true }, { drawSteel: true }],
      };
    }
    return {
      line: 'No coin? Then earn your way. The rootweavers have grown thick in these woods — bring me the heart of one and you may pass, with a little gold besides. Or we can settle this the bloody way.',
      responses: ['Accept the favor.', 'Refuse. (Draw steel)'],
      responseEffects: [{ acceptFavor: true }, { drawSteel: true }],
    };
  }

  // Entry confrontation, fired by world.pendingGate when the player pushes
  // against the sealed camp boundary from OUTSIDE (only while the camp isn't
  // yet hostile — once it is, the sentries just attack, no dialog). Three ways
  // through: see the Chief (teleport in past the guard, then his dialog opens
  // straight away), fight the guard (camp turns hostile, one-on-one), or leave
  // (the guard shrugs you off and the membrane keeps you out). `parted` guards
  // against the index remap after the parting line is swapped in.
  function openGateConfrontation(gateId) {
    const gate = world.scene.camp?.gates.find((g) => g.id === gateId);
    const sentry = world.npcs.find((n) => n.sentry && n.gate === gateId && !n.defeated)
      || world.npcs.find((n) => n.bramblekin && !n.defeated);
    const view = {
      id: 'bramblekin', name: 'Bramblekin', role: '',
      portrait: 'assets/images/Bramblekin.png',
      background: BRAMBLEKIN_BG,
      dialog: {
        line: 'Far enough. Nobody crosses this camp without squaring up with the chief — so it’s in to see him, steel if you’d rather, or turn around. Which is it?',
        responses: ['Take me to the chief.', 'Fight the guard.', 'Leave.'],
      },
    };
    let parted = false;
    ui.openDialog(view, null, (v, index) => {
      if (parted) return; // the parting line's only response just closes
      if (index === 0) {
        campEntered = true;
        campEntryGate = gateId;
        if (gate?.inside) { world.player.x = gate.inside.x; world.player.y = gate.inside.y; }
        // The chief's dialog begins the moment you're brought inside.
        setTimeout(() => {
          const chief = world.npcs.find((n) => n.id === 'bramblekin_chief');
          if (chief) openNpcDialog(chief);
        }, 0);
        return;
      }
      if (index === 1) {
        if (sentry) fightCampMember(sentry.id);
        return;
      }
      // Leave — the guard waves you off; the membrane keeps you outside.
      parted = true;
      ui.updateDialogContent({
        line: 'Suit yourself. Mind you don’t wander back this way without coin.',
        responses: ['Leave.'],
      });
      return true;
    });
  }

  // Turn-back, fired by world.pendingLeave when the player (already inside and
  // unpaid) pushes against the boundary trying to LEAVE. Just a shove-back
  // message — the membrane already reverted their move; their only ways out
  // are paying the Chief or fighting.
  function openLeaveConfrontation() {
    const view = {
      id: 'bramblekin', name: 'Bramblekin', role: '',
      portrait: 'assets/images/Bramblekin.png',
      background: BRAMBLEKIN_BG,
      dialog: {
        line: 'Nobody leaves till the chief’s been paid. Go see him. Pay the toll, or fight your way out — those are your only two ways past me.',
        responses: ['Fine.'],
      },
    };
    ui.openDialog(view, null, () => {});
  }

  // Edras Holloweye, "the Pale Warning" (2026-07-31, Danny) — a paranoid old
  // hermit. Fired by world.pendingApproach when the player wanders within his
  // talkRange (also reachable by pressing space near him, both route here via
  // openNpcDialog). A short scripted rant: he accuses the player of coming for
  // his "treasures," teases showing them off, then panics and throws them out
  // without revealing a thing. The "treasures" read as worthless junk for now
  // but are earmarked as quest items later — so keep him cagey, never actually
  // showing/handing over anything. Custom onResponse walks the beats via
  // updateDialogContent (same pattern as openGateConfrontation / the well).
  function openEdrasDialog(npc) {
    const view = {
      id: 'edras_holloweye', name: 'Edras Holloweye', role: 'HERMIT',
      portrait: 'assets/images/Edras Holloweye.png',
      background: 'assets/images/cave_background.jpg',
      dialog: {
        line: 'Eh?! Who’s that, skulking in my dark? You’ve come for them — my treasures — don’t you DENY it, thief! Everyone’s after them. The crows. The roots. The little men made of thorns. And now YOU.',
        responses: ['I’m not here for your treasures.', 'What treasures?', 'Leave him be.'],
      },
    };
    let beat = 0;
    ui.openDialog(view, null, (v, index) => {
      // Beat 0 (opening accusation): engaging (0/1) makes him offer to "show"
      // his hoard; "Leave him be." (2) just closes.
      if (beat === 0) {
        if (index === 0 || index === 1) {
          beat = 1;
          ui.updateDialogContent({
            line: 'Ha! That’s what they ALL say, right up to the moment their fingers are in my hoard. ...And yet. You’ve an honest sort of greed about you, I’ll grant it. Tell me true — you’d LIKE to see them, wouldn’t you? My treasures. My precious, precious things. Go on. Say you would.',
            responses: ['…Alright, show me.', 'Not really.', 'Leave.'],
          });
          return true; // keep the window open
        }
        return; // "Leave him be." -> close
      }
      // Beat 1 (the offer): "…Alright, show me." (0) tips him into a panic; the
      // other two ("Not really." / "Leave.") close.
      if (beat === 1) {
        if (index === 0) {
          beat = 2;
          ui.updateDialogContent({
            line: 'NO! No — no-no-no, I KNEW it! You’d feast your eyes and mark where they lie and come creeping back with your friends and your little shovels! You’ll see NOTHING. Nothing, d’you hear?! Away! AWAY with you, before I set the dark on you and the dark keeps you!',
            responses: ['Leave.'],
          });
          return true;
        }
        return; // "Not really." / "Leave." -> close
      }
      // Beat 2 (the panic): its only option is "Leave." -> always close. (This
      // explicit guard is the fix: without it, "Leave." — index 0 — fell into
      // beat 1's `index === 0` branch and re-opened the panic, trapping the player.)
      return;
    });
  }

  // A hidden Rootweaver ambush sprang — start the fight. Winning clears it for
  // good; fleeing shoves the player back down the path to the ambush's
  // `retreat` point (far enough that pressing on walks them right back into it,
  // 2026-07-17).
  function startAmbush(ambush) {
    startBattle(ambush.enemies, (result) => {
      if (result === 'victory') { ambush.defeated = true; }
      else if (result === 'fled' && ambush.retreat) {
        world.player.x = ambush.retreat.x;
        world.player.y = ambush.retreat.y;
      }
    });
  }

  // ---- Vendor shop (2026-07-12, reworked into an in-dialog grid 2026-07-15) ----
  // A vendor's dialog depends on whether they're in their shop: out and about
  // (!npc.atHome), they point you back with awayLine — reached either by
  // talking to their wandering body (nearestNpcInRange) or by finding their
  // home door locked (world.homeNpcNearDoor + the "door is locked" toast in
  // interact(), same as any other NPC's home). Behind the counter (atHome,
  // reached via their door) they offer Buy/Sell like any other dialog
  // response — openVendorShop opens the shop screen (shop.js, 2026-12-17) over
  // the dialogue. Buy = the vendor's stock at full price; Sell = the player's
  // non-quest items at half price (RPG-standard sell ratio). openVendorShop
  // owns the gold/inventory changes; the screen re-reads its lists after each.
  // `sellPrice` overrides the usual half price (the Bag of Crowns sells for exactly 100).
  function sellValue(def) { return def?.sellPrice ?? Math.max(1, Math.floor((def?.price || 0) / 2)); }
  // A vendor's own price for an item (2026-12-02): `markup: { rate, items }`
  // raises the listed items (Rodrigo's and Durgan's basic stock cost a quarter
  // more). Sell-back value is unaffected.
  function buyPrice(npc, def) {
    const m = npc?.markup;
    if (m && (!m.items || m.items.includes(def.id))) return Math.round(def.price * m.rate);
    return def.price;
  }

  // ---- Durgan Coldforge's ore quests (2026-11-06) ----
  // He stocks the Coldforge helm and boots; each other piece takes 3 metallic
  // ore (gauntlets first, then the brigandine) and then joins his Buy stock via
  // questStock. You still pay for the piece, the same as Sorcha's longsword.
  const DURGAN_ORE = 3;
  const DURGAN_PIECES = {
    coldforge_gauntlets: {
      ask: 'Could you make more Coldforge armor?',
      offer: 'Helm and boots are on the rack. The rest of the set needs iron I don’t have. Mountain ore, the good stuff, from the deep places. Bring me three chunks and I’ll forge the gauntlets.',
      done: 'Good iron. Gauntlets take time. Come back later and they will be on the rack. You still pay for them. Ore is not labour.',
    },
    coldforge_brigandine: {
      ask: 'Could you forge the brigandine?',
      offer: 'Gauntlets held up? Good. The brigandine takes more steel than both. Three more chunks of ore. Same as before.',
      done: 'Heavy. Good. The brigandine takes longer than anything. Come back later and it will be on the rack. That is the whole set.',
    },
  };
  function durganOreOption(ore) {
    for (const id of ['coldforge_gauntlets', 'coldforge_brigandine']) {
      const st = questStatus(id);
      if (st === 'completed' && craftBusy(`durgan_${id}`)) return [id === 'coldforge_gauntlets' ? 'Are the gauntlets ready?' : 'Is the brigandine ready?', { followUp: 'No. Steel does not hurry because you are standing there. Come back later.' }];
      if (st === 'completed') continue;
      if (st === 'none') return [DURGAN_PIECES[id].ask, { durganOffer: id }];
      if (ore >= DURGAN_ORE) return [`Here’s the ore. (${DURGAN_ORE} Metallic Ore)`, { durganTurnIn: id }];
      return ['About the ore…', { followUp: `${DURGAN_ORE} chunks. You have ${ore}. The deep places have it. Caves. Old ruins. Look where the rock glints.` }];
    }
    return null;
  }

  // ---- Namira Vesper and the Ithrel (2026-11-05) ----
  const VAELWARD_PRICE = 90; // 60 -> 90 (2026-11-12 economy pass)
  const NYTHSURGE_PRICE = 120; // 80 -> 120 (2026-11-12 economy pass)
  const WENDELL_ROCK_LINE = 'Oh, how marvellous. No, it isn’t writing, I’m sorry to say. I’ve copied down signs and carvings from one end of Celadune to the other, and that is none of them. That’s older than letters. If anyone in Kingsreach can tell you what it is, it’s Namira Vesper at the Violet Lantern, just west of the square. Don’t let her frighten you. She does it to everyone.';
  const NKEMI_STONE_AMAZED = 'Where did you find this? No, don’t tell me yet. Do you know what you’re holding? Neither do I, not entirely, and I can count on one hand the things I can say that about. This isn’t a stone. It’s been waiting to be one. Leave it with me. I need time with it, and quiet, and a few books nobody in this city knows I own. Come back later and I’ll tell you what it is.';
  // Namira and the court wizard studied together at the Collegium at Wyrmcrest
  // (overworld A1, the School of Sorcery, northwest of the castle). She doubts
  // the official story. Spoiler line: she must NOT know the truth, only doubt.
  const NKEMI_WIZARD = 'I knew Cassian before he was anybody’s court wizard. We were students together at the Collegium at Wyrmcrest, up in the mountains northwest of the castle. Seven years of cold stone floors and colder masters. He was the best of us, and the least interested in being told so. Now this whole city says he stole the king’s daughter. I don’t believe it. The man I knew wouldn’t take a book off a shelf without asking. Something happened up there, and nobody is asking what. So I am. I mean to find out what really happened.';
  const NKEMI_STONE_KEEP = 'Then keep it close, and keep it dry. Don’t show it to anyone who smiles too quickly. The offer stands.';
  const NKEMI_STONE_TAKEN = 'Thank you. I’ll take better care of it than whoever lost it did. Come back later. These things don’t like being watched while they wake.';
  const NKEMI_STONE_WAIT = 'Not yet. It’s still waking. Come back later. Staring at my door won’t make it faster. I’ve tried.';
  const NKEMI_STONE_READY = `It’s an Ithrel. Old Aelunic for heart-seed. Before Aldermoor had a king, the priests of Aeluna learned to set a working into crystal, the way you’d press a flower in a book. When their temple fell, the Ithrel scattered. A few were set into staffs and rings by people who never understood them. Most are simply lost, in the ground and under the water. This one holds a ward. Vael, in the old tongue: turn back. Take it into yourself and any blow that lands on you lands on whoever threw it. Opening it for you will cost ${VAELWARD_PRICE} gold. The books weren’t cheap, and neither am I.`;
  const NKEMI_STAFF_SHOW = 'Put that down. Slowly. On the counter, not near the lantern. That’s Drownweft work, and whoever has been carrying it knows it bites. See the sea-glass at the top? That isn’t glass. It’s an Ithrel, a heart-seed, and she bound her own working around it like a hook through a lip. The curse is in the binding, not the stone. Free it and the stone is clean. But there’s only one way to free it. The staff has to break.';
  const NKEMI_STAFF_KEEP = 'Your choice, and your arm. Every swing of that thing takes a little more out of you than it gives back. Come and see me when you’ve had enough of it.';
  const NKEMI_STAFF_BROKEN = 'There. Hear that? The hum has stopped. That was the curse, and it’s gone. What’s left is Nyth, the deep tide: a surge of freezing brine that strikes everything in front of you at once. But the binding left its teeth in the stone, and drawing them out clean is slow, careful work. Come back later, and I’ll tell you what it costs.';
  const NKEMI_STAFF_WAIT = 'Not yet. There are still splinters of her working in it, and I am taking them out one at a time. Come back later.';
  const NKEMI_STAFF_OFFER = `It’s clean. The Nyth-stone is sitting on my shelf, humming to itself like a kettle. Setting it in you is the last of the work. ${NYTHSURGE_PRICE} gold and it’s yours.`;
  const NKEMI_LEARNED = {
    vaelward: 'Hold still. There. Feel that, like cold water under the skin? That’s the ward, and it’s yours now. It draws on the same well as any other magic, so mind your strength. A ward you can’t raise is just a nice idea. (Vaelward is ready in your Magic slot.)',
    nythsurge: 'Breathe out. All the way. Good. The cold you feel is the deep tide settling in. It takes more out of you than a ward does, so don’t throw it at every rat in a cellar. (Nythsurge is ready in your Magic slot.)',
  };
  const SPELL_PRICE = { vaelward: VAELWARD_PRICE, nythsurge: NYTHSURGE_PRICE };

  // Learn a spell: it goes into the Magic tab, is readied in the Magic slot,
  // and the magic well fills (learning reveals the bar via addItem's magicCost check).
  function learnSpell(id) {
    addItem(id, 1, true);
    equipItem(id);
    stats.magic = stats.magicMax;
    ui.updateHud(stats);
    ui.showReceivedItem(ITEMS[id]);
    audio.sfx(audio.SFX.magic);
  }

  // ---- Rodrigo Valdane's Infernal Glaive (B1, 2026-12-02, Danny) ----
  // Show him any of the three demon-royal weapons and he wants all three; hand
  // them over and five areas later the Glaive is on his rack (craftStock).
  const ROYAL_WEAPONS = ['vargoth_sword', 'sythra_spear', 'scythe_of_kazharoth'];
  const RODRIGO_SHOCK = 'Put that down. On the anvil. Slowly. Where in the name of every forge-saint did you get that? I have worked steel for forty years and I have never seen anything like it. That isn’t forged. It’s grown, or poured, or… listen to it. It’s humming. Steel doesn’t hum. And it’s angry. Anything you carry long enough to bring here, it has been chewing on you the whole way, hasn’t it? Dangerous thing. Beautiful, but dangerous. Still. I am the best weaponsmith in Aldermoor, and I think I could make something out of this. Something useful. Would you let me keep it?';
  const RODRIGO_SHOCK_AGAIN = 'Another one? Put it down, put it down. Look at that. Forty years at the anvil and now twice in my life I’ve seen something I can’t name. Same heat, same hum, same temper. Whatever made the first one made this. Dangerous. But I could do something with it, I know I could. Would you let me keep this one too?';
  const RODRIGO_KEEP_NO = 'Suit yourself. But it’s eating you a little every time you hold it, and I can see it on your face. When you’re tired of bleeding for it, you know where the forge is.';
  const RODRIGO_BRING_MORE = 'Thank you. I won’t sleep tonight. Listen: if there is one of these, there are others. If you come across anything like it, anything strange, anything that hums and bites the hand that holds it, bring it to me. I’ll make it worth your while.';
  const RODRIGO_BRING_MORE_AGAIN = 'Two of them. They’re humming at each other. I swear they are. If there’s another, bring it. I don’t think I can stop now.';
  const RODRIGO_HAVE_ALL = 'Three. That’s it. That’s all of them, I can feel it. They’ve stopped humming at each other and started humming together. I have what I need. This is not a job for an afternoon. I need the forge hotter than it has ever been and a week of nights to work in. Come back later. Then we’ll talk price.';
  const RODRIGO_SOLD = 'It’s yours. Hold it. Go on. Feel that? No bite. I hammered every last scrap of the hunger out of those three and left the fire in. Forty years, and that is the best thing I have ever made, and the best thing anyone in Aldermoor ever will. Take it somewhere that deserves it. And when people ask who forged it, you tell them Rodrigo Valdane.';
  const RODRIGO_NOT_YET = 'Finished? I have barely started arguing with it. Every time I quench it, it boils the barrel dry. Come back later.';
  // ---- Harlan Brewick's hearty gruel (B3, 2026-12-17, Danny) ----
  // Any three ingredients (`gruel: true` in items.js: carrot, cabbage, corn,
  // apple, wheat), mixed or not, and three bowls go on sale behind his bar
  // (questStock in b3.js). Carrying more than one kind, the player always picks
  // what to hand over, since animals and quests want some of them; the picks
  // ride in the effects until the third, so backing out costs nothing.
  const GRUEL_NEEDED = 3;
  const GRUEL_PICK = { carrot: 'A carrot', cabbage: 'A cabbage', corn: 'An ear of corn', apple: 'An apple', wheat: 'A bundle of wheat' };
  const GRUEL_PICKED = {
    carrot: 'A carrot. Good. That’s the color sorted.',
    cabbage: 'A cabbage. Lovely. That’s the smell sorted.',
    corn: 'Corn. Fine. That’s the chewing sorted.',
    apple: 'An apple! Ooh. That’s dessert sorted, and it’s all in the one bowl.',
    wheat: 'Wheat. Grand. That’s the lumps sorted.',
  };
  const GRUEL_SAME = {
    carrot: 'Three carrots. Well, nobody will lose it in the dark.',
    cabbage: 'Three cabbages. I’ll open a window.',
    corn: 'Three ears of corn. It’ll have texture, I’ll say that for it.',
    apple: 'Three apples. We’ll have to be careful, or it’ll end up tasting nice.',
    wheat: 'Three bundles of wheat. That’s not a gruel, that’s a mattress. I can work with it.',
  };
  const GRUEL_OFFER = 'My hearty gruel. It’s famous! Or it was, until the carts stopped coming and I ran out of things to throw in it. Bring me three things for the pot, any three, and I’ll whip up a batch. Carrots, cabbage, corn, apples, wheat. I’m not fussy.';
  const GRUEL_SHORT = [
    'Three things for the pot, friend. Carrots, cabbage, corn, apples, wheat. If it grew and it isn’t a rock, I’ll boil it.',
    'Just the one? That’s not a gruel, that’s a garnish. Bring me three.',
    'Two’s a salad, and nobody comes to the Tankard for a salad. One more and we’ve got a gruel.',
  ];
  const GRUEL_AFTER = 'Flying out of the pot! Well, oozing. A soldier told me it tasted exactly like his childhood. He went very quiet after that, and then he licked the bowl.';
  function gruelHeld(except = []) {
    return inventory.filter((it) => ITEMS[it.id]?.gruel)
      .map((it) => ({ id: it.id, qty: it.qty - except.filter((x) => x === it.id).length }))
      .filter((it) => it.qty > 0);
  }
  function harlanGruelOption() {
    const st = questStatus('harlan_gruel');
    if (st === 'none') return ['What’s good here?', { harlanOffer: true }];
    if (st === 'completed') return ['How’s the gruel going down?', { followUp: GRUEL_AFTER }];
    const held = gruelHeld().reduce((n, v) => n + v.qty, 0);
    if (held >= GRUEL_NEEDED) return ['I’ve brought you something for the pot.', { harlanGive: [] }];
    return ['About that gruel…', { followUp: GRUEL_SHORT[held] }];
  }
  function buildVendorDialog(npc) {
    // A vendor with a SHOP is only open behind their counter. A vendor with no
    // `home` at all (2026-09-16, the Reedwalkers) is a travelling trader who
    // has no counter to be behind — they trade wherever they stand. Reuse this
    // for the tinker/enchanter caravan C2 is still owed.
    if (npc.home && !npc.atHome) {
      return { line: npc.awayLine || 'Catch me at my shop if you’re looking to trade.', responses: ['Leave.'] };
    }
    const responses = ['Buy', 'Sell', 'Leave.'];
    const responseEffects = [{ shop: 'buy' }, { shop: 'sell' }, null];
    // (Bram's crate delivery is added for every tavern keeper by
    // withVegDelivery in openNpcDialog, 2026-11-03.)
    // Sorcha's smithing quest (2026-08-03): "Can you make weapons?" now offers a
    // fetch quest for ore; once active and holding ore, a turn-in; once done the
    // longsword just shows in her Buy stock (questStock, above).
    if (npc.id === 'sorcha') {
      const st = questStatus('sorcha_ore');
      const oreHeld = inventory.find((it) => it.id === 'metallic_ore')?.qty || 0;
      const hasOre = oreHeld >= 2; // she needs two (2026-12-21)
      if (st === 'none') {
        responses.unshift('Can you make weapons?');
        responseEffects.unshift({ sorchaOffer: true });
      } else if (st === 'active' && hasOre) {
        responses.unshift('Here’s two chunks of metallic ore.');
        responseEffects.unshift({ sorchaTurnIn: true });
      } else if (st === 'completed' && craftOrdered('sorcha_longsword') && !(npc.stockLeft?.longsword === 0)) {
        // Asking after it (2026-12-02). Once she's sold it the option drops.
        responses.unshift('Is the longsword ready?');
        responseEffects.unshift({ followUp: craftIsReady('sorcha_longsword') ? 'It is. On the rack, keen as a winter wind. Have a look under Buy.' : 'Not yet. It’s still in the quench barrel half the day and on the grindstone the other half. Come back in a while.' });
      } else if (st === 'active') {
        responses.unshift('About that ore…');
        responseEffects.unshift({ followUp: oreHeld === 1 ? 'One chunk? That’s a good start, and half a sword. Bring me a second and I’ll get the forge roaring.' : 'Still empty-handed? A longsword won’t forge itself out of good intentions. Bring me two chunks of metallic ore — you’ll find it in the deep places, if you’ve the nerve.' });
      }
    }
    // Kenric's pastry for Adaline (2026-11-11, Danny). Offer, nudge, egg
    // turn-in (he bakes it and hands it over), then "take it to her".
    if (npc.id === 'kwame') {
      const st = questStatus('kwame_pastry');
      const has = (id) => inventory.some((it) => it.id === id);
      let opt = null;
      if (st === 'none') opt = ['You seem distracted.', { kwameOffer: true }];
      else if (st === 'active' && has('kwame_pastry')) opt = ['About the pastry…', { followUp: KWAME_GO_ON }];
      else if (st === 'active' && craftOrdered('kwame_pastry')) opt = ['Is the pastry ready?', { kwamePickup: true }];
      else if (st === 'active' && has('egg')) opt = ['I’ve brought you an egg.', { kwameTurnIn: true }];
      else if (st === 'active') opt = ['About that egg…', { followUp: KWAME_WAITING }];
      if (opt) { responses.unshift(opt[0]); responseEffects.unshift(opt[1]); }
      if (st === 'completed') return withChatter({ line: KWAME_AFTER, responses, responseEffects }, npc);
    }
    // Namira Vesper, the arcanist (2026-11-05): Lily's stone and Ysra's staff.
    if (npc.id === 'nkemi_vesper') {
      const has = (id) => inventory.some((it) => it.id === id);
      const opts = [];
      if (nkemiStone === 'none' && has('mysterious_rock')) opts.push(['Show her the strange stone.', { nkemiStoneShow: true }]);
      if (nkemiStone === 'given' || nkemiStone === 'ready') opts.push(['Is the stone ready?', { nkemiStoneReady: true }]);
      if (nkemiStaff === 'none' && has('staff')) opts.push(['Show her Ysra’s staff.', { nkemiStaffShow: true }]);
      if (nkemiStaff === 'broken') opts.push(['About the gem from the staff…', { nkemiStaffOffer: true }]);
      if (regaliaHeld().length) {
        const r = withRegalia({ line: '', responses: ['Leave.'], responseEffects: [null] });
        opts.push([r.responses[0], { namiraRegalia: true, back: null }]);
      }
      opts.push(['Ask about the court wizard.', { followUp: NKEMI_WIZARD }]);
      // Buy, Sell, (stone), (staff), wizard, Leave (2026-11-06, Danny).
      responses.splice(2, 0, ...opts.map((o) => o[0]));
      responseEffects.splice(2, 0, ...opts.map((o) => o[1]));
    }
    // Rodrigo Valdane and the three demon-royal weapons (2026-12-02).
    if (npc.id === 'rodrigo_valdane') {
      const held = ROYAL_WEAPONS.filter((id) => inventory.some((it) => it.id === id));
      let opt = null;
      if (glaiveStage === 'none' && held.length) opt = ['Can you tell me anything about this weapon?', { rodrigoAsk: true }];
      else if (glaiveStage === 'forging') opt = ['Is it finished?', { rodrigoGlaive: true }];
      if (opt) { responses.splice(2, 0, opt[0]); responseEffects.splice(2, 0, opt[1]); }
    }
    // Harlan Brewick's hearty gruel (2026-12-17).
    if (npc.id === 'harlan_brewick') {
      const opt = harlanGruelOption();
      responses.splice(2, 0, opt[0]); responseEffects.splice(2, 0, opt[1]);
    }
    // Durgan Coldforge: the rest of his armor needs ore (2026-11-06).
    if (npc.id === 'durgan_coldforge') {
      const ore = inventory.find((it) => it.id === 'metallic_ore')?.qty || 0;
      const opt = durganOreOption(ore);
      if (opt?.[1].durganOffer) {
        // The offer follows his boast about the armor (nested chatter,
        // 2026-11-19) instead of crowding his opening menu.
        npc = { ...npc, chatter: npc.chatter.map((c) => (c.q === 'Is your armor any good?' ? { ...c, more: [{ q: opt[0], effect: opt[1] }, ...(c.more || [])] } : c)) };
      } else if (opt) { responses.splice(2, 0, opt[0]); responseEffects.splice(2, 0, opt[1]); }
    }
    // Small talk topics (npc.chatter) go just before "Leave."
    return withChatter({ line: npc.dialog.line, responses, responseEffects }, npc);
  }

  // Append an NPC's chatter topics (npc.chatter: [{ q, a }] or [{ q, effect }])
  // to a dialog just before its trailing close response. Each topic is a
  // player line (q) whose effect is either a plain followUp reply (a) —
  // reusing the existing followUp/Go-back machinery so a conversation
  // branches into a topic and returns — or, for a topic that needs its own
  // custom branching (2026-09-10, e.g. Senna's Drownweft mention, which
  // shuts down hard if pressed further rather than just showing one line), a
  // hand-rolled `effect` object handled in applyResponseEffect instead.
  // No-op for NPCs without chatter, so it's safe to run on every dialog.
  function withChatter(dialog, npc) {
    if (!npc.chatter?.length) return dialog;
    // Only fold chatter into an ordinary "…, Leave." dialog — never into a
    // quest offer/turn-in (whose last response is an Accept/Decline/thank-you,
    // not "Leave."), so the quest choices stay uncluttered (2026-07-19).
    if (dialog.responses[dialog.responses.length - 1] !== 'Leave.') return dialog;
    const responses = [...dialog.responses];
    const effects = dialog.responseEffects ? [...dialog.responseEffects] : responses.map(() => null);
    const at = Math.max(0, responses.length - 1); // before the trailing "Leave."
    responses.splice(at, 0, ...npc.chatter.map((c) => c.q));
    effects.splice(at, 0, ...npc.chatter.map(chatterEffect));
    return { ...dialog, responses, responseEffects: effects };
  }
  // A chatter topic's effect. A topic can carry `more: [{ q, a, more? }]`,
  // follow-up questions that only appear once its answer has been heard
  // (2026-11-19, Danny: long menus pushed the dialog box down, so topics
  // branch off one another instead of all showing up front).
  function chatterEffect(c) {
    return c.effect || (c.more?.length ? { followUp: c.a, more: c.more } : { followUp: c.a });
  }

  // The temple priestess (Elowen) offers a blessing service: 1 gold for +1 HP
  // (2026-07-28, Danny). Injected just before the dialog's trailing close/decline
  // response, the same way chatter is — but its effect is a real transaction
  // ({ blessing: true }) rather than a flavor reply. It attaches to her ordinary
  // dialog AND her pre-quest bread offer (last response 'Not just now.'), so the
  // blessing is always available at the temple; it's deliberately NOT added to
  // her quest turn-in screen (a reward choice, neither of those closers).
  const BLESSING_CLOSERS = ['Leave.', 'Not just now.'];
  const BLESSING_LABEL = 'Receive a blessing. (1 gold)';
  const SORAYA_BLESSING_COST = 5;
  const SORAYA_BLESSING_LABEL = `Receive Aeluna’s blessing. (${SORAYA_BLESSING_COST} gold)`;
  function withBlessing(dialog, npc) {
    const isSoraya = npc.id === 'soraya_dawnveil';
    if ((npc.id !== 'elowen' && !isSoraya) || !dialog.responses?.length) return dialog;
    if (isSoraya ? sorayaBlessedThisVisit : elowenBlessedThisVisit) return dialog; // already blessed this visit — no option until you return
    if (!BLESSING_CLOSERS.includes(dialog.responses[dialog.responses.length - 1])) return dialog;
    const responses = [...dialog.responses];
    const effects = dialog.responseEffects ? [...dialog.responseEffects] : responses.map(() => null);
    const at = Math.max(0, responses.length - 1);
    responses.splice(at, 0, isSoraya ? SORAYA_BLESSING_LABEL : BLESSING_LABEL);
    effects.splice(at, 0, { blessing: true });
    return { ...dialog, responses, responseEffects: effects };
  }
  // Return a copy of a dialog-content object with the blessing option removed —
  // used for the go-back menu after a blessing is spent this visit (2026-07-31).
  function stripBlessingOption(d) {
    let idx = (d.responses || []).indexOf(BLESSING_LABEL);
    if (idx < 0) idx = (d.responses || []).indexOf(SORAYA_BLESSING_LABEL);
    if (idx < 0) return d;
    const responses = d.responses.slice();
    const responseEffects = (d.responseEffects || d.responses.map(() => null)).slice();
    responses.splice(idx, 1);
    responseEffects.splice(idx, 1);
    return { line: d.line, responses, responseEffects };
  }

  // A quest-driven NPC who ALSO sells goods (2026-09-13, first case: Roderick
  // Vane) can't route through the generic `npc.vendor` dispatch in
  // openNpcDialog — their own `npc.id` branch is checked first (so
  // buildVendorDialog never runs for them). This folds Buy/Sell into
  // whatever custom dialog they'd show anyway, spliced in right before the
  // dialog's own trailing "walk away" response — same trick as
  // withChatter/withBlessing, but not limited to a 'Leave.' closer, since a
  // quest-branching NPC's closers vary by state ('Not my business.'/'Not
  // yet.'/'Leave.', for Roderick). Buy/Sell only appear while the NPC is
  // actually home behind the counter (mirrors every other vendor); their own
  // quest/story dialogue has no such gate and is unaffected by this.
  function withShop(dialog, npcId) {
    const live = world.npcs.find((n) => n.id === npcId);
    if (!live?.vendor || (live.home && !live.atHome) || !dialog.responses?.length) return dialog; // homeless vendors (the Reedwalkers) trade anywhere — see buildVendorDialog
    const responses = [...dialog.responses];
    const effects = dialog.responseEffects ? [...dialog.responseEffects] : responses.map(() => null);
    const at = Math.max(0, responses.length - 1);
    responses.splice(at, 0, 'Buy', 'Sell');
    effects.splice(at, 0, { shop: 'buy' }, { shop: 'sell' });
    return { ...dialog, responses, responseEffects: effects };
  }

  function openVendorShop(npcArg, mode) {
    // openNpcDialog passes a shallow COPY of the npc (`{ ...npc, dialog }`), so
    // mutating its gold wouldn't stick. Resolve the live world instance by id
    // so a vendor's purse actually changes across the session.
    const npc = world.npcs.find((n) => n.id === npcArg.id) || npcArg;
    // A stock entry is either an id string (infinite supply) or { id, qty }
    // (limited — e.g. Emeric's 3 tins of bait). Limited counts live on the live
    // npc (npc.stockLeft) so they deplete as the player buys and persist for
    // the session.
    const stockList = (npc.stock || []).map((s) => (typeof s === 'string' ? { id: s, qty: Infinity } : s));
    // Quest-gated stock (2026-08-03): items that only appear in Buy once a quest
    // is completed — e.g. Sorcha's longsword after her ore quest. Gated on the
    // persisted quest status, so it survives a reload; the remaining count still
    // lives in stockLeft (so buying the forged longsword empties it for good).
    for (const q of (npc.questStock || [])) {
      // `craft` (2026-12-02): the smith still has to forge it. No craft record
      // (a save from before crafting took time) counts as already made.
      if (questStatus(q.questId) === 'completed' && (!q.craft || !craftBusy(q.craft))) stockList.push({ id: q.id, qty: q.qty ?? Infinity });
    }
    // Craft-gated stock (2026-12-02, Rodrigo's Infernal Glaive): on the rack once
    // the craft is finished.
    for (const c of (npc.craftStock || [])) {
      if (craftIsReady(c.craft)) stockList.push({ id: c.id, qty: c.qty ?? Infinity });
    }
    npc.stockLeft = npc.stockLeft || {};
    // stockBase (2026-10-11) remembers the stock size each count was seeded
    // from, so raising a vendor's stock in scene data tops up saves that had
    // already opened the shop (they'd otherwise keep the old, depleted
    // count). Saves from before stockBase existed fall back to the entry's
    // `prevQty` (the size it was raised from), else assume no change.
    // Works both ways (2026-10-12): lowering a count takes the difference
    // back off, floored at 0, so a stock raised and then reverted (Emeric's
    // bait 5 -> 7 -> 5) doesn't leave the top-up behind in saves that got it.
    npc.stockBase = npc.stockBase || {};
    for (const s of stockList) {
      if (s.qty === Infinity) continue;
      if (npc.stockLeft[s.id] === undefined) npc.stockLeft[s.id] = s.qty;
      else {
        const base = npc.stockBase[s.id] ?? s.prevQty ?? s.qty;
        if (s.qty !== base) npc.stockLeft[s.id] = Math.max(0, npc.stockLeft[s.id] + s.qty - base);
      }
      npc.stockBase[s.id] = s.qty;
    }
    // Items the player has sold this vendor (2026-07-17, Danny): they go into
    // the vendor's stock and become buyable back at full catalog price. Lives
    // on the live npc so it persists for the session, same as stockLeft.
    npc.resale = npc.resale || {};
    // Available buy quantity per id = base stock (infinite or stockLeft) plus
    // anything resold to this vendor.
    const availById = () => {
      const m = {};
      for (const s of stockList) m[s.id] = s.qty === Infinity ? Infinity : (npc.stockLeft[s.id] ?? 0);
      for (const id in npc.resale) {
        if ((npc.resale[id] ?? 0) > 0) m[id] = m[id] === Infinity ? Infinity : (m[id] ?? 0) + npc.resale[id];
      }
      return m;
    };
    // qty = how many the vendor has left (Infinity = unbounded, no count shown).
    const buyList = () => {
      const avail = availById();
      return Object.keys(avail)
        .map((id) => ({ id, def: ITEMS[id], qty: avail[id] }))
        .filter((e) => e.qty > 0 && e.def?.price != null)
        .map((e) => ({ ...e, price: buyPrice(npc, e.def) }));
    };
    const sellList = () => inventory
      .map((e) => ({ id: e.id, def: ITEMS[e.id], qty: e.qty }))
      .filter(({ def }) => def && !def.questItem && def.price != null)
      .map((e) => ({ ...e, price: sellValue(e.def) }))
      .sort(byKind);
    // Roderick's menu is state-built (his lockbox quest + withShop), not the
    // standard vendor menu.
    const menu = () => (npc.id === 'roderick_vane' ? buildRoderickDialog() : buildVendorDialog(npc));
    // Money changes hands BOTH ways: a purchase moves the price into the
    // vendor's purse; a sale pays out of it (and can't happen if the vendor's
    // short). addItem/removeItem run silent so only the coin sound plays.
    function buy(id) {
      const d = ITEMS[id];
      const price = d ? buyPrice(npc, d) : 0;
      if (!d || stats.gold < price) { audio.sfx(audio.SFX.denied); ui.toast('You can’t afford that.'); return; }
      spendGold(price);
      npc.gold = (npc.gold || 0) + price;
      // Deplete resold stock first, then any limited base stock (infinite
      // base stock has no counter to touch).
      if ((npc.resale[id] ?? 0) > 0) npc.resale[id] -= 1;
      else if (npc.stockLeft[id] !== undefined) npc.stockLeft[id] -= 1;
      addItem(id, 1, true);
      // Rodrigo hands the Infernal Glaive over himself (2026-12-02).
      if (id === 'infernal_glaive' && npc.id === 'rodrigo_valdane') {
        glaiveStage = 'bought';
        ui.closeShop();
        ui.showReceivedItem(d);
        ui.updateDialogContent({ line: RODRIGO_SOLD, responses: ['Leave.'] });
      }
    }
    function sell(id) {
      const d = ITEMS[id];
      if (!d || !inventory.find((e) => e.id === id)) return;
      const value = sellValue(d);
      if ((npc.gold || 0) < value) { audio.sfx(audio.SFX.denied); ui.toast('I haven’t the coin for that right now.'); return; }
      removeItem(id, 1, true);
      addGold(value);
      npc.gold -= value;
      if (!d.noResale) npc.resale[id] = (npc.resale[id] ?? 0) + 1; // now buyable from this vendor (not the Bag of Crowns: spent, gone)
      if (d.failsQuest && questStatus(d.failsQuest) === 'active') failQuest(d.failsQuest);
    }
    ui.openShop({
      vendor: npc,
      tab: mode,
      list: (tab) => (tab === 'buy' ? buyList() : sellList()),
      item: (id, tab) => {
        const d = ITEMS[id];
        const view = { name: d.name, image: d.image, glow: d.glow, desc: d.description, effects: effectLinesFor(d) };
        const worn = d.slot && equipment[d.slot] === id && inventory.find((e) => e.id === id)?.qty === 1;
        if (tab === 'sell' && worn) view.note = 'Equipped';
        return view;
      },
      purses: () => ({ player: stats.gold, vendor: npc.gold || 0 }),
      onTrade: (tab, id) => (tab === 'buy' ? buy(id) : sell(id)),
      onBack: () => ui.updateDialogContent(menu()), // a trade can change it
    });
  }

  // ---- Calder Rusk (D1, 2026-07-25) ----
  // State-built dialogue. Pre-quest, the player can ask his backstory (pure
  // lore) or why he's out here alone — the latter is what actually reveals
  // and offers the keepsake quest.
  // Accepting starts `calder_keepsake` (recover Marigold's portrait from the
  // wreck). While it's active he asks after it — and if the player is carrying
  // the portrait, offers to turn it in (completes the quest + a gold thanks).
  const CALDER_STORY = 'Calder Rusk — captain of the Gull’s Regret, once, before she was a captain’s shame. That broken-backed hull rotting out on the sand is all that’s left of her. We ran aground in a storm, a black night with waves like moving hills, timbers screaming as she struck the shoal. My crew lived through it — every last one of them — and then, once the storm had passed and there was no captain’s authority left to fear, they turned on me. Split the hold between them, weighed out their shares of the loot we’d been carrying, and rowed north for Tidewrack, that little fishing village up the coast, to play at being honest men with another man’s gold in their pockets. Left me here to the gulls, with nothing but what I could drag out of the surf. So I stayed. Salvaged what timber the sea hadn’t swallowed, raised this hut plank by plank with my own two hands, and hid away what little gold they never got their claws on — buried deep enough even the tide won’t find it.';
  // Shortened 2026-09-11 (Danny: "his dialogue path to get to his quest is
  // way too long... shorten it"), then partly reverted the same day (Danny:
  // the offer must come through an actual conversation, not be visible
  // before he's told the player anything), then relabeled again the same
  // day (Danny: make the question more general -- "why are you out here
  // by yourself?" instead of the narrower "what do you need help with?").
  // Net change from the original: the top-level option that leads here is
  // now "Why are you out here by yourself?" instead of the old "Anything I
  // should watch out for?" (which didn't obviously sound like the path to
  // a quest), and there's no more forced "Who are you?" + "Go back."
  // detour in the way — still one real exchange before the offer, same as
  // Mara's, just without the wasted round trip.
  const CALDER_DANGERS = 'Why am I out here alone? Because this beach is no place for soft company. It crawls with cragclaws — snapping, scuttling brutes that lower their heads and charge the moment they catch your scent. And there are miremen about too, things that heave up out of the muck without so much as a ripple of warning. Don’t go tangling with either half-armed — if one comes at you and you’re not ready, put your back to it and run. That’s the whole of why I keep to this hut and don’t go wandering. But listen — since you’re able-bodied, and I’m not fool enough to turn away a friendly face: out in the wreck, in what’s left of the aft cabin, there’s something of mine. Worth more to me than every coin I ever buried, and I’ll say no more than that. I can’t get past those creatures to reach it — but you might. Bring it back to me, and you’ll have my deepest thanks. Will you do it?';

  function calderHasPainting() { return inventory.some((it) => it.id === 'marisol_rusk_painting'); }

  function buildCalderDialog() {
    const status = questStatus('calder_keepsake');
    if (status === 'completed') {
      return { line: 'You gave an old wreck of a man his heart back, friend. My door’s always open — and the gold in that southern cave is yours, every coin. Fair winds to you.', responses: ['Leave.'] };
    }
    // Turning in the portrait works whether or not the quest was ever formally
    // started (2026-07-28, Danny): if the player finds it before asking, his
    // reaction is the same, and handing it over completes the quest all the same.
    if (calderHasPainting()) {
      return {
        line: 'Hold on — that oilcloth bundle under your arm. Is that… let me see it. Please.',
        responses: ['Give him the portrait.', 'Not yet.'],
        responseEffects: [{ giveCalderPainting: true }, { followUp: 'Take your time. Just… mind it stays dry.', noBack: true }],
      };
    }
    if (status === 'active') {
      return { line: 'Any luck out in the wreck? It’ll be in what’s left of the aft cabin. Watch yourself out there — those creatures don’t give ground.', responses: ['Leave.'] };
    }
    // Pre-quest (status 'none', no painting yet). First-ever approach does
    // NOT offer the quest here (2026-09-11, Danny) — the player has to ask
    // what's wrong first, same as any other quest-giver; the offer only
    // shows up in a menu once that conversation has actually happened.
    if (calderToldDangers) {
      // He's already explained himself at least once this game — re-approaching
      // offers straight away rather than forcing the same explanation again.
      return {
        line: 'Back again? Good — the company does me good. So — will you help me?',
        responses: ['I’ll bring it back to you.', 'Who are you?', 'Leave.'],
        responseEffects: [{ acceptKeepsake: true }, { tellStory: true }, null],
      };
    }
    const line = calderToldStory
      ? 'Back again? Good — the company does me good. What else is on your mind?'
      : 'Company! Now there’s a tide I didn’t expect. Come in off the sand, friend — mind the driftwood. It’s been a long stretch since a face washed up here that wasn’t a crab’s. Ask what you like.';
    return {
      line,
      responses: ['Who are you?', 'Why are you out here by yourself?', 'Leave.'],
      responseEffects: [{ tellStory: true }, { tellDangers: true }, null],
    };
  }

  // ---- Mara Hollowmast (C1D, 2026-09-12; dialogue corrected 2026-09-12) ----
  // The last survivor of the Maiden's Grace's crew, found injured in the
  // flooded hold: miremen swarmed the ship as it coasted into port (the same
  // creatures roaming every level of the wreck) and killed the rest of the
  // crew before she went still and hid — NOT a mutiny. Backstory -> thanks ->
  // an explicit accept/refuse choice over her cutlass (see
  // maraHollowmastThanks and the two effects below); she leaves under her
  // own power either way, she was never too hurt to climb. No cutscene — an
  // earlier scripted walk-off froze the game and was removed;
  // finalizeMaraHollowmastRescue() below runs immediately once the player
  // resolves the cutlass offer, marking her defeated on C1D (gone from the
  // hold for good) and revealing her in C1 living with her husband Garrick —
  // see enterScene's `mara_hollowmast_town` reveal and maraHollowmastRescued.
  // 2026-11-23 (Danny): Mara is the Maiden's Grace's captain. Garrick sends
  // the player (c1_find_mara) with her old cutlass; offering it back, she
  // insists the player keep it. Freeing her completes c1_find_mara.
  const MARA_HOLD_STORY = 'Captain Mara Hollowmast, of this ship, for what that’s worth now. We were two days out from home when they came up over the rails at night. Dozens of them. We fought them across the deck, all of us, and we lost. I took a hook in the side and got down here, and they let the ship drift. I’ve been listening to them walk over my head ever since.';
  const MARA_HOLD_THANKS = 'Garrick? He’s… he’s all right? Then I’m going home. Give me your arm. I’m hurt, but I can climb.';
  const MARA_HOLD_SEES_CUTLASS = 'Garrick? He’s… he’s all right? Then I’m going home. Give me your arm. I’m hurt, but I can climb. Wait. That’s my old cutlass on your belt. I left that with him for luck.';
  const MARA_HOLD_KEEP_IT = 'She closes your hand back around the hilt. “No. It did exactly what I left it home to do. It brought me home. It’s yours now, and you’ve more than earned it.” She pulls herself upright and makes for the ladder. By the time you reach the shore, she’s already at Garrick’s door.';
  const MARA_HOLD_LEAVES = 'She pulls herself upright and makes for the ladder, one hand on the wall. By the time you reach the shore, she’s already at Garrick’s door.';
  function buildMaraHollowmastDialog() {
    return {
      line: 'A woman is slumped against a barrel, one hand pressed to a bandaged wound at her side, a broken sabre across her knees. She flinches at your footsteps, then goes still with disbelief. “You’re… you’re not one of them. Oh, thank the tides.”',
      responses: ['What happened here?', 'Leave.'],
      responseEffects: [{ maraHollowmastStory: true }, null],
    };
  }

  // Runs the moment the player resolves Mara's cutlass offer (accept or
  // refuse) — she's leaving the hold either way, so this isn't conditional
  // on the item. Marks her gone from C1D for good and reveals her in C1,
  // saving right away (same as any other kill/turn-in, 2026-09-12).
  function finalizeMaraHollowmastRescue() {
    const live = world.npcs.find((n) => n.id === 'mara_hollowmast');
    if (live) live.defeated = true;
    maraHollowmastRescued = true;
    if (questStatus('c1_find_mara') === 'none') startQuest('c1_find_mara');
    completeQuest('c1_find_mara');
    const townMara = worlds['C1']?.npcs.find((n) => n.id === 'mara_hollowmast_town');
    if (townMara) townMara.defeated = false;
    applyGarrickRescueState(worlds['C1']?.npcs.find((n) => n.id === 'garrick_hollowmast'));
    requestAutosave();
  }

  // Garrick Hollowmast's relief once his wife is safely home (2026-09-12) —
  // portrait and dialogue swap from worried-dockhand to relieved-husband.
  // Applied live the instant she's rescued (finalizeMaraHollowmastRescue,
  // above) and re-applied on every FRESH build of C1 (enterScene) so a save
  // made after the rescue starts him in the right state too — same pattern
  // as mara_hollowmast_town's defeated-gated reveal. Never reverts, since
  // maraHollowmastRescued itself never reverts.
  // ---- Garrick Hollowmast (C1), state-built since 2026-11-23 ----
  const GARRICK_OPEN = 'His eyes keep drifting past you to the harbour, to the ship at the end of the dock. “Sorry. I can’t stop looking at her.”';
  const GARRICK_STORY = '“The Maiden’s Grace. My wife’s ship. Mara’s her captain.” His voice cracks on it. “They were due back a month ago. Then Cade spotted her drifting into the bay with not a soul on deck, and we rowed out and towed her in to the dock. Only when we tied her off did we see what was aboard. Miremen, deck to hold. The crew’s all given up for dead. Half this town lost someone on that ship.” He grips the rail. “But Mara wouldn’t go down without a fight. Not her. If anyone’s still alive in there, it’s her. Will you search the ship? Any trace of her at all.”';
  const GARRICK_ACCEPT = 'He presses a cutlass into your hands, worn smooth at the grip. “That’s hers. She leaves it with me every voyage, for luck. Says it’s how she knows she’ll come home for it. Take it in there. Maybe it can still bring her home.” (Received Mara’s Cutlass.)';
  const GARRICK_ACTIVE = 'Any sign of her? Anything? …No. Keep looking. Please. She’s in there somewhere, I know it.';
  const GARRICK_LATE_CUTLASS = 'He goes into the house and comes back with a worn cutlass. “Mara’s. She left it with me for luck, and look, it worked. She wants you to have it. So do I.” (Received Mara’s Cutlass.)';
  const GARRICK_RESCUED_LINE = 'He can’t stop smiling. “She’s home,” he says, nodding at the house behind him, where you can hear Mara humming through the open window. “Sleeping through the night again. I don’t know how I’ll ever repay you. Our door’s open to you, both of ours.”';
  const GARRICK_RESCUED_CHATTER = [
    { q: 'How’s Mara settling in?', a: 'Better every day. She still jumps at a splash down by the water, and who could blame her. But she’s talking about the next voyage already, and that’s my Mara.' },
    { q: 'What happens to the ship now?', a: 'Tidewrack lives on that ship. Every barrel of salt fish we send up the coast goes out in her hold. Clear her out and she’ll sail again. Mara means to be at the wheel.' },
  ];
  function buildGarrickDialog() {
    if (maraHollowmastRescued) {
      if (!maraCutlassGiven) return { line: GARRICK_RESCUED_LINE, responses: ['I’m glad she’s home.'], responseEffects: [{ garrickThankCutlass: true }] };
      return { line: GARRICK_RESCUED_LINE, responses: ['Leave.'] };
    }
    if (questStatus('c1_find_mara') === 'active') return { line: GARRICK_ACTIVE, responses: ['Leave.'] };
    return { line: GARRICK_OPEN, responses: ['What’s wrong?', 'Leave.'], responseEffects: [{ garrickStory: true }, null] };
  }
  function applyGarrickRescueState(garrick) {
    if (!garrick || !maraHollowmastRescued) return;
    garrick.portrait = 'assets/images/garrick_hollowmast_2.png';
    garrick.chatter = GARRICK_RESCUED_CHATTER;
  }

  // ---- Mara Vellorne (C4, 2026-08-02) — state-built dialog, like Calder's ----
  // An adventurer from distant Vaelanor, summoned to Aldermoor by King Aldric
  // over a grave matter and robbed by the clearing's bramblekin. She offers a
  // fetch quest for her stolen belongings (a royal summons among them). On
  // turn-in the player either hands them over honestly (a gold reward — and she
  // INSISTS they keep the summons) or lies and keeps everything; EITHER way the
  // quest completes, and the player keeps the royal summons both ways (a
  // deliberate northward-pull hook toward Castle Aldermoor). Concise, per the
  // game's dialogue style, with the lore woven in lightly.
  const MARA_REWARD = 20; // honest turn-in reward
  const MARA_TWO_SUMMONS = 'Honest to a fault — the world could stand more of your sort. Here, for your trouble. Wait. You’ve another summons already? Edmund Fairlock’s mark, from the counting house. Well, then. One’s all the king needs to see, and yours has a Kingsreach seal on it. I’ll keep mine. If Vozhik and I ever get back on a horse, I’d like to hand Vaelanor’s answer over myself. Take yours to Kingsreach. Put it in King Aldric’s hand and tell him Vaelanor answered, just not the way he expected. Will you go?';
  function hasSummons() { return inventory.some((it) => it.id === 'royal_summons'); }
  function buildMaraDialog() {
    const status = questStatus('mara_belongings');
    if (status === 'completed') {
      const kq = questStatus('visit_the_king');
      if (kq === 'none') {
        // Said "Not yet" at the end of her quest: she asks again.
        return maraToldTruth === false
          ? { line: 'Still no sign of the summons, I suppose. Will you go to Kingsreach and tell King Aldric what happened to us out here?',
              responses: ['I’ll tell the king.', 'Leave.'], responseEffects: [{ maraKing: true }, null] }
          : { line: 'You’ve still got the summons, I hope. Will you take it north to Kingsreach and put it in the king’s hand?',
              responses: ['I’ll take it to the king.', 'Leave.'], responseEffects: [{ maraKing: true }, null] };
      }
      return { line: maraToldTruth === false
        ? 'Safe roads, friend. If you reach the king before we do, tell him we haven’t forgotten him.'
        : 'Safe roads, friend. Get that summons to the king — Aldermoor won’t wait forever.', responses: ['Leave.'] };
    }
    // Turn-in offered whenever the summons is in hand — even if the quest was
    // never formally accepted (the player may loot the chest before talking to
    // her); the effects start the quest first if needed, like Calder's painting.
    if (hasSummons()) {
      return {
        line: 'You found them — and the summons, thank the tides for that! So… how did it go out there? Did you get it all back?',
        responses: ['Here — it’s all yours.', '(Lie) I couldn’t find a thing.', 'Give me a moment.'],
        responseEffects: [{ maraHandOver: true }, { maraLie: true }, { followUp: 'Don’t keep me waiting long. Nightfall’s no friend to us out here.', noBack: true }],
      };
    }
    if (status === 'active') {
      return { line: 'Any luck at the clearing? It’s the summons I need above all — I can’t face King Aldric without it, and I’ll not ride home to Vaelanor a failure.', responses: ['Leave.'] };
    }
    // Pre-quest: full self-introduction the first time; a shorter line on return
    // (or when going "back" from her lore aside), so she doesn't re-introduce.
    const line = maraMet
      ? 'Back again? Good — my belongings are still out there with those Bramblekin, if you’ve a mind to help. What do you say?'
      : 'You there — you’ve the look of someone who can handle a scrap. Mara Vellorne, at your service, and this is Vozhik. We rode all the way from Vaelanor at King Aldric’s summons — some grave trouble in Aldermoor he’d trust only to outside hands. Then the Bramblekin jumped us in the clearing and made off with everything we carried. Even the king’s own summons.';
    return {
      line,
      responses: ['I’ll get your things back.', 'Why send so far for help?', 'Leave.'],
      responseEffects: [{ maraAccept: true }, { maraLore: true }, null],
    };
  }

  // ---- Vozhik (C4, 2026-08-02) — Mara's companion, speaks no common tongue ----
  // A made-up language: pure nonsense, but every line closes on a real full
  // stop / bang / question mark. The player gets fun, confused reactions to each
  // line (gestures, since the protagonist is silent). Quit anytime via "Leave.",
  // but press on and after ~5 lines his patience runs out and he gives up on
  // you. A beat machine like openEdrasDialog / the well confrontation.
  const VOZHIK_LINES = [
    { line: 'Vresh-ka! Doln ma vresk tunda? Skree-lo, veth-morrund.',
      responses: ['Nod slowly.', 'Um… hello?', 'Leave.'] },
    { line: 'Ai, ai — glavæ tunn skree bo! Nyee doln vorra, ha?',
      responses: ['Nod enthusiastically.', 'Point at Vozhik. Point at yourself. Shrug.', 'Leave.'] },
    { line: 'Zhek. Zhek zhek zhek. Morrund ba tunda, skorn!',
      responses: ['Say “zhek” back to him.', 'Laugh nervously.', 'Leave.'] },
    { line: 'Melua skorn… bo veth doln, tunn nyee vresk-ta?',
      responses: ['Give a confident thumbs-up.', 'Stare blankly.', 'Leave.'] },
    { line: 'Vorra bo skree-lo! Doln ma? DOLN MA, tunda?',
      responses: ['Nod one final time.', 'Shrug helplessly.', 'Leave.'] },
  ];
  const VOZHIK_ANGRY = 'Nyee — NYEE! Bah. Vresh-ta skorn, bo-doln, nggh! Vozhik throws up his hands, mutters something that plainly needs no translation, and pointedly turns his back on you.';
  // Vozhik's "request" (2026-12-21, Danny). From his third line on, while the
  // quest hasn't started, the player can answer "…uh, yes?", which starts
  // vozhik_request. Nobody ever says what he asked for. Bringing him a frog
  // (the lotus pool in C3) completes it: he hands over an Arcana Potion.
  const VOZHIK_YES = '…uh, yes?';
  const VOZHIK_DELIGHT = 'Vozhik’s whole face lights up. “DOLN MA! Ai, ai, ai!” He seizes your hand and shakes it hard, points off into the trees, then back at you, then at the trees again. “Krrup! Krrup-ta, tunda!” He claps you on the shoulder, beaming. Apparently you have agreed to something.';
  const VOZHIK_WAITING = 'Vozhik spots you and lights up. “Ai! Krrup-ta? Doln ma?” He looks hopefully at your hands, then at your pack, then at your hands again.';
  const VOZHIK_SHRUG = 'Vozhik’s face falls. “…Nyee.” He sighs enormously, pats your arm as if you are trying your best, and points at the trees one more time. Slowly. For your benefit.';
  const VOZHIK_FROG = 'Vozhik goes completely still. Then he takes the frog in both hands as if it were made of glass, holds it up to his face, and the two of them regard each other for a long moment. “…Doln ma,” he whispers. The frog goes into his breast pocket. He digs through his pack and presses a small violet bottle into your hands, nodding hard. You still have no idea what just happened.';
  const VOZHIK_AFTER = 'Vozhik beams and pats his breast pocket. The pocket croaks. “Vresh-ka! Doln ma, tunda!”';
  const VOZHIK_VIEW = { id: 'vozhik', name: 'Vozhik', role: '', portrait: 'assets/images/Vozhik.png' };
  function openVozhikDialog(npc) {
    const q = questStatus('vozhik_request');
    if (q === 'active') { openVozhikWaiting(); return; }
    const content = (b) => {
      const L = VOZHIK_LINES[b];
      if (b === 0 && q === 'completed') return { line: VOZHIK_AFTER, responses: L.responses };
      if (b >= 2 && q === 'none') return { line: L.line, responses: [...L.responses.slice(0, -1), VOZHIK_YES, 'Leave.'] };
      return L;
    };
    let beat = 0, ended = false, cur = content(0);
    ui.openDialog({ ...VOZHIK_VIEW, dialog: cur }, null, (v, index) => {
      if (ended) return; // the last line's only option just closes
      const label = cur.responses[index];
      if (label === 'Leave.') return;
      if (label === VOZHIK_YES) {
        ended = true;
        startQuest('vozhik_request');
        ui.updateDialogContent({ line: VOZHIK_DELIGHT, responses: ['Leave.'] });
        return true;
      }
      beat += 1;
      if (beat < VOZHIK_LINES.length) { cur = content(beat); ui.updateDialogContent(cur); return true; }
      ended = true;
      ui.updateDialogContent({ line: VOZHIK_ANGRY, responses: ['Leave.'] });
      return true;
    });
  }
  function openVozhikWaiting() {
    const resp = inventory.some((it) => it.id === 'frog') ? ['Hold out the frog.', 'Shrug.', 'Leave.'] : ['Shrug.', 'Leave.'];
    let done = false;
    ui.openDialog({ ...VOZHIK_VIEW, dialog: { line: VOZHIK_WAITING, responses: resp } }, null, (v, index) => {
      if (done) return;
      const label = resp[index];
      if (label === 'Leave.') return;
      done = true;
      if (label === 'Shrug.') { ui.updateDialogContent({ line: VOZHIK_SHRUG, responses: ['Leave.'] }); return true; }
      removeItem('frog', 1, true);
      addItem('arcana_potion', 1, true);
      ui.showReceivedItem(ITEMS.arcana_potion);
      completeQuest('vozhik_request');
      requestAutosave();
      ui.updateDialogContent({ line: VOZHIK_FROG, responses: ['Leave.'] });
      return true;
    });
  }

  // ---- Cinder (C4, 2026-08-02) — Mara & Vozhik's horse ----
  // State-built like Gaffer's dialog, but Cinder's a GOOD horse: petting is
  // always warm (never a bite), and a "Feed Cinder some corn." option appears
  // whenever the player's carrying corn (consumes one ear, GAVE reveal). No
  // quest, no persistent state — just a pettable, feedable companion.
  const CINDER_PET_LINE = 'You run a hand down Cinder’s neck. She leans into it, ears swivelling, and lets out a long, contented huff. A good horse, through and through.';
  function buildCinderDialog() {
    // 2026-10-12 (Danny): Cinder wants an APPLE, and the feed option is always
    // on the list (the thrumhorn pattern) so a player can discover it.
    const responses = ['Pet Cinder.', 'Feed Cinder an apple.'];
    const effects = [{ followUp: CINDER_PET_LINE }, inventory.some((it) => it.id === 'apple') ? { feedCinder: true } : { noApple: true }];
    responses.push('Leave.');
    effects.push(null);
    return {
      line: 'Cinder the horse lifts her head as you approach, regarding you with warm, liquid eyes, and gives a soft whicker of greeting.',
      responses,
      responseEffects: effects,
    };
  }

  // ---- Kingsreach's chickens (B3, 2026-11-11, Danny) ----
  // Sir Clucksworth (rooster) and Dame Eggatha (hen), each in a pen. Same
  // shape as Gaffer/Cinder/the thrumhorn: two flavor options, a feed option
  // that's ALWAYS on the list (denied sound + a line without a chestnut), and
  // Leave. Each eats a chestnut. Eggatha lays ONE egg, the first time only
  // (2026-11-11, Danny); after that she turns chestnuts down. The persisted
  // clucksworthFed / eggathaFed flags drive that and their greetings.
  const CHICKENS = {
    sir_clucksworth: {
      line: 'A rooster of tremendous self-regard is patrolling his side of the fence. He stops, plants himself square in front of you, puffs up to roughly twice his size and fixes you with one furious orange eye. This is his pen. This is his garden. Going by his posture, this is also his town, and the king is here on sufferance.',
      lineFed: 'Sir Clucksworth spots you, remembers the chestnut, and recalculates. He still puffs himself up, out of habit, but he does it at you sideways now, which from a rooster is very nearly a bow.',
      options: [
        ['Salute him.', 'You give the rooster a crisp salute. Sir Clucksworth accepts it as no more than his due, and returns it in his own way: he throws back his head, flaps once and crows at you from a distance of about a foot. Your ears ring. Somewhere across the square a shutter bangs open and someone shouts something unrepeatable. He looks enormously pleased with himself.'],
        ['Ask if he’s really a knight.', 'He tilts his head one way. He tilts it the other. Then he makes a slow, deliberate circuit of the pen, chest out, spurs flashing, pausing at each fence post as if inspecting the guard. When he arrives back in front of you he says nothing, because he is a rooster. But you get the strong impression the answer is yes, and that you ought to have known.'],
      ],
      feed: 'Offer him a chestnut.',
      feedFirst: 'You hold the chestnut out over the fence. Sir Clucksworth regards it with deep suspicion, then with dawning respect, then snatches it from your fingers so fast you never see his head move. He drops it, pecks it twice to show it who’s in charge, swallows it in one heroic gulp and crows a victory loud enough to rattle the tavern windows. You have, it seems, been knighted. Or possibly he has knighted himself again. It’s hard to say.',
      feedAgain: 'Sir Clucksworth takes the chestnut with the air of a lord accepting tribute, gulps it down and crows. Then he crows again, in case anyone missed the first one.',
      noChestnut: 'You pat your pockets and come up with nothing. Sir Clucksworth watches the whole performance, unimpressed, then turns his back on you, fluffs his tail feathers pointedly in your direction and strolls off to inspect a pebble he finds more promising.',
    },
    dame_eggatha: {
      line: 'A plump, immaculately groomed hen settles herself against the fence and looks you up and down, the way a duchess looks at a muddy boot. She clucks once, softly. It is not an invitation. It is a verdict.',
      lineFed: 'Dame Eggatha sees you coming and makes a pleased, rolling sound deep in her throat, then glances pointedly at your pockets. She is fond of you. She is fonder of what you sometimes carry.',
      options: [
        ['Curtsy to her.', 'You attempt a curtsy. It is not a good curtsy. Dame Eggatha watches it with her head on one side, lets the silence stretch until it becomes painful, then gives one short cluck that conveys, quite clearly, that she has seen worse, though not recently, and never from anyone she respected.'],
        ['Ask if she has any eggs.', 'At the word “eggs” Dame Eggatha draws herself up to her full height and gives you a look of such withering offence that you take a step back from the fence. Eggs are not handed out to strangers. Eggs are earned. She settles back down, very deliberately, and arranges her feathers like a lady closing a jewellery box. Though she does, you notice, give your pockets a long, thoughtful look.'],
      ],
      feed: 'Offer her a chestnut.',
      feedFirst: 'You hold out the chestnut. Dame Eggatha inspects it from three angles, decides it will do, and accepts it with a single delicate peck. She eats it in small, ladylike bites. Then she rises, turns round twice, settles, makes a long, strained, deeply dignified noise that neither of you will ever mention again, and stands up. There is an egg. She nudges it to your side of the fence with her beak, warm and perfect, and looks away as though the whole business were beneath her.',
      done: 'Dame Eggatha looks at the chestnut. She looks at you. Then she turns her back with tremendous finality and settles onto her nest. One egg. She has made her contribution to this town, and she does not intend to repeat herself.',
      noChestnut: 'You come up empty-handed. Dame Eggatha looks at your hands, then at you, then settles very firmly onto her nest with the air of a bank closing its doors for the day.',
    },
  };
  function buildChickenDialog(id) {
    const C = CHICKENS[id];
    const fed = id === 'dame_eggatha' ? eggathaFed : clucksworthFed;
    const hasChestnut = inventory.some((it) => it.id === 'chestnut');
    return {
      line: fed ? C.lineFed : C.line,
      responses: [C.options[0][0], C.options[1][0], C.feed, 'Leave.'],
      responseEffects: [{ followUp: C.options[0][1] }, { followUp: C.options[1][1] },
        !hasChestnut ? { noChestnut: id } : (id === 'dame_eggatha' && eggathaFed) ? { eggathaDone: true } : { feedChicken: id }, null],
    };
  }

  // ---- West Kingsreach's horses (B1, 2026-11-15) ----
  // Baron (proud), Biscuit (the funny one, a thief) and Pewter (old and
  // sleepy) live in the three stalls at Tamsin Brackenhorn's stables. Same
  // shape as the chickens: two flavor options, a treat option that's ALWAYS on
  // the list, Leave. Each horse eats ONE treat (2026-11-15, Danny): Baron an
  // apple, Biscuit a carrot, Pewter wheat (2026-11-24; was bread). Tamsin tells you
  // which. Feeding plays the horse snort; talking plays the neigh
  // (DIALOGUE_SFX), which also sounds around the stables (`call`).
  const HORSE_SNORT = 'assets/audio/dragon-studio-horse-snort-364469.mp3';
  const HORSES = {
    baron: {
      line: 'A tall chestnut stallion regards you down the full length of his nose. There’s a small brass crest on his bridle and a parade-ground stiffness to the way he holds himself, as if a band might strike up at any moment and he intends to be ready.',
      options: [
        ['Pat his neck.', 'You reach up and pat Baron’s neck. He permits it the way a duke permits a peasant to hold his hat: briefly, and without looking at you. Then he shifts one hoof a polite inch away, which you understand to mean that will be all.'],
        ['Admire his bridle.', 'You admire the brass crest. Baron notices you noticing, lifts his head another inch and turns so the light catches it. Tamsin says he carried a knight of the realm for eleven years. He clearly hasn’t forgotten, and he’d rather you didn’t either.'],
      ],
      feed: 'Give Baron an apple.', treat: 'apple',
      fed: (t) => `Baron studies the ${t} for a long moment, as though it might be a trick. Then he takes it with great delicacy, chews slowly with his eyes half shut, and gives one short, approving snort. You are, provisionally, a person of quality.`,
      none: 'You hold out an empty hand with a flourish, as if presenting an apple. Baron looks at the hand. He looks at you. He lets out a long, weary breath through his nose: the sigh of a horse who once carried a knight of the realm and is now being pranked by a nobody with no apple.',
    },
    biscuit: {
      line: 'A golden buckskin mare has her nose in your bag before you’ve said a word. There’s a straw hat in her mouth. It is not her hat. A little wooden tag on her halter says BISCUIT, as if she needed introducing.',
      options: [
        ['Ask whose hat that is.', 'Biscuit looks at you with enormous, innocent eyes and chews the hat a little more. Somewhere across the paddock Tamsin shouts “That’s the third one this week!” Biscuit does not take the hat out of her mouth. Biscuit has no idea what hat you could possibly mean.'],
        ['Pat her nose.', 'You pat her nose. She leans in, delighted, and in the same smooth movement unbuckles the strap of your satchel with her lips. By the time you notice, she has a glove. You take the glove back. She takes the other glove. It goes on like this for some time.'],
      ],
      feed: 'Give Biscuit a carrot.', treat: 'carrot',
      fed: (t) => `The ${t} is gone before you’ve finished holding it out, and so, briefly, are two of your fingers. Biscuit crunches, sighs with pure happiness, then noses at your hand, your pocket, your other pocket, your ear and finally the top of your head, in case you were hiding more up there. You weren’t. She forgives you, mostly.`,
      none: 'You’ve got no carrot. Biscuit refuses to accept this. She searches both pockets, your bag, your sleeve and your hair, then eats one of your bootlaces out of pure spite and wanders off, wearing a straw hat that is definitely not hers.',
    },
    pewter: {
      line: 'An old dapple-gray mare dozes in her stall, lower lip hanging, one back hoof tipped up. She opens one eye at your approach, decides you’re harmless and leans her great soft head against your shoulder with a long contented breath.',
      options: [
        ['Scratch behind her ears.', 'You scratch behind her ears. Pewter’s eyes slide shut, her head grows heavier and heavier on your shoulder, and within a minute she is asleep standing up, snoring gently into your collar. You stay where you are. It seems rude to move.'],
        ['Ask how old she is.', 'Pewter doesn’t answer, being a horse. But the grey round her eyes and the white in her mane say plenty. Tamsin will tell you she’s twenty-four, that she taught half the children in West Kingsreach to ride, and that she has never once been in a hurry about anything.'],
      ],
      feed: 'Give Pewter some wheat.', treat: 'wheat',
      fed: (t) => `Pewter’s ears go up at the smell of the ${t}. She takes it very gently, with her soft whiskery lips, and eats it slowly, stalk by stalk, savouring every bite. When it’s gone she breathes warm air into your palm, as if to say thank you, and goes back to sleep on your shoulder.`,
      none: 'No wheat. Pewter noses your empty palm, finds nothing, and gives you a look of such gentle, grandmotherly disappointment that you briefly consider taking up farming. Then she falls asleep on your shoulder anyway, snoring.',
    },
  };
  // Simplified 2026-11-19 (Danny): each horse wants ONE treat. Have it = fed
  // line; don't = a funny line. Every horse fed at least once is recorded in
  // `horsesFed` (persisted) for Tamsin's quest, b1_horse_treats.
  let horsesFed = [];
  const horseHas = (id) => inventory.some((it) => it.id === id);
  function buildHorseDialog(id) {
    const H = HORSES[id];
    return {
      line: H.line,
      responses: [H.options[0][0], H.options[1][0], H.feed, 'Leave.'],
      responseEffects: [{ followUp: H.options[0][1] }, { followUp: H.options[1][1] }, { feedHorse: id }, null],
    };
  }

  // ---- The demon royals of the Emberhold (2026-11-20, Danny) ----
  // Kazharoth the Unburnt (B4F), his brother Vargoth Ashcleaver and his sister
  // Sythra Embercoil (B4E) stop the player to talk when they come near
  // (proximityTalk). Their topics are ordinary chatter (with `more`); the
  // conversation always ends with "Draw your weapon." or "Back away.", whose
  // lines come from the npc's `demonRoyal: { draw, back }`. NOT HOSTILE YET:
  // both endings just close the dialog. When the fights go in, start the
  // battle from "Draw your weapon." (and probably "Back away." too: they
  // inevitably attack) the way fightMorrowvane() does.
  // 2026-11-20: the fights are ON. Every way out of the conversation ends in
  // a battle: "Draw your weapon." and "Back away." show the royal's line with a
  // single "Fight." response, and closing the dialog by ANY route (that
  // response, Escape) starts the fight via the onClose hook openNpcDialog
  // installs for `demonRoyal` npcs (fightDemonRoyal).
  function buildDemonRoyalDialog(npc) {
    const base = withChatter({ line: npc.dialog.line, responses: ['Leave.'] }, npc);
    const responses = base.responses.slice(0, -1);
    const effects = (base.responseEffects || responses.map(() => null)).slice(0, responses.length);
    responses.push('Draw your weapon.', 'Back away.');
    effects.push({ demonLine: npc.demonRoyal.draw }, { demonLeave: true });
    demonLeaving = false;
    return { ...base, responses, responseEffects: effects };
  }
  // Trying to leave a royal (2026-11-20, Danny): "Back away." or Escape shows
  // their refusal with no options, holds it a few seconds after it finishes
  // typing, then the window closes and the fight starts (openNpcDialog's
  // onClose -> fightDemonRoyal).
  let demonLeaving = false;
  function demonLeave(npc) {
    if (demonLeaving) return;
    if (ui.isDialogOpen() && ui.currentResponses?.().join() === 'Fight.') { ui.closeDialog(); return; } // already drawn: just fight
    demonLeaving = true;
    const line = npc.demonRoyal.back;
    ui.updateDialogContent({ line, responses: [] });
    setTimeout(() => { demonLeaving = false; if (ui.isDialogOpen()) ui.closeDialog(); }, line.length * 22 + 2800);
  }
  // Win = gone (until the next load of a save from before the win). Flee = a 2s pause; the approach trigger
  // re-arms once the player has backed off (world.js proximityTalk hysteresis).
  function fightDemonRoyal(id) {
    const live = world.npcs.find((n) => n.id === id);
    if (!live || live.defeated) return;
    setTimeout(() => startBattle([id], (result) => {
      if (result === 'victory') { live.defeated = true; }
      else if (result === 'fled') { live.pause = 2; }
    }), 0);
  }

  // ---- Tamsin Brackenhorn's quest: a treat for each horse (B1, 2026-11-19) ----
  const TAMSIN_GOLD = 15;
  const TAMSIN_ASK = 'Need a hand with the horses?';
  const TAMSIN_OFFER = 'A hand? You could, as it happens. With the roads shut I’ve had no riders, and those three have gone sulky with boredom. A treat would lift them. But they’re fussy. Baron eats apples and nothing else, he thinks carrots are for peasants. Biscuit is a carrot horse through and through. Pewter was raised on a farm and won’t touch anything but good wheat, straight off the stalk. Give each of them their own treat and I’ll make it worth your while.';
  const TAMSIN_ACCEPT = 'Good. Apples for Baron, carrots for Biscuit, wheat for Pewter. And mind your fingers with the tan one.';
  const TAMSIN_THANKS = `All three? Baron is practically smiling, which for him is a scandal, and Pewter hasn’t been this awake in a month. Here, for your trouble. ${TAMSIN_GOLD} gold and a health potion. I keep a few for the horses, but I reckon you’ll need it more than they do.`;
  const HORSE_NAMES = { baron: 'Baron', biscuit: 'Biscuit', pewter: 'Pewter' };
  function horsesLeft() { return Object.keys(HORSES).filter((h) => !horsesFed.includes(h)); }
  function buildTamsinDialog() {
    const live = world.npcs.find((n) => n.id === 'tamsin_brackenhorn');
    const base = withChatter({ line: live.dialog.line, responses: [...live.dialog.responses] }, live);
    const st = questStatus('b1_horse_treats');
    let opt = null;
    if (st !== 'completed' && !horsesLeft().length) opt = ['I’ve fed all three horses.', { tamsinTurnIn: true }];
    else if (st === 'none') opt = [TAMSIN_ASK, { tamsinOffer: true }];
    else if (st === 'active') {
      const left = horsesLeft().map((h) => `${HORSE_NAMES[h]} (${ITEMS[HORSES[h].treat].name.toLowerCase()})`);
      opt = ['About the horses’ treats…', { followUp: `Still waiting on ${left.join(', ').replace(/, ([^,]*)$/, ' and $1')}. They’ll let you know when they’ve had theirs. Loudly.` }];
    }
    if (!opt) return base;
    const responses = [...base.responses]; const effects = base.responseEffects ? [...base.responseEffects] : responses.map(() => null);
    const at = responses.length - 1; // before the trailing "Leave."
    responses.splice(at, 0, opt[0]); effects.splice(at, 0, opt[1]);
    return { ...base, responses, responseEffects: effects };
  }

  // ---- Mirelle's vegetable run (D3, reworked 2026-11-03, Danny) ----
  // Three legs: a crate to the tavern in Millmere, then (if she was paid)
  // Tidewrack, then Kingsreach. After each delivery the keeper pays the
  // player; back at the farm the player either hands it over (next leg, or a
  // vitality potion after the third) or lies that the tavern never paid,
  // which ends the quest on the spot. All under the one `vegetable_delivery`
  // quest id so old saves carry over. `keeper` is the npc id who accepts the
  // crate (withVegDelivery adds the response to their dialogue).
  // ⚠️ Kingsreach has no tavern keeper yet (B3 has no NPCs and is locked):
  // set leg 3's `keeper` to their npc id when one exists. Until then the
  // third crate can be taken but not delivered.
  const MIRELLE_RUNS = [
    {
      keeper: 'bram', pay: 5,
      thanks: 'Bless you, dear. Mind the road. Bram at the tavern will be glad to see these.',
      quest: 'Carry a crate of vegetables from Mirelle’s farm to the tavern in Millmere.',
      waitLine: 'Any luck getting those vegetables to the tavern in Millmere? Bram will be wondering where I’ve got to.',
      askLine: 'Back already, and in one piece! Did Bram settle up for the vegetables, then?',
      payLabel: 'He did. Here’s your 5 gold.', lieLabel: '(Lie) He never paid a copper.',
      keeperLine: 'Mirelle’s crate. Been waiting on these! Here, five gold for her trouble. See it finds its way back to her, won’t you? Good lass, that one.',
      honestLine: 'Every coin of it. Bless you, dear. Honest folk are rarer than good weather these days. And that gives me an idea. Perrin runs the cookhouse down in Tidewrack Harbor, and since that ship drifted in, the whole town’s been scraping by on next to nothing. Would you carry him a crate? He’ll pay what he can.',
      lieLine: 'Not a copper? Bram? He’s poured for this family for twenty years. I’d have trusted him with the deed to the farm. That was our seed money for spring, dear. I don’t know how we’ll manage now. No more crates, not if this is how they do business. Thank you for carrying them all the same.',
    },
    {
      keeper: 'perrin_alders', pay: 8,
      quest: 'Carry a crate of Mirelle’s vegetables to Perrin’s cookhouse, the tavern in Tidewrack Harbor.',
      offerLine: 'Perrin’s cookhouse in Tidewrack is still waiting on a crate, if you’re willing. It’s a fair walk, I know.',
      acceptLabel: 'I’ll take a crate to Tidewrack.',
      thanks: 'You’re a dear. Perrin’s cookhouse is right on the harbor; follow the smell of stew.',
      waitLine: 'That crate won’t walk itself to Tidewrack, dear. Perrin’s cookhouse, right on the harbor.',
      askLine: 'You’re back from Tidewrack! How is Perrin keeping? Did he pay for the crate?',
      payLabel: 'He did. Here’s your 8 gold.', lieLabel: '(Lie) He couldn’t pay a copper.',
      keeperLine: 'Vegetables? Real ones, from a farm, not a shipwreck? Oh, Mirelle, you saint. This’ll stretch the stew another week. Here, eight gold. It’s more than I can spare and less than she’s owed. Get it back to her, would you?',
      honestLine: 'Eight gold, from a town that hasn’t got two coins to rub together. You’re a treasure. One more, if you’ll have it, and then I’ll stop asking. The tavern in Kingsreach has been after my squash all season, and city folk pay city prices. It’s a long road north. Will you take one last crate?',
      lieLine: 'Nothing? Not even from Perrin? I sent that crate as much for those poor folk as for us. That’s two crates of seed and a season’s hope gone, and money the farm can’t do without. I should have known. No more deliveries. I’m sorry I dragged you into it.',
    },
    {
      keeper: 'harlan_brewick', pay: 12, // Harlan Brewick, the Gilded Tankard (B3, 2026-11-05)
      quest: 'Carry a crate of Mirelle’s vegetables to the tavern in Kingsreach.',
      offerLine: 'The tavern in Kingsreach is still waiting on that last crate, if your legs are up to it.',
      acceptLabel: 'I’ll take the last crate to Kingsreach.',
      thanks: 'Mind the road north, dear. Kingsreach is under the castle walls, and the tavern there knows my name.',
      waitLine: 'Kingsreach is a long road, I know. The tavern there is expecting that crate.',
      askLine: 'All the way to Kingsreach and back! Did the tavern pay what they owed?',
      payLabel: 'He did. Here’s your 12 gold.', lieLabel: '(Lie) He never paid a copper.',
      keeperLine: 'Mirelle’s crate, all the way from the farm! Finest squash in the realm, that woman grows. Twelve gold, as agreed. See she gets every coin.',
      honestLine: 'Twelve gold, every coin of it, and from Kingsreach of all places. Oh, dear. The roof gets mended before the snow, and there’s seed for spring besides. I don’t know how to thank you. Here, take this. A vitality potion. My mother brewed a handful before she passed, and I’ve been saving the last one for someone who deserved it. That’s you.',
      lieLine: 'Nothing? After all that road? The roof needs mending before the snow, and that was going to be it. A city tavern. I should have known better than to trust one. That’s the end of it, then. The farm will just have to make do.',
    },
  ];

  function syncMirelleQuestText() {
    const run = MIRELLE_RUNS[mirelleStage - 1];
    if (run && QUESTS.vegetable_delivery) QUESTS.vegetable_delivery.description = run.quest;
  }

  function buildMirelleDialog() {
    const status = questStatus('vegetable_delivery');
    const run = MIRELLE_RUNS[mirelleStage - 1];
    if (status === 'completed') {
      if (mirelleOutcome === 'honest') {
        return { line: 'Three taverns and three honest payments. The roof’s mended and there’s seed in the shed for spring, all thanks to you. You’re always welcome at this farm, dear.', responses: ['Leave.'] };
      }
      if (mirelleOutcome === 'lied') {
        return { line: 'Oh. Hello, dear. The cellar’s as full as ever, more than this farm can eat. But no more crates are leaving it. Not when I can’t trust anyone to pay for them. It stays here.', responses: ['Leave.'] };
      }
      // Saves that finished the old one-leg version.
      return { line: 'Those vegetables you ran to the tavern — half of Millmere has had the stew by now. Thank you again, dear.', responses: ['Leave.'] };
    }
    if (status === 'none') {
      return {
        line: 'Oh, there you are, dear. The cellar’s bursting this week, more vegetables than the farm can eat. Would you carry a crate over to the tavern in Millmere for me?',
        responses: ['I’ll take them to the tavern.', 'Not right now.'],
        responseEffects: [{ mirelleTakeCrate: true }, null],
      };
    }
    if (vegetableDeliveredToTavern) {
      return {
        line: run.askLine,
        responses: [run.payLabel, run.lieLabel, 'Leave.'],
        responseEffects: [{ giveMirelleGold: true }, { lieToMirelle: true }, null],
      };
    }
    if (inventory.some((it) => it.id === 'vegetable_crate')) {
      return { line: run.waitLine, responses: ['Not yet. I’ll get there.', 'Leave.'] };
    }
    // Paid her for the last leg but turned the next crate down: re-offer it.
    return {
      line: run.offerLine,
      responses: [run.acceptLabel, 'Not right now.'],
      responseEffects: [{ mirelleTakeCrate: true }, { mirelleDecline: true }],
    };
  }
  // Adds "Deliver Mirelle's crate" to the current leg's tavern keeper.
  // A shop vendor only takes it behind the counter (Bram used to work that way).
  // ---- Kenric's pastry for Adaline (D2, 2026-11-11, Danny) ----
  // Adaline Beaumont (the seamstress) is sweet on Kenric the baker and doesn't
  // know if he feels the same. He does: he wants to give her his famous
  // pastry but has no eggs. Bring him an egg (Dame Eggatha in Kingsreach lays
  // the only one), he bakes it and hands it to you, you take it to Adaline.
  // Quest `kwame_pastry`; the pastry is a quest item, so "baked" is just
  // "carrying it". No reward beyond the scene, per the brief.
  const KWAME_OFFER = 'Distracted? Me? No. Well. Yes. It’s Adaline — Adaline Beaumont, the seamstress. She walks past the bakery every morning, and every morning I mean to say something and every morning I say “good bread today” like a fool. I had it all planned. My honey-cream pastry, the one folk come from Tidewrack for. I’d hand it to her and the pastry would say what I can’t. Only I’m out of eggs. Not one in the village. Can’t make it without an egg, and I can’t make it with a substitute, not for her.';
  const KWAME_ACCEPT = 'You would? Bless you. One egg, that’s all it needs. I’ll keep the oven hot.';
  const KWAME_WAITING = 'No egg yet? I keep telling myself it’s for the best, that she’d only laugh. Then she walks past the window and I’m back to wishing I had one.';
  const KWAME_BAKING = 'An egg! A real one! Right. The dough has to prove, then the oven, then it has to cool or the cream runs, and I am not rushing it, not for her. Come back later, once it’s baked.';
  const KWAME_NOT_YET = 'Not yet! It’s still in the oven. You can’t hurry honey-cream. Come back later.';
  const KWAME_BAKED = 'There you are! Look at it. Honey-cream, still warm, the best I’ve ever made. I can’t give it to her myself, my hands are shaking just thinking about it. Would you take it to her? Don’t tell her I said any of this. Actually, do. No, don’t. Just give it to her.';
  const KWAME_GO_ON = 'Go on, take it to her before it cools! She’ll be at home or out walking past the bakery. Mostly walking past the bakery.';
  const KWAME_AFTER = 'She came by this morning. Didn’t buy a thing. Just stood at the counter and talked for an hour while the second batch burned. Best morning of my life.';
  const ADALINE_DELIGHTED = 'For me? From Kenric? Oh. Oh, it’s his honey-cream, he never makes this for anyone, the whole village begs and he never… It’s still warm. He made it this morning. For me. I have to sit down. No, I have to stand up, I have to go to the bakery, I have to — is my hair all right? Don’t answer that. Thank you. Thank you a thousand times. Now get out of my way, I’ve somewhere to be.';
  function withPastryDelivery(dialog, npc) {
    if (npc.id !== 'adaline') return dialog;
    if (questStatus('kwame_pastry') === 'completed') return { ...dialog, line: 'Every morning now he saves me the first one out of the oven. I am going to have to let out every dress I own, and I could not care less.' };
    if (questStatus('kwame_pastry') !== 'active' || !inventory.some((it) => it.id === 'kwame_pastry')) return dialog;
    const responses = [...dialog.responses];
    const effects = responses.map((_, i) => dialog.responseEffects?.[i] ?? null);
    responses.unshift('Kenric asked me to give you this.');
    effects.unshift({ adalinePastry: true });
    return { ...dialog, responses, responseEffects: effects };
  }

  function withVegDelivery(dialog, npc) {
    const run = MIRELLE_RUNS[mirelleStage - 1];
    if (!run || !run.keeper || run.keeper !== npc.id) return dialog;
    if (questStatus('vegetable_delivery') !== 'active' || vegetableDeliveredToTavern) return dialog;
    if (!inventory.some((it) => it.id === 'vegetable_crate')) return dialog;
    if (npc.vendor && npc.home && !npc.atHome) return dialog;
    const responses = [...dialog.responses];
    const effects = responses.map((_, i) => dialog.responseEffects?.[i] ?? null);
    responses.unshift('Deliver Mirelle’s crate of vegetables.');
    effects.unshift({ deliverVegetables: true });
    return { ...dialog, responses, responseEffects: effects };
  }

  // ---- Tidewrack Harbor, C1 (2026-09-02) ----
  // Perrin's main quest (reworked 2026-10-11, Danny): he wants to lift the
  // harbour's spirits with his famous stew, and needs 1 Cragclaw Eggs + 1
  // Crimson Sailback (a saltwater catch, 25% per cast in C1/D1). State-built
  // like Calder/Mara: offer, active nudge, and a turn-in that only appears
  // once both are actually in hand.
  function perrinHasIngredients() {
    const eggs = inventory.find((it) => it.id === 'queen_cragclaw_eggs')?.qty || 0;
    const fish = inventory.find((it) => it.id === 'crimson_sailback')?.qty || 0;
    return eggs >= 1 && fish >= 1;
  }
  function buildPerrinDialog() {
    const status = questStatus('perrin_feast');
    if (status === 'completed') {
      return { line: 'They’re still talking about that stew down on the docks. First night since the Maiden’s Grace came in that I heard laughing in the street. Come by any time. There’s always a bowl for you.', responses: ['Leave.'] };
    }
    if (status === 'active' && craftOrdered('perrin_stew')) {
      return {
        line: craftIsReady('perrin_stew') ? 'There you are! Come in, come in. The pot’s off the fire.' : 'Back already? The pot’s still on. Have a smell, but no spoons.',
        responses: ['Is the stew ready?', 'Leave.'],
        responseEffects: [{ perrinPickup: true }, null],
      };
    }
    if (status === 'active' && perrinHasIngredients()) {
      return {
        line: 'Cragclaw eggs AND a crimson sailback? Oh, you beauty. That’s my stew, right there in your arms. Hand them over and I’ll have this whole harbour fed and smiling by nightfall.',
        responses: ['Here, take them.', 'Not yet.'],
        responseEffects: [{ perrinTurnIn: true }, { followUp: 'No rush. Just don’t let them spoil.', noBack: true }],
      };
    }
    if (status === 'active') {
      return { line: 'Cragclaw eggs and a crimson sailback, that’s all I need. The eggs you’ll have to take off a cragclaw. The sailback’s a sea fish, red as a sunset, and it bites off the beaches if you’re patient.', responses: ['Leave.'] };
    }
    return {
      line: 'Look around you. Long faces, every one. The Maiden’s Grace drifts home a month late with no crew and a hold full of miremen, and the whole harbour’s been holding its breath ever since. What this town needs is a bowl of my stew. Famous for it, I am. But it wants two things I haven’t got: a clutch of Cragclaw eggs, and a crimson sailback. Bring me those and I’ll lift every spirit in Tidewrack.',
      responses: ['I’ll find them for you.', 'Leave.'],
      responseEffects: [{ perrinAccept: true }, null],
    };
  }

  // ---- The lockbox, two quests (2026-11-23, Danny) ----
  // Roderick Vane (harbourmaster, the Crown's man) and Wynne Ashcombe
  // (priestess of Aeluna) each want the Maiden's Grace's sealed lockbox from
  // the hold, as SEPARATE quests (c1_lockbox_crown / c1_lockbox_wynne). Either
  // can be taken; whoever is handed the lockbox completes theirs (started on
  // the spot if needed) and the other's, if taken, fails. Roderick follows up
  // with c1_crown_coin (the Bag of Crowns for Edmund in Kingsreach).
  const WYNNE_OFFER = 'I light a candle to Aeluna every dawn for the crew of the Maiden’s Grace, and every dawn I ask her to send them home. She hasn’t yet. Most of this town has stopped hoping, and I can’t say they’re wrong. But there’s a lockbox in that ship’s hold, sealed with old wardwork, and what’s inside could feed the families of the lost crew through the winter. Roderick means to send it off to the Crown. Bring it to me instead, and I’ll see it goes to the people who need it.';
  const WYNNE_ACCEPT = 'Aeluna light your way down there. I’ll pray for you at dawn, along with the rest of them.';
  const WYNNE_THANKS = 'She holds the lockbox to her chest and bows her head. “Aeluna, who brings back the morning, keep this one in every dark place they go.” Something warm and steady settles over you, and stays. (Defense permanently +1.) “The families will eat this winter. Thank you.”';
  function buildWynneDialog() {
    const hasLockbox = inventory.some((it) => it.id === 'lockbox');
    const mine = questStatus('c1_lockbox_wynne');
    if (mine === 'completed') return { line: 'The families have what they need for the winter, and they light candles for you now, alongside the crew. Aeluna keep you.', responses: ['Leave.'] };
    if (lockboxGivenTo === 'roderick') {
      return { line: mine === 'failed'
        ? 'You gave it to Roderick. After I asked you. Those families will be eating salt and water this winter so the Crown can count its coin. I’ll still pray for you. Aeluna asks that of me. Don’t ask me to like it.'
        : 'So the lockbox went to Roderick, and on to the Crown. I suppose that’s the law. I’ll keep praying for the families all the same.', responses: ['Leave.'] };
    }
    if (hasLockbox) {
      return {
        line: mine === 'active' ? 'You found it. Aeluna be thanked. Will you let me have it, for the families?' : 'Is that the lockbox from the Maiden’s Grace? Please. Let it go to the families of the crew, not to some counting house in Kingsreach.',
        responses: ['Here’s the lockbox.', 'Not yet.'],
        responseEffects: [{ giveLockboxToWynne: true }, null],
      };
    }
    if (mine === 'active') return { line: 'Any sign of the lockbox? Or of anyone, alive? I keep asking Aeluna. Maybe she’s answering through you.', responses: ['Leave.'] };
    return { line: WYNNE_OFFER, responses: ['I’ll bring it to you.', 'Not right now.'], responseEffects: [{ wynneLockboxAccept: true }, null] };
  }
  const RODERICK_OFFER = 'You heard about the Maiden’s Grace? Overdue a month, then Cade sees her drifting into the bay with nobody at the wheel, and we tow her in like fools before anyone looks below. Miremen, hull to hold. Her crew’s presumed dead, every one. And that ship is how this town lives. Every barrel of fish and salt we sell up the coast goes out in her hold. We need her back, and we haven’t the arms to take her. There’s a lockbox in her hold, sealed. It belongs to the Crown. I know what it would mean to the families here, I do, but it isn’t ours. Bring it to me and I’ll see it goes where it’s owed.';
  const RODERICK_ACCEPT = 'Good. Mind the miremen down there. They don’t much care whose errand you’re on.';
  const RODERICK_THANKS = 'That’s the one. Still sealed, too. The Crown thanks you, and so do I.';
  const RODERICK_COIN_OFFER = 'And listen. Anyone who can walk that lockbox out of a ship full of miremen and hand it over without prying it open can be trusted with the Crown’s money. I’ve a hundred crowns in tithes that needs to reach the king’s counting house in Kingsreach. Will you carry it to Edmund Fairlock there?';
  const RODERICK_COIN_GIVEN = 'He sets a heavy velvet bag in your hands, drawn tight with gold cord. “A hundred crowns. Edmund Fairlock, at the counting house in Kingsreach. Don’t let it get any lighter on the way.”';
  function buildRoderickDialog() {
    return withShop(buildRoderickQuestDialog(), 'roderick_vane');
  }
  function buildRoderickQuestDialog() {
    const hasLockbox = inventory.some((it) => it.id === 'lockbox');
    const mine = questStatus('c1_lockbox_crown');
    if (mine === 'completed') {
      const coin = questStatus('c1_crown_coin');
      if (coin === 'none') return { line: 'You again. That offer of mine still stands, if you’re heading north.', responses: ['What offer?', 'Leave.'], responseEffects: [{ roderickCoinOffer: true }, null] };
      if (coin === 'active') return { line: 'Edmund Fairlock, the counting house in Kingsreach. The sooner those crowns are off your belt, the sooner I sleep.', responses: ['Leave.'] };
      if (coin === 'failed') return { line: 'I trusted you with the Crown’s coin, and it never reached Kingsreach. Don’t look at me like that. Edmund wrote to ask where it went. We’re done, you and I, past what you buy and sell.', responses: ['Leave.'] };
      return { line: 'Edmund wrote to say the crowns arrived, seal and all. Good. The Crown has a long memory for people like you.', responses: ['Leave.'] };
    }
    if (lockboxGivenTo === 'wynne') {
      return { line: mine === 'failed'
        ? 'You gave the Crown’s lockbox to Wynne. After you took my errand. I don’t care how good her reasons are. That was the king’s, and now it’s soup.'
        : 'Wynne has the lockbox, I hear. Kind of her. Unlawful, but kind.', responses: ['Leave.'] };
    }
    if (hasLockbox) {
      return {
        line: mine === 'active' ? 'You found it! Let’s have it, then. That’s the Crown’s property you’re holding.' : 'Is that the lockbox off the Maiden’s Grace? That belongs to the Crown. Hand it here and I’ll see it gets where it’s owed.',
        responses: ['Here’s the lockbox.', 'Not yet.'],
        responseEffects: [{ giveLockboxToRoderick: true }, null],
      };
    }
    if (mine === 'active') return { line: 'Any luck with that lockbox? Mind the miremen. And mind it doesn’t wander off to the shrine on the way back.', responses: ['Leave.'] };
    return { line: RODERICK_OFFER, responses: ['I’ll find it for you.', 'Not my business.'], responseEffects: [{ roderickLockboxAccept: true }, null] };
  }

  // Toby's net quest: bring him 2 Trout to tide his family over (his net's
  // torn, the culprit unnamed — seeds a future encounter, per CLAUDE.md).
  // ---- Matthias Hazelden (C3, 2026-10-10) ----
  // A forager in the upper-left clearing of Hallowmere Forest who cannot stop
  // talking about chestnuts: what they mean, what they teach, how the world
  // turns on them. The player mostly wants him to stop. He wants ten.
  // "Tell me more about chestnuts." cycles through MATEO_RHAPSODIES, offering
  // "Tell me another." and "Please stop." (which drops back to his menu).
  // Session-only state: whether he's already introduced himself this session
  // (so a reopened dialog doesn't re-run the full opener) and which rhapsody
  // comes next. Neither needs saving; the quest status carries the real state.
  const MATEO_NEEDED = 10;
  let mateoMet = false;
  let mateoLectureIndex = 0;
  const MATEO_RHAPSODIES = [
    'The chestnut is a fortress that falls on purpose. Think on it! Armored in spines, it guards its heart with everything it has — and then, when the moment is right, it simply lets go. There is a whole philosophy of kingship in that, if kings would only listen. They will not. Kings never eat enough chestnuts.',
    'Roast one and the shell splits along the very line it was always going to split along. Nothing in this world breaks at random, friend. Everything has its seam. The chestnut is simply honest enough to show you where.',
    'Starch for the body, oil for the lamp, flour for the lean months, timber that will not rot in the rain. One tree feeds a village, lights it, and roofs it. And still people plant apple trees. Apple trees! For the sake of a crunch.',
    'Squirrels bury more chestnuts than they will ever find again. That is not forgetfulness — that is how forests are planted. Every great wood began as a small animal’s mistake. I find that enormously comforting. You look as though you do not.',
    'In the old tongue the word for chestnut and the word for patience were the same word. I cannot prove this. Nobody has ever disproved it either, which I consider a point in my favor.',
    'Hold one up to the light. That gloss is not polish, it is a year of weather, folded down to the size of a thumb. Spring, summer, the long gold of the fall, all of it in your palm. You are holding time, friend. Mind you do not drop it.',
  ];
  // `returning`: back from a rhapsody ("Please stop.") or a declined offer, so
  // skip the big entrance and pick up where things left off.
  function buildMateoDialog(returning = false) {
    const status = questStatus('mateo_chestnuts');
    const have = inventory.find((it) => it.id === 'chestnut')?.qty || 0;
    if (status === 'completed') {
      return {
        line: returning
          ? '…Of course. Forgive me. The chestnut moves me, and I let it.'
          : 'The treatise grows! Forty pages on the husk alone. Would you like to hear the opening? No? Of course not. But the chestnuts would.',
        responses: ['Tell me more about chestnuts.', 'Leave.'],
        responseEffects: [{ mateoLecture: true }, null],
      };
    }
    if (status === 'active') {
      if (have >= MATEO_NEEDED) {
        return {
          line: 'Is that — do I smell — ten! TEN! Oh, the weight of them. Oh, the quiet of them.',
          responses: ['Here. Ten chestnuts.', 'Tell me more about chestnuts.', 'Not yet.'],
          responseEffects: [{ mateoTurnIn: true }, { mateoLecture: true }, null],
        };
      }
      const left = MATEO_NEEDED - have;
      const line = returning
        ? `…Of course. Forgive me. The chestnut moves me, and I let it. ${left} more, friend.`
        : have === 0
          ? 'Empty-handed, but not empty-hearted, I hope. Ten chestnuts, friend. The forest is generous to those who look down.'
          : `${have} chestnut${have === 1 ? '' : 's'}! I can hear them from here, knocking together like a small applause. ${left} more and the treatise begins.`;
      return {
        line,
        responses: ['Tell me more about chestnuts.', 'Leave.'],
        responseEffects: [{ mateoLecture: true }, null],
      };
    }
    // Not started yet.
    let line;
    if (returning) line = 'Where were we? Ah — chestnuts. We are always, in the end, at chestnuts.';
    else if (mateoMet) line = 'You came back! The chestnuts said you would. Well — they implied it.';
    else line = 'Ah — a traveler! Stand still a moment, the light is perfect. Do you know what you are standing beneath? The chestnut, mother of the forest floor. Every spined husk up there holds the whole turning of the year in one brown heart: the green of spring, the sweat of summer, the generosity of the fall. Matthias Hazelden, at your service, and at theirs.';
    mateoMet = true;
    return {
      line,
      responses: ['What do you want, exactly?', 'Tell me more about chestnuts.', 'Leave.'],
      responseEffects: [{ mateoOffer: true }, { mateoLecture: true }, null],
    };
  }

  // ---- Wendell Merriweather (B3, 2026-12-17, Danny) ----
  // A travel writer who has been all over Celadune and now can't get past the
  // east gate: the king's road is blocked, and his writing supplies are stuck on
  // the far side. Three feathers to cut into quills (Lily's gull shed five round
  // Tidewrack) for a few gold and a Magic Potion. (npc id: wendell_quillfeather,
  // his old surname; ids never change, saves use them.)
  const WENDELL_FEATHERS = 3;
  const WENDELL_GOLD = 6;
  const WENDELL_PAGES = [
    'From the chapter on Tidewrack Harbor. “Ask a fisherman how deep the water is and he will tell you how big the fish was. After three days I decided it was the same question.”',
    'This is the Windmarch. “There is one road and a great deal of grass, and the grass is winning. I met a herder who hadn’t spoken to a stranger in a month. He said good morning, then apologised for going on.”',
    'Hallowmere. “A lake so still that I bowed to my own reflection. There is an island in it, and a temple on the island, and a ferryman who would not take me across. I asked him why. He said, ‘Because you would write about it.’”',
    'The Cairnfolk, under the eastern cliffs. “The finest hosts in Celadune. I struck my head eleven times in one evening. Each time, they apologised to the ceiling.”',
  ];
  // The last chapter only gets its ending once he has something to write it with.
  const WENDELL_LAST = 'The last chapter. “East of the king’s road the hills turn blue, and in the very first village they told me…” And that is as far as it goes. That’s where my last quill split.';
  const WENDELL_LAST_DONE = 'It’s finished! Listen. “East of the king’s road the hills turn blue, and in the very first village they told me I was early. Every other stranger they’d met had been late. They gave me soup for it.” I mean to go back, the morning that barricade comes down.';
  const WENDELL_THOUGHTS = [
    'I have been watching the east gate. Everyone who leaves calls goodbye, and everyone who comes in says nothing at all. I think arriving must be the lonelier of the two. I meant to write that down.',
    'The week they closed the road I went out to the barricade and asked the captain what was on the other side. “The east,” she said. Thirty years I’ve been writing about the east, friend, and I have never once been that brief.',
    'People always ask me which place is the best. The next one, I tell them. It was a charming answer right up until they closed the road.',
    'They say the court wizard, Cassian Vey, took the princess. Everyone says it, in the same words, in the same order. I have written down a great many stories in a great many inns, and I know the sound of one that’s been copied out.',
  ];
  let wendellPage = 0, wendellThought = 0, wendellMet = false; // just for this sitting; nothing to save
  function buildWendellDialog(returning = false) {
    const status = questStatus('wendell_quills');
    const have = inventory.find((it) => it.id === 'feather')?.qty || 0;
    let line, ask = null;
    if (status === 'completed') {
      line = 'Two chapters since I saw you last! I can’t get out to the road, so I’m writing about the people who come in off it. You’re in the second one. I made you taller.';
    } else if (status === 'active') {
      if (have >= WENDELL_FEATHERS) {
        line = 'Wait. Are those feathers? Don’t tease me, friend. I’ve been writing with a burnt stick.';
        ask = ['Here are your three feathers.', { wendellTurnIn: true }];
      } else {
        line = have
          ? `${have === 1 ? 'One feather' : 'Two feathers'}! That’s ${have === 1 ? 'a letter home' : 'a short chapter'}. But I go through quills the way I used to go through boots. Bring me three, and I’ll manage.`
          : 'No feathers yet? No matter. I’m keeping the last chapter in my head. It’s getting crowded in there. The one before it has started moving over.';
      }
    } else {
      line = wendellMet
        ? 'You’re back, and dustier than you left. Good. One of us ought to be out there.'
        : 'Ah, a traveler! I can always tell by the boots. Wendell Merriweather. I’ve walked every road in Celadune and written about most of them. These days I walk as far as the east gate, look at it, and walk home again. It’s going to be a very short book.';
      ask = ['Why did you stop traveling?', { wendellOffer: true }];
    }
    if (returning) line = 'Now, where were we? I’ve asked that in every corner of Celadune, and the answer was usually “lost.”';
    wendellMet = true;
    const rows = [];
    // He can't read Lily's stone, but he knows who can.
    if (nkemiStone === 'none' && inventory.some((it) => it.id === 'mysterious_rock')) rows.push(['Can you read this stone?', { followUp: WENDELL_ROCK_LINE }]);
    if (ask) rows.push(ask);
    rows.push(['Read me something you wrote.', { wendellRead: true }], ['What’s on your mind?', { wendellThought: true }], ['Leave.', null]);
    return { line, responses: rows.map((r) => r[0]), responseEffects: rows.map((r) => r[1]) };
  }

  function buildTobyDialog() {
    // One-time thank-you from Lily's father (2026-09-10): fires the FIRST
    // time the player talks to him after she's got her gull back — he's
    // heard what happened and pays a little gold for the trouble. Falls
    // through to his own toby_net flow every other time (this visit's
    // second dialogue onward, and every visit after).
    if (questStatus('c1_lily_gull') === 'completed' && !lilyGullThanked) {
      lilyGullThanked = true;
      addGold(5);
      return {
        line: 'Lily told me what you did — went looking for that gull of hers when the rest of us had written it off. That means more to this family than you know. Here, take this for your trouble.',
        responses: ['Leave.'],
      };
    }
    // Reworked 2026-10-11 (Danny): something tore through his net and his
    // whole catch got away. Wants three sea bass (75% per cast at the sea
    // spots in C1/D1).
    const status = questStatus('toby_net');
    const bass = inventory.find((it) => it.id === 'sea_bass')?.qty || 0;
    if (status === 'completed') {
      return { line: 'I’ve got the net half mended. Couple more nights and I’ll be back out. You kept us fed through the worst of it, and I won’t forget that.', responses: ['Leave.'] };
    }
    if (status === 'active' && bass >= 3) {
      return {
        line: 'Is that sea bass? Three of them? You’ve no idea what that means to us right now.',
        responses: ['Here, take them.', 'Not yet.'],
        responseEffects: [{ tobyTurnIn: true }, { followUp: 'Whenever you’re ready.', noBack: true }],
      };
    }
    if (status === 'active') {
      const left = 3 - bass;
      return { line: bass > 0
        ? `That’s ${bass} so far. ${left === 1 ? 'One more' : 'Two more'} and we’ll eat tonight.`
        : 'Any luck? Three sea bass is all I’m asking. You’ll find them off the beaches if you’ve got a rod and some bait.', responses: ['Leave.'] };
    }
    return {
      line: 'Look at this. Look at it! Something came through my net last night and tore it clean in half. A whole night’s catch, gone back to the sea. This town was already scraping by. The Maiden’s Grace came in on a tow rope with no crew and miremen in her hold, and every crate she was carrying is still down there with them. Without my catch there’s hardly anything left to eat. If you could bring me three sea bass, it’d keep us going till I can mend this.',
      responses: ['I’ll bring you three sea bass.', 'Leave.'],
      responseEffects: [{ tobyAccept: true }, null],
    };
  }

  // Lily's lost gull (2026-09-10 rework) — a real quest now: a trail of
  // feathers scattered across the village leads to a cave (C1B) where the
  // gull itself waits. Branches on quest status + what's actually in the
  // player's bag (feathers found, or the gull itself), same live-state-read
  // pattern the old collectible check used. See applyResponseEffect's
  // lilyAccept/lilyGiveUp/lilyKeepLooking/lilyTurnIn for what each choice does.
  function buildLilyDialog() {
    const status = questStatus('c1_lily_gull');
    if (status === 'completed') {
      return { line: 'You’re my hero, you know that? Papa still can’t believe you found her.', responses: ['Leave.'] };
    }
    if (status === 'failed') {
      // Only reachable if Ysra was already dead when the player gave up, so
      // the gull survived in her cave — let a late rescue still land.
      if (inventory.some((it) => it.id === 'lily_gull')) {
        return {
          line: 'Is — is that — is that HER?! You said she was gone!',
          responses: ['Here she is.', 'Not yet.'],
          responseEffects: [{ lilyTurnIn: true }, null],
        };
      }
      return { line: '…I still look for her sometimes. Silly, I know. Thank you for trying, at least.', responses: ['Leave.'] };
    }
    if (status === 'active') {
      if (inventory.some((it) => it.id === 'lily_gull')) {
        return {
          line: 'You found her?! You actually found her!! Give her here, give her here!',
          responses: ['Here she is.', 'Not yet.'],
          responseEffects: [{ lilyTurnIn: true }, null],
        };
      }
      if (inventory.some((it) => it.id === 'feather')) {
        return {
          line: 'Feathers? Just… feathers, and no gull? Papa says that means — no. No, it doesn’t mean anything. Does it? What do YOU think happened to her?',
          responses: ['(Give up) Tell her you only found feathers, no bird.', 'I’m not giving up — I’ll keep looking.'],
          responseEffects: [{ lilyGiveUp: true }, { lilyKeepLooking: true }],
        };
      }
      return { line: 'Please, PLEASE keep looking? She’s got to be out there somewhere.', responses: ['Leave.'] };
    }
    return {
      line: 'Have you seen a gull anywhere? Grey and white, missing a feather on her left wing. She’s been gone TWO WHOLE DAYS and Papa says gulls don’t just leave, so something must’ve happened, right? Right? Will you help me look for her?',
      responses: ['I’ll help you find her.', 'Leave.'],
      responseEffects: [{ lilyAccept: true }, null],
    };
  }
  // Stops Lily's chase-on-sight behavior the moment her quest resolves
  // (either ending) — mutates the LIVE world npc (a dialog only ever gets a
  // shallow copy, per openNpcDialog's comment), same pattern as marking a
  // defeated creature. Safe to call even if she's not the current scene's
  // npc list (e.g. quest resolved from a save applied before C1 loads).
  function stopLilyChase() {
    const lily = world.npcs.find((n) => n.id === 'lily_farrow');
    if (lily) { lily.chaseTalk = false; lily._chasing = false; }
  }

  // ---- Ysra Nine-Shells, the C1B cave's Drownweft (2026-09-10) ----
  // "A pretty large amount, but achievable at this point" (Danny's spec) for
  // buying the gull off her peacefully instead of fighting for it.
  const YSRA_PRICE = 25;

  // Her confrontation — fires from world.js's chaseTalk contact (catching the
  // player) or a direct approach once she's not actively chasing. `appeased`
  // (set by ysraOfferGold below) short-circuits to a dismissive brush-off —
  // she's been paid for the gull, but it's still her cave.
  function buildYsraDialog() {
    const live = world.npcs.find((n) => n.id === 'ysra_nineshells');
    if (live?.appeased) {
      return { line: 'I told you — get. This is still my cave.', responses: ['Leave.'] };
    }
    // The player gave up on Lily's gull while Ysra still had it (2026-10-10,
    // Danny): she's already fed it to the tide for power, and gloats straight
    // into a fight — no talking her down this time.
    if (live?.sacrificed) {
      return {
        line: 'Ysra spins out of the dark, the sea-glass on her staff blazing a sick, bright green — "Come for the little gull, have you? Too late, too LATE! The tide took her at the turning, and gave me back her every breath. Feel it? I have never been STRONGER. Let me show you!"',
        responses: ['Draw your weapon.'],
        responseEffects: [{ ysraAttack: true }],
        lockDialog: true,
      };
    }
    return {
      line: 'A ragged woman rounds on you out of the dark, a knot of green sea-glass crackling at the head of her staff — "WHO GOES THERE?! Answer me, quick — why have you come into MY cave?!"',
      responses: ['(Say nothing.)', 'I’m looking for a lost gull.', `Here — take ${YSRA_PRICE} gold.`],
      responseEffects: [{ ysraAttack: true }, { ysraRefuseGull: true }, { ysraOfferGold: true }],
    };
  }

  // Draws steel on Ysra (mirrors fightCampMember's shape: resolve the LIVE
  // world npc, fight her alone, mark her defeated on victory — a fled fight
  // just cools her down for 2s, same as a fled Bramblekin). Deferred a tick
  // so the dialog that triggered it closes first.
  // ---- Morrowvane, the Eclipsed (Temple of Aeluna, Level 3, 2026-10-15) ----
  // The temple's sub-boss. He `proximityTalk`s (c3d.js), so stepping into his
  // chamber opens this locked challenge; the only answer is to fight. The
  // thing that took the temple stays unnamed here, as it does everywhere else.
  function buildMorrowvaneDialog() {
    return {
      line: 'Another ember, come down the long stair. I was High Dawnguard of Aeluna. I kept her flame when the others knelt, and when the dark came for me, I knelt too. There is no dawn down here, little ember. Only the eclipse, and me.',
      responses: ['Draw your weapon.'],
      responseEffects: [{ morrowvaneAttack: true }],
      lockDialog: true,
    };
  }
  // Same shape as fightYsra: deferred a tick so the dialog closes first; a win
  // stands until a save from before it is loaded, a flee cools him down and his challenge re-arms
  // once the player leaves his chamber (world.js proximityTalk hysteresis).
  function fightMorrowvane() {
    const live = world.npcs.find((n) => n.id === 'morrowvane');
    setTimeout(() => startBattle(['morrowvane'], (result) => {
      if (result === 'victory' && live) { live.defeated = true; }
      else if (result === 'fled' && live) { live.pause = 2; }
    }), 0);
  }

  // ---- Queen Morvessa (B1E, 2026-12-14) ----
  // Circles the coffin inside the crystal barrier; once it's down, coming near
  // her opens this locked boast and the only answer is to fight (Morrowvane's shape).
  function buildMorvessaDialog() {
    return {
      line: 'So, the crystals have gone dark. How industrious of you, and how pointless. You are far too late. My ritual is complete. Every soul this engine ever drank has poured into me, and I can feel them singing in my veins. I will never wither, never weaken, never die. I am immortal now, little mortal. Come, and I will show you what forever means.',
      responses: ['Draw your weapon.'],
      responseEffects: [{ morvessaAttack: true }],
      lockDialog: true,
    };
  }
  function fightMorvessa() {
    const live = world.npcs.find((n) => n.id === 'queen_morvessa');
    setTimeout(() => startBattle(['queen_morvessa'], (result) => {
      if (result === 'victory' && live) { live.defeated = true; }
      else if (result === 'fled' && live) { live.pause = 2; }
    }), 0);
  }

  function fightYsra() {
    const live = world.npcs.find((n) => n.id === 'ysra_nineshells');
    setTimeout(() => startBattle(['ysra_nineshells'], (result) => {
      if (result === 'victory' && live) { live.defeated = true; }
      else if (result === 'fled' && live) { live.pause = 2; live._chasing = false; }
    }), 0);
  }

  // Gave up on Lily's gull while Ysra still lived? Then by the time the player
  // reaches her cave the gull is gone — sacrificed for power (2026-10-10). Run
  // on every C1B entry (enterScene). Hiding the gull marks it `collected`,
  // which the save already persists; `sacrificed` itself is re-derived here
  // each time, so it needs no save flag of its own. If Ysra was already dead
  // when the quest failed, the gull survives and Lily will still take it.
  function applyGullSacrifice() {
    if (questStatus('c1_lily_gull') !== 'failed') return;
    const live = world.npcs.find((n) => n.id === 'ysra_nineshells');
    if (!live || live.defeated || live.appeased) return;
    const gull = world.interactables.find((it) => it.id === 'c1b_gull');
    if (gull && !gull.collected) gull.collected = true;
    if (gull?.collected) live.sacrificed = true;
  }

  // Reaching for the gull, or her chest, while she's alive and not yet
  // defeated (2026-09-10, Danny's spec) skips the "why are you here"
  // conversation entirely — she's caught the player red-handed, so straight
  // to a fight. Returns false (letting the caller fall through to the normal
  // pickup/chest-open) once she's actually dead. No dialog to defer through,
  // so this starts the battle immediately rather than on a timeout.
  function ysraCatchesThief() {
    const live = world.npcs.find((n) => n.id === 'ysra_nineshells');
    if (!live || live.defeated) return false;
    ui.toast('“THIEF!” Ysra shrieks, lunging at you out of the dark!');
    audio.sfx(audio.SFX.denied);
    live._chasing = false;
    startBattle(['ysra_nineshells'], (result) => {
      if (result === 'victory') { live.defeated = true; }
      else if (result === 'fled') { live.pause = 2; live._chasing = false; }
    });
    return true;
  }

  // Every NPC dialog opens through here so the per-character voice clip
  // (audio.DIALOGUE_SFX, keyed by npc.id) and response-effect handling are
  // consistent whether the NPC was approached directly or met at their door.
  // Places (isPlace: true) branch off to their own view/response builders —
  // they have no voice clip and no quest-status dialog variants. Gaffer's
  // dialog is state-built (fed / holding corn) rather than quest-driven.
  function openNpcDialog(npc, onClose) {
    if (npc.demonRoyal) onClose = () => fightDemonRoyal(npc.id); // any exit = a fight
    // Once she has the locket, closing her window (any route) sends her into the mausoleum.
    if (npc.id === 'maelis_graymantle') onClose = () => { if (maelisGone) vanishMaelis(); };
    if (MAELIS_GHOST_LINES[npc.id]) onClose = () => startGhostWalk(npc);
    if (npc.isPlace) {
      ui.openDialog(buildPlaceView(npc), onClose, (npcView, index) => applyPlaceResponse(npc, npcView, index));
      return;
    }
    // Voice clip first, so the ones that branch to their own dialog builders
    // (Edras, Vozhik) still get their flourish (Edras has no clip; Vozhik cackles).
    const voice = audio.DIALOGUE_SFX[npc.id];
    if (voice) audio.sfx(voice, 1.0);
    if (npc.id === 'edras_holloweye') { openEdrasDialog(npc); return; }
    if (npc.id === 'vozhik') { openVozhikDialog(npc); return; }
    let dialog;
    if (npc.id === 'mirelle') dialog = buildMirelleDialog();
    else if (npc.id === 'gaffer') dialog = buildGafferDialog(npc);
    else if (npc.id === 'tovan') dialog = withChatter(buildTovanDialog(), npc);
    else if (npc.id === 'thrumhorn') dialog = buildThrumhornDialog();
    else if (npc.id === 'orris_fenwick' || npc.id === 'orris_kingsreach') dialog = buildOrrisDialog();
    else if (npc.id === 'edmund_fairlock') dialog = buildEdmundDialog(npc);
    else if (npc.id === 'arjun_talwar') dialog = buildArjunDialog(npc);
    else if (npc.id === 'ade_thornwick') dialog = buildAdeDialog(npc);
    else if (npc.id === 'maelis_graymantle') dialog = buildMaelisDialog(npc);
    else if (MAELIS_GHOST_LINES[npc.id]) { const g = MAELIS_GHOST_LINES[npc.id]; dialog = { line: g.line, responses: [g.response] }; }
    else if (npc.id === 'ketta_slatebrook') dialog = buildKettaDialog();
    else if (npc.id === 'dessa_flintmere') dialog = buildDessaDialog(npc);
    else if (npc.id === 'hagen_ironshale') dialog = buildHagenDialog(npc);
    else if (npc.id === 'brigid_fallow') dialog = buildBrigidDialog(npc);
    else if (npc.id === 'orla_gravelmoot') dialog = buildOrlaDialog(npc);
    else if (HORSES[npc.id]) dialog = buildHorseDialog(npc.id);
    else if (npc.id === 'tamsin_brackenhorn') dialog = buildTamsinDialog();
    else if (npc.demonRoyal) dialog = buildDemonRoyalDialog(npc);
    else if (npc.id === 'cinder') dialog = buildCinderDialog();
    else if (npc.id === 'sir_clucksworth' || npc.id === 'dame_eggatha') dialog = buildChickenDialog(npc.id);
    else if (npc.id === 'mara_vellorne') dialog = buildMaraDialog();
    else if (npc.id === 'calder_rusk') dialog = buildCalderDialog(npc);
    else if (npc.id === 'mara_hollowmast') dialog = buildMaraHollowmastDialog();
    else if (npc.id === 'perrin_alders') dialog = buildPerrinDialog();
    else if (npc.id === 'wynne_ashcombe') dialog = buildWynneDialog();
    else if (npc.id === 'garrick_hollowmast') dialog = withChatter(buildGarrickDialog(), npc);
    else if (npc.id === 'roderick_vane') dialog = buildRoderickDialog();
    else if (npc.id === 'toby_farrow') dialog = buildTobyDialog();
    else if (npc.id === 'lily_farrow') dialog = buildLilyDialog();
    else if (npc.id === 'ysra_nineshells') dialog = buildYsraDialog();
    else if (npc.id === 'morrowvane') dialog = buildMorrowvaneDialog();
    else if (npc.id === 'queen_morvessa') dialog = buildMorvessaDialog();
    else if (npc.id === 'lakewarden') dialog = buildLakewardenDialog();
    else if (npc.id === 'abena_stoneward') dialog = buildAbenaDialog(npc);
    else if (npc.id === 'bastian_crowe') dialog = buildBastianDialog(npc);
    else if (npc.id === 'king_aldric') dialog = buildKingDialog();
    else if (npc.id === 'namira_castle') dialog = withRegalia(buildNamiraCastleDialog());
    else if (npc.id === 'folasade_okoro') dialog = buildRosalindDialog(npc);
    else if (npc.id === 'elspeth_varrick') dialog = buildElspethDialog();
    else if (npc.id === 'godfrey_honeyhorn') dialog = buildGodfreyDialog(npc);
    else if (npc.id === 'mateo_avellaneda') dialog = buildMateoDialog();
    else if (npc.id === 'wendell_quillfeather') dialog = buildWendellDialog();
    else if (npc.id === 'bramblekin_chief') dialog = buildChiefDialog();
    else if (npc.bramblekin) dialog = buildBramblekinDialog(npc);
    else if (npc.vendor) dialog = buildVendorDialog(npc); // adds its own chatter
    else dialog = withBlessing(withChatter(resolveNpcDialog(npc, isQuestReady), npc), npc);
    if (npc.id === 'skitter_nabbins') dialog = withSkitterJob(dialog);
    dialog = withVegDelivery(dialog, npc);
    dialog = withPastryDelivery(dialog, npc);
    dialog = withSong(dialog, npc);
    // Any Bramblekin (guards or Chief) parley shows the camp backdrop (2026-07-22).
    const background = (npc.bramblekin || npc.id === 'bramblekin_chief') ? BRAMBLEKIN_BG : npc.background;
    // `lockDialog` rides on the built dialog (Orris's ambush) — ui.js reads it
    // off the npc view to disable Escape.
    // Demon royals (2026-11-20): Escape doesn't close the window, it counts as
    // trying to leave (demonLeave below).
    const royalView = npc.demonRoyal ? { lockDialog: true, onEscape: () => demonLeave(npc) } : {};
    ui.openDialog({ ...npc, dialog, background, lockDialog: !!dialog.lockDialog, ...royalView }, onClose, applyResponseEffect);
  }

  // ---- Battle (2026-07-08) ----
  // Turn-based combat: js/battle.js has the pure dice/turn-order logic;
  // this is the stateful orchestration (whose turn it is, waiting on player
  // input, running the round loop), same division of labor as dialog logic
  // living here while ui.js only renders it. A scene's `battles` array
  // (see js/data/d3.js) defines a door + an enemy id list; world.js's
  // battleNearDoor() is how interact() finds one to start.
  const ENEMY_TURN_DELAY_MS = 900; // pause between enemy turns so messages are readable
  const DEATH_ANIM_MS = 800; // hold after a killing blow so the death dissolve plays before the turn advances / victory screen
  const MIN_BATTLE_GOLD = 2; // every win drops at least a few coins (Danny, 2026-07-21)
  // Battle roster cap (2026-09-10, Ysra's summon mechanic) — matches the
  // toughest existing ambush already in the game (D4B's 3-cave-bat swarm), so
  // a summon-capable boss can never overfill the row past what the UI/turn
  // order already handles. takeEnemyTurn() checks this before letting Ysra
  // (or any future summoner) call up reinforcements.
  const MAX_BATTLE_ENEMIES = 3;

  const battleState = {
    active: false,
    enemies: [], // live copies: [{key, id, name, portrait, health, maxHealth, attack, defense, speed, damage}]
    order: [],   // this round's turn queue (mixed 'player' sentinel objects + enemy refs)
    turnPos: 0,
    onEnd: null, // (result) => void, called once the battle is fully resolved
    ensnared: false, // set once a rootweaver's first-flee snare has fired this battle
    playerFirst: true, // initiative, rolled ONCE at startBattle and kept all fight (2026-07-23)
  };

  function aliveEnemies() {
    return battleState.enemies.filter((e) => e.health > 0);
  }

  // After any enemy takes damage: dissolve + play the death SFX for each enemy
  // that just hit 0 and hasn't been animated yet. Returns true if any died so
  // callers can pace the next step by DEATH_ANIM_MS (letting the dissolve play
  // before the turn advances or the victory screen opens). `deathPlayed` also
  // tells ui.renderBattleEnemies to draw that slot empty from then on.
  function handleEnemyDeaths() {
    let died = false;
    let kills = 0;
    for (const e of battleState.enemies) {
      if (e.health <= 0 && !e.deathPlayed) {
        e.deathPlayed = true;
        audio.sfx(audio.SFX.enemyDeath);
        ui.killEnemy(e);
        died = true;
        kills += 1;
      }
    }
    if (kills) reapOnKills(kills);
    return died;
  }

  // Gravebound weapons (graveheart, 2026-12-07): every foe that dies in battle
  // while one is in either hand gives back 1-3 health, however it died. Two
  // Gravebound weapons don't double it. The line is added to whatever the
  // battle message already says.
  function reapOnKills(kills) {
    const reaper = ['mainhand', 'offhand'].map((sl) => equipment[sl] && ITEMS[equipment[sl]])
      .find((d) => d?.enchant?.kind === 'reap');
    if (!reaper || stats.health <= 0) return;
    let amount = 0;
    for (let i = 0; i < kills; i++) amount += battle.rollDamage(reaper.enchant.heal);
    const healed = healPlayer(amount);
    if (!healed) return;
    audio.sfx(audio.SFX.magic);
    const el = document.getElementById('battle-message');
    const prev = el ? el.textContent.trim() : '';
    ui.setBattleMessage(`${prev}${prev ? ' ' : ''}Your ${reaper.name} drinks in the death: +${healed} health.`);
  }

  // Advance to the next turn, optionally after a delay (used to hold on a
  // death dissolve). Guards on battleState.active so a fled/ended fight can't
  // resume via a stale timer.
  // Every player action now holds ENEMY_TURN_DELAY_MS before the queue moves
  // on (2026-11-20). With a 0 delay the next "Enemy’s Turn" line replaced the
  // result in the same tick, so hits and misses were never shown.
  function advanceTurnAfter(ms) {
    const go = () => { if (battleState.active) { battleState.turnPos += 1; runQueue(); } };
    if (ms > 0) setTimeout(go, ms); else go();
  }

  // Rebuilt every round so enemies that died last round drop out of the queue —
  // but WHO goes first (the player's whole block before or after the enemies) is
  // FIXED for the fight: initiative is rolled once in startBattle (Danny,
  // 2026-07-23 — it used to reroll each round, flipping the order mid-fight).
  // So a won roll gives player > enemies > player > enemies ... every round.
  // Enemies keep their own speed-desc order among themselves via battle.turnOrder.
  function rollRoundOrder() {
    const enemies = battle.turnOrder(
      aliveEnemies().map((e) => ({ kind: 'enemy', enemy: e, speed: e.speed })),
    );
    const player = { kind: 'player', speed: effectiveSpeed() };
    return battleState.playerFirst ? [player, ...enemies] : [...enemies, player];
  }

  // Which weapon slot the in-flight attack is using ('mainhand'/'offhand'),
  // set when the player picks that action slot and consumed by playerAttack
  // once a target is confirmed. Cleared between attacks.
  let pendingAttackSlot = null;
  // Set when the player picks Use with an OFFENSIVE consumable equipped (the
  // Spider Fang) — it needs a target like an attack, so it enters targeting and
  // playerAttack redirects to playerUseOffensiveItem on confirm.
  let pendingUseItem = false;

  // Whatever soundtrack was playing when the battle started, so endBattle()
  // can cross-fade back to it (audio.play() handles the fade both ways).
  // Guarded so a battle started while the battle track is somehow already
  // playing (e.g. back-to-back debug starts) can't "restore" the battle
  // track over the real music.
  let preBattleTrack = null;
  // The backdrop image used for the current fight — reused as the victory/spoils
  // screen's background so the spoils show over the battle scene (2026-07-28).
  let currentBattleBg = null;

  function startBattle(enemyIds, onEnd, background) {
    if (liveSong) { stopPerformanceNow(); audio.play(sceneMusicTrack(currentSceneId), 0); }
    const playing = audio.nowPlaying();
    if (playing !== audio.TRACKS.battle) preBattleTrack = playing;
    audio.play(audio.TRACKS.battle);
    battleState.active = true;
    battleState.ward = false;
    ui.setWardGlow(false);
    battleState.enemies = enemyIds.map((id, i) => {
      const def = ENEMIES[id];
      return {
        key: `${id}_${i}`, id, name: def.name, portrait: def.portrait,
        health: def.health, maxHealth: def.health,
        attack: def.attack, defense: def.defense, speed: def.speed, damage: def.damage,
        royal: !!def.royal,
      };
    });
    battleState.onEnd = onEnd || null;
    // Roll initiative ONCE for the whole fight (Speed-based advantage): the
    // player's block goes before or after the enemies, and rollRoundOrder keeps
    // that placement every round from here on.
    battleState.playerFirst = Math.random() < playerInitiativeChance();
    battleState.order = rollRoundOrder();
    battleState.turnPos = 0;
    battleState.ensnared = false;
    // Both pending intents are cleared here AND in endBattle (2026-09-20). A
    // pendingUseItem left set by escaping out of targeting used to survive into
    // the NEXT fight, where playerAttack short-circuits into
    // playerUseOffensiveItem against whatever is in equipment.item — empty, or a
    // potion with no useDamage — which threw from inside ui.battleKey's
    // onConfirmTarget and left the action menu with nothing to re-arm it: the
    // exact 'battle froze' lockup fixed on 2026-07-09, by a different route.
    pendingAttackSlot = null;
    pendingUseItem = false;
    // Scene backdrop: an explicit override (e.g. the barn encounter) wins,
    // then the current scene's `battleBackground` (caves force the cave backdrop
    // over each enemy's own, 2026-07-26), then the first enemy's catalog
    // `background` (beach/forest/camp), else none (dimmed world shows through).
    const bg = background || world.scene.battleBackground || ENEMIES[enemyIds[0]]?.background || null;
    currentBattleBg = bg;
    ui.openBattle({
      enemies: battleState.enemies,
      onAction: handleBattleAction,
      onConfirmTarget: playerAttack,
      // Escaping out of target-select hands control back to the action row, so
      // the intent that put us in targeting has to be dropped too (2026-09-20).
      onCancelTarget: () => { pendingAttackSlot = null; pendingUseItem = false; },
      background: bg,
    });
    // No standalone "encounter begins" line — runQueue immediately sets the
    // idle turn message ("Your Turn" / "Enemy's Turn"), 2026-07-28.
    runQueue();
  }

  // One handler for all four action slots (ui.js reports the picked slot's
  // data-action). Exactly one action per player turn: the attack slots spend
  // the turn via playerAttack once a target is confirmed (an empty hand
  // attacks unarmed for 1 — both hands are always live options, per Danny's
  // 2026-07-10 spec), Use spends it only if the equipped item was actually
  // consumed, Flee ends the battle. Every path that *doesn't* spend the
  // turn must re-show the action menu — see showPlayerActions()'s comment.
  // (Row is Main Hand / Off Hand / Magic / Item / Flee as of 2026-07-28 — Magic
  // is a blank, skipped placeholder until a spell system exists.)
  // Cast the readied spell (2026-11-05). Spends its magic cost and the turn.
  //  - ward (Vaelward): battleState.ward stays up until the start of the
  //    player's next turn; every enemy hit in between turns back on the
  //    attacker (resolveEnemyTurn).
  //  - surge (Nythsurge): spellDamage to every living enemy.
  function castSpell() {
    const def = equipment.spell && ITEMS[equipment.spell];
    if (!def || stats.magic < def.magicCost) {
      ui.setBattleMessage(def ? 'Not enough magic for that.' : 'You know no spells yet.');
      showPlayerActions(); // no-op action: re-arm the menu
      return;
    }
    stats.magic = Math.max(0, stats.magic - def.magicCost);
    ui.updateHud(stats);
    audio.sfx(def.spellEffect === 'ward' ? audio.SFX.spellWind : audio.SFX.spellWater);
    if (def.spellEffect === 'ward') {
      battleState.ward = true;
      ui.setWardGlow(true);
      ui.setBattleMessage(`${def.name}! A pale ward rises around you.`);
      advanceTurnAfter(ENEMY_TURN_DELAY_MS);
      return;
    }
    const targets = aliveEnemies();
    let total = 0;
    const bv = def.bonusDamageVs; // Nythsurge: +2 vs fire creatures
    for (const e of targets) {
      const d = battle.rollDamage(def.spellDamage)
        + (bv && ((bv.ids || []).includes(e.id) || (bv.tags || []).some((t) => ENEMIES[e.id]?.[t])) ? bv.amount : 0);
      e.health = Math.max(0, e.health - d);
      total += d;
    }
    ui.setBattleMessage(`${def.name}! Freezing brine crashes over every foe. +${total} damage done.`);
    ui.renderBattleEnemies(battleState.enemies);
    for (const e of targets) if (e.health > 0) ui.reactEnemyHit(e);
    ui.frostEnemies(targets); // icy overlay on every foe it struck
    const died = handleEnemyDeaths();
    advanceTurnAfter(died ? Math.max(DEATH_ANIM_MS, ENEMY_TURN_DELAY_MS) : ENEMY_TURN_DELAY_MS);
  }

  function handleBattleAction(action) {
    if (action === 'mainhand' || action === 'offhand') {
      // Defensive guard (2026-09-10, magic-cost weapons) — showPlayerActions
      // already grays this slot out (and the UI skips disabled slots for both
      // keyboard and mouse), so this only matters if something stale slips
      // through; same "no-op, re-show the menu" shape as the Use guard below.
      const weapon = equipment[action] && ITEMS[equipment[action]];
      if (weapon?.magicCost > 0 && stats.magic < weapon.magicCost) {
        ui.setBattleMessage('Not enough magic for that.');
        showPlayerActions();
        return;
      }
      pendingAttackSlot = action;
      if (!ui.startTargeting()) showPlayerActions(); // no alive target — hand control back
      return;
    }
    // Magic is a placeholder for now (no spell system) — it's a disabled/blank
    // slot the UI already skips, but guard defensively so a stray select can't
    // strand the action menu (re-show it, spending no turn).
    if (action === 'magic') { castSpell(); return; }
    if (action === 'item') {
      // An offensive consumable (has useDamage) is aimed at an enemy, so it
      // enters targeting like a weapon; a restorative one (potion) is used on
      // yourself immediately.
      const def = equipment.item && ITEMS[equipment.item];
      if (def && def.useDamage != null) {
        if (equippedItemCount() <= 0) { ui.setBattleMessage('You have nothing readied to use.'); showPlayerActions(); return; }
        pendingUseItem = true;
        if (!ui.startTargeting()) { pendingUseItem = false; showPlayerActions(); } // no target — hand control back
        return;
      }
      playerUseItem();
      return;
    }
    if (action === 'flee') { playerFlee(); }
  }

  // Advances through battleState.order. Stops (leaving the action menu up)
  // once it reaches the player's turn; enemy turns resolve themselves with
  // a short delay between each so their messages are readable back to back.
  function runQueue() {
    if (!battleState.active) return;
    if (checkBattleEnd()) return;
    if (battleState.turnPos >= battleState.order.length) {
      battleState.order = rollRoundOrder();
      battleState.turnPos = 0;
    }
    const current = battleState.order[battleState.turnPos];
    if (current.kind === 'player') {
      battleState.ward = false; // Vaelward lasts one round of enemy attacks
      ui.setWardGlow(false);
      // Fire ticks at the start of the player's turn. If something burned, show
      // the burn line and pace the action menu after it (a burn can also win
      // the fight); otherwise go straight to the menu.
      const burnMsg = tickBurns();
      if (burnMsg) {
        ui.setBattleMessage(burnMsg);
        handleEnemyDeaths(); // a burn can kill — dissolve before we check for victory
        setTimeout(() => {
          if (!battleState.active) return;
          if (checkBattleEnd()) return;
          ui.setBattleMessage('Your Turn');
          showPlayerActions();
        }, ENEMY_TURN_DELAY_MS);
      } else {
        if (checkBattleEnd()) return;
        // Idle prompt while the player decides (2026-07-28). No-op re-shows of
        // the menu keep their own message; only a genuine new player turn sets
        // this, so an explanatory line (e.g. "nothing readied") isn't clobbered.
        ui.setBattleMessage('Your Turn');
        showPlayerActions();
      }
      return;
    }
    if (current.enemy.health <= 0) {
      // Killed earlier this same round (order is rolled once per round, so a
      // dead enemy's slot can still come up later) — skip its turn, no delay.
      battleState.turnPos += 1;
      runQueue();
      return;
    }
    // Idle prompt for the enemy's turn — shown during the pacing delay, then
    // overwritten by the poison/attack result (2026-07-28).
    ui.setBattleMessage('Enemy’s Turn');
    setTimeout(() => {
      if (!battleState.active) return;
      const enemy = current.enemy;
      // ENSNARED (2026-09-18, the Rootweaver Heart enchantment): the foe loses
      // this turn outright and the flag clears, so one proc costs it exactly
      // one action. Checked BEFORE the poison tick, which means an ensnared
      // foe doesn't fester this turn either — bound things don't thrash the
      // venom around. Deliberate; move this below the poison block if that
      // should change.
      if (enemy.skipTurn) {
        enemy.skipTurn = false;
        enemy.ensnareGlow = null; // the binding ends with the turn it cost
        refreshEnemyGlow(enemy);
        ui.setBattleMessage(`The ${enemy.name} strains against the roots and cannot move.`);
        battleState.turnPos += 1;
        setTimeout(() => runQueue(), ENEMY_TURN_DELAY_MS);
        return;
      }
      // Poison ticks at the START of the poisoned enemy's OWN turn (2026-07-31,
      // Danny — Spider Fang). If the venom finishes it, skip its attack.
      if (enemy.poisoned && enemy.health > 0) {
        const pd = battle.rollDamage(enemy.poisonDamage);
        enemy.health = Math.max(0, enemy.health - pd);
        ui.setBattleMessage(`The ${enemy.name} festers — −${pd} poison.`);
        ui.renderBattleEnemies(battleState.enemies);
        audio.sfx(audio.SFX.magic);
        if (enemy.health <= 0) {
          handleEnemyDeaths();
          battleState.turnPos += 1;
          setTimeout(() => runQueue(), DEATH_ANIM_MS);
          return;
        }
        // Survived the venom — pause so the poison line reads, then it attacks.
        setTimeout(() => {
          if (!battleState.active) return;
          finishEnemyTurn(enemy, takeEnemyTurn(enemy));
        }, ENEMY_TURN_DELAY_MS);
        return;
      }
      finishEnemyTurn(enemy, takeEnemyTurn(enemy));
    }, ENEMY_TURN_DELAY_MS);
  }

  // After an enemy acts: redraw, lunge (not on a summon turn, and not if a
  // Vaelward reflection just killed it), then hold for any death dissolve.
  function finishEnemyTurn(enemy, outcome) {
    ui.renderBattleEnemies(battleState.enemies);
    if (outcome === 'attack' && enemy.health > 0) ui.enemyAttackAnim(enemy);
    const died = handleEnemyDeaths();
    // Always hold so the hit/miss line can be read (2026-11-20): with no hold,
    // runQueue's "Your Turn" replaced it in the same tick, so the player never
    // saw an enemy miss, only their health dropping.
    const hold = died ? Math.max(DEATH_ANIM_MS, ENEMY_TURN_DELAY_MS) : ENEMY_TURN_DELAY_MS;
    battleState.reflected = false;
    battleState.turnPos += 1;
    if (hold) setTimeout(() => runQueue(), hold); else runQueue();
  }

  function equippedItemCount() {
    if (!equipment.item) return 0;
    return inventory.find((it) => it.id === equipment.item)?.qty || 0;
  }
  // Re-shows the action row without advancing battleState.order/turnPos —
  // used both by runQueue() when a fresh player turn comes up, and by any
  // action that doesn't actually spend the turn (an unreachable empty-slot
  // pick, targeting with no one alive). ui.battleKey() sets its internal
  // mode to 'idle' the instant an action is selected, *before* the handler
  // runs, so any handler that doesn't end up calling runQueue() again must
  // call this itself or the battle UI is left with no live keyboard handler
  // at all — a real bug caught live 2026-07-09 (a no-op action appeared to
  // "freeze" the game: the message updated, but no further key press did
  // anything).
  // Builds the full per-slot config for the four diamond slots: equipped
  // item art in the diamond (a gold fist icon + "Unarmed" for an empty hand
  // — still a live attack option, per Danny's 2026-07-10 spec), the Use
  // slot showing whatever Items-category consumable is equipped to the
  // 'item' slot, and a runner icon on Flee. Only Use can be disabled
  // (nothing equipped, or the equipped item ran out — keyboard skips it).
  // Build the floating detail card for a weapon slot (null def = unarmed).
  const fmtBonus = (n) => (n > 0 ? `+${n}` : `${n}`);
  function weaponDetailCard(def) {
    if (!def) {
      return { name: 'Unarmed', desc: 'Bare fists — better than nothing.', stats: [{ label: 'Damage', value: '1' }] };
    }
    const stats = [];
    if (def.damage != null) {
      const dv = typeof def.damage === 'object' ? `${def.damage.min}-${def.damage.max}` : `${def.damage}`;
      stats.push({ label: 'Damage', value: dv });
    }
    if (def.attackBonus) stats.push({ label: 'Atk', value: fmtBonus(def.attackBonus), tone: def.attackBonus > 0 ? 'pos' : 'neg' });
    if (def.defenseBonus) stats.push({ label: 'Def', value: fmtBonus(def.defenseBonus), tone: def.defenseBonus > 0 ? 'pos' : 'neg' });
    if (def.speedBonus) stats.push({ label: 'Spd', value: fmtBonus(def.speedBonus), tone: def.speedBonus > 0 ? 'pos' : 'neg' });
    if (def.burn) stats.push({ label: 'Burn', value: `${def.burn}`, tone: 'pos' });
    if (def.bonusDamageVs) stats.push({ label: `vs ${def.bonusDamageVs.label}`, value: `+${def.bonusDamageVs.amount}`, tone: 'pos' });
    if (def.strikes > 1) stats.push({ label: 'Hits', value: `${def.strikes}`, tone: 'pos' });
    if (def.ignite) stats.push({ label: 'Ignite', value: `${Math.round(def.ignite.chance * 100)}%`, tone: 'pos' });
    if (def.bloodDrain) stats.push({ label: 'Drain', value: '1 HP / 5s', tone: 'neg' });
    // Magic cost (2026-09-10, Ysra's Staff) is shown plainly like any other
    // stat — only the curse itself stays hidden (see items.js's schema note).
    if (def.magicCost) stats.push({ label: 'Magic Cost', value: `${def.magicCost}`, tone: 'neg' });
    return { name: def.name, desc: def.description || '', stats };
  }
  // Detail card for the readied spell in the Magic slot.
  function spellDetailCard(def) {
    const stats = [];
    if (def.spellDamage) stats.push({ label: 'Damage', value: `${def.spellDamage.min}-${def.spellDamage.max} all foes` });
    if (def.bonusDamageVs) stats.push({ label: `vs ${def.bonusDamageVs.label}`, value: `+${def.bonusDamageVs.amount}`, tone: 'pos' });
    if (def.spellEffect === 'ward') stats.push({ label: 'Effect', value: 'Reflect', tone: 'pos' });
    stats.push({ label: 'Magic Cost', value: `${def.magicCost}`, tone: 'neg' });
    return { name: def.name, desc: def.description || '', stats };
  }
  // Detail card for the equipped consumable in the Item slot.
  function itemDetailCard(def, count) {
    const stats = [];
    if (def.fullHeal) stats.push({ label: 'Heals', value: 'Full', tone: 'pos' });
    if (def.heal) stats.push({ label: 'Heals', value: `${def.heal}`, tone: 'pos' });
    if (def.restoreMagic) stats.push({ label: 'Magic', value: `+${def.restoreMagic}`, tone: 'pos' });
    if (def.vitality) { stats.push({ label: 'Max Health', value: `+${def.vitality}`, tone: 'pos' }); stats.push({ label: 'Heals', value: 'Full', tone: 'pos' }); }
    if (def.arcana) { stats.push({ label: 'Max Magic', value: `+${def.arcana}`, tone: 'pos' }); stats.push({ label: 'Magic', value: 'Full', tone: 'pos' }); }
    stats.push({ label: 'Held', value: `${count}` });
    return { name: def.name, desc: def.description || '', stats };
  }

  function showPlayerActions() {
    const mainhand = equipment.mainhand && ITEMS[equipment.mainhand];
    const offhand = equipment.offhand && ITEMS[equipment.offhand];
    const useItem = equipment.item && ITEMS[equipment.item];
    const useCount = equippedItemCount();
    const spell = equipment.spell && ITEMS[equipment.spell];
    // A weapon with a magicCost (2026-09-10, Ysra's Staff) grays out like an
    // empty Use slot once the player can't pay it — checked generically so
    // any future magic-cost weapon (mainhand included) gets the same
    // treatment for free.
    const mainhandNoMagic = mainhand?.magicCost > 0 && stats.magic < mainhand.magicCost;
    const offhandNoMagic = offhand?.magicCost > 0 && stats.magic < offhand.magicCost;
    ui.showBattleActions({
      mainhand: { image: mainhand?.image || 'assets/images/icon_fist.svg', glow: mainhand?.glow, disabled: mainhandNoMagic, detail: weaponDetailCard(mainhand) },
      offhand: { image: offhand?.image || 'assets/images/icon_fist.svg', glow: offhand?.glow, disabled: offhandNoMagic, detail: weaponDetailCard(offhand) },
      // The readied spell (2026-11-05); blank and skipped if none is learned,
      // grayed out when the player can't pay its magic cost.
      magic: spell
        ? { image: spell.image, disabled: stats.magic < spell.magicCost, detail: spellDetailCard(spell) }
        : { disabled: true },
      item: useItem
        ? { image: useItem.image, disabled: useCount === 0, detail: itemDetailCard(useItem, useCount) }
        : { disabled: true },
      flee: { image: 'assets/images/icon_run.svg' },
    });
  }

  // An enemy's turn, generalized (2026-09-10) to let a `summon`-capable enemy
  // (Ysra) spend the turn calling up help instead of attacking. Every `every`
  // -th turn IT PERSONALLY takes (enemy.turnsTaken, counted on the live battle
  // instance so it resets clean between fights), it summons a random pick
  // from its `pool` — but only if the roster has a free slot under
  // MAX_BATTLE_ENEMIES; full roster, or no `summon` at all, falls through to
  // a normal attack. Returns 'summon' or 'attack' so the caller only plays
  // the lunge animation (enemyAttackAnim) for an actual attack.
  function takeEnemyTurn(enemy) {
    const def = ENEMIES[enemy.id];
    enemy.turnsTaken = (enemy.turnsTaken || 0) + 1;
    // `summon.every: n` = every nth turn; `summon.chance: p` (2026-11-20,
    // Kazharoth) = a p chance on any turn. `summon.line` overrides the
    // message ({name} = the summoned foe).
    const sm = def?.summon;
    const summonDue = sm && (sm.chance != null ? Math.random() < sm.chance : enemy.turnsTaken % sm.every === 0);
    if (summonDue && battleState.enemies.length < MAX_BATTLE_ENEMIES) {
      const summonId = def.summon.pool[Math.floor(Math.random() * def.summon.pool.length)];
      const sDef = ENEMIES[summonId];
      battleState.enemies.push({
        key: `${summonId}_${battleState.enemies.length}`, id: summonId, name: sDef.name, portrait: sDef.portrait,
        health: sDef.health, maxHealth: sDef.health,
        attack: sDef.attack, defense: sDef.defense, speed: sDef.speed, damage: sDef.damage,
      });
      ui.setBattleMessage(def.summon.line ? def.summon.line.replace('{name}', sDef.name) : `The ${enemy.name} chants darkly — a ${sDef.name} answers the call!`);
      audio.sfx(audio.SFX.magic);
      return 'summon';
    }
    resolveEnemyTurn(enemy);
    return 'attack';
  }

  function resolveEnemyTurn(enemy) {
    const hit = battle.resolveAttack(enemy.attack, effectiveDefense());
    if (hit) {
      const dmg = battle.rollDamage(enemy.damage);
      if (battleState.ward) {
        // Vaelward: the blow turns back on whoever threw it.
        enemy.health = Math.max(0, enemy.health - dmg);
        battleState.reflected = true; // finishEnemyTurn holds so this line reads
        audio.sfx(audio.SFX.spellWind);
        ui.setBattleMessage(`The ${enemy.name} strikes your ward and the blow turns back on it. +${dmg} damage done.`);
        return;
      }
      const def = ENEMIES[enemy.id] || {};
      const fire = !!(def.fireDamage ?? def.fire); // fire creatures deal fire damage (Coldforge armor soaks it)
      const dealt = damagePlayer(dmg, { fire }); // plays the player's hurt grunt; returns post-soak damage
      audio.sfx(audio.SFX.punch); // the impact, layered over the grunt
      ui.shakeScreen(); // player was hit — shake the whole battle scene
      ui.setBattleMessage(dealt === 0
        ? `The ${enemy.name} hits you — your ${fire && equipmentBonus('fireReduction') ? 'armor' : 'shield'} turns it aside.`
        : dealt < dmg
          ? `The ${enemy.name} hits you. −${dealt} damage taken (${dmg - dealt} turned aside).`
          : `The ${enemy.name} hits you. −${dmg} damage taken.`);
    } else {
      audio.sfx(audio.SFX.miss);
      ui.setBattleMessage(`The ${enemy.name} attacks but misses.`);
    }
  }

  // Target confirmed (ui.js's onConfirmTarget) — resolve the attack with
  // whichever weapon slot was picked (pendingAttackSlot). Damage numbers in
  // the status line carry a +/− sign so ui.setBattleMessage colorizes them
  // per the mockup (+N green = damage done, −N red = damage taken).
  // Enchantment glow on an affected enemy (2026-10-13, Danny): ensnare shows
  // until its lost turn passes, venom until the enemy dies. Ensnare wins while
  // both are live (it's the shorter, more urgent one).
  // Status glow (2026-11-20): any poisoned / ensnared / burning foe pulses in
  // the effect's colour, whatever caused it (enchanted weapon, Spider Fang,
  // torch). ui.js also prints a small status tag under its health bar.
  const STATUS_GLOW = { ensnared: '#d08b2c', poisoned: '#5fd35f', burning: '#ff7a2a' };
  function refreshEnemyGlow(enemy) {
    enemy.statusGlow = enemy.skipTurn ? (enemy.ensnareGlow || STATUS_GLOW.ensnared)
      : enemy.poisoned ? (enemy.venomGlow || STATUS_GLOW.poisoned)
      : enemy.burning ? STATUS_GLOW.burning : null;
    ui.setEnemyGlow(enemy);
  }

  function playerAttack(target) {
    // A pending offensive-item use (spider fang) borrows the same targeting flow.
    if (pendingUseItem) { pendingUseItem = false; playerUseOffensiveItem(target); return; }
    const slot = pendingAttackSlot || 'mainhand';
    pendingAttackSlot = null;
    const weapon = equipment[slot] && ITEMS[equipment[slot]];
    // Magic-cost weapons (2026-09-10, Ysra's Staff) spend their cost on every
    // swing, hit or miss — showPlayerActions/handleBattleAction already made
    // sure the player could afford it before we got here.
    if (weapon?.magicCost > 0) {
      stats.magic = Math.max(0, stats.magic - weapon.magicCost);
      ui.updateHud(stats);
    }
    // The staff's curse (2026-09-10) — never surfaced anywhere in the UI, so
    // this is the ONLY place it shows up: instead of the normal attack roll,
    // the "attack" always backfires and costs the player 1 HP. See items.js's
    // schema note for why this stays undisclosed.
    if (weapon?.cursed) {
      damagePlayer(1);
      ui.setBattleMessage(`You channel the ${weapon.name} — pain lances up your arm instead!`);
      advanceTurnAfter(ENEMY_TURN_DELAY_MS);
      return;
    }
    // One swing (2026-12-02: pulled out so the Sword of Swiftness can swing twice).
    const swingAt = (target, prefix = '') => {
      const hit = battle.resolveAttack(effectiveAttack(), target.defense);
      let landed = false;
      const pre = prefix ? `${prefix} ` : '';
      if (hit) {
        const dmg = battle.rollDamage(weaponDamage(slot, target.id));
        // ---- Orris Fenwick's enchantments (2026-09-18; trimmed 2026-09-19) ----
        // Every enchanted weapon is its own catalog id carrying an `enchant`
        // block (see items.js's generator), so this is the ONE place either of
        // them resolves: roll the chance, apply the effect. `procLine` is
        // appended to the hit message so a proc always announces itself — an
        // invisible 20% effect may as well not exist. Both surviving enchantments
        // are status effects that only matter on a LIVING target, so both are
        // applied after the damage, gated on `target.health > 0`.
        const ench = weapon?.enchant;
        const procced = ench && ench.kind !== 'reap' && Math.random() < ench.chance;
        let procLine = '';
        target.health = Math.max(0, target.health - dmg);
        if (procced && ench.kind === 'ensnare' && target.health > 0) {
          target.skipTurn = true;
          target.ensnareGlow = weapon.glow; // glows until its lost turn passes
          procLine = ` Roots burst from the earth and bind the ${target.name} fast!`;
        } else if (procced && ench.kind === 'poison' && target.health > 0) {
          // Respects `poisonable` exactly like the thrown Spider Fang does — you
          // can't envenom a rootweaver or anything else that isn't flesh.
          if (ENEMIES[target.id]?.poisonable && !target.poisoned) {
            target.poisoned = true;
            target.poisonDamage = ench.poison;
            target.venomGlow = weapon.glow; // glows for as long as the venom runs (to the death)
            procLine = ` The venom takes — the ${target.name} is envenomed!`;
          } else if (!ENEMIES[target.id]?.poisonable) {
            procLine = ` The venom hisses away on the ${target.name} — it can’t be poisoned.`;
          }
        } else if (procced && ench.kind === 'burn' && target.health > 0) {
          // Blazing (embercore, 2026-11-23): sets any non-fire foe alight; it
          // burns at the start of each player turn (tickBurns) until it dies.
          if (ENEMIES[target.id]?.fire) {
            procLine = ` Flames wash over the ${target.name} — it’s made of fire, it won’t burn.`;
          } else if (!target.burning) {
            target.burning = true;
            target.burnDamage = ENEMIES[target.id]?.wood ? ench.burn * 2 : ench.burn;
            procLine = ` Flames catch — the ${target.name} is set alight!`;
          }
        }
        refreshEnemyGlow(target);
        // Fire weapon (the torch, `burn`): a flammable (`wood`) foe — rootweaver,
        // bramblekin — catches alight and burns for `burn` at the start of every
        // player turn (tickBurns) until it dies (2026-07-26). (`weapon` is the
        // same equipped-item lookup hoisted above for the magic-cost/curse check.)
        const ignites = weapon?.burn != null && !!ENEMIES[target.id]?.wood && !target.burning && target.health > 0;
        if (ignites) { target.burning = true; target.burnDamage = weapon.burn; refreshEnemyGlow(target); }
        // The Infernal Glaive (`ignite`, 2026-12-02): a chance to set ANY foe
        // alight, fire creatures included.
        if (weapon?.ignite && target.health > 0 && !target.burning && Math.random() < weapon.ignite.chance) {
          target.burning = true;
          target.burnDamage = weapon.ignite.damage;
          procLine += ` Hellfire catches — the ${target.name} is set alight!`;
          refreshEnemyGlow(target);
        }
        ui.setBattleMessage(pre + (target.health <= 0
          ? `The ${target.name} falls! +${dmg} damage done.`
          : ignites
            ? `You hit the ${target.name} — the flames catch! +${dmg} damage done.`
            : `You hit the ${target.name}. +${dmg} damage done.${procLine}`));
        audio.sfx(ignites || procced || procLine ? audio.SFX.magic : audio.SFX.punch);
        landed = true;
      } else {
        audio.sfx(audio.SFX.miss);
        ui.setBattleMessage(`${pre}You attack the ${target.name} but miss.`);
      }
      return landed;
    };
    const strikes = weapon?.strikes || 1;
    const after = (t, landed) => {
      ui.renderBattleEnemies(battleState.enemies);
      if (landed && t.health > 0) ui.reactEnemyHit(t); // shake a survivor; a kill dissolves instead
      return handleEnemyDeaths();
    };
    const died = after(target, swingAt(target, strikes > 1 ? 'First blow:' : ''));
    const hold = died ? Math.max(DEATH_ANIM_MS, ENEMY_TURN_DELAY_MS) : ENEMY_TURN_DELAY_MS;
    if (strikes > 1 && target.health > 0) {
      // The second blow follows the first after the usual pause, at the same
      // foe. If the first blow killed it, there is no second blow (2026-12-05,
      // Danny: it no longer carries over to another enemy).
      setTimeout(() => {
        if (!battleState.active) return;
        if (target.health <= 0) { advanceTurnAfter(0); return; }
        const died2 = after(target, swingAt(target, 'Second blow:'));
        advanceTurnAfter(died2 ? Math.max(DEATH_ANIM_MS, ENEMY_TURN_DELAY_MS) : ENEMY_TURN_DELAY_MS);
      }, hold);
      return;
    }
    advanceTurnAfter(hold);
  }

  // Consumes the item equipped to the Use slot (equipment.item, set from
  // Inventory > Items). Reuses the same usePotion() the Items-tab "Use"
  // action calls — only spends the turn if something was actually consumed
  // (the slot renders disabled when empty, so the failure path here is just
  // a defensive free no-op). Routes the result through the battle status
  // line (not a toast) so it doesn't visually collide with it.
  function playerUseItem() {
    if (!equipment.item) {
      ui.setBattleMessage('You have nothing readied to use.');
      showPlayerActions(); // no-op action — see showPlayerActions()'s comment
      return;
    }
    const result = usePotion(equipment.item);
    ui.setBattleMessage(result.message);
    if (!result.ok) { showPlayerActions(); return; } // no-op action — see showPlayerActions()'s comment
    advanceTurnAfter(ENEMY_TURN_DELAY_MS); // let the potion line read
  }

  // Use the equipped offensive Use-slot item on a target (2026-07-31,
  // generalized from the old torch-only path). Deals `useDamage` and applies a
  // status if the item + foe match:
  //  - `poison` (Spider Fang) on a `poisonable` (flesh) foe → ENVENOMED: takes
  //    `poison` damage at the start of each of its OWN turns until it dies (see
  //    the poison tick in runQueue). Consumed on use (like a potion), per Danny.
  //  - `burn` (currently no Use-slot item — the torch is an off-hand weapon now)
  //    on a `wood` foe → alight (kept for completeness).
  // Spends the turn regardless.
  function playerUseOffensiveItem(target) {
    const def = ITEMS[equipment.item];
    // Defensive: only reachable with a stale intent, but rollDamage(undefined)
    // destructures undefined and throws, which would freeze the battle UI.
    if (!def || def.useDamage == null) { showPlayerActions(); return; }
    removeItem(equipment.item, 1); // consume one (auto-unequips at 0)
    let dmg = battle.rollDamage(def.useDamage);
    let msg;
    if (def.burn != null && ENEMIES[target.id]?.wood) {
      dmg *= 2;
      target.burning = true;
      target.burnDamage = def.burn;
      msg = `You thrust the ${def.name.toLowerCase()} — the ${target.name} goes up in flames! +${dmg} damage done.`;
    } else if (def.poison != null && ENEMIES[target.id]?.poisonable) {
      target.poisoned = true;
      target.poisonDamage = def.poison;
      msg = `You sink the fang into the ${target.name} — venom takes hold. +${dmg} damage done.`;
    } else if (def.poison != null) {
      msg = `You strike the ${target.name}, but the venom can’t take hold on it. +${dmg} damage done.`;
    } else {
      msg = `You strike the ${target.name}. +${dmg} damage done.`;
    }
    target.health = Math.max(0, target.health - dmg);
    audio.sfx(audio.SFX.punch);
    ui.setBattleMessage(msg);
    if (target.health > 0) refreshEnemyGlow(target);
    ui.renderBattleEnemies(battleState.enemies);
    if (target.health > 0) ui.reactEnemyHit(target);
    const died = handleEnemyDeaths();
    advanceTurnAfter(died ? Math.max(DEATH_ANIM_MS, ENEMY_TURN_DELAY_MS) : ENEMY_TURN_DELAY_MS);
  }

  // Burn damage for any alight enemy, applied at the start of the player's turn.
  // Returns a status message (or '' if nothing's burning) so runQueue can pace
  // it before the action menu comes up.
  function tickBurns() {
    const burning = aliveEnemies().filter((e) => e.burning);
    if (!burning.length) return '';
    const parts = [];
    for (const e of burning) {
      const d = battle.rollDamage(e.burnDamage);
      e.health = Math.max(0, e.health - d);
      parts.push(`The ${e.name} burns for −${d}.`);
    }
    audio.sfx(audio.SFX.magic); // elemental fire tick
    ui.renderBattleEnemies(battleState.enemies);
    return parts.join(' ');
  }

  // Flee. Normally succeeds outright. But a rootweaver's roots snare you on the
  // FIRST flee attempt (2026-07-17): that attempt fails, the rootweaver gets a
  // free extra attack, and control returns to you to fight or flee again — the
  // second attempt gets away (and the ambush's onEnd shoves you back down the
  // path). `ensnared` is per-battle so the snare only bites once.
  function playerFlee() {
    const snarer = battleState.enemies.find((e) => e.health > 0 && ENEMIES[e.id]?.ensnare);
    if (snarer && !battleState.ensnared) {
      battleState.ensnared = true;
      ui.setBattleMessage('Roots erupt from the earth and snare your legs — you can’t escape this round!');
      setTimeout(() => {
        if (!battleState.active) return;
        resolveEnemyTurn(snarer);
        ui.renderBattleEnemies(battleState.enemies);
        ui.enemyAttackAnim(snarer); // lunge the snarer as it strikes
        if (checkBattleEnd()) return; // the snare's free hit could down you
        showPlayerActions(); // your move again: fight or flee
      }, ENEMY_TURN_DELAY_MS);
      return;
    }
    ui.setBattleMessage('You flee the battle!');
    endBattle('fled');
  }

  function checkBattleEnd() {
    if (stats.health <= 0) { endBattle('defeat'); return true; }
    if (battleState.enemies.length && aliveEnemies().length === 0) { endBattle('victory'); return true; }
    return false;
  }

  function endBattle(result) {
    battleState.active = false;
    battleState.ward = false;
    ui.setWardGlow(false);
    pendingAttackSlot = null; pendingUseItem = false; // never leak an intent out of a fight

    const onEnd = battleState.onEnd;
    battleState.onEnd = null;
    // Cross-fade the battle track back out to whatever was playing before,
    // on every outcome (victory, flee, and defeat — the Game Over screen
    // sits over the restored music). Falls back to the overworld track if
    // nothing was playing (e.g. autoplay was still blocked at battle start).
    audio.play(preBattleTrack || audio.TRACKS.overworld);
    preBattleTrack = null;
    if (result === 'defeat') {
      ui.closeBattle();
      audio.sfx(audio.SFX.enemyDeath); // the player falls with the same sound a slain enemy makes
      deathFading = true;              // freeze input while the screen fades to black
      ui.startDeathFade(() => { deathFading = false; ui.showGameOver(); }); // 2s to black, then the death screen fades in
      pendingDefeatCallback = onEnd;
      return;
    }
    if (result === 'victory') {
      // Compute the spoils BEFORE closing (battleState.enemies still holds the
      // defeated foes), then hand off to the victory screen, which reveals AND
      // grants each reward one at a time (grantReward) and runs onEnd when it
      // closes. Replaces the old immediate grant + toast (2026-07-21).
      const rewards = computeBattleRewards(battleState.enemies);
      const spoilsBg = currentBattleBg; // captured before closeBattle clears the backdrop
      ui.closeBattle();
      ui.showVictory({
        rewards,
        background: spoilsBg, // spoils shown over the battle scene, not black (2026-07-28)
        onReward: grantReward,
        onClose: () => { if (onEnd) onEnd('victory'); },
      });
      return;
    }
    ui.closeBattle();
    if (onEnd) onEnd(result); // fled (or any other non-defeat outcome)
  }

  // Roll every defeated enemy's drop table into ONE reward list: a single gold
  // entry (summed, floored at MIN_BATTLE_GOLD so every win pays out) plus one
  // entry per distinct item won (chance-rolled). Each entry carries display
  // name/image so ui.showVictory stays presentation-only. Tougher enemies have
  // fatter `gold` ranges + better `loot` in enemies.js, so they naturally pay
  // more.
  function computeBattleRewards(enemies) {
    let gold = 0;
    const items = {};
    for (const e of enemies) {
      const drops = ENEMIES[e.id]?.drops;
      if (!drops) continue;
      if (drops.gold) gold += randInt(drops.gold.min, drops.gold.max);
      for (const l of drops.loot || []) {
        const chance = Math.min(1, l.chance ?? 1);
        // `oneOf: [ids]` (2026-11-20): one roll, then one of the listed items
        // at random (the Emberhold's "a health OR a magic potion").
        const id = l.oneOf ? l.oneOf[Math.floor(Math.random() * l.oneOf.length)] : l.id;
        if (Math.random() <= chance) items[id] = (items[id] || 0) + (l.qty || 1);
      }
    }
    gold = Math.max(gold, MIN_BATTLE_GOLD);
    const rewards = [{ kind: 'gold', amount: gold }];
    for (const [id, qty] of Object.entries(items)) {
      rewards.push({ kind: 'item', id, qty, name: ITEMS[id]?.name || id, image: ITEMS[id]?.image, glow: ITEMS[id]?.glow });
    }
    return rewards;
  }

  // Grant one reward (called by the victory screen as each row is revealed).
  // Routes through addGold/addItem so each still plays its own SFX + HUD update.
  function grantReward(reward) {
    if (reward.kind === 'gold') addGold(reward.amount);
    else if (reward.kind === 'item') addItem(reward.id, reward.qty);
  }

  // Set right before showGameOver() so ui.initGameOver's onRestart (wired
  // once, above) knows what to finish up — same "defer the callback" shape
  // as battleState.onEnd, just surviving past endBattle() clearing it.
  let pendingDefeatCallback = null;
  let deathFading = false; // true during the 2s fade-to-black before Game Over (freezes input)
  // Out-of-battle death (2026-09-20) — see the deathHook note at the top of the
  // file. Mirrors endBattle('defeat')'s sequence: fall sound, 2s fade to black,
  // then the Game Over screen, whose Continue loads the last manual save.
  // Deferred a beat so whatever dialog dealt the damage finishes its own
  // response handling (and its closing line lands) before the screen goes.
  // `deathFading` is set synchronously, so the player is frozen immediately.
  deathHook = () => {
    if (!state.started || battleState.active || deathFading || ui.isGameOverOpen()) return;
    deathFading = true;
    pendingDefeatCallback = null;
    setTimeout(() => {
      ui.closeDialog();
      audio.sfx(audio.SFX.enemyDeath);
      ui.startDeathFade(() => { deathFading = false; ui.showGameOver(); });
    }, 600);
  };

  // Debug handle (mirrors window.world/window.quests) — lets a console or
  // an automated test drive/inspect a fight directly, e.g.
  // `battleDebug.state.enemies.forEach(e => e.health = 1)` to force a fast
  // win. NOT named `window.battle` — that collides with the browser's
  // auto-global for `<div id="battle">` (every element with an id becomes
  // `window.<id>`), which silently wins over a plain assignment.
  window.battleDebug = {
    start: startBattle, state: battleState, stats, equipment,
    effectiveAttack, effectiveDefense, weaponDamage,
    handleBattleAction, playerAttack, playerFlee, playerUseItem, playerUseOffensiveItem, tickBurns, checkBattleEnd,
    rollRoundOrder, playerInitiativeChance, moveMultForSpeed, // Speed-stat testing (2026-07-20)
    computeBattleRewards, endBattle, handleEnemyDeaths, // battle-feel/loot testing (2026-07-21)
    nowPlaying: audio.nowPlaying, // for verifying battle-music crossfades in automation
  };

  // The D3 well: a dialogue-style window (Water well.png in the portrait slot,
  // name "Well") offering a drink (+1 HP) until it runs dry after
  // WELL_MAX_DRINKS. The coin toss for +1 Luck was removed with Luck
  // (2026-11-17). onResponse returns true to keep the window open after a
  // drink; 'Leave.' returns falsy and closes it.
  const WELL_LINE = 'The old well sits cool and still, its water dark and deep beneath the mossy stones.';
  const WELL_MAX_DRINKS = 5; // the well runs dry after this many drinks (2026-07-28)
  // Readable headstones (B1's graveyard, 2026-11-16): an interactable with
  // `headstone: true` + `inscription` opens a text-only window with the
  // epitaph. Nothing to collect, nothing saved; read them as often as you like.
  function openGate(gate) {
    const r = world.toggleDoor(gate);
    if (r.ok) audio.sfx(r.opening ? audio.SFX.gate : audio.SFX.door, 0.9);
    return r;
  }
  function useGate(gate) {
    if (world.doorBusy(gate)) return;
    // `locked: true` (2026-12-19): locked with no key in the game; only a lockpick opens it.
    if (!gate.key && !gate.locked) {
      const r = openGate(gate);
      if (r.blocked) { audio.sfx(audio.SFX.denied); ui.toast('Step out of the gateway first.'); }
      return;
    }
    const keyDef = ITEMS[gate.key];
    if (gate.key && inventory.some((e) => e.id === gate.key && e.qty > 0)) {
      removeItem(gate.key, 1, true);
      openGate(gate);
      ui.toast(`You used a ${keyDef ? keyDef.name : 'key'}.`);
      return;
    }
    if (inventory.some((e) => e.id === 'lockpicks' && e.qty > 0)) {
      ui.openDialog({
        id: 'locked_gate', name: 'Gate', role: '', noPortrait: true,
        dialog: { line: 'The gate is locked. You could work the lock with one of your lockpicks.', responses: ['Use a lockpick.', 'Leave it.'] },
      }, null, (v, index) => {
        if (index === 0) {
          removeItem('lockpicks', 1, true);
          setTimeout(() => { openGate(gate); ui.toast('You used a lockpick.'); }, 0); // after the prompt closes
        }
      });
      return;
    }
    audio.sfx(audio.SFX.denied);
    ui.toast('The gate is locked.');
  }

  function openHeadstone(item) {
    ui.openDialog({
      id: item.id, name: 'Headstone', role: '', noPortrait: true,
      dialog: { line: item.inscription, responses: ['Step back.'] },
    }, null, () => {});
  }

  // Sarcophagi (B1B, 2026-12-05, Danny): `sarcophagus: true` interactables on
  // every lid carved with a figure. Searching one shifts the lid once; its
  // `contents` is { gold: n }, { item: id } or nothing (empty). After that
  // it's `collected` (saved per scene) and just reports its emptyMessage.
  function openSarcophagus(item) {
    if (item.collected) { ui.toast(item.emptyMessage || 'Empty.'); return; }
    // No dialog window (2026-12-05, Danny): the lid sound, then a top banner;
    // gold adds the coin sound; a key gets the big catch-style reveal.
    const c = item.contents || {};
    item.collected = true;
    audio.sfx(audio.SFX.door);
    if (c.gold) {
      setTimeout(() => addGold(c.gold), 450); // coins after the lid
      ui.toast(`You found ${c.gold} gold.`);
    } else if (c.item) {
      addItem(c.item, 1, true);
      setTimeout(() => {
        audio.sfx(audio.SFX.catch);
        ui.showCatch(ITEMS[c.item], `You found a ${ITEMS[c.item]?.name || 'something'} in the sarcophagus!`);
      }, 350);
    } else {
      ui.toast('Empty.');
    }
  }


  // Maelis's ghost in the crypt (B1B, 2026-12-05, Danny). Two `ghostOf:
  // 'maelis'` npcs that speak on approach (proximityTalk); when the window
  // closes, she walks to `ghostWalk` (through gates and walls, she has
  // `noBody`) while fading out, and is then `defeated` so she never returns
  // (saved with the scene's npcsDefeated).
  const MAELIS_GHOST_LINES = {
    maelis_b1b_x: { line: 'The cold comes first, then the light: Maelis, standing among the tombs as if she has been waiting there a long time. ...Something disturbs the dead. ...Follow. ...Follow.', response: 'Follow her.' },
    maelis_b1b_y: { line: 'She is waiting again at the edge of the broken floor, the green mist curling through her ribs. One finger of bone points down into the dark. ...Descend. ...Descend.', response: 'Nod.' },
  };
  let ghostWalks = [];
  function startGhostWalk(npc) {
    const live = world.npcs.find((n) => n.id === npc.id) || npc;
    if (live.leaving || live.defeated) return;
    live.leaving = true;
    live.proximityTalk = false;
    live.speed = 0; // world.js leaves her alone; this walk moves her
    ghostWalks.push({ npc: live, world, tx: live.ghostWalk.x, ty: live.ghostWalk.y, t: 0 });
  }
  function updateGhostWalks(dt) {
    ghostWalks = ghostWalks.filter((g) => {
      if (g.world !== world) { g.npc.defeated = true; return false; } // left the scene mid-walk
      const n = g.npc;
      const dx = g.tx - n.x, dy = g.ty - n.y, d = Math.hypot(dx, dy);
      const step = 75 * dt;
      if (d > step) {
        n.x += (dx / d) * step; n.y += (dy / d) * step;
        n.rotation = Math.atan2(-dx, dy); // face the way she walks (0 = south)
        n.moving = true; n.walkTimer = (n.walkTimer || 0) + dt;
      } else { n.x = g.tx; n.y = g.ty; n.moving = false; }
      g.t += dt;
      // Fully there for the first part of the walk, then fades to nothing.
      const total = Math.max(1.2, Math.hypot(g.tx - (n._ghostSX ??= n.x), g.ty - (n._ghostSY ??= n.y)) / 75);
      n.alpha = Math.max(0, Math.min(1, 1 - (g.t - total * 0.45) / (total * 0.65)));
      if (n.alpha <= 0) { n.defeated = true; n.leaving = false; return false; }
      return true;
    });
  }

  // The cornfield beside D3's main road (2026-11-24, Danny): walking past it
  // offers to pick corn. Capped at CORN_MAX ears for the whole game
  // (cornPicked, persisted), so it can't be farmed.
  const CORN_MAX = 3;
  const CORN_LINE = 'Tall rows of corn crowd right up to the road, the ears fat and golden in their husks. Mirelle surely wouldn’t miss one or two.';
  const CORN_DONE = 'You’ve picked every ripe ear within reach of the road. The rest are deep in the rows, and Mirelle would definitely notice.';
  function openCornfield() {
    const opts = () => (cornPicked < CORN_MAX ? ['Pick an ear of corn.', 'Leave.'] : ['Leave.']);
    ui.openDialog({
      id: 'd3_cornfield', name: 'Cornfield', role: '',
      portrait: 'assets/images/Corn.png',
      dialog: { line: cornPicked < CORN_MAX ? CORN_LINE : CORN_DONE, responses: opts() },
    }, null, (v, index) => {
      if (cornPicked >= CORN_MAX || index !== 0) return; // Leave
      cornPicked += 1;
      addItem('corn', 1);
      ui.showReceivedItem(ITEMS.corn);
      const line = cornPicked < CORN_MAX
        ? 'You twist an ear of corn off its stalk and tuck it into your bag.'
        : 'You twist an ear of corn off its stalk. That’s the last ripe one within reach of the road.';
      ui.updateDialogContent({ line, responses: opts() });
      return true;
    });
  }

  // ---- Osric Graymantle's ghost (D2 graveyard, 2026-11-24, Danny) ----
  // Reading his headstone drops straight into a frantic conversation (with
  // Maelis's ghostly reverb). He gives the player a locket for "her" and starts
  // osric_locket. Who "she" is is never said; the quest has no turn-in yet
  // (Danny will finish it, and it'll go to Maelis then). Later visits get a
  // shorter plea. Beat machine like openEdrasDialog.
  const OSRIC_VIEW = { id: 'osric_graymantle', name: 'Osric Graymantle', role: 'RESTLESS SPIRIT', portrait: 'assets/images/osric_graymantle.png' };
  const OSRIC_OPEN = 'You bend to read the stone, and the air turns to ice. A man is standing on the grave. You can see the fence through him. ...You. You! You SEE me? Nobody sees. Nobody, not in, not since... how long? Where is she?! WHERE IS SHE?!';
  const OSRIC_WHO = 'Osric. Osric Graymantle. The stone says. The stone remembers better than I do now. She should be here. Here, beside me. The ground beside me is empty. Empty! She can’t rest if we’re not together! Can’t. Neither of us. Neither.';
  const OSRIC_WHERE = 'Her! Her. You know her, you... no. No, you don’t. Nobody does. They laid me here and she, she wasn’t, she never... She can’t rest if we’re not together! I wait. I wait and wait. The waiting is so cold.';
  const OSRIC_GIVE = 'No time. No time to understand. Here, take it. Take it! Cold hands, I know, I know. It was hers. Always hers. Give it to her. Her! Only her. She’ll know it. She’ll know me by it. Promise me. Promise!';
  const OSRIC_SHE = 'She’s... she is... The name. The name is gone, it went with the rest of me. But she’ll know the locket. She’ll know. Promise me!';
  const OSRIC_FADE = 'His outline wavers like heat over a summer road. “Her... only her...” And then there is nothing but the headstone. OSRIC GRAYMANTLE. Beloved husband. Below his name the stone has been left smooth and blank, as if waiting for a second one.';
  const OSRIC_AGAIN = 'He’s there again the moment you lean in, frantic, flickering. You came back. Is she, did you... no. No, you still have it. I can feel it, cold. Her. Give it to her. Hurry. She’s waiting. She’s always waiting.';
  const OSRIC_REST = 'The air turns cold, but only for a moment. Osric is there, fainter than before, and for the first time he is not frantic. ...She has it. I felt her take it. ...She is not beside me yet. But she knows I wait. ...Thank you. Then he is only a shape in the frost on the stone, and then not even that.';
  function openOsricGhost() {
    audio.sfx(audio.DIALOGUE_SFX.osric_graymantle);
    if (questStatus('osric_locket') === 'completed') {
      ui.openDialog({ ...OSRIC_VIEW, dialog: { line: OSRIC_REST, responses: ['Step back.'] } }, null, () => {});
      return;
    }
    const met = questStatus('osric_locket') !== 'none';
    let beat = met ? 'again' : 'open';
    const giveLocket = () => {
      if (questStatus('osric_locket') !== 'none') return;
      addItem('osric_locket', 1, true);
      ui.showReceivedItem(ITEMS.osric_locket);
      startQuest('osric_locket');
    };
    ui.openDialog({ ...OSRIC_VIEW, dialog: met
      ? { line: OSRIC_AGAIN, responses: ['I’m still looking.', 'Who is she?'] }
      : { line: OSRIC_OPEN, responses: ['Who are you?', 'Where is who?'] } }, null, (v, index) => {
      if (beat === 'open') {
        beat = 'mid';
        ui.updateDialogContent({ line: index === 0 ? OSRIC_WHO : OSRIC_WHERE, responses: ['How can I help you?', 'I don’t understand.'] });
        return true;
      }
      if (beat === 'mid') {
        beat = 'give';
        giveLocket();
        ui.updateDialogContent({ line: OSRIC_GIVE, responses: ['I promise.', 'Who is “she”?'] });
        return true;
      }
      if ((beat === 'give' || beat === 'again') && index === 1) {
        beat = 'she';
        ui.updateDialogContent({ line: OSRIC_SHE, responses: ['I promise.'] });
        return true;
      }
      if (beat !== 'fade') {
        beat = 'fade';
        ui.updateDialogContent({ line: OSRIC_FADE, responses: ['Step back.'] });
        return true;
      }
      return; // Step back.
    });
  }

  function openWellDialog() {
    const buildActs = () => {
      const responses = [];
      const acts = [];
      // Drinking is offered only until the well runs dry.
      if (wellDrinks < WELL_MAX_DRINKS) { responses.push('Take a drink.'); acts.push('drink'); }
      responses.push('Leave.'); acts.push('leave');
      return { responses, acts };
    };
    let { responses, acts } = buildActs();
    const dry = wellDrinks >= WELL_MAX_DRINKS;
    const openingLine = dry
      ? 'The old well has run dry — nothing below but damp stones and shadow.'
      : WELL_LINE;
    const view = {
      id: 'well', name: 'Well', role: '',
      portrait: 'assets/images/Water well.png',
      dialog: { line: openingLine, responses },
    };
    ui.openDialog(view, null, (v, index) => {
      const act = acts[index];
      if (act === 'drink') {
        const healed = healPlayer(1);
        wellDrinks += 1;
        requestAutosave(); // persist the running drink count
        const wentDry = wellDrinks >= WELL_MAX_DRINKS;
        let line = healed > 0
          ? 'You draw up the bucket and drink deep. The cold water revives you. (Restored 1 HP.)'
          : 'The water is clear and cold — but you are already at full health.';
        if (wentDry) {
          // The last of the water — the well is now dry (message at the top, too).
          line += ' The bucket scrapes the bottom — the well has run dry.';
          ui.toast('The well is dry.');
        }
        ({ responses, acts } = buildActs());
        ui.updateDialogContent({ line, responses });
        return true;
      }
      return; // Leave — falsy closes the window
    });
  }

  // Rummage the wreck of the Gull's Regret (2026-07-25) — grants ONLY Marigold's
  // portrait (Calder's keepsake quest item), revealed with the same big drop-in
  // as a fishing catch (2026-07-26, Danny). `collected` (persisted) then makes
  // it report empty via its emptyMessage.
  function searchBoat(item) {
    item.collected = true;
    addItem('marisol_rusk_painting', 1, true); // silent — the reveal announces it
    // The catch SOUND was missing here (2026-09-11 fix, Danny) — every other
    // big-picture "catch reveal" pickup (fishing, the cave ore, etc.) plays
    // audio.SFX.catch right before ui.showCatch; this one only showed the
    // reveal silently. Same sound now, for a consistent pickup pattern
    // throughout the game.
    audio.sfx(audio.SFX.catch);
    ui.showCatch(ITEMS.marisol_rusk_painting, 'You found a portrait, wrapped in oilcloth.');
  }

  function interact() {
    if (liveSong && !liveSong.ending) return; // listening; walk away to stop
    if (morvessaReveal) return; // the coffin cutscene owns the screen
    const npc0 = world.nearestNpcInRange();
    // An entrance (cave/door interactable) beats an NPC standing nearby when the
    // player is closer to the entrance (2026-12-19: Sir Bastian beside the keep doors).
    const ent = npc0 && world.nearestInteractableInRange();
    const npc = ent && (ent.cave || ent.caveExit)
      && Math.hypot(world.player.x - ent.x, world.player.y - ent.y) < Math.hypot(world.player.x - npc0.x, world.player.y - npc0.y)
      ? null : npc0;
    if (npc) { openNpcDialog(npc); return; }

    // Hinged iron gates (2026-12-05). A gate with a `key` is locked: its key
    // opens it (and is used up), or a lockpick if you've no key; either way it
    // then stays open for good. A keyless gate just opens and shuts.
    const gate = world.nearestDoorInRange();
    if (gate) { useGate(gate); return; }

    const chest = world.nearestChestInRange();
    if (chest) {
      // Ysra's guarded hoard (C1B, 2026-09-10) — trying it while she's alive
      // is a fight, not a lockpick check. Once she's dead, falls through to
      // the normal open below.
      if (chest.guardedBy && ysraCatchesThief()) return;
      openChest(chest);
      return;
    }

    const item = world.nearestInteractableInRange();
    if (item) {
      // The well isn't a pickup — it opens its own dialogue window (drink /
      // toss a coin), so intercept it before any reward/collect handling.
      if (item.well) { openWellDialog(); return; }
      if (item.headstone) { openHeadstone(item); return; }
      if (item.clue) { openClue(item); return; }
      if (item.sarcophagus) { openSarcophagus(item); return; }
      if (item.ghost === 'osric') { openOsricGhost(); return; }
      if (item.cornfield) { openCornfield(); return; }
      // B1E's crystals (2026-12-14): each one used cuts its line of energy to the
      // ring round the coffin; when all four are used the ring goes down for
      // good. `collected` (saved per scene) is all the state there is: world.js
      // derives the lines and the ring from it every frame.
      if (item.ringCrystal) {
        item.collected = true;
        audio.sfx(audio.SFX.magic);
        const ring = world.forcefields.find((f) => f.crystals?.includes(item.id));
        const left = ring ? ring.crystals.filter((id) => !world.interactables.find((i) => i.id === id)?.collected).length : 0;
        const words = ['', 'One crystal still burns.', 'Two crystals still burn.', 'Three crystals still burn.'];
        ui.toast(left ? `The crystal’s light gutters out, and its line of energy fades. ${words[left] || ''}` : 'The last crystal goes dark. The green barrier around the coffin flickers and dies.');
        if (!left && currentSceneId === 'B1E') startMorvessaReveal();
        requestAutosave();
        return;
      }
      // B1D's crystal (2026-12-12): switches every forcefield in the scene.
      if (item.forcefieldSwitch) {
        const on = world.toggleForcefields();
        audio.sfx(audio.SFX.magic);
        ui.toast(on ? 'The crystal flares. The green barriers hum back to life.' : 'The crystal dims. The green barriers flicker out.');
        return;
      }
      // The keep stays shut until Sir Bastian has the royal summons (2026-12-19).
      if (item.id === 'b2_keep_doors' && !keepSummonsGiven) {
        const b = world.npcs.find((n) => n.id === 'bastian_crowe');
        if (b) openNpcDialog(b); else { audio.sfx(audio.SFX.denied); ui.toast('The doors are barred.'); }
        return;
      }
      if (item.cave) { enterCave(item.cave, item.enterAt); return; }   // overworld -> cave (enterAt: a specific mouth)
      if (item.caveExit) { exitCave(item.exitTo); return; } // cave -> overworld (or a fixed exitTo)
      // Already-collected interactables with an emptyMessage (e.g. the silo
      // after its one ear of corn) stay interactive but just report empty —
      // world.js's nearestInteractableInRange only returns collected ones
      // when they carry that field.
      if (item.collected) {
        ui.toast(item.emptyMessage || 'Nothing left.');
        return;
      }
      // Lily's gull (C1B, 2026-09-10) is Ysra's to guard until she's beaten —
      // reaching for it while she's alive triggers her instead of the pickup.
      if (item.id === 'c1b_gull' && ysraCatchesThief()) return;
      // Searching the wreck (2026-07-25): a one-time multi-reward haul (gold +
      // a health potion + Marigold's portrait) rather than the single-reward
      // pattern below. Collected boats fall through to the emptyMessage above.
      if (item.boat) { searchBoat(item); return; }
      if (!item.repeatable) item.collected = true;
      if (item.reward?.gold) {
        addGold(item.reward.gold);
        ui.toast(item.message || `You found ${item.reward.gold} gold!`);
      } else if (item.reward?.item) {
        // `catch: true` (2026-08-03, e.g. the cave ore) announces the pickup with
        // the fishing CATCH reveal + sound instead of a plain toast — the item is
        // added silently since the big drop-in banner announces it.
        if (item.reward.catch) {
          addItem(item.reward.item, item.reward.qty ?? 1, true);
          audio.sfx(audio.SFX.catch);
          ui.showCatch(ITEMS[item.reward.item], item.message);
        } else {
          addItem(item.reward.item, item.reward.qty ?? 1);
          ui.toast(item.message || `You got: ${ITEMS[item.reward.item]?.name || item.reward.item}.`);
        }
      } else {
        ui.toast(item.message || 'You found something!');
      }
      return;
    }

    const note = doorNoteNear();
    if (note) { audio.sfx(audio.SFX.denied); ui.toast(note); return; }
    const homeNpc = world.homeNpcNearDoor();
    if (homeNpc) {
      // Orris's Kingsreach workshop (2026-11-05) stays shut until he has
      // actually left C2 for the city — otherwise he'd be in two places.
      if (homeNpc.id === 'orris_kingsreach' && !orrisDeparted) {
        audio.sfx(audio.SFX.denied);
        ui.toast('The workshop is shut. A note on the door reads: \u201cGone down the Windmarch road. Back when the road lets me. \u2014 O. Fenwick\u201d');
        return;
      }
      if (homeNpc.atHome) {
        audio.sfx(audio.SFX.door); // player steps inside
        world.interior = images[homeNpc.home.interior];
        openNpcDialog(homeNpc, () => {
          audio.sfx(audio.SFX.door); // ...and back out
          world.interior = null;
        });
      } else {
        // NPC away -> the door is locked. A non-vendor building can be picked
        // open if the player has lockpicks; vendor shops can't be picked.
        if (!homeNpc.vendor && inventory.some((it) => it.id === 'lockpicks')) {
          openLockpickPrompt(homeNpc);
        } else {
          audio.sfx(audio.SFX.denied);
          ui.toast('The door is locked.');
        }
      }
      return;
    }

    // Battle encounters (e.g. the kobolds in the Old Barn) trigger the same
    // way a home door does — proximity + spacebar — see world.battleNearDoor().
    // Only a victory marks it `defeated` (world.js skips defeated ones), so
    // fleeing or losing leaves the encounter fightable again.
    const trigger = world.battleNearDoor();
    if (trigger) {
      startBattle(trigger.enemies, (result) => {
        if (result === 'victory') { trigger.defeated = true; }
      }, trigger.background);
      return;
    }

    // Re-approaching an already-cleared encounter (e.g. the barn after the rat's
    // dead) — report it's empty rather than doing nothing (2026-07-28).
    const emptied = world.emptiedBattleNearDoor();
    if (emptied) { ui.toast(emptied.emptyMessage || 'There’s nothing here anymore.'); return; }

    // Near a fishing spot — cast a line (needs rod + bait).
    const spot = world.fishingSpotNearby();
    if (spot) startFishing(spot);
  }

  // Weighted catch table (2026-07-16, Danny's odds; Luck removed 2026-11-17,
  // keeping the odds a starting player had). The old boot is rolled first at
  // BOOT_CHANCE, then the Moonscale at MOON_CHANCE of what's left, then trout
  // or bluegill 5:3: boot 15%, Moonscale 17%, trout ~43%, bluegill ~26%.
  const BOOT_CHANCE = 15, MOON_CHANCE = 20; // percent
  function rollCatch(spot) {
    // A scene can carry its own catch table (2026-10-11: the sea spots in
    // C1/D1); it replaces the freshwater table entirely. Plain weighted pick.
    // A single spot can carry its own `catch` too (2026-12-21: C3's frog pond).
    const table = spot?.catch || world.scene.fishingCatch;
    if (table && table.length) {
      const total = table.reduce((s, e) => s + e.weight, 0);
      let r = Math.random() * total;
      for (const e of table) { if ((r -= e.weight) < 0) return e.id; }
      return table[table.length - 1].id;
    }
    if (Math.random() * 100 < BOOT_CHANCE) return 'old_boot';
    if (Math.random() * 100 < MOON_CHANCE) return 'rare_fish';
    return Math.random() * 80 < 50 ? 'trout' : 'bluegill';
  }

  // Cast a line: spend one bait, splash the water, wait 10s, then reveal the
  // catch (big picture + banner). `fishing` locks player input for the cast.
  let fishing = false;
  const FISH_MS = 10000;
  // The rarest catch at the current spot (2026-11-17, for Ewan's special bait): in a
  // scene with its own catch table, the entry with the lowest weight
  // base weight, else the lowest-weight entry; in fresh water, the Moonscale.
  function rarestCatch(spot) {
    const table = spot?.catch || world.scene.fishingCatch;
    if (table && table.length) {
      return table.reduce((a, e) => (e.weight < a.weight ? e : a)).id;
    }
    return 'rare_fish';
  }
  function startFishing(spot) {
    if (fishing) return;
    const hasRod = inventory.some((it) => it.id === 'fishing_rod');
    const hasBait = inventory.some((it) => it.id === 'fishing_bait');
    const hasGrub = inventory.some((it) => it.id === 'special_fishing_bait');
    if (!hasRod || (!hasBait && !hasGrub)) {
      audio.sfx(audio.SFX.denied);
      const need = (!hasRod && !hasBait && !hasGrub) ? 'a fishing rod and some bait'
                 : !hasRod ? 'a fishing rod'
                 : 'some bait';
      ui.toast(`You’ll need ${need} to fish here.`);
      return;
    }
    if (!hasGrub) { castLine(spot, 'fishing_bait'); return; }
    // Carrying special bait: ask which bait, so it's never spent by accident.
    const opts = [];
    if (hasBait) opts.push(['Use fishing bait.', 'fishing_bait']);
    opts.push(['Use the special bait.', 'special_fishing_bait']);
    opts.push(['Not now.', null]);
    const view = {
      id: 'fishing', name: 'Fishing', role: '', noPortrait: true,
      dialog: { line: 'Which bait will you put on the hook?', responses: opts.map((o) => o[0]) },
    };
    ui.openDialog(view, null, (v, index) => {
      const bait = opts[index][1];
      if (bait) setTimeout(() => castLine(spot, bait), 0);
      return false;
    });
  }
  function castLine(spot, bait) {
    if (fishing) return;
    fishing = true;
    removeItem(bait, 1, true);
    audio.sfx(audio.SFX.cast);
    world.fishing = { x: spot.x, y: spot.y };
    setTimeout(() => {
      const id = bait === 'special_fishing_bait' ? rarestCatch(spot) : rollCatch(spot);
      world.fishing = null;
      fishing = false;
      addItem(id, 1, true); // silent; the reveal + banner announce it
      audio.sfx(audio.SFX.catch);
      ui.showCatch(ITEMS[id]);
    }, FISH_MS);
  }

  // Enter and Space do the same thing everywhere (2026-12-06, Danny): every
  // branch below reads `e.key`, so Enter is passed through as ' '.
  window.addEventListener('keydown', (ev) => {
    const e = { key: ev.key === 'Enter' ? ' ' : ev.key, preventDefault: () => ev.preventDefault() };
    if (!state.started) {
      // Keyboard-only start screen (2026-07-24): arrows move the highlight,
      // Enter/Space activates it, Escape backs out of the erase confirm.
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
        e.preventDefault();
        moveStartSelection(e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1);
        return;
      }
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activateStartSelection(); return; }
      if (e.key === 'Escape' && !confirmOverlay.classList.contains('hidden')) {
        e.preventDefault();
        confirmOverlay.classList.add('hidden');
        startSel = hasSave() ? 1 : 0;
        renderStartSelection();
      }
      return;
    }
    // Game Over takes priority over everything (I/M included) — the only
    // way out is the Continue button/key (reloads the last save).
    if (ui.isGameOverOpen()) {
      if (['Enter', ' '].includes(e.key)) { e.preventDefault(); continueFromDeath(); }
      return;
    }
    // Fast travel in progress: swallow everything until the fade-in finishes.
    if (fastTraveling) { e.preventDefault(); return; }
    // Save modal open: it takes every key (arrows pick, Space/Enter confirm, Esc = No).
    if (ui.isSaveOpen()) { e.preventDefault(); ui.saveKey(e.key); return; }
    // Victory screen: Space/Enter/Escape skip the drip-feed (grant everything
    // remaining and close); otherwise it auto-awards and closes on its own.
    if (ui.isVictoryOpen()) {
      if ([' ', 'Enter', 'Escape'].includes(e.key)) { e.preventDefault(); ui.victoryKey(e.key); }
      return;
    }
    // Mid-cast: the player is committed for the 10s (movement's already locked
    // in the frame loop); swallow keys so nothing else fires.
    if (fishing) { if (KEYMAP[e.key] || [' ', 'i', 'I', 'm', 'M'].includes(e.key)) e.preventDefault(); return; }
    if (ui.isBattleOpen()) {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'Escape'].includes(e.key)) {
        e.preventDefault();
        ui.battleKey(e.key);
      }
      return;
    }
    if (ui.isDialogOpen()) {
      e.preventDefault();
      ui.dialogKey(e.key);
      return;
    }
    // I/M toggle the panels from anywhere in the world, and also switch
    // straight from one panel to the other (or close) while one is open —
    // toggleInventory/toggleMenu already handle all three cases.
    if (e.key === 'i' || e.key === 'I') { e.preventDefault(); ui.toggleInventory(); return; }
    if (e.key === 'm' || e.key === 'M') { e.preventDefault(); ui.toggleMenu(); return; }
    if (e.key === 's' || e.key === 'S') { e.preventDefault(); requestSave(); return; }
    if (ui.isAnyPanelOpen()) {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'Escape'].includes(e.key)) {
        e.preventDefault();
        ui.panelKey(e.key);
      }
      return;
    }
    if (KEYMAP[e.key]) { input[KEYMAP[e.key]] = true; e.preventDefault(); }
    if (e.key === ' ') {
      e.preventDefault();
      interact();
    }
  });

  window.addEventListener('keyup', (e) => {
    if (KEYMAP[e.key]) { input[KEYMAP[e.key]] = false; e.preventDefault(); }
  });

  // 3D character layer (prototype, 2026-12-18): only with ?3d in the URL, so
  // the normal game never loads three.js. See render3d.js. F2 = look panel,
  // F4 = switch between 3D and the 2D sprites.
  let r3d = null;
  if (new URLSearchParams(location.search).has('3d')) {
    try {
      const { Render3D } = await import('./render3d.js');
      r3d = new Render3D(document.getElementById('stage'), document.getElementById('scene-backdrop'));
      await r3d.init();
      window.r3d = r3d;
      r3d.scenes = SCENES;   // for the neighbouring areas' ground at the map's edges (2026-12-31)
    } catch (err) {
      console.error('[3d] could not start, using 2D sprites:', err);
      r3d = null;
    }
  }

  let last = performance.now();
  let lastEdgeMessage = 0;

  // Loudness 0-1 for a water ambience at distance d (world px): full within
  // ~150px, easing down to a quiet bed (15%) by ~1200px, silent if the scene
  // has none of that water.
  function ambientLevel(d) {
    if (!Number.isFinite(d)) return 0;
    const NEAR = 150, FAR = 1200, BED = 0.15;
    const t = Math.max(0, Math.min(1, (d - NEAR) / (FAR - NEAR)));
    return BED + (1 - BED) * (1 - t * t * (3 - 2 * t));
  }

  // Loudness 0-1 for the fire crackle: full within ~70px of a flame, gone by
  // ~550px. No quiet bed, unlike water: a fire is only heard nearby.
  function fireLevel(d) {
    if (!Number.isFinite(d)) return 0;
    const NEAR = 70, FAR = 550;
    const t = Math.max(0, Math.min(1, (d - NEAR) / (FAR - NEAR)));
    return 1 - t * t * (3 - 2 * t);
  }

  // ---- Musicians' songs (2026-11-17, Danny) ----
  // Pay a musician and the world stops to listen: the dialog closes, the
  // camera eases onto the musician, NPCs nearby gather in a wide circle facing
  // them, the screen darkens outside a spotlight, the area's music and ambient
  // sound fade and the song plays (once). Walking more than WALK_AWAY px from
  // where the player stood, or the song ending, fades everything back.
  const SONGS = {
    tesfaye_lark: { price: 3, src: 'assets/audio/Modal_Lute_Melody_1.mp3', toast: 'Tamlin strikes up a wedding reel.' },
    lio_shen: { price: 5, src: 'assets/audio/Modal_Lullaby.mp3', toast: 'Lucian plays an old Aldermoor lullaby.' },
    maro_tidesong: { price: 8, src: 'assets/audio/Modal_Lute_Melody.mp3', toast: 'Maro plays a verse of the Ballad of the Stolen Princess.' },
  };
  const SONG_BROKE = {
    tesfaye_lark: 'Three gold. I’m stranded, not desperate. Well. I’m a little desperate. Come back with three gold.',
    lio_shen: 'Five gold, I’m afraid. I wish I could play for nothing, but the court stopped paying me.',
    maro_tidesong: 'Eight gold for a verse, friend. Art isn’t cheap, and neither is the coast road.',
  };
  const GATHER_RANGE = 650, WALK_AWAY = 40;
  let liveSong = null; // { npc, scene, startX, startY, k, ending, crowd: [npcs] }

  function withSong(dialog, npc) {
    const song = SONGS[npc.id];
    if (!song || npc.atHome) return dialog;
    const responses = [...dialog.responses];
    const effects = responses.map((_, i) => dialog.responseEffects?.[i] ?? null);
    const at = Math.max(0, responses.length - 1);
    responses.splice(at, 0, `Pay ${song.price} gold for a song.`);
    effects.splice(at, 0, { playSong: npc.id });
    return { ...dialog, responses, responseEffects: effects };
  }

  // Terrain-only clearance (NPC bodies ignored) for picking circle spots.
  function terrainClear(x, y, r = 20) {
    if (x < r || y < r || x > world.scene.width - r || y > world.scene.height - r) return false;
    return !world.scene.obstacles.some((o) => {
      const cx = Math.max(o.x, Math.min(x, o.x + o.w)), cy = Math.max(o.y, Math.min(y, o.y + o.h));
      return (x - cx) ** 2 + (y - cy) ** 2 < r * r;
    });
  }
  function lineClear(ax, ay, bx, by) {
    const n = Math.ceil(Math.hypot(bx - ax, by - ay) / 15);
    for (let i = 1; i <= n; i++) if (!terrainClear(ax + (bx - ax) * i / n, ay + (by - ay) * i / n, 16)) return false;
    return true;
  }

  // Penned and stabled animals stay put (they have no business in a crowd).
  const ANIMAL_IDS = new Set(['gaffer', 'cinder', 'thrumhorn']);
  function isAnimal(n) { return ANIMAL_IDS.has(n.id) || !!n.call || !!HORSES[n.id]; }

  function startPerformance(id) {
    const npc = world.npcs.find((n) => n.id === id);
    const song = SONGS[id];
    if (!npc || !song) return;
    const p = world.player;
    npc.performing = true;
    npc.performFace = Math.atan2(-(p.x - npc.x), p.y - npc.y);
    // Spots on two rings round the musician, clear of walls, reachable in a
    // straight line from the musician, and not on top of the player.
    let slots = [];
    for (const r of [200, 260]) {
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * Math.PI * 2 + (r === 260 ? Math.PI / 18 : 0);
        const x = npc.x + Math.cos(a) * r, y = npc.y + Math.sin(a) * r;
        if (Math.hypot(x - p.x, y - p.y) < 80) continue;
        if (terrainClear(x, y, 22) && lineClear(npc.x, npc.y, x, y)) slots.push({ x, y });
      }
    }
    const crowd = world.npcs
      .filter((n) => n !== npc && !n.atHome && !n.hidden && !n.defeated && !n.creature && !n.isPlace && !n.fading && !isAnimal(n))
      .filter((n) => Math.hypot(n.x - npc.x, n.y - npc.y) < GATHER_RANGE)
      .sort((a, b) => Math.hypot(a.x - npc.x, a.y - npc.y) - Math.hypot(b.x - npc.x, b.y - npc.y));
    for (const n of crowd) {
      if (!n.speed || !(n.routine || n.patrol)) { n.gather = { x: n.x, y: n.y, fx: npc.x, fy: npc.y, done: true }; continue; }
      let best = null, bd = Infinity;
      for (const s of slots) { const d = Math.hypot(s.x - n.x, s.y - n.y); if (d < bd) { bd = d; best = s; } }
      if (!best) { n.gather = { x: n.x, y: n.y, fx: npc.x, fy: npc.y, done: true }; continue; }
      slots = slots.filter((s) => Math.hypot(s.x - best.x, s.y - best.y) >= 60);
      n.gather = { x: best.x, y: best.y, fx: npc.x, fy: npc.y, done: false, t: 0 };
    }
    liveSong = { npc, crowd, scene: currentSceneId, startX: p.x, startY: p.y, k: 0, ending: false };
    world.cameraFocus = { x: npc.x, y: npc.y, k: 0 };
    world.spotlight = { x: npc.x, y: npc.y - 10, alpha: 0 };
    ui.toast(song.toast);
    audio.playSong(song.src, 900, () => endPerformance());
  }
  function releaseCrowd(pf) {
    pf.npc.performing = false; pf.npc.performFace = null;
    for (const n of pf.crowd) { n.gather = null; n.stuckTimer = 0; }
  }
  // Start fading back to normal (walked away, or the song finished).
  function endPerformance() {
    const pf = liveSong;
    if (!pf || pf.ending) return;
    pf.ending = true;
    releaseCrowd(pf);
    if (pf.scene === currentSceneId) audio.play(sceneMusicTrack(currentSceneId), 1200);
  }
  // Drop everything at once (scene change, battle).
  function stopPerformanceNow() {
    const pf = liveSong;
    if (!pf) return;
    releaseCrowd(pf);
    const w = worlds[pf.scene];
    if (w) { w.cameraFocus = null; w.spotlight = null; }
    liveSong = null;
  }
  // ---- Queen Morvessa's reveal (B1E, 2026-12-14) ----
  // The fourth crystal brings the ring down. A second's pause, the camera pans
  // to the coffin under a spotlight (the bards' effect), the lid slides off to
  // the left with her cackle while green gas seeps out, the camera pans back,
  // and only then does Morvessa appear, circling the coffin. Time-driven like
  // the ferry (no waiting on an NPC to arrive). The player is locked (the world
  // keeps ticking so the gas moves); creatures are held off for the duration.
  // State afterwards is derived from the crystals (applyMorvessaState), so a
  // save needs nothing new.
  const COFFIN_AT = { x: 1501, y: 1932 };
  const LID_SLIDE = 175;            // px the lid moves left
  const REVEAL = { pause: 1.0, panIn: 1.4, hold1: 0.4, slide: 4.2, hold2: 1.0, panOut: 1.4 };
  let morvessaReveal = null; // { t }
  function revealLidOpen(w, k) {
    const lid = w.props.find((p) => p.id === 'b1e_coffin_lid');
    if (!lid) return;
    lid.x = COFFIN_AT.x - LID_SLIDE * k;
    lid.rotation = -7 * k;
  }
  function revealGas(w, alphaK) {
    for (const s of w.smokes) {
      if (s.id !== 'b1e_coffin_gas') continue;
      if (s._base == null) s._base = s.maxAlpha;
      s.hidden = alphaK <= 0;
      s.maxAlpha = s._base * Math.max(0, Math.min(1, alphaK));
    }
  }
  function ringDown(w) {
    const ring = w.forcefields.find((f) => f.crystals);
    return !!ring && w.ringCrystalsDone(ring);
  }
  // On every B1E entry (and when the cutscene ends): lid, gas and Morvessa as
  // the crystals say. Before the ring falls she isn't there at all.
  function applyMorvessaState(w) {
    const open = ringDown(w);
    revealLidOpen(w, open ? 1 : 0);
    revealGas(w, open ? 1 : 0);
    const m = w.npcs.find((n) => n.id === 'queen_morvessa');
    if (m) { m.hidden = !open; m.proximityTalk = open; }
  }
  function startMorvessaReveal() {
    if (morvessaReveal) return;
    morvessaReveal = { t: 0, cackled: false };
    for (const k of Object.keys(input)) input[k] = false;
  }
  function updateMorvessaReveal(dt) {
    const r = morvessaReveal;
    if (!r) return;
    if (currentSceneId !== 'B1E') { morvessaReveal = null; return; }
    r.t += dt;
    const ease = (u) => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };
    const R = REVEAL, t1 = R.pause, t2 = t1 + R.panIn, t3 = t2 + R.hold1, t4 = t3 + R.slide, t5 = t4 + R.hold2, t6 = t5 + R.panOut;
    for (const n of world.npcs) if (n.creature) n.pause = Math.max(n.pause || 0, 0.25); // nothing attacks during it
    let k = 0;
    if (r.t < t1) k = 0;
    else if (r.t < t2) k = ease((r.t - t1) / R.panIn);
    else if (r.t < t5) k = 1;
    else k = 1 - ease((r.t - t5) / R.panOut);
    if (k > 0) {
      world.cameraFocus = { x: COFFIN_AT.x, y: COFFIN_AT.y, k };
      world.spotlight = { x: COFFIN_AT.x, y: COFFIN_AT.y, alpha: k };
    } else if (r.t >= t2) { world.cameraFocus = null; world.spotlight = null; }
    if (r.t >= t3) {
      if (!r.cackled) { r.cackled = true; audio.sfx(audio.SFX.cackle); }
      const u = ease((r.t - t3) / R.slide);
      revealLidOpen(world, u);
      revealGas(world, Math.min(1, (r.t - t3) / 1.2));
    }
    if (r.t >= t6) {
      world.cameraFocus = null; world.spotlight = null;
      applyMorvessaState(world); // she's there now, circling the coffin
      for (const n of world.npcs) if (n.creature) n.pause = Math.max(n.pause || 0, 2); // a moment's grace before anything nearby charges
      morvessaReveal = null;
    }
  }
  function updatePerformance(dt) {
    const pf = liveSong;
    if (!pf) return;
    if (pf.scene !== currentSceneId) { stopPerformanceNow(); return; }
    if (!pf.ending && Math.hypot(world.player.x - pf.startX, world.player.y - pf.startY) > WALK_AWAY) endPerformance();
    const target = pf.ending ? 0 : 1;
    pf.k += (target - pf.k) * Math.min(1, dt * (pf.ending ? 3 : 4));
    if (pf.ending && pf.k < 0.01) { world.cameraFocus = null; world.spotlight = null; liveSong = null; return; }
    const e = pf.k * pf.k * (3 - 2 * pf.k);
    world.cameraFocus.k = e;
    world.spotlight.alpha = e;
  }

  // Animal calls (2026-11-11, Danny): an npc with `call: { every: [lo, hi],
  // range }` plays its DIALOGUE_SFX every lo-hi seconds while the player is
  // within `range`. Loudest (half the dialogue volume, which plays at 1.0)
  // within ~150px, fading to nothing at `range`. Paused while any modal is
  // open, so it never talks over a dialog or a battle. First used by B3's
  // chickens.
  function animalCalls(dt) {
    for (const npc of world.npcs) {
      if (!npc.call || npc.atHome || npc.defeated || npc.hidden) continue;
      const src = audio.DIALOGUE_SFX[npc.id];
      if (!src) continue;
      const [lo, hi] = npc.call.every || [10, 20];
      if (npc._callT == null) npc._callT = lo * 0.3 + Math.random() * hi; // stagger the first call
      npc._callT -= dt;
      if (npc._callT > 0) continue;
      npc._callT = lo + Math.random() * (hi - lo);
      const range = npc.call.range || 1000, NEAR = 150;
      const d = Math.hypot(npc.x - world.player.x, npc.y - world.player.y);
      if (d >= range) continue;
      const t = Math.max(0, Math.min(1, (d - NEAR) / (range - NEAR)));
      const w = 0.5 * (1 - t * t * (3 - 2 * t));
      if (w > 0.02) audio.sfx(src, w);
    }
  }

  // ---- The demon-royal weapons' curse (2026-12-02, Danny) ----
  // While Vargoth's sword, Sythra's spear or Kazharoth's scythe is equipped,
  // the screen edge pulses red (#curse-vignette) and the player loses 1 HP
  // every BLOOD_DRAIN_SECONDS until dead. The clock runs in the overworld and
  // in battle, and pauses for menus, dialogs, the save box and the victory /
  // death screens (so the player can always unequip it in time).
  const BLOOD_DRAIN_SECONDS = 5;
  let bloodDrainClock = 0;
  const curseEl = document.getElementById('curse-vignette');
  function updateBloodDrain(dt) {
    const cursed = state.started && Object.values(equipment).some((id) => id && ITEMS[id]?.bloodDrain);
    if (curseEl) curseEl.classList.toggle('active', cursed && !deathFading && !ui.isGameOverOpen());
    if (!cursed) { bloodDrainClock = 0; return; }
    const paused = deathFading || fastTraveling || stats.health <= 0 || ui.isSaveOpen() || ui.isDialogOpen()
      || ui.isAnyPanelOpen() || ui.isVictoryOpen() || ui.isGameOverOpen();
    if (paused) return;
    bloodDrainClock += dt;
    if (bloodDrainClock < BLOOD_DRAIN_SECONDS) return;
    bloodDrainClock -= BLOOD_DRAIN_SECONDS;
    damagePlayer(1); // out of battle, deathHook takes over at 0
    if (battleState.active && stats.health <= 0) checkBattleEnd();
  }

  // The loop always schedules its next frame, even if this one throws
  // (2026-12-10): a single drawing error (the torch flame's missing glow field)
  // used to kill the loop and freeze the whole game. Now it costs one frame and
  // a console error (logged once per distinct message).
  const frameErrorsSeen = new Set();
  function frame(now) {
    try {
      frameBody(now);
    } catch (err) {
      const key = String(err && err.message);
      if (!frameErrorsSeen.has(key)) { frameErrorsSeen.add(key); console.error('Frame error:', err); }
    }
    requestAnimationFrame(frame);
  }

  function frameBody(now) {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;

    // A modal (dialog/panel/battle/victory/game-over/pre-start) fully pauses the
    // world; fishing only locks the PLAYER — NPCs keep wandering during a cast
    // (2026-07-23). `locked` gates the player, `worldFrozen` gates the world.
    const modalLock = ui.isSaveOpen() || ui.isDialogOpen() || ui.isAnyPanelOpen() || ui.isBattleOpen() || ui.isVictoryOpen() || ui.isGameOverOpen() || deathFading || fastTraveling || !state.started;
    // The C3 ferry locks the PLAYER only, like fishing — the cutscene drives
    // the player, the Lakewarden and the raft itself, so input has to be off
    // but the world must keep ticking (the camera follows the raft across).
    const ridingFerry = !!ferry && !ferry.empty; // an empty crossing (he's fetching you) doesn't lock
    const locked = modalLock || fishing || ridingFerry || !!morvessaReveal;
    // Camp membrane state (no-op in scenes without a camp): sealed until the
    // player has passage (paid this visit OR did the Chief's favor) — and never
    // sealed once the camp's hostile, since then the guards attack rather than
    // wall you off. campEntered flips the seal from keep-out to keep-in.
    world.campSealed = !(campTollPaid || campQuestDone || campHostile);
    world.campEntered = campEntered;
    world.campHostile = campHostile;
    world.playerSpeedMult = moveMultForSpeed(effectiveSpeed());
    // Cave darkness (2026-07-26): a `dark` scene is pitch-dark UNLESS the player
    // has a torch equipped (`equipment.item === 'torch'`). Torch → lift the
    // darkening + draw a warm glow under the player (world.playerGlow, on the
    // world canvas). No torch → the #cave-dark overlay (above the vignette,
    // below labels/UI, so UI+labels stay bright) darkens the whole world.
    const darkScene = state.started && !!world.scene.dark;
    const hasTorch = equipment.offhand === 'torch'; // torch is an off-hand weapon (2026-07-26)
    if (caveDarkEl) caveDarkEl.classList.toggle('active', darkScene && !hasTorch);
    world.playerGlow = darkScene && hasTorch;
    // A lit torch flickers beside the player's icon whenever it's equipped —
    // anywhere, not just dark caves (2026-07-31, Danny). world.js draws it.
    world.playerTorch = state.started && hasTorch;
    // Hide proximity labels while any modal (dialog/panel/battle/…) is open so
    // they don't render over the overlay (2026-07-28, the "Old Barn" label bug).
    world.suppressLabels = modalLock || ridingFerry || !!liveSong || !!morvessaReveal; // no name labels over the crossing, a song or a cutscene
    world.update(dt, input, locked, modalLock);
    if (!modalLock) updateGhostWalks(dt); // Maelis's ghost walking off in B1B
    // Runs AFTER world.update, which zeroes player.moving/walkTimer every frame
    // while input is locked — the cutscene sets both itself so the walk-flip
    // still plays while the player steps on and off the raft. One frame of
    // camera lag against the new position is imperceptible at 60fps.
    if (!modalLock) maybeCallFerry();
    if (!modalLock && !liveSong) animalCalls(dt);
    updatePerformance(dt);
    if (!modalLock) updateMorvessaReveal(dt);
    if (orrisLeaving && !ui.isDialogOpen()) { orrisLeaving = false; hideOrris(); requestAutosave(); }
    updateBloodDrain(dt);
    if (!(ferry?.empty && modalLock)) updateFerry(dt); // a fetch pauses with the world; a ride never has a modal open
    if (r3d) {
      // what the player wears and holds, drawn on his figure; setGear does
      // nothing unless it changed (2026-12-31). An enchanted weapon looks
      // like the plain one it was made from.
      // Off hand before main hand. While he fishes his main hand holds the
      // rod (render3d draws it), so the weapon isn't shown.
      {
        const held = (k) => (k === 'mainhand' && fishing ? null : equipment[k]);
        const ids = ['clothing', 'feet', 'hands', 'head', 'offhand', 'mainhand'].map(held).filter(Boolean);
        const glow = {};
        for (const id of ids) if (ITEMS[id]?.glow) glow[ITEMS[id].baseId || id] = ITEMS[id].glow;
        r3d.setGear('player', ids.map((id) => ITEMS[id]?.baseId || id), { glow });
      }
      r3d.frame(world, modalLock ? 0 : dt, state.started);
    }
    world.render();

    audio.setWalking((!locked && world.player.moving) || !!ferry?.walking);
    // River / ocean ambience (2026-11-04): louder near the water, a quiet bed
    // anywhere else in a scene that has it. Fades out for battles, the death
    // screen and the start screen.
    {
      const silent = !state.started || ui.isBattleOpen() || ui.isVictoryOpen() || ui.isGameOverOpen() || deathFading;
      const wd = world.waterDistances(world.player.x, world.player.y);
      const fd = world.fireDistance(world.player.x, world.player.y);
      const hush = liveSong ? 1 - liveSong.k : 1; // a song quiets the area
      audio.setAmbient(silent ? {} : { river: ambientLevel(wd.river) * hush, sea: ambientLevel(wd.sea) * hush, fire: fireLevel(fd) * hush }, dt);
    }

    // Scene exits: crossing an edge with a matching exit either walks the
    // player straight into the adjacent scene (registered in SCENES) or,
    // for scenes that don't exist yet, shows a throttled placeholder toast.
    if (world.pendingExit) {
      const exit = world.pendingExit;
      world.pendingExit = null;
      if (SCENES[exit.to] && !LOCKED_SCENES.has(exit.to)) {
        switchScene(exit);
      } else if (now - lastEdgeMessage > 3000) {
        ui.toast('The path continues on, but that part of the world isn’t ready yet.');
        lastEdgeMessage = now;
      }
    }

    // Camp membrane confrontations: pushing the sealed boundary from outside
    // opens the "see the chief" gate dialog; from inside (already entered) the
    // turn-back. A sprung Rootweaver ambush starts its fight. (world.js sets
    // these once per contact/approach.)
    if (world.pendingGate) {
      const gid = world.pendingGate;
      world.pendingGate = null;
      openGateConfrontation(gid);
    } else if (world.pendingLeave) {
      world.pendingLeave = null;
      openLeaveConfrontation();
    }
    // Hostile-camp aggro: a Bramblekin got within striking range and lunges —
    // start a one-on-one fight with it (it's the live world npc, so marking it
    // defeated on victory sticks).
    if (world.pendingAggro) {
      const foe = world.pendingAggro;
      world.pendingAggro = null;
      // A roaming creature (cragclaw) carries its own enemyId; a hostile-camp
      // Bramblekin falls back to its guard/Chief id.
      const enemyId = foe.enemyId || (foe.id === 'bramblekin_chief' ? 'bramblekin_chief' : 'bramblekin');
      // A `pack` creature (C4's clearing bramblekin) drags its WHOLE pack into
      // one fight: striking any one of them starts a battle with every alive
      // pack member, and winning removes them all (2026-08-02). A lone creature
      // just fights solo.
      const foes = foe.pack ? world.npcs.filter((n) => n.pack === foe.pack && !n.defeated) : [foe];
      const enemyIds = foes.map((m) => m.enemyId || enemyId);
      // C4's clearing bramblekin pack fights out in the woods, not the camp —
      // force the forest backdrop rather than the bramblekin enemy's default
      // camp one. Any OTHER pack (e.g. C1's ship miremen) falls through to
      // undefined, so startBattle's normal priority chain picks up that
      // enemy's own catalog background instead (miremen -> beach_background).
      // A creature can name its own backdrop (2026-10-10: C1's deck miremen
      // fight on boat_background.jpg); otherwise the pack/scene/enemy chain.
      const bg = foe.battleBackground || (foe.pack === 'clearing_bramblekin' ? 'assets/images/forest_background.jpg' : undefined);
      startBattle(enemyIds, (result) => {
        if (result === 'victory') { foes.forEach((m) => { m.defeated = true; }); }
        // Fleeing a charging creature/guard: it stands down for 2s (world.js's
        // updateNpcs skips the whole aggro/chase branch while `pause` > 0) so
        // the player gets a head start to run before it can re-charge
        // (2026-07-31, Danny). Also drop its chase state so it re-evaluates fresh.
        else if (result === 'fled') { foes.forEach((m) => { m.pause = 2; m._chasing = false; m._strikeCd = 0; }); }
      }, bg);
      // First time a creature charges you OUTSIDE a cave, teach the escape
      // route: Flee, then get away from where it lurks and it gives up
      // (2026-07-26). Overrides startBattle's default opener; one-time so it
      // doesn't nag. Suppressed inside caves — no tutorial-type language down
      // there (2026-07-31, Danny), so a cave creature fight reads clean.
      if (foe.creature && !creatureFleeHintShown && world.scene.music !== 'cave') {
        creatureFleeHintShown = true;
        ui.setBattleMessage('It’s on you! If you’re outmatched, choose Flee — then get well away from its lair and it’ll give up the chase.');
      }
    }
    if (world.pendingAmbush) {
      const a = world.pendingAmbush;
      world.pendingAmbush = null;
      startAmbush(a);
    }
    // A wandering `proximityTalk` NPC (Edras the hermit) buttonholes the player
    // on approach — open their dialog (routed to the right builder in openNpcDialog).
    if (world.pendingApproach) {
      const npc = world.pendingApproach;
      world.pendingApproach = null;
      openNpcDialog(npc);
    }
    // A `chaseTalk` NPC (Lily Farrow, until her lost-gull quest resolves)
    // caught up to the player — open dialogue the same way any other NPC's
    // does (world.js's updateNpcs sets this on contact, same shape as
    // pendingApproach above).
    if (world.pendingChaseTalk) {
      const npc = world.pendingChaseTalk;
      world.pendingChaseTalk = null;
      openNpcDialog(npc);
    }
  }
  requestAnimationFrame(frame);
}

boot().catch((err) => {
  document.body.innerHTML = `<p style="color:#fff;font:20px sans-serif;padding:40px">${err.message}</p>`;
});
