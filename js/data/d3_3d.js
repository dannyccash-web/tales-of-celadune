// D3 (the farm) in 3D: the layout the 2.5D renderer (js/render3d.js) builds,
// and the collision made from it. Only used with ?3d in the address.
//
// 2026-12-28 (Danny): the farm is drawn from his asset pack
// (Celadune_D3_Revised_Assets). D3_Terrain3D.jpg is D3_Background.jpg with
// the buildings, trees, plants and fences taken out; everything that was
// painted on it now stands on it as a model, IN THE SAME PLACE AS IN THE
// PAINTING (positions from the old 3D layout / d3.js). Buildings, the silo
// and the well are models made from his turnaround sheets, stretched to the
// footprint of the painted building; trees are EZ-Tree models in his bark and
// leaves at the painted trees; crops are his crop pictures (2D) on the
// painted soil, fenced as in the painting.
//
// There is no collision map in 3D: applySceneOverrides() swaps D3's
// background for the terrain and its obstacles for ones made from these
// objects. Doors, labels, routes and everything else stay as in d3.js.
//
// Units are map pixels (x east, y south; 3D z = map y; heights too).
//
// 2026-12-31 (Danny): the 3D farm is 30% bigger than the painting (K): the
// terrain is stretched to 3900 x 3900, every painted position below is
// multiplied by K (scale3d.js does the same for d3.js's doors, routes and
// exits), and every building is 20% bigger again (BS), unstretched. Trees are
// in d3_3d_trees.js (tools/models/farm/trees_d3.py: the painted trees moved
// out, plus new ones filling the forest where the bigger map spread it thin).
import { scaleScene, linkExits } from './scale3d.js';
import TREES from './d3_3d_trees.js';
const K = 1.3, SIZE = 3900;      // the map
const BS = 1.2;                  // buildings
const k = (v) => Math.round(v * K);
const kr = (r) => r.map(k);

// Wall footprints of the farm models [x0, z0, x1, z1] around their centre at
// scale 1 (from tools/models/farm/build_props.py).
const FOOT = {
  barn2: [-155, -261, 155, 261],
};

// The Old Barn (2026-12-31): no longer stretched to the painted footprint
// (330 x 435); its own proportions, 20% bigger than it was (by area), with
// its north wall (the game's door side) on the painted north wall.
function barn(id, model, x0, z0, x1, z1) {
  const f = FOOT[model];
  const s = BS * Math.sqrt(((x1 - x0) * (z1 - z0)) / ((f[2] - f[0]) * (f[3] - f[1])));
  const cx = k((x0 + x1) / 2), north = k(z0);
  const hw = (f[2] - f[0]) / 2 * s, hd = (f[3] - f[1]) / 2 * s;
  // turned round (2026-12-31) so its big doors face the path and the game's door on its north side
  return { id, model, x: cx, z: north + hd, rot: 180, scale: s, foot: [cx - hw, north, cx + hw, north + 2 * hd].map(Math.round) };
}

// The four homes (2026-12-30) are built at their real size from Danny's face
// textures, so they aren't stretched: placed by the middle of the front wall
// (`x`, `front`) with their half width / half depth, and `door` = where the
// painted door is (x offset from the middle). The doors and labels in d3.js
// are moved onto those painted doors (DOORS below).
function home(id, model, x, front, half, halfDepth, doorDx) {
  x = k(x); front = k(front); half *= BS; halfDepth *= BS; doorDx *= BS;
  return { id, model, x, z: front - halfDepth, scale: BS, foot: [x - half, front - 2 * halfDepth, x + half, front].map(Math.round), doorX: Math.round(x + doorDx) };
}

// The painted soil (measured on the terrain): fences go round it.
const SOIL0 = {
  nw: [355, 570, 1070, 1100],      // beets
  ne: [1905, 570, 2605, 1100],     // cabbages
  ne_bed: [2160, 1185, 2605, 1360], // tomatoes
  w_garden: [1200, 1245, 1395, 1465],
  e_garden: [1560, 1265, 1765, 1465],
  sw: [220, 1695, 1230, 2585],     // potatoes
  pen: [1685, 1655, 1960, 1985],   // Gaffer's pen (no crops)
  corn: [2065, 1625, 2710, 2585],  // the cornfield (no fence)
};
const SOIL = Object.fromEntries(Object.entries(SOIL0).map(([n, r]) => [n, kr(r)]));
const FENCE_GAP = 14; // fence this far outside the soil
const fenceAround = (r) => [r[0] - FENCE_GAP, r[1] - FENCE_GAP, r[2] + FENCE_GAP, r[3] + FENCE_GAP];

