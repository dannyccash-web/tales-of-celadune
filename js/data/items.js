// Item catalog — definitions for everything that can live in the Items tab
// (consumables, potions, resources, quest items...). This is the game-wide
// catalog (unlike js/data/<scene>.js, which is scene-specific); inventory
// *state* (what the player actually has) lives in js/main.js and references
// entries here by id.
//
// Battle-related fields (2026-07-08):
// - slot: which equip slot this item goes in, or omitted/null if it can't be
//   equipped at all. One of 'head' | 'clothing' | 'feet' | 'hands' (Equipment
//   tab) or 'mainhand' | 'offhand' (Weapons tab). Equipping is handled in
//   main.js (equipItem/unequipItem) — only one item per slot at a time.
// - damage: a mainhand weapon's damage-per-hit. A flat number (dagger: 2) or
//   a {min,max} range for weapons with variance (none yet). Unarmed (no
//   mainhand equipped) does 1 damage — see main.js's weaponDamage().
// - attackBonus / defenseBonus: flat modifiers added to the player's base
//   Attack/Defense stat while equipped (see main.js's effectiveAttack()/
//   effectiveDefense()). Omitted = +0. No items grant these yet.
// - heal: HP restored when Used (health_potion only so far).
// - fullHeal: true restores health to max when Used (Perrin's Seafood Stew,
//   Harlan's Hearty Gruel). `eatLine` is what the Use message opens with.
// - gruel: true can go in Harlan's pot (quest harlan_gruel).
// - price: the shop BUY cost in gold (2026-07-12). Vendors sell for this;
//   they buy back from the player at half (sellValue() = floor(price/2), in
//   main.js). Quest items have no price and can't be sold. Items without a
//   price can't be bought or sold anywhere.
// - magicCost (2026-09-10, Ysra's Staff): magic points spent from the player's
//   pool per attack with this weapon. main.js's showPlayerActions grays the
//   slot out (like an empty Use) whenever stats.magic is below this. Owning
//   the first item with a magicCost reveals the HUD's magic bar for good (see
//   main.js's addItem/magicRevealed) — it starts hidden, since no magic-cost
//   item exists until Ysra's Staff drops.
// - cursed (2026-09-10, Ysra's Staff): NOT surfaced anywhere in the UI — the
//   item's own description reads like an ordinary (if unusually strong) off-
//   hand weapon. Mechanically, though, every attack with it backfires: see
//   main.js's playerAttack, which skips the normal hit roll entirely and
//   costs the player 1 HP instead of damaging the enemy. Intentionally never
//   disclosed in-game.
// - bloodDrain (2026-12-02, the three demon-royal weapons): while equipped the
//   screen edge pulses red and the player loses 1 HP every 5 seconds until
//   dead (main.js frame loop, BLOOD_DRAIN_SECONDS). Also on Morvessa's Diadem
//   and (2027-01-01) the Crown of Kazharoth. wornLine = the toast shown on
//   putting one on, if the stock head/hand line doesn't fit.
// - strikes (2026-12-02, Sword of Swiftness): attacks this many times per turn
//   (main.js playerAttack). Not enchantable (not on the allow-list).
// - ignite { chance, damage } (2026-12-02, the Infernal Glaive): chance on a hit
//   to set ANY foe alight, fire creatures included; burns `damage` a turn.
//
// Inventory categories (2026-07-09, per Danny's spec): every item belongs to
// exactly one of four top-level categories — Equipment, Weapons, Magic, or
// Items — and only ever appears in that one category's tab in the Inventory
// panel (an equippable item like the dagger does NOT also show up in Items).
// Equipment/Weapons/Magic each have subcategories (their `slot` values) that
// further classify what goes in them. categoryFor() derives the category
// straight from `slot` rather than storing it redundantly on each item, so
// there's one source of truth — if a future item's slot isn't in SLOT_CATEGORY
// below (e.g. a real magic-item slot, once those exist), add it there.
const SLOT_CATEGORY = {
  head: 'equipment', clothing: 'equipment', feet: 'equipment', hands: 'equipment',
  mainhand: 'weapons', offhand: 'weapons',
  // 'item' (2026-07-10): the battle Use slot — an Items-category consumable
  // (e.g. the Health Potion) equipped from the Items tab shows up in the
  // battle UI's Use diamond and is consumed from there (one use = one turn).
  item: 'items',
};

export function categoryFor(item) {
  if (!item.slot) return 'items';
  return SLOT_CATEGORY[item.slot] || 'magic';
}

export const SLOT_LABEL = {
  head: 'Head', clothing: 'Clothing', feet: 'Feet', hands: 'Hands',
  mainhand: 'Main Hand', offhand: 'Off Hand', spell: 'Spell', item: 'Battle Item',
};

// ---- ENCHANTING (Orris Fenwick, C2, 2026-09-18) ----------------------------
// Orris upgrades a plain weapon using a reagent the player is carrying. Rather
// than mutating the item in place (the catalog is keyed by id and the save
// stores ids, so a mutated entry would not survive a reload), every
// combination exists as its own catalog entry, GENERATED at module load from
// the table below. That means an enchanted weapon is just another item id —
// inventory, equipment, the save and the Stats panel all handle it for free.
//
// A weapon is enchantable only if it has NOTHING going on but damage — Danny's
// rule, and the reason Mara's Cutlass is excluded (its bonusDamageVs). That is
// enforced with an ALLOW-list of harmless keys rather than a deny-list of
// gimmick ones, so a future weapon with some new trick is excluded
// automatically instead of silently slipping through.
const PLAIN_WEAPON_KEYS = new Set([
  'id', 'name', 'image', 'description', 'slot', 'damage', 'price', 'questItem',
  'enchant', 'glow', 'baseId', 'reagentId',
]);
export function isEnchantable(item) {
  return !!item
    && item.slot === 'mainhand'
    && item.damage != null
    && !item.enchant                                   // one enchantment per weapon
    && Object.keys(item).every((k) => PLAIN_WEAPON_KEYS.has(k));
}

