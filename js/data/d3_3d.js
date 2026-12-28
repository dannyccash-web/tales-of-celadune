// D3 (the farm) in 3D: the layout the 2.5D renderer (js/render3d.js) builds,
// plus the 3D farm's own version of the D3 scene (applySceneOverrides).
// Only used with ?3d in the address.
//
// 2026-12-28 (Danny): the farm was redone from his asset pack
// (Celadune_D3_Revised_Assets): a new painted terrain (crossroads, eight
// fields) with 3D buildings, silo and well made from his turnaround sheets,
// trees made with EZ-Tree wearing his bark and leaf art, and his crops as 2D
// pictures standing in the furrows. There is no collision map any more:
// every object below is solid (obstacles are made from it in
// applySceneOverrides). The normal 2D game's D3 (d3.js) is untouched.
//
// Units are map pixels (x east, y south; 3D z = map y). Heights are map
// pixels too (a person is ~105 tall).

// Footprints of the farm models [x0, z0, x1, z1] around their centre, at
// scale 1, as written by tools/models/farm/build_props.py.
const FOOT = {
  farmhouse: [-258, -126, 258, 126],
  house: [-189, -216, 189, 216],
  cottage: [-132, -185, 132, 185],
  hut: [-119, -216, 119, 216],
  barn: [-178, -246, 178, 246],
  stable: [-269, -135, 269, 135],
  silo: [-109, -109, 109, 109],
  well: [-61, -61, 61, 61],
};

const LAYOUT = {
  sun: { azimuth: -35, elevation: 42 },  // north-west: shadows fall to the bottom right
  sky: { zenith: 0x2f6fc4, horizon: 0x9fcbee },

  // Doors face south (toward the camera). x/z = centre of the footprint.
  props: [
    { id: 'farmhouse', model: 'farmhouse', x: 1465, z: 600 },          // Mirelle's farmhouse, top of the north path
    { id: 'tuckwell', model: 'cottage', x: 1285, z: 1305, scale: 0.88 },  // west of the north path
    { id: 'brenna', model: 'hut', x: 1662, z: 1263, scale: 0.95 },        // east of the north path
    { id: 'your_house', model: 'house', x: 2790, z: 1270, scale: 0.85 },  // by the road east
    { id: 'barn', model: 'barn', x: 1850, z: 2300 },                   // Old Barn, below Gaffer's pen
    { id: 'stable', model: 'stable', x: 2255, z: 330 },
    { id: 'silo', model: 'silo', x: 1390, z: 2150 },
    { id: 'well', model: 'well', x: 700, z: 1300 },
  ],

  // Gaffer's pen, round the red dirt plot.
  fences: [
    { rect: [1685, 1655, 1960, 1985] },
  ],

  // Crops on the painted fields: rows on the furrows (x0 = first ridge,
  // period = ridge spacing, measured from the terrain), a plant every `step`.
  crops: {
    sheet: 'assets/models/farm/crops.png',
    types: {
      potato: { h: 60, step: 70, aspect: 1.127, uv: [0.2539, 0.2083, 0.4961, 0.4948] },
      onion: { h: 55, step: 55, aspect: 1.138, uv: [0.7539, 0.2109, 0.9961, 0.4948] },
      cabbage: { h: 50, step: 80, aspect: 1.669, uv: [0.5039, 0.3021, 0.7451, 0.4948] },
      beet: { h: 50, step: 65, aspect: 1.385, uv: [0.0039, 0.2617, 0.2461, 0.4948] },
      pea: { h: 120, step: 72, aspect: 0.665, uv: [0.2539, 0.5091, 0.4961, 0.9948] },
      tomato: { h: 95, step: 85, aspect: 0.939, uv: [0.7539, 0.6510, 0.9961, 0.9948] },
      pumpkin: { h: 55, step: 85, aspect: 1.434, uv: [0.5039, 0.7695, 0.7461, 0.9948] },
      corn: { h: 125, step: 60, aspect: 0.732, uv: [0.0039, 0.5534, 0.2461, 0.9948] },
    },
    fields: [
      { crop: 'potato', rect: [355, 570, 712, 1100], x0: 408, period: 96.4 },
      { crop: 'onion', rect: [712, 570, 1070, 1100], x0: 408, period: 96.4 },
      { crop: 'cabbage', rect: [1905, 570, 2255, 1100], x0: 1951, period: 94.3 },
      { crop: 'beet', rect: [2255, 570, 2605, 1100], x0: 1951, period: 94.3 },
      { crop: 'pea', rect: [2160, 1185, 2605, 1360], x0: 2226, period: 81 },
      { crop: 'tomato', rect: [220, 1695, 725, 2585], x0: 278, period: 97 },
      { crop: 'pumpkin', rect: [725, 1695, 1230, 2585], x0: 278, period: 97 },
      { crop: 'corn', rect: [2065, 1625, 2710, 2585], x0: 2132, period: 86.4 },
    ],
  },

  treeModels: 'assets/models/farm/trees.glb',
  // [x, y, variant (0-5), scale, mirror (odd = mirrored)]
  trees: [
    [67, 571, 4, 0.98, 152], [2782, -49, 4, 0.98, 135], [2806, 2686, 5, 1.12, 346], [407, -26, 2, 1.1, 322], [450, 1300, 0, 0.99, 309], [2765, 606, 3, 1.08, 272], [238, 71, 4, 1.05, 136], [74, 1126, 2, 0.91, 123],
    [-89, 2922, 2, 1.05, 278], [2983, -84, 4, 0.88, 80], [2915, 740, 5, 0.96, 194], [2998, 3001, 2, 0.92, 357], [1150, 330, 2, 1.14, 167], [870, 281, 4, 1.02, 291], [846, 31, 4, 1.01, 296], [-25, 377, 1, 0.96, 186],
    [3004, 2232, 0, 1.09, 208], [1564, 19, 1, 1.08, 137], [110, 2916, 2, 1.07, 320], [579, -29, 1, 1.02, 68], [2933, 229, 3, 1.07, 59], [1713, -27, 1, 0.96, 83], [60, 2173, 1, 0.87, 230], [2011, -12, 4, 0.92, 57],
    [7, -43, 0, 0.96, 285], [2782, 2386, 4, 1.02, 276], [1150, 23, 5, 1.08, 213], [2617, 19, 4, 0.97, 78], [1648, 186, 1, 1.0, 26], [2903, 454, 2, 1.07, 178], [530, 179, 0, 0.9, 129], [1428, 289, 1, 0.95, 312],
    [62, 133, 5, 0.86, 4], [74, 823, 1, 0.91, 344], [170, 1326, 2, 0.86, 47], [247, 1113, 2, 0.91, 8], [3020, 2624, 1, 1.13, 183], [236, 887, 4, 0.91, 219], [36, 2648, 5, 1.16, 211], [57, 2498, 4, 0.92, 37],
    [1019, 207, 5, 1.16, 51], [2405, -8, 0, 0.96, 119], [2653, 288, 5, 1.2, 135], [22, 1898, 5, 1.06, 276], [2975, 590, 2, 1.03, 95], [309, 269, 0, 1.1, 93], [2784, 874, 4, 1.0, 261], [2239, -28, 0, 0.91, 97],
    [150, 1737, 1, 1.01, 200], [2904, 2514, 5, 0.95, 152], [219, 529, 5, 1.09, 136], [2998, 2037, 0, 1.13, 339], [3015, 867, 1, 0.9, 21], [16, 1306, 4, 1.09, 285], [2983, 2386, 1, 0.94, 273],
  ],
};