// The well (moved 40 px west of the painted one, 2026-12-29)
const WELL = { x: k(518), z: k(1428) };

const LAYOUT = {
  sun: { azimuth: -35, elevation: 42 },  // north-west: shadows fall to the bottom right
  sky: { zenith: 0x2f6fc4, horizon: 0x9fcbee },

  // Same footprints as the painted buildings (doors face south, as painted).
  props: [
    // Mirelle's farmhouse is ~20% wider than the cottages (Danny's README).
    // Tuckwell's and Brenna's are the size of Your House and stand apart
    // (2026-12-30), with their fronts on Your House's line.
    home('farmhouse', 'mirelle_farmhouse', 1460, 1105, 140, 133, -3),
    home('tuckwell', 'tuckwell_cottage', 735, 1468, 115, 115, -32),
    home('brenna', 'brenna_cottage', 1030, 1468, 115, 121, -12),
    home('your_house', 'player_cottage', 1920, 1468, 115, 120, 39),
    barn('barn', 'barn2', 1470, 2215, 1800, 2650),       // Old Barn
    { id: 'silo', model: 'silo', x: k(1922), z: k(2138), scale: 0.81 * BS },
    { id: 'well', model: 'well', x: WELL.x, z: WELL.z, scale: 0.69, noFade: true },   // too low to hide anyone
  ],

  fences: [
    { rect: fenceAround(SOIL.nw) },
    { rect: fenceAround(SOIL.ne) },
    { rect: fenceAround(SOIL.ne_bed) },
    { rect: fenceAround(SOIL.w_garden) },
    { rect: fenceAround(SOIL.e_garden) },
    { rect: fenceAround(SOIL.sw) },
    { rect: fenceAround(SOIL.pen) },
    // (no fence round the farmhouse yard: Danny, 2026-12-29)
  ],

  // Crops as painted: rows on the furrows (x0 = first ridge, period = ridge
  // spacing, measured on the terrain), a plant every `step`; `plants` are
  // placed one by one (the two little gardens).
  crops: {
    sheet: 'assets/models/farm/crops.png',
    types: {
      potato: { h: 60, step: 70, aspect: 1.127, uv: [0.2539, 0.2083, 0.4961, 0.4948] },
      onion: { h: 55, step: 55, aspect: 1.138, uv: [0.7539, 0.2109, 0.9961, 0.4948] },
      cabbage: { h: 40, step: 108, aspect: 1.669, uv: [0.5039, 0.3021, 0.7451, 0.4948] },
      beet: { h: 50, step: 65, aspect: 1.385, uv: [0.0039, 0.2617, 0.2461, 0.4948] },
      pea: { h: 120, step: 72, aspect: 0.665, uv: [0.2539, 0.5091, 0.4961, 0.9948] },
      tomato: { h: 90, step: 80, aspect: 0.939, uv: [0.7539, 0.6510, 0.9961, 0.9948] },
      pumpkin: { h: 55, step: 85, aspect: 1.434, uv: [0.5039, 0.7695, 0.7461, 0.9948] },
      corn: { h: 125, step: 60, aspect: 0.732, uv: [0.0039, 0.5534, 0.2461, 0.9948] },
    },
    fields: [
      { crop: 'beet', rect: SOIL.nw, x0: k(408), period: 96.4 * K },
      { crop: 'cabbage', rect: SOIL.ne, x0: k(1951), period: 94.3 * K },
      { crop: 'tomato', rect: SOIL.ne_bed, x0: k(2226), period: 81 * K },
      { crop: 'potato', rect: SOIL.sw, x0: k(278), period: 97 * K },
      { crop: 'corn', rect: SOIL.corn, x0: k(2132), period: 86.4 * K },
    ],
    plants: [   // (positions x K, 2026-12-31)
      ['cabbage', 1635, 1684], ['cabbage', 1739, 1684],
      ['onion', 1596, 1781], ['onion', 1659, 1781], ['onion', 1719, 1781], ['onion', 1778, 1781],
      ['pumpkin', 1612, 1878], ['pumpkin', 1686, 1878], ['pumpkin', 1762, 1878],
      ['cabbage', 2103, 1696], ['cabbage', 2220, 1696],
      ['cabbage', 2103, 1788], ['cabbage', 2220, 1788],
      ['cabbage', 2103, 1878], ['cabbage', 2220, 1878],
    ],
  },

  treeModels: 'assets/models/farm/trees.glb',
  // The painted trees: [x, y, variant (0-5), scale (painted crown / 180), mirror]
  // (2026-12-30: one tree that stood inside the Old Barn removed, and six
  // round its south side moved 15-80 px out so none touch the barn.)
  trees: TREES,

};

