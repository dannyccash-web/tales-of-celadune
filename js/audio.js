// Soundtrack manager. One track plays at a time; switching tracks cross-fades.
// Browsers block audio before the first user gesture — play() fails silently,
// and the caller can retry on a gesture (see main.js).

export const TRACKS = {
  theme: 'assets/audio/celadune_theme.mp3',
  overworld: 'assets/audio/celadune_overworld.mp3',
  battle: 'assets/audio/celadune_battle.mp3',
  cave: 'assets/audio/celadune_cave.mp3',
  // Per-scene custom tracks (2026-09-09) — a scene opts in via its own
  // `music: '<TRACKS key>'` field (see main.js's sceneMusicTrack(), which
  // looks the key up here instead of falling back to the generic overworld
  // theme). C1 Tidewrack Harbor is the first scene to use one.
  c1: 'assets/audio/Salt Air Lullaby.mp3',
  // D2 Millmere (2026-09-11, Danny) — its own daytime village theme instead
  // of the generic overworld track.
  d2: 'assets/audio/Pastoral Morning.mp3',
  // B3 Kingsreach (2026-11-05, Danny).
  b3: 'assets/audio/Market near the Castle.mp3',
  // Inside the King's Castle (B2B-B2D, 2026-12-19, Danny).
  castle: 'assets/audio/The Kings Solemn March.mp3',
};

export const SFX = {
  door: 'assets/audio/dragon-studio-open-door-stock-sfx-454246.mp3',
  // Iron gates swinging open (2026-12-05, Danny's clip).
  gate: 'assets/audio/freesound_community-opening-gate1-58754.mp3',
  // Fast travel (2026-10-10): plays the moment the player confirms a
  // destination in Menu > Map, as the screen starts fading to black.
  teleport: 'assets/audio/universfield-magic-teleport-whoosh-352764.mp3',
  footsteps: 'assets/audio/universfield-footsteps-walking-278819.mp3',
  // Gold change, health decrease, item given/received — each fires from one
  // centralized place in main.js (addGold/damagePlayer/addItem/removeItem)
  // rather than at every individual call site, so any future gold/health/
  // item source gets the sound for free.
  gold: 'assets/audio/alexzavesa-clinking-coins-7-468427.mp3',
  hurt: 'assets/audio/freesound_community-male_hurt7-48124.mp3',
  item: 'assets/audio/freesound_community-open-bag-sound-39216.mp3',
  // The universal "can't / not available / denied" sound (2026-07-21, Danny) —
  // plays whenever the player tries something they can't: a locked door, an
  // unaffordable purchase, fishing with no rod/bait, tossing a coin with an
  // empty purse, etc. Replaced the old dedicated locked-door clip.
  denied: 'assets/audio/universfield-negative-notification-132470.mp3',
  questAdded: 'assets/audio/universfield-logo-reveal-199582.mp3',
  questComplete: 'assets/audio/tithuh-successful-accepted-reward-523721.mp3',
  cast: 'assets/audio/spinopel-fishing-rod-whoosh-411640.mp3',
  catch: 'assets/audio/tithuh-successful-accepted-reward-523721.mp3',
  // Battle impact SFX (2026-07-21). punch = a landed weapon/item hit (player
  // or enemy); magic = an elemental/magical impact (the torch's fire burn, and
  // future spells); miss = a whiffed swing; enemyDeath = an enemy dissolving.
  punch: 'assets/audio/universfield-punch-03-352040.mp3',
  magic: 'assets/audio/rescopicsound-elemental-magic-spell-impact-outgoing-228342.mp3',
  // Queen Morvessa's cackle (2026-12-14): the coffin opening, and her voice.
  cackle: 'assets/audio/freesound_community-the-cackle-45693.mp3',
  // Spell sounds (2026-11-06): Vaelward on cast and on every blow it turns
  // back; Nythsurge on cast.
  spellWind: 'assets/audio/yodguard-wind-magic-1-378628.mp3',
  spellWater: 'assets/audio/yodguard-water-magic-1-378619.mp3',
  miss: 'assets/audio/floraphonic-near-miss-swing-whoosh-16-233440.mp3',
  enemyDeath: 'assets/audio/freesound_community-reverb-89603.mp3',
};

