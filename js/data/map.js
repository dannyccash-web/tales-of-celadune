// Where each scene sits on the Map of Celadune (assets/images/map_of_celadune.png,
// 1600 x 900), for the Menu's Map tab (2026-12-17). Fast-travel stops are pinned
// here; any other scene only uses its spot for the red "you are here" triangle. A cave
// or dungeon level with no entry of its own uses the place it's entered from
// (its scene's `returns`).
export const MAP_SIZE = { w: 1600, h: 900 };
export default {
  B1: { x: 395, y: 420 }, B2: { x: 632, y: 440 }, B3: { x: 870, y: 372 }, B4: { x: 1290, y: 406 },
  C1: { x: 285, y: 600 }, C2: { x: 622, y: 590 }, C3: { x: 900, y: 590 }, C4: { x: 1370, y: 610 },
  D1: { x: 160, y: 800 }, D2: { x: 525, y: 742 }, D3: { x: 880, y: 785 }, D4: { x: 1240, y: 800 },
  B1B: { x: 390, y: 328 },   // Halls of the Dead
  B4B: { x: 1412, y: 312 },  // Cairnfolk Cave
  B4D: { x: 1476, y: 480 },  // The Emberhold
  B4C: { x: 1476, y: 480 }, B4E: { x: 1476, y: 480 }, B4F: { x: 1476, y: 480 },
  C1C: { x: 103, y: 590 }, C1D: { x: 103, y: 590 }, // aboard the Maiden's Grace
  C3B: { x: 1095, y: 575 },  // Temple of Aeluna
};