// ------------------------------------------------- collision from objects --

function obstacles(L) {
  const out = [];
  const rect = (x0, z0, x1, z1, note, extra = {}) => out.push({ x: x0, y: z0, w: x1 - x0, h: z1 - z0, note, ...extra });
  for (const p of L.props) {
    if (p.foot) rect(...p.foot, p.id);
  }
  { const sx = k(1922), sz = k(2138), r = 75 * BS; rect(sx - r, sz - r, sx + r, sz + r, 'silo'); }
  rect(WELL.x - 56, WELL.z - 42, WELL.x + 56, WELL.z + 42, 'well');
  // fenced soil is solid, fence included; the pen is hollow (Gaffer lives in it)
  const t = 14;
  for (const [k, r] of Object.entries(SOIL)) {
    if (k === 'corn') { rect(...r, 'corn'); continue; }
    const [x0, z0, x1, z1] = fenceAround(r);
    if (k !== 'pen') { rect(x0 - t / 2, z0 - t / 2, x1 + t / 2, z1 + t / 2, k); continue; }
    rect(x0 - t / 2, z0 - t / 2, x1 + t / 2, z0 + t / 2, 'pen fence');
    rect(x0 - t / 2, z1 - t / 2, x1 + t / 2, z1 + t / 2, 'pen fence');
    rect(x0 - t / 2, z0, x0 + t / 2, z1, 'pen fence');
    rect(x1 - t / 2, z0, x1 + t / 2, z1, 'pen fence');
  }
  for (const f of L.fences) {
    if (!f.line) continue;
    for (let i = 0; i < f.line.length - 1; i++) {
      const [a, b] = [f.line[i], f.line[i + 1]];
      rect(Math.min(a[0], b[0]) - t / 2, Math.min(a[1], b[1]) - t / 2, Math.max(a[0], b[0]) + t / 2, Math.max(a[1], b[1]) + t / 2, 'yard fence');
    }
  }
  // a tree blocks round its trunk and the lower boughs (about half the crown)
  for (const [x, z, , ks] of L.trees) {
    const r = Math.max(22, 80 * ks);
    rect(x - r, z - r, x + r, z + r, 'tree');
  }
  return out;
}

// main.js calls this before any World is made, only with ?3d.
export function applySceneOverrides(scene) {
  scene.terrain3d = true;   // painted to meet the other 3D terrains edge to edge (see linkExits)
  // Tuckwell's spot by his house's west wall moves 40 px west (painting px,
  // before the map grows).
  const tw = scene.npcs?.find((n) => n.id === 'tuckwell');
  if (tw) {
    if (tw.x === 600 && tw.y === 1235) tw.x = 560;
    for (const st of tw.routine || []) if (st.x === 600 && st.y === 1235) st.x = 560;
  }
  const well = scene.interactables?.find((i) => i.well);
  if (well) well.x += 518 - 558;   // the well was moved 40 px west of the painted one (2026-12-29)
  scaleScene(scene, K, SIZE);
  // The road west to Millmere meets D2's road pixel for pixel; the band is
  // this edge's own walkable run and the crossing keeps y exactly (2026-12-30).
  const west = scene.exits?.find((e) => e.to === 'D2');
  if (west) { west.yMin = 1748; west.yMax = 2224; }
  scene.background = 'assets/images/D3_Terrain3D.jpg';
  scene.obstacles = obstacles(LAYOUT);
  // Characters move faster here (2026-12-29, Danny): the 3D figures are much
  // bigger than the 2D icons, so the 2D speeds looked like a crawl. The walk
  // cycle keeps pace by itself (render3d.js steps by distance walked).
  scene.playerSpeedScale = 1.15;  // 130 -> 150 px/s (1.4 was too fast)
  scene.npcSpeedScale = 1.75;     // e.g. Mirelle 40 -> 70 px/s
  // Doors and their labels move onto the painted doors (2026-12-30). Same y.
  for (const [oldX, p] of Object.entries(DOORS)) {
    const nx = LAYOUT.props.find((q) => q.id === p).doorX, ox = k(+oldX);
    const at = (v) => typeof v === 'number' && Math.abs(v - ox) <= 2;
    for (const n of scene.npcs || []) {
      if (at(n.home?.door?.x)) n.home.door.x = nx;
      if (at(n.home?.approach?.x)) n.home.approach.x = nx;
    }
    for (const b of scene.buildings || []) {
      if (at(b.door?.x)) { b.door.x = nx; b.x = nx; }
    }
  }
}