// One "voice" clip per NPC, played once when their dialogue window opens —
// a quick audio flourish to help define the character. Keyed by npc.id.
export const DIALOGUE_SFX = {
  // D3 farm
  tuckwell: 'assets/audio/u_9kvcihzjc7-squashwo-gua-plants-vs-zombies-hmm-383643.mp3',
  brenna: 'assets/audio/u_xg7ssi08yr-female-ah-ha-389835.mp3',
  mirelle: 'assets/audio/freesound_community-long-sigh-104609.mp3',
  gaffer: 'assets/audio/dragon-studio-goat-sound-effect-390305.mp3',

  // C2 Windmarch Grassland (2026-09-16) — the Reedwalkers and their thrumhorn.
  // The two humans are assigned from the existing clip pool rather than
  // sourcing new audio, the same way the 2026-09-02 voice audit filled its 20
  // gaps. The THRUMHORN has a purpose-made clip Danny supplied alongside the
  // art (`thrumhorn_sound.mp3`) — the low hum the beast is named for; it was
  // briefly pointed at Cinder's horse snort before that file turned up, so if
  // it ever sounds equine, this line is the thing to check.
  // Tovan's voice, third attempt. He was on mmm-hmm-36292 (shared with Elowen,
  // Adaline and Marigold — female), then on huh-102688, which Danny said made
  // him "sound like a little kid". He asked to swap it for Jory Whitlock's
  // clip — but huh-102688 IS Jory's clip; they had ended up sharing it, which
  // is exactly why it read wrong. So he's on mrstokes302 instead: the most
  // unambiguously adult male clip in the pool (its own filename says "male
  // sfx") and the voice of Bram, Emeric, Darius, Calder, Edras, Perrin and
  // Roderick — every grown man in the game. **Check who already owns a clip
  // before assigning it; the pool is split male/female by usage, not filename.**
  tovan: 'assets/audio/mrstokes302-hmmm-sound-male-sfx-mrstokes302-420028.mp3',
  nera: 'assets/audio/u_xg7ssi08yr-female-ah-ha-389835.mp3',
  thrumhorn: 'assets/audio/thrumhorn_sound.mp3',
  // Kingsreach's chickens (2026-11-11). Also played now and then while the
  // player is near them (main.js chickenCalls, half volume at most).
  sir_clucksworth: 'assets/audio/dragon-studio-rooster-crowing-364473.mp3',
  dame_eggatha: 'assets/audio/digitalstore07-chicken-430403.mp3',
  // West Kingsreach (B1, 2026-11-15)
  baron: 'assets/audio/dragon-studio-horse-neigh-515279.mp3', // neigh on talk + around the stables (npc.call); feeding plays the snort
  biscuit: 'assets/audio/dragon-studio-horse-neigh-515279.mp3',
  pewter: 'assets/audio/dragon-studio-horse-neigh-515279.mp3',
  tamsin_brackenhorn: 'assets/audio/u_xg7ssi08yr-female-ah-ha-389835.mp3',
  morrick_stillstone: 'assets/audio/u_9kvcihzjc7-squashwo-gua-plants-vs-zombies-hmm-383643.mp3',
  rodrigo_valdane: 'assets/audio/mrstokes302-hmmm-sound-male-sfx-mrstokes302-420028.mp3',
  soraya_dawnveil: 'assets/audio/freesound_community-mmm-hmm-36292.mp3',
  tobias_wren: 'assets/audio/freesound_community-huh-102688.mp3', // the youthful clip
  agatha_pennyfold: 'assets/audio/freesound_community-girl-chucklewav-14669.mp3',
  ambrose_lacey: 'assets/audio/mrstokes302-hmmm-sound-male-sfx-mrstokes302-420028.mp3',
  ade_thornwick: 'assets/audio/universfield-muffled-reaction-242214.mp3',
  maelis_graymantle: 'assets/audio/freesound_community-reverb-89603.mp3', // the ghostly enemy-death reverb
  maelis_b1b_x: 'assets/audio/freesound_community-reverb-89603.mp3', // Maelis's ghost in the crypt (B1B), same voice
  maelis_b1b_y: 'assets/audio/freesound_community-reverb-89603.mp3',
  queen_morvessa: 'assets/audio/freesound_community-the-cackle-45693.mp3', // B1E's queen (2026-12-14): her cackle
  osric_graymantle: 'assets/audio/freesound_community-reverb-89603.mp3', // Millmere's ghost (D2 headstone, 2026-11-24): same shock as Maelis
  // The King's Castle town (B2, 2026-11-17)
  bastian_crowe: 'assets/audio/mrstokes302-hmmm-sound-male-sfx-mrstokes302-420028.mp3',
  // The King's Castle court (2026-12-19).
  king_aldric: 'assets/audio/mrstokes302-hmmm-sound-male-sfx-mrstokes302-420028.mp3',
  godfrey_honeyhorn: 'assets/audio/universfield-muffled-reaction-242214.mp3',
  cecily_ashworth: 'assets/audio/freesound_community-woman-sigh-101931.mp3',
  namira_castle: 'assets/audio/freesound_community-mmm-hmm-36292.mp3', // Namira's own clip
  skitter_castle: 'assets/audio/pacomoya-eh-13143.mp3', // Skitter's own clip
  folasade_okoro: 'assets/audio/freesound_community-mmm-hmm-36292.mp3',
  tariq_al_mansur: 'assets/audio/universfield-muffled-reaction-242214.mp3',
  hester_marlowe: 'assets/audio/freesound_community-long-sigh-104609.mp3',
  nettle_bramblewick: 'assets/audio/pacomoya-eh-13143.mp3', // Rootkin, like Skitter and Pip
  maro_tidesong: 'assets/audio/u_9kvcihzjc7-squashwo-gua-plants-vs-zombies-hmm-383643.mp3', // Tidefolk, Cade's clip
  haneul_seo: 'assets/audio/u_xg7ssi08yr-female-ah-ha-389835.mp3',
  silas_wexley: 'assets/audio/mrstokes302-hmmm-sound-male-sfx-mrstokes302-420028.mp3',
  pilar_ocampo: 'assets/audio/freesound_community-girl-chucklewav-14669.mp3',

  // D2 village (2026-07-16). Three male + three female "hmm/reaction" clips
  // (Danny's picks), spread ~3 apiece across the 9 men and 9 women so the
  // village doesn't feel like everyone shares one voice.
  // Men — M1 mrstokes hmm / M2 muffled reaction / M3 squash "hmm":
  bram: 'assets/audio/mrstokes302-hmmm-sound-male-sfx-mrstokes302-420028.mp3',
  emeric: 'assets/audio/mrstokes302-hmmm-sound-male-sfx-mrstokes302-420028.mp3',
  darius: 'assets/audio/mrstokes302-hmmm-sound-male-sfx-mrstokes302-420028.mp3',
  kwame: 'assets/audio/universfield-muffled-reaction-242214.mp3',
  faris: 'assets/audio/universfield-muffled-reaction-242214.mp3',
  malik: 'assets/audio/universfield-muffled-reaction-242214.mp3',
  alden: 'assets/audio/u_9kvcihzjc7-squashwo-gua-plants-vs-zombies-hmm-383643.mp3',
  osric: 'assets/audio/u_9kvcihzjc7-squashwo-gua-plants-vs-zombies-hmm-383643.mp3',
  jory: 'assets/audio/freesound_community-huh-102688.mp3', // dedicated clip (2026-09-09, Danny)
  // Women — F1 sigh (mature/hardworking) / F2 mmm-hmm / F3 girl chuckle (livelier):
  sorcha: 'assets/audio/freesound_community-woman-sigh-101931.mp3',
  nadira: 'assets/audio/freesound_community-woman-sigh-101931.mp3',
  ingrith: 'assets/audio/freesound_community-woman-sigh-101931.mp3',
  elowen: 'assets/audio/freesound_community-mmm-hmm-36292.mp3',
  adaline: 'assets/audio/freesound_community-mmm-hmm-36292.mp3',
  marisol: 'assets/audio/freesound_community-mmm-hmm-36292.mp3',
  amara: 'assets/audio/freesound_community-girl-chucklewav-14669.mp3',
  petra: 'assets/audio/freesound_community-girl-chucklewav-14669.mp3',
  priya: 'assets/audio/freesound_community-girl-chucklewav-14669.mp3',

  // C4 travellers' camp (2026-08-03, Danny's picks).
  mara_vellorne: 'assets/audio/phatphrogstudio-rpg-female-attack-grunt-no-ai-481720.mp3',
  vozhik: 'assets/audio/freesound_community-goblin-cackle-87566.mp3',
  cinder: 'assets/audio/dragon-studio-horse-snort-364469.mp3', // a horse's snort

  // Full-roster audit (2026-09-03) — every talkable NPC in the game gets a
  // voice clip now. Found via openNpcDialog's `audio.DIALOGUE_SFX[npc.id]`
  // lookup: any npc.id missing here plays silence on dialog open. Reused the
  // same D2 pool rather than sourcing new audio — a species/faction shares
  // one clip (all 6 Bramblekin get the goblin-cackle, same idea as Vozhik),
  // individuals get one of the 4 male / 4 female "reaction" clips, spread
  // for variety.
  //
  // 2026-09-09 fix (Danny): that "4th male clip" was male_hurt7 — the SAME
  // file as SFX.hurt (the player-damage cue) — so talking to calder_rusk,
  // skitter_nabbins, or cade_fathom played the player's own hurt sound.
  // SFX.hurt must be exclusive to the player; all three were reassigned to
  // one of the other 3 male clips instead. Only 3 male clips remain in
  // active rotation now (M1/M2/M3 below), not 4.
  calder_rusk: 'assets/audio/mrstokes302-hmmm-sound-male-sfx-mrstokes302-420028.mp3', // D1, gruff old pirate
  edras_holloweye: 'assets/audio/mrstokes302-hmmm-sound-male-sfx-mrstokes302-420028.mp3', // D4B hermit

  // D4 Bramblekin (guards + Chief) — goblin-cackle, same clip as Vozhik.
  bramblekin_1: 'assets/audio/freesound_community-goblin-cackle-87566.mp3',
  bramblekin_2: 'assets/audio/freesound_community-goblin-cackle-87566.mp3',
  bramblekin_3: 'assets/audio/freesound_community-goblin-cackle-87566.mp3',
  bramblekin_4: 'assets/audio/freesound_community-goblin-cackle-87566.mp3',
  bramblekin_5: 'assets/audio/freesound_community-goblin-cackle-87566.mp3',
  bramblekin_chief: 'assets/audio/freesound_community-goblin-cackle-87566.mp3',

  // C1 Tidewrack Harbor (2026-09-03) — 8 men across the male clips, 4 women
  // across the 4 distinct female clips. skitter_nabbins/cade_fathom moved
  // off male_hurt7 on 2026-09-09 (see comment above); C1 now uses only 3
  // of the male clips (M1/M2/M3), unevenly split (3/3/2), not 4.
  perrin_alders: 'assets/audio/mrstokes302-hmmm-sound-male-sfx-mrstokes302-420028.mp3',
  roderick_vane: 'assets/audio/mrstokes302-hmmm-sound-male-sfx-mrstokes302-420028.mp3',
  toby_farrow: 'assets/audio/universfield-muffled-reaction-242214.mp3',
  garrick_hollowmast: 'assets/audio/universfield-muffled-reaction-242214.mp3',
  nils_cutwater: 'assets/audio/u_9kvcihzjc7-squashwo-gua-plants-vs-zombies-hmm-383643.mp3',
  aldous_marrow: 'assets/audio/u_9kvcihzjc7-squashwo-gua-plants-vs-zombies-hmm-383643.mp3',
  skitter_nabbins: 'assets/audio/pacomoya-eh-13143.mp3', // dedicated clip (2026-09-09, Danny)
  cade_fathom: 'assets/audio/u_9kvcihzjc7-squashwo-gua-plants-vs-zombies-hmm-383643.mp3',
  wynne_ashcombe: 'assets/audio/freesound_community-woman-sigh-101931.mp3',
  lily_farrow: 'assets/audio/freesound_community-hey-36263.mp3', // dedicated clip (2026-09-09, Danny)
  senna_brineholt: 'assets/audio/freesound_community-girl-chucklewav-14669.mp3',
  isolde_pearlwake: 'assets/audio/u_xg7ssi08yr-female-ah-ha-389835.mp3',

  // C3 Hallowmere Forest (2026-09-20) — the Lakewarden. No bespoke clip was
  // supplied (checked: no unused files in assets/audio), so he takes one from
  // the existing male pool. M2, the MUFFLED reaction, on purpose: it is the
  // least-used adult-male clip after the audit and "muffled" suits a voice
  // coming out of a deep hood. M1 (mrstokes) would have been the obvious
  // pick tonally but already carries 8 of the game's men.
  lakewarden: 'assets/audio/universfield-muffled-reaction-242214.mp3',
  // Emberhold demon royals (2026-11-20).
  kazharoth_unburnt: 'assets/audio/freesound_community-reverb-89603.mp3',
  vargoth_ashcleaver: 'assets/audio/universfield-muffled-reaction-242214.mp3',
  sythra_embercoil: 'assets/audio/u_xg7ssi08yr-female-ah-ha-389835.mp3',
  // Matthias Hazelden (2026-10-10) — the thoughtful adult-male "hmmm", which
  // suits a man about to explain chestnuts to you. Swapped off pacomoya-eh
  // (Skitter's) the same day at Danny's request. No one else in C3 uses it.
  mateo_avellaneda: 'assets/audio/mrstokes302-hmmm-sound-male-sfx-mrstokes302-420028.mp3',

  // B4 the King's Road (2026-10-16) — the barricade garrison and the stranded
  // camp, from the existing pool. Lucetta gets the long sigh (Mirelle's) because
  // she is the most exasperated person on the map; Arlen avoids huh-102688,
  // which made Tovan read as a child.
  abena_stoneward: 'assets/audio/freesound_community-woman-sigh-101931.mp3',
  dae_hyun_kestrel: 'assets/audio/mrstokes302-hmmm-sound-male-sfx-mrstokes302-420028.mp3',
  arjun_talwar: 'assets/audio/u_9kvcihzjc7-squashwo-gua-plants-vs-zombies-hmm-383643.mp3',
  brigid_fallow: 'assets/audio/u_xg7ssi08yr-female-ah-ha-389835.mp3',
  anjali_brookstead: 'assets/audio/freesound_community-mmm-hmm-36292.mp3',
  kaveh_sandoran: 'assets/audio/universfield-muffled-reaction-242214.mp3',
  lupe_carreno: 'assets/audio/freesound_community-long-sigh-104609.mp3',
  tomas_dalisay: 'assets/audio/pacomoya-eh-13143.mp3',
  mei_huang: 'assets/audio/freesound_community-girl-chucklewav-14669.mp3',
  tesfaye_lark: 'assets/audio/u_9kvcihzjc7-squashwo-gua-plants-vs-zombies-hmm-383643.mp3',
  vikram_ashvale: 'assets/audio/mrstokes302-hmmm-sound-male-sfx-mrstokes302-420028.mp3',
  // Elspeth is wounded, so the pained female grunt (Mara Vellorne's) fits her.
  elspeth_varrick: 'assets/audio/phatphrogstudio-rpg-female-attack-grunt-no-ai-481720.mp3',
  // Ewan Hartwood replaced her in B4 (2026-11-17); her clip stays for the castle.
  ewan_hartwood: 'assets/audio/mrstokes302-hmmm-sound-male-sfx-mrstokes302-420028.mp3',
  // Kingsreach (B3, 2026-11-05) — from the existing pool, split by gender.
  harlan_brewick: 'assets/audio/mrstokes302-hmmm-sound-male-sfx-mrstokes302-420028.mp3',
  nkemi_vesper: 'assets/audio/freesound_community-mmm-hmm-36292.mp3',
  yasmin_darrowel: 'assets/audio/u_xg7ssi08yr-female-ah-ha-389835.mp3',
  wendell_quillfeather: 'assets/audio/u_9kvcihzjc7-squashwo-gua-plants-vs-zombies-hmm-383643.mp3',
  ines_calderra: 'assets/audio/freesound_community-girl-chucklewav-14669.mp3',
  durgan_coldforge: 'assets/audio/u_9kvcihzjc7-squashwo-gua-plants-vs-zombies-hmm-383643.mp3',
  // Cairnfolk Cave (B4B, 2026-11-17)
  brannoch_deepvein: 'assets/audio/u_9kvcihzjc7-squashwo-gua-plants-vs-zombies-hmm-383643.mp3',
  tavor_flintmere: 'assets/audio/universfield-muffled-reaction-242214.mp3',
  halvard_gravelmoot: 'assets/audio/mrstokes302-hmmm-sound-male-sfx-mrstokes302-420028.mp3',
  hulda_flintmere: 'assets/audio/u_xg7ssi08yr-female-ah-ha-389835.mp3',
  orla_gravelmoot: 'assets/audio/freesound_community-mmm-hmm-36292.mp3',
  ketta_slatebrook: 'assets/audio/freesound_community-woman-sigh-101931.mp3',
  dessa_flintmere: 'assets/audio/freesound_community-girl-chucklewav-14669.mp3',
  hagen_ironshale: 'assets/audio/mrstokes302-hmmm-sound-male-sfx-mrstokes302-420028.mp3', // B4C foreman (2026-11-20)
  edmund_fairlock: 'assets/audio/u_9kvcihzjc7-squashwo-gua-plants-vs-zombies-hmm-383643.mp3',
  cuthbert_hollis: 'assets/audio/universfield-muffled-reaction-242214.mp3',
  galen_thorne: 'assets/audio/mrstokes302-hmmm-sound-male-sfx-mrstokes302-420028.mp3',
  rowena_ashgrove: 'assets/audio/phatphrogstudio-rpg-female-attack-grunt-no-ai-481720.mp3',
  maudlin_pryce: 'assets/audio/freesound_community-girl-chucklewav-14669.mp3',
  lio_shen: 'assets/audio/freesound_community-huh-102688.mp3',
  linh_varrowmere: 'assets/audio/freesound_community-mmm-hmm-36292.mp3',
  devika_ranawat: 'assets/audio/freesound_community-woman-sigh-101931.mp3',
  tavita_rua: 'assets/audio/universfield-muffled-reaction-242214.mp3',
  pip_kettlethorn: 'assets/audio/pacomoya-eh-13143.mp3', // Rootkin, like Skitter (his clip)
  nerys_brinewell: 'assets/audio/u_xg7ssi08yr-female-ah-ha-389835.mp3',
  oriel_tallhorn: 'assets/audio/freesound_community-long-sigh-104609.mp3',
};

