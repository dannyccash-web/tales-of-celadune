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
import { scaleScene, linkExits } from './scale3d.js';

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
  // the rows of bushes in the middle of town (2026-12-31): small EZ-Tree bushes
  bushModels: 'assets/models/village/bushes.glb',
  bushes: DATA.bushes,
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
// (DATA.scale): scale3d.js moves every place in d2.js out to match.
// main.js calls this before any World is made, only with ?3d.
export function applySceneOverrides(scene) {
  scaleScene(scene, DATA.scale, DATA.size);
  scene.background = 'assets/images/D2_Terrain3D.jpg';
  scene.terrain3d = true;   // painted to meet the other 3D terrains edge to edge (see linkExits)
  // Villagers with no quest of their own are already out and about when the
  // player arrives, spread through town (World.spreadOutdoors, 2026-12-31).
  // Left out: everyone tied to a quest (Bram, Sorcha, Kenric, Adaline, Darius,
  // Osric, Elowen) and the shopkeepers, who open their shops on arrival.
  scene.spreadOnArrival = ['alden', 'amara', 'petra', 'faris', 'marisol', 'ingrith', 'jory', 'priya', 'malik'];
  scene.obstacles = DATA.obstacles.map(([x, y, w, h]) => ({ x, y, w, h }));
  // the bigger 3D figures move faster, like on the farm
  scene.playerSpeedScale = 1.15;
  scene.npcSpeedScale = 1.75;
  // The road east to the farm meets D3's road pixel for pixel (both terrains
  // are painted to join), so the band is this edge's own walkable run and the
  // crossing keeps y exactly (2026-12-30).
  const east = scene.exits?.find((e) => e.to === 'D3');
  if (east) { east.yMin = 1750; east.yMax = 2052; }
  // Each building's door (layout.py) is where the game's door now goes
  // (`to`, just in front of the model's door): the door, its walkout and its
  // label move by the same amount (2026-12-31: some houses are turned to
  // follow the road, so this can be any direction).
  for (const [id, d] of Object.entries(DATA.doors)) {
    const [gx, gy] = d.game, [tx, ty] = d.to;
    const dx = tx - gx, dy = ty - gy;
    if (!dx && !dy) continue;
    const at = (p, r = 2) => p && Math.abs(p.x - gx) <= r && Math.abs(p.y - gy) <= r;   // (rounding)
    for (const n of scene.npcs || []) {
      if (at(n.home?.door)) {
        n.home.door.x = tx; n.home.door.y = ty;
        if (n.home.approach && at(n.home.approach, 120)) { n.home.approach.x += dx; n.home.approach.y += dy; }
      }
    }
    const b = (scene.buildings || []).find((q) => q.label === LABELS[id]);
    if (b && at(b.door)) { b.door.x = tx; b.door.y = ty; b.x += dx; b.y += dy; }
  }
  // Walks that the wider orange houses (2026-12-31) cut across: Alden's and
  // Petra's houses now reach over their old paths, so they go round them.
  for (const n of scene.npcs || []) {
    const fix = ROUTE_FIX[n.id];
    if (!fix) continue;
    if (fix.approach) n.home.approach = { ...fix.approach };
    n.routine = fix.routine.map((st) => ({ ...st }));
  }
}

const ROUTE_FIX = {
  alden: {
    routine: [
      { do: 'wait', s: 3 }, { do: 'goto', x: 1770, y: 900 }, { do: 'goto', x: 1765, y: 624 },
      { do: 'goto', x: 1785, y: 460 }, { do: 'goto', x: 1932, y: 203 }, { do: 'wait', s: 5 },
      { do: 'goto', x: 1785, y: 460 }, { do: 'goto', x: 1770, y: 900 }, { do: 'goHome' },
      { do: 'wait', s: 32 }, { do: 'leaveHome' },
    ],
  },
  petra: {
    approach: { x: 1915, y: 955 },
    routine: [
      { do: 'wait', s: 4 }, { do: 'goto', x: 1915, y: 1350 }, { do: 'goto', x: 1950, y: 1525 },
      { do: 'wait', s: 3 }, { do: 'goto', x: 1915, y: 1350 }, { do: 'goHome' },
      { do: 'wait', s: 16 }, { do: 'leaveHome' },
    ],
  },
};

// The roads in and out of Millmere (`scenes` = main.js's SCENES).
export function applyNeighborOverrides(scenes) { linkExits(scenes, 'D2'); }

export default LAYOUT;