// The roads in and out of the farm (`scenes` = main.js's SCENES).
export function applyNeighborOverrides(scenes) { linkExits(scenes, 'D3'); }

// d3.js door x -> the prop whose painted door replaces it
const DOORS = { 1488: 'farmhouse', 839: 'tuckwell', 1094: 'brenna', 1933: 'your_house' };

// The painted trees (painting px), for tools/models/farm/trees_d3.py:
// [x, y, variant (0-5), scale (painted crown / 180), mirror]
export const PAINTED_TREES = [
    [770, 2, 4, 0.46, 1], [1042, 6, 5, 0.47, 1], [2642, 6, 5, 0.53, 0], [1346, 10, 3, 0.57, 0], [1518, 10, 5, 0.53, 0], [2178, 10, 1, 0.56, 0], [2506, 18, 2, 0.46, 1], [306, 22, 1, 0.55, 1],
    [1738, 22, 4, 0.57, 0], [2006, 22, 4, 0.5, 0], [2398, 22, 0, 0.47, 0], [2982, 22, 3, 0.52, 1], [2286, 30, 1, 0.42, 1], [1630, 38, 1, 0.39, 0], [154, 42, 1, 0.5, 1], [1850, 42, 1, 0.41, 0],
    [2754, 46, 0, 0.45, 0], [458, 50, 1, 0.48, 0], [2870, 50, 1, 0.49, 0], [14, 54, 2, 0.41, 1], [630, 54, 1, 0.56, 0], [1434, 74, 1, 0.39, 0], [902, 82, 3, 0.58, 1], [1210, 90, 0, 0.58, 1],
    [1570, 106, 3, 0.39, 0], [2074, 110, 1, 0.39, 1], [1086, 114, 0, 0.53, 1], [1954, 114, 2, 0.42, 0], [782, 126, 4, 0.44, 1], [1346, 126, 0, 0.44, 1], [2542, 126, 2, 0.48, 1], [2994, 126, 3, 0.39, 1],
    [550, 130, 1, 0.39, 1], [2810, 134, 3, 0.41, 0], [382, 138, 0, 0.39, 1], [2270, 142, 0, 0.53, 1], [22, 146, 3, 0.39, 0], [278, 158, 4, 0.51, 1], [2414, 158, 2, 0.41, 1], [2674, 158, 4, 0.51, 0],
    [1846, 162, 3, 0.49, 0], [634, 166, 5, 0.41, 0], [134, 170, 4, 0.39, 0], [1474, 178, 0, 0.56, 0], [2146, 186, 3, 0.53, 1], [478, 194, 4, 0.43, 1], [1734, 202, 4, 0.54, 1], [2942, 206, 3, 0.41, 0],
    [1178, 210, 4, 0.39, 1], [1974, 214, 2, 0.46, 0], [2766, 222, 3, 0.41, 0], [834, 226, 1, 0.49, 1], [1574, 226, 4, 0.42, 1], [386, 230, 1, 0.41, 1], [946, 230, 2, 0.41, 0], [1286, 230, 2, 0.58, 1],
    [54, 234, 2, 0.42, 0], [2346, 242, 0, 0.42, 0], [202, 250, 5, 0.44, 1], [2550, 250, 3, 0.47, 0], [2858, 250, 5, 0.39, 0], [1062, 254, 0, 0.53, 1], [1398, 262, 0, 0.41, 0], [2238, 262, 5, 0.46, 1],
    [558, 266, 2, 0.44, 1], [682, 266, 5, 0.48, 1], [1826, 266, 1, 0.43, 0], [2430, 294, 5, 0.43, 0], [2974, 302, 3, 0.42, 1], [1486, 306, 1, 0.39, 0], [2710, 310, 5, 0.39, 0], [418, 330, 5, 0.41, 1],
    [802, 338, 0, 0.53, 0], [58, 346, 3, 0.39, 1], [1690, 346, 1, 0.43, 0], [1930, 346, 3, 0.49, 1], [1270, 350, 1, 0.42, 1], [246, 354, 4, 0.54, 0], [2326, 354, 4, 0.58, 1], [554, 362, 3, 0.4, 1],
    [926, 362, 3, 0.41, 1], [1026, 366, 2, 0.44, 1], [2858, 370, 3, 0.49, 0], [1158, 378, 0, 0.57, 1], [1374, 378, 4, 0.54, 0], [1790, 382, 5, 0.52, 1], [1566, 386, 2, 0.47, 0], [2198, 386, 0, 0.4, 1],
    [698, 406, 2, 0.44, 1], [2610, 406, 0, 0.51, 1], [338, 414, 5, 0.4, 0], [2010, 418, 2, 0.42, 1], [2110, 418, 4, 0.41, 1], [2978, 426, 3, 0.48, 1], [2482, 438, 5, 0.56, 1], [1250, 442, 2, 0.41, 0],
    [1882, 442, 4, 0.43, 0], [194, 458, 3, 0.49, 1], [1062, 462, 2, 0.39, 1], [2718, 462, 3, 0.47, 1], [1466, 466, 4, 0.44, 1], [2246, 466, 2, 0.43, 1], [2366, 466, 5, 0.47, 1], [2882, 474, 5, 0.41, 1],
    [58, 486, 2, 0.54, 0], [2998, 550, 5, 0.47, 1], [2826, 570, 2, 0.52, 1], [2710, 582, 4, 0.45, 0], [142, 586, 4, 0.47, 0], [34, 646, 1, 0.48, 1], [2746, 670, 3, 0.39, 1], [2986, 690, 5, 0.49, 0],
    [2858, 702, 5, 0.56, 1], [134, 714, 1, 0.43, 1], [2758, 774, 2, 0.48, 1], [22, 786, 5, 0.44, 0], [2990, 862, 1, 0.53, 0], [70, 878, 4, 0.39, 1], [2870, 886, 4, 0.5, 0], [178, 898, 1, 0.55, 0],
    [2718, 958, 5, 0.5, 0], [58, 986, 3, 0.53, 0], [2822, 990, 1, 0.39, 0], [2930, 994, 1, 0.54, 0], [138, 1062, 2, 0.43, 0], [2886, 1122, 3, 0.51, 0], [2990, 1134, 4, 0.42, 0], [62, 1146, 3, 0.54, 1],
    [142, 1282, 2, 0.45, 1], [18, 1298, 5, 0.51, 0], [2966, 1314, 4, 0.39, 0], [2942, 1406, 1, 0.41, 1], [2966, 1654, 0, 0.41, 1], [2702, 1666, 3, 0.44, 1], [170, 1678, 3, 0.58, 0], [2910, 1754, 5, 0.47, 1],
    [2998, 1794, 0, 0.39, 1], [210, 1798, 0, 0.41, 1], [2710, 1830, 4, 0.56, 1], [58, 1834, 4, 0.56, 1], [210, 1902, 2, 0.46, 0], [50, 1950, 3, 0.45, 1], [2998, 1962, 4, 0.4, 1], [2706, 1982, 3, 0.39, 0],
    [42, 2046, 1, 0.39, 1], [2814, 2062, 4, 0.41, 1], [210, 2066, 1, 0.57, 0], [2938, 2070, 4, 0.57, 0], [2710, 2078, 2, 0.46, 0], [78, 2146, 3, 0.52, 0], [2854, 2170, 2, 0.58, 0], [2990, 2250, 2, 0.49, 1],
    [210, 2254, 3, 0.39, 1], [42, 2274, 1, 0.58, 1], [2714, 2274, 2, 0.45, 1], [2886, 2286, 5, 0.48, 1], [118, 2382, 3, 0.54, 0], [2822, 2386, 4, 0.44, 1], [2994, 2402, 5, 0.52, 1], [2718, 2410, 3, 0.43, 1],
    [210, 2450, 3, 0.47, 0], [38, 2474, 2, 0.52, 1], [2870, 2482, 3, 0.44, 1], [2702, 2510, 1, 0.43, 1], [2974, 2530, 0, 0.47, 0], [2798, 2554, 5, 0.42, 1], [190, 2594, 0, 0.53, 0],
    [2110, 2622, 3, 0.46, 0], [2454, 2622, 3, 0.41, 1], [34, 2626, 1, 0.58, 1], [330, 2626, 0, 0.48, 0], [622, 2626, 3, 0.41, 1], [982, 2626, 1, 0.48, 1], [2354, 2630, 2, 0.39, 1], [2870, 2630, 4, 0.48, 1],
    [486, 2634, 4, 0.5, 0], [870, 2634, 0, 0.48, 0], [2006, 2638, 2, 0.4, 1], [2550, 2638, 4, 0.46, 1], [722, 2642, 4, 0.47, 1], [1118, 2646, 5, 0.46, 0], [2722, 2650, 3, 0.54, 1], [1270, 2654, 2, 0.48, 0],
    [1407, 2765, 0, 0.39, 0], [1943, 2682, 2, 0.43, 1], [2254, 2682, 5, 0.43, 0], [2966, 2686, 5, 0.5, 0], [402, 2698, 0, 0.39, 1], [1343, 2745, 3, 0.55, 1], [2158, 2714, 3, 0.44, 1], [1678, 2761, 3, 0.4, 0],
    [610, 2722, 2, 0.39, 1], [298, 2726, 0, 0.45, 1], [798, 2726, 0, 0.53, 1], [1574, 2782, 4, 0.53, 1], [2418, 2734, 5, 0.52, 1], [186, 2746, 2, 0.54, 0], [2026, 2746, 1, 0.52, 1], [498, 2754, 5, 0.56, 1],
    [1850, 2791, 2, 0.47, 0], [2874, 2758, 3, 0.4, 0], [942, 2762, 0, 0.4, 0], [2642, 2766, 2, 0.51, 0], [50, 2770, 0, 0.54, 0], [1218, 2778, 2, 0.4, 1], [2530, 2782, 0, 0.41, 1], [370, 2798, 5, 0.42, 1],
    [2194, 2802, 0, 0.39, 0], [1742, 2810, 0, 0.55, 0], [1946, 2810, 4, 0.39, 0], [2954, 2810, 5, 0.43, 0], [666, 2814, 2, 0.41, 1], [1470, 2822, 1, 0.47, 0], [2790, 2826, 4, 0.51, 0], [762, 2834, 3, 0.39, 0],
    [1314, 2834, 0, 0.52, 0], [1134, 2842, 0, 0.5, 0], [2278, 2866, 5, 0.48, 1], [898, 2870, 5, 0.41, 0], [1022, 2870, 2, 0.44, 0], [2022, 2870, 4, 0.41, 0], [2126, 2878, 5, 0.47, 1], [2682, 2878, 4, 0.48, 0],
    [190, 2886, 0, 0.54, 1], [590, 2886, 0, 0.42, 1], [2550, 2890, 5, 0.49, 1], [354, 2894, 3, 0.42, 1], [1230, 2898, 5, 0.39, 1], [1402, 2902, 0, 0.41, 0], [1582, 2902, 5, 0.57, 1], [1934, 2902, 1, 0.39, 1],
    [478, 2906, 4, 0.56, 0], [2414, 2914, 2, 0.39, 0], [2942, 2918, 4, 0.42, 0], [810, 2922, 2, 0.44, 1], [1726, 2926, 4, 0.43, 0], [686, 2938, 1, 0.53, 1], [22, 2950, 3, 0.42, 1], [1074, 2962, 1, 0.39, 0],
    [1838, 2962, 5, 0.51, 0], [1306, 2970, 5, 0.4, 1], [2818, 2970, 0, 0.52, 0], [282, 2978, 0, 0.51, 0], [946, 2978, 4, 0.52, 1], [1190, 2982, 1, 0.42, 1], [142, 2986, 3, 0.43, 1], [586, 2986, 2, 0.41, 0],
    [2026, 2986, 4, 0.46, 0], [2354, 2986, 4, 0.43, 1], [2698, 2986, 0, 0.42, 0], [2594, 2990, 3, 0.43, 0], [414, 2994, 5, 0.39, 0], [1446, 2994, 0, 0.42, 1], [1642, 2994, 1, 0.4, 0], [2246, 2994, 5, 0.43, 1],
    [2130, 2998, 2, 0.39, 0], [2490, 2998, 2, 0.4, 1], [2998, 2998, 4, 0.39, 1],
  ];

export default LAYOUT;