// ---- Volume controls (wired to the Menu > Settings sliders) ----
// musicVolume/sfxVolume are 0..1 master levels. Individual sfx() calls pass
// a relative "weight" (their old hardcoded volume) that gets scaled by
// sfxVolume, so the slider affects everything without touching call sites.
const DEFAULT_VOLUME = 0.5; // music default (Danny, 2026-07-12), matches the slider's initial 50%
let musicVolume = DEFAULT_VOLUME;
let sfxVolume = 1.0; // matches the slider's initial 100%
const STEPS_WEIGHT = 0.55;

export function getMusicVolume() { return musicVolume; }
export function getSfxVolume() { return sfxVolume; }

export function setMusicVolume(v) {
  musicVolume = Math.max(0, Math.min(1, v));
  if (current) current.el.volume = musicVolume;
}

export function setSfxVolume(v) {
  sfxVolume = Math.max(0, Math.min(1, v));
  if (steps) steps.volume = STEPS_WEIGHT * sfxVolume;
}

// Looped footsteps while the player is walking. Call every frame with the
// current walking state; starts/stops the loop on transitions only.
let steps = null;
export function setWalking(active) {
  if (typeof Audio === 'undefined') return;
  if (active) {
    if (!steps) {
      steps = new Audio(SFX.footsteps);
      steps.loop = true;
    }
    steps.volume = STEPS_WEIGHT * sfxVolume;
    if (steps.paused) steps.play().catch(() => {});
  } else if (steps && !steps.paused) {
    steps.pause();
    steps.currentTime = 0;
  }
}

