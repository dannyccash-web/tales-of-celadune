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
  standIns: {
    // Danny's own sheets so far (2026-12-30): adaline, amara, bram, darius,
    // nadira (Odile), osric, petra, priya (Prisca), sorcha. The rest borrow
    // a farm sprite until theirs arrive.
    emeric: 'tuckwell', kwame: 'tuckwell', alden: 'tuckwell', faris: 'tuckwell',
    jory: 'tuckwell', malik: 'tuckwell',
    elowen: 'mirelle', marisol: 'brenna', ingrith: 'mirelle',
  },
};

// the d2.js building label / door for each model (by its painted spot)
const LABELS = {
  bakery: 'Bakery', general: 'General Store', tavern: 'The Tavern', apothecary: 'Apothecary', blacksmith: 'Blacksmith',
  temple: 'Temple', osric: 'Osric’s House', alden: 'Alden’s House', ingrith: 'Ingrith’s House', petra: 'Petra’s House',
  jory: 'Jory’s House', margery: 'Margery’s House', fergus: 'Fergus’s House', prisca: 'Prisca’s House',
  malcolm: 'Malcolm’s House', amara: 'Amara’s House', darius: 'Darius’s House', adaline: 'Adaline’s House',
};

// main.js calls this before any World is made, only with ?3d.
export function applySceneOverrides(scene) {
  scene.background = 'assets/images/D2_Terrain3D.jpg';
  scene.obstacles = DATA.obstacles.map(([x, y, w, h]) => ({ x, y, w, h }));
  // the bigger 3D figures move faster, like on the farm
  scene.playerSpeedScale = 1.15;
  scene.npcSpeedScale = 1.75;
  // Each door slides along its wall onto the model's painted door (the
  // model faces the game's door, so only the coordinate along the wall moves).
  for (const [id, d] of Object.entries(DATA.doors)) {
    const [gx, gy] = d.game, [mx, my] = d.model;
    const along = d.face === 'N' || d.face === 'S' ? 'x' : 'y';
    const to = along === 'x' ? mx : my, from = along === 'x' ? gx : gy;
    if (Math.abs(to - from) > 70) continue;
    for (const n of scene.npcs || []) {
      if (n.home?.door?.x === gx && n.home.door.y === gy) {
        n.home.door[along] = to;
        if (n.home.approach && Math.abs(n.home.approach[along] - from) < 40) n.home.approach[along] += to - from;
      }
    }
    const b = (scene.buildings || []).find((q) => q.label === LABELS[id]);
    if (b && b.door?.x === gx && b.door.y === gy) { b.door[along] = to; b[along] += to - from; }
  }
}

export default LAYOUT;