// ------------------------------------------------- the 3D farm's game data --

// Solid things -> obstacles (axis-aligned rects, as world.js expects).
function obstacles(L) {
  const out = [];
  for (const p of L.props) {
    const f = FOOT[p.model], s = p.scale ?? 1;
    // the well's posts stick out past the stone ring
    const extra = p.model === 'well' ? 20 : 0;
    out.push({ x: p.x + f[0] * s - extra, y: p.z + f[1] * s, w: (f[2] - f[0]) * s + extra * 2, h: (f[3] - f[1]) * s, note: p.id });
  }
  for (const f of L.crops.fields) {
    const [x0, z0, x1, z1] = f.rect;
    out.push({ x: x0, y: z0, w: x1 - x0, h: z1 - z0, note: f.crop });
  }
  for (const f of L.fences) {
    const [x0, z0, x1, z1] = f.rect, t = 14;
    out.push({ x: x0 - t / 2, y: z0 - t / 2, w: x1 - x0 + t, h: t, note: 'fence' });
    out.push({ x: x0 - t / 2, y: z1 - t / 2, w: x1 - x0 + t, h: t, note: 'fence' });
    out.push({ x: x0 - t / 2, y: z0, w: t, h: z1 - z0, note: 'fence' });
    out.push({ x: x1 - t / 2, y: z0, w: t, h: z1 - z0, note: 'fence' });
  }
  for (const [x, z, , k] of L.trees) {
    const r = 26 * k;                                  // trunk
    out.push({ x: x - r, y: z - r, w: r * 2, h: r * 2, note: 'tree' });
  }
  return out;
}

// Doors sit just in front of each building's south wall; NPCs step out to
// `approach`, a little further out, so they never spawn touching the wall.
const DOORS = {
  mirelle: { door: { x: 1465, y: 750 }, approach: { x: 1465, y: 790 } },
  tuckwell: { door: { x: 1285, y: 1492 }, approach: { x: 1285, y: 1535 } },
  brenna: { door: { x: 1662, y: 1492 }, approach: { x: 1662, y: 1535 } },
  your_house: { door: { x: 2790, y: 1478 } },
};

