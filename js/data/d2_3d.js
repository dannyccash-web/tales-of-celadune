// D2 (Millmere) in 3D: the layout the 2.5D renderer (js/render3d.js) builds,
// and the scene changes that go with it. Only used with ?3d in the address.
//
// 2026-12-30 (Danny): the village is drawn from his asset pack
// (Celadune_D2_Village_Assets). D2_Terrain3D.jpg is D2_Background.jpg with
// everything taken out that now stands on it as a model (the pack's
// "D3_Terrain.jpg" is this terrain, misnamed), plus the vegetable garden's
// soil. Houses, shops and the temple are built from his face textures by
// tools/models/village/build_village.py; tools/models/village/layout.py
// places them where they are painted, turned so their doors face the doors
// the game uses (d2.js), and works out the collision (js/data/d2_3d_data.js).
// Trees are the farm's tree models; agaves are his agave pictures (2D).
//
// Units are map pixels (x east, y south; 3D z = map y; heights too).
import DATA from './d2_3d_data.js';

const LAYOUT = {
  sun: { azimuth: -35, elevation: 42 },  // north-west: shadows fall to the bottom right
  sky: { zenith: 0x2f6fc4, horizon: 0x9fcbee },
  modelDir: 'assets/models/village/',
  props: DATA.props,
  fences: DATA.fences,
  cardFences: DATA.cardFences,
  crops: { sheet: DATA.plants.sheet, types: DATA.plants.types, fields: [], plants: DATA.plants.plants },
  treeModels: 'assets/models/farm/trees.glb',
  trees: DATA.trees,
  // No sprite sheets for Millmere's people yet (Danny is drawing them): until
  // they arrive each one walks as one of the farm's people.
  // Every Millmere resident has Danny's own sprite sheet now (2026-12-31).
  standIns: {},
};

// the d2.js building label / door for each model (by its painted spot)
const LABELS = {
  bakery: 'Bakery', general: 'General Store', tavern: 'The Tavern', apothecary: 'Apothecary', blacksmith: 'Blacksmith',
  temple: 'Temple', osric: 'Osric’s House', alden: 'Alden’s House', ingrith: 'Ingrith’s House', petra: 'Petra’s House',
  jory: 'Jory’s House', margery: 'Margery’s House', fergus: 'Fergus’s House', prisca: 'Prisca’s House',
  malcolm: 'Malcolm’s House', amara: 'Amara’s House', darius: 'Darius’s House', adaline: 'Adaline’s House',
};

// 2026-12-31 (Danny): the 3D Millmere is 30% bigger than the painting
// (DATA.scale). Everything in d2.js that is a place on the map (doors, labels,
// routes, the spawn, exits, headstones, the fishing spot, smoke...) is moved
// out by that much. Sizes of things (talk/use ranges, smoke puffs, speeds)
// stay as they are: the map grew, not the people.
const K = DATA.scale;
function scalePoint(o) { if (o && typeof o.x === 'number') { o.x = Math.round(o.x * K); o.y = Math.round(o.y * K); } }
function scaleScene(scene) {
  scene.width = scene.height = DATA.size;
  scalePoint(scene.spawn); scalePoint(scene.travel);
  for (const f of scene.fishingSpots || []) scalePoint(f);
  for (const s of scene.smoke || []) scalePoint(s);
  for (const it of scene.interactables || []) scalePoint(it);
  for (const b of scene.buildings || []) { scalePoint(b); scalePoint(b.door); if (b.r) b.r = Math.round(b.r * K); }
  for (const e of scene.exits || []) for (const k of ['xMin', 'xMax', 'yMin', 'yMax']) if (typeof e[k] === 'number') e[k] = Math.round(e[k] * K);
  for (const n of scene.npcs || []) {
    scalePoint(n);
    if (n.home) { scalePoint(n.home.door); scalePoint(n.home.approach); }
    for (const st of n.routine || []) scalePoint(st);
    for (const p of n.patrol || []) scalePoint(p);
  }
}

// main.js calls this before any World is made, only with ?3d.
export function applySceneOverrides(scene) {
  scaleScene(scene);
  scene.background = 'assets/images/D2_Terrain3D.jpg';
  scene.obstacles = DATA.obstacles.map(([x, y, w, h]) => ({ x, y, w, h }));
  // the bigger 3D figures move faster, like on the farm
  scene.playerSpeedScale = 1.15;
  scene.npcSpeedScale = 1.75;
  // Each building is placed with its door on the game's door along the wall
  // (layout.py), so this only tidies the last few pixels.
  for (const [id, d] of Object.entries(DATA.doors)) {
    const [gx, gy] = d.game, [mx, my] = d.model;
    const along = d.face === 'N' || d.face === 'S' ? 'x' : 'y';
    const to = along === 'x' ? mx : my, from = along === 'x' ? gx : gy;
    if (Math.abs(to - from) > 70) continue;
    const at = (p) => p && Math.abs(p.x - gx) <= 2 && Math.abs(p.y - gy) <= 2;   // (rounding)
    for (const n of scene.npcs || []) {
      if (at(n.home?.door)) {
        n.home.door[along] = to;
        if (n.home.approach && Math.abs(n.home.approach[along] - from) < 40) n.home.approach[along] += to - from;
      }
    }
    const b = (scene.buildings || []).find((q) => q.label === LABELS[id]);
    if (b && at(b.door)) { b.door[along] = to; b[along] += to - from; }
  }
}

// The roads in and out of Millmere: the neighbours' crossings onto the bigger
// map are spread proportionally over D2's (scaled) bands, and the other way
// round (exits' `toBand`, main.js switchScene). `scenes` = main.js's SCENES.
export function applyNeighborOverrides(scenes) {
  const d2 = scenes.D2;
  const across = (e) => (e.edge === 'left' || e.edge === 'right' ? [e.yMin, e.yMax] : [e.xMin, e.xMax]);
  for (const e of d2.exits) {
    const nb = scenes[e.to];
    const back = nb?.exits?.find((q) => q.to === 'D2');
    if (!back) continue;
    e.toBand = across(back);
    back.toBand = across(e);
  }
}

export default LAYOUT;
