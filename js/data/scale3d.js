// The 3D test's maps are bigger than the paintings (2026-12-31, Danny: 30%
// for Millmere and the farm). This moves every PLACE in a scene's 2D data out
// by `k` (spawn, doors, labels, routes, exits, interactables, battles...).
// Sizes of things stay as they are (use/talk ranges, smoke puffs, speeds):
// the map grew, not the people. Only used with ?3d (d2_3d.js, d3_3d.js).
const R = (v, k) => Math.round(v * k);
function pt(o, k) { if (o && typeof o.x === 'number') { o.x = R(o.x, k); o.y = R(o.y, k); } }
function rect(o, k) { pt(o, k); if (typeof o?.w === 'number') { o.w = R(o.w, k); o.h = R(o.h, k); } }

export function scaleScene(scene, k, size) {
  scene.width = scene.height = size;
  pt(scene.spawn, k); pt(scene.travel, k);
  for (const key of ['fishingSpots', 'smoke', 'fires', 'waterRipples', 'chests']) for (const o of scene[key] || []) pt(o, k);
  for (const o of scene.interactables || []) rect(o, k);
  for (const o of scene.entrances || []) rect(o, k);
  for (const b of scene.buildings || []) { pt(b, k); pt(b.door, k); if (b.r) b.r = R(b.r, k); }
  for (const b of scene.battles || []) { pt(b, k); pt(b.door, k); }
  for (const a of scene.ambushes || []) { pt(a, k); pt(a.retreat, k); }
  for (const e of scene.exits || []) for (const key of ['xMin', 'xMax', 'yMin', 'yMax']) if (typeof e[key] === 'number') e[key] = R(e[key], k);
  for (const n of scene.npcs || []) {
    pt(n, k);
    if (n.home) { pt(n.home.door, k); pt(n.home.approach, k); }
    for (const st of n.routine || []) pt(st, k);
    for (const p of n.patrol || []) pt(p, k);
  }
}

// Exits between scaled and unscaled maps: each crossing is spread
// proportionally over the other side's band (`toBand`, main.js switchScene).
export function linkExits(scenes, id) {
  const s = scenes[id];
  const across = (e) => (e.edge === 'left' || e.edge === 'right' ? [e.yMin, e.yMax] : [e.xMin, e.xMax]);
  for (const e of s.exits || []) {
    const back = scenes[e.to]?.exits?.find((q) => q.to === id);
    if (!back) continue;
    e.toBand = across(back);
    back.toBand = across(e);
  }
}
