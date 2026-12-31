// World: owns the current scene, player, NPCs, camera, collision, and canvas rendering.
// Layers 1 (scrolling background) and 2 (player/NPC icons) are drawn here.

import * as audio from './audio.js';
import WATER from './data/water.js';

const VIEW_W = 1920;
const VIEW_H = 1080;
const PLAYER_SPEED = 130; // px/sec
const WALK_FLIP_INTERVAL = 0.25; // s — icon mirrors while walking to suggest steps
const COLLIDER = 36; // character collider diameter — a CIRCLE (radius 18) centred on the body; see circleRectOverlap
// Roaming enemies (`creature: true`) start chasing at aggroRange x this and
// give up at giveUpRange x this (2026-12-15, Danny: chase from 50% further).
const CREATURE_RANGE_SCALE = 1.5;
const INTERACT_RANGE = 141; // 90 ×1.5625 — scaled for the 3000×3000 world (2026-08-15)
// Treasure chests (2026-07-24) share one overhead sprite, drawn with the same
// drop shadow as characters. A chest blocks movement (footprint = sprite size)
// until it's emptied, then it's removed from the world entirely.
const CHEST_SPRITE = 'assets/images/treasure_chest_overhead.png';
// How close (px) the player/NPC must be to a home's door point to interact with
// it — and, now, the exact range at which that building's label appears, so the
// label shows iff the door is interactable (2026-07-19, Danny). Bumped 40 -> 50.
const DOOR_RANGE = 79; // 50 ×1.5625 — scaled for the 3000×3000 world (2026-08-15)
const SHOP_HOLD_S = 120; // shopkeepers stay in this long after the player arrives...
const SHOP_STAGGER_S = 30; // ...then leave this far apart (openShops)
const SHADOW_OFFSET = 3; // px, always to the bottom-right regardless of rotation
const SHADOW_ALPHA = 0.46; // multiply blend (see drawSprite) — bumped ~15% up from 0.4
const FADE_S = 0.7; // NPC door fade duration

function rectsOverlap(ax, ay, aw, ah, b) {
  return ax < b.x + b.w && ax + aw > b.x && ay < b.y + b.h && ay + ah > b.y;
}

// Circle-vs-rect overlap: true if a circle centred at (cx,cy) radius r overlaps
// rect b. This is the character collider (2026-07-19, Danny) — a CIRCLE instead
// of a square so bodies glide around building corners instead of catching on
// them. A circle of radius COLLIDER/2 is strictly smaller than the old
// COLLIDER×COLLIDER square (they touch at the edge midpoints; the square's
// corners poke out to r·√2), so the walkable space only ever grows — every door
// / walkout / path already validated against the square stays valid, and hard
// inside corners get "rounded" away.
function circleRectOverlap(cx, cy, r, b) {
  const nx = Math.max(b.x, Math.min(cx, b.x + b.w));
  const ny = Math.max(b.y, Math.min(cy, b.y + b.h));
  const dx = cx - nx, dy = cy - ny;
  return dx * dx + dy * dy < r * r;
}


// ---- Ambient water (2026-10-12) ----
// Decodes a scene's entry in data/water.js into a Float32 flow field + a water
// mask, plus shoreline contour chunks with bounding boxes for culling. Shared
// per scene id (decoded once, not per World instance).
// ---- Hinged doors & gates (2026-12-05) -----------------------------------
// scene.doors: [{ id, hinge:{x,y}, angle (deg, closed direction from the hinge:
// 0 = east, 90 = south), length, width?, style: 'plate'|'banded'|'bars',
// swing?: 'away' (default: opens away from whoever opens it) | 1 | -1 (fixed
// side: +1 turns clockwise on screen), openAngle? (deg, default 90), group?
// (leaves that open together, e.g. a double gate), label? (default 'Gate'),
// key? (item id: the gate is locked, needs that key or a lockpick, and once
// opened stays open for good) }.
// The leaf is a thick line segment from the hinge; it blocks every body by
// circle-vs-segment distance at its CURRENT angle, so it collides while it
// swings and wherever it ends up. `t` runs 0 (shut) -> 1 (open).
const GATE_RANGE = 80;  // player centre to the closed leaf line, to use a gate
const GATE_OPEN_S = 1.8, GATE_CLOSE_S = 0.55; // opening matches the gate's creak
function segPoint(px, py, ax, ay, bx, by) {
  const vx = bx - ax, vy = by - ay, L2 = vx * vx + vy * vy || 1;
  const u = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / L2));
  const cx = ax + vx * u, cy = ay + vy * u;
  return { d: Math.hypot(px - cx, py - cy), cx, cy };
}
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

const WATER_CACHE = {};
function decodeWater(id) {
  const w = WATER[id];
  if (!w) return null;
  if (WATER_CACHE[id]) return WATER_CACHE[id];
  const n = w.n;
  const bin = atob(w.field);
  // Triples (vx, vy, kind) per cell — kind 1 = streaks along the flow,
  // 2 = sea waves (lines across the flow), 0 = not water.
  const f = new Float32Array(n * n * 2);
  const mask = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i++) {
    let vx = bin.charCodeAt(3 * i), vy = bin.charCodeAt(3 * i + 1);
    const kind = bin.charCodeAt(3 * i + 2);
    if (vx > 127) vx -= 256;
    if (vy > 127) vy -= 256;
    f[2 * i] = vx / 127; f[2 * i + 1] = vy / 127;
    if (vx || vy) mask[i] = kind || 1;
  }
  const shores = w.shores.map(([lvl, pts]) => {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let k = 0; k < pts.length; k += 2) {
      if (pts[k] < minX) minX = pts[k]; if (pts[k] > maxX) maxX = pts[k];
      if (pts[k + 1] < minY) minY = pts[k + 1]; if (pts[k + 1] > maxY) maxY = pts[k + 1];
    }
    return { lvl, pts, minX, minY, maxX, maxY };
  });
  // Ambient sound (2026-11-04): distance (world px) from every cell to the
  // nearest river cell (river scenes) and nearest sea cell (kind 2). Other
  // still water — ponds, lakes, the moat — makes no sound.
  const near = (pick) => {
    const d = new Float32Array(n * n).fill(Infinity);
    const q = [];
    for (let i = 0; i < n * n; i++) if (pick(mask[i], i)) { d[i] = 0; q.push(i); }
    if (!q.length) return null;
    // Chamfer pass (8-neighbour, two sweeps) — exact enough for a volume curve.
    const D = Math.SQRT2;
    for (let pass = 0; pass < 2; pass++) {
      const fwd = pass === 0;
      for (let k = 0; k < n * n; k++) {
        const i = fwd ? k : n * n - 1 - k, x = i % n, y = (i / n) | 0;
        const nb = fwd ? [[-1, 0, 1], [0, -1, 1], [-1, -1, D], [1, -1, D]] : [[1, 0, 1], [0, 1, 1], [1, 1, D], [-1, 1, D]];
        for (const [dx, dy, c] of nb) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= n || ny >= n) continue;
          const v = d[ny * n + nx] + c;
          if (v < d[i]) d[i] = v;
        }
      }
    }
    for (let i = 0; i < d.length; i++) d[i] *= w.cell;
    return d;
  };
  // `river: 'largest'` (C3) limits the sound to the biggest body of water.
  let riverPick = (m) => m > 0;
  if (w.river === 'largest') {
    const lab = new Int32Array(n * n); let best = 0, bestSize = 0, L = 0;
    for (let i = 0; i < n * n; i++) {
      if (!mask[i] || lab[i]) continue;
      L += 1; let size = 0; const q = [i]; lab[i] = L;
      while (q.length) {
        const j = q.pop(); size += 1;
        const x = j % n, y = (j / n) | 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy, k = ny * n + nx;
          if (nx >= 0 && ny >= 0 && nx < n && ny < n && mask[k] && !lab[k]) { lab[k] = L; q.push(k); }
        }
      }
      if (size > bestSize) { bestSize = size; best = L; }
    }
    riverPick = (m, i) => lab[i] === best;
  }
  const riverDist = w.river ? near(riverPick) : null;
  const seaDist = near((m) => m === 2);
  return (WATER_CACHE[id] = { n, cell: w.cell, f, mask, shores, riverDist, seaDist, lava: !!w.lava });
}

export class World {
  // Distance in world px from (x, y) to the nearest river and the nearest open
  // sea in this scene (Infinity where the scene has none). Drives the
  // river/ocean ambience volume in main.js.
  // Distance (px) from (x, y) to the nearest code-drawn fire in this scene
  // (scene.fires), for the fire-crackle ambience (2026-11-06). Infinity if none.
  fireDistance(x, y) {
    let best = Infinity;
    for (const f of this.fires) best = Math.min(best, Math.hypot(f.x - x, f.y - y));
    return best;
  }

  waterDistances(x, y) {
    const wd = this.water;
    if (!wd) return { river: Infinity, sea: Infinity };
    const cx = Math.max(0, Math.min(wd.n - 1, Math.floor(x / wd.cell)));
    const cy = Math.max(0, Math.min(wd.n - 1, Math.floor(y / wd.cell)));
    const i = cy * wd.n + cx;
    return { river: wd.riverDist ? wd.riverDist[i] : Infinity, sea: wd.seaDist ? wd.seaDist[i] : Infinity };
  }

