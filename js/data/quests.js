// Quest catalog — definitions for every quest in the game (id -> {name,
// description}). Quest *state* (which quests the player has, and their
// status) lives in js/main.js's `quests` array ([{id, status}], status one
// of 'active'/'completed'/'failed') and is mutated only via startQuest()
// and completeQuest().

export default {
  vegetable_delivery: {
    id: 'vegetable_delivery',
    name: 'Vegetable Delivery',
    // Description is rewritten per leg by main.js's syncMirelleQuestText().
    description: 'Carry a crate of vegetables from Mirelle’s farm to the tavern in Millmere.',
  },
  // The Maiden's Grace's lockbox (C1, 2026-09-13) — replaces the earlier
  // c1_salvage/c1_memorial pair (Roderick's cargo-cataloguing quest and
  // Wynne's memorial for the unrelated "Gull's Regret" wreck) with one
  // unified quest tied to the ship/miremen story already in C1C/C1D.
  // Offered by EITHER Roderick Vane or Wynne Ashcombe —
  // mutually exclusive at accept time (see main.js's lockboxAcceptedFrom) —
  // but who the lockbox is ultimately GIVEN to (lockboxGivenTo) is a
  // separate, later choice, independent of who it was accepted from. See
  // main.js's buildRoderickDialog/buildWynneDialog for the full branching.
  // 2026-11-23 (Danny): the shared c1_lockbox quest is split into TWO quests,
  // one per quest-giver. Giving the lockbox to one fails the other if it was
  // accepted. Old saves' c1_lockbox is migrated in main.js's loadGame.
  c1_lockbox_crown: {
    id: 'c1_lockbox_crown',
    name: 'The Crown’s Lockbox',
    description: 'Roderick Vane wants the Maiden’s Grace’s sealed lockbox recovered from the hold and brought to him. It belongs to the Crown, however much Tidewrack could use it.',
  },
  c1_crown_coin: {
    id: 'c1_crown_coin',
    name: 'The Crown’s Coin',
    description: 'Roderick Vane trusted you with a bag of a hundred gold crowns. Carry it to the king’s counting house in Kingsreach and hand it to Edmund Fairlock.',
  },
  c1_lockbox_wynne: {
    id: 'c1_lockbox_wynne',
    name: 'For the Crew’s Families',
    description: 'Wynne Ashcombe, priestess of Aeluna, asked you to bring her the Maiden’s Grace’s sealed lockbox so its contents can go to the families of the lost crew.',
  },
  // Garrick Hollowmast (C1, 2026-11-23): find his wife, Captain Mara Hollowmast.
  c1_find_mara: {
    id: 'c1_find_mara',
    name: 'The Captain of the Maiden’s Grace',
    description: 'Garrick Hollowmast believes his wife, Captain Mara Hollowmast, may still be alive aboard the Maiden’s Grace. Search the ship for any trace of her.',
  },
  // The Reedwalkers' thornback boars (C2, 2026-09-16). Completion is NOT an
  // item turn-in like most quests here — it's a live headcount: Tovan's
  // turn-in option only appears once every npc in C2 with
  // enemyId 'thornback_boar' is `defeated` (see main.js's thornbacksLeft()).
  c2_thornbacks: {
    id: 'c2_thornbacks',
    name: 'Beasts on the Windmarch',
    description: 'Thornback boars came out of the open ground north of the road and killed all but one of Tovan and Nera Reedwalker\u2019s thrumhorns. Kill the three of them before they take the last one.',
  },
  barn_rat: {
    id: 'barn_rat',
    name: 'Rat in the Barn',
    description: 'Brenna asked you to clear the blight rat out of the Old Barn.',
  },
  rare_fish: {
    id: 'rare_fish',
    name: 'The Moonscale Trout',
    description: 'Darius lent you his rod to land the rare Moonscale Trout. You’ll want bait — the general store sells it.',
  },
  rootweaver_favor: {
    id: 'rootweaver_favor',
    name: 'The Chief’s Bargain',
    description: 'The Bramblekin Chief will grant safe passage through his camp in exchange for the heart of a rootweaver from the surrounding woods.',
  },
  elowen_offering: {
    id: 'elowen_offering',
    name: 'The Hearthlight Offering',
    description: 'Elowen, the temple priestess, asked you to bring a fresh loaf of bread from the bakery to lay as a shrine offering.',
  },
  osric_boot: {
    id: 'osric_boot',
    name: 'One Man’s Treasure',
    description: 'Osric the hermit wants an old boot — the kind you fish out of a pond. He swears it’s worth a fortune to him.',
  },
  sorcha_ore: {
    id: 'sorcha_ore',
    name: 'Iron for the Forge',
    description: 'Sorcha the blacksmith is short on iron. Bring her a chunk of metallic ore and she’ll forge a longsword worth buying.',
  },
  mara_belongings: {
    id: 'mara_belongings',
    name: 'Waylaid on the Road',
    description: 'Mara Vellorne and her companion Vozhik were ambushed by bramblekin in the woodland clearing and robbed. Recover their stolen belongings — a royal summons among them — from the thieves.',
  },
  calder_keepsake: {
    id: 'calder_keepsake',
    name: 'More Precious Than Gold',
    description: 'Calder Rusk asked you to recover something from the wreck of the Gull’s Regret — he wouldn’t say what, only that it’s worth more to him than all his hidden gold.',
  },
  perrin_feast: {
    id: 'perrin_feast',
    name: 'A Feast for Tidewrack',
    description: 'Perrin wants to lift Tidewrack’s spirits with his famous stew. Bring him Cragclaw eggs and a Crimson Sailback.',
  },
  toby_net: {
    id: 'toby_net',
    name: 'Something in the Water',
    description: 'Something tore through Toby Farrow’s net and his whole catch got away. Bring him three sea bass so Tidewrack has something to eat.',
  },
  // Lily Farrow's lost gull (2026-09-10) — replaces the old plain-gold
  // "flash of grey and white" collectible with a real quest: a feather trail
  // across the village leads to a small cave (C1B) where the gull itself
  // waits. See main.js's buildLilyDialog/applyResponseEffect (lilyAccept/
  // lilyGiveUp/lilyKeepLooking/lilyTurnIn) for the full branching dialogue.
  c1_lily_gull: {
    id: 'c1_lily_gull',
    name: 'A Gull Gone Missing',
    description: 'Lily Farrow’s pet gull has been missing for two days. Find her — dead or alive — and bring word back to Lily.',
  },
  // Started by showing Orris Fenwick the mysterious rock (C2, 2026-09-20) —
  // the reward for finishing Lily's gull hunt. He can bind hearts, fangs and
  // ore, cannot read this at all, and says those two facts sitting together
  // are what make it worth the trip. NO turn-in exists yet: Kingsreach is
  // overworld B3, which isn't built, so this stays active as a northward pull.
  // Wire the completion to whoever ends up reading it there.
  // Matthias Hazelden (C3, 2026-10-10). State-built dialogue in main.js
  // (buildMateoDialog). Turn in ten chestnuts for an Arcana Potion.
  // Kenric's pastry for Adaline (D2, 2026-11-11).
  kwame_pastry: {
    id: 'kwame_pastry',
    name: 'A Pastry for Adaline',
    description: 'Kenric the baker of Millmere is sweet on Adaline Beaumont and wants to bake her his famous honey-cream pastry, but he has no eggs. Bring him an egg, then carry the pastry to Adaline.',
  },
  mateo_chestnuts: {
    id: 'mateo_chestnuts',
    name: 'Ten Chestnuts for Matthias',
    description: 'Matthias Hazelden of Hallowmere Forest wants ten chestnuts, and will explain why at any length you allow.',
  },
  // Roderick Vane (C1, 2026-10-12): giving him the Maiden's Grace lockbox
  // starts this. Kingsreach (overworld B3) isn't built, so it stays active as a
  // northward pull — complete it at the counting house when the city exists.
  kingsreach_counting_house: {
    id: 'kingsreach_counting_house',
    name: 'Settling Accounts',
    description: 'Roderick Vane has sent the Maiden\u2019s Grace lockbox on to the Crown. Call in at the king\u2019s counting house in Kingsreach, the city under the castle walls, and let them know the debt has been settled.',
  },
  // Mara Vellorne (C4, 2026-10-13): offered when her quest ends, either way.
  visit_the_king: {
    id: 'visit_the_king',
    name: 'An Audience with the King',
    description: 'King Aldric summoned Mara Vellorne of Vaelanor to Aldermoor, but the Bramblekin waylaid her on the road. She has asked you to go north to Kingsreach, the city under the castle walls, and see the king in her place.',
  },
  kingsreach_rock: {
    id: 'kingsreach_rock',
    name: 'A Stone Without a Name',
    description: 'Orris Fenwick can bind almost anything to a blade, and cannot read the strange rock at all — which he says is the remarkable part. Take it north to Kingsreach, the city under the castle walls, and find someone who knows what it is.',
  },
  // Durgan Coldforge (B3) forges the rest of his armor from your ore (2026-11-06).
  coldforge_gauntlets: {
    name: 'Ore for the Gauntlets',
    description: 'Durgan Coldforge will forge Coldforge Gauntlets if you bring him 3 chunks of metallic ore.',
  },
  coldforge_brigandine: {
    name: 'Ore for the Brigandine',
    description: 'Durgan Coldforge will forge a Coldforge Brigandine if you bring him 3 more chunks of metallic ore.',
  },
  // West Kingsreach (B1, 2026-11-19): Tamsin's horses.
  b1_horse_treats: {
    name: 'Treats for the Stable',
    description: 'Tamsin Brackenhorn’s horses are fussy. Give Baron an apple, Biscuit a carrot and Pewter some wheat, then tell Tamsin.',
  },
  // Cairnfolk Cave (B4B, 2026-11-17): Ketta Slatebrook's bridge.
  b4b_bridge: {
    name: 'Mending the Span',
    description: 'Someone took apart the bridge over the chasm in Cairnfolk Cave a hundred years ago and scattered the parts through the tunnels below: the winch gear, the iron pins and the haul rope. Ketta Slatebrook wants it working again, just in case. Find all three and bring them back to her.',
  },
  // Millmere's graveyard (D2, 2026-11-24): Osric Graymantle's ghost. Left
  // unfinished on purpose (Danny will finish it): no turn-in exists yet, and
  // the quest text never says who "her" is.
  osric_locket: {
    name: 'A Locket for “Her”',
    description: 'In Millmere’s graveyard, the restless spirit of Osric Graymantle pressed a cold silver locket into your hands and begged you to give it to “her.” Only “her.” He could not say who “she” is, only that neither of them can rest apart.',
  },
  // Rodrigo Valdane (B1, 2026-12-02). Starts when the player lets him keep the
  // first demon-royal weapon; completes when he has all three. He doesn't know
  // what they are, so the text never names them.
  rodrigo_strange_weapons: {
    name: 'Strange Weapons',
    description: 'Rodrigo Valdane has never seen anything like the cursed weapon you showed him, and he’s sure he can forge something remarkable out of it. Bring him any more strange, cursed weapons you find.',
  },
};