// Each enchantment: the reagent that buys it, the word that goes in front of
// the weapon's name, the proc chance, and the colour the item image glows.
// `kind` is what main.js's playerAttack switches on when a hit lands.
// Trimmed 2026-09-19 to the two Danny re-specified. Metallic Ore (which was
// "Honed", +2 damage) and Lily's Mysterious Rock (which was "Echoing") are no
// longer enchantments: the ore belongs to Sorcha's longsword quest and nothing
// else, and the rock is now a LEAD rather than a reagent — Orris marvels at it,
// admits he can't read it, and points the player at Kingsreach. That drops the
// generated variants from 12 to 6.
// `need` = how many of the reagent Orris uses, `price` = his fee in gold (both
// scale 1/2/3, 2026-12-02, Danny). His first enchantment is free (main.js).
export const ENCHANTS = {
  rootweaver_heart: {
    id: 'ensnare', kind: 'ensnare', reagentId: 'rootweaver_heart', need: 1, price: 30,
    prefix: 'Ensnaring', chance: 0.50, glow: '#d08b2c',
    blurb: 'Roots answer the blade: a 50% chance on any hit to bind a foe fast, costing it its next turn.',
    procMessage: (t) => `Roots burst from the earth and bind the ${t} fast!`,
  },
  spider_fang: {
    id: 'venomous', kind: 'poison', reagentId: 'spider_fang', need: 2, price: 60, poison: 1,
    prefix: 'Venomous', chance: 0.50, glow: '#5fd35f',
    blurb: 'Fang-bitten steel: a 50% chance on any hit to envenom a living foe, festering for 1 damage at the start of each of its turns.',
    procMessage: (t) => `The venom takes — the ${t} is envenomed!`,
  },
  // Embercore (2026-11-23, Danny): a 50% drop from Slagkin Stalkers and Brutes (was 25% until 2026-12-03).
  // Burning ticks at the start of each player turn (main.js tickBurns) until the
  // foe dies; fire creatures (`fire: true`) can't be set alight, and wood
  // (`wood: true`) burns hotter (2 a tick).
  embercore: {
    id: 'blazing', kind: 'burn', reagentId: 'embercore', need: 3, price: 90, burn: 1,
    prefix: 'Blazing', chance: 0.50, glow: '#ff7a2a',
    blurb: 'Embercore-forged steel: a 50% chance on any hit to set a foe alight, burning for 1 damage (2 against wood) at the start of each of your turns until it dies. Fire creatures won’t burn.',
    procMessage: (t) => `Flames catch — the ${t} is set alight!`,
  },
  // Graveheart (2026-12-07, Danny): a 50% drop from Kindled Husks and Ossuary
  // Amalgams (same as the Slagkin's embercore). Gravebound weapons don't roll a
  // proc on a hit: whenever a foe dies in battle while one is in either hand,
  // the player recovers 1-3 health (main.js handleEnemyDeaths). The most
  // expensive binding: five gravehearts and 120 gold.
  graveheart: {
    id: 'gravebound', kind: 'reap', reagentId: 'graveheart', need: 5, price: 120,
    heal: { min: 1, max: 3 },
    prefix: 'Gravebound', chance: 1, glow: '#a35cff',
    blurb: 'Graveheart-bound steel: whenever a foe dies while you hold it, you recover 1-3 health.',
    procMessage: () => '',
  },
};

// Everything an item does, as short lines for the Inventory (2026-12-16).
// `good` marks bonuses (green), `bad` drawbacks (red). Ysra's Staff's hidden
// `cursed` flag is NOT listed, same as everywhere else: it must never be
// disclosed in-game.
export function effectLinesFor(item) {
  const out = [];
  const add = (text, more) => out.push({ text, good: text.startsWith('+'), ...more });
  const range = (d) => (typeof d === 'object' ? `${d.min}–${d.max}` : `${d}`);
  const pct = (n) => `${Math.round(n * 100)}%`;
  if (item.damage != null) add(`${range(item.damage)} damage`);
  if (item.spellDamage) add(`${range(item.spellDamage)} damage`);
  if (item.useDamage) add(`${range(item.useDamage)} damage`);
  if (item.attackBonus) add(`+${item.attackBonus} Attack`);
  if (item.defenseBonus) add(`+${item.defenseBonus} Defense`);
  if (item.speedBonus) add(`+${item.speedBonus} Speed`);
  if (item.fireReduction) add(`${item.fireReduction} less fire damage`, { good: true });
  if (item.strikes > 1) add(`Strikes ${item.strikes === 2 ? 'twice' : `${item.strikes} times`}`);
  if (item.bonusDamageVs) add(`+${item.bonusDamageVs.amount} vs ${item.bonusDamageVs.label}`);
  if (item.ignite) add(`${pct(item.ignite.chance)} chance to ignite`);
  const e = item.enchant;
  if (e?.kind === 'ensnare') add(`${pct(e.chance)} chance to snare`);
  if (e?.kind === 'poison') add(`${pct(e.chance)} chance to poison`);
  if (e?.kind === 'burn') add(`${pct(e.chance)} chance to burn`);
  if (e?.kind === 'reap') add(`${range(e.heal)} health per kill`);
  if (item.burn) add('Burns wooden foes');
  if (item.id === 'torch') add('Lights dark places');
  if (item.poison) add('Poisons a foe');
  if (item.spellEffect === 'ward') add('Turns hits back on foes');
  if (item.spellEffect === 'surge') add('Strikes every foe');
  if (item.heal) add(`+${item.heal} health`);
  if (item.restoreMagic) add(`+${item.restoreMagic} magic`);
  if (item.vitality) add(`+${item.vitality} max health`);
  if (item.arcana) add(`+${item.arcana} max magic`);
  if (item.fullHeal || item.vitality) add('Restores all health');
  if (item.arcana) add('Restores all magic');
  if (item.magicCost) add(`Costs ${item.magicCost} magic`);
  if (item.bloodDrain) add('Drains 1 health every 5s', { bad: true });
  return out;
}