  constructor(canvas, scene, images) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    // Separate canvas ABOVE the vignette for world-space labels (building
    // names, NPC names) so the multiply vignette doesn't dim them. Falls back
    // to the main ctx if the labels canvas isn't present (e.g. headless).
    this.labelCtx = (typeof document !== 'undefined' && document.getElementById)
      ? (document.getElementById('labels')?.getContext('2d') || this.ctx)
      : this.ctx;
    this.scene = scene;
    // Static scenery props: copied per-instance (like every other mutable world
    // object) so moving one — the Lakewarden's raft crosses C3's lake — never
    // writes back into the shared scene-data module. A fresh World therefore
    // always starts with the raft at its scene-data mooring; where it ACTUALLY
    // is comes from the saved `ferrySide` flag, re-applied on scene entry.
    this.props = (scene.props || []).map((pr) => ({ ...pr }));
    this.doors = (scene.doors || []).map((d) => ({
      ...d, width: d.width || 12, t: d.open ? 1 : 0, target: d.open ? 1 : 0,
      dir: typeof d.swing === 'number' ? d.swing : 1,
    }));
    // Gates (2026-11-17, B4B's chasm bridge): an obstacle or prop may carry
    // `gate: '<name>'`. A gated obstacle blocks until main.js adds that name
    // here; a gated prop is only DRAWN once it's open. Per-instance, so a fresh
    // World starts with every gate shut; main.js re-opens them from save flags.
    this.openGates = new Set();
    // Drifting mist (2026-11-17, B4B's chasm): `mists: [{x, y, w, h, ...}]`,
    // soft translucent puffs sliding sideways across the rect, drawn over the
    // background and props but under every character. See drawMist().
    this.mists = (scene.mists || []).map((m, i) => ({
      x: m.x, y: m.y, w: m.w, h: m.h,
      count: m.count ?? 26,     // puffs in the band
      speed: m.speed ?? 14,     // px/s sideways drift
      alpha: m.alpha ?? 0.16,   // peak opacity of one puff
      size: m.size ?? 170,      // puff radius
      color: m.color || '200,214,226',
      seed: m.seed ?? i * 0.53,
    }));
    // Glowing veins (2026-12-12, B1D's green lines): `veins: [{ d0, pts:[x,y,...],
    // src?, end? }]`, directed polylines (flow runs first point -> last). Resampled
    // here every 5px with a running distance d (= d0 + arc length) so pulses keep
    // one rhythm across junctions. A soft steady glow (pre-rendered once at a
    // quarter of the map's size) breathes under bright pulses sliding along the
    // flow. `src` fades pulses in at the start, `end` fades them out at the
    // finish. Drawn over the floor, under every character. See drawVeins().
    this.veins = (scene.veins || []).map((v) => {
      const p = v.pts, xs = [], ys = [], ds = [];
      let d = v.d0 || 0, x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const ax = p[i], ay = p[i + 1], bx = p[i + 2], by = p[i + 3];
        const len = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.round(len / 5));
        for (let k = 0; k < n; k++) {
          const t = k / n;
          xs.push(ax + (bx - ax) * t); ys.push(ay + (by - ay) * t); ds.push(d + len * t);
        }
        d += len;
      }
      xs.push(p[p.length - 2]); ys.push(p[p.length - 1]); ds.push(d);
      for (let i = 0; i < xs.length; i++) {
        x0 = Math.min(x0, xs[i]); y0 = Math.min(y0, ys[i]); x1 = Math.max(x1, xs[i]); y1 = Math.max(y1, ys[i]);
      }
      return { pts: p, xs, ys, ds, d0: v.d0 || 0, d1: d, src: !!v.src, end: !!v.end, x0, y0, x1, y1, crystal: v.crystal || null, a: 1 };
    });
    this.veinColor = scene.veinColor || [110, 255, 140];
    this._veinGlow = null;   // built on first draw (needs a DOM canvas)
    this._veinDot = null;
    // Pulsing floor-symbol glow (2026-12-12, B1D's medallions): `glyphGlow:
    // { image, period?, min?, max? }` — a pre-made glow image (any size, scaled
    // to the map) added over the floor with 'lighter', its strength easing
    // between min and max every `period` seconds. See drawGlyphGlow().
    this.glyphGlow = scene.glyphGlow ? {
      image: scene.glyphGlow.image,
      period: scene.glyphGlow.period ?? 6,
      min: scene.glyphGlow.min ?? 0.15,
      max: scene.glyphGlow.max ?? 0.65,
    } : null;
    // Forcefield gates (2026-12-12, B1D): `forcefields: [{ id, x1, y1, x2, y2,
    // on? }]` — straight green energy walls that block the player and every
    // NPC while on, and (via gateBetween) stop chases, strikes and ambushes
    // through them. Toggled together by an interactable with
    // `forcefieldSwitch: true` (main.js). `a` fades the drawing in and out.
    // A forcefield may instead be a RING (2026-12-14, B1E's coffin barrier):
    // `{ id, ring: { x, y, r }, crystals?: [interactable ids] }`. With
    // `crystals` it stays on until every one of those interactables is
    // `collected` (main.js's ringCrystal), and a vein carrying `crystal: id`
    // fades out once that crystal is used. Both are derived each frame in
    // update(), so saving needs nothing beyond the interactables' collected flags.
    this.forcefields = (scene.forcefields || []).map((f) => ({ ...f, on: f.on !== false, a: f.on !== false ? 1 : 0 }));
    for (const f of this.forcefields) if (f.crystals) { f.on = !this.ringCrystalsDone(f); f.a = f.on ? 1 : 0; }
    for (const v of this.veins) if (v.crystal) v.a = this.interactables?.find?.((i) => i.id === v.crystal)?.collected ? 0 : 1;
    this.images = images; // { [src]: HTMLImageElement }
    this.silhouettes = new Map(); // img -> black-silhouette canvas for shadows

    this.player = {
      x: scene.spawn.x,
      y: scene.spawn.y,
      rotation: Math.PI, // facing up (front of icon = bottom)
      moving: false,
      walkTimer: 0,
    };

    this.npcs = scene.npcs.map((n) => {
      // An NPC starts inside their home if explicitly flagged (`startsHome`) or,
      // for backward compatibility, if their routine's first step is 'leaveHome'.
      // NPCs that spawn out in the world (e.g. mid-field) set startsHome: false.
      const startsHome = n.startsHome ?? (!!n.home && n.routine?.[0]?.do === 'leaveHome');
      return {
        ...n,
        patrolIndex: 0,
        waitTimer: 0,
        stuckTimer: 0,
        avoidSign: 0,
        routineIndex: 0,
        timer: 0,
        pause: 0,
        moving: false,
        walkTimer: 0, // drives the same walk-flip mirroring the player uses
        fading: null, // 'in' | 'out'
        alpha: startsHome ? 0 : 1,
        atHome: startsHome,
        // Set once a hostile camp NPC is beaten in battle (2026-07-17). Lives
        // on the instance (the cached-per-session World), so a slain Bramblekin
        // stays gone when the player leaves and returns to D4. A defeated NPC
        // doesn't render, collide, aggro, or take interaction.
        defeated: false,
        ...(startsHome ? { x: n.home.door.x, y: n.home.door.y } : {}),
      };
    });

    // Invisible collectibles: no sprite, just a proximity label + one-time
    // reward. `collected` lives on the instance (not the scene data) so a
    // fresh World always starts with everything available.
    this.interactables = (scene.interactables || []).map((it) => ({ ...it, collected: false }));

    // Battle encounters (2026-07-08): a door position + an enemy id list.
    // `defeated` lives on the instance (not the scene data), same pattern as
    // `collected` above, and is only ever set by main.js once a fight is
    // actually won — see battleNearDoor().
    this.battles = (scene.battles || []).map((b) => ({ ...b, defeated: false }));

    // Treasure chests (2026-07-24): a world sprite with a `locked` state + a
    // stash of gold and/or items. Instance state (locked, gold, items, emptied)
    // lives on the copy — like `collected`/`defeated` above — so a fresh World
    // starts every chest full and shut, and the save system snapshots/restores
    // this per scene. `w`/`h` are the collision footprint (the sprite size);
    // an emptied chest stops blocking and stops rendering. Items are deep-copied
    // so taking from one chest never mutates the shared scene data.
    const chestImg = this.images[CHEST_SPRITE];
    this.chests = (scene.chests || []).map((c) => ({
      ...c,
      locked: !!c.locked,
      // gold can be a fixed number or a {min,max} range rolled once at world
      // build (persisted via the save snapshot, so it doesn't reroll on revisit).
      gold: (c.gold && typeof c.gold === 'object')
        ? Math.floor(Math.random() * (c.gold.max - c.gold.min + 1)) + c.gold.min
        : (c.gold || 0),
      items: (c.items || []).map((it) => ({ ...it })),
      emptied: false,
      w: chestImg ? chestImg.width : 50,
      h: chestImg ? chestImg.height : 28,
    }));

    // Fishing spots (2026-07-17) — specific points the player can fish from,
    // not every body of water. Each is { x, y }; the "Go Fishing" label, the
    // ripple animation, and the interaction all center on this point. The
    // player can fish while within FISH_SPOT_RANGE of it (see
    // fishingSpotNearby()). fishing = { x, y } while a cast is in progress
    // (main.js sets/clears it), drawn as ripples at that same spot.
    this.fishingSpots = (scene.fishingSpots || []).map((s) => ({ ...s }));
    this.fishing = null;

    // Ambient water ripples (2026-09-09) — a persistent, always-on version of
    // the fishing-cast ripple animation for decorating open water (a
    // whirlpool, a spring, something surfacing) rather than marking a
    // fishing spot. Scene data is { x, y } plus optional tunables; drawn in
    // drawWaterRipple() BEHIND the player/NPC sprites (Danny, 2026-09-09),
    // unlike drawRipples() which draws above them — see render()'s draw order.
    // Ambient water animation (2026-10-12): flow streaks + shoreline lapping,
    // from the scene's entry in data/water.js (null where a scene has none).
    this.water = decodeWater(scene.id);
    this.waterParts = [];
    this.waterVis = [];
    this.waterLast = null;
    this.waterRipples = (scene.waterRipples || []).map((w) => ({
      x: w.x,
      y: w.y,
      rings: w.rings ?? 3,      // concentric rings
      period: w.period ?? 2.6,  // seconds per ring's full expand-fade cycle
      maxR: w.maxR ?? 95,       // largest ring radius (px) — bigger than the ~52px fishing ripple
      alpha: w.alpha ?? 0.5,    // peak stroke opacity
      seed: w.seed ?? 0,        // phase offset so multiple ripples don't sync
    }));

    this.cameraY = 0;
    this.cameraX = 0;
    this.interior = null; // interior image while a home dialog is open
    // Set when the player pushes on a scene exit (2026-07-10, replaces the
    // old edgeMessage placeholder): {edge, to, ...} — main.js consumes it
    // each frame and either switches scenes (if the target is built) or
    // shows the "not built yet" toast.
    this.pendingExit = null;

    // Bramblekin toll-camp (D4, reworked 2026-07-11). `camp.region` is a
    // rectangle the player can't cross while the toll's unpaid (`campSealed`,
    // set by main.js): can't ENTER until they've agreed to see the Chief
    // (`campEntered`), then can't LEAVE until they pay. Two stationary guards
    // stand at the region's gates. Hitting the sealed boundary sets
    // `pendingGate` (before entering — the "see the chief" confrontation) or
    // `pendingLeave` (after — the "you're not leaving" turn-back); main.js
    // consumes both, like pendingExit. `_campContact` de-bounces them so they
    // fire once per approach, not every frame the player pushes the line.
    this.camp = scene.camp || null;
    this.campSealed = false;
    this.campEntered = false;
    // Set by main.js once the player draws steel on any camp member (2026-07-17):
    // every Bramblekin then attacks on sight — walking within CAMP_AGGRO_RANGE
    // of an alive one fires `pendingAggro` (a battle with just that one).
    this.campHostile = false;
    this.pendingGate = null;
    this.pendingLeave = null;
    this.pendingAggro = null;
    this._campContact = false;
    // Per-gate armed flag for the proximity confrontation (re-arms once the
    // player leaves the gate's radius) — the guards physically block the
    // opening, so the "see the chief" dialog is triggered by getting NEAR a
    // gate, not by reaching the membrane line behind the guard.
    this.gateArmed = {};

    // Hidden proximity ambushes (D4 Rootweavers): auto-start a battle when the
    // player comes within range. Per-instance `triggered`/`defeated` like
    // `battles`, so a fresh World resets them; `triggered` re-arms with
    // hysteresis after the player leaves (so a fled ambush isn't instant-loop).
    this.ambushes = (scene.ambushes || []).map((a) => ({ ...a, triggered: false, defeated: false }));
    this.pendingAmbush = null;

    // Wandering NPCs flagged `proximityTalk` (Edras the hermit) buttonhole the
    // player on approach: coming within `talkRange` fires `pendingApproach`
    // (main.js opens their dialog), de-bounced per NPC via `_talkArmed` so it
    // fires once and re-arms only after the player backs off past 1.6× range.
    this.pendingApproach = null;

    // Chase-then-talk NPCs (Lily Farrow's lost-gull quest, 2026-09-10): the
    // same charge-in mechanic roaming creatures use (aggroRange/chaseSpeed),
    // but the payoff is dialogue, not a fight. Fires `pendingChaseTalk` once
    // the chaser reaches contact range; main.js opens their dialog and clears
    // it, same shape as pendingApproach above. De-bounced per NPC via
    // `_chaseArmed`.
    this.pendingChaseTalk = null;

    // Animation clock for code-drawn effects (currently campfire smoke).
    this.time = 0;
    // Smoke sources from scene data ({x, y} in world coords), each expanded
    // with tunable defaults. Rendered as rising particle plumes in drawSmoke().
    this.smokes = (scene.smoke || []).map((s) => ({
      x: s.x,
      y: s.y,
      count: s.count ?? 16,     // particles per plume
      rise: s.rise ?? 165,      // how high (px) a particle travels over its life
      drift: s.drift ?? 30,     // sideways sway amplitude (px)
      baseR: s.baseR ?? 11,     // starting particle radius
      growR: s.growR ?? 32,     // extra radius gained over its life
      speed: s.speed ?? 0.16,   // life-cycles per second (lower = slower)
      maxAlpha: s.alpha ?? 0.26,
      seed: s.seed ?? 0,
      color: s.color || [202, 202, 194], // [r,g,b] of the plume's core (2026-12-01: green gas in B1B)
      id: s.id || null,
      hidden: !!s.hidden, // 2026-12-14: switched on by a story beat (B1E's coffin gas)
    }));
    // Torch/campfire flames from scene data ({x, y}) — small flickering fire
    // rising from the base point, drawn additively in drawFire(). Tunable per
    // source; defaults make a small torch flame.
    this.fires = (scene.fires || []).map((f, i) => ({
      x: f.x,
      y: f.y,
      rise: f.rise ?? 26,   // how high (px) the flame reaches
      width: f.width ?? 7,  // sideways spread at the base
      count: f.count ?? 12, // flame particles
      speed: f.speed ?? 1.1,// life-cycles per second (flicker rate)
      scale: f.scale ?? 1,  // overall size multiplier
      glow: f.glow ?? 1,    // base glow radius multiplier (candles use a wider, softer halo)
      seed: f.seed ?? i * 0.37,
    }));
  }

  // Nearest interactable within range (defaults to the same radius as NPC
  // interaction), or null. Collected ones are skipped UNLESS they carry an
  // `emptyMessage` (2026-07-10, e.g. the silo) — those stay interactive so
  // main.js can respond with the empty line instead of silence.
  nearestInteractableInRange() {
    let best = null;
    let bestDist = Infinity;
    for (const it of this.interactables) {
      if (it.inactive) continue; // switched off by main.js until a story beat opens it
      if (it.collected && !it.emptyMessage) continue;
      const range = it.range ?? INTERACT_RANGE;
      const d = Math.hypot(it.x - this.player.x, it.y - this.player.y);
      if (d < range && d < bestDist) { best = it; bestDist = d; }
    }
    return best;
  }

  // Nearest non-emptied chest within interaction range, or null. Same
  // proximity pattern as interactables/home-doors (2026-07-24).
  nearestChestInRange() {
    let best = null;
    let bestDist = INTERACT_RANGE;
    for (const c of this.chests) {
      if (c.emptied) continue;
      const d = Math.hypot(c.x - this.player.x, c.y - this.player.y);
      if (d < bestDist) { best = c; bestDist = d; }
    }
    return best;
  }

  nearestNpcInRange() {
    let best = null;
    let bestDist = Infinity;
    for (const npc of this.npcs) {
      if (npc.atHome || npc.defeated || npc.creature || npc.hidden || npc.leaving) continue; // creatures attack, not talk; hidden ones aren't there yet; `leaving` = a ghost on her scripted walk out
      const d = Math.hypot(npc.x - this.player.x, npc.y - this.player.y);
      // `reach` (2026-11-11): an npc can be talked to from further than
      // INTERACT_RANGE, e.g. B3's chickens, spoken to over their pen fence.
      if (d < (npc.reach || INTERACT_RANGE) && d < bestDist) { best = npc; bestDist = d; }
    }
    // At the door of someone who's in, with the door closer than the passer-by,
    // the player wants the door (2026-12-17: busy streets kept blocking shops).
    if (best) {
      const h = this.homeNpcNearDoor();
      if (h?.atHome && Math.hypot(h.home.door.x - this.player.x, h.home.door.y - this.player.y) < bestDist) return null;
    }
    return best;
  }

  // NPC whose home the player is standing near (for spacebar interaction:
  // enter/talk if they're home, "door is locked" if they're out).
  //
  // A doorway is a single POINT (2026-07-19, Danny — same idea as a fishing
  // spot): each `home.door` sits on the building's path-facing wall, roughly
  // centered, and the player (or an NPC) must be within DOOR_RANGE (40px) of it
  // to interact. Nearest-wins across all homes, since D2's buildings are packed
  // tightly enough that a couple of door radii can overlap. (The old, larger
  // `home.zone` whole-footprint anchor is gone — doorways are precise now.)
  homeNpcNearDoor() {
    let best = null;
    let bestDist = DOOR_RANGE;
    for (const npc of this.npcs) {
      if (!npc.home || npc.defeated) continue;
      const d = Math.hypot(npc.home.door.x - this.player.x, npc.home.door.y - this.player.y);
      if (d < bestDist) { best = npc; bestDist = d; }
    }
    return best;
  }

  // Same shape as homeNpcNearDoor() but for battle encounters (e.g. the
  // kobolds in the Old Barn) — skips ones already marked defeated so a
  // cleared encounter doesn't immediately re-trigger. Nearest-wins for the
  // same reason as homeNpcNearDoor() above.
  battleNearDoor() {
    let best = null;
    let bestDist = INTERACT_RANGE;
    for (const b of this.battles) {
      if (b.defeated) continue;
      const d = Math.hypot(b.door.x - this.player.x, b.door.y - this.player.y);
      if (d < bestDist) { best = b; bestDist = d; }
    }
    return best;
  }

  // The nearest ALREADY-DEFEATED battle door within interaction range, or null.
  // Lets interact() report "The barn is empty." when the player re-approaches a
  // cleared encounter (battleNearDoor() skips defeated ones) — 2026-07-28.
  emptiedBattleNearDoor() {
    let best = null;
    let bestDist = INTERACT_RANGE;
    for (const b of this.battles) {
      if (!b.defeated) continue;
      const d = Math.hypot(b.door.x - this.player.x, b.door.y - this.player.y);
      if (d < bestDist) { best = b; bestDist = d; }
    }
    return best;
  }

  // The nearest fishing spot the player is close enough to fish from (within
  // FISH_SPOT_RANGE), or null. The returned spot's { x, y } is where the label
  // shows, where ripples animate, and where the line is cast.
  fishingSpotNearby() {
    const FISH_SPOT_RANGE = 281; // 180 ×1.5625 — scaled for the 3000×3000 world (2026-08-15)
    let best = null, bestDist = FISH_SPOT_RANGE;
    for (const s of this.fishingSpots) {
      const d = Math.hypot(s.x - this.player.x, s.y - this.player.y);
      if (d < bestDist) { best = s; bestDist = d; }
    }
    return best;
  }

  // ---- Hinged doors & gates (2026-12-05) ----
  doorAngle(d, t = d.t) {
    return ((d.angle + d.dir * (d.openAngle ?? 90) * easeInOut(t)) * Math.PI) / 180;
  }
  doorEnds(d, t = d.t) {
    const a = this.doorAngle(d, t);
    return [d.hinge.x, d.hinge.y, d.hinge.x + Math.cos(a) * d.length, d.hinge.y + Math.sin(a) * d.length];
  }
  doorGroup(d) { return d.group ? this.doors.filter((x) => x.group === d.group) : [d]; }
  doorBusy(d) { return this.doorGroup(d).some((x) => x.t !== x.target); }
  // Nearest gate the player can use: distance to its SHUT line, so a long
  // double gate can be worked from anywhere along it. Not while it's swinging.
  nearestDoorInRange() {
    let best = null, bd = GATE_RANGE;
    for (const d of this.doors) {
      if (d.t !== d.target) continue;
      if ((d.key || d.locked) && d.target === 1) continue; // a key/locked gate, once opened, stays open (no label, no use)
      for (const t of d.t ? [0, d.t] : [0]) { // the doorway line, or the open leaf itself
        const [ax, ay, bx, by] = this.doorEnds(d, t);
        const { d: dist } = segPoint(this.player.x, this.player.y, ax, ay, bx, by);
        if (dist < bd) { best = d; bd = dist; }
      }
    }
    return best;
  }
  // Would leaf `d` touch any body at swing position t?
  doorHitsBody(d, t) {
    const [ax, ay, bx, by] = this.doorEnds(d, t);
    const r = COLLIDER / 2 + d.width / 2;
    return [this.player, ...this.npcs].some((b) => !b.atHome && !b.defeated && !b.hidden
      && segPoint(b.x, b.y, ax, ay, bx, by).d < r - 1);
  }
  // Is there a gate leaf (at its current swing) across the straight line from
  // (ax,ay) to (bx,by)? (2026-12-10, Danny: enemies can't attack through
  // gates.) Creatures won't chase or strike, chaseTalk NPCs won't close in,
  // and ambushes won't spring while one stands between them and the player.
  gateBetween(ax, ay, bx, by) {
    const cross = (ox, oy, px, py, qx, qy) => (px - ox) * (qy - oy) - (py - oy) * (qx - ox);
    for (const f of this.forcefields) {
      if (!f.on) continue;
      if (f.ring) {
        // across the ring = one end inside and one outside, or the line passing through it
        const { x: cx, y: cy, r } = f.ring;
        const ia = Math.hypot(ax - cx, ay - cy) < r, ib = Math.hypot(bx - cx, by - cy) < r;
        if (ia !== ib) return true;
        if (!ia && segPoint(cx, cy, ax, ay, bx, by).d < r) return true;
        continue;
      }
      const d1 = cross(f.x1, f.y1, f.x2, f.y2, ax, ay), d2 = cross(f.x1, f.y1, f.x2, f.y2, bx, by);
      const d3 = cross(ax, ay, bx, by, f.x1, f.y1), d4 = cross(ax, ay, bx, by, f.x2, f.y2);
      if (((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0))) return true;
    }
    if (!this.doors.length) return false;
    for (const d of this.doors) {
      const [cx, cy, dx, dy] = this.doorEnds(d);
      const d1 = cross(cx, cy, dx, dy, ax, ay), d2 = cross(cx, cy, dx, dy, bx, by);
      const d3 = cross(ax, ay, bx, by, cx, cy), d4 = cross(ax, ay, bx, by, dx, dy);
      if (((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0))) return true;
    }
    return false;
  }
  // Open or shut a gate (and the rest of its group). Returns { ok, opening,
  // busy, blocked }. 'away' gates pick their side from where the player stands.
  // A swinging leaf stops when it bumps someone and carries on once they move
  // (updateDoors), so the only refusal is shutting a gate on someone standing
  // in the doorway.
  // Ring barrier (B1E): are all of its crystals used?
  ringCrystalsDone(f) {
    return (f.crystals || []).every((id) => (this.interactables || []).find((i) => i.id === id)?.collected);
  }
  // Distance from (x,y) to a forcefield (segment or ring), and the contact point.
  fieldPoint(f, x, y) {
    if (f.ring) {
      const { x: cx, y: cy, r } = f.ring;
      const dc = Math.hypot(x - cx, y - cy) || 1e-6;
      return { d: Math.abs(dc - r), cx: cx + ((x - cx) / dc) * r, cy: cy + ((y - cy) / dc) * r };
    }
    return segPoint(x, y, f.x1, f.y1, f.x2, f.y2);
  }
  // Flip every forcefield in the scene (B1D's crystal). Returns the new state.
  toggleForcefields() {
    if (!this.forcefields.length) return null;
    const on = !this.forcefields[0].on;
    for (const f of this.forcefields) f.on = on;
    this._nav = null; // smartChase paths must see the new walls
    return on;
  }
  setForcefields(on) {
    for (const f of this.forcefields) { f.on = !!on; f.a = on ? 1 : 0; }
    this._nav = null;
  }
  toggleDoor(d) {
    const leaves = this.doorGroup(d);
    if (leaves.some((l) => l.t !== l.target)) return { ok: false, busy: true };
    const opening = leaves[0].target === 0;
    if (opening) {
      for (const l of leaves) {
        if (typeof l.swing === 'number') { l.dir = l.swing; continue; }
        const a = (l.angle * Math.PI) / 180;
        const side = (this.player.x - l.hinge.x) * -Math.sin(a) + (this.player.y - l.hinge.y) * Math.cos(a);
        l.dir = side > 0 ? -1 : 1;
      }
    } else if (leaves.some((l) => this.doorHitsBody(l, 0))) {
      return { ok: false, opening, blocked: true };
    }
    for (const l of leaves) l.target = opening ? 1 : 0;
    return { ok: true, opening };
  }
  updateDoors(dt) {
    for (const d of this.doors) {
      if (d.t === d.target) continue;
      const step = dt / (d.target ? GATE_OPEN_S : GATE_CLOSE_S);
      const next = d.target > d.t ? Math.min(d.target, d.t + step) : Math.max(d.target, d.t - step);
      if (this.doorHitsBody(d, next)) continue; // someone stepped into the swing: wait for them
      d.t = next;
    }
  }

  // Everything blocking a body at (x, y). `self` is excluded; player and all
  // NPCs block each other. Each blocker is returned with its center point.
  blockersAt(x, y, self) {
    const r = COLLIDER / 2; // circular collider radius (see circleRectOverlap)
    const out = [];
    const isPlayer = self === this.player;
    for (const ob of this.scene.obstacles) {
      // npcOnly rects are invisible-to-the-player steering guards: they keep
      // autonomous NPCs out of a pocket without blocking the player, who
      // moves deliberately and isn't at risk of getting stuck there.
      if (ob.npcOnly && isPlayer) continue;
      if (ob.gate && this.openGates.has(ob.gate)) continue;
      if (circleRectOverlap(x, y, r, ob)) {
        out.push({ id: ob, cx: ob.x + ob.w / 2, cy: ob.y + ob.h / 2 });
      }
    }
    // Treasure chests block movement while they hold loot; an emptied chest is
    // gone and no longer collides (2026-07-24). Footprint = the sprite size,
    // centred on the chest, treated just like an obstacle rect.
    for (const c of this.chests) {
      if (c.emptied) continue;
      const rect = { x: c.x - c.w / 2, y: c.y - c.h / 2, w: c.w, h: c.h };
      if (circleRectOverlap(x, y, r, rect)) out.push({ id: c, cx: c.x, cy: c.y });
    }
    // Forcefields: circle vs the field's segment while it's on. A body already
    // touching the line when it switches on isn't trapped: it may walk off it.
    for (const f of this.forcefields) {
      if (!f.on) continue;
      const hit = this.fieldPoint(f, x, y);
      if (hit.d < r + 6) {
        if (self && this.fieldPoint(f, self.x, self.y).d < r + 6) continue;
        out.push({ id: f, cx: hit.cx, cy: hit.cy });
      }
    }
    // Hinged doors & gates: circle vs the leaf segment at its current angle.
    for (const d of this.doors) {
      const [ax, ay, bx, by] = this.doorEnds(d);
      const hit = segPoint(x, y, ax, ay, bx, by);
      if (hit.d < r + d.width / 2) out.push({ id: d, cx: hit.cx, cy: hit.cy });
    }
    // Body-vs-body is circle-vs-circle: overlap when centres are closer than the
    // sum of the two radii (both COLLIDER/2, so < COLLIDER).
    for (const b of [this.player, ...this.npcs]) {
      if (b === self || b.atHome || b.defeated || b.hidden || b.noBody) continue; // a hidden NPC has no body to bump into; `noBody` = a ghost the player walks through (B1B's Maelis)
      // Unjam (2026-11-08): an NPC whose walk has stalled is briefly "ghosting"
      // (see updateRoutine's goto watchdog) and passes through other NPCs. The
      // player is never ghosted through, either way.
      if (b !== this.player && self !== this.player && self && (self._ghost > 0 || b._ghost > 0)) continue;
      const dx = x - b.x, dy = y - b.y;
      if (dx * dx + dy * dy < COLLIDER * COLLIDER) {
        out.push({ id: b, cx: b.x, cy: b.y });
      }
    }
    return out;
  }

  // A move is legal if it hits nothing — or, when a body is already wedged into
  // something (overlap can happen at spawn or in edge cases), if every remaining
  // blocker was already blocking and the move increases distance from it.
  // Prevents mutual deadlocks: overlapping bodies can always back apart.
  canMove(body, nx, ny) {
    const next = this.blockersAt(nx, ny, body);
    if (next.length === 0) return true;
    const cur = this.blockersAt(body.x, body.y, body);
    return next.every((n) => {
      const was = cur.find((c) => c.id === n.id);
      if (!was) return false;
      const dNow = Math.hypot(body.x - n.cx, body.y - n.cy);
      const dNext = Math.hypot(nx - n.cx, ny - n.cy);
      return dNext > dNow;
    });
  }

  // uiLocked freezes the PLAYER (no movement/input). worldFrozen (defaults to
  // uiLocked) freezes the rest of the world — NPC routines + camp/ambush checks.
  // Fishing passes uiLocked=true but worldFrozen=false so the player stays put
  // while NPCs keep wandering (2026-07-23 — they used to freeze mid-cast).
  update(dt, input, uiLocked, worldFrozen = uiLocked) {
    this.time += dt; // advances even while UI-locked so effects keep drifting
    this.pendingExit = null;
    this.pendingGate = null;
    this.pendingLeave = null;
    this.pendingAmbush = null;
    this.pendingAggro = null;
    this.pendingApproach = null;
    this.pendingChaseTalk = null;
    this.updateDoors(dt);
    for (const f of this.forcefields) {
      if (f.crystals) {
        const on = !this.ringCrystalsDone(f);
        if (on !== f.on) { f.on = on; this._nav = null; }
      }
      f.a = Math.max(0, Math.min(1, f.a + (f.on ? dt / 0.35 : -dt / (f.ring ? 1.4 : 0.5))));
    }
    for (const v of this.veins) {
      if (!v.crystal) continue;
      const used = this.interactables.find((i) => i.id === v.crystal)?.collected;
      v.a = Math.max(0, Math.min(1, v.a + (used ? -dt / 1.2 : dt / 0.4)));
    }
    const p = this.player;
    const preX = p.x, preY = p.y; // pre-move position for the camp membrane clamp
    let dx = 0, dy = 0;

    if (!uiLocked) {
      if (input.left) dx -= 1;
      if (input.right) dx += 1;
      if (input.up) dy -= 1;
      if (input.down) dy += 1;
    }

    p.moving = dx !== 0 || dy !== 0;
    p.walkTimer = p.moving ? p.walkTimer + dt : 0;
    if (p.moving) {
      const len = Math.hypot(dx, dy);
      // Movement scales with the player's Speed stat: main.js sets
      // this.playerSpeedMult each frame (1 -> ×1.0, 2 -> ×1.25, 3 -> ×1.5,
      // the max). Defaults to ×1 if unset (headless tests, pre-boot).
      // scene.playerSpeedScale: a per-scene multiplier (the 3D farm sets it)
      const step = PLAYER_SPEED * (this.playerSpeedMult ?? 1) * (this.scene.playerSpeedScale ?? 1) * dt;
      const nx = p.x + (dx / len) * step;
      const ny = p.y + (dy / len) * step;

      // Front of the icon (its bottom) faces the direction of travel
      p.rotation = Math.atan2(dy, dx) - Math.PI / 2;

      // Axis-separated movement so the player slides along walls
      if (this.canMove(p, nx, p.y)) p.x = nx;
      if (this.canMove(p, p.x, ny)) p.y = ny;

      // Scene edges: exits lead to adjacent scenes (not built yet); otherwise clamp
      const half = COLLIDER / 2;
      if (p.x < half) { p.x = half; this.checkExit('left'); }
      if (p.x > this.scene.width - half) { p.x = this.scene.width - half; this.checkExit('right'); }
      if (p.y < half) { p.y = half; this.checkExit('top'); }
      if (p.y > this.scene.height - half) { p.y = this.scene.height - half; this.checkExit('bottom'); }
    }

    this.updateNpcs(dt, worldFrozen);

    // Camp membrane (can't enter/leave while sealed) + hidden ambush triggers —
    // only while the world is live (a rejected move reverts to the pre-move pos).
    if (!worldFrozen) {
      this.checkCampGates();
      this.checkCampMembrane(preX, preY);
      this.checkCampAggro();
      this.checkAmbushes();
      this.checkApproachTalk();
    }

    // Camera: follows the player on BOTH axes now that scenes (3000×3000) are
    // wider than the viewport (2026-08-08). Each axis is clamped so Layer 1 never
    // scrolls past its edges. When a scene is exactly viewport-sized on an axis
    // (width==VIEW_W), the clamp pins that axis to 0, i.e. the old fixed behavior.
    this.cameraX = Math.min(Math.max(p.x - VIEW_W / 2, 0), Math.max(0, this.scene.width - VIEW_W));
    this.cameraY = Math.min(Math.max(p.y - VIEW_H / 2, 0), Math.max(0, this.scene.height - VIEW_H));
    // A performance pulls the camera onto the musician; k (0-1, eased by
    // main.js) blends from the player-centred view to the musician-centred one.
    const f = this.cameraFocus;
    if (f && f.k > 0) {
      const fx = Math.min(Math.max(f.x - VIEW_W / 2, 0), Math.max(0, this.scene.width - VIEW_W));
      const fy = Math.min(Math.max(f.y - VIEW_H / 2, 0), Math.max(0, this.scene.height - VIEW_H));
      this.cameraX += (fx - this.cameraX) * f.k;
      this.cameraY += (fy - this.cameraY) * f.k;
    }
  }

  // Left/right exits match on a y band (yMin/yMax); top/bottom exits on an
  // x band (xMin/xMax). A match sets pendingExit for main.js to act on.
  checkExit(edge) {
    const p = this.player;
    const exit = this.scene.exits.find((e) => {
      if (e.edge !== edge) return false;
      if (edge === 'left' || edge === 'right') {
        return p.y >= (e.yMin ?? 0) && p.y <= (e.yMax ?? this.scene.height);
      }
      return p.x >= (e.xMin ?? 0) && p.x <= (e.xMax ?? this.scene.width);
    });
    if (exit) this.pendingExit = { ...exit };
  }

  // ---- Bramblekin toll-camp membrane (reworked 2026-07-11) ----
  // While the camp is sealed (toll unpaid), the player can't cross the region
  // boundary: they can't ENTER until they've agreed to see the Chief
  // (campEntered), then can't LEAVE until they pay. Called from update() with
  // the pre-move position, so a rejected move just leaves the player where
  // they were (stopped at the line). Fires pendingGate (entry confrontation)
  // or pendingLeave (turn-back) once per contact — `_campContact` de-bounces
  // it so it doesn't re-fire every frame the player holds into the boundary.
  inCampRegion(x, y) {
    const r = this.camp && this.camp.region;
    return !!r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
  }

  nearestGateId() {
    const p = this.player;
    let best = null, bd = Infinity;
    for (const g of this.camp.gates) {
      const d = Math.hypot(g.x - p.x, g.y - p.y);
      if (d < bd) { bd = d; best = g.id; }
    }
    return best;
  }

  checkCampMembrane(preX, preY) {
    if (!this.camp || !this.camp.region || !this.campSealed) { this._campContact = false; return; }
    const p = this.player;
    const inR = this.inCampRegion(p.x, p.y);
    const violated = this.campEntered ? !inR : inR; // entered→can't leave; else→can't enter
    if (violated) {
      p.x = preX; p.y = preY; // stopped at the boundary
      if (!this._campContact) {
        if (this.campEntered) this.pendingLeave = this.nearestGateId();
        else this.pendingGate = this.nearestGateId();
      }
      this._campContact = true;
    } else {
      this._campContact = false;
    }
  }

  // Gate proximity confrontation (entry). The guards physically block the
  // openings, so the "see the chief" dialog is triggered by getting NEAR a
  // gate — not by reaching the membrane line behind the guard (which the
  // player's collider can't get to). De-bounced per gate via gateArmed.
  checkCampGates() {
    if (!this.camp || !this.campSealed || this.campEntered) return;
    const p = this.player;
    for (const g of this.camp.gates) {
      const gr = g.r ?? 100;
      const d = Math.hypot(g.x - p.x, g.y - p.y);
      if (d < gr) {
        if (this.gateArmed[g.id] !== false && !this.pendingGate) {
          this.pendingGate = g.id;
          this.gateArmed[g.id] = false;
        }
      } else if (d > gr * 1.6) {
        this.gateArmed[g.id] = true;
      }
    }
  }

  // Hostile-camp aggro (2026-07-17): once the player has drawn steel on any
  // Bramblekin, every remaining one attacks on sight — coming within
  // CAMP_AGGRO_RANGE of an alive, undefeated camp member (guard or Chief) fires
  // pendingAggro (main.js starts a one-on-one fight with it). De-bounced per
  // NPC via `_aggroArmed`, re-arming once the player backs off past 1.4×range,
  // so fleeing one fight doesn't instantly restart it while you're still next
  // to the body.
  isCampMember(npc) {
    return npc.bramblekin || npc.id === 'bramblekin_chief';
  }
  checkCampAggro() {
    if (!this.campHostile || this.pendingAggro) return;
    const p = this.player;
    const RANGE = 313; // 200 ×1.5625 — scaled for the 3000×3000 world (2026-08-15)
    for (const npc of this.npcs) {
      if (npc.defeated || npc.atHome || !this.isCampMember(npc)) continue;
      const d = Math.hypot(npc.x - p.x, npc.y - p.y);
      if (d < RANGE) {
        if (npc._aggroArmed !== false) { this.pendingAggro = npc; npc._aggroArmed = false; }
      } else if (d > RANGE * 1.4) {
        npc._aggroArmed = true;
      }
    }
  }

  // Hidden proximity ambushes (Rootweavers): fire pendingAmbush once when the
  // player enters range, re-arming only after they leave (hysteresis), and
  // skipping ones already defeated.
  checkAmbushes() {
    const p = this.player;
    for (const a of this.ambushes) {
      if (a.defeated) continue;
      const range = a.range ?? 70;
      const d = Math.hypot(a.x - p.x, a.y - p.y);
      if (d < range) {
        if (this.gateBetween(a.x, a.y, p.x, p.y)) continue; // can't spring through a shut gate
        if (!a.triggered && !this.pendingAmbush) { this.pendingAmbush = a; a.triggered = true; }
      } else if (d > range * 1.6) {
        a.triggered = false;
      }
    }
  }

  // Proximity dialogue for wandering `proximityTalk` NPCs (Edras the hermit):
  // getting within `talkRange` fires pendingApproach once (main.js opens the
  // NPC's dialog), re-arming only after the player leaves past 1.6× range — so
  // it doesn't re-fire the instant the dialog closes while you're still next to
  // them. Mirrors checkAmbushes' hysteresis; skips defeated / at-home NPCs.
  checkApproachTalk() {
    if (this.pendingApproach) return;
    const p = this.player;
    for (const npc of this.npcs) {
      if (npc.defeated || npc.atHome || !npc.proximityTalk) continue;
      if (this.gateBetween(npc.x, npc.y, p.x, p.y)) continue; // not through a shut gate or a forcefield (2026-12-14, Morvessa)
      const range = npc.talkRange ?? 150;
      const d = Math.hypot(npc.x - p.x, npc.y - p.y);
      if (d < range) {
        if (npc._talkArmed !== false) { this.pendingApproach = npc; npc._talkArmed = false; }
      } else if (d > range * 1.6) {
        npc._talkArmed = true;
      }
    }
  }

  updateNpcs(dt, uiLocked) {
    if (uiLocked) return; // world pauses during dialog
    // Recorded before any movement so we can tell, after the fact, which NPCs
    // actually translated this tick (vs. waiting/fading/paused) — that drives
    // the same walk-flip mirroring the player uses, without threading extra
    // state through every branch below.
    const before = this.npcs.map((n) => ({ x: n.x, y: n.y }));

    for (const npc of this.npcs) {
      if (npc.defeated) continue; // slain — no movement, no routine
      // A `hidden` NPC holds still as well as staying invisible. Without this
      // Orris would wander his patrol while unseen and the ambush would spring
      // from wherever he had drifted to, rather than from the caravan rest.
      if (npc.hidden) continue;
      // Door fades run to completion before anything else
      if (npc.fading) {
        const dir = npc.fading === 'in' ? 1 : -1;
        npc.alpha = Math.min(1, Math.max(0, npc.alpha + (dir * dt) / FADE_S));
        if (npc.alpha === (dir === 1 ? 1 : 0)) {
          if (dir === -1) npc.atHome = true;
          npc.fading = null;
          this.advanceRoutine(npc);
        }
        continue;
      }

      // A musician's performance (2026-11-17, main.js's startPerformance):
      // the musician stands still facing the player; nearby NPCs walk to a
      // spot in a wide circle (`gather`), stop, and face the musician. A
      // stationary NPC's gather spot is where it stands, so it just turns.
      if (npc.performing) { if (npc.performFace != null) npc.rotation = npc.performFace; continue; }
      if (npc.gather) {
        const g = npc.gather;
        if (!g.done) {
          g.t = (g.t || 0) + dt;
          if (this.walkToward(npc, g, dt, 12) || g.t > 6) g.done = true;
        }
        if (g.done) npc.rotation = Math.atan2(-(g.fx - npc.x), g.fy - npc.y);
        continue;
      }

      if (npc.pause > 0) { npc.pause -= dt; continue; }

      // `watchPlayer: range` (2026-11-15, Lady Maelis in B1): a stationary NPC
      // that turns to face the player whenever they're within range. Rotation
      // 0 faces down (south), so the facing vector (dx, dy) maps to atan2(-dx, dy).
      if (npc.watchPlayer && !npc.moving) {
        const wdx = this.player.x - npc.x, wdy = this.player.y - npc.y;
        if (Math.hypot(wdx, wdy) < npc.watchPlayer) npc.rotation = Math.atan2(-wdx, wdy);
      }

      // Roaming creatures (cragclaws, 2026-07-25): mill about their patrol area
      // when calm, but CHARGE the player the moment they come within aggroRange
      // — racing in at chaseSpeed and, on contact, firing pendingAggro so
      // main.js starts the fight (its enemyId picks the combatant). It KEEPS
      // attacking on a short cooldown (`_strikeCd`) rather than a distance
      // hysteresis — the old hysteresis could get stuck "armed=false" while the
      // creature chased just inside re-arm range, so it followed the player
      // forever without ever striking again (Danny, 2026-07-25). The player
      // shakes it by getting `giveUpRange` (500px) from the creature's SPAWN:
      // then it gives up and trots home, resetting for next time. A `_chasing`
      // flag gates the return-home: it only trots home right AFTER giving up a
      // chase, never while calmly patrolling — otherwise the return-home pull
      // fights the patrol (which walks it away from spawn) and the creature
      // just shakes back and forth in place (Danny, 2026-07-26).
      if (npc.creature) {
        const p = this.player;
        if (npc._spawnX == null) { npc._spawnX = npc.x; npc._spawnY = npc.y; npc._strikeCd = 0; }
        if (npc._strikeCd > 0) npc._strikeCd -= dt;
        const d = Math.hypot(p.x - npc.x, p.y - npc.y);
        const playerFromSpawn = Math.hypot(p.x - npc._spawnX, p.y - npc._spawnY);
        // Strike range sits a bit beyond where collision (~36px) + the steer
        // lookahead (~14px) hold the chaser (~50px) so "reaching" the player
        // reliably starts the fight.
        const strike = npc.strikeRange ?? 70;
        // `leash: 'self'` (B1D's roaming gravewrights, 2026-12-12): no home
        // turf; once chasing it keeps on until the player is giveUpRange from
        // the CREATURE. Otherwise giveUpRange counts from its spawn, as before.
        // CREATURE_RANGE_SCALE (2026-12-15, Danny: +50%) widens every roaming
        // enemy's aggro AND give-up range together, so the ratio between them
        // (and every scene's tuning relative to the others) is unchanged.
        const aggro = (npc.aggroRange ?? 400) * CREATURE_RANGE_SCALE;
        const giveUp = (npc.giveUpRange ?? 500) * CREATURE_RANGE_SCALE;
        const leashOk = npc.leash === 'self'
          ? (d < aggro || (npc._chasing && npc._hunting && d < giveUp))
          : (d < aggro && playerFromSpawn < giveUp);
        const chase = leashOk && !this.gateBetween(npc.x, npc.y, p.x, p.y); // a shut gate between them: no chase, no strike
        if (chase) {
          npc._chasing = true;
          if (d < strike && npc._strikeCd <= 0 && !this.pendingAggro) {
            this.pendingAggro = npc;
            npc._strikeCd = npc.strikeCooldown ?? 1.2; // brief grace before it lunges again
          } else {
            const sp = npc.speed;
            npc.speed = npc.chaseSpeed ?? 140; // race in (and stay on the player between strikes)
            // `smartChase` creatures (B1D, a maze) path round walls instead of
            // pushing straight at the player.
            this.walkToward(npc, npc.smartChase ? this.chaseWaypoint(npc, p, dt) : { x: p.x, y: p.y }, dt, 8);
            npc.speed = sp;
          }
          npc._hunting = true;
          continue;
        }
        npc._hunting = false;
        // Just gave up a chase: trot home, then resume patrol. Only runs while
        // `_chasing` — a calmly-patrolling creature skips this and mills below.
        if (npc._chasing) {
          // Home = its spawn; for a `leash: 'self'` roamer, the nearest point
          // of its patrol loop (picked once, when it gives up), resuming the
          // loop from there.
          if (npc._homeIdx == null) {
            npc._homeIdx = 0;
            if (npc.leash === 'self' && npc.patrol && npc.patrol.length) {
              let best = Infinity;
              npc.patrol.forEach((pt, i) => { const dd = Math.hypot(pt.x - npc.x, pt.y - npc.y); if (dd < best) { best = dd; npc._homeIdx = i; } });
            }
          }
          const home = npc.leash === 'self' && npc.patrol ? npc.patrol[npc._homeIdx] : { x: npc._spawnX, y: npc._spawnY };
          const dHome = Math.hypot(home.x - npc.x, home.y - npc.y);
          if (dHome > 8) {
            const sp = npc.speed;
            npc.speed = npc.chaseSpeed ?? 140;
            this.walkToward(npc, npc.smartChase ? this.chaseWaypoint(npc, home, dt) : home, dt, 8);
            npc.speed = sp;
            continue;
          }
          npc._chasing = false; npc._strikeCd = 0; npc.patrolIndex = npc._homeIdx; npc._homeIdx = null; // home — resume patrol
        }
      }

      // Chase-then-talk (Lily Farrow's lost-gull quest, 2026-09-10;
      // generalized for any hostile chase-then-talk NPC, e.g. Ysra
      // Nine-Shells): same charge-in shape as the roaming-creature block
      // above (aggroRange/chaseSpeed, race in via walkToward at chaseSpeed,
      // and the SAME spawn-anchored give-up formula), but contact fires
      // `pendingChaseTalk` (main.js opens dialogue) instead of `pendingAggro`
      // (a fight). Skipped while atHome (she's safe inside) and whenever
      // `chaseTalk` is false — main.js clears that flag on the live npc once
      // her quest resolves (or, for Ysra, once she's paid off).
      //
      // Give-up (2026-09-10; REWORKED 2026-09-10 round 3 — Danny: "no NPC
      // should chase indefinitely, same as enemies"). This now mirrors a
      // roaming creature's giveUpRange-from-spawn EXACTLY: `_territoryX/Y` is
      // captured ONCE, ever, the first time this npc is updated (lazy-init,
      // same pattern as a creature's `_spawnX/_spawnY`) — NOT re-anchored
      // every time a chase starts. An earlier version DID re-anchor per
      // chase episode, which had a real bug: since chaseSpeed exceeds the
      // player's speed, she's typically standing right next to the player
      // the instant a per-episode give-up threshold was crossed — so the
      // very next frame's "is the player close enough to start chasing?"
      // check would immediately re-trigger a brand new chase with a fresh
      // anchor, an effectively infinite loop that LOOKED like she never gave
      // up even though the give-up code was technically firing every time.
      // A single stable lifetime anchor (her starting spot — home turf for a
      // routine NPC, her spawn point for a patrolling one) fixes this the
      // same way it already works for creatures: `chase` below is one
      // combined condition (close enough to her AND not too far from her
      // territory), so closing the gap again can't undo a real give-up —
      // only actually returning near her territory can.
      if (npc.chaseTalk && !npc.atHome) {
        if (npc._territoryX == null) { npc._territoryX = npc.x; npc._territoryY = npc.y; }
        const p = this.player;
        const d = Math.hypot(p.x - npc.x, p.y - npc.y);
        const range = npc.aggroRange ?? 300;
        const playerFromTerritory = Math.hypot(p.x - npc._territoryX, p.y - npc._territoryY);
        // `aggroZone` (2026-11-20, the Emberhold royals): a rect that sets
        // the chase off wherever the player stands inside it, on top of the
        // ordinary aggroRange circle (B4E's great hall, so nobody walks past).
        const z = npc.aggroZone;
        const inZone = !!z && p.x >= z.x && p.x <= z.x + z.w && p.y >= z.y && p.y <= z.y + z.h;
        // A smartChase royal that has started a chase keeps at it until the
        // player is past its giveUpRange (it doesn't drop the chase just
        // because the player stepped back out of the zone/circle).
        const chase = ((npc.smartChase && npc._chasing) || d < range || inZone) && playerFromTerritory < (npc.giveUpRange ?? 500)
          && !this.gateBetween(npc.x, npc.y, p.x, p.y);
        if (npc._chaseArmed === false && npc._rearm > 0) { npc._rearm -= dt; if (npc._rearm <= 0) npc._chaseArmed = true; }
        if (chase) {
          npc._chasing = true;
          const strike = npc.strikeRange ?? 60;
          if (d < strike) {
            if (npc._chaseArmed !== false && !this.pendingChaseTalk) {
              this.pendingChaseTalk = npc;
              npc._chaseArmed = false;
              npc._rearm = npc.rearmAfter || 0; // 0 = only re-arms by leaving range (the old rule)
            }
          } else {
            const sp = npc.speed;
            npc.speed = npc.chaseSpeed ?? 140;
            // `smartChase` (the Emberhold royals, 2026-11-20): their aggro
            // range reaches across rooms, so a straight-line walk would pin
            // them against a wall. They follow a grid path round the walls.
            const goal = npc.smartChase ? this.chaseWaypoint(npc, p, dt) : p;
            this.walkToward(npc, { x: goal.x, y: goal.y }, dt, 8);
            npc.speed = sp;
          }
          continue;
        }
        npc._chasing = false; // out of range, or too far from her territory — resumes routine/patrol below
        npc._path = null;
        if (d > range * 1.4) npc._chaseArmed = true;
      }

      if (npc.routine) { this.updateRoutine(npc, dt); continue; }

      // Simple back-and-forth patrol (NPCs without a routine)
      if (!npc.patrol || npc.patrol.length < 2) continue;
      if (npc.waitTimer > 0) { npc.waitTimer -= dt; continue; }
      const target = npc.patrol[npc.patrolIndex];
      const arrived = this.walkToward(npc, target, dt);
      if (arrived) {
        npc.patrolIndex = (npc.patrolIndex + 1) % npc.patrol.length;
        // A patrol point may carry its own `wait` (s); otherwise the npc's
        // `patrolWait` (B1D's gravewrights walk their long loops without
        // stopping at every bend), otherwise the old 2-5s pause.
        npc.waitTimer = target.wait ?? npc.patrolWait ?? (2 + Math.random() * 3);
      }
    }

    this.npcs.forEach((npc, i) => {
      const moved = Math.hypot(npc.x - before[i].x, npc.y - before[i].y) > 0.01;
      npc.moving = moved;
      npc.walkTimer = moved ? npc.walkTimer + dt : 0;
    });
  }

  // ---- Grid pathing for `smartChase` NPCs (2026-11-20) ----
  // A 20px walkability grid of the scene's TERRAIN (obstacle rects grown by
  // the collider radius; bodies ignored), built once per World. chaseWaypoint
  // re-plans a BFS path to the target every ~0.4s and returns a point a few
  // cells ahead on it (or the target itself once there's a straight clear line).
  navGrid() {
    if (this._nav) return this._nav;
    const C = 20, r = COLLIDER / 2;
    const W = Math.ceil(this.scene.width / C), H = Math.ceil(this.scene.height / C);
    const block = new Uint8Array(W * H);
    for (const ob of this.scene.obstacles) {
      if (ob.gate && this.openGates.has(ob.gate)) continue;
      const x0 = Math.max(0, Math.floor((ob.x - r) / C)), x1 = Math.min(W - 1, Math.floor((ob.x + ob.w + r) / C));
      const y0 = Math.max(0, Math.floor((ob.y - r) / C)), y1 = Math.min(H - 1, Math.floor((ob.y + ob.h + r) / C));
      for (let gy = y0; gy <= y1; gy++) for (let gx = x0; gx <= x1; gx++) {
        if (circleRectOverlap(gx * C + C / 2, gy * C + C / 2, r, ob)) block[gy * W + gx] = 1;
      }
    }
    for (const f of this.forcefields) {
      if (!f.on) continue;
      if (f.ring) {
        const { x: cx, y: cy, r: R } = f.ring, n = Math.ceil((2 * Math.PI * R) / (C / 2));
        for (let i = 0; i < n; i++) {
          const fx = cx + Math.cos((i / n) * 2 * Math.PI) * R, fy = cy + Math.sin((i / n) * 2 * Math.PI) * R;
          for (let gy = Math.floor((fy - r - 6) / C); gy <= Math.floor((fy + r + 6) / C); gy++)
            for (let gx = Math.floor((fx - r - 6) / C); gx <= Math.floor((fx + r + 6) / C); gx++)
              if (gx >= 0 && gy >= 0 && gx < W && gy < H && Math.hypot(gx * C + C / 2 - fx, gy * C + C / 2 - fy) < r + 6) block[gy * W + gx] = 1;
        }
        continue;
      }
      const L = Math.hypot(f.x2 - f.x1, f.y2 - f.y1), n = Math.ceil(L / (C / 2));
      for (let i = 0; i <= n; i++) {
        const fx = f.x1 + (f.x2 - f.x1) * (i / Math.max(1, n)), fy = f.y1 + (f.y2 - f.y1) * (i / Math.max(1, n));
        for (let gy = Math.floor((fy - r - 6) / C); gy <= Math.floor((fy + r + 6) / C); gy++)
          for (let gx = Math.floor((fx - r - 6) / C); gx <= Math.floor((fx + r + 6) / C); gx++)
            if (gx >= 0 && gy >= 0 && gx < W && gy < H && Math.hypot(gx * C + C / 2 - fx, gy * C + C / 2 - fy) < r + 6) block[gy * W + gx] = 1;
      }
    }
    this._nav = { C, W, H, block };
    return this._nav;
  }
  navLineClear(ax, ay, bx, by) {
    const { C, W, block } = this.navGrid();
    const n = Math.ceil(Math.hypot(bx - ax, by - ay) / (C / 2));
    for (let i = 0; i <= n; i++) {
      const x = ax + (bx - ax) * (i / Math.max(1, n)), y = ay + (by - ay) * (i / Math.max(1, n));
      if (block[Math.floor(y / C) * W + Math.floor(x / C)]) return false;
    }
    return true;
  }
  chaseWaypoint(npc, target, dt) {
    const { C, W, H, block } = this.navGrid();
    if (this.navLineClear(npc.x, npc.y, target.x, target.y)) { npc._path = null; return target; }
    npc._pathT = (npc._pathT || 0) - dt;
    if (!npc._path || npc._pathT <= 0) {
      npc._pathT = 0.4;
      const cell = (x, y) => {
        let gx = Math.floor(x / C), gy = Math.floor(y / C);
        if (!block[gy * W + gx]) return gy * W + gx;
        for (let rad = 1; rad < 4; rad++) for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) {
          const nx = gx + dx, ny = gy + dy;
          if (nx >= 0 && ny >= 0 && nx < W && ny < H && !block[ny * W + nx]) return ny * W + nx;
        }
        return -1;
      };
      const s = cell(npc.x, npc.y), g = cell(target.x, target.y);
      npc._path = null;
      if (s >= 0 && g >= 0) {
        const prev = new Int32Array(W * H).fill(-1); prev[s] = s;
        const q = [s]; let head = 0, found = false;
        while (head < q.length && head < 30000) {
          const c = q[head++]; if (c === g) { found = true; break; }
          const cx = c % W, cy = (c / W) | 0;
          for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]) {
            const nx = cx + dx, ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
            const n = ny * W + nx;
            if (block[n] || prev[n] >= 0) continue;
            if (dx && dy && (block[cy * W + nx] || block[ny * W + cx])) continue; // no corner cutting
            prev[n] = c; q.push(n);
          }
        }
        if (found) {
          const path = []; for (let c = g; c !== s; c = prev[c]) path.push(c);
          npc._path = path.reverse().map((c) => ({ x: (c % W) * C + C / 2, y: ((c / W) | 0) * C + C / 2 }));
        }
      }
    }
    if (!npc._path || !npc._path.length) return target;
    // Drop waypoints already reached, then aim at the furthest one (up to 8
    // ahead) that's in a straight clear line.
    while (npc._path.length > 1 && Math.hypot(npc._path[0].x - npc.x, npc._path[0].y - npc.y) < C) npc._path.shift();
    let best = npc._path[0];
    for (let i = Math.min(8, npc._path.length - 1); i > 0; i--) {
      if (this.navLineClear(npc.x, npc.y, npc._path[i].x, npc._path[i].y)) { best = npc._path[i]; break; }
    }
    return best;
  }

  // Steer one tick toward a target; returns true when the NPC has arrived.
  // `arriveDist` is how close counts as "arrived" (default 4px). goHome passes
  // a larger tolerance (2026-07-19): a walkout beside an on-wall door can sit
  // right against the building edge, where the 36px body can't inch to within
  // 4px and instead jitters in place forever — a bigger threshold lets the NPC
  // settle at the doorstep and fade inside.
  walkToward(npc, target, dt, arriveDist = 4) {
    const dx = target.x - npc.x;
    const dy = target.y - npc.y;
    const dist = Math.hypot(dx, dy);
    if (dist < arriveDist) return true;

    // scene.npcSpeedScale: a per-scene multiplier (the 3D farm sets it)
    const moved = this.steer(npc, Math.atan2(dy, dx), Math.min(npc.speed * (this.scene.npcSpeedScale ?? 1) * dt, dist));
    if (moved) {
      npc.stuckTimer = 0;
    } else {
      // Fully boxed in (e.g. the player is standing in the way):
      // wait politely, then try again.
      npc.stuckTimer += dt;
      if (npc.stuckTimer > 1.5) {
        npc.stuckTimer = 0;
        npc.pause = 1 + Math.random();
      }
    }
    return false;
  }

  advanceRoutine(npc) {
    if (!npc.routine) return;
    npc.timer = 0;
    npc.routineIndex = (npc.routineIndex + 1) % npc.routine.length;
    npc._gotoBest = undefined; npc._gotoNoProg = 0;
  }

  // Volume weight (0-0.9) for a door SFX based on how close the player is to
  // that door (2026-07-19, Danny) — with the town staggered, doors open/close
  // constantly, so a distant one should be faint and only a nearby one loud.
  // Full within ~110px, fading to silent past ~620px.
  doorVolume(door) {
    const d = Math.hypot(door.x - this.player.x, door.y - this.player.y);
    const NEAR = 110, FAR = 620;
    return Math.max(0, Math.min(0.9, 0.9 * (FAR - d) / (FAR - NEAR)));
  }

  // Shops are open when the player arrives (2026-12-17, Danny): every vendor with
  // a shop is put behind their counter on each scene entry (main.js enterScene)
  // and stays SHOP_HOLD_S before setting out. They leave one at a time, in a
  // different order each visit, then carry on with their usual routine.
  openShops() {
    const keepers = this.npcs.filter((n) => n.vendor && n.home && n.routine && !n.defeated && !n.hidden)
      .map((n) => [Math.random(), n]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    keepers.forEach((n, i) => {
      n.x = n.home.door.x; n.y = n.home.door.y;
      n.atHome = true; n.alpha = 0; n.fading = null;
      n.routineIndex = Math.max(0, n.routine.findIndex((st) => st.do === 'leaveHome'));
      n.timer = 0; n.pause = 0; n.stuckTimer = 0; n.avoidSign = 0; n._ghost = 0;
      n._gotoBest = n._homeBest = undefined; n._gotoNoProg = n._homeNoProg = 0;
      n.shopHold = SHOP_HOLD_S + i * SHOP_STAGGER_S;
    });
  }

  // Villagers out and about on arrival (2026-12-31, Danny: Millmere should
  // feel like a living town the moment you walk in). For each listed NPC,
  // pick a spot somewhere along its own outdoor route (its walk from its door
  // out through its goto stops and back), spread out so nobody is bunched up
  // and nobody stands at an arrival point (`keepClear`), and drop it there
  // already walking that leg of its routine. NPCs that are already outside
  // are moved too, so every arrival looks like a town mid-afternoon.
  spreadOutdoors(ids, keepClear = []) {
    const R = COLLIDER / 2 + 6;
    const npcs = this.npcs.filter((n) => ids.includes(n.id) && n.home && n.routine && !n.defeated && !n.hidden && !n.vendor);
    const clearAt = (x, y) => !this.scene.obstacles.some((o) => !o.npcOnly && circleRectOverlap(x, y, R, o));
    const opts = new Map();
    for (const n of npcs) {
      const r = n.routine, out = n.home.approach || n.home.door;
      const li = r.findIndex((st) => st.do === 'leaveHome');
      if (li < 0) continue;
      const list = [];
      let px = out.x, py = out.y;
      // walk the routine once round from leaveHome, sampling each outdoor leg
      for (let k = 1; k <= r.length; k++) {
        const i = (li + k) % r.length, st = r[i];
        let tx, ty;
        if (st.do === 'goto') { tx = st.x; ty = st.y; }
        else if (st.do === 'goHome') { tx = out.x; ty = out.y; }
        else continue;
        const len = Math.hypot(tx - px, ty - py), steps = Math.max(1, Math.floor(len / 60));
        for (let j = 1; j <= steps; j++) {
          const f = j / (steps + 1), x = px + (tx - px) * f, y = py + (ty - py) * f;
          if (clearAt(x, y)) list.push({ x, y, step: i, near: Math.hypot(x - out.x, y - out.y) < 140 });
        }
        if (st.do === 'goHome') break;
        px = tx; py = ty;
      }
      // not on their own doorstep, unless there's nowhere else
      const away = list.filter((c) => !c.near);
      if (list.length) opts.set(n, away.length ? away : list);
    }
    const chosen = keepClear.map((p) => ({ x: p.x, y: p.y, w: 1.6 }));
    const score = (c) => chosen.reduce((m, q) => Math.min(m, Math.hypot(c.x - q.x, c.y - q.y) / (q.w || 1)), 1e9) * (0.7 + 0.6 * Math.random());   // (a different spread each arrival)
    const todo = [...opts.keys()];
    while (todo.length) {
      // place the most hemmed-in NPC first, at its roomiest spot
      let pick = null;
      for (const n of todo) {
        let best = null;
        for (const c of opts.get(n)) { const sc = score(c); if (!best || sc > best.sc) best = { c, sc }; }
        if (!pick || best.sc < pick.best.sc) pick = { n, best };
      }
      const { n, best: { c } } = pick;
      todo.splice(todo.indexOf(n), 1);
      chosen.push({ x: c.x, y: c.y });
      n.x = c.x; n.y = c.y;
      n.atHome = false; n.alpha = 1; n.fading = null; n.shopHold = 0;
      n.routineIndex = c.step;
      n.timer = 0; n.pause = 0; n.stuckTimer = 0; n.avoidSign = 0; n._ghost = 0;
      n._gotoBest = n._homeBest = undefined; n._gotoNoProg = n._homeNoProg = 0;
    }
  }

  updateRoutine(npc, dt) {
    if (npc.shopHold > 0) { npc.shopHold -= dt; return; } // still minding the shop (openShops)
    const step = npc.routine[npc.routineIndex];
    if (npc._ghost > 0) {
      npc._ghost -= dt;
      // Don't stop ghosting while still overlapping someone, or both re-jam.
      if (npc._ghost <= 0 && this.npcs.some((o) => o !== npc && !o.atHome && !o.defeated && !o.hidden
          && Math.hypot(o.x - npc.x, o.y - npc.y) < COLLIDER)) npc._ghost = 0.3;
    }
    switch (step.do) {
      case 'leaveHome': {
        audio.sfx(audio.SFX.door, this.doorVolume(npc.home.door));
        // Step OUT to the walkout spot (a walkable cell beside the door), not
        // onto the door point itself — the door sits on the building wall
        // (2026-07-19, matched to Danny's red-dot marks), where the 36px body
        // can't stand. `home.approach` is that reachable step-out; interaction
        // still keys off `home.door` (see homeNpcNearDoor). Falls back to the
        // door for any home without an approach (e.g. D3's path-side doors).
        const out = npc.home.approach || npc.home.door;
        npc.x = out.x;
        npc.y = out.y;
        npc.atHome = false;
        npc.alpha = 0;
        npc.fading = 'in'; // advanceRoutine fires when the fade completes
        break;
      }
      case 'wait': {
        npc.timer += dt;
        // `face` (radians, 0 = south, PI/2 = west) turns the NPC while it waits,
        // e.g. B1's horses face the barn in their stalls (2026-11-15).
        if (step.face != null) npc.rotation = step.face;
        // Cap how long an NPC stands still *in the open* at 5s (2026-07-17,
        // Danny) — a frozen figure out in the world reads as dead. Waits taken
        // while home (invisible, indoors) keep their full duration so the
        // town's staggered come-and-go rhythm is preserved.
        const limit = (npc.atHome || step.long) ? step.s : Math.min(step.s, 5); // `long` lifts the 5s open-world cap (horses in their stalls, Ambrose at the grave)
        if (npc.timer >= limit) this.advanceRoutine(npc);
        break;
      }
      case 'goto': {
        if (this.walkToward(npc, step, dt)) { this.advanceRoutine(npc); break; }
        // Progress watchdog (2026-11-08, like goHome's): in a narrow street a
        // knot of NPCs walking opposite ways can hold each other forever (each
        // inches sideways, so the stuck timer never fires). If this NPC hasn't
        // got 2px closer to its waypoint in 4s while another NPC is within reach,
        // it ghosts through other NPCs (not terrain, not the player) for 2.5s,
        // then until it's clear of them.
        const d = Math.hypot(step.x - npc.x, step.y - npc.y);
        if (npc._gotoBest === undefined || d < npc._gotoBest - 2) { npc._gotoBest = d; npc._gotoNoProg = 0; }
        else if ((npc._gotoNoProg = (npc._gotoNoProg || 0) + dt) > 4) {
          npc._gotoNoProg = 0; npc._gotoBest = d;
          // Only when another NPC is actually in the way; circling a corner alone isn't a jam.
          if (this.npcs.some((o) => o !== npc && !o.atHome && !o.defeated && !o.hidden
              && Math.hypot(o.x - npc.x, o.y - npc.y) < COLLIDER + 30)) npc._ghost = 2.5;
        }
        break;
      }
      case 'goHome': {
        // Walk to the walkout spot beside the door, then fade in. Arrival is
        // either within 20px, or a PROGRESS watchdog (2026-07-19): track the
        // closest we've come this trip, and if we stop getting nearer for 3.5s
        // we're oscillating against a wall/pinch — give up and go inside. The
        // local steering can occasionally fail to close the last stretch into a
        // tight walkout and would otherwise circle forever; this caps any
        // near-home spin at ~3.5s no matter the distance, so an NPC always ends
        // up home instead of pinwheeling on the doorstep.
        const target = npc.home.approach || npc.home.door;
        const arrived = this.walkToward(npc, target, dt, 20);
        const d = Math.hypot(target.x - npc.x, target.y - npc.y);
        if (npc._homeBest === undefined || d < npc._homeBest - 2) { npc._homeBest = d; npc._homeNoProg = 0; }
        else { npc._homeNoProg = (npc._homeNoProg || 0) + dt; }
        if (arrived || npc._homeNoProg > 3.5) {
          audio.sfx(audio.SFX.door, this.doorVolume(npc.home.door));
          npc.fading = 'out'; // atHome + advance when the fade completes
          npc._homeBest = undefined; npc._homeNoProg = 0;
        }
        break;
      }
      default:
        this.advanceRoutine(npc);
    }
  }

  // Local steering with side commitment: try the desired heading first; when
  // blocked, detour at progressively wider angles — but keep favoring the same
  // side (body.avoidSign) until the straight path clears. The lookahead probe
  // is longer than one tick's step so tiny steps can't jitter at corners.
  steer(body, desired, step) {
    // A direction is usable only if both the immediate step and a longer
    // lookahead are free: the step check keeps moves legal, the lookahead
    // stops tiny steps from jittering into corners.
    const look = Math.max(step, 14);
    const clear = (a) => {
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      return this.canMove(body, body.x + cos * step, body.y + sin * step)
        && this.canMove(body, body.x + cos * look, body.y + sin * look);
    };

    let choice = null;
    if (clear(desired)) {
      choice = desired;
      body.avoidSign = 0;
    } else {
      const firstSide = body.avoidSign || 1;
      outer:
      for (const side of [firstSide, -firstSide]) {
        for (const off of [0.5, 1.0, 1.6, 2.2]) {
          if (clear(desired + off * side)) {
            choice = desired + off * side;
            body.avoidSign = side;
            break outer;
          }
        }
      }
    }

    if (choice === null) return false;
    body.x += Math.cos(choice) * step;
    body.y += Math.sin(choice) * step;
    body.rotation = choice - Math.PI / 2; // icon bottom faces travel direction
    return true;
  }

  // Black-silhouette copy of a sprite, cached, used for multiply drop shadows.
  silhouetteOf(img) {
    let sil = this.silhouettes.get(img);
    if (!sil) {
      sil = document.createElement('canvas');
      sil.width = img.width;
      sil.height = img.height;
      const c = sil.getContext('2d');
      c.drawImage(img, 0, 0);
      c.globalCompositeOperation = 'source-in';
      c.fillStyle = '#000';
      c.fillRect(0, 0, sil.width, sil.height);
      this.silhouettes.set(img, sil);
    }
    return sil;
  }

  drawSprite(img, x, y, rotation, flip = false, alpha = 1) {
    if (alpha <= 0) return;
    const ctx = this.ctx;
    const screenX = x - this.cameraX;
    const screenY = y - this.cameraY;
    const fx = flip ? -1 : 1;

    // Drop shadow: offset applied in screen space (before rotating), so it always
    // falls to the bottom-right no matter which way the icon faces.
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = SHADOW_ALPHA * alpha;
    ctx.translate(screenX + SHADOW_OFFSET, screenY + SHADOW_OFFSET);
    ctx.rotate(rotation || 0);
    ctx.scale(fx, 1);
    ctx.drawImage(this.silhouetteOf(img), -img.width / 2, -img.height / 2);
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(screenX, screenY);
    ctx.rotate(rotation || 0);
    ctx.scale(fx, 1);
    ctx.drawImage(img, -img.width / 2, -img.height / 2);
    ctx.restore();
  }

  // A brief cluster of star-shaped glints every couple of seconds over a
  // `sparkle: true` interactable, so a pickup catches the eye. Drawn on the
  // label canvas (above the vignette AND the dark-cave overlay). Only drawn
  // while the player has a torch equipped (see render()). Each burst picks
  // new spots near the object.
  drawSparkle(it) {
    const ctx = this.labelCtx;
    if (!ctx || !ctx.save) return;
    const PERIOD = 2.4, LIT = 0.9;
    const seed = (it.x * 7 + it.y * 13) % 97 / 97;  // stagger different objects
    const tt = this.time / PERIOD + seed;
    const cycle = Math.floor(tt);
    const f = (tt - cycle) * PERIOD;                  // seconds into this cycle
    if (f > LIT) return;
    const rnd = (n) => { const v = Math.sin((cycle + 1) * 12.9898 + n * 78.233 + it.x) * 43758.5453; return v - Math.floor(v); };
    const sx = it.x - this.cameraX, sy = it.y - this.cameraY;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 3; i++) {
      const start = i * 0.18, life = 0.5;
      const p = (f - start) / life;
      if (p < 0 || p > 1) continue;
      const a = Math.sin(p * Math.PI);                 // fade in, then out
      const x = sx + (rnd(i) - 0.5) * 40, y = sy + (rnd(i + 5) - 0.5) * 30;
      const r = (7 + rnd(i + 9) * 7) * (0.6 + 0.4 * a);
      const g = ctx.createRadialGradient(x, y, 0, x, y, r * 1.6);
      g.addColorStop(0, `rgba(255,255,240,${0.9 * a})`);
      g.addColorStop(0.35, `rgba(255,225,150,${0.45 * a})`);
      g.addColorStop(1, 'rgba(255,200,100,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, r * 1.6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = `rgba(255,255,235,${a})`;          // four-point star
      ctx.beginPath();
      const w = r * 0.16;
      ctx.moveTo(x, y - r * 1.4); ctx.lineTo(x + w, y - w); ctx.lineTo(x + r * 1.4, y); ctx.lineTo(x + w, y + w);
      ctx.lineTo(x, y + r * 1.4); ctx.lineTo(x - w, y + w); ctx.lineTo(x - r * 1.4, y); ctx.lineTo(x - w, y - w);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }

  // Top-down iron gate leaf (2026-12-05). Drawn on the ground layer, under
  // characters: a soft drop shadow offset down-right (fixed in world space,
  // like the sprite shadows, but longer, since a gate stands tall), then the
  // leaf in one of three styles, then the hinge post. Seen from above you get
  // the leaf's top edge only, so depth comes from the gradient + the shadow.
  drawDoor(d) {
    const ctx = this.ctx;
    const L = d.length, T = d.width, a = this.doorAngle(d);
    const hx = d.hinge.x - this.cameraX, hy = d.hinge.y - this.cameraY;
    if (hx < -L - 40 || hy < -L - 40 || hx > VIEW_W + L + 40 || hy > VIEW_H + L + 40) return;
    const style = d.style || 'plate';
    const SX = 8, SY = 10; // shadow offset
    const leafPath = (c, inset = 0) => {
      c.beginPath();
      c.roundRect(inset, -T / 2 + inset, L - inset * 2, T - inset * 2, Math.min(4, T / 2));
    };
    // --- shadow ---
    // Pre-blurred once per leaf shape and cached (2026-12-06): a live
    // ctx.filter blur per leaf per frame halved the frame rate in B1B/B1C.
    const key = `${style}|${L}|${T}`;
    this._doorShadows = this._doorShadows || {};
    let sh = this._doorShadows[key];
    if (!sh && typeof document !== 'undefined') {
      const pad = 10;
      sh = document.createElement('canvas');
      sh.width = Math.ceil(L + pad * 2); sh.height = Math.ceil(T + pad * 2);
      const c = sh.getContext('2d');
      c.filter = 'blur(3px)';
      c.translate(pad, pad + T / 2);
      if (style === 'bars') {
        // Light passes between the bars: a dashed shadow (rail + one blob per bar).
        c.fillStyle = 'rgba(0,0,0,0.5)';
        c.beginPath();
        c.rect(0, -2, L, 4);
        for (let x = 6; x < L - 3; x += 11) { c.moveTo(x + 3.4, 0); c.arc(x, 0, 3.4, 0, Math.PI * 2); }
        c.fill();
      } else {
        c.fillStyle = 'rgba(0,0,0,0.65)';
        leafPath(c); c.fill();
      }
      sh._pad = pad;
      this._doorShadows[key] = sh;
    }
    if (sh) {
      ctx.save();
      ctx.translate(hx + SX, hy + SY); ctx.rotate(a);
      ctx.globalCompositeOperation = 'multiply';
      ctx.drawImage(sh, -sh._pad, -sh._pad - T / 2);
      ctx.restore();
    }
    // --- leaf ---
    ctx.save();
    ctx.translate(hx, hy); ctx.rotate(a);
    const across = (c0, c1, c2) => {
      const g = ctx.createLinearGradient(0, -T / 2, 0, T / 2);
      g.addColorStop(0, c0); g.addColorStop(0.45, c1); g.addColorStop(1, c2);
      return g;
    };
    if (style === 'bars') {
      // Wrought bar gate: the top rail, with a spear finial on every bar.
      ctx.fillStyle = across('#6f747b', '#34373c', '#141518');
      ctx.beginPath(); ctx.roundRect(0, -3, L, 6, 3); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 1; ctx.stroke();
      for (let x = 6; x < L - 3; x += 11) {
        ctx.beginPath(); ctx.moveTo(x, -5.5); ctx.lineTo(x + 3.2, 0); ctx.lineTo(x, 5.5); ctx.lineTo(x - 3.2, 0); ctx.closePath();
        const g = ctx.createLinearGradient(x - 3, -5, x + 3, 5);
        g.addColorStop(0, '#8b9097'); g.addColorStop(0.5, '#3d4046'); g.addColorStop(1, '#16171a');
        ctx.fillStyle = g; ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.stroke();
      }
    } else if (style === 'banded') {
      // Dark plate with lighter riveted straps across it.
      ctx.fillStyle = across('#45484d', '#26282b', '#101113');
      leafPath(ctx); ctx.fill();
      for (let x = 10; x < L - 6; x += 22) {
        ctx.fillStyle = across('#7c8188', '#4a4d52', '#1d1e21');
        ctx.fillRect(x - 3, -T / 2, 6, T);
        ctx.fillStyle = '#9ba0a7'; ctx.beginPath(); ctx.arc(x, 0, 1.6, 0, Math.PI * 2); ctx.fill();
      }
      ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.lineWidth = 1; leafPath(ctx, 0.5); ctx.stroke();
    } else {
      // Plain plate: a bevelled slab with a row of rivets.
      ctx.fillStyle = across('#6a6f76', '#33363b', '#121315');
      leafPath(ctx); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(3, -T / 2 + 1.5); ctx.lineTo(L - 3, -T / 2 + 1.5); ctx.stroke();
      ctx.strokeStyle = 'rgba(0,0,0,0.7)'; leafPath(ctx, 0.5); ctx.stroke();
      for (let x = 12; x < L - 6; x += 18) {
        ctx.fillStyle = '#1a1b1e'; ctx.beginPath(); ctx.arc(x + 0.6, 0.8, 1.9, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#8e939a'; ctx.beginPath(); ctx.arc(x, 0, 1.7, 0, Math.PI * 2); ctx.fill();
      }
    }
    // Latch knob at the free end.
    ctx.fillStyle = '#7d8289'; ctx.beginPath(); ctx.arc(L - 3, 0, 2.4, 0, Math.PI * 2); ctx.fill();
    // Hinge post.
    const hg = ctx.createRadialGradient(-2, -2, 1, 0, 0, T / 2 + 4);
    hg.addColorStop(0, '#9da2a9'); hg.addColorStop(0.5, '#43464b'); hg.addColorStop(1, '#121315');
    ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(0, 0, T / 2 + 3, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.restore();
  }

  // `h` (height above the ground) is only used by the 2.5D view, where the
  // point is projected through the 3D camera (render3d.js, world.view3d).
  drawLabel(text, x, y, h) {
    let sx = x - this.cameraX, sy = y - this.cameraY;
    if (this.view3d) {
      const s = this.view3d.project(x, y, h ?? this.view3d.labelHeight(x, y));
      if (!s) return;
      sx = s.x; sy = s.y;
    }
    const ctx = this.labelCtx;
    ctx.save();
    ctx.font = '22px MedievalSharp, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = '#fff';
    ctx.fillText(text, sx, sy);
    ctx.restore();
  }

  drawNameLabel(npc) {
    const img = this.images[npc.sprite];
    // 2.5D view (render3d.js): the name floats above the model's head.
    if (this.view3d) return this.drawLabel(npc.name, npc.x, npc.y, this.view3d.headHeight(npc) + 18);
    this.drawLabel(npc.name, npc.x, npc.y - img.height / 2 - 14);
  }

  // Soft rising campfire smoke: each particle loops through a birth→rise→fade
  // life cycle, offset in phase so the plume looks continuous. Drawn as
  // radial-gradient puffs in world space (scrolls with the camera).
  // Concentric ripple rings expanding from the cast point on the water
  // surface, plus a little bobber dot, while a cast is in progress. Flattened
  // vertically for the top-down water perspective.
  drawRipples() {
    const ctx = this.ctx;
    const sx = this.fishing.x - this.cameraX;
    const sy = this.fishing.y - this.cameraY;
    if (sy < -60 || sy > VIEW_H + 60) return;
    ctx.save();
    const RINGS = 3, PERIOD = 1.7, MAXR = 52;
    for (let i = 0; i < RINGS; i++) {
      let f = ((this.time / PERIOD) + i / RINGS) % 1;
      if (f < 0) f += 1;
      const r = 5 + f * MAXR;
      const a = (1 - f) * 0.55;
      ctx.strokeStyle = `rgba(214,234,242,${a})`;
      ctx.lineWidth = 2.5 * (1 - f * 0.5);
      ctx.beginPath();
      ctx.ellipse(sx, sy, r, r * 0.52, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    // bobber / bait splash at the centre
    const bob = Math.sin(this.time * 3) * 1.5;
    ctx.fillStyle = 'rgba(236,244,248,0.8)';
    ctx.beginPath();
    ctx.ellipse(sx, sy + bob, 5, 3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }


  // Ambient water (2026-10-12, Danny: "something subtle to indicate movement").
  // Two layers, both drawn right after the background so every sprite sits on
  // top:
  //  1. Shoreline lapping on lakes, ponds and the sea — two contours traced
  //     into the water from the bank (the foam line ~12px out, a swell ~30px
  //     out), dashed so they read as broken foam, the dashes sliding slowly
  //     along the shore, and the swell pulsing just ahead of the foam so the
  //     water seems to roll in.
  //  2. Faint streaks that ride the flow field: downstream and quickest mid-
  //     channel on rivers, a slow along-shore drift on still water. Spawned only
  //     in water cells near the camera and capped, so cost stays flat.
  drawWater() {
    const W = this.water;
    if (!W) return;
    const ctx = this.ctx, t = this.time;
    const dt = this.waterLast == null ? 0 : Math.min(0.05, Math.max(0, t - this.waterLast));
    this.waterLast = t;
    const x0 = this.cameraX, y0 = this.cameraY, M = 80;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const s of W.shores) {
      if (s.maxX < x0 - M || s.minX > x0 + VIEW_W + M || s.maxY < y0 - M || s.minY > y0 + VIEW_H + M) continue;
      const foam = s.lvl < 20;
      const a = foam
        ? 0.26 + 0.08 * Math.sin(t * 1.1)
        : 0.16 * (0.5 + 0.5 * Math.sin(t * 1.1 + 1.5));
      if (a < 0.01) continue;
      ctx.strokeStyle = `rgba(236,246,250,${a.toFixed(3)})`;
      ctx.lineWidth = foam ? 2.6 : 1.8;
      ctx.setLineDash(foam ? [26, 34, 10, 28] : [44, 70]);
      ctx.lineDashOffset = foam ? -t * 7 : t * 5;
      const p = s.pts;
      ctx.beginPath();
      ctx.moveTo(p[0] - x0, p[1] - y0);
      for (let k = 2; k < p.length; k += 2) ctx.lineTo(p[k] - x0, p[k + 1] - y0);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Water cells in (or just outside) the view, for spawning.
    const n = W.n, c = W.cell, vis = this.waterVis;
    vis.length = 0;
    const ci0 = Math.max(0, Math.floor((x0 - M) / c)), ci1 = Math.min(n - 1, Math.floor((x0 + VIEW_W + M) / c));
    const cj0 = Math.max(0, Math.floor((y0 - M) / c)), cj1 = Math.min(n - 1, Math.floor((y0 + VIEW_H + M) / c));
    for (let j = cj0; j <= cj1; j++) for (let i = ci0; i <= ci1; i++) if (W.mask[j * n + i]) vis.push(j * n + i);
    const parts = this.waterParts;
    const target = Math.min(170, Math.round(vis.length * (W.lava ? 0.5 : 0.22)));
    const flowAt = (x, y) => {
      const i = Math.floor(x / c), j = Math.floor(y / c);
      if (i < 0 || j < 0 || i >= n || j >= n || !W.mask[j * n + i]) return null;
      return [W.f[2 * (j * n + i)], W.f[2 * (j * n + i) + 1], W.mask[j * n + i]];
    };
    for (let tries = 0; parts.length < target && tries < 40 && vis.length; tries++) {
      const cell = vis[(Math.random() * vis.length) | 0];
      const x = (cell % n + Math.random()) * c, y = (((cell / n) | 0) + Math.random()) * c;
      const v = flowAt(x, y);
      if (!v || Math.random() > 0.45 + 0.55 * Math.hypot(v[0], v[1])) continue;
      parts.push({ x, y, age: Math.random() * 0.5, life: 2.2 + Math.random() * 2.4 });
    }
    // Each streak is a short, slightly wavy ribbon, tapered to a point at both
    // ends, fading in and out over its life (2026-10-12, Danny: thicker, wavy,
    // tapered, fading — the old ones read as thin straight lines). The wave
    // travels along the ribbon so it seems to ripple as it drifts.
    const SEG = 10;
    const lx = new Float32Array(SEG + 1), ly = new Float32Array(SEG + 1);
    const rx = new Float32Array(SEG + 1), ry = new Float32Array(SEG + 1);
    for (let k = parts.length - 1; k >= 0; k--) {
      const q = parts[k];
      const v = flowAt(q.x, q.y);
      q.age += dt;
      if (!v || q.age >= q.life || parts.length > target + 20 ||
          q.x < x0 - M || q.x > x0 + VIEW_W + M || q.y < y0 - M || q.y > y0 + VIEW_H + M) {
        parts[k] = parts[parts.length - 1];
        parts.pop();
        continue;
      }
      // Lava (B4D/B4F, 2026-11-19) moves slower and thicker, and is drawn in
      // transparent orange instead of white.
      const spd = W.lava ? 38 : 70;
      q.x += v[0] * spd * dt;
      q.y += v[1] * spd * dt;
      const m = Math.hypot(v[0], v[1]);
      const fade = Math.sin(Math.PI * q.age / q.life);
      const a = (W.lava ? 0.5 + 0.25 * m : 0.22 + 0.16 * m) * fade * fade;
      if (a < 0.01) continue;
      if (q.seed === undefined) q.seed = Math.random() * 6.28;
      // Sea waves (kind 2, C1/D1, 2026-10-13): the same ribbon, but turned
      // ACROSS the motion and longer, so the open sea reads as lines of swell
      // rolling east toward the beach rather than a current.
      const wave = v[2] === 2;
      const len = wave ? 50 + 50 * m : W.lava ? 30 + 34 * m : 22 + 30 * m; // px
      const half = W.lava ? 2.8 + 1.6 * m : 2.0 + 1.3 * m; // max half-thickness, px
      const amp = wave ? 1.4 : 1.8 + 1.2 * m; // wobble amplitude, px
      const fx = v[0] / m, fy = v[1] / m; // direction of travel
      const ux = wave ? -fy : fx, uy = wave ? fx : fy; // the ribbon's long axis
      const nx = -uy, ny = ux;            // across the ribbon
      const sx = q.x - x0, sy = q.y - y0;
      for (let i = 0; i <= SEG; i++) {
        const f = i / SEG;                // 0..1 along the ribbon
        const along = (f - 0.5) * len;
        const wob = Math.sin(f * 5.2 + q.seed - t * 3.2) * amp;
        const w = half * Math.sin(Math.PI * f); // taper to a point at both ends
        const cx = sx + ux * along + nx * wob, cy = sy + uy * along + ny * wob;
        lx[i] = cx + nx * w; ly[i] = cy + ny * w;
        rx[i] = cx - nx * w; ry[i] = cy - ny * w;
      }
      ctx.fillStyle = W.lava ? `rgba(255,205,105,${a.toFixed(3)})` : `rgba(236,246,251,${a.toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(lx[0], ly[0]);
      for (let i = 1; i <= SEG; i++) ctx.lineTo(lx[i], ly[i]);
      for (let i = SEG; i >= 0; i--) ctx.lineTo(rx[i], ry[i]);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // Ambient water ripple (2026-09-09) — a always-on, larger sibling of
  // drawRipples() for decorating a patch of open water rather than marking a
  // cast. Same concentric-ring approach, scaled up and looping continuously
  // (no bobber, since nothing's actually fishing here). Drawn BEHIND sprites
  // — see render()'s draw order — so it reads as something under the water's
  // surface rather than an object sitting on top of it.
  drawWaterRipple(w) {
    const ctx = this.ctx;
    const sx = w.x - this.cameraX;
    const sy = w.y - this.cameraY;
    if (sy < -w.maxR - 40 || sy > VIEW_H + w.maxR + 40) return;
    ctx.save();
    for (let i = 0; i < w.rings; i++) {
      let f = ((this.time / w.period) + w.seed + i / w.rings) % 1;
      if (f < 0) f += 1;
      const r = 8 + f * w.maxR;
      const a = (1 - f) * w.alpha;
      ctx.strokeStyle = `rgba(214,234,242,${a})`;
      ctx.lineWidth = 3 * (1 - f * 0.5);
      ctx.beginPath();
      ctx.ellipse(sx, sy, r, r * 0.52, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Drifting mist (2026-11-17): soft radial puffs that slide sideways through
  // the rect and wrap round, each breathing in and out on its own slow cycle,
  // with a little vertical sway. Positions come from the shared clock, so
  // nothing is stored per frame. Faded towards the rect's top and bottom so
  // the band has no hard edge.
  // Green veins (2026-12-12): a breathing glow along every line plus bright
  // pulses travelling with the flow (away from the coffins). The glow layer is
  // drawn ONCE into a quarter-size canvas (blurred strokes) and stretched over
  // the view; the pulses are a small cached radial sprite stamped every 5px
  // where a pulse is passing. `lighter` so it reads as light on the stone.
  // A forcefield: emitter posts at both ends (always visible), and while on a
  // glowing green line that throbs, with brighter pulses running along it.
  drawForcefield(f) {
    if (f.ring) { this.drawRingField(f); return; }
    const ctx = this.ctx, t = this.time;
    const x1 = f.x1 - this.cameraX, y1 = f.y1 - this.cameraY, x2 = f.x2 - this.cameraX, y2 = f.y2 - this.cameraY;
    if (Math.max(x1, x2) < -60 || Math.min(x1, x2) > VIEW_W + 60 || Math.max(y1, y2) < -60 || Math.min(y1, y2) > VIEW_H + 60) return;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.globalCompositeOperation = 'lighter';
    const a = f.a;
    if (a > 0.01) {
      const throb = 0.78 + 0.22 * Math.sin(t * 4.2 + (f.x1 + f.y1) * 0.01);
      for (const [w, al, col] of [[22, 0.10, '90,255,120'], [11, 0.22, '110,255,140'], [5, 0.55, '160,255,170'], [2, 0.95, '230,255,225']]) {
        ctx.strokeStyle = `rgba(${col},${al * a * throb})`; ctx.lineWidth = w;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      }
      // pulses sliding along the line, both ways
      const L = Math.hypot(x2 - x1, y2 - y1);
      for (const [sp, off] of [[90, 0], [-70, 0.5]]) {
        let u = ((t * sp) / L + off) % 1; if (u < 0) u += 1;
        const px = x1 + (x2 - x1) * u, py = y1 + (y2 - y1) * u;
        const g = ctx.createRadialGradient(px, py, 0, px, py, 16);
        g.addColorStop(0, `rgba(235,255,230,${0.9 * a})`); g.addColorStop(1, 'rgba(110,255,140,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(px, py, 16, 0, Math.PI * 2); ctx.fill();
      }
    }
    // emitter posts
    for (const [px, py] of [[x1, y1], [x2, y2]]) {
      const g = ctx.createRadialGradient(px, py, 0, px, py, 12);
      g.addColorStop(0, `rgba(200,255,200,${0.35 + 0.55 * a})`); g.addColorStop(1, 'rgba(90,255,120,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(px, py, 12, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  // A ring forcefield (B1E): the same layered green glow drawn as a circle,
  // throbbing, with bright pulses chasing round it in both directions.
  drawRingField(f) {
    const a = f.a;
    if (a <= 0.01) return;
    const ctx = this.ctx, t = this.time;
    const cx = f.ring.x - this.cameraX, cy = f.ring.y - this.cameraY, R = f.ring.r;
    if (cx + R < -60 || cx - R > VIEW_W + 60 || cy + R < -60 || cy - R > VIEW_H + 60) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const throb = 0.78 + 0.22 * Math.sin(t * 3.4);
    for (const [w, al, col] of [[26, 0.10, '90,255,120'], [13, 0.22, '110,255,140'], [6, 0.55, '160,255,170'], [2.5, 0.95, '230,255,225']]) {
      ctx.strokeStyle = `rgba(${col},${al * a * throb})`; ctx.lineWidth = w;
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
    }
    for (let k = 0; k < 6; k++) {
      const dir = k % 2 ? -1 : 1, ang = dir * t * 0.55 + (k * Math.PI) / 3;
      const px = cx + Math.cos(ang) * R, py = cy + Math.sin(ang) * R;
      const g = ctx.createRadialGradient(px, py, 0, px, py, 20);
      g.addColorStop(0, `rgba(235,255,230,${0.9 * a})`); g.addColorStop(1, 'rgba(110,255,140,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(px, py, 20, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  drawGlyphGlow() {
    const g = this.glyphGlow, img = this.images[g.image];
    if (!img || !img.width) return;
    const k = 0.5 - 0.5 * Math.cos((this.time / g.period) * Math.PI * 2);
    const sx = img.width / this.scene.width, sy = img.height / this.scene.height;
    const ctx = this.ctx;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = g.min + (g.max - g.min) * k;
    ctx.drawImage(img, this.cameraX * sx, this.cameraY * sy, VIEW_W * sx, VIEW_H * sy, 0, 0, VIEW_W, VIEW_H);
    ctx.restore();
  }

  drawVeins() {
    const ctx = this.ctx;
    if (typeof document === 'undefined') return;
    const [r, g, b] = this.veinColor;
    const Q = 4;
    if (!this._veinGlow) {
      const c = document.createElement('canvas');
      c.width = Math.ceil(this.scene.width / Q); c.height = Math.ceil(this.scene.height / Q);
      const gx = c.getContext('2d');
      gx.lineCap = 'round'; gx.lineJoin = 'round';
      const stroke = (w, a, blur) => {
        gx.filter = blur ? `blur(${blur}px)` : 'none';
        gx.strokeStyle = `rgba(${r},${g},${b},${a})`; gx.lineWidth = w;
        for (const v of this.veins) {
          if (v.crystal) continue; // switchable veins are drawn live (they fade out)
          gx.beginPath(); gx.moveTo(v.pts[0] / Q, v.pts[1] / Q);
          for (let i = 2; i < v.pts.length; i += 2) gx.lineTo(v.pts[i] / Q, v.pts[i + 1] / Q);
          gx.stroke();
        }
      };
      stroke(5, 0.42, 3);   // soft halo (thinned 2026-12-12)
      stroke(2, 0.6, 1.2);  // tighter glow hugging the line
      gx.filter = 'none';
      this._veinGlow = c;
      const d = document.createElement('canvas'); d.width = d.height = 48;
      const dx = d.getContext('2d');
      const grd = dx.createRadialGradient(24, 24, 0, 24, 24, 24);
      grd.addColorStop(0, 'rgba(235,255,225,1)');
      grd.addColorStop(0.18, `rgba(${Math.min(255, r + 80)},255,${Math.min(255, b + 60)},0.9)`);
      grd.addColorStop(0.5, `rgba(${r},${g},${b},0.35)`);
      grd.addColorStop(1, `rgba(${r},${g},${b},0)`);
      dx.fillStyle = grd; dx.fillRect(0, 0, 48, 48);
      this._veinDot = d;
    }
    const t = this.time;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // steady glow, slowly breathing
    ctx.globalAlpha = 0.38 + 0.12 * Math.sin(t * 1.1);
    const sx = this.cameraX / Q, sy = this.cameraY / Q;
    ctx.drawImage(this._veinGlow, sx, sy, VIEW_W / Q, VIEW_H / Q, 0, 0, VIEW_W, VIEW_H);
    // switchable (crystal) veins: their glow drawn live, faded by v.a
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const v of this.veins) {
      if (!v.crystal || v.a <= 0.01) continue;
      for (const [w, al] of [[12, 0.16], [6, 0.32], [2.5, 0.7]]) {
        ctx.globalAlpha = 1;
        ctx.strokeStyle = `rgba(${r},${g},${b},${al * v.a * (0.8 + 0.2 * Math.sin(t * 1.6))})`; ctx.lineWidth = w;
        ctx.beginPath(); ctx.moveTo(v.pts[0] - this.cameraX, v.pts[1] - this.cameraY);
        for (let i = 2; i < v.pts.length; i += 2) ctx.lineTo(v.pts[i] - this.cameraX, v.pts[i + 1] - this.cameraY);
        ctx.stroke();
      }
    }
    // travelling pulses
    const SPEED = 75, GAP = 190, TAIL = 70, SIZE = 22;
    const front = t * SPEED;
    const vx0 = this.cameraX - 40, vy0 = this.cameraY - 40;
    const vx1 = this.cameraX + VIEW_W + 40, vy1 = this.cameraY + VIEW_H + 40;
    for (const v of this.veins) {
      if (v.x1 < vx0 || v.x0 > vx1 || v.y1 < vy0 || v.y0 > vy1) continue;
      for (let i = 0; i < v.xs.length; i++) {
        const x = v.xs[i], y = v.ys[i];
        if (x < vx0 || x > vx1 || y < vy0 || y > vy1) continue;
        const d = v.ds[i];
        let s = (front - d) % GAP; if (s < 0) s += GAP;   // how far behind a pulse head
        if (s > TAIL) continue;
        let a = Math.pow(1 - s / TAIL, 1.6);
        if (v.src) a *= Math.min(1, (d - v.d0) / 35);
        if (v.end) a *= Math.min(1, (v.d1 - d) / 45);
        if (v.crystal) a *= v.a;
        if (a < 0.03) continue;
        const k = SIZE * (0.55 + 0.45 * a);
        ctx.globalAlpha = a * 0.6;
        ctx.drawImage(this._veinDot, x - this.cameraX - k / 2, y - this.cameraY - k / 2, k, k);
      }
    }
    ctx.restore();
  }

  drawMist(m) {
    const ctx = this.ctx;
    if (m.y + m.h - this.cameraY < -m.size || m.y - this.cameraY > VIEW_H + m.size) return;
    ctx.save();
    const span = m.w + m.size * 2;
    for (let i = 0; i < m.count; i++) {
      const h1 = Math.sin((i + 1) * 12.9898 + m.seed * 78.233) * 43758.5453;
      const r1 = h1 - Math.floor(h1);
      const h2 = Math.sin((i + 1) * 39.3468 + m.seed * 11.135) * 24634.6345;
      const r2 = h2 - Math.floor(h2);
      const dir = i % 3 === 0 ? -1 : 1;
      const speed = m.speed * (0.6 + r2 * 0.8);
      let px = (r1 * span + dir * this.time * speed) % span;
      if (px < 0) px += span;
      const wx = m.x - m.size + px;
      const wy = m.y + m.h * (0.15 + 0.7 * r2) + Math.sin(this.time * 0.21 + i * 1.7) * m.h * 0.08;
      const edge = Math.min(1, Math.min(wy - m.y, m.y + m.h - wy) / (m.h * 0.35));
      const breath = 0.55 + 0.45 * Math.sin(this.time * (0.13 + r1 * 0.12) + i * 2.1);
      const a = m.alpha * breath * Math.max(0, edge);
      if (a <= 0.004) continue;
      const sx = wx - this.cameraX, sy = wy - this.cameraY;
      if (sx < -m.size || sx > VIEW_W + m.size) continue;
      const rad = m.size * (0.75 + r1 * 0.6);
      const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, rad);
      g.addColorStop(0, `rgba(${m.color},${a})`);
      g.addColorStop(0.55, `rgba(${m.color},${a * 0.45})`);
      g.addColorStop(1, `rgba(${m.color},0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(sx, sy, rad * 1.6, rad * 0.7, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  drawSmoke(s) {
    if (s.hidden) return;
    const ctx = this.ctx;
    const baseScreenY = s.y - this.cameraY;
    // Cull if the whole plume (source + full rise) is off-screen.
    if (baseScreenY < -60 || baseScreenY - s.rise > VIEW_H + 60) return;

    ctx.save();
    for (let i = 0; i < s.count; i++) {
      const phase = i / s.count + s.seed;
      let f = (this.time * s.speed + phase) % 1; // life fraction [0,1)
      if (f < 0) f += 1;

      const a = Math.sin(f * Math.PI) * s.maxAlpha; // fade in, then out
      if (a <= 0.01) continue;

      const px = s.x - this.cameraX
        + Math.sin(f * 3.1 + i * 1.7) * s.drift * f // widening sway
        + f * s.drift * 0.5;                        // gentle lean as it rises
      const gy = (s.y - f * s.rise) - this.cameraY;
      const r = s.baseR + f * s.growR;

      const grad = ctx.createRadialGradient(px, gy, 0, px, gy, r);
      const [cr, cg, cb] = s.color;
      grad.addColorStop(0, `rgba(${cr},${cg},${cb},${a})`);
      grad.addColorStop(0.6, `rgba(${cr - 20},${cg - 20},${cb - 20},${a * 0.5})`);
      grad.addColorStop(1, `rgba(${cr - 30},${cg - 30},${cb - 30},0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(px, gy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // A small flickering flame (torch/campfire): warm particles born at the base
  // that rise, taper, and fade — hot white-gold at the bottom, orange in the
  // middle, red at the tip — plus a soft glow at the base. Drawn additively
  // ('lighter') so it reads as light rather than paint. World-space (scrolls).
  drawFire(f) {
    const ctx = this.ctx;
    const baseX = f.x - this.cameraX;
    const baseY = f.y - this.cameraY;
    if (baseY < -60 || baseY - f.rise * f.scale > VIEW_H + 60) return;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Base glow pool
    const glowR = 15 * f.scale * (f.glow ?? 1); // ad-hoc fires (the player's torch) carry no glow field
    const glow = ctx.createRadialGradient(baseX, baseY, 0, baseX, baseY, glowR);
    glow.addColorStop(0, 'rgba(255,170,70,0.45)');
    glow.addColorStop(1, 'rgba(255,120,40,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(baseX, baseY, glowR, 0, Math.PI * 2);
    ctx.fill();

    for (let i = 0; i < f.count; i++) {
      const phase = i / f.count + f.seed;
      let fr = (this.time * f.speed + phase) % 1; // life fraction [0,1)
      if (fr < 0) fr += 1;

      const a = Math.sin(fr * Math.PI) * 0.9; // fade in, then out
      if (a <= 0.02) continue;

      const flick = Math.sin(this.time * 9 + i * 2.3) * 2 * f.scale;
      const px = baseX + Math.sin(fr * 3 + i * 1.3) * f.width * (1 - fr) * f.scale + flick * 0.4;
      const py = baseY - fr * f.rise * f.scale;
      const r = (5 * (1 - fr) + 1.5) * f.scale; // fat at the base, tapering up

      let cr, cg, cb;
      if (fr < 0.35) { cr = 255; cg = 240; cb = 175; }       // white-gold core
      else if (fr < 0.7) { cr = 255; cg = 155; cb = 50; }    // orange body
      else { cr = 210; cg = 70; cb = 25; }                    // red tip
      const grad = ctx.createRadialGradient(px, py, 0, px, py, r);
      grad.addColorStop(0, `rgba(${cr},${cg},${cb},${a})`);
      grad.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // A small torch flame flickering off the LEFT side of the player's icon while
  // a torch is equipped (2026-07-31, Danny). Rebuilt each frame at the player's
  // current position; a little smaller than Calder's hut flames (scale 0.5).
  drawPlayerTorchFire() {
    const p = this.player;
    // The torch rides the icon's LEFT side and must turn WITH the icon as the
    // player rotates (2026-07-31, Danny — it used to stay pinned screen-left,
    // which looked wrong once you turned). (-16,+4) is the good position when
    // facing south (rotation 0); rotate that offset by p.rotation so it stays on
    // the same side of the sprite. The flame itself still rises upward in
    // drawFire — fire doesn't tip over, only its base point moves.
    const ox = -16, oy = 4;
    const cos = Math.cos(p.rotation), sin = Math.sin(p.rotation);
    this.drawFire({
      x: p.x + ox * cos - oy * sin,
      y: p.y + ox * sin + oy * cos,
      rise: 18, width: 5, count: 10, speed: 1.3, scale: 0.5, glow: 1,
      seed: 0.2,
    });
  }

  // Torch light in a dark cave: a small warm pool cast on the floor AROUND the
  // player (drawn BEFORE the player, so it sits behind them, not as a cloud on
  // top). `soft-light` blend modulates the floor texture — it reads as the
  // ground being lit rather than an additive glowing blob (2026-07-28, Danny).
  drawPlayerGlow() {
    const ctx = this.ctx;
    const x = this.player.x - this.cameraX;
    const y = this.player.y - this.cameraY;
    const R = 150; // smaller torch pool (was 270)
    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    const g = ctx.createRadialGradient(x, y, 6, x, y, R);
    g.addColorStop(0, 'rgba(255,222,150,0.95)');
    g.addColorStop(0.5, 'rgba(255,194,112,0.5)');
    g.addColorStop(1, 'rgba(255,170,90,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, R, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawSpotlight(sp) {
    const ctx = this.ctx;
    const x = sp.x - this.cameraX, y = sp.y - this.cameraY;
    const g = ctx.createRadialGradient(x, y, 150, x, y, 380);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, `rgba(0,0,0,${0.78 * sp.alpha})`);
    ctx.save();
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.restore();
  }

  render() {
    const ctx = this.ctx;

    // Clear the (above-vignette) label canvas every frame so labels don't
    // smear; drawLabel() repaints whatever's currently in range.
    if (this.labelCtx && this.labelCtx !== ctx) this.labelCtx.clearRect(0, 0, VIEW_W, VIEW_H);

    // Inside a home: the interior replaces the whole world view (UI stays)
    if (this.interior) {
      ctx.drawImage(this.interior, 0, 0, VIEW_W, VIEW_H);
      return;
    }

    // 2.5D view (render3d.js, ?3d): the 3D renderer draws the whole scene;
    // only the labels below are still drawn here (projected through its camera).
    const p = this.player;
    if (!this.view3d) {
    const bg = this.images[this.scene.background];

    // Layer 1: background slice for current camera position
    ctx.drawImage(bg, this.cameraX, this.cameraY, VIEW_W, VIEW_H, 0, 0, VIEW_W, VIEW_H);

    // Torch glow (dark cave + torch equipped): cast on the floor here, BEFORE the
    // characters, so it lights the ground behind/around the player rather than
    // painting over them (2026-07-28).
    if (this.playerGlow) this.drawPlayerGlow();

    // Ambient water ripples (2026-09-09): drawn here, BEFORE chests/NPCs/player,
    // so they sit behind every character — unlike the fishing-cast ripples
    // (drawRipples(), drawn near the end of render() above the sprites).
    // Ambient water animation (2026-10-12): flow streaks + shoreline lapping.
    this.drawWater();
    for (const w of this.waterRipples) this.drawWaterRipple(w);
    if (this.glyphGlow) this.drawGlyphGlow();
    if (this.veins.length) this.drawVeins();

    // Static scenery props (2026-09-20, first user: the Lakewarden's raft on
    // C3's lake). `scene.props: [{ sprite, x, y, rotation? }]` — a plain
    // decorative image with NO collision, NO label and NO interaction, drawn
    // through the same drawSprite path (and multiply drop shadow) as chests
    // and characters. Deliberately its own array rather than a sprite-marked
    // interactable: an interactable is a thing the player can press space on,
    // and a prop is scenery an NPC happens to be standing on. Rotation is in
    // DEGREES here (same convention as chests), converted below. Copied
    // per-instance in the constructor, so moving one (the ferry raft crossing
    // the lake) never writes back into scene data. Drawn before the chests so
    // a prop always sits UNDER whatever is standing on it.
    for (const pr of this.props) {
      if (pr.gate && !this.openGates.has(pr.gate)) continue;
      this.drawSprite(this.images[pr.sprite], pr.x, pr.y, ((pr.rotation || 0) * Math.PI) / 180);
    }
    for (const m of this.mists) this.drawMist(m);

    for (const d of this.doors) this.drawDoor(d);
    for (const f of this.forcefields) this.drawForcefield(f);

    // Layer 2: treasure chests (on the ground, so under characters), then NPCs,
    // then the player on top. Emptied chests are gone. Drawn via drawSprite so
    // they get the same multiply drop shadow as characters (rotation 0).
    for (const c of this.chests) {
      if (c.emptied) continue;
      // `rotation` (radians) lets a chest sit at an angle; scene data gives it in
      // degrees (2026-07-31) — convert here. Defaults to upright.
      this.drawSprite(this.images[CHEST_SPRITE], c.x, c.y, ((c.rotation || 0) * Math.PI) / 180);
    }
    // Sprite-marked interactables (2026-09-10, e.g. the cave gull): most
    // collectibles are invisible until the proximity label appears, but one
    // carrying a `sprite` field draws as a static ground image instead, same
    // drawSprite path (and drop shadow) as chests/NPCs — for a pickup the
    // player should actually SEE from a distance rather than stumble onto.
    for (const it of this.interactables) {
      if (!it.sprite || (it.collected && !it.emptyMessage)) continue;
      this.drawSprite(this.images[it.sprite], it.x, it.y);
    }
    for (const npc of this.npcs) {
      // `hidden` (2026-09-18, Orris Fenwick's ambush): the NPC exists, walks
      // and can still fire proximityTalk, but is not DRAWN. Used to spring a
      // scripted encounter on a player who had no idea anyone was there.
      // Cleared in main.js once the encounter resolves.
      if (npc.atHome || npc.defeated || npc.hidden) continue;
      const npcFlip = npc.moving
        && Math.floor(npc.walkTimer / WALK_FLIP_INTERVAL) % 2 === 1;
      this.drawSprite(this.images[npc.sprite], npc.x, npc.y, npc.rotation, npcFlip, npc.alpha);
    }
    const stepFlip = p.moving
      && Math.floor(p.walkTimer / WALK_FLIP_INTERVAL) % 2 === 1;
    this.drawSprite(
      this.images['assets/images/Player_Overhead_1.png'],
      p.x, p.y, p.rotation, stepFlip,
    );

    // Lit torch: a small flame flickering off the LEFT side of the player icon
    // whenever a torch is equipped (main.js sets playerTorch). Reuses drawFire
    // (Calder's hut flames), scaled down. Drawn after the player so it reads as
    // a held torch in front of them.
    if (this.playerTorch) this.drawPlayerTorchFire();

    // Campfire smoke and other code-drawn effects, above the world/characters
    for (const s of this.smokes) this.drawSmoke(s);
    for (const f of this.fires) this.drawFire(f);

    // Fishing ripples where the bait was cast
    if (this.fishing) this.drawRipples();

    // Occasional glints on ore (any `sparkle: true` interactable, plus any
    // pickup that grants metallic_ore) until it's collected. Since 2026-11-04
    // they only glint while the player carries a torch (main.js sets
    // playerTorch): torchlight is what catches the metal in a dark cave.
    if (this.playerTorch) {
      for (const it of this.interactables) {
        if (it.collected) continue;
        if (it.sparkle || (it.reward && it.reward.item === 'metallic_ore')) this.drawSparkle(it);
      }
    }

    // A musician's spotlight (2026-11-17): darken everything outside a wide
    // soft circle on the performer. main.js eases `alpha` in and out.
    if (this.spotlight && this.spotlight.alpha > 0.01) this.drawSpotlight(this.spotlight);
    } // end 2D-only drawing (not while world.view3d draws the scene)

    // Interaction labels (NPC names, buildings, interactables, chests, fishing)
    // are hidden while a modal overlay (dialog/panel/battle/game-over/…) is up,
    // so they don't bleed through it onto the (above-vignette) label canvas —
    // e.g. the "Old Barn" label showing during the barn battle. main.js sets
    // this.suppressLabels = modalLock each frame (2026-07-28).
    if (!this.suppressLabels) {
    // Name label above the NPC the player could interact with
    const near = this.nearestNpcInRange();
    if (near) this.drawNameLabel(near);

    // Building labels: a door-linked building (b.door set) shows its label ONLY
    // while its door is interactable — same DOOR_RANGE the player needs to press
    // space (2026-07-19, Danny: label visible iff you can interact with it). The
    // label is drawn at b.x,b.y (centered just above the door). Labels without a
    // door (e.g. D4's cave/camp) fall back to their own proximity radius b.r.
    for (const b of this.scene.buildings || []) {
      const anchor = b.door || b;
      const range = b.door ? DOOR_RANGE : b.r;
      if (Math.hypot(anchor.x - p.x, anchor.y - p.y) < range) this.drawLabel(b.label, b.x, b.y);
    }

    // Hidden-collectible labels: same proximity-reveal pattern, no sprite.
    // The label shows under the EXACT condition nearestInteractableInRange()
    // treats the object as interactable — same range, and collected ones are
    // only dropped when they lack an `emptyMessage` (a still-interactive silo
    // keeps its 'Silo' label after the corn's gone). So a visible label always
    // means "press space here" (2026-07-20, Danny). Label-less ones draw nothing.
    for (const it of this.interactables) {
      if (!it.label || it.inactive || (it.collected && !it.emptyMessage)) continue;
      const range = it.range ?? INTERACT_RANGE;
      if (Math.hypot(it.x - p.x, it.y - p.y) < range) this.drawLabel(it.label, it.x, it.y);
    }

    // Chest labels: a chest reveals "Locked Chest" / "Chest" while the player is
    // within interaction range (same "visible label means interactable" rule as
    // collectibles). Emptied chests are gone, so no label. Drawn above the sprite.
    for (const c of this.chests) {
      if (c.emptied) continue;
      if (Math.hypot(c.x - p.x, c.y - p.y) < INTERACT_RANGE) {
        this.drawLabel(c.locked ? 'Locked Chest' : 'Chest', c.x, c.y - c.h / 2 - 8);
      }
    }

    // Gate label: one per gate (or per double gate), at the middle of the
    // doorway, while the player is close enough to work it.
    const gate = this.nearestDoorInRange();
    if (gate) {
      const ends = this.doorGroup(gate).map((g) => this.doorEnds(g, 0));
      const mx = ends.reduce((s2, e) => s2 + e[0] + e[2], 0) / (ends.length * 2);
      const my = ends.reduce((s2, e) => s2 + e[1] + e[3], 0) / (ends.length * 2);
      const top = Math.min(...ends.flatMap((e) => [e[1], e[3]]));
      this.drawLabel(gate.label || 'Gate', mx, Math.min(my - 26, top - 16));
    }

    // "Go Fishing" prompt above a fishing spot when the player's close enough
    // (not while a cast is already in progress).
    if (!this.fishing) {
      const spot = this.fishingSpotNearby();
      if (spot) this.drawLabel('Go Fishing', spot.x, spot.y);
    }
    } // end !suppressLabels guard
  }
}
