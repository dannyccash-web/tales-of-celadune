// Enemy catalog — battle-only combatants, referenced by id from a scene's
// `battles` array (see js/data/d3.js) and instantiated fresh per encounter
// in main.js's startBattle(). Mirrors the item catalog's shape: this is the
// definition, not per-battle state (each enemy's live health etc. is its own
// copy, built in startBattle so defeating one kobold doesn't affect another).
//
// health/attack/defense/speed feed js/battle.js's d20 + score resolution
// (see resolveAttack) the same way the player's stats do. damage is a
// {min, max} range rolled via battle.rollDamage() when a hit lands on the
// player. speed drives this round's turn order (battle.turnOrder) alongside
// the player's stats.speed.
//
// `fire: true` (the Emberhold, 2026-11-20) marks a fire creature: its attacks are FIRE
// damage (cut by 1 per Coldforge piece worn, main.js damagePlayer; set
// `fireDamage: false` for a fire creature that hits with something else, or
// `fireDamage: true` on a non-fire creature that breathes fire), and the Mireman King's
// Trident (items.js) does +3 against it via bonusDamageVs.tags.
export default {
  // ---- The two Highwaymen (C2 caravan-rest ambush, 2026-09-18) ----
  // Both are NAMED "Highwayman" on purpose (Danny) — the player never learns
  // who they are. They exist ONLY inside the scripted ambush on Orris Fenwick,
  // so they have no overworld sprite and appear in no scene's `npcs`; main.js
  // calls startBattle(['highwayman_a','highwayman_b']) directly. Two ids rather
  // than one repeated, purely so each gets its own portrait.
  // Tuned as a two-on-one the player is FORCED into with no chance to prepare:
  // individually softer than a thornback boar (6hp vs 8) so the pair is a real
  // fight without being a wall for a player who wandered in early.
  // 2026-11-12 balance pass: atk 3->2, dmg 2-3 -> 1-3. C2 sits right above D2, so players walk into this FORCED fight early; at the old numbers a D-row player won ~15%.
  highwayman_a: {
    id: 'highwayman_a',
    name: 'Highwayman',
    portrait: 'assets/images/highwayman_1.png',
    health: 6,
    attack: 2,
    defense: 2,
    speed: 9,
    damage: { min: 1, max: 3 },
    poisonable: true,
    background: 'assets/images/forest_background.jpg',
    // The spoils Danny specified are split across the pair, all at chance 1 so
    // the haul is fixed rather than a roll — this is a scripted set-piece, not
    // a random encounter, and the shield in particular is the reward for it.
    drops: { gold: { min: 6, max: 11 }, loot: [{ id: 'short_sword' }, { id: 'health_potion' }] },
  },
  // 2026-11-12 balance pass: atk 3->2, dmg 2-3 -> 1-3. C2 sits right above D2, so players walk into this FORCED fight early; at the old numbers a D-row player won ~15%.
  highwayman_b: {
    id: 'highwayman_b',
    name: 'Highwayman',
    portrait: 'assets/images/highwayman_2.png',
    health: 6,
    attack: 2,
    defense: 2,
    speed: 8,
    damage: { min: 1, max: 3 },
    poisonable: true,
    background: 'assets/images/forest_background.jpg',
    drops: { gold: { min: 6, max: 11 }, loot: [{ id: 'small_shield' }] },
  },

  // Thornback Boar (C2 Windmarch Grassland, 2026-09-16) — the mid-tier beast
  // the row-C brief always called for, finally real. A heavy grassland charger
  // that killed the Reedwalkers' herd in the night. Sits between the cragclaw
  // (6/2/2) and the rootweaver (10/4/3): tough enough that three of them is a
  // genuine errand at this point in the game, not a chore. Fast for its bulk
  // (speed 10 — it charges), so it usually acts first, and it hits harder than
  // anything else in the D/C outdoors. `poisonable` (flesh and blood, so a
  // spider-fang jab can envenom it); NOT `wood`, so torches don't burn it.
  thornback_boar: {
    id: 'thornback_boar',
    name: 'Thornback Boar',
    portrait: 'assets/images/thornback_boar.png',
    health: 8,
    attack: 3,
    defense: 3,
    speed: 10,
    damage: { min: 2, max: 4 },
    poisonable: true,
    drops: { gold: { min: 6, max: 11 } },
  },

  blight_rat: {
    id: 'blight_rat',
    name: 'Blight Rat',
    portrait: 'assets/images/Blight_Rat.png',
    health: 2,
    attack: 1,
    defense: 1,
    speed: 8, // unspecified by Danny — carried over from the old kobold
    damage: 1,
    poisonable: true, // flesh-and-blood — a spider-fang jab can envenom it
    // Loot on death (2026-07-21). Unified schema: `gold: {min,max}` rolled per
    // enemy + `loot: [{id, chance?, qty?}]` (chance defaults to 1). Weakest
    // foe, so a couple of coins and nothing else. main.js's computeBattleRewards
    // aggregates every defeated enemy's drops into the victory screen.
    drops: { gold: { min: 2, max: 3 } },
  },

  // Cave Bat (D4B woods cave, 2026-07-31) — a flitting cave-dweller that drops
  // on travelers in swarms (an auto-ambush enemy, no overhead sprite; unseen
  // until it strikes). Frail like a blight rat but FAST (high speed → usually
  // acts first) and comes in numbers. Portrait cave_bat.png; no `background`,
  // so its fight uses the scene's battleBackground (the cave backdrop).
  // Necrotic Rat / Necrotic Bat (B1B, the Land of the Dead, 2026-12-05, Danny):
  // the ordinary rat and bat after the green gas has had them. "A little
  // tougher": double the health, +1 attack, 1-2 damage, a slightly fatter purse.
  // Dead flesh, so the Spider Fang's poison does nothing (not poisonable).
  // The Land of the Dead's lab, B1C (2026-12-06, Danny): Gravewrights raise
  // the dead with alchemy and magic. All three sit between the Gloamkin
  // Moonwretch (7/3/2) and Sentinel (12/4/3). The bones aren't flesh, so the
  // Husk and Amalgam can't be poisoned; the Gravewright can.
  gravewright: {
    id: 'gravewright',
    name: 'Gravewright',
    portrait: 'assets/images/gravewright.png',
    health: 11,
    attack: 4,
    defense: 3,
    speed: 10,
    damage: { min: 2, max: 4 },
    poisonable: true,
    drops: { gold: { min: 9, max: 14 }, loot: [{ oneOf: ['health_potion', 'arcana_potion'], chance: 0.3 }] },
  },
  kindled_husk: {
    id: 'kindled_husk',
    name: 'Kindled Husk',
    portrait: 'assets/images/kindled_husk.png',
    health: 8,
    attack: 3,
    defense: 2,
    speed: 9,
    damage: { min: 2, max: 4 },
    drops: { gold: { min: 4, max: 8 }, loot: [{ id: 'graveheart', chance: 0.5 }] },
  },
  ossuary_amalgam: {
    id: 'ossuary_amalgam',
    name: 'Ossuary Amalgam',
    portrait: 'assets/images/ossuary_amalgam.png',
    health: 16,
    attack: 4,
    defense: 4,
    speed: 6,
    damage: { min: 3, max: 5 },
    drops: { gold: { min: 12, max: 18 }, loot: [{ id: 'health_potion', chance: 0.4 }, { id: 'graveheart', chance: 0.5 }] },
  },

  necrotic_rat: {
    id: 'necrotic_rat',
    name: 'Necrotic Rat',
    portrait: 'assets/images/necrotic_rat.png',
    health: 4,
    attack: 2,
    defense: 1,
    speed: 8,
    damage: { min: 1, max: 2 },
    drops: { gold: { min: 3, max: 5 } },
  },
  necrotic_bat: {
    id: 'necrotic_bat',
    name: 'Necrotic Bat',
    portrait: 'assets/images/necrotic_bat.png',
    health: 4,
    attack: 2,
    defense: 1,
    speed: 12,
    damage: { min: 1, max: 2 },
    drops: { gold: { min: 2, max: 4 } },
  },

  cave_bat: {
    id: 'cave_bat',
    name: 'Cave Bat',
    portrait: 'assets/images/cave_bat.png',
    health: 2,
    attack: 1,
    defense: 1,
    speed: 12, // fast/erratic flyer — beats the player's initiative often
    damage: 1,
    poisonable: true,
    drops: { gold: { min: 1, max: 2 } },
  },

  // Cave Spider (D4B woods cave, 2026-07-31) — a skittering cave-dweller that
  // patrols its patch and CHARGES the player on sight (world.js `creature` AI,
  // same as D1's cragclaws), giving up when the player leaves its area. Made
  // CONSIDERABLY TOUGHER 2026-07-31 (Danny): 4→7 hp, atk 2→3, def stays 2 (not
  // 3 — def 3 makes low-attack players whiff too much, per the cragclaw note),
  // dmg 1-2 → 2-3. Three of them roam D4B, so they're a real hazard now. Drops
  // a **spider fang 30% of the time** (a poison item — see items.js).
  cave_spider: {
    id: 'cave_spider',
    name: 'Cave Spider',
    portrait: 'assets/images/cave_spider.png',
    health: 7,
    attack: 3,
    defense: 2,
    speed: 10,
    damage: { min: 2, max: 3 },
    poisonable: true,
    // Gold 5-9 (avg 7) so a now-tougher-than-a-cragclaw spider pays like one,
    // plus its 30% Spider Fang (2026-07-31 economy pass).
    drops: { gold: { min: 4, max: 7 }, loot: [{ id: 'spider_fang', chance: 0.30 }] },
  },

  // The Bramblekin toll-camp (D4, 2026-07-11). Both share +2 attack / +2
  // defense; the Chief hits harder and has more health. damage is a
  // {min,max} range (1d4 / 1d4+1) rolled by battle.rollDamage(). speed is
  // below the player's 11 so the player generally acts first — Bramblekin a
  // touch slower than the Chief.
  bramblekin: {
    id: 'bramblekin',
    name: 'Bramblekin',
    portrait: 'assets/images/Bramblekin.png',
    health: 3,
    attack: 2,
    defense: 2,
    speed: 6,
    damage: { min: 1, max: 4 }, // 1d4
    background: 'assets/images/bramblekin_camp.jpg', // battle backdrop (2026-07-22)
    wood: true, // thorn/bramble body — catches fire from a torch (see main.js)
    drops: { gold: { min: 3, max: 6 }, loot: [{ id: 'health_potion', chance: 0.2 }] },
  },

  // Bramblekin Chief — MADE SIGNIFICANTLY HARDER 2026-09-23 (Danny: bring him
  // up toward Ysra Nine-Shells / the Cragclaw Queen's tier — he'd been a
  // pushover at 5hp/atk2/def2 despite being the camp's named boss). New block
  // sits right between the Queen (12/3/3) and Ysra (15/4/3), matching Ysra's
  // attack/defense exactly and landing his damage between the two:
  // 2026-11-12 balance pass: hp 14->13, dmg 3-6 -> 2-5, summons every 4th turn (was 3rd). He is met in the D row; at the old numbers a short-sword player in full leather won ~8%. Now ~31% (short sword) / ~85% (longsword); the favor quest stays the easy way past.
  bramblekin_chief: {
    id: 'bramblekin_chief',
    name: 'Bramblekin Chief',
    portrait: 'assets/images/Bramblekin_Chief.png',
    health: 13,
    attack: 4,
    defense: 3,
    speed: 8,
    damage: { min: 2, max: 5 },
    // He calls guards in mid-fight now (2026-09-23), same summon mechanic as
    // Ysra Nine-Shells (main.js's takeEnemyTurn/MAX_BATTLE_ENEMIES already
    // handle this generically — no engine change needed, just this field):
    // every 3rd turn HE personally takes, a fresh Bramblekin joins the fight
    // (if the roster has room under the existing 3-enemy cap). Pool of one
    // on purpose — it's always a rank-and-file guard coming to his aid, never
    // another Chief.
    summon: { every: 4, pool: ['bramblekin'] },
    background: 'assets/images/bramblekin_camp.jpg', // battle backdrop (2026-07-22)
    wood: true, // thorn/bramble body — flammable
    // Gold bumped 8-14 -> 12-20 to pay like the tougher fight this now is
    // (between the Queen's 11-19 and Ysra's 17-26). Vitality potion (2026-09-11,
    // Danny: he guards the toll-camp and is the closest thing it has to a
    // 'king') stays a guaranteed drop, on top of the health/magic-potion chances.
    drops: { gold: { min: 12, max: 20 }, loot: [{ id: 'health_potion', chance: 0.5 }, { id: 'magic_potion', chance: 0.2 }, { id: 'vitality_potion', chance: 1 }] },
  },

  // Cragclaw (D1 beach, 2026-07-25) — a snapping crab-thing that mills about
  // the sand and CHARGES the player on sight (world.js creature aggro; see
  // main.js's pendingAggro). Two of them roam D1. Individually beatable by a
  // fresh player but with real bite, and there are two, so they're a genuine
  // hazard. 1v1 per encounter.
  cragclaw: {
    id: 'cragclaw',
    name: 'Cragclaw',
    portrait: 'assets/images/cragclaw.png',
    // HP 3->6 (2026-07-25); defense 3->2 (2026-07-26) — def 3 made a low-attack
    // player whiff ~57% of swings, so the fights read as a grind rather than a
    // threat. HP 6 keeps them meaty (2× a bramblekin); the Queen stays the def-3
    // wall. Drops a fatter purse + a chance at fishing bait.
    health: 6,
    attack: 2,
    defense: 2,
    speed: 9,
    damage: { min: 1, max: 2 },
    background: 'assets/images/beach_background.jpg', // battle backdrop (2026-07-25)
    poisonable: true,
    drops: { gold: { min: 4, max: 8 }, loot: [{ id: 'fishing_bait', chance: 0.50 }] },
  },

  // Cragclaw Queen (D1B cave, 2026-07-26) — the big one guarding Calder's
  // stashed gold. **The boss of level D** (Danny): kept deliberately tough
  // (12hp, atk3/def3, no elemental weakness) so a fresh-off-the-beach player
  // CAN'T take her first try — she's a "come back fully geared + potion-stocked"
  // fight, not a wall you can never beat. Do NOT soften her much.
  // 2026-11-12 balance pass: hp 12->13, dmg 2-4 -> 2-5. Simulated ~17% for a lightly geared D-row player, ~65% with armor+hood+shield, ~95% with a longsword: still a come-back-geared fight.
  cragclaw_queen: {
    id: 'cragclaw_queen',
    name: 'Cragclaw Queen',
    portrait: 'assets/images/queen_cragclaw.png',
    health: 13,
    attack: 3,
    defense: 3,
    speed: 8,
    damage: { min: 2, max: 5 },
    background: 'assets/images/beach_background.jpg', // battle backdrop (cragclaw kin -> beach, per Danny)
    poisonable: true,
    // No vitality-potion drop (2026-07-26, Danny): vitality is permanent, so its
    // count is deliberately limited to fixed placements (the D1B chest + the
    // apothecary's stock), not random loot. ALWAYS drops her eggs (2026-07-31,
    // Danny) — a basic curio that does nothing yet.
    drops: { gold: { min: 11, max: 19 }, loot: [{ id: 'queen_cragclaw_eggs', chance: 1 }, { id: 'fishing_bait', chance: 0.50 }] }, // bait added 2026-10-10
  },

  // Mireman (D1, 2026-07-25) — an unseen bog-thing that rises from the mire
  // when the player wanders too close (a hidden proximity ambush, exactly like
  // the D4 Rootweavers). Tougher than a cragclaw: a threatening early fight,
  // but not the Rootweaver's "flee-only" wall.
  // 2026-11-12 balance pass: hp 5->4, def 2->1 (playtesters: 'hard to hit, harder than they should be'). The ship packs come in pairs and C1 is reachable straight from D1; a pair now beats an early-D player ~68% of the time (was ~47%).
  mireman: {
    id: 'mireman',
    name: 'Mireman',
    portrait: 'assets/images/mireman.png',
    health: 4,
    attack: 1, // was 2 — softened 2026-09-11 (Danny: "a little too tough... make their attacks 1 point weaker" -- this LOWERS THE MIREMAN'S OWN hit chance against the player, not the player's chance to hit it)
    defense: 1,
    speed: 7,
    damage: { min: 1, max: 2 }, // was {1,3} then {0,2} -- Danny asked for 1-2 specifically (a landed hit still stings a little, never a true 0)
    background: 'assets/images/beach_background.jpg', // battle backdrop (2026-07-25)
    poisonable: true,
    drops: { gold: { min: 3, max: 7 }, loot: [{ id: 'health_potion', chance: 0.25 }, { id: 'fishing_bait', chance: 0.50 }] }, // bait added 2026-10-10
  },

  // Mireman King (C1D, the Maiden's Grace bottom deck, 2026-11-12) — the
  // thing that sank the ship. A towering bog-sovereign with a gold trident,
  // the C-row's other mini-boss alongside Ysra. Calls a Mireman up out of the
  // bilge every 3rd turn he takes (the Ysra/Chief `summon` mechanic, capped by
  // MAX_BATTLE_ENEMIES, so at most two join a fight). Simulated: ~50% for a
  // C-row player with a longsword, armor, hood and shield (about Ysra's tier);
  // ~5% with a short sword. Mara's Cutlass, which she hands over on this very
  // deck, is +2 against him and his miremen (bonusDamageVs): ~70% with it.
  mireman_king: {
    id: 'mireman_king',
    name: 'Mireman King',
    portrait: 'assets/images/mireman_king.png',
    health: 26, // 2026-11-23 (Danny: a little tougher): 20 -> 26, damage 2-6 -> 3-6
    attack: 4,
    defense: 3,
    speed: 8,
    damage: { min: 3, max: 6 },
    summon: { every: 3, pool: ['mireman'] },
    poisonable: true,
    drops: { gold: { min: 20, max: 30 }, loot: [{ id: 'trident', chance: 1 }, { id: 'health_potion', chance: 1, qty: 2 }, { id: 'magic_potion', chance: 0.5 }, { id: 'fishing_bait', chance: 1 }] },
  },

  // Rootweaver (D4 shortcut ambushes, 2026-07-11) — a deliberate "too tough
  // for now" wall: solid HP + hard hits so a fresh player (5 HP, atk1/def1)
  // can't grind it down before dying, and is meant to FLEE. Not absurd though
  // — atk4/def3/10hp, not a raid boss — so it becomes beatable later with real
  // gear. Damage softened over time: 2–8 → 2–5 → 1–3 (2026-07-23).
  rootweaver: {
    id: 'rootweaver',
    name: 'Rootweaver',
    portrait: 'assets/images/rootweaver.png',
    health: 10,
    attack: 4,
    defense: 3,
    speed: 9,
    damage: { min: 2, max: 5 }, // softened 2-8 -> 2-5 -> 1-3, then RESTORED to 2-5 on 2026-09-20:
    // at 1-3 it had the lowest per-turn output of any mid-tier foe while
    // carrying the fattest purse, so the designed "flee for now" wall had
    // stopped reading as one at all.
    background: 'assets/images/forest_background.jpg', // battle backdrop (2026-07-22)
    wood: true, // living wood — a torch sets it ablaze (see main.js)
    // Loot on death (2026-07-17, reworked 2026-07-21 to the unified schema):
    // the heart (the Bramblekin Chief's proof for safe passage, guaranteed) +
    // the fattest purse of any foe, befitting the toughest fight. `ensnare:
    // true` makes the first flee attempt against it fail (see playerFlee).
    // Heart guaranteed; no vitality-potion drop (2026-07-26 — vitality is
    // permanent, kept to fixed placements only).
    drops: { gold: { min: 14, max: 23 }, loot: [{ id: 'rootweaver_heart', chance: 1 }] },
    ensnare: true,
  },

  // Ysra Nine-Shells (C1B sea cave, 2026-09-10) — the "Drownweft of the
  // Hollow Tide" locals whisper about (see her Drownweft warning/refusal in
  // c1.js's Aldous/Senna chatter). A real boss fight, comparable in weight to
  // the Rootweaver/Cragclaw Queen but with her own profile: less raw HP than
  // the Rootweaver, hits a little harder, and considerably faster (a "quick,
  // vicious hag" rather than a "slow, crushing wall"). Not poisonable — she's
  // no flesh-and-blood beast for a fang to envenom.
  //
  // `summon` (2026-09-10, new mechanic): every 3rd attack turn she spends her
  // turn calling up a Cave Bat or Blight Rat to fight alongside her instead of
  // striking — see main.js's takeEnemyTurn/MAX_BATTLE_ENEMIES. If the battle's
  // already full (that cap), she just attacks normally that turn instead.
  //
  // Loot: a fat purse (bigger than either existing boss's, befitting a proper
  // late-game fight) and Ysra's Staff — guaranteed, since it's the whole point
  // of the fight (see items.js — it's a valuable, CURSED off-hand weapon).
  // 2026-11-12 balance pass: hp 15->19, dmg 2-5 -> 2-6. With a longsword she went down ~88% of the time in ~9 rounds, too easy for a named boss; now ~55% in ~10 rounds, using 2-3 potions.
  ysra_nineshells: {
    id: 'ysra_nineshells',
    name: 'Ysra Nine-Shells',
    portrait: 'assets/images/ysra_nineshells.png',
    health: 19,
    attack: 4,
    defense: 3,
    speed: 10,
    damage: { min: 2, max: 6 },
    summon: { every: 3, pool: ['cave_bat', 'blight_rat'] },
    background: 'assets/images/cave_background.jpg',
    drops: { gold: { min: 17, max: 26 }, loot: [{ id: 'staff', chance: 1 }] },
  },

  // ---- The Gloamkin (Temple of Aeluna, C3B-C3D, 2026-10-15) ----
  // Aeluna's temple elves, rotted over centuries in the dark by the thing the
  // Lakewarden won't name: ash-gray skin, decayed moon-and-sun armor, and
  // polearms. The toughest regular foes so far, tuned by simulation against a
  // player who has explored the D and C rows (attack 2, defense 3-4, a
  // longsword, ~10 HP, a few potions): a lone Moonwretch is a sure win, a lone
  // Sentinel ~90-98%, a Moonwretch+Sentinel pair ~60-85%, so potions matter.
  // All flesh, so `poisonable`; none are `wood`.
  gloamkin_moonwretch: {
    id: 'gloamkin_moonwretch',
    name: 'Gloamkin Moonwretch',
    portrait: 'assets/images/gloamkin_moonwretch.png',
    health: 7,
    attack: 3,
    defense: 2,
    speed: 11, // feral and quick — out-paces the other Gloamkin
    damage: { min: 2, max: 4 },
    poisonable: true,
    drops: { gold: { min: 6, max: 10 }, loot: [{ id: 'health_potion', chance: 0.15 }] },
  },
  gloamkin_sentinel: {
    id: 'gloamkin_sentinel',
    name: 'Gloamkin Sentinel',
    portrait: 'assets/images/gloamkin_sentinel.png',
    health: 12,
    attack: 4,
    defense: 3,
    speed: 7, // heavy armor, slow
    damage: { min: 2, max: 5 },
    poisonable: true,
    drops: { gold: { min: 10, max: 16 }, loot: [{ id: 'health_potion', chance: 0.3 }, { id: 'magic_potion', chance: 0.15 }] },
  },
  // Morrowvane, the Eclipsed — the temple's sub-boss and the hardest fight in
  // the game so far (Danny). Stronger than Ysra (15/4/3) and the Bramblekin
  // Chief (14/4/3): a well-equipped player wins about 4 in 10 attempts in
  // simulation without enchantments, so it is meant to take a retry or a
  // better plan (Venomous/Ensnaring weapons, a full potion belt). Calls a
  // Moonwretch out of the dark every 5th turn he takes (the Ysra/Chief summon
  // mechanic, capped by MAX_BATTLE_ENEMIES).
  // 2026-11-12 balance pass: hp 21->25. With the hit-bonus change and full Coldforge he fell ~80% of the time; now ~64% with full Coldforge, ~38% with half.
  morrowvane: {
    id: 'morrowvane',
    name: 'Morrowvane, the Eclipsed',
    portrait: 'assets/images/Morrowvane_the_Eclipsed.png',
    health: 25,
    attack: 5,
    defense: 3,
    speed: 9,
    damage: { min: 3, max: 5 },
    summon: { every: 5, pool: ['gloamkin_moonwretch'] },
    poisonable: true,
    drops: { gold: { min: 35, max: 50 }, loot: [{ id: 'vitality_potion', chance: 1 }, { id: 'health_potion', chance: 1, qty: 2 }] },
  },

  // ---- The Emberhold (B4C-B4F, 2026-11-20) ----
  // Every foe down here is a FIRE creature (`fire: true`): its hits are fire
  // damage, cut by 1 per Coldforge piece worn (main.js damagePlayer), and the
  // Mireman King's Trident and Nythsurge do extra against it. Damage is set
  // high on purpose: through full Coldforge + a shield (5 soaked) a royal's
  // 7-11 lands as 2-6; through leather it lands as 6-10 and kills in two hits.
  // Rebalanced 2026-11-20 (round 6, Danny's numbers): damage lowered so a
  // full Coldforge set (4 fire soaked) + shield can shrug most hits off
  // entirely, which Danny accepted. Vargoth 25hp, Sythra 22hp / attack 5.
  // Every Emberhold foe drops gold scaled to difficulty and has a chance of
  // ONE health-or-magic potion (`oneOf` loot, main.js computeBattleRewards):
  // Emberwisp 10%, Cinderwing 20%, Stalker 35%, Brute 50%, Vargoth 65%,
  // Sythra 75%, Kazharoth 100%.
  // Simulated win rates (mirrors main.js; potions used when low):
  //                 trident+CF   same, 10hp  +leather  leather   full CF  full CF  full CF+
  //                 helm+boots   3 potions   +shield   +LS,      +LS      +trident trident
  //                 8hp,1 potion                       no CF                      +Nythsurge
  //  2 Cinderwings      78%         90%        99%       37%      100%     100%     100%
  //  Stalker            68%         92%        99%       32%      100%     100%     100%
  //  Brute              20%         37%        80%        6%      100%     100%     100%
  //  Vargoth            14%         31%        70%        2%      100%     100%     100%
  //  Sythra             14%         28%        57%        2%       99%     100%     100%
  //  Kazharoth           1%          1%         5%        0%       19%      70%      85%
  // Demons and slag-things, so none are `poisonable`.
  // Fights ON since 2026-11-20 (round 3): Slagkin are roaming creatures,
  // Cinderwings/Emberwisps come from B4C/B4D ambushes and Kazharoth's summons,
  // and the royals' conversations always end in a fight (main.js
  // buildDemonRoyalDialog / fightDemonRoyal).
  cinderwing: {
    id: 'cinderwing',
    name: 'Cinderwing',
    portrait: 'assets/images/cinderwing.png',
    health: 6,
    attack: 3,
    defense: 2,
    speed: 12, // a bat: nearly always acts first
    damage: { min: 4, max: 6 },
    fire: true,
    drops: { gold: { min: 4, max: 7 }, loot: [{ oneOf: ['health_potion', 'magic_potion'], chance: 0.2 }] },
  },
  emberwisp: {
    id: 'emberwisp',
    name: 'Emberwisp',
    portrait: 'assets/images/emberwisp.png',
    health: 4,
    attack: 2,
    defense: 1,
    speed: 10,
    damage: { min: 3, max: 5 },
    fire: true,
    drops: { gold: { min: 2, max: 4 }, loot: [{ oneOf: ['health_potion', 'magic_potion'], chance: 0.1 }] },
  },
  // A lesser Sythra: quick and hard-hitting, lightly armored.
  slagkin_stalker: {
    id: 'slagkin_stalker',
    name: 'Slagkin Stalker',
    portrait: 'assets/images/slagkin_stalker.png',
    health: 14,
    attack: 4,
    defense: 3,
    speed: 10,
    damage: { min: 5, max: 7 },
    fire: true,
    drops: { gold: { min: 10, max: 16 }, loot: [{ oneOf: ['health_potion', 'magic_potion'], chance: 0.35 }, { id: 'embercore', chance: 0.5 }] },
  },
  // A lesser Vargoth: slow, heavy, hard to hurt.
  slagkin_brute: {
    id: 'slagkin_brute',
    name: 'Slagkin Brute',
    portrait: 'assets/images/slagkin_brute.png',
    health: 22,
    attack: 3,
    defense: 5,
    speed: 6,
    damage: { min: 6, max: 8 },
    fire: true,
    drops: { gold: { min: 14, max: 20 }, loot: [{ oneOf: ['health_potion', 'magic_potion'], chance: 0.5 }, { id: 'embercore', chance: 0.5 }] },
  },
  // The royal family. Vargoth has the higher defense, Sythra the higher
  // attack, Kazharoth tops both. Each drops a fat purse, a potion and their
  // own regalia (items.js).
  vargoth_ashcleaver: {
    id: 'vargoth_ashcleaver',
    name: 'Vargoth Ashcleaver',
    portrait: 'assets/images/vargoth_ashcleaver.png',
    health: 55, // 45 -> 55 (2026-12-21, Danny)
    royal: true, // Emberhold royal: big centred battle portrait (ui renderBattleEnemies)
    attack: 4,
    defense: 6,
    speed: 7,
    damage: { min: 6, max: 9 },
    fire: true,
    drops: { gold: { min: 40, max: 55 }, loot: [{ id: 'vargoth_sword', chance: 1 }, { oneOf: ['health_potion', 'magic_potion'], chance: 0.65 }] },
  },
  sythra_embercoil: {
    id: 'sythra_embercoil',
    name: 'Sythra Embercoil',
    portrait: 'assets/images/sythra_embercoil.png',
    health: 52, // 42 -> 52 (2026-12-21, Danny)
    royal: true, // Emberhold royal: big centred battle portrait (ui renderBattleEnemies)
    attack: 5,
    defense: 4,
    speed: 11,
    damage: { min: 7, max: 10 },
    fire: true,
    drops: { gold: { min: 45, max: 60 }, loot: [{ id: 'sythra_spear', chance: 1 }, { oneOf: ['health_potion', 'magic_potion'], chance: 0.75 }] },
  },
  // Every turn he takes, a 50% chance he calls an Emberwisp or a Cinderwing
  // instead of attacking (`summon.chance`, main.js takeEnemyTurn; still capped
  // by MAX_BATTLE_ENEMIES).
  // Queen Morvessa (B1E, 2026-12-14): the Land of the Dead's queen, fought at the
  // coffin once the crystal barrier is down. Kazharoth's tier, a little less
  // armour; summons Kindled Husks and Ossuary Amalgams (40% a turn, roster cap 3).
  queen_morvessa: {
    id: 'queen_morvessa',
    name: 'Queen Morvessa',
    portrait: 'assets/images/queen_morvessa.png',
    health: 55,
    royal: true, // big centred battle portrait, summons either side
    attack: 6,
    defense: 6,
    speed: 10,
    damage: { min: 5, max: 9 },
    summon: { chance: 0.4, pool: ['kindled_husk', 'ossuary_amalgam'], line: 'Morvessa spreads her hands, and a {name} claws its way up out of the floor!' },
    drops: { gold: { min: 120, max: 160 }, loot: [{ id: 'arcana_potion', chance: 1 }, { id: 'vitality_potion', chance: 1 }, { id: 'morvessas_diadem', chance: 1 }] },
  },
  kazharoth_unburnt: {
    id: 'kazharoth_unburnt',
    name: 'Kazharoth the Unburnt',
    portrait: 'assets/images/kazharoth_unburnt.png',
    health: 50,
    royal: true, // Emberhold royal: big centred battle portrait (ui renderBattleEnemies)
    attack: 6,
    defense: 7,
    speed: 10,
    damage: { min: 5, max: 10 },
    fire: true,
    summon: { chance: 0.5, pool: ['emberwisp', 'cinderwing'], line: 'Kazharoth raises a lazy hand — a {name} answers from the flames!' },
    drops: { gold: { min: 100, max: 130 }, loot: [{ id: 'kazharoth_crown', chance: 1 }, { id: 'scythe_of_kazharoth', chance: 1 }, { oneOf: ['health_potion', 'magic_potion'], chance: 1 }] },
  },
};