// Ambient water loops (2026-11-04, Danny): a river and an ocean bed that sit
// under the music. main.js calls setAmbient every frame with a 0-1 loudness for
// each (from the player's distance to the nearest river / open sea); this eases
// toward it so walking or changing scenes never jumps. Rides the Effects
// slider. A loop only plays while it's audible.
export const AMBIENT = {
  river: { src: 'assets/audio/nils_vega-river-sounds-547976.mp3', weight: 0.55 },
  sea: { src: 'assets/audio/u_0lndlt5pdf-ocean-waves-562776.mp3', weight: 0.6 },
  // Fire crackle (2026-11-06): near any scene.fires flame. The file is a
  // 90s seamless loop cut from Danny's 10-minute recording (was 19 MB).
  fire: { src: 'assets/audio/soundreality-fire-crackling-528620.mp3', weight: 0.7 },
};
const ambient = {}; // key -> { el, level }
export function setAmbient(levels, dt = 1 / 60) {
  if (typeof Audio === 'undefined') return;
  const k = Math.min(1, dt * 2.5); // ~0.4s to settle
  for (const [key, def] of Object.entries(AMBIENT)) {
    const target = Math.max(0, Math.min(1, levels[key] || 0));
    let a = ambient[key];
    if (!a) {
      if (target <= 0) continue;
      a = ambient[key] = { el: new Audio(def.src), level: 0 };
      a.el.loop = true;
    }
    a.level += (target - a.level) * k;
    if (Math.abs(target - a.level) < 0.002) a.level = target;
    const vol = Math.max(0, Math.min(1, a.level * def.weight * sfxVolume));
    a.el.volume = vol;
    if (vol > 0.001) { if (a.el.paused) a.el.play().catch(() => {}); }
    else if (!a.el.paused) a.el.pause();
  }
}
export function ambientLevels() {
  const out = {};
  for (const [key, a] of Object.entries(ambient)) out[key] = { level: a.level, volume: a.el.volume, playing: !a.el.paused };
  return out;
}

