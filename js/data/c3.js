// Scene C3 — HALLOWMERE FOREST (overworld row C, column 3 — EAST of C2
// Windmarch Grassland, WEST of C4 Woods, SOUTH of B3 Town)
// World coordinates: 3000x3000. Origin top-left.
//
// Old deciduous woodland in the west that thickens into near-primeval forest as
// it runs east to the shore of a great still lake. The ancient Temple of Aeluna
// stands on an island at the lake's heart — a circular colonnaded pergola under
// a domed roof, on a flagstone plaza carved with sun/moon/star figures, ringed
// by standing stones. A weathered jetty on the island's west shore faces a
// matching one on the mainland, with the broken stumps of a drowned causeway
// between them. A cave mouth opens in a rock bluff in the far south-east, and a
// secluded lotus pool sits in the dark forest of the south-west.
//
// CONTENT SO FAR. Built terrain-only on 2026-09-15 (Danny: "no NPCs, enemies,
// or quests yet"); THE LAKEWARDEN was added 2026-09-20 (see the npcs block
// below) — the ferryman the row-C brief owed this scene. 2026-09-24: the
// Lakewarden's dialogue was reworked — he no longer names the silver lotus as
// his fare (that item is deferred), and instead tells his usual explanation
// of the temple's fall, the river rerouted into a moat, and his charge as
// warden over whatever the water is holding back; he now actually ferries the
// player across for a flat 50-gold fee (see buildLakewardenDialog in
// main.js). 2026-09-25: that fee is a ONE-TIME toll (`lakewardenPaid`) — pay
// it once and every crossing after that, either direction, is free. Level 1
// of the temple's interior (scene C3B) went live the same day as the fee,
// reached via the `temple_of_aeluna_entrance` interactable on the island
// plaza (see `interactables`) — its own label is the ONLY temple label now
// (the standalone far-off "Temple of Aeluna" building label was removed
// 2026-09-25, per the project's one-label rule: a visible label should mean
// "you can interact here," so the label rides on the door itself). Still no
// battles, ambushes or chests on this overworld scene itself. The other live
// content is the cave link to D4B (see `interactables`). Everything else the
// row-C brief calls for here — the Silver Lotus hunt, the rootweaver /
// Bramblekin scouts, the temple's deeper levels, the Stone Warden boss and
// the Ward-Shard — is still to come.
//
// EXITS. Bands measured against the art's actual open ground at each edge and
// matched to the neighbour's band so a round trip preserves the player's
// position (switchScene keeps y across a left/right crossing, x across a
// top/bottom one):
//   left -> C2  y1170-1255 — EXACTLY the band c2.js already declares for its
//               `right` exit, taken verbatim as that file instructed. The art's
//               trail meets the left edge across y1120-1320, comfortably wider,
//               so the band sits inside the natural opening with room to spare.
//   top  -> B3  x998-1082 — Kingsreach (unlocked 2026-11-05). B3's south
//               gate road meets the edge further east (its band x1098-1151),
//               so this exit carries toBand: [1098, 1151].
//               The art's gap in the treeline is x1000-1080; the apron was carved one cell wider each side
//               (x960-1120) so the band is a comfortable 84px rather than a
//               fiddly 44px of centre travel.
//   right -> none. The lake fills the east edge and drains off it into the
//               river that runs down C4's WEST edge (c4.js: "A river runs down
//               the WEST edge (impassable)"), so the two scenes read as one
//               body of water. C4 has no `left` exit and wants none.
//   bottom -> none. Sealed by forest. NOTE: the overworld grid puts D3 (the
//               Farm) directly south and a comment in d3.js assumes C3 is its
//               northern neighbour, but d3.js has only left/right exits and
//               never had a north one. If that link is ever wanted, the ART
//               needs a trail painted down to the bottom edge first.
//
// COLLISION — auto-classified from the art; no hand-painted walkable guide was
// supplied (same as C2 and C1's round 1). Same pipeline as C2, with two
// additions this scene forced:
//   1. Base test, unchanged from C2: walkable iff (R - G) >= 14 AND
//      max(R,G,B) >= 80. Trails, clearings, sandy shore and the timber docks
//      are warm; canopy (G > R), lake water (blue), shadow and gray boulders
//      all fail it.
//   2. NEW — the temple plaza. Pale flagstone reads neutral-gray, not warm, so
//      the base test threw the whole plaza away and left only the island's
//      sandy shore ring walkable. Fix: INSIDE the plaza disc only (centre
//      2990,1275 r590, fitted to the art), also accept bright non-green paving
//      (V >= 110 and (G - R) < 30). That recovers the paving while leaving the
//      moss, rubble and most column drums blocked, which reads correctly. The
//      domed roof and the stair well beneath it are then stamped solid
//      (disc 2960,1240 r300). 2026-09-24: that solid stamp is exactly where
//      the `temple_of_aeluna_entrance` interactable now sits, just outside
//      its west edge — see `interactables`.
//   3. De-speckle both ways at <4 cells, 1-cell shoulder dilation, forced
//      aprons at the two edge bands, then the collider-clearance pass from C2
//      (full-res EDT thresholded at the 18px collider radius, component
//      labelled) — 90 cells of unreachable ground removed. 328 rects + 4 edge
//      pins (see the pin comment in the array).
//
// ⚠️ TWO WALKABLE REGIONS, NOT ONE — don't "fix" it by dropping the island:
//   A. The MAINLAND (~1.01M px of collider-centre space): the left-edge entry,
//      the NW clearing, the north trail to B3, the shore trail to the mainland
//      dock, the long south-east shore trail down to the cave, AND (since
//      Danny's 2026-10-12 markup opened two spurs into it) the SOUTH-WEST
//      GLADE with the lotus pool. `spawn` sits here.
//   B. The ISLAND (~411k px): its jetty, shore ring and the temple plaza.
//      Unreachable ON FOOT BY DESIGN — the Lakewarden's ferry is the only way
//      over. `temple_of_aeluna_entrance` (x2635,y1245) is reachable from the
//      ferry's island landing (2030,1300) — re-verified after the markup.
// 2026-10-12: background re-rendered (same layout) and the collision touched
// up from Danny's painted C3_Walkable markup — see the block near the end of
// `obstacles`.
// Two small slivers of classification noise (~3k and ~5k px) were dropped.
//
// Engine-verified headlessly against the real World collider (36px circle):
// spawn walkable, every arrival position in C2's band walkable and connected,
// both exit bands reachable, no walkable ground touching any edge outside a
// declared band, and the cave interactable standable and reachable from spawn.
export default {
  id: 'C3',
  name: 'Hallowmere Forest',
  background: 'assets/images/C3_Background.jpg',
  width: 3000,
  height: 3000,

  // On the trail just west of the fork where the north branch leaves for B3.
  // Only a fallback/save anchor — real arrivals come in through an edge.
  spawn: { x: 1380, y: 1310 },

  // No `music` key -> the generic overworld track. A lake/temple scene probably
  // wants its own; give it one when the area gets content.

  obstacles: [
    { x: 0, y: 0, w: 980, h: 120 },
    { x: 1100, y: 0, w: 1900, h: 120 },
    { x: 0, y: 120, w: 960, h: 40 },
    { x: 1120, y: 120, w: 1880, h: 100 },
    { x: 1140, y: 240, w: 1860, h: 60 },
    { x: 0, y: 260, w: 900, h: 20 },
    { x: 0, y: 280, w: 860, h: 20 },
    { x: 0, y: 300, w: 660, h: 20 },
    { x: 1240, y: 300, w: 1760, h: 60 },
    { x: 0, y: 320, w: 600, h: 20 },
    { x: 0, y: 340, w: 580, h: 10 },
    { x: 0, y: 350, w: 350, h: 10 },
    { x: 425, y: 350, w: 155, h: 10 },
    { x: 0, y: 375, w: 325, h: 5 },
    { x: 425, y: 375, w: 135, h: 5 },
    { x: 0, y: 360, w: 350, h: 15 },
    { x: 425, y: 360, w: 135, h: 15 },
    { x: 1200, y: 360, w: 1800, h: 20 },
    { x: 0, y: 380, w: 325, h: 20 },
    { x: 1120, y: 380, w: 1880, h: 40 },
    { x: 0, y: 400, w: 300, h: 20 },
    { x: 0, y: 425, w: 300, h: 15 },
    { x: 350, y: 425, w: 10, h: 15 },
    { x: 0, y: 420, w: 300, h: 5 },
    { x: 1100, y: 420, w: 1900, h: 20 },
    { x: 0, y: 440, w: 300, h: 40 },
    { x: 1060, y: 440, w: 1940, h: 20 },
    { x: 1040, y: 460, w: 1960, h: 40 },
    { x: 0, y: 525, w: 275, h: 15 },
    { x: 0, y: 500, w: 275, h: 25 },
    { x: 0, y: 480, w: 300, h: 20 },
    { x: 1020, y: 500, w: 1580, h: 20 },
    { x: 2680, y: 500, w: 320, h: 80 },
    { x: 1000, y: 520, w: 1540, h: 20 },
    { x: 0, y: 575, w: 300, h: 5 },
    { x: 0, y: 540, w: 275, h: 35 },
    { x: 1000, y: 540, w: 1500, h: 20 },
    { x: 980, y: 560, w: 1480, h: 20 },
    { x: 0, y: 580, w: 300, h: 20 },
    { x: 980, y: 580, w: 1460, h: 20 },
    { x: 2620, y: 580, w: 380, h: 20 },
    { x: 0, y: 625, w: 380, h: 15 },
    { x: 0, y: 600, w: 325, h: 25 },
    { x: 375, y: 600, w: 5, h: 25 },
    { x: 960, y: 600, w: 1460, h: 20 },
    { x: 2600, y: 600, w: 400, h: 20 },
    { x: 940, y: 620, w: 1460, h: 40 },
    { x: 2580, y: 620, w: 200, h: 20 },
    { x: 2840, y: 620, w: 160, h: 20 },
    { x: 0, y: 640, w: 400, h: 60 },
    { x: 2520, y: 640, w: 20, h: 20 },
    { x: 2600, y: 640, w: 80, h: 20 },
    { x: 2860, y: 640, w: 140, h: 40 },
    { x: 920, y: 660, w: 1480, h: 20 },
    { x: 2480, y: 660, w: 60, h: 20 },
    { x: 920, y: 680, w: 1620, h: 20 },
    { x: 2940, y: 680, w: 20, h: 20 },
    { x: 2980, y: 680, w: 20, h: 20 },
    { x: 0, y: 700, w: 440, h: 60 },
    { x: 920, y: 700, w: 1600, h: 20 },
    { x: 920, y: 720, w: 1320, h: 20 },
    { x: 2300, y: 720, w: 180, h: 60 },
    { x: 900, y: 740, w: 1340, h: 20 },
    { x: 0, y: 760, w: 460, h: 20 },
    { x: 900, y: 760, w: 1320, h: 20 },
    { x: 2600, y: 760, w: 40, h: 20 },
    { x: 0, y: 780, w: 480, h: 20 },
    { x: 900, y: 780, w: 1300, h: 20 },
    { x: 2300, y: 780, w: 140, h: 20 },
    { x: 2580, y: 780, w: 20, h: 20 },
    { x: 0, y: 800, w: 560, h: 20 },
    { x: 900, y: 800, w: 1280, h: 40 },
    { x: 2300, y: 800, w: 120, h: 20 },
    { x: 2920, y: 800, w: 20, h: 20 },
    { x: 0, y: 820, w: 580, h: 20 },
    { x: 640, y: 825, w: 10, h: 15 },
    { x: 2300, y: 820, w: 100, h: 20 },
    { x: 2920, y: 820, w: 40, h: 20 },
    { x: 0, y: 850, w: 675, h: 10 },
    { x: 0, y: 840, w: 650, h: 10 },
    { x: 880, y: 850, w: 1280, h: 50 },
    { x: 900, y: 840, w: 1260, h: 10 },
    { x: 2280, y: 840, w: 60, h: 20 },
    { x: 2520, y: 840, w: 5, h: 10 },
    { x: 2920, y: 850, w: 30, h: 30 },
    { x: 2920, y: 840, w: 55, h: 10 },
    { x: 2260, y: 860, w: 80, h: 20 },
    { x: 2220, y: 880, w: 120, h: 40 },
    { x: 2920, y: 880, w: 20, h: 20 },
    { x: 900, y: 1025, w: 1220, h: 15 },
    { x: 925, y: 925, w: 1195, h: 100 },
    { x: 900, y: 900, w: 1220, h: 25 },
    { x: 2460, y: 900, w: 40, h: 40 },
    { x: 2200, y: 920, w: 120, h: 80 },
    { x: 2460, y: 940, w: 60, h: 20 },
    { x: 2880, y: 950, w: 20, h: 10 },
    { x: 2460, y: 960, w: 80, h: 20 },
    { x: 2820, y: 975, w: 180, h: 5 },
    { x: 2820, y: 960, w: 80, h: 15 },
    { x: 2800, y: 980, w: 200, h: 20 },
    { x: 2200, y: 1000, w: 100, h: 40 },
    { x: 2760, y: 1000, w: 240, h: 20 },
    { x: 2740, y: 1020, w: 260, h: 20 },
    { x: 2200, y: 1040, w: 80, h: 40 },
    { x: 2500, y: 1040, w: 20, h: 20 },
    { x: 2720, y: 1040, w: 280, h: 40 },
    { x: 2500, y: 1060, w: 40, h: 20 },
    { x: 0, y: 1080, w: 100, h: 20 },
    { x: 2220, y: 1080, w: 40, h: 80 },
    { x: 2700, y: 1080, w: 300, h: 20 },
    { x: 420, y: 1100, w: 5, h: 20 },
    { x: 925, y: 1100, w: 1175, h: 20 },
    { x: 2680, y: 1100, w: 320, h: 60 },
    { x: 975, y: 1125, w: 1125, h: 15 },
    { x: 925, y: 1120, w: 1175, h: 5 },
    { x: 1025, y: 1150, w: 1075, h: 10 },
    { x: 975, y: 1140, w: 1125, h: 10 },
    { x: 1050, y: 1175, w: 1030, h: 5 },
    { x: 1025, y: 1160, w: 1055, h: 15 },
    { x: 2200, y: 1160, w: 40, h: 60 },
    { x: 2660, y: 1160, w: 340, h: 200 },
    { x: 1050, y: 1180, w: 1030, h: 20 },
    { x: 1150, y: 1200, w: 930, h: 20 },
    { x: 640, y: 1225, w: 10, h: 15 },
    { x: 740, y: 1220, w: 140, h: 20 },
    { x: 1160, y: 1220, w: 160, h: 5 },
    { x: 1380, y: 1220, w: 60, h: 5 },
    { x: 1500, y: 1220, w: 580, h: 20 },
    { x: 640, y: 1250, w: 260, h: 10 },
    { x: 640, y: 1240, w: 10, h: 10 },
    { x: 700, y: 1240, w: 200, h: 10 },
    { x: 1500, y: 1240, w: 480, h: 40 },
    { x: 1500, y: 1280, w: 480, h: 40 },
    { x: 1500, y: 1320, w: 480, h: 60 },
    { x: 1260, y: 1340, w: 60, h: 40 },
    { x: 2160, y: 1360, w: 80, h: 20 },
    { x: 2640, y: 1360, w: 360, h: 20 },
    { x: 1260, y: 1380, w: 820, h: 20 },
    { x: 2160, y: 1380, w: 100, h: 40 },
    { x: 2700, y: 1380, w: 300, h: 20 },
    { x: 1280, y: 1400, w: 800, h: 40 },
    { x: 2720, y: 1400, w: 280, h: 40 },
    { x: 2220, y: 1420, w: 60, h: 60 },
    { x: 1320, y: 1440, w: 780, h: 20 },
    { x: 2740, y: 1440, w: 260, h: 20 },
    { x: 1340, y: 1460, w: 780, h: 40 },
    { x: 2520, y: 1475, w: 5, h: 45 },
    { x: 2520, y: 1460, w: 5, h: 15 },
    { x: 2760, y: 1460, w: 240, h: 40 },
    { x: 660, y: 1480, w: 520, h: 20 },
    { x: 2200, y: 1480, w: 100, h: 40 },
    { x: 720, y: 1500, w: 480, h: 20 },
    { x: 1360, y: 1500, w: 760, h: 20 },
    { x: 2740, y: 1500, w: 260, h: 20 },
    { x: 720, y: 1520, w: 500, h: 20 },
    { x: 1360, y: 1520, w: 780, h: 20 },
    { x: 2240, y: 1520, w: 80, h: 40 },
    { x: 2500, y: 1520, w: 25, h: 40 },
    { x: 2760, y: 1520, w: 240, h: 20 },
    { x: 720, y: 1540, w: 520, h: 20 },
    { x: 1380, y: 1540, w: 760, h: 20 },
    { x: 2840, y: 1540, w: 60, h: 20 },
    { x: 2980, y: 1540, w: 20, h: 35 },
    { x: 2980, y: 1825, w: 20, h: 75 },
    { x: 0, y: 1575, w: 375, h: 25 },
    { x: 0, y: 1560, w: 400, h: 15 },
    { x: 720, y: 1560, w: 540, h: 20 },
    { x: 1400, y: 1560, w: 760, h: 40 },
    { x: 2240, y: 1560, w: 100, h: 40 },
    { x: 2460, y: 1560, w: 40, h: 20 },
    { x: 700, y: 1580, w: 560, h: 20 },
    { x: 0, y: 1600, w: 350, h: 20 },
    { x: 700, y: 1600, w: 580, h: 20 },
    { x: 1400, y: 1600, w: 780, h: 40 },
    { x: 2260, y: 1600, w: 100, h: 20 },
    { x: 0, y: 1625, w: 350, h: 15 },
    { x: 475, y: 1625, w: 5, h: 15 },
    { x: 0, y: 1620, w: 350, h: 5 },
    { x: 740, y: 1620, w: 540, h: 40 },
    { x: 2260, y: 1620, w: 120, h: 40 },
    { x: 0, y: 1675, w: 375, h: 25 },
    { x: 0, y: 1650, w: 350, h: 25 },
    { x: 0, y: 1640, w: 350, h: 10 },
    { x: 1420, y: 1640, w: 760, h: 40 },
    { x: 760, y: 1660, w: 540, h: 20 },
    { x: 2280, y: 1660, w: 80, h: 20 },
    { x: 780, y: 1680, w: 520, h: 20 },
    { x: 1440, y: 1680, w: 760, h: 20 },
    { x: 2300, y: 1680, w: 60, h: 20 },
    { x: 0, y: 1700, w: 460, h: 40 },
    { x: 800, y: 1700, w: 520, h: 40 },
    { x: 1480, y: 1700, w: 740, h: 20 },
    { x: 2320, y: 1700, w: 40, h: 60 },
    { x: 1520, y: 1720, w: 720, h: 20 },
    { x: 0, y: 1740, w: 480, h: 40 },
    { x: 820, y: 1740, w: 520, h: 20 },
    { x: 1520, y: 1740, w: 740, h: 20 },
    { x: 2420, y: 1750, w: 140, h: 10 },
    { x: 2420, y: 1740, w: 130, h: 10 },
    { x: 820, y: 1760, w: 540, h: 20 },
    { x: 1540, y: 1760, w: 720, h: 20 },
    { x: 2320, y: 1760, w: 220, h: 20 },
    { x: 0, y: 1780, w: 520, h: 20 },
    { x: 840, y: 1780, w: 40, h: 20 },
    { x: 940, y: 1780, w: 420, h: 20 },
    { x: 1540, y: 1780, w: 1000, h: 20 },
    { x: 0, y: 1800, w: 540, h: 20 },
    { x: 860, y: 1800, w: 20, h: 20 },
    { x: 940, y: 1800, w: 480, h: 20 },
    { x: 1560, y: 1800, w: 980, h: 20 },
    { x: 0, y: 1820, w: 560, h: 20 },
    { x: 940, y: 1820, w: 500, h: 20 },
    { x: 1560, y: 1820, w: 1000, h: 20 },
    { x: 0, y: 1840, w: 580, h: 40 },
    { x: 980, y: 1840, w: 480, h: 35 },
    { x: 980, y: 1875, w: 470, h: 5 },
    { x: 1580, y: 1840, w: 1000, h: 20 },
    { x: 2840, y: 1840, w: 80, h: 20 },
    { x: 1600, y: 1860, w: 1000, h: 20 },
    { x: 2860, y: 1860, w: 60, h: 20 },
    { x: 0, y: 1880, w: 600, h: 20 },
    { x: 1000, y: 1880, w: 450, h: 20 },
    { x: 1600, y: 1880, w: 1040, h: 20 },
    { x: 2880, y: 1880, w: 60, h: 20 },
    { x: 0, y: 1900, w: 640, h: 20 },
    { x: 1000, y: 1900, w: 450, h: 20 },
    { x: 1600, y: 1900, w: 1120, h: 20 },
    { x: 2880, y: 1900, w: 120, h: 60 },
    { x: 0, y: 1920, w: 660, h: 30 },
    { x: 0, y: 1950, w: 650, h: 10 },
    { x: 1060, y: 1925, w: 400, h: 15 },
    { x: 1060, y: 1920, w: 390, h: 5 },
    { x: 1600, y: 1920, w: 1160, h: 20 },
    { x: 1200, y: 1940, w: 260, h: 20 },
    { x: 1600, y: 1940, w: 1220, h: 20 },
    { x: 0, y: 1960, w: 650, h: 40 },
    { x: 1200, y: 1960, w: 275, h: 20 },
    { x: 1620, y: 1960, w: 1380, h: 60 },
    { x: 1220, y: 1980, w: 255, h: 20 },
    { x: 0, y: 2050, w: 600, h: 10 },
    { x: 650, y: 2050, w: 10, h: 10 },
    { x: 0, y: 2025, w: 625, h: 25 },
    { x: 0, y: 2000, w: 650, h: 25 },
    { x: 1640, y: 2020, w: 1360, h: 20 },
    { x: 1660, y: 2040, w: 1340, h: 40 },
    { x: 0, y: 2100, w: 640, h: 40 },
    { x: 0, y: 2060, w: 600, h: 40 },
    { x: 1680, y: 2080, w: 1320, h: 20 },
    { x: 1700, y: 2100, w: 1300, h: 40 },
    { x: 0, y: 2140, w: 680, h: 20 },
    { x: 1780, y: 2140, w: 1220, h: 40 },
    { x: 0, y: 2160, w: 740, h: 40 },
    { x: 1800, y: 2180, w: 1200, h: 20 },
    { x: 0, y: 2200, w: 800, h: 40 },
    { x: 1360, y: 2200, w: 260, h: 20 },
    { x: 1860, y: 2200, w: 1140, h: 20 },
    { x: 1320, y: 2220, w: 320, h: 20 },
    { x: 1880, y: 2220, w: 1120, h: 20 },
    { x: 0, y: 2240, w: 820, h: 60 },
    { x: 1240, y: 2240, w: 440, h: 20 },
    { x: 1920, y: 2240, w: 1080, h: 20 },
    { x: 1220, y: 2260, w: 480, h: 20 },
    { x: 1960, y: 2260, w: 1040, h: 20 },
    { x: 1220, y: 2280, w: 500, h: 20 },
    { x: 1980, y: 2280, w: 1020, h: 40 },
    { x: 0, y: 2300, w: 860, h: 100 },
    { x: 1180, y: 2300, w: 600, h: 20 },
    { x: 1160, y: 2320, w: 620, h: 20 },
    { x: 2020, y: 2320, w: 980, h: 20 },
    { x: 1160, y: 2350, w: 665, h: 10 },
    { x: 1160, y: 2340, w: 640, h: 10 },
    { x: 1875, y: 2340, w: 5, h: 10 },
    { x: 2040, y: 2340, w: 960, h: 20 },
    { x: 1180, y: 2375, w: 670, h: 5 },
    { x: 1180, y: 2360, w: 645, h: 15 },
    { x: 2080, y: 2360, w: 920, h: 20 },
    { x: 1180, y: 2380, w: 670, h: 20 },
    { x: 2100, y: 2380, w: 20, h: 20 },
    { x: 2180, y: 2380, w: 820, h: 40 },
    { x: 0, y: 2400, w: 880, h: 20 },
    { x: 1180, y: 2400, w: 720, h: 20 },
    { x: 0, y: 2420, w: 860, h: 20 },
    { x: 1140, y: 2425, w: 800, h: 15 },
    { x: 1140, y: 2420, w: 760, h: 5 },
    { x: 1925, y: 2420, w: 15, h: 5 },
    { x: 2300, y: 2420, w: 700, h: 20 },
    { x: 0, y: 2440, w: 840, h: 20 },
    { x: 1140, y: 2440, w: 840, h: 20 },
    { x: 2360, y: 2440, w: 640, h: 40 },
    { x: 0, y: 2460, w: 820, h: 40 },
    { x: 1080, y: 2460, w: 940, h: 20 },
    { x: 1020, y: 2480, w: 1000, h: 20 },
    { x: 2420, y: 2480, w: 580, h: 80 },
    { x: 0, y: 2500, w: 800, h: 20 },
    { x: 1000, y: 2500, w: 1100, h: 20 },
    { x: 0, y: 2520, w: 780, h: 20 },
    { x: 1000, y: 2520, w: 1160, h: 20 },
    { x: 0, y: 2540, w: 520, h: 100 },
    { x: 580, y: 2540, w: 200, h: 20 },
    { x: 980, y: 2540, w: 1200, h: 10 },
    { x: 980, y: 2550, w: 1195, h: 10 },
    { x: 620, y: 2560, w: 100, h: 20 },
    { x: 960, y: 2575, w: 1240, h: 5 },
    { x: 960, y: 2560, w: 1215, h: 15 },
    { x: 2440, y: 2560, w: 100, h: 20 },
    { x: 2620, y: 2560, w: 380, h: 80 },
    { x: 940, y: 2580, w: 1260, h: 20 },
    { x: 2440, y: 2580, w: 80, h: 20 },
    { x: 920, y: 2600, w: 1340, h: 40 },
    { x: 2460, y: 2600, w: 60, h: 40 },
    { x: 0, y: 2640, w: 540, h: 20 },
    { x: 880, y: 2640, w: 1380, h: 40 },
    { x: 2600, y: 2640, w: 400, h: 85 },
    { x: 2750, y: 2725, w: 250, h: 15 },
    { x: 0, y: 2660, w: 560, h: 40 },
    { x: 860, y: 2680, w: 1415, h: 20 },
    { x: 0, y: 2700, w: 600, h: 40 },
    { x: 800, y: 2700, w: 1500, h: 20 },
    { x: 760, y: 2720, w: 1540, h: 40 },
    { x: 0, y: 2740, w: 700, h: 20 },
    { x: 2620, y: 2825, w: 5, h: 15 },
    { x: 2800, y: 2825, w: 200, h: 15 },
    { x: 2825, y: 2800, w: 175, h: 25 },
    { x: 2800, y: 2750, w: 200, h: 50 },
    { x: 2750, y: 2740, w: 250, h: 10 },
    { x: 0, y: 2760, w: 2320, h: 20 },
    { x: 0, y: 2780, w: 2360, h: 20 },
    { x: 0, y: 2800, w: 2400, h: 20 },
    { x: 0, y: 2820, w: 2440, h: 20 },
    { x: 0, y: 2875, w: 3000, h: 125 },
    { x: 0, y: 2850, w: 2675, h: 25 },
    { x: 2775, y: 2850, w: 225, h: 25 },
    { x: 0, y: 2840, w: 2625, h: 10 },
    { x: 2800, y: 2840, w: 200, h: 10 },

    // ---- Danny's C3_Walkable markup, 2026-10-12 (blue = walkable, yellow = blocked) ----
    // Re-emitted cells where the paint changed the collision; every rect above
    // that the paint did not touch is unchanged.
    { x: 0, y: 160, w: 980, h: 60 },
    { x: 0, y: 220, w: 960, h: 40 },
    { x: 1120, y: 220, w: 1880, h: 20 },
    { x: 1200, y: 300, w: 40, h: 20 },
    { x: 1160, y: 320, w: 80, h: 20 },
    { x: 1140, y: 340, w: 100, h: 20 },
    { x: 1120, y: 360, w: 40, h: 20 },
    { x: 1075, y: 400, w: 45, h: 20 },
    { x: 1100, y: 380, w: 20, h: 20 },
    { x: 1060, y: 425, w: 40, h: 15 },
    { x: 1075, y: 420, w: 25, h: 5 },
    { x: 980, y: 500, w: 40, h: 20 },
    { x: 960, y: 520, w: 40, h: 40 },
    { x: 940, y: 560, w: 40, h: 40 },
    { x: 920, y: 600, w: 40, h: 20 },
    { x: 920, y: 620, w: 20, h: 20 },
    { x: 900, y: 640, w: 40, h: 20 },
    { x: 2500, y: 640, w: 20, h: 20 },
    { x: 2820, y: 640, w: 40, h: 10 },
    { x: 2825, y: 650, w: 35, h: 30 },
    { x: 900, y: 660, w: 20, h: 20 },
    { x: 2400, y: 660, w: 20, h: 20 },
    { x: 900, y: 680, w: 20, h: 60 },
    { x: 2860, y: 680, w: 80, h: 20 },
    { x: 2960, y: 680, w: 20, h: 20 },
    { x: 2860, y: 700, w: 60, h: 20 },
    { x: 2860, y: 720, w: 80, h: 80 },
    { x: 2860, y: 800, w: 60, h: 60 },
    { x: 2200, y: 840, w: 60, h: 40 },
    { x: 0, y: 875, w: 720, h: 5 },
    { x: 0, y: 860, w: 675, h: 15 },
    { x: 2840, y: 860, w: 80, h: 20 },
    { x: 0, y: 880, w: 700, h: 20 },
    { x: 2180, y: 880, w: 40, h: 20 },
    { x: 2860, y: 880, w: 60, h: 20 },
    { x: 0, y: 900, w: 680, h: 40 },
    { x: 2160, y: 900, w: 60, h: 20 },
    { x: 2580, y: 900, w: 40, h: 20 },
    { x: 2160, y: 920, w: 40, h: 40 },
    { x: 2560, y: 920, w: 80, h: 20 },
    { x: 0, y: 940, w: 660, h: 85 },
    { x: 0, y: 1075, w: 200, h: 5 },
    { x: 250, y: 1075, w: 275, h: 5 },
    { x: 0, y: 1050, w: 600, h: 25 },
    { x: 0, y: 1025, w: 625, h: 25 },
    { x: 2540, y: 940, w: 100, h: 20 },
    { x: 2420, y: 960, w: 40, h: 20 },
    { x: 2540, y: 960, w: 80, h: 20 },
    { x: 2420, y: 980, w: 80, h: 80 },
    { x: 2560, y: 980, w: 40, h: 20 },
    { x: 900, y: 1040, w: 1220, h: 60 },
    { x: 2440, y: 1060, w: 60, h: 20 },
    { x: 250, y: 1080, w: 275, h: 20 },
    { x: 2200, y: 1080, w: 20, h: 80 },
    { x: 2440, y: 1080, w: 100, h: 40 },
    { x: 2500, y: 1120, w: 40, h: 20 },
    { x: 2620, y: 1120, w: 60, h: 20 },
    { x: 2600, y: 1140, w: 80, h: 20 },
    { x: 2600, y: 1160, w: 60, h: 40 },
    { x: 540, y: 1260, w: 400, h: 20 },
    { x: 40, y: 1280, w: 20, h: 20 },
    { x: 240, y: 1280, w: 140, h: 20 },
    { x: 540, y: 1280, w: 440, h: 20 },
    { x: 20, y: 1300, w: 40, h: 20 },
    { x: 200, y: 1300, w: 200, h: 20 },
    { x: 540, y: 1300, w: 500, h: 20 },
    { x: 2600, y: 1300, w: 60, h: 40 },
    { x: 0, y: 1320, w: 60, h: 20 },
    { x: 160, y: 1320, w: 260, h: 20 },
    { x: 540, y: 1320, w: 540, h: 20 },
    { x: 0, y: 1340, w: 440, h: 20 },
    { x: 540, y: 1340, w: 600, h: 40 },
    { x: 2640, y: 1340, w: 20, h: 20 },
    { x: 0, y: 1360, w: 460, h: 40 },
    { x: 560, y: 1380, w: 580, h: 20 },
    { x: 0, y: 1400, w: 480, h: 25 },
    { x: 0, y: 1425, w: 475, h: 15 },
    { x: 560, y: 1400, w: 600, h: 20 },
    { x: 2700, y: 1400, w: 20, h: 20 },
    { x: 580, y: 1420, w: 580, h: 20 },
    { x: 2450, y: 1425, w: 50, h: 15 },
    { x: 2680, y: 1420, w: 40, h: 20 },
    { x: 0, y: 1450, w: 475, h: 10 },
    { x: 0, y: 1440, w: 475, h: 10 },
    { x: 600, y: 1440, w: 560, h: 20 },
    { x: 2420, y: 1450, w: 105, h: 10 },
    { x: 2450, y: 1440, w: 50, h: 10 },
    { x: 2680, y: 1440, w: 60, h: 20 },
    { x: 0, y: 1460, w: 475, h: 40 },
    { x: 620, y: 1460, w: 560, h: 20 },
    { x: 2420, y: 1460, w: 100, h: 40 },
    { x: 2680, y: 1460, w: 80, h: 20 },
    { x: 2700, y: 1480, w: 60, h: 20 },
    { x: 0, y: 1550, w: 400, h: 10 },
    { x: 0, y: 1525, w: 425, h: 25 },
    { x: 0, y: 1500, w: 450, h: 25 },
    { x: 660, y: 1500, w: 60, h: 20 },
    { x: 2440, y: 1500, w: 80, h: 20 },
    { x: 680, y: 1520, w: 40, h: 20 },
    { x: 1340, y: 1520, w: 20, h: 20 },
    { x: 2440, y: 1520, w: 60, h: 20 },
    { x: 660, y: 1540, w: 60, h: 40 },
    { x: 1340, y: 1540, w: 40, h: 20 },
    { x: 2460, y: 1540, w: 40, h: 20 },
    { x: 1360, y: 1560, w: 40, h: 20 },
    { x: 2440, y: 1560, w: 20, h: 20 },
    { x: 1380, y: 1580, w: 20, h: 20 },
    { x: 2440, y: 1580, w: 60, h: 20 },
    { x: 2480, y: 1700, w: 40, h: 20 },
    { x: 1480, y: 1720, w: 40, h: 40 },
    { x: 2480, y: 1720, w: 70, h: 20 },
    { x: 2560, y: 1750, w: 15, h: 10 },
    { x: 1480, y: 1760, w: 60, h: 20 },
    { x: 880, y: 1780, w: 60, h: 40 },
    { x: 2860, y: 1780, w: 40, h: 20 },
    { x: 2840, y: 1800, w: 80, h: 20 },
    { x: 920, y: 1820, w: 20, h: 20 },
    { x: 2820, y: 1820, w: 120, h: 20 },
    { x: 940, y: 1840, w: 40, h: 20 },
    { x: 2580, y: 1840, w: 60, h: 20 },
    { x: 2820, y: 1840, w: 20, h: 20 },
    { x: 2920, y: 1840, w: 20, h: 20 },
    { x: 960, y: 1860, w: 20, h: 20 },
    { x: 2600, y: 1860, w: 60, h: 20 },
    { x: 2820, y: 1860, w: 40, h: 20 },
    { x: 2920, y: 1860, w: 40, h: 20 },
    { x: 960, y: 1880, w: 40, h: 20 },
    { x: 2640, y: 1880, w: 40, h: 20 },
    { x: 2820, y: 1880, w: 60, h: 20 },
    { x: 2940, y: 1880, w: 20, h: 20 },
    { x: 2840, y: 1900, w: 40, h: 20 },
    { x: 2800, y: 1920, w: 40, h: 20 },
    { x: 2860, y: 1920, w: 20, h: 20 },
    { x: 1180, y: 1940, w: 20, h: 40 },
    { x: 2820, y: 1940, w: 60, h: 20 },
    { x: 1240, y: 2000, w: 240, h: 20 },
    { x: 1260, y: 2020, w: 200, h: 20 },
    { x: 1620, y: 2020, w: 20, h: 20 },
    { x: 1280, y: 2040, w: 120, h: 10 },
    { x: 1620, y: 2040, w: 40, h: 20 },
    { x: 640, y: 2100, w: 40, h: 20 },
    { x: 640, y: 2120, w: 80, h: 20 },
    { x: 680, y: 2140, w: 80, h: 20 },
    { x: 1460, y: 2140, w: 60, h: 20 },
    { x: 1760, y: 2140, w: 20, h: 40 },
    { x: 740, y: 2160, w: 60, h: 20 },
    { x: 1440, y: 2160, w: 160, h: 20 },
    { x: 740, y: 2180, w: 80, h: 20 },
    { x: 1400, y: 2180, w: 200, h: 20 },
    { x: 800, y: 2200, w: 40, h: 40 },
    { x: 1320, y: 2200, w: 40, h: 20 },
    { x: 1220, y: 2220, w: 100, h: 20 },
    { x: 820, y: 2240, w: 40, h: 40 },
    { x: 1200, y: 2240, w: 40, h: 20 },
    { x: 1200, y: 2260, w: 20, h: 20 },
    { x: 1940, y: 2260, w: 20, h: 20 },
    { x: 820, y: 2280, w: 60, h: 20 },
    { x: 1180, y: 2280, w: 40, h: 20 },
    { x: 1940, y: 2280, w: 40, h: 20 },
    { x: 860, y: 2300, w: 20, h: 20 },
    { x: 1140, y: 2300, w: 40, h: 20 },
    { x: 860, y: 2320, w: 40, h: 60 },
    { x: 1140, y: 2320, w: 20, h: 40 },
    { x: 2020, y: 2340, w: 20, h: 20 },
    { x: 1160, y: 2360, w: 20, h: 40 },
    { x: 2040, y: 2360, w: 20, h: 20 },
    { x: 860, y: 2380, w: 20, h: 20 },
    { x: 2120, y: 2380, w: 60, h: 40 },
    { x: 1120, y: 2400, w: 60, h: 20 },
    { x: 860, y: 2420, w: 20, h: 20 },
    { x: 1100, y: 2420, w: 40, h: 20 },
    { x: 2160, y: 2420, w: 140, h: 20 },
    { x: 840, y: 2440, w: 40, h: 20 },
    { x: 1060, y: 2440, w: 80, h: 20 },
    { x: 2240, y: 2440, w: 120, h: 20 },
    { x: 820, y: 2460, w: 40, h: 20 },
    { x: 1020, y: 2460, w: 60, h: 20 },
    { x: 2280, y: 2460, w: 80, h: 20 },
    { x: 820, y: 2480, w: 20, h: 20 },
    { x: 980, y: 2480, w: 40, h: 20 },
    { x: 2320, y: 2480, w: 100, h: 20 },
    { x: 800, y: 2500, w: 20, h: 20 },
    { x: 980, y: 2500, w: 20, h: 20 },
    { x: 2360, y: 2500, w: 60, h: 40 },
    { x: 780, y: 2520, w: 40, h: 20 },
    { x: 960, y: 2520, w: 40, h: 20 },
    { x: 520, y: 2540, w: 60, h: 20 },
    { x: 780, y: 2540, w: 20, h: 20 },
    { x: 940, y: 2540, w: 40, h: 20 },
    { x: 2380, y: 2540, w: 40, h: 20 },
    { x: 540, y: 2560, w: 80, h: 20 },
    { x: 720, y: 2560, w: 40, h: 20 },
    { x: 920, y: 2560, w: 40, h: 20 },
    { x: 2600, y: 2560, w: 20, h: 20 },
    { x: 580, y: 2580, w: 160, h: 20 },
    { x: 920, y: 2580, w: 20, h: 20 },
    { x: 2580, y: 2580, w: 40, h: 40 },
    { x: 900, y: 2600, w: 20, h: 20 },
    { x: 880, y: 2620, w: 40, h: 20 },
    { x: 2560, y: 2620, w: 60, h: 20 },
    { x: 2560, y: 2640, w: 40, h: 40 },
    { x: 2540, y: 2680, w: 60, h: 20 },
    { x: 2300, y: 2740, w: 40, h: 20 },
    { x: 2320, y: 2760, w: 80, h: 20 },
    { x: 2360, y: 2780, w: 60, h: 20 },
    { x: 2400, y: 2800, w: 40, h: 20 },
    { x: 2540, y: 2825, w: 80, h: 15 },
    { x: 2540, y: 2820, w: 10, h: 5 },

    // ---- EDGE PINS ----
    // Sub-cell rects one collider radius (18px) clear of each band limit, so
    // the collider CENTRE is penned into exactly the declared band and the
    // player can never press against an edge outside one and hit a silent
    // invisible wall. Top: end at 980 / resume at 1100, penning it to
    // x998-1082. Re-derive if a band moves. (Pattern introduced on C2.) The
    // left pins were removed 2026-10-12 so the west mouth matches C2's widened
    // road: the left band is now the terrain's own run, y1118-1283.
    { x: 940, y: 0, w: 40, h: 120 },
    { x: 1100, y: 0, w: 60, h: 120 },
    // --- new art 2026-10-30: collision delta for the re-rendered background ---
    { x: 2925, y: 700, w: 25, h: 125, note: 'new art 2026-10-30' },
    { x: 2900, y: 875, w: 50, h: 50, note: 'new art 2026-10-30' },
    // new art 2026-10-30: opened (art removed the obstacle): x2500-2575 y1350-1450; x2475-2500 y1350-1425
    // --- Danny markup 2026-10-30: Danny's collision markup (blue = walkable, yellow = blocked), applied on 25px cells ---
    { x: 1075, y: 75, w: 25, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 1075, y: 100, w: 50, h: 50, note: 'Danny markup 2026-10-30' },
    { x: 1100, y: 150, w: 25, h: 50, note: 'Danny markup 2026-10-30' },
    { x: 900, y: 250, w: 25, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 850, y: 275, w: 100, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 1125, y: 275, w: 25, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 850, y: 300, w: 125, h: 50, note: 'Danny markup 2026-10-30' },
    { x: 1100, y: 300, w: 100, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 1100, y: 325, w: 75, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 875, y: 350, w: 50, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 1100, y: 350, w: 100, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2550, y: 500, w: 150, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2525, y: 525, w: 175, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2500, y: 550, w: 200, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2450, y: 575, w: 200, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2425, y: 600, w: 150, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2775, y: 600, w: 75, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2400, y: 625, w: 50, h: 50, note: 'Danny markup 2026-10-30' },
    { x: 2750, y: 625, w: 100, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 650, y: 650, w: 25, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 625, y: 675, w: 75, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2425, y: 675, w: 25, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2850, y: 675, w: 25, h: 225, note: 'Danny markup 2026-10-30' },
    { x: 2250, y: 700, w: 25, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2225, y: 725, w: 75, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2250, y: 750, w: 50, h: 100, note: 'Danny markup 2026-10-30' },
    { x: 725, y: 800, w: 50, h: 75, note: 'Danny markup 2026-10-30' },
    { x: 2250, y: 850, w: 25, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 700, y: 875, w: 100, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2525, y: 875, w: 25, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 675, y: 900, w: 100, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2500, y: 900, w: 75, h: 50, note: 'Danny markup 2026-10-30' },
    { x: 700, y: 925, w: 50, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2825, y: 925, w: 25, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2775, y: 950, w: 100, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2175, y: 975, w: 25, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2750, y: 975, w: 75, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2125, y: 1000, w: 75, h: 75, note: 'Danny markup 2026-10-30' },
    { x: 2725, y: 1000, w: 50, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2700, y: 1025, w: 50, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2425, y: 1050, w: 25, h: 50, note: 'Danny markup 2026-10-30' },
    { x: 2675, y: 1050, w: 50, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2150, y: 1075, w: 50, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2650, y: 1075, w: 50, h: 50, note: 'Danny markup 2026-10-30' },
    { x: 275, y: 1100, w: 125, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2425, y: 1100, w: 75, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2450, y: 1125, w: 50, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 100, y: 1200, w: 125, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 600, y: 1200, w: 25, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2600, y: 1200, w: 75, h: 75, note: 'Danny markup 2026-10-30' },
    { x: 75, y: 1225, w: 250, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 575, y: 1225, w: 75, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 50, y: 1250, w: 325, h: 50, note: 'Danny markup 2026-10-30' },
    { x: 525, y: 1250, w: 100, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 525, y: 1275, w: 25, h: 100, note: 'Danny markup 2026-10-30' },
    { x: 2600, y: 1275, w: 50, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 50, y: 1300, w: 150, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 1275, y: 1300, w: 25, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 75, y: 1325, w: 100, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 1250, y: 1325, w: 75, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2625, y: 1325, w: 25, h: 50, note: 'Danny markup 2026-10-30' },
    { x: 1250, y: 1350, w: 25, h: 50, note: 'Danny markup 2026-10-30' },
    { x: 1300, y: 1350, w: 25, h: 50, note: 'Danny markup 2026-10-30' },
    { x: 525, y: 1375, w: 50, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2075, y: 1375, w: 100, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2625, y: 1375, w: 75, h: 50, note: 'Danny markup 2026-10-30' },
    { x: 1250, y: 1400, w: 50, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2075, y: 1400, w: 125, h: 50, note: 'Danny markup 2026-10-30' },
    { x: 1175, y: 1425, w: 25, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 1275, y: 1425, w: 50, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2650, y: 1425, w: 50, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 1150, y: 1450, w: 50, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 1275, y: 1450, w: 75, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2175, y: 1450, w: 25, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2675, y: 1450, w: 25, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 1175, y: 1475, w: 25, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 1300, y: 1475, w: 50, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2175, y: 1475, w: 50, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 1325, y: 1500, w: 50, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2175, y: 1500, w: 75, h: 75, note: 'Danny markup 2026-10-30' },
    { x: 2725, y: 1500, w: 50, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2750, y: 1525, w: 100, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2950, y: 1525, w: 50, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 1350, y: 1550, w: 25, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2825, y: 1550, w: 25, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2875, y: 1550, w: 100, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 1375, y: 1575, w: 25, h: 50, note: 'Danny markup 2026-10-30' },
    { x: 2200, y: 1575, w: 50, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2200, y: 1600, w: 75, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2225, y: 1625, w: 25, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2350, y: 1650, w: 25, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2350, y: 1675, w: 100, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 500, y: 1700, w: 50, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2350, y: 1700, w: 125, h: 50, note: 'Danny markup 2026-10-30' },
    { x: 475, y: 1725, w: 100, h: 50, note: 'Danny markup 2026-10-30' },
    { x: 2375, y: 1750, w: 50, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 500, y: 1775, w: 50, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 525, y: 1800, w: 25, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 650, y: 2075, w: 50, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 675, y: 2100, w: 75, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 725, y: 2125, w: 50, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 825, y: 2125, w: 50, h: 50, note: 'Danny markup 2026-10-30' },
    { x: 825, y: 2175, w: 75, h: 50, note: 'Danny markup 2026-10-30' },
    { x: 1175, y: 2200, w: 50, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 850, y: 2225, w: 50, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 1125, y: 2225, w: 100, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 850, y: 2250, w: 75, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 1075, y: 2250, w: 125, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 850, y: 2275, w: 100, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 1050, y: 2275, w: 150, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 875, y: 2300, w: 75, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 1025, y: 2300, w: 125, h: 50, note: 'Danny markup 2026-10-30' },
    { x: 900, y: 2325, w: 50, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 1025, y: 2350, w: 150, h: 50, note: 'Danny markup 2026-10-30' },
    { x: 2050, y: 2350, w: 50, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2075, y: 2375, w: 25, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 1000, y: 2400, w: 125, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2100, y: 2400, w: 50, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 1000, y: 2425, w: 100, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 975, y: 2450, w: 100, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 975, y: 2475, w: 50, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 975, y: 2500, w: 25, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2425, y: 2550, w: 25, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2525, y: 2550, w: 75, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2400, y: 2575, w: 50, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2500, y: 2575, w: 100, h: 50, note: 'Danny markup 2026-10-30' },
    { x: 2425, y: 2600, w: 50, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 850, y: 2625, w: 50, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2450, y: 2625, w: 125, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 825, y: 2650, w: 75, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2475, y: 2650, w: 100, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 800, y: 2675, w: 100, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2525, y: 2675, w: 50, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 725, y: 2700, w: 75, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 2575, y: 2700, w: 25, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 725, y: 2725, w: 50, h: 25, note: 'Danny markup 2026-10-30' },
    { x: 700, y: 2750, w: 75, h: 25, note: 'Danny markup 2026-10-30' },
    // Danny markup 2026-10-30: 92 area(s) opened (blue), cut out of the rects above
  ],

  // Landmark proximity labels, doorless so they use their own radius `r`.
  // The cave's label rides on its interactable instead (the project's
  // one-label rule — see D4's "Old Cave"), not on a standalone entry here.
  // The lotus pool in the south-west glade is a fishing spot that only ever
  // gives frogs (2026-12-21, Danny; Vozhik's quest). A spot's own `catch`
  // replaces the scene's table (main.js rollCatch). Cast from the north-east
  // or south rim; nearest standable ground ~190px.
  fishingSpots: [{ x: 690, y: 2340, catch: [{ id: 'frog', weight: 1 }] }],

  buildings: [], // name-only label removed 2026-12-04 (Danny: labels only where you can interact)

  // ---- The cave link to D4B (2026-09-15, Danny's exact coordinates) ----
  // Interacting here drops the player into the D4B Woods Cave at its TOP-LEFT
  // entrance streak (146,63) — the second mouth d4b.js's header always said
  // would "be wired up later". D4B has a matching interactable at that end
  // that returns them to this exact spot. Both points were probed against the
  // real collider before wiring: (2561,2750) has 40px of clearance on the
  // trail just west of the cave arch, and D4B's (146,63) is already open floor.
  //
  // `enterAt` is a NEW field (see main.js's enterCave): without it every cave
  // drops the player at its own `spawn`, which for D4B is the far bottom-right
  // mouth by D4. Reuse it for any future second entrance to an existing cave.
  interactables: [
    // Matthias's clearing (2026-10-10): three chestnuts at its west, north-east
    // and south edges, under the trees. Same checks as the D4/C4 ones.
    {
      id: 'c3_chestnut_1',
      x: 385, y: 520, w: 125, h: 125,
      label: 'A fallen chestnut',
      reward: { item: 'chestnut', qty: 1 },
      message: 'You pick up a chestnut.',
   },
    {
      id: 'c3_chestnut_2',
      x: 760, y: 345, w: 125, h: 125,
      label: 'A fallen chestnut',
      reward: { item: 'chestnut', qty: 1 },
      message: 'You pick up a chestnut.',
   },
    {
      id: 'c3_chestnut_3',
      x: 640, y: 775, w: 125, h: 125,
      label: 'A fallen chestnut',
      reward: { item: 'chestnut', qty: 1 },
      message: 'You pick up a chestnut.',
   },
    {
      id: 'cave_c3_entrance',
      x: 2561, y: 2750,
      range: 173,
      cave: 'D4B',
      enterAt: { x: 146, y: 63 },
      label: 'Hollow Cave',
   },
    // The temple's door (2026-09-24): sits just outside the west edge of the
    // dome/stairwell's stamped-solid collision disc (2960,1240 r300 — see the
    // collision header comment), on a walkable pocket of plaza flagstone
    // confirmed reachable from the Lakewarden's island landing (2030,1300) by
    // a headless BFS over this scene's real obstacles. Only reachable at all
    // once the Lakewarden has ferried the player across (region B, per the
    // THREE WALKABLE REGIONS note above).
    {
      id: 'temple_of_aeluna_entrance',
      x: 2635, y: 1245,
      range: 150,
      cave: 'C3B',
      label: 'Temple of Aeluna',
   },
  ],

  // ---- Static scenery (2026-09-20) ----
  // The Lakewarden's raft, moored off the outer (east) face of the mainland
  // jetty with its long axis pointing across the water at the island. Purely
  // decorative — `props` carry no collision and no interaction (see the props
  // loop in world.js); the open lake is already blocked terrain, and the
  // Lakewarden himself stands on it as a normal NPC drawn on top.
  // Raft art is 136x100, so this centre puts its west edge ~15px off the
  // jetty's mooring posts (deck runs x1355-1462, y1255-1350).
  props: [
    { sprite: 'assets/images/lakewarden_raft.png', x: 1545, y: 1302 },
  ],

  // ---- The Lakewarden (2026-09-20; ferry added same date; dialogue
  // reworked 2026-09-24) ----
  // The ferryman the row-C brief always owed this scene. Stationary on his
  // raft (no routine, no patrol, no home — world.js leaves a speed-0 NPC with
  // no routine exactly where scene data puts him), standing at the shore end
  // of the raft so a player on the jetty is ~58px away, well inside
  // INTERACT_RANGE (141). He is in the water, which is blocked terrain, so
  // his body collider can never pinch the walkable deck.
  //
  // He no longer names the silver lotus as his fare (that item and its quest
  // are deferred until the lotus pool's glade — region C, see the THREE
  // WALKABLE REGIONS note above — has a trail into it). Instead he gives his
  // usual explanation of the temple's fall: evil overran it, the river was
  // torn out of its bed to moat the island, and he is charged with making
  // sure nothing in those halls ever reaches the mainland — hence "Lakewarden":
  // warden over what the lake holds back, not of the lake itself. He gives a
  // dire warning, then actually ferries the player across for a flat 50-gold
  // fee (LAKEWARDEN_FARE in main.js). All of this — the state-built dialog,
  // the ferry cutscene, the fee gate — lives in main.js
  // (buildLakewardenDialog / startFerry / the `lakewardenPayFerry` effect);
  // nothing inline here, deliberately, same reasoning as Calder Rusk.
  npcs: [
    // ---- Thornback boars in the south-west glade (2026-10-12, Danny) ----
    // Same creature AI and stats as C2's boars: mill on a small patrol, charge
    // within aggroRange, fight on contact, give up and trot home past
    // giveUpRange from their spawn. Fights use the forest backdrop (per-NPC
    // `battleBackground`, read by main.js's pendingAggro handler). Every patrol
    // point is >=490px from the travelled trails (spawn -> both exits, the ferry
    // dock and the cave), so walking the shore trail doesn't wake them —
    // heading into the glade does. Re-check that if they're moved.
    {
      id: 'thornback_c3_1', name: 'Thornback Boar', creature: true, enemyId: 'thornback_boar',
      sprite: 'assets/images/thornback_boar_overhead.png',
      portrait: 'assets/images/thornback_boar.png',
      battleBackground: 'assets/images/forest_background.jpg',
      x: 700, y: 1740, speed: 30, chaseSpeed: 150, aggroRange: 420, giveUpRange: 620,
      startsHome: false,
      patrol: [ { x: 700, y: 1740 }, { x: 860, y: 1880 }, { x: 780, y: 1900 } ],
   },
    {
      id: 'thornback_c3_2', name: 'Thornback Boar', creature: true, enemyId: 'thornback_boar',
      sprite: 'assets/images/thornback_boar_overhead.png',
      portrait: 'assets/images/thornback_boar.png',
      battleBackground: 'assets/images/forest_background.jpg',
      x: 880, y: 2060, speed: 30, chaseSpeed: 150, aggroRange: 420, giveUpRange: 620,
      startsHome: false,
      patrol: [ { x: 880, y: 2060 }, { x: 1040, y: 2120 }, { x: 980, y: 2180 } ],
   },
    {
      id: 'thornback_c3_3', name: 'Thornback Boar', creature: true, enemyId: 'thornback_boar',
      sprite: 'assets/images/thornback_boar_overhead.png',
      portrait: 'assets/images/thornback_boar.png',
      battleBackground: 'assets/images/forest_background.jpg',
      x: 980, y: 2280, speed: 30, chaseSpeed: 150, aggroRange: 420, giveUpRange: 620,
      startsHome: false,
      patrol: [ { x: 980, y: 2280 }, { x: 940, y: 2420 }, { x: 900, y: 2520 } ],
   },
    {
      id: 'lakewarden', name: 'The Lakewarden', role: '',
      sprite: 'assets/images/the_lakewarden_overhead.png',
      portrait: 'assets/images/the_lakewarden.png',
      x: 1528, y: 1300, speed: 0, startsHome: false,
      // His dialogue is STATE-BUILT in main.js (buildLakewardenDialog) because
      // it depends on which shore the raft is at: the offer to cross on the
      // mainland side, the offer to come back on the island side. Same pattern
      // as Calder Rusk, whose inline dialog moved out of d1.js for the same
      // reason. Nothing inline here, deliberately — two copies of a character's
      // lines is how they drift apart.
   },
    // ---- Matthias Hazelden (2026-10-10) ----
    // Wanders the upper-left clearing (x330-1000, y280-820) talking about
    // chestnuts to anyone who stands still. His four patrol points are 94px+
    // clear of the tree line. Dialogue is state-built in main.js
    // (buildMateoDialog) because it depends on the mateo_chestnuts quest and
    // on how many chestnuts the player is carrying.
    {
      id: 'mateo_avellaneda', name: 'Matthias Hazelden', role: 'CHESTNUT PHILOSOPHER',
      sprite: 'assets/images/matthias_hazelden_overhead.png',
      portrait: 'assets/images/matthias_hazelden.png',
      x: 560, y: 500, speed: 30, startsHome: false,
      patrol: [
        { x: 560, y: 500 },
        { x: 760, y: 480 },
        { x: 710, y: 643 },
        { x: 520, y: 650 },
      ],
   },
  ],
  // Locked chest at the foot of the glade, past the boars (2026-10-12, Danny).
  chests: [
    { id: 'c3_glade_chest', x: 701, y: 2649, locked: true, gold: 15,
      items: [ { id: 'health_potion', qty: 1 }, { id: 'apple', qty: 1 } ] },
  ],
  battles: [],
  ambushes: [],

  exits: [
    { edge: 'left', yMin: 1118, yMax: 1283, to: 'C2', note: 'the forest trail west to the grassland' },
    { edge: 'top', xMin: 998, xMax: 1082, toBand: [1088, 1142], to: 'B3', note: 'the trail north out of the woods' },
  ],
};