// The farm's game data in 3D: replaces the matching parts of d3.js's scene.
// main.js calls this before any World is made, only with ?3d.
export function applySceneOverrides(scene) {
  const L = LAYOUT;
  scene.background = 'assets/images/D3_Terrain3D.jpg';
  scene.spawn = { x: 1530, y: 1525 };
  scene.travel = { ...scene.travel, x: 1530, y: 1525 };
  scene.obstacles = obstacles(L);
  scene.entrances = [];
  scene.smoke = [];
  scene.fires = [];
  scene.buildings = [
    { label: 'Mirelle’s Farmhouse', x: 1465, y: 750, r: 266, door: DOORS.mirelle.door },
    { label: 'Tuckwell’s House', x: 1285, y: 1492, r: 204, door: DOORS.tuckwell.door },
    { label: 'Brenna’s House', x: 1662, y: 1492, r: 204, door: DOORS.brenna.door },
    { label: 'Your House', x: 2790, y: 1478, r: 204, door: DOORS.your_house.door },
    { label: 'Old Barn', x: 1850, y: 2570, r: 266 },
  ];
  const at = (id, patch) => { const it = scene.interactables.find((i) => i.id === id); if (it) Object.assign(it, patch); };
  at('d3_chestnut_1', { x: 1000, y: 1380 });
  at('shiny-field-north', { x: 900, y: 420 });
  at('well', { x: 700, y: 1370, range: 170 });
  at('silo-wheat', { x: 1390, y: 2285, range: 170 });
  at('d3_cornfield', { x: 2390, y: 1600, range: 260 });
  const barn = scene.battles.find((b) => b.id === 'old_barn_rats');
  if (barn) barn.door = { x: 1850, y: 2570 };

  const npc = (id, patch) => {
    const n = scene.npcs.find((m) => m.id === id);
    if (!n) return;
    const { home, ...rest } = patch;
    Object.assign(n, rest);
    if (home) n.home = { ...n.home, ...home };
  };
  npc('mirelle', {
    x: 1465, y: 750, home: DOORS.mirelle,
    // Rest at home, check the Old Barn, draw water at the well, home again.
    routine: [
      { do: 'wait', s: 10 },
      { do: 'leaveHome' },
      { do: 'goto', x: 1465, y: 1530 },
      { do: 'goto', x: 1600, y: 1560 },
      { do: 'goto', x: 1600, y: 2610 },
      { do: 'goto', x: 1850, y: 2610 },   // Old Barn door
      { do: 'goto', x: 1600, y: 2610 },
      { do: 'goto', x: 1600, y: 1560 },
      { do: 'goto', x: 760, y: 1530 },
      { do: 'goto', x: 700, y: 1415 },    // the well
      { do: 'goto', x: 760, y: 1530 },
      { do: 'goto', x: 1465, y: 1530 },
      { do: 'goHome' },
    ],
  });
  npc('tuckwell', {
    x: 1120, y: 1180, home: DOORS.tuckwell,
    // Walks the fields: north-west, north-east, the corn, the south-west one.
    routine: [
      { do: 'wait', s: 10 },               // by the north-west field
      { do: 'goto', x: 1120, y: 1535 },
      { do: 'goto', x: 2050, y: 1535 },
      { do: 'goto', x: 2050, y: 1140 },    // north-east field
      { do: 'wait', s: 10 },
      { do: 'goto', x: 2050, y: 1560 },
      { do: 'goto', x: 2390, y: 1585 },    // the corn
      { do: 'wait', s: 10 },
      { do: 'goto', x: 1300, y: 1585 },
      { do: 'goto', x: 725, y: 1645 },     // south-west field
      { do: 'wait', s: 10 },
      { do: 'goto', x: 725, y: 1540 },
      { do: 'goto', x: 1285, y: 1540 },
      { do: 'goHome' },
      { do: 'wait', s: 15 },
      { do: 'leaveHome' },
      { do: 'goto', x: 1285, y: 1540 },
      { do: 'goto', x: 1120, y: 1540 },
      { do: 'goto', x: 1120, y: 1180 },
    ],
  });
  npc('brenna', {
    x: 2550, y: 1540, home: DOORS.brenna,
    // The animal pen, then the silo, then home.
    routine: [
      { do: 'goto', x: 2012, y: 1560 },
      { do: 'goto', x: 2012, y: 1820 },    // Gaffer's pen
      { do: 'wait', s: 10 },
      { do: 'goto', x: 2012, y: 1560 },
      { do: 'goto', x: 1600, y: 1560 },
      { do: 'goto', x: 1600, y: 2300 },
      { do: 'goto', x: 1470, y: 2305 },    // the silo
      { do: 'wait', s: 10 },
      { do: 'goto', x: 1600, y: 2300 },
      { do: 'goto', x: 1600, y: 1560 },
      { do: 'goto', x: 1662, y: 1540 },
      { do: 'goHome' },
      { do: 'wait', s: 15 },
      { do: 'leaveHome' },
    ],
  });
  npc('gaffer', {
    x: 1822, y: 1800,
    patrol: [{ x: 1760, y: 1740 }, { x: 1885, y: 1740 }, { x: 1822, y: 1905 }],
  });
  npc('your_house', { x: DOORS.your_house.door.x, y: DOORS.your_house.door.y, home: DOORS.your_house });
}

export default LAYOUT;