// One-shot sound effect, independent of the soundtrack. No-op outside the
// browser so game logic stays testable headless in node. `weight` is the
// sound's relative volume (0-1); actual output is weight * sfxVolume.
export function sfx(src, weight = 0.9) {
  if (typeof Audio === 'undefined') return;
  const el = new Audio(src);
  el.volume = weight * sfxVolume;
  el.play().catch(() => { /* pre-gesture; skip silently */ });
}

let current = null; // { el, src }

function fade(el, target, ms, onDone) {
  const start = el.volume;
  const t0 = performance.now();
  clearInterval(el._fade);
  el._fade = setInterval(() => {
    const k = Math.min((performance.now() - t0) / ms, 1);
    el.volume = start + (target - start) * k;
    if (k === 1) {
      clearInterval(el._fade);
      if (onDone) onDone();
    }
  }, 50);
}

// Fade in `src` (looped); fade out whatever was playing.
export function play(src, fadeMs = 1200) {
  if (current && current.src === src) return;

  const old = current;
  const el = new Audio(src);
  el.loop = true;
  el.volume = 0;
  current = { el, src };

  el.play().then(() => {
    // A newer play() call can supersede this one while the promise was
    // still pending — e.g. the same keydown both unblocks autoplay for the
    // theme (via the retry-on-gesture listener) AND starts the game, which
    // immediately calls play(overworld). Without this guard, the theme's
    // delayed fade-in would win the race against the overworld transition's
    // fade-out, canceling it and leaving both tracks playing at once. Only
    // fade in if we're still the current track.
    if (current && current.el === el) fade(el, musicVolume, fadeMs);
  }).catch(() => {
    // Autoplay blocked — forget this attempt so a retry on user gesture works
    if (current && current.el === el) current = old;
  });

  if (old) {
    fade(old.el, 0, fadeMs, () => old.el.pause());
  }
}

// A musician's song (2026-11-17): like play(), but plays ONCE and calls
// onEnd when it finishes. It becomes the current track, so a later play()
// (the scene's music) cross-fades it out the usual way.
export function playSong(src, fadeMs = 800, onEnd) {
  if (typeof Audio === 'undefined') return;
  const old = current;
  const el = new Audio(src);
  el.loop = false;
  el.volume = 0;
  current = { el, src };
  el.addEventListener('ended', () => { if (current && current.el === el && onEnd) onEnd(); });
  el.play().then(() => {
    if (current && current.el === el) fade(el, musicVolume, fadeMs);
  }).catch(() => { if (current && current.el === el && onEnd) onEnd(); });
  if (old) fade(old.el, 0, fadeMs, () => old.el.pause());
}

export function nowPlaying() {
  return current ? current.src : null;
}
