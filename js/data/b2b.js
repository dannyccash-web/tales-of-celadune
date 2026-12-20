// B2B — The King's Castle: the Throne Room (2026-12-19, Danny's art).
// Entered from B2 through the keep doors at the end of the covered east gate
// passage. A cross-shaped hall: the blue carpet runs east (the great doors) to
// west (the gold throne on its marble platform, the stained-glass window behind
// it). The north alcove's stairs go UP to the upper floor (B2C); the south
// alcove's go DOWN to the basement (B2D). Walkable first: no NPCs yet (the King
// and court have no art). Collision is hand-traced from the art (floors minus
// furniture, 5px raster, only what a 36px body reaches from the doors), merged
// into 10px rects; build scripts were in _scratch/castle (gitignored).
// Every stair/door uses an explicit destination (enterAt / exitTo), never
// caveReturn, because the castle nests three levels.

export default {
  id: 'B2B',
  name: 'The King’s Castle — Throne Room',
  background: 'assets/images/B2B_Background.jpg',
  width: 3000,
  height: 3000,
  returns: 'B2',
  music: 'castle',
  spawn: { x: 2640, y: 1500 },

  obstacles: [
    { x: 0, y: 0, w: 3000, h: 600 },
    { x: 1740, y: 600, w: 1260, h: 10 },
    { x: 0, y: 600, w: 1490, h: 10 },
    { x: 0, y: 610, w: 1480, h: 120 },
    { x: 0, y: 730, w: 1490, h: 10 },
    { x: 0, y: 740, w: 1500, h: 160 },
    { x: 0, y: 900, w: 1490, h: 10 },
    { x: 1750, y: 610, w: 1250, h: 380 },
    { x: 0, y: 910, w: 1480, h: 80 },
    { x: 2820, y: 990, w: 180, h: 10 },
    { x: 2450, y: 990, w: 330, h: 10 },
    { x: 450, y: 990, w: 130, h: 10 },
    { x: 660, y: 990, w: 110, h: 10 },
    { x: 880, y: 990, w: 210, h: 10 },
    { x: 0, y: 990, w: 220, h: 10 },
    { x: 2170, y: 990, w: 250, h: 10 },
    { x: 240, y: 990, w: 100, h: 10 },
    { x: 250, y: 1000, w: 80, h: 60 },
    { x: 2180, y: 1000, w: 230, h: 100 },
    { x: 890, y: 1000, w: 190, h: 100 },
    { x: 460, y: 1000, w: 110, h: 100 },
    { x: 1200, y: 1040, w: 60, h: 60 },
    { x: 1990, y: 1040, w: 60, h: 60 },
    { x: 670, y: 1000, w: 90, h: 120 },
    { x: 2460, y: 1000, w: 310, h: 120 },
    { x: 2500, y: 1120, w: 130, h: 10 },
    { x: 670, y: 1120, w: 80, h: 10 },
    { x: 660, y: 1130, w: 90, h: 10 },
    { x: 2830, y: 1000, w: 170, h: 290 },
    { x: 2510, y: 1130, w: 110, h: 200 },
    { x: 2190, y: 1140, w: 110, h: 190 },
    { x: 640, y: 1140, w: 110, h: 190 },
    { x: 1890, y: 1140, w: 110, h: 190 },
    { x: 1150, y: 1140, w: 120, h: 190 },
    { x: 890, y: 1140, w: 120, h: 190 },
    { x: 0, y: 1000, w: 210, h: 360 },
    { x: 2690, y: 1290, w: 310, h: 80 },
    { x: 0, y: 1360, w: 220, h: 10 },
    { x: 0, y: 1370, w: 380, h: 240 },
    { x: 0, y: 1610, w: 220, h: 10 },
    { x: 2830, y: 1370, w: 170, h: 270 },
    { x: 2690, y: 1640, w: 310, h: 90 },
    { x: 2820, y: 1730, w: 180, h: 10 },
    { x: 2190, y: 1650, w: 110, h: 200 },
    { x: 640, y: 1650, w: 110, h: 200 },
    { x: 1890, y: 1650, w: 110, h: 200 },
    { x: 1150, y: 1650, w: 120, h: 200 },
    { x: 2510, y: 1650, w: 110, h: 200 },
    { x: 890, y: 1650, w: 120, h: 200 },
    { x: 0, y: 1620, w: 210, h: 400 },
    { x: 2830, y: 1740, w: 170, h: 280 },
    { x: 440, y: 1880, w: 130, h: 140 },
    { x: 2610, y: 1890, w: 160, h: 130 },
    { x: 2180, y: 1930, w: 230, h: 90 },
    { x: 900, y: 1930, w: 190, h: 90 },
    { x: 1200, y: 1960, w: 60, h: 60 },
    { x: 1990, y: 1960, w: 60, h: 60 },
    { x: 2820, y: 2020, w: 180, h: 10 },
    { x: 890, y: 2020, w: 210, h: 10 },
    { x: 1190, y: 2020, w: 80, h: 10 },
    { x: 1980, y: 2020, w: 80, h: 10 },
    { x: 0, y: 2020, w: 220, h: 10 },
    { x: 430, y: 2020, w: 150, h: 10 },
    { x: 2170, y: 2020, w: 250, h: 10 },
    { x: 2600, y: 2020, w: 180, h: 10 },
    { x: 0, y: 2030, w: 1480, h: 40 },
    { x: 0, y: 2070, w: 1490, h: 10 },
    { x: 1750, y: 2030, w: 1250, h: 360 },
    { x: 0, y: 2080, w: 1500, h: 320 },
    { x: 1740, y: 2390, w: 1260, h: 10 },
    { x: 0, y: 2400, w: 3000, h: 600 },
  ],

  fires: [
    { x: 729, y: 1233, scale: 0.9, rise: 40, width: 6, count: 12, speed: 1.2, glow: 1.6 },
    { x: 727, y: 1741, scale: 0.9, rise: 40, width: 6, count: 12, speed: 1.2, glow: 1.6 },
    { x: 987, y: 1233, scale: 0.9, rise: 40, width: 6, count: 12, speed: 1.2, glow: 1.6 },
    { x: 991, y: 1748, scale: 0.9, rise: 40, width: 6, count: 12, speed: 1.2, glow: 1.6 },
    { x: 1252, y: 1237, scale: 0.9, rise: 40, width: 6, count: 12, speed: 1.2, glow: 1.6 },
    { x: 1254, y: 1748, scale: 0.9, rise: 40, width: 6, count: 12, speed: 1.2, glow: 1.6 },
    { x: 1893, y: 1235, scale: 0.9, rise: 40, width: 6, count: 12, speed: 1.2, glow: 1.6 },
    { x: 1887, y: 1752, scale: 0.9, rise: 40, width: 6, count: 12, speed: 1.2, glow: 1.6 },
    { x: 2192, y: 1235, scale: 0.9, rise: 40, width: 6, count: 12, speed: 1.2, glow: 1.6 },
    { x: 2191, y: 1750, scale: 0.9, rise: 40, width: 6, count: 12, speed: 1.2, glow: 1.6 },
    { x: 2506, y: 1238, scale: 0.9, rise: 40, width: 6, count: 12, speed: 1.2, glow: 1.6 },
    { x: 2506, y: 1748, scale: 0.9, rise: 40, width: 6, count: 12, speed: 1.2, glow: 1.6 },
    { x: 1448, y: 616, scale: 0.9, rise: 40, width: 6, count: 12, speed: 1.2, glow: 1.6 },
    { x: 1782, y: 622, scale: 0.9, rise: 40, width: 6, count: 12, speed: 1.2, glow: 1.6 },
    { x: 1448, y: 2286, scale: 0.9, rise: 40, width: 6, count: 12, speed: 1.2, glow: 1.6 },
    { x: 1782, y: 2293, scale: 0.9, rise: 40, width: 6, count: 12, speed: 1.2, glow: 1.6 },
    { x: 1197, y: 1002, scale: 0.45, rise: 24, width: 3, count: 8, speed: 1.4, glow: 2.6 },
    { x: 1213, y: 997, scale: 0.45, rise: 24, width: 3, count: 8, speed: 1.4, glow: 2.6 },
    { x: 1231, y: 990, scale: 0.45, rise: 24, width: 3, count: 8, speed: 1.4, glow: 2.6 },
    { x: 1249, y: 997, scale: 0.45, rise: 24, width: 3, count: 8, speed: 1.4, glow: 2.6 },
    { x: 1264, y: 1002, scale: 0.45, rise: 24, width: 3, count: 8, speed: 1.4, glow: 2.6 },
    { x: 1973, y: 998, scale: 0.45, rise: 24, width: 3, count: 8, speed: 1.4, glow: 2.6 },
    { x: 1989, y: 993, scale: 0.45, rise: 24, width: 3, count: 8, speed: 1.4, glow: 2.6 },
    { x: 2007, y: 986, scale: 0.45, rise: 24, width: 3, count: 8, speed: 1.4, glow: 2.6 },
    { x: 2025, y: 993, scale: 0.45, rise: 24, width: 3, count: 8, speed: 1.4, glow: 2.6 },
    { x: 2040, y: 998, scale: 0.45, rise: 24, width: 3, count: 8, speed: 1.4, glow: 2.6 },
    { x: 1198, y: 1938, scale: 0.45, rise: 24, width: 3, count: 8, speed: 1.4, glow: 2.6 },
    { x: 1214, y: 1933, scale: 0.45, rise: 24, width: 3, count: 8, speed: 1.4, glow: 2.6 },
    { x: 1232, y: 1926, scale: 0.45, rise: 24, width: 3, count: 8, speed: 1.4, glow: 2.6 },
    { x: 1250, y: 1933, scale: 0.45, rise: 24, width: 3, count: 8, speed: 1.4, glow: 2.6 },
    { x: 1265, y: 1938, scale: 0.45, rise: 24, width: 3, count: 8, speed: 1.4, glow: 2.6 },
    { x: 1973, y: 1936, scale: 0.45, rise: 24, width: 3, count: 8, speed: 1.4, glow: 2.6 },
    { x: 1989, y: 1931, scale: 0.45, rise: 24, width: 3, count: 8, speed: 1.4, glow: 2.6 },
    { x: 2007, y: 1924, scale: 0.45, rise: 24, width: 3, count: 8, speed: 1.4, glow: 2.6 },
    { x: 2025, y: 1931, scale: 0.45, rise: 24, width: 3, count: 8, speed: 1.4, glow: 2.6 },
    { x: 2040, y: 1936, scale: 0.45, rise: 24, width: 3, count: 8, speed: 1.4, glow: 2.6 },
  ],

  interactables: [
    // The great doors back out to the gate passage (a fixed point outside, by Sir Bastian).
    { id: 'b2b_exit', label: 'Leave the Keep', x: 2770, y: 1500, range: 110, caveExit: true, exitTo: { scene: 'B2', x: 2225, y: 1470 } },
    { id: 'b2b_stairs_up', label: 'Stairs Up', x: 1620, y: 660, range: 120, cave: 'B2C', enterAt: { x: 1606, y: 960, rotation: 0 } },
    { id: 'b2b_stairs_down', label: 'Stairs Down', x: 1620, y: 2340, range: 120, cave: 'B2D', enterAt: { x: 1535, y: 1810, rotation: Math.PI } },
  ],
  // The court (2026-12-19, Danny). States are applied by main.js's
  // applyCastleResidents() on every entry. Before the player has spoken to the
  // king, Namira and Elspeth only talk about why they've come to see him.
  // Once he gives the player his quest, Namira walks over to the player, then
  // Elspeth does (chaseTalk across the whole hall, switched on by main.js).
  npcs: [
    {
      id: 'king_aldric', name: 'King Aldric', role: 'KING OF ALDERMOOR',
      sprite: 'assets/images/king_aldric_overhead.png',
      portrait: 'assets/images/king_aldric.png',
      // Stands on the marble platform in front of his throne, facing the hall.
      x: 430, y: 1500, speed: 0, startsHome: false, rotation: -Math.PI / 2,
      dialog: { line: '…', responses: ['Leave.'] }, // built in main.js (buildKingDialog)
    },
    {
      id: 'namira_castle', name: 'Namira Vesper', role: 'ARCANIST',
      sprite: 'assets/images/namira_vesper_overhead.png',
      portrait: 'assets/images/namira_vesper.png',
      // Waits at a polite distance down the carpet, facing the throne. Gone for
      // good (defeated) once she has left for the Collegium (main.js namiraLeft).
      x: 1080, y: 1450, speed: 45, startsHome: false, rotation: Math.PI / 2,
      routine: [{ do: 'goto', x: 1080, y: 1450 }, { do: 'wait', s: 60, long: true, face: Math.PI / 2 }],
      aggroZone: { x: 215, y: 995, w: 2615, h: 1030 }, aggroRange: 1, chaseSpeed: 90, giveUpRange: 4000,
      dialog: { line: '…', responses: ['Leave.'] }, // built in main.js (buildNamiraCastleDialog)
    },
    {
      id: 'elspeth_varrick', name: 'Dame Elspeth Varrick', role: 'KNIGHT OF THE CROWN',
      sprite: 'assets/images/dame_elspeth_varrick_overhead.png',
      portrait: 'assets/images/dame_elspeth_varrick.png',
      // The only rider known to have come back. Stands nearer the throne than
      // Namira, facing it; once she has told the player her story she walks
      // the hall slowly for the rest of the game (main.js ELSPETH_ROAM). Injured: slow.
      x: 800, y: 1560, speed: 30, startsHome: false, rotation: Math.PI / 2,
      routine: [{ do: 'goto', x: 800, y: 1560 }, { do: 'wait', s: 60, long: true, face: Math.PI / 2 }],
      aggroZone: { x: 215, y: 995, w: 2615, h: 1030 }, aggroRange: 1, chaseSpeed: 70, giveUpRange: 4000,
      dialog: { line: '…', responses: ['Leave.'] }, // built in main.js (buildElspethDialog)
    },
  ],
  buildings: [],
  chests: [],
  battles: [],
  ambushes: [],
  exits: [],
};