const ITEMS = {
  vegetable_crate: {
    id: 'vegetable_crate',
    name: 'Crate of Vegetables',
    image: 'assets/images/Vegetable_Crate.png',
    description: 'A crate of fresh vegetables from Mirelle’s farm, bound for a tavern.',
    questItem: true,
  },
  // The Maiden's Grace's lockbox (C1D, 2026-09-13) — found beside the
  // treasure chest in the ship's bottom hold, for the Roderick/Wynne
  // "c1_lockbox" quest (main.js's buildRoderickDialog/buildWynneDialog).
  // questItem: true already blocks Remove (js/ui.js) and vendor sale
  // (main.js's sell-list filter) — exactly Danny's "can't be dropped or
  // traded" — no new restriction code needed.
  lockbox: {
    id: 'lockbox',
    name: 'Sealed Lockbox',
    image: 'assets/images/enchanted_lockbox.png',
    description: 'A small iron lockbox, sealed by an enchantment older than the ship it was found on. Whatever’s inside, it isn’t opening for anyone but a warded counting house.',
    questItem: true,
  },
  dagger: {
    id: 'dagger',
    name: 'Dagger',
    image: 'assets/images/dagger.png',
    description: 'A worn but serviceable blade, etched with faint runes.',
    questItem: false,
    slot: 'mainhand',
    damage: { min: 1, max: 3 }, // 2 -> 1-3 (2026-12-02: dagger 1-3 / short 3-5 / long 5-7 / broad 7-9)
    price: 12,
  },
  corn: {
    id: 'corn',
    name: 'Corn',
    image: 'assets/images/Corn.png',
    description: 'A plump ear of corn. Restores a little health, though something out on the grassland, large and humming, would trade its soul for it.',
    questItem: false,
    slot: 'item',
    heal: 1, // edible like the other food (2026-12-17, Danny)
    gruel: true,
    price: 2,
  },
  // Wheat (2026-11-24, Danny): the farm silo's one bundle (replaced the ear of
  // corn). Pewter, the old mare at West Kingsreach's stables, eats nothing else.
  wheat: {
    id: 'wheat',
    name: 'Wheat',
    image: 'assets/images/wheat.png',
    description: 'A bundle of golden wheat from the silo on Mirelle’s farm, still smelling of summer.',
    questItem: false,
    gruel: true,
    price: 2,
  },
  // Osric Graymantle's locket (2026-11-24): pressed on the player by his ghost
  // in Millmere's graveyard for "her" (quest osric_locket, unfinished on purpose).
  osric_locket: {
    id: 'osric_locket',
    name: 'Silver Locket',
    image: 'assets/images/locket.png',
    description: 'A tarnished silver locket, cold no matter how long you hold it. The clasp won’t open. Osric wants “her” to have it.',
    questItem: true,
  },
  health_potion: {
    id: 'health_potion',
    name: 'Health Potion',
    image: 'assets/images/Health_Potion.png',
    description: 'A small vial of restorative brew. Restores health when used.',
    questItem: false,
    slot: 'item', // equips to the battle Use slot; stays in the Items tab (see SLOT_CATEGORY)
    heal: 5,
    price: 8,
  },
  // Consumables (2026-07-16). `restoreMagic` and `vitality` mirror `heal` as
  // Use effects (see main.js's useConsumable): restoreMagic tops up the magic
  // pool (no magic system yet, but the stat exists), vitality permanently
  // raises maximum health by its amount.
  magic_potion: {
    id: 'magic_potion',
    name: 'Magic Potion',
    image: 'assets/images/Magic_Potion.png',
    description: 'A shimmering azure draught that restores magical energy.',
    questItem: false,
    slot: 'item',
    restoreMagic: 5,
    price: 10,
  },
  // Perrin's Seafood Stew (2026-10-11) — Perrin Alders's reward for the
  // perrin_feast quest, alongside a Vitality Potion. `fullHeal` restores
  // health to max (handled in main.js's usePotion). Priced so it's worth
  // something to a player who'd rather sell it (sells for 20).
  seafood_stew: {
    id: 'seafood_stew',
    name: 'Perrin’s Seafood Stew',
    image: 'assets/images/seafood_stew.png',
    description: 'A sealed crock of Perrin’s famous stew. It smells absolutely awful, but one bowl restores you to full health.',
    questItem: false,
    slot: 'item',
    fullHeal: true,
    eatLine: 'You hold your nose and eat Perrin’s Seafood Stew.',
    price: 40,
  },
  // Harlan Brewick's famous hearty gruel (2026-12-17, Danny): three bowls go on
  // sale at the Gilded Tankard once he's been brought three ingredients (quest
  // harlan_gruel). Same full heal as the stew; under the vitality potion's 40,
  // which heals fully AND raises the maximum.
  hearty_gruel: {
    id: 'hearty_gruel',
    name: 'Hearty Gruel',
    image: 'assets/images/hearty_gruel.png',
    description: 'Barley, cabbage, corn, a bit of apple and whatever else Harlan found behind the bar, all boiled until it stopped arguing. Restores you to full health, to your stomach’s surprise.',
    questItem: false,
    slot: 'item',
    fullHeal: true,
    eatLine: 'You eat the Hearty Gruel quickly, before you can change your mind.',
    price: 30,
  },
  vitality_potion: {
    id: 'vitality_potion',
    name: 'Vitality Potion',
    image: 'assets/images/Vitality_Potion.png',
    description: 'A rare tonic said to fortify the body for good — permanently raises maximum health by 1 and restores all of it.',
    questItem: false,
    slot: 'item',
    vitality: 1,
    price: 40, // 2026-11-12 economy pass
  },
  // Arcana Potion (2026-10-10) — the magic twin of the Vitality Potion:
  // `arcana` permanently raises maximum magic by its amount (main.js's
  // usePotion). Drinking one also reveals the HUD's magic bar if it was still
  // hidden, since raising an invisible stat would read as nothing happening.
  // Matthias Hazelden's reward for ten chestnuts (C3).
  arcana_potion: {
    id: 'arcana_potion',
    name: 'Arcana Potion',
    image: 'assets/images/arcana_potion.png',
    description: 'A rare violet draught that deepens the well of the spirit — permanently raises maximum magic by 1 and restores all of it.',
    questItem: false,
    slot: 'item',
    arcana: 1,
    price: 90, // 2026-11-12 economy pass
  },
  // Chestnut (2026-10-10). Found on the ground in C3, C4 and D4, one in each
  // town's general store. Matthias Hazelden (C3) wants ten; only nine exist so
  // far — Danny is adding more. Edible, too.
  chestnut: {
    id: 'chestnut',
    name: 'Chestnut',
    image: 'assets/images/chestnut.png',
    description: 'A glossy brown chestnut, fallen from the branch. Restores a little health, though it seems a shame to just eat it.',
    questItem: false,
    slot: 'item',
    heal: 1,
    price: 1,
  },
  // Carrot (2026-11-11): sold by Nettle Bramblewick, B2 (Harlan until 2026-12-17).
  carrot: {
    id: 'carrot',
    name: 'Carrot',
    image: 'assets/images/carrot.png',
    description: 'A fat orange carrot, still with a bit of earth on it. Crunchy, sweet and good for you. Restores a little health.',
    questItem: false,
    slot: 'item',
    heal: 1,
    gruel: true,
    price: 2,
  },
  // Kenric's honey-cream pastry (2026-11-11): baked with Dame Eggatha's egg and
  // carried to Adaline Beaumont (quest kwame_pastry). Can't be eaten or sold.
  kwame_pastry: {
    id: 'kwame_pastry',
    name: 'Kenric’s Honey-Cream Pastry',
    image: 'assets/images/pastry.png',
    description: 'Kenric’s famous honey-cream pastry, still warm and smelling of butter and honey. It is for Adaline Beaumont, and it would be a crime to eat it.',
    questItem: true,
  },
  // Egg (2026-11-11): Dame Eggatha (B3) lays exactly one, for a chestnut.
  egg: {
    id: 'egg',
    name: 'Egg',
    image: 'assets/images/egg.png',
    description: 'A warm brown egg, laid by Dame Eggatha in exchange for a chestnut and handed over with enormous dignity. She will not be laying another. Kenric the baker would know what to do with it.',
    // Quest item since 2026-12-21 (Danny): it's the only egg in the game and
    // Kenric's pastry needs it, so it can't be eaten, sold or dropped.
    questItem: true,
  },
  // Animal treats (2026-10-12, Danny). Each animal wants its own: the
  // thrumhorn corn, Gaffer a cabbage, Cinder an apple. Both are edible too.
  cabbage: {
    id: 'cabbage',
    name: 'Cabbage',
    image: 'assets/images/cabbage.png',
    description: 'A firm green cabbage, heavier than it looks. A certain goat would trade his soul for this.',
    questItem: false,
    slot: 'item',
    heal: 1,
    gruel: true,
    price: 3,
  },
  apple: {
    id: 'apple',
    name: 'Apple',
    image: 'assets/images/apple.png',
    description: 'A crisp red apple. Restores a little health, if you can keep it away from horses.',
    questItem: false,
    slot: 'item',
    heal: 1,
    gruel: true,
    price: 3,
  },
  bread: {
    id: 'bread',
    name: 'Bread',
    image: 'assets/images/bread.png',
    description: 'A crusty loaf, still warm from the oven. Restores a little health.',
    questItem: false,
    slot: 'item',
    heal: 1,
    price: 2,
  },
  short_sword: {
    id: 'short_sword',
    name: 'Short Sword',
    image: 'assets/images/short_sword.png',
    description: 'A well-balanced blade — longer reach and more bite than a dagger.',
    questItem: false,
    slot: 'mainhand',
    damage: { min: 3, max: 5 }, // 2-4 -> 3-5 (2026-12-02, even weapon scaling)
    price: 20,
  },
  leather_armor: {
    id: 'leather_armor',
    name: 'Leather Armor',
    image: 'assets/images/leather_armor.png',
    description: 'Boiled-leather armor. Light on the shoulders, and enough to turn a glancing blow.',
    questItem: false,
    slot: 'clothing',
    defenseBonus: 1,
    price: 22,
  },
  leather_gloves: {
    id: 'leather_gloves',
    name: 'Leather Gloves',
    image: 'assets/images/leather_gloves.png',
    description: 'Supple leather gloves with a firm grip — steadier in the hand, surer with a blade.',
    questItem: false,
    slot: 'hands', // Equipment tab (see SLOT_CATEGORY)
    attackBonus: 2, // 1 -> 2 (2026-12-04)
    price: 18,
  },
  // +1 Speed (2026-07-26) — raises the player's effective Speed, which speeds
  // overworld movement AND improves battle initiative (main.js's effectiveSpeed).
  leather_boots: {
    id: 'leather_boots',
    name: 'Leather Boots',
    image: 'assets/images/leather_boots.png',
    description: 'Well-worn travelling boots, soft and quick — they put a spring in your step and a jump on your foes.',
    questItem: false,
    slot: 'feet', // Equipment tab
    speedBonus: 1,
    price: 18,
  },
  fishing_bait: {
    id: 'fishing_bait',
    name: 'Fishing Bait',
    image: 'assets/images/fishing_bait.png',
    description: 'A tin of wriggling bait. Fish find it irresistible.',
    questItem: false,
    price: 2,
  },
  // Frog (2026-12-21, Danny): the only thing the lotus pool in C3's south-west
  // glade gives up. Vozhik (C4) wants one, though nobody can tell what he said.
  frog: {
    id: 'frog',
    name: 'Frog',
    image: 'assets/images/frog.png',
    description: 'A fat green frog from the lotus pool. It looks at you as if you owe it money. Not for eating.',
    price: 3,
  },
  // Special Fishing Bait (2026-11-17) — sold only by Ewan Hartwood (B4), 3 in
  // the game. Always lands the rarest catch at the spot it's cast (main.js's
  // rarestCatch): the Moonscale Trout in fresh water, the Crimson Sailback in
  // the sea. When the player carries both kinds of bait, casting asks which.
  special_fishing_bait: {
    id: 'special_fishing_bait',
    name: 'Special Fishing Bait',
    image: 'assets/images/special_fishing_bait.png',
    description: 'A fine old tin of fat grubs and worms, dug from the warm ground at the edge of the burning chasm. Bait a hook with them and the rarest fish in the water will take it.',
    questItem: false,
    price: 20,
  },
  // Small Shield (2026-09-19, Danny) — spoils from C2's highwaymen. An OFF-HAND
  // weapon like the torch: it can be swung for 1 damage, but the point of it is
  // `damageReduction`, a NEW field read by main.js's damagePlayer — every point
  // of damage the player takes, from any source, is reduced by the total across
  // their equipped gear. First item in the game to carry it.
  large_shield: {
    id: 'large_shield',
    name: 'Large Shield',
    image: 'assets/images/large_shield.png',
    description: 'A heavy iron-rimmed shield, big enough to hide behind. Defense +2 while it’s on your arm.',
    slot: 'offhand',
    damage: 1,
    defenseBonus: 2,
    price: 60,
  },
  small_shield: {
    id: 'small_shield',
    name: 'Small Shield',
    image: 'assets/images/small_shield.png',
    description: 'A banded buckler, scarred and much repaired. Defense +1 while it’s on your arm, and there is always the option of simply hitting someone with it.',
    slot: 'offhand',
    damage: 1,
    // 2026-11-20 (Danny): a shield raises Defense by 1 (was damageReduction 1,
    // which nothing in the UI showed and which made flat-1 hitters harmless).
    defenseBonus: 1,
    price: 30,
  },
  fishing_rod: {
    id: 'fishing_rod',
    name: 'Fishing Rod',
    image: 'assets/images/fishing_rod.png',
    description: 'A sturdy fishing rod. Just the thing for landing a big one — you’ll need bait, too.',
    questItem: false,
    // Priced 2026-09-17 so Roderick Vane can stock it (C1). It used to have no
    // price on purpose ("a quest aid to hang onto"), which also made it
    // unsellable — the side effect of pricing it is that the player can now
    // sell Darius's lent rod. That is recoverable rather than a trap: Roderick
    // sells one, so a player who sells theirs mid-quest can buy another.
    price: 24,
  },
  // ---- Catch items (2026-07-16) — what a fishing cast can land. Each has a
  // gold value (via price; vendors buy at half). The Moonscale Trout is both
  // the rare catch and Darius's quest target: it sells for 10 anywhere, but
  // Darius pays 20 for it (see main.js's giveDariusFish).
  trout: {
    id: 'trout',
    name: 'Trout',
    image: 'assets/images/fish_trout.png',
    description: 'A plump river trout. A fair catch, and worth a few coins.',
    price: 10,
  },
  bluegill: {
    id: 'bluegill',
    name: 'Bluegill',
    image: 'assets/images/fish_bluegill.png',
    description: 'A small, scrappy bluegill. Not much meat, but it fries up fine.',
    price: 6,
  },
  // Saltwater catches (2026-10-11, Danny). Only the sea spots in C1 and D1
  // land these (see those scenes' fishingCatch tables): sea bass 75%,
  // crimson sailback 25%. Toby Farrow wants three sea bass; Perrin Alders
  // wants a crimson sailback for his stew.
  sea_bass: {
    id: 'sea_bass',
    name: 'Sea Bass',
    image: 'assets/images/fish_seabass.png',
    description: 'A solid, silver-grey sea bass. Good eating, and the backbone of every supper in Tidewrack.',
    price: 8,
  },
  crimson_sailback: {
    id: 'crimson_sailback',
    name: 'Crimson Sailback',
    image: 'assets/images/fish_crimson_sailback.png',
    description: 'A striking red fish with a tall, sail-like fin. Harder to land than a bass, and prized by cooks.',
    price: 14,
  },
  old_boot: {
    id: 'old_boot',
    name: 'Old Boot',
    image: 'assets/images/old boot.png',
    description: 'A waterlogged old boot. One careful owner, presumably. Practically worthless.',
    price: 1,
  },
  rare_fish: {
    id: 'rare_fish',
    name: 'Moonscale Trout',
    image: 'assets/images/fish_moonscale_trout.png',
    description: 'A rare, silver-scaled trout that rises only under moonlight. Darius would pay dearly for this.',
    price: 20,
  },
  // Retrieved from the wreck of the Gull's Regret (2026-07-25). A portrait of
  // Calder Rusk's wife, Marigold — the "something more precious than gold" he
  // sends the player to recover. Turning it in to Calder completes his quest.
  marisol_rusk_painting: {
    id: 'marisol_rusk_painting',
    name: 'Portrait of Marigold',
    image: 'assets/images/marigold_rusk_painting.png',
    description: 'A small oil portrait of a dark-haired woman, wrapped in oilcloth against the sea. Salvaged from the wreck — clearly someone treasured it.',
    questItem: true,
  },
  // Dungeon keys (2026-12-05): each opens one gate in its own dungeon and is
  // used up. Gates name the key they take with `key:` (see world.js doors).
  halls_of_the_dead_key: {
    id: 'halls_of_the_dead_key',
    name: 'Halls of the Dead Key',
    image: 'assets/images/halls_of_the_dead_key.png',
    description: 'A heavy brass key with a skull worked into its bow, cold to the touch. It fits the gates of the Halls of the Dead, and nothing else.',
    questItem: true,
  },
  lockpicks: {
    id: 'lockpicks',
    name: 'Lockpicks',
    image: 'assets/images/lockpicks.png',
    description: 'A slim set of picks and tension wrenches. For doors and chests that would rather stay shut.',
    questItem: false,
    price: 15,
  },
  // A battle consumable that equips to the Use slot (like the potions) but is
  // OFFENSIVE — using it targets an enemy for a little damage. Its fire mechanic
  // (double + a lingering burn vs wood-bodied foes) is deliberately NOT hinted
  // Torch (reworked to an OFF-HAND WEAPON 2026-07-26, Danny). Used indefinitely
  // like any handheld weapon (not consumed): 1 damage on hit, and it sets
  // flammable (`wood`) foes — rootweavers, bramblekin — ALIGHT, burning them
  // for `burn` (2) at the start of every player turn (main.js's playerAttack
  // applies it; tickBurns ticks it). Also the cave light source (equipping it
  // in the off-hand lifts a `dark` scene's darkness — see main.js). Sold at
  // Emeric's general store in D2 (2026-07-28, moved there from the D1 chest).
  torch: {
    id: 'torch',
    name: 'Torch',
    image: 'assets/images/Torch.png',
    description: 'A pitch-soaked torch, wrapped and oiled. Burns bright enough to light the darkest cave — and a jab of the flame smarts in a scrap.',
    questItem: false,
    slot: 'offhand', // an off-hand weapon (Weapons tab)
    damage: 1,
    burn: 2, // per-turn burn inflicted on flammable (wood) foes
    price: 12,
  },
  // Dropped by a slain Rootweaver (2026-07-17). The Bramblekin Chief wants one
  // as proof for safe passage through his camp. A quest item — can't be sold.
  // Dropped by a slain rootweaver. The Bramblekin Chief wants one as proof for
  // safe passage — but it's NOT a quest item (2026-07-26, Danny): there's more
  // than one in the game, so it's an ordinary tradeable item with a price.
  rootweaver_heart: {
    id: 'rootweaver_heart',
    name: 'Rootweaver Heart',
    image: 'assets/images/rootweaver_heart.png',
    description: 'The dense, still-warm heartwood of a slain rootweaver. Prized by hedge-witches and camp chiefs alike.',
    questItem: false,
    price: 20,
  },
  // Embercore (2026-11-23, Danny): a still-burning heart of slag, dropped 50%
  // by Slagkin Stalkers and Brutes. Orris binds it into a weapon (Blazing).
  embercore: {
    id: 'embercore',
    name: 'Embercore',
    image: 'assets/images/embercore.png',
    description: 'A fist-sized lump of slag with fire still running in its cracks. It never cools, and it’s warm enough to light a pipe on.',
    questItem: false,
    price: 25,
  },
  // Graveheart (2026-12-07, Danny): the cold, still-beating core of a raised
  // corpse, dropped 50% by Kindled Husks and Ossuary Amalgams. Orris binds four
  // of them into a weapon (Gravebound).
  graveheart: {
    id: 'graveheart',
    name: 'Graveheart',
    image: 'assets/images/graveheart.png',
    description: 'The cold, knotted heart that kept a raised corpse walking. It still gives a slow beat now and then, long after it should have stopped.',
    questItem: false,
    price: 30,
  },
  // Spider Fang (2026-07-31, Danny) — a general item (Items tab, `slot: 'item'`,
  // like the potions) that's OFFENSIVE: equip it to the battle Use slot and use
  // it on an enemy for 1 damage, and if the foe is `poisonable` (flesh, not the
  // wood-bodied bramblekin/rootweaver) it's ENVENOMED — 1 poison damage at the
  // start of each of its own turns until it dies. Consumed on use (like a
  // potion). `useDamage` routes it through the offensive-item targeting flow;
  // `poison` is the per-tick venom (see main.js's playerUseOffensiveItem +
  // the poison tick in runQueue). Dropped 30% by the toughened cave spiders.
  spider_fang: {
    id: 'spider_fang',
    name: 'Spider Fang',
    image: 'assets/images/spider_fang.png',
    description: 'A curved, hollow fang still beaded with venom. Jab a foe with it in a scrap and the poison does the rest.',
    questItem: false,
    slot: 'item',
    useDamage: 1,
    poison: 1,
    price: 6,
  },
  // Queen Cragclaw Eggs (2026-07-31, Danny) — a 100% drop from the Cragclaw
  // Queen. A basic curio that does nothing yet (tradeable for a little gold).
  queen_cragclaw_eggs: {
    id: 'queen_cragclaw_eggs',
    name: 'Cragclaw Eggs',
    image: 'assets/images/queen_cragclaw_eggs.png',
    description: 'A clutch of leathery, faintly pulsing eggs taken from the Cragclaw Queen. Best not ask what hatches.',
    questItem: false,
    price: 10,
  },
  // Metallic Ore (2026-08-03, Danny) — a raw crafting material found lying in
  // the caves (D4B, D1B). Picked up like the "shiny object" collectible but with
  // the fishing CATCH reveal + sound. NOT a quest item (there are several in the
  // game), so it's an ordinary tradeable item; Sorcha the blacksmith wants some
  // to forge a longsword (see her quest in main.js).
  metallic_ore: {
    id: 'metallic_ore',
    name: 'Metallic Ore',
    image: 'assets/images/metallic_ore.png',
    description: 'A dense chunk of raw ore, veined with something that catches the light. A smith could make good use of this.',
    questItem: false,
    price: 8,
  },
  // Longsword (2026-08-03) — the tier above the short sword: a heavier, longer
  // blade with more bite. Sold by Sorcha the blacksmith only AFTER the player
  // brings her ore for it (her `sorcha_ore` quest). Dagger 2 / Short Sword 2-4 /
  // Longsword 5-7 since 2026-12-02 (dagger 1-3, short sword 3-5, broadsword 7-9).
  longsword: {
    id: 'longsword',
    name: 'Longsword',
    image: 'assets/images/long_sword.png',
    description: 'A long, well-forged blade — real reach and real weight behind every swing. The finest steel in the village.',
    questItem: false,
    slot: 'mainhand',
    damage: { min: 5, max: 7 }, // 4-7 -> 5-7 (2026-12-02, even weapon scaling)
    price: 46,
  },
  // ---- Rodrigo Valdane's forge (B1, 2026-12-02) ----
  // The broadsword tops the basic line (dagger 1-3, short sword 3-5, longsword
  // 5-7, broadsword 7-9). Only Rodrigo sells it, and the Sword of Swiftness.
  broadsword: {
    id: 'broadsword',
    name: 'Broadsword',
    image: 'assets/images/broadsword.png',
    description: 'A wide, heavy blade that wants both hands and gets them. Nothing on an ordinary rack hits harder.',
    questItem: false,
    slot: 'mainhand',
    damage: { min: 7, max: 9 },
    price: 75,
  },
  sword_of_swiftness: {
    id: 'sword_of_swiftness',
    name: 'Sword of Swiftness',
    image: 'assets/images/sword_of_swiftness.png',
    description: 'A slender, impossibly light blade of Rodrigo’s own design. It moves so quickly that every attack gets two swings at the same foe. It cannot be enchanted.',
    questItem: false,
    slot: 'mainhand',
    damage: { min: 4, max: 6 }, // 6-8 -> 4-6 (2026-12-03, Danny): two swings made it the best weapon by far
    strikes: 2,
    price: 260,
  },
  // The Infernal Glaive: Rodrigo forges it from the three demon-royal weapons
  // (main.js, his dialog). The most damage of any weapon, and a 50% chance on a
  // hit to set any foe alight, fire creatures included. No bloodDrain.
  infernal_glaive: {
    id: 'infernal_glaive',
    name: 'The Infernal Glaive',
    image: 'assets/images/the_infernal_glaive.png',
    description: 'Three demon-royal weapons, melted down and forged into one. The blade never stops burning, and half the time whatever it strikes catches fire too, even creatures of fire. The pain is gone; Rodrigo hammered it out.',
    questItem: false,
    slot: 'mainhand',
    damage: { min: 10, max: 12 },
    ignite: { chance: 0.5, damage: 2 },
    price: 600,
  },
  // Mara's Cutlass (C1D, 2026-09-12; renamed + bonus surfaced 2026-09-12
  // round 4) — Mara Hollowmast's reward for driving the miremen off the
  // Maiden's Grace and saving her: same base damage as the longsword, but
  // priced higher (a keepsake, not just steel) and it bites harder against
  // the sea creatures that trapped her down there (weaponDamage reads
  // bonusDamageVs; see also buildMaraHollowmastDialog).
  cutlass: {
    id: 'cutlass',
    name: 'Mara’s Cutlass',
    image: 'assets/images/maras_cutlass.png',
    description: 'Captain Mara Hollowmast’s old cutlass, the one she left at home with Garrick for luck. Balanced for close, ugly work, and it bites harder against the things that lurk in the wreck.',
    questItem: false,
    slot: 'mainhand',
    damage: { min: 4, max: 6 }, // between short sword and longsword (2026-12-03, Danny)
    bonusDamageVs: { ids: ['cragclaw', 'mireman', 'cragclaw_queen', 'mireman_king'], amount: 2, label: 'sea creatures' },
    price: 55,
  },
  // Royal Summons (C4, 2026-08-02) — the king's sealed proclamation, stolen
  // from Mara Vellorne by the clearing's bramblekin and stashed in their chest.
  // A quest item (can't be sold). The player ends up KEEPING it whichever way
  // they resolve Mara's quest — a deliberate northward-pull hook toward the
  // Castle Aldermoor (B2). King Aldric of Aldermoor summoned Mara from distant
  // Vaelanor over a grave and urgent matter.
  // The Mireman King's Trident (2026-11-12, Danny) — a guaranteed drop from
  // the Mireman King (C1D). Same base damage as the longsword/cutlass tier,
  // plus +3 against anything flagged `fire: true` in enemies.js (none yet;
  // fire enemies are planned). `tags` on bonusDamageVs is read by main.js's
  // weaponDamage. Not enchantable (bonusDamageVs takes it off the allow-list).
  trident: {
    id: 'trident',
    name: 'Mireman King’s Trident',
    image: 'assets/images/trident.png',
    description: 'A gold trident pried from the Mireman King’s webbed grip, still slick with bilge-water and threaded with weed. The sea clings to it, and anything made of flame will shrink from its tines.',
    questItem: false,
    slot: 'mainhand',
    damage: { min: 6, max: 8 }, // between longsword and broadsword (2026-12-03, Danny)
    bonusDamageVs: { tags: ['fire'], amount: 3, label: 'fire creatures' },
    price: 70,
  },
  // ---- Demon royal regalia (Emberhold, 2026-11-20) ----
  // Dropped by the three royals (enemies.js). Vargoth's sword is the stronger
  // blade with a little extra against ice; Sythra's spear is weaker but bites
  // ice harder. No ice creatures exist yet: give future ones `ice: true`.
  // The crown is a quest item (2026-11-21); it does nothing yet (Danny: it will later).
  vargoth_sword: {
    id: 'vargoth_sword',
    name: 'Sword of Vargoth',
    image: 'assets/images/sword of vargoth.png',
    description: 'Vargoth Ashcleaver’s jagged greatsword, still warm from the deep. Its heat runs hungry for anything made of frost.',
    questItem: false,
    slot: 'mainhand',
    damage: { min: 7, max: 10 }, // 6-9 -> 7-10 (2026-12-02: above the broadsword)
    bonusDamageVs: { tags: ['ice'], amount: 2, label: 'ice creatures' },
    bloodDrain: true,
    price: 120,
  },
  sythra_spear: {
    id: 'sythra_spear',
    name: 'Spear of Sythra',
    image: 'assets/images/spear of sythra.png',
    description: 'Sythra Embercoil’s slender spear, its head a sliver of banked flame. Lighter than it looks, and frost recoils from it.',
    questItem: false,
    slot: 'mainhand',
    damage: { min: 5, max: 8 }, // 4-7 -> 5-8 (2026-12-02)
    bonusDamageVs: { tags: ['ice'], amount: 4, label: 'ice creatures' },
    bloodDrain: true,
    price: 100,
  },
  // Kazharoth's drop (2026-12-02, Danny): the strongest of the three regalia
  // weapons. Like the other two it carries `bloodDrain` (see the schema note).
  scythe_of_kazharoth: {
    id: 'scythe_of_kazharoth',
    name: 'Scythe of Kazharoth',
    image: 'assets/images/scythe_of_kazharoth.png',
    description: 'The King of the Emberhold’s own scythe, its black blade lit from within like a cooling flow. It is the finest of the three royal weapons, and it hungers the worst.',
    questItem: false,
    slot: 'mainhand',
    damage: { min: 9, max: 12 },
    bonusDamageVs: { tags: ['ice'], amount: 3, label: 'ice creatures' },
    bloodDrain: true,
    price: 160,
  },
  // Roderick Vane's bag of crowns for the counting house (2026-11-23). NOT a
  // quest item: it can be sold (for exactly 100, `sellPrice`), but selling or
  // dropping it fails c1_crown_coin (`failsQuest`), and a vendor doesn't keep
  // it for resale (`noResale`). Placeholder art drawn in code.
  crown_coin_purse: {
    id: 'crown_coin_purse',
    name: 'Bag of Crowns',
    image: 'assets/images/bag_of_gold.png',
    description: 'A heavy velvet bag, drawn tight with gold cord: a hundred gold crowns, bound for the king’s counting house in Kingsreach.',
    questItem: false,
    price: 200,
    sellPrice: 100,
    noResale: true,
    failsQuest: 'c1_crown_coin',
  },
  morvessas_diadem: {
    id: 'morvessas_diadem',
    name: 'Morvessa’s Diadem',
    image: 'assets/images/morvessas_diadem.png',
    description: 'The diadem of Queen Morvessa, black silver set with a cold green stone. It turns blows like the finest helm, but it still hums with her hunger: worn, it drinks your life a little at a time.',
    // 2026-12-14 (Danny): head armour (not a quest item), the best helm in the
    // game, but it carries bloodDrain like the demon-royal weapons: 1 HP every
    // 5s while worn (main.js updateBloodDrain checks every equip slot).
    slot: 'head',
    defenseBonus: 4,
    bloodDrain: true,
    price: 150,
  },
  kazharoth_crown: {
    id: 'kazharoth_crown',
    name: 'Crown of Kazharoth',
    image: 'assets/images/crown of kazharoth.png',
    description: 'The burning crown of Kazharoth the Unburnt, King of the Emberhold. It is still hot to the touch, and it will not cool. Worn, it lends his strength and shrugs off blows, and it burns you a little at a time.',
    // 2027-01-01 (Danny): wearable, cursed like Morvessa's Diadem (bloodDrain:
    // 1 HP every 5s while worn, the red pulse round the screen). Was a quest
    // item (2026-11-21); still no price, so it can't be sold.
    slot: 'head',
    attackBonus: 2,
    defenseBonus: 2,
    bloodDrain: true,
    wornLine: 'The Crown of Kazharoth settles on your brow, and it burns. Every moment you wear it, it takes a little more.',
  },
  royal_summons: {
    id: 'royal_summons',
    name: 'Royal Summons',
    image: 'assets/images/royal_summons.png',
    description: 'A sealed proclamation, heavy with the wax crest of King Aldric of Aldermoor, summoning its bearer to the castle on a matter of the gravest urgency.',
    questItem: true,
  },
  // Leather Hood (2026-07-31, Danny) — head-slot armor, +1 defense. In the D4B
  // treasure chest.
  leather_hood: {
    id: 'leather_hood',
    name: 'Leather Hood',
    image: 'assets/images/leather_hood.png',
    description: 'A snug boiled-leather hood. Turns a glancing blow and keeps the cave-drip off your neck.',
    questItem: false,
    slot: 'head',
    defenseBonus: 1,
    price: 15,
  },
  // ---- STEEL ARMOR (2026-12-02, Danny) ----
  // Durgan Coldforge's plain steel: a step up from leather (+2 where leather is
  // +1), well below his Coldforge in price. No fire resistance.
  steel_helm: {
    id: 'steel_helm',
    name: 'Steel Helm',
    image: 'assets/images/steel_helm.png',
    description: 'A plain, solid steel helm with a nasal guard. Heavier than leather and a good deal harder to dent.',
    questItem: false,
    slot: 'head',
    defenseBonus: 2,
    price: 45,
  },
  steel_armor: {
    id: 'steel_armor',
    name: 'Steel Armor',
    image: 'assets/images/steel_armor.png',
    description: 'A steel breastplate over a padded coat. It takes a blow that would go straight through leather.',
    questItem: false,
    slot: 'clothing',
    defenseBonus: 2,
    price: 60,
  },
  steel_gauntlets: {
    id: 'steel_gauntlets',
    name: 'Steel Gauntlets',
    image: 'assets/images/steel_gauntlets.png',
    description: 'Riveted steel gauntlets over leather gloves. Your grip stays firm and your swing lands harder.',
    questItem: false,
    slot: 'hands',
    attackBonus: 4, // 2 -> 4 (2026-12-04)
    price: 50,
  },
  // ---- COLDFORGE ARMOR (2026-11-06) -------------------------------------------
  // Durgan Coldforge's own make, sold at the Anvil & Aegis in Kingsreach (B3).
  // A step up from leather, short of heavy plate: each piece doubles its
  // leather counterpart's bonus. Each piece also has `fireReduction: 1`
  // (2026-11-19, Danny): fire damage is cut by 1 per piece worn (main.js
  // damagePlayer). Deliberately NOT shown on the item; Durgan only says it
  // keeps you cool. Blued, frost-etched steel over oxblood
  // leather, stamped with his anvil-and-snowflake mark.
  coldforge_helm: {
    id: 'coldforge_helm',
    name: 'Coldforge Helm',
    image: 'assets/images/coldforge_helm.png',
    description: 'An open-faced half-helm of blued steel, frost-etched across the brow, with an oxblood nape guard. Durgan’s anvil-and-snowflake mark sits above the eyes.',
    questItem: false,
    slot: 'head',
    defenseBonus: 3, // 2 -> 3 (2026-12-02: above steel)
    fireReduction: 1,
    price: 90, // 2026-11-12 economy pass
  },
  coldforge_brigandine: {
    id: 'coldforge_brigandine',
    name: 'Coldforge Brigandine',
    image: 'assets/images/coldforge_brigandine.png',
    description: 'Oxblood leather riveted over small steel plates, with frost-etched shoulder guards. Far lighter than plate, and far more than leather.',
    questItem: false,
    slot: 'clothing',
    defenseBonus: 3, // 2 -> 3 (2026-12-02: above steel)
    fireReduction: 1,
    price: 130, // 2026-11-12 economy pass
  },
  coldforge_gauntlets: {
    id: 'coldforge_gauntlets',
    name: 'Coldforge Gauntlets',
    image: 'assets/images/coldforge_gauntlets.png',
    description: 'Oxblood gloves under articulated steel, with flared, frost-etched cuffs. A blade sits in them like it was forged for your hand.',
    questItem: false,
    slot: 'hands',
    attackBonus: 6, // 2 -> 3 (2026-12-02), 3 -> 6 (2026-12-04)
    fireReduction: 1,
    price: 110, // 2026-11-12 economy pass
  },
  // Steel Boots (2026-12-21, Danny): found, not sold, in the locked chest in
  // the Halls of the Dead (B1D) where the large shield used to be.
  steel_boots: {
    id: 'steel_boots',
    name: 'Steel Boots',
    image: 'assets/images/steel_boots.png',
    description: 'Riveted steel boots with hinged ankles and soles worn smooth. Somebody ran a long way in these.',
    questItem: false,
    slot: 'feet',
    speedBonus: 2,
    price: 60,
  },
  coldforge_boots: {
    id: 'coldforge_boots',
    name: 'Coldforge Boots',
    image: 'assets/images/coldforge_boots.png',
    description: 'Tall, light boots of charcoal leather with frost-etched steel shins and thin, quick soles. Built for moving, not stomping.',
    questItem: false,
    slot: 'feet',
    speedBonus: 2,
    fireReduction: 1,
    price: 85, // 2026-11-12 economy pass
  },
  // Lily Farrow's lost-gull quest (C1, 2026-09-10). Feathers are scattered
  // across the village as a trail of clues toward the cave the gull's holed
  // up in — a basic, low-value curio, not a quest item (nothing stops the
  // player selling one, same as the old boot).
  feather: {
    id: 'feather',
    name: 'Feather',
    image: 'assets/images/feather.png',
    description: 'A downy grey-and-white feather. Could be nothing. Could be a clue.',
    questItem: false,
    price: 1,
  },
  // The gull itself, found in the cave (C1B) at the end of the feather
  // trail. A quest item (Danny's spec: can't be sold, dropped, etc.) —
  // turning it in to Lily completes c1_lily_gull.
  lily_gull: {
    id: 'lily_gull',
    name: 'Lily’s Gull',
    image: 'assets/images/gull.png',
    description: 'A grey-and-white gull, missing a feather on her left wing, cradled carefully in your arms. Lily will want to see her.',
    questItem: true,
  },
  // Lily's reward for the gull's safe return (2026-09-10) — a child's idea of
  // treasure, not literal payment. No price (like the fishing rod): it's a
  // keepsake, not merchandise.
  // Ysra Nine-Shells' drop (C1B, 2026-09-10) — LOOKS like a simply excellent
  // off-hand weapon (a strong damage range, a real gold price) and nothing in
  // its own text says otherwise. It secretly does nothing but hurt the
  // player who wields it — see main.js's playerAttack for the cursed-weapon
  // override, and the magicCost/cursed schema note above.
  staff: {
    id: 'staff',
    name: 'Ysra’s Cursed Staff',
    image: 'assets/images/ysras_staff.png',
    description: 'A length of black driftwood capped with a whorl of sea-glass, still humming faintly with whatever the Drownweft bound into it.',
    questItem: false,
    slot: 'offhand',
    damage: { min: 4, max: 8 },
    magicCost: 2,
    cursed: true,
    price: 60,
  },
  mysterious_rock: {
    id: 'mysterious_rock',
    name: 'Mysterious Rock',
    image: 'assets/images/mysterious_rock.png',
    description: 'An ordinary-looking rock Lily swears is magic. She found it on the beach herself.',
    questItem: false,
  },
  // ---- Ketta's bridge parts (Cairnfolk Cave, B4B, 2026-11-17) ----
  // Quest items for b4b_bridge: found in three dead-end tunnels, handed back to
  // Ketta Slatebrook to rebuild the chasm bridge. No art yet and not placed in
  // the world yet (Danny adds both later); the image paths are the names to use.
  bridge_winch_gear: {
    id: 'bridge_winch_gear',
    name: 'Winch Gear',
    image: 'assets/images/bridge_winch_gear.png',
    description: 'A heavy brass gear from the old bridge winch in Cairnfolk Cave, lost down here for a hundred years. Ketta will want it.',
    questItem: true,
  },
  bridge_pins: {
    id: 'bridge_pins',
    name: 'Iron Bridge Pins',
    image: 'assets/images/bridge_pins.png',
    noArt: true, // picture still to come; the quest log shows a question mark
    description: 'Three thick iron pins that lock the middle span of Ketta’s bridge in place.',
    questItem: true,
  },
  bridge_rope: {
    id: 'bridge_rope',
    name: 'Haul Rope',
    image: 'assets/images/bridge_rope.png',
    noArt: true, // picture still to come; the quest log shows a question mark
    description: 'A coil of heavy haul rope, cut clean through at one end. It lowers the bridge’s middle span.',
    questItem: true,
  },
  // ---- SPELLS (2026-11-05) --------------------------------------------------
  // Magic comes from Ithrel ("heart-seed" in Old Aelunic): crystals Aeluna's
  // priests set workings into before Aldermoor had a king. Namira Vesper (B3)
  // opens them for the player, for a price. A spell is a Magic-tab item
  // (slot 'spell' is not in SLOT_CATEGORY, so categoryFor files it under
  // magic). `spell: true` = never sold or discarded (no price; ui.js disables
  // Remove). The one equipped to equipment.spell is what the battle Magic slot
  // casts; magicCost is spent per cast. spellEffect: 'ward' (the next round of
  // enemy hits turn back on the attacker) or 'surge' (spellDamage to every foe).
  // Names = an Old Aelunic word + a plain one (Danny): vael "turn back",
  // nyth "the deep tide".
  vaelward: {
    id: 'vaelward',
    name: 'Vaelward',
    image: 'assets/images/vaelward.png',
    description: 'Old Aelunic vael, “turn back”, opened from Lily’s stone. For one round of enemy attacks, every blow that lands on you lands on whoever threw it instead.',
    questItem: false,
    slot: 'spell',
    spell: true,
    magicCost: 3, // 2 -> 3 (2026-11-19, Danny)
    spellEffect: 'ward',
  },
  nythsurge: {
    id: 'nythsurge',
    name: 'Nythsurge',
    image: 'assets/images/nythsurge.png',
    description: 'Old Aelunic nyth, “the deep tide”, freed from Ysra’s staff. A surge of freezing brine that strikes every foe at once.',
    questItem: false,
    slot: 'spell',
    spell: true,
    magicCost: 4, // 3 -> 4 (2026-11-19, Danny)
    spellEffect: 'surge',
    spellDamage: { min: 2, max: 4 },
    // Freezing brine: +2 against fire creatures (2026-11-20, main.js castSpell).
    bonusDamageVs: { tags: ['fire'], amount: 2, label: 'fire creatures' },
  },
};

// Build <weapon>_<enchant> for every plain weapon x every enchantment. Runs
// once at import, so the ids are stable across reloads and saves.
(function generateEnchantedWeapons(catalog) {
  const bases = Object.values(catalog).filter(isEnchantable);
  for (const base of bases) {
    for (const ench of Object.values(ENCHANTS)) {
      const id = `${base.id}_${ench.id}`;
      catalog[id] = {
        ...base,
        id,
        baseId: base.id,
        reagentId: ench.reagentId,
        name: `${ench.prefix} ${base.name}`,
        description: `${base.description} ${ench.blurb}`,
        // Worth a little more than the plain weapon, so selling one back is not
        // a downgrade. Plain price + half again, rounded.
        price: base.price ? Math.round(base.price * 1.5) : undefined,
        enchant: { kind: ench.kind, chance: ench.chance, amount: ench.amount, poison: ench.poison, burn: ench.burn, heal: ench.heal, key: ench.id },
        glow: ench.glow,
      };
    }
  }
})(ITEMS);

export default ITEMS;
