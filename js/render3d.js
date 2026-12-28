// 2.5D renderer (prototype, 2026-12-19).
//
// Turns a scene into a real 3D world seen through a tilted perspective
// camera: the painted map becomes the ground plane, and buildings, fences,
// trees, the silo, the well and the corn stand on it as 3D objects, along with
// 3D models of the player and the NPCs. Only scenes with a layout in LAYOUTS
// (so far D3, the farm: js/data/d3_3d.js) are drawn this way; every other
// scene stays 2D. Loaded only with ?3d in the address (main.js imports it
// dynamically, so the normal game never downloads three.js).
//
// The game itself is unchanged: movement, collision, routines, dialogue all
// still run on the flat map in world.js. This file only draws. Map x is 3D x
// (east), map y is 3D z (south), height is 3D y, 1 unit = 1 map pixel.
//
// Painted from the art: every building, tree crown, the silo dome and the
// ground take their picture from the scene's own background image, so the 3D
// farm keeps the look of the painting (a roof is textured with the painted
// roof seen from above, a front wall with the strip of wall the painting
// shows under the roof).
//
// While a scene is 3D, world.js draws nothing on the 2D canvas except home
// interiors; it asks this renderer (world.view3d) where to put labels.
// F2 = camera/light panel, F4 = switch the 3D view off and on.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import LAYOUT_D3 from './data/d3_3d.js';

const LAYOUTS = { D3: LAYOUT_D3 };

const VIEW_W = 1920;
const VIEW_H = 1080;
const LOOK_KEY = 'celadune_3d_look';
const LOOK_VERSION = 4; // bump when DEFAULT_LOOK changes; older saved settings are dropped

// Tunable with the F2 panel; approved numbers get copied here.
export const DEFAULT_LOOK = {
  pitch: 52,       // camera angle below the horizon, degrees (90 = straight down)
  distance: 1150,  // camera distance from the player, map px
  fov: 38,         // vertical field of view, degrees
  height: 95,      // a person's height, map px
  sun: 1.5,        // sunlight strength
  ambient: 1.4,    // sky/ground light
  shadow: 0.43,    // character shadow darkness
  haze: 0.5,       // distance haze, 0-1
};

const SLIDERS = [
  ['pitch', 'Camera angle (°)', 25, 85, 1],
  ['distance', 'Camera distance', 800, 3500, 10],
  ['fov', 'Lens (field of view)', 12, 60, 1],
  ['height', 'Character height', 40, 110, 1],
  ['sun', 'Sun strength', 0, 4, 0.05],
  ['ambient', 'Ambient light', 0, 4, 0.05],
  ['shadow', 'Shadow darkness', 0, 1, 0.01],
  ['haze', 'Distance haze', 0, 1, 0.01],
];

function loadLook() {
  try {
    const saved = JSON.parse(localStorage.getItem(LOOK_KEY) || '{}');
    return saved.v === LOOK_VERSION ? { ...DEFAULT_LOOK, ...saved } : { ...DEFAULT_LOOK };
  } catch { return { ...DEFAULT_LOOK }; }
}

// Small seeded random, so trees and corn look the same every visit.
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

// Builds a flat-shaded triangle mesh with UVs given per vertex.
class Builder {
  constructor() { this.pos = []; this.uv = []; }
  tri(a, b, c, ua, ub, uc) {
    this.pos.push(...a, ...b, ...c);
    this.uv.push(...ua, ...ub, ...uc);
  }
  quad(a, b, c, d, ua, ub, uc, ud) { this.tri(a, b, c, ua, ub, uc); this.tri(a, c, d, ua, uc, ud); }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeVertexNormals();
    return g;
  }
}

export class Render3D {
  constructor(stage, before) {
    this.look = loadLook();
    this.enabled = true;
    this.templates = new Map();   // character model id -> template
    this.instances = new Map();   // npc / player object -> character instance
    this.layouts = new Map();     // scene id -> built 3D layout
    this.current = null;
    this.ready = false;
    this.target = null;           // camera look-at point (smoothed)

    const canvas = document.createElement('canvas');
    canvas.id = 'game3d';
    canvas.width = VIEW_W;
    canvas.height = VIEW_H;
    canvas.style.cssText = 'position:absolute;inset:0;width:1920px;height:1080px;pointer-events:none;visibility:hidden;';
    stage.insertBefore(canvas, before || null);
    this.canvas = canvas;

    // Small note in the top-left corner so it's obvious whether 3D is on,
    // and why an area still looks 2D (only scenes with a layout are 3D).
    const badge = document.createElement('div');
    badge.id = 'badge3d';
    badge.style.cssText = 'position:absolute;left:24px;top:20px;z-index:30;pointer-events:none;'
      + 'font:600 18px Lato,sans-serif;color:#f3d19b;background:rgba(12,9,6,0.72);'
      + 'border:1px solid rgba(243,209,155,0.5);padding:6px 12px;border-radius:4px;display:none;';
    stage.appendChild(badge);
    this.badge = badge;

    const r = new THREE.WebGLRenderer({ canvas, antialias: true });
    r.setPixelRatio(1);
    r.setSize(VIEW_W, VIEW_H, false);
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    this.renderer = r;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x26331f);
    this.fog = new THREE.Fog(0x9aa58a, 2000, 6000);
    this.scene.fog = this.fog;
    this.camera = new THREE.PerspectiveCamera(32, VIEW_W / VIEW_H, 20, 20000);

    // Sky: a big dome round the camera, coloured from the horizon up to the
    // zenith (a scene's layout picks the colours: L.sky). The fog takes the
    // horizon colour, so the far ground fades into the sky.
    const domeGeo = new THREE.SphereGeometry(15000, 32, 16);
    domeGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(domeGeo.attributes.position.count * 3), 3));
    this.dome = new THREE.Mesh(domeGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
    this.dome.renderOrder = -1;
    this.dome.frustumCulled = false;
    this.scene.add(this.dome);

    this.hemi = new THREE.HemisphereLight(0xfff3dc, 0x5c5038, 1.2);
    this.sun = new THREE.DirectionalLight(0xfff0d2, 1.5);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -1600; sc.right = 1600; sc.top = 1600; sc.bottom = -1600; sc.near = 10; sc.far = 8000;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.8;
    this.sun.shadow.radius = 3;
    this.scene.add(this.hemi, this.sun, this.sun.target);

    // Character shadows only: an invisible plane just above the ground.
    this.catcherMat = new THREE.ShadowMaterial({ color: 0x1c1208, opacity: 0.5, depthWrite: false });
    this.catcher = new THREE.Mesh(new THREE.PlaneGeometry(5000, 5000).rotateX(-Math.PI / 2), this.catcherMat);
    this.catcher.position.y = 0.6;
    this.catcher.receiveShadow = true;
    this.scene.add(this.catcher);

    this.loader = new GLTFLoader();
    this.loader.setMeshoptDecoder(MeshoptDecoder);

    this.panel = null;
    window.addEventListener('keydown', (e) => {
      if (e.code === 'F2') { e.preventDefault(); this.togglePanel(); }
      if (e.code === 'F4') { e.preventDefault(); this.enabled = !this.enabled; }
    }, true);
  }

  async init() {
    const res = await fetch('assets/models/manifest.json', { cache: 'no-cache' });
    const manifest = await res.json();
    // Cleaned ground pictures (the painting minus things that are 3D now).
    this.groundImgs = {};
    const grounds = Object.entries(LAYOUTS).filter(([, L]) => L.ground).map(([id, L]) => new Promise((resolve) => {
      const im = new Image();
      im.onload = () => { this.groundImgs[id] = im; resolve(); };
      im.onerror = () => { console.warn(`[3d] no ground picture ${L.ground}, using the painting`); resolve(); };
      im.src = L.ground;
    }));
    await Promise.all([...grounds, ...Object.entries(manifest).map(([id, def]) => this.loadTemplate(id, def))]);
    this.ready = true;
  }

  async loadTemplate(id, def) {
    if (def.type === 'sprite') return this.loadSprite(id, def);
    try {
      const gltf = await this.loader.loadAsync(def.src + (def.processed ? `?v=${def.processed}` : ''));
      const root = gltf.scene;
      root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
      root.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(root, true);
      const height = Math.max(0.001, box.max.y - box.min.y);
      this.templates.set(id, { root, clips: gltf.animations, height, minY: box.min.y, def });
    } catch (err) {
      console.warn(`[3d] could not load model "${id}":`, err);
    }
  }

  // Flat sprite characters ("HD-2D"): a sheet of equal cells laid out in one
  // row; def.frames names which cells make each walk cycle (front = walking
  // toward the camera, back = away, right = to the right; left is right
  // mirrored). def.content = the share of a cell's height the figure fills.
  async loadSprite(id, def) {
    try {
      const tex = await new THREE.TextureLoader().loadAsync(def.src + (def.processed ? `?v=${def.processed}` : ''));
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
      const img = tex.image;
      const cellAspect = (img.width / def.cols) / img.height;
      this.templates.set(id, { sprite: true, tex, cellAspect, height: 1, minY: 0, def });
    } catch (err) {
      console.warn(`[3d] could not load sprite "${id}":`, err);
    }
  }

  makeSpriteInstance(id) {
    const t = this.templates.get(id);
    const tex = t.tex.clone();
    tex.needsUpdate = true;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide });
    const geo = new THREE.PlaneGeometry(t.cellAspect, 1);
    geo.translate(0, 0.5, 0);          // feet at the origin
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    // Shadow pass: cut the shadow to the figure's outline.
    mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: tex, alphaTest: 0.35 });
    const holder = new THREE.Group();
    holder.add(mesh);
    return { id, sprite: true, holder, mesh, tex, mats: [mat], dir: 'front', flip: false, frameT: 0, frame: -1,
      lastX: null, lastY: null, speed: 0, alpha: 1 };
  }

  setSpriteFrame(inst, t, cell, flip) {
    if (inst.frame === cell && inst.flip === flip) return;
    inst.frame = cell; inst.flip = flip;
    const n = t.def.cols;
    inst.tex.repeat.set((flip ? -1 : 1) / n, 1);
    inst.tex.offset.set((cell + (flip ? 1 : 0)) / n, 0);
  }

  updateSprite(ent, inst, t, dt) {
    const look = this.look;
    const def = t.def;
    const h = (look.height * (def.heightMul ?? 1)) / (def.content ?? 1);
    inst.holder.position.set(ent.x, 0, ent.y);
    inst.mesh.scale.set(h, h, 1);
    // Upright, but leaning back to face the camera like an HD-2D sprite:
    // def.lean 0 = standing straight up, 1 = facing the camera square on.
    const pitch = THREE.MathUtils.degToRad(look.pitch);
    inst.mesh.rotation.x = -pitch * (def.lean ?? 0.55);
    // Which way she's facing on the map: (-sin r, cos r); +y = south = towards the camera.
    const r = ent.rotation || 0;
    const fx = -Math.sin(r), fy = Math.cos(r);
    let dir = inst.dir;
    const side = Math.abs(fx), ud = Math.abs(fy);
    if (side > ud * 1.15) dir = fx > 0 ? 'right' : 'left';
    else if (ud > side * 1.15) dir = fy > 0 ? 'front' : 'back';
    inst.dir = dir;
    if (inst.lastX !== null && dt > 0) {
      const v = Math.hypot(ent.x - inst.lastX, ent.y - inst.lastY) / dt;
      inst.speed += (v - inst.speed) * Math.min(1, dt * 10);
    }
    inst.lastX = ent.x; inst.lastY = ent.y;
    const moving = !!ent.moving && inst.speed > 8;
    const d = dir === 'left' ? 'right' : dir;
    const cycle = def.frames[d];
    let cell;
    if (moving) {
      // Walk cycle, e.g. step A, standing, step B, standing. stepRate = frames
      // per second at walkSpeed; quicker when walking faster.
      const fps = (def.stepRate ?? 3.2) * THREE.MathUtils.clamp(inst.speed / (def.walkSpeed || 110), 0.6, 2);
      inst.frameT += dt * fps;
      cell = cycle[Math.floor(inst.frameT) % cycle.length];
    } else {
      inst.frameT = 0;
      cell = def.stand ? def.stand[d] : cycle[0];   // standing still: the standing pose
    }
    this.setSpriteFrame(inst, t, cell, dir === 'left');
    this.setAlpha(inst, ent.alpha ?? 1);
  }

  // ---------------------------------------------------------------- layout --

  buildLayout(world) {
    const L = LAYOUTS[world.scene.id];
    const img = world.images[world.scene.background];
    const W = world.scene.width, H = world.scene.height;
    const IW = img.width, IH = img.height;
    const group = new THREE.Group();

    const tex = new THREE.Texture(img);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.needsUpdate = true;
    // Image pixel -> UV (the texture is flipped, so image row 0 is v = 1).
    const UV = (px, py) => [px / IW, 1 - py / IH];

    // Ground: the painting, unlit (it's already painted with light). If the
    // layout has a cleaned ground picture (things that are 3D removed), use it.
    let groundTex = tex;
    if (this.groundImgs?.[world.scene.id]) {
      groundTex = new THREE.Texture(this.groundImgs[world.scene.id]);
      groundTex.colorSpace = THREE.SRGBColorSpace;
      groundTex.anisotropy = tex.anisotropy;
      groundTex.minFilter = THREE.LinearMipmapLinearFilter;
      groundTex.needsUpdate = true;
    }
    const ground = new THREE.PlaneGeometry(W, H).rotateX(-Math.PI / 2).translate(W / 2, 0, H / 2);
    { const p = ground.attributes.position, uv = ground.attributes.uv;
      for (let i = 0; i < p.count; i++) uv.setXY(i, ...UV((p.getX(i) / W) * IW, (p.getZ(i) / H) * IH)); }
    group.add(new THREE.Mesh(ground, new THREE.MeshBasicMaterial({ map: groundTex })));
    // Beyond the map edge: dark forest floor fading into the haze.
    const skirt = new THREE.Mesh(new THREE.PlaneGeometry(W * 6, H * 6).rotateX(-Math.PI / 2).translate(W / 2, -2, H / 2),
      new THREE.MeshBasicMaterial({ color: 0x2c3b22 }));
    group.add(skirt);

    const painted = new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide });
    const wood = new THREE.MeshLambertMaterial({ color: 0x765335 });
    const occluders = [];

    // Buildings: walls + a pitched roof whose ridge runs north-south.
    for (const b of L.buildings || []) {
      const mat = painted.clone();
      const bld = new Builder();
      const { x0, x1, z0, z1, wall, rise } = b;
      const o = b.overhang ?? 16;
      const xm = (x0 + x1) / 2, top = wall + rise, slope = rise / (xm - x0);
      const [fx0, fy0, fx1, fy1] = b.front;
      const fW = fx1 - fx0;
      const frontUV = (x, h) => UV(fx0 + ((x - x0) / (x1 - x0)) * fW, fy1 - (h / wall) * (fy1 - fy0));
      // south (front) and north (back) walls
      for (const z of [z1, z0]) {
        bld.quad([x0, 0, z], [x1, 0, z], [x1, wall, z], [x0, wall, z],
          frontUV(x0, 0), frontUV(x1, 0), frontUV(x1, wall), frontUV(x0, wall));
      }
      // side walls: a door-free strip of the front wall, repeated
      const segW = Math.max(30, fW * 0.28);
      const sx0 = fx0 + 4;
      for (const x of [x0, x1]) {
        for (let z = z0; z < z1; z += segW) {
          const za = z, zb = Math.min(z1, z + segW), f = (zb - za) / segW;
          const u0 = UV(sx0, fy1), u1 = UV(sx0 + segW * f, fy1), u2 = UV(sx0 + segW * f, fy0), u3 = UV(sx0, fy0);
          bld.quad([x, 0, zb], [x, 0, za], [x, wall, za], [x, wall, zb], u0, u1, u2, u3);
        }
      }
      // gable triangles over the front and back walls
      const [gx0, gy0, gx1, gy1] = b.gable || [b.roof[0], b.roof[3] - 60, b.roof[2], b.roof[3]];
      const gableUV = (x, h) => UV(gx0 + ((x - x0) / (x1 - x0)) * (gx1 - gx0), gy1 - ((h - wall) / rise) * (gy1 - gy0));
      for (const z of [z1, z0]) {
        bld.tri([x0, wall, z], [x1, wall, z], [xm, top, z], gableUV(x0, wall), gableUV(x1, wall), gableUV(xm, top));
      }
      // roof: the painted roof seen from above, projected straight down
      const [rx0, ry0, rx1, ry1] = b.roof;
      const ex0 = x0 - o, ex1 = x1 + o, ez0 = z0 - o, ez1 = z1 + o, eaveH = wall - o * slope;
      const roofUV = (x, z) => UV(rx0 + ((x - ex0) / (ex1 - ex0)) * (rx1 - rx0), ry0 + ((z - ez0) / (ez1 - ez0)) * (ry1 - ry0));
      bld.quad([ex0, eaveH, ez1], [xm, top, ez1], [xm, top, ez0], [ex0, eaveH, ez0],
        roofUV(ex0, ez1), roofUV(xm, ez1), roofUV(xm, ez0), roofUV(ex0, ez0));
      bld.quad([xm, top, ez1], [ex1, eaveH, ez1], [ex1, eaveH, ez0], [xm, top, ez0],
        roofUV(xm, ez1), roofUV(ex1, ez1), roofUV(ex1, ez0), roofUV(xm, ez0));
      const mesh = new THREE.Mesh(bld.geometry(), mat);
      mesh.receiveShadow = true;
      group.add(mesh);
      occluders.push({ mesh, mat, x0: ex0, x1: ex1, z0: ez0, z1, height: top, fade: 1 });
    }

    // Silos: a plank cylinder and a domed roof painted with the dome from above.
    for (const s of L.silos || []) {
      const mat = painted.clone();
      const bld = new Builder();
      const N = 28;
      const [wx0, wy0, wx1, wy1] = s.wallImg;
      for (let i = 0; i < N; i++) {
        const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2;
        const p0 = [s.x + Math.cos(a0) * s.r, 0, s.z + Math.sin(a0) * s.r];
        const p1 = [s.x + Math.cos(a1) * s.r, 0, s.z + Math.sin(a1) * s.r];
        const t0 = (i % 4) / 4, t1 = (i % 4 + 1) / 4; // the plank strip repeats round the silo
        const u = (t) => wx0 + t * (wx1 - wx0);
        bld.quad(p0, p1, [p1[0], s.wall, p1[2]], [p0[0], s.wall, p0[2]],
          UV(u(t0), wy1), UV(u(t1), wy1), UV(u(t1), wy0), UV(u(t0), wy0));
      }
      const [dcx, dcy, dr] = s.dome;
      const R = s.r * 1.06, rings = 6;
      const domeUV = (x, z) => UV(dcx + ((x - s.x) / R) * dr, dcy + ((z - s.z) / R) * dr);
      for (let j = 0; j < rings; j++) {
        const t0 = j / rings, t1 = (j + 1) / rings;
        const r0 = R * Math.cos(t0 * Math.PI / 2), r1 = R * Math.cos(t1 * Math.PI / 2);
        const h0 = s.wall + s.rise * Math.sin(t0 * Math.PI / 2), h1 = s.wall + s.rise * Math.sin(t1 * Math.PI / 2);
        for (let i = 0; i < N; i++) {
          const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2;
          const P = (r, hh, a) => [s.x + Math.cos(a) * r, hh, s.z + Math.sin(a) * r];
          const A = P(r0, h0, a0), B = P(r0, h0, a1), C = P(r1, h1, a1), D = P(r1, h1, a0);
          bld.quad(A, B, C, D, domeUV(A[0], A[2]), domeUV(B[0], B[2]), domeUV(C[0], C[2]), domeUV(D[0], D[2]));
        }
      }
      const mesh = new THREE.Mesh(bld.geometry(), mat);
      group.add(mesh);
      occluders.push({ mesh, mat, x0: s.x - R, x1: s.x + R, z0: s.z - R, z1: s.z + R, height: s.wall + s.rise, fade: 1 });
    }

    // Wells: stone ring, water, two posts, a crossbeam and a rope roller.
    for (const w of L.wells || []) {
      const stone = new THREE.MeshLambertMaterial({ color: 0x8b8476 });
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(w.r, w.r * 1.05, w.wall, 20, 1, true).translate(w.x, w.wall / 2, w.z), stone);
      const rim = new THREE.Mesh(new THREE.RingGeometry(w.r * 0.72, w.r, 20).rotateX(-Math.PI / 2).translate(w.x, w.wall, w.z), stone);
      const water = new THREE.Mesh(new THREE.CircleGeometry(w.r * 0.74, 20).rotateX(-Math.PI / 2).translate(w.x, w.wall * 0.55, w.z),
        new THREE.MeshLambertMaterial({ color: 0x23404a }));
      group.add(ring, rim, water);
      const parts = [];
      for (const [px, pz] of w.posts) parts.push(new THREE.BoxGeometry(9, w.postH, 9).translate(px, w.postH / 2, pz));
      const [a, b] = w.posts;
      const span = Math.hypot(b[0] - a[0], b[1] - a[1]);
      parts.push(new THREE.BoxGeometry(span + 16, 8, 8).translate((a[0] + b[0]) / 2, w.postH - 6, (a[1] + b[1]) / 2));
      parts.push(new THREE.CylinderGeometry(6, 6, span - 14, 10).rotateZ(Math.PI / 2).translate((a[0] + b[0]) / 2, w.postH - 26, (a[1] + b[1]) / 2));
      group.add(new THREE.Mesh(mergeGeometries(parts.map((g) => g.toNonIndexed())), wood));
    }

    // Fences: posts every ~60 px with two rails.
    {
      const parts = [];
      const segment = (ax, az, bx, bz) => {
        const len = Math.hypot(bx - ax, bz - az);
        const n = Math.max(1, Math.round(len / 62));
        const ang = Math.atan2(bz - az, bx - ax);
        for (let i = 0; i <= n; i++) {
          const t = i / n, px = ax + (bx - ax) * t, pz = az + (bz - az) * t;
          const corner = i === 0 || i === n;
          const s = corner ? 12 : 9, h = corner ? 54 : 46;
          parts.push(new THREE.BoxGeometry(s, h, s).translate(px, h / 2, pz));
        }
        for (const y of [18, 37]) {
          parts.push(new THREE.BoxGeometry(len, 5, 5).rotateY(-ang).translate((ax + bx) / 2, y, (az + bz) / 2));
        }
      };
      for (const f of L.fences || []) {
        const pts = f.rect
          ? [[f.rect[0], f.rect[1]], [f.rect[2], f.rect[1]], [f.rect[2], f.rect[3]], [f.rect[0], f.rect[3]], [f.rect[0], f.rect[1]]]
          : f.line;
        for (let i = 0; i < pts.length - 1; i++) segment(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
      }
      if (parts.length) group.add(new THREE.Mesh(mergeGeometries(parts.map((g) => g.toNonIndexed())), wood));
    }

    // Corn: rows of tall stalks with leaves.
    if (L.corn) {
      const c = L.corn, rand = rng(11);
      const stalks = [];
      for (let x = c.x0; x <= c.x1; x += c.row) {
        for (let z = c.z0; z <= c.z1; z += c.step) {
          const h = c.height * (0.8 + rand() * 0.35);
          const px = x + (rand() - 0.5) * 14, pz = z + (rand() - 0.5) * 18;
          const parts = [new THREE.CylinderGeometry(2.2, 3, h, 5).translate(0, h / 2, 0)];
          for (let k = 0; k < 4; k++) {
            parts.push(new THREE.ConeGeometry(4, h * 0.42, 3).scale(1, 1, 0.25)
              .rotateZ(0.95 + rand() * 0.4).rotateY(k * 1.6 + rand()).translate(0, h * (0.3 + k * 0.15), 0));
          }
          parts.push(new THREE.ConeGeometry(3.5, 12, 4).translate(0, h + 5, 0)); // tassel
          stalks.push(mergeGeometries(parts.map((g) => g.toNonIndexed())).rotateY(rand() * 6).translate(px, 0, pz));
        }
      }
      group.add(new THREE.Mesh(mergeGeometries(stalks), new THREE.MeshLambertMaterial({ color: 0x80983c })));
    }

    // Trees: a trunk and a lumpy crown painted with the canopy above it.
    if (L.trees?.length) {
      const rand = rng(5);
      const crowns = [], trunks = [];
      for (const [tx, tz, tr] of L.trees) {
        const trunkH = tr * (0.65 + rand() * 0.35);
        const crown = new THREE.IcosahedronGeometry(1, 2);
        const p = crown.attributes.position;
        for (let i = 0; i < p.count; i++) {
          const k = 1 + (rand() - 0.5) * 0.22;
          p.setXYZ(i, tx + p.getX(i) * tr * k, trunkH + tr * 0.55 + p.getY(i) * tr * 0.78 * k, tz + p.getZ(i) * tr * k);
        }
        crown.computeVertexNormals();
        const uv = crown.attributes.uv;
        for (let i = 0; i < p.count; i++) uv.setXY(i, ...UV((p.getX(i) / W) * IW, (p.getZ(i) / H) * IH));
        crowns.push(crown);
        trunks.push(new THREE.CylinderGeometry(tr * 0.09, tr * 0.13, trunkH + tr * 0.4, 6).translate(tx, (trunkH + tr * 0.4) / 2, tz).toNonIndexed());
      }
      group.add(new THREE.Mesh(mergeGeometries(crowns), new THREE.MeshLambertMaterial({ map: tex })));
      group.add(new THREE.Mesh(mergeGeometries(trunks), new THREE.MeshLambertMaterial({ color: 0x4a3524 })));
    }

    const layout = { group, occluders, W, H, sun: L.sun || { azimuth: -35, elevation: 42 }, sky: L.sky };
    this.layouts.set(world.scene.id, layout);
    return layout;
  }

  // ------------------------------------------------------------ characters --

  makeInstance(id) {
    const t = this.templates.get(id);
    const root = SkeletonUtils.clone(t.root);
    const mats = [];
    root.traverse((o) => {
      if (!o.isMesh) return;
      o.material = Array.isArray(o.material) ? o.material.map((m) => m.clone()) : o.material.clone();
      for (const m of [].concat(o.material)) mats.push(m);
    });
    const holder = new THREE.Group();
    holder.add(root);
    const mixer = new THREE.AnimationMixer(root);
    const actions = {};
    for (const c of t.clips) actions[c.name] = mixer.clipAction(c);
    const inst = { id, holder, root, mixer, actions, mats, current: null, yaw: null, lastX: null, lastY: null, speed: 0, alpha: 1 };
    this.play(inst, 'idle', 0);
    return inst;
  }

  play(inst, name, fade = 0.2) {
    if (inst.current === name) return;
    const next = inst.actions[name] || inst.actions.idle;
    if (!next) return;
    const prev = inst.current && inst.actions[inst.current];
    next.reset().setEffectiveWeight(1).play();
    if (prev && prev !== next) prev.crossFadeTo(next, fade, false);
    inst.current = name;
  }

  setAlpha(inst, a) {
    if (Math.abs(inst.alpha - a) < 0.001) return;
    inst.alpha = a;
    for (const m of inst.mats) { m.transparent = inst.sprite || a < 1; m.opacity = a; m.depthWrite = a >= 1; }
  }

  updateCharacters(world, dt, group) {
    const look = this.look;
    const seen = new Set();
    const ents = [[world.player, true]];
    for (const npc of world.npcs) ents.push([npc, false]);
    for (const [ent, isPlayer] of ents) {
      if (!isPlayer && (ent.atHome || ent.defeated || ent.hidden)) continue;
      const id = isPlayer ? 'player' : ent.id;
      if (!this.templates.has(id)) continue;
      let inst = this.instances.get(ent);
      const t = this.templates.get(id);
      if (!inst) { inst = t.sprite ? this.makeSpriteInstance(id) : this.makeInstance(id); this.instances.set(ent, inst); }
      if (inst.holder.parent !== group) group.add(inst.holder);
      seen.add(ent);
      if (t.sprite) { this.updateSprite(ent, inst, t, dt); continue; }
      const scale = (look.height * (t.def.heightMul ?? 1)) / t.height;
      inst.holder.position.set(ent.x, 0, ent.y);
      inst.root.scale.setScalar(scale);
      inst.root.position.y = -t.minY * scale;
      // Facing: a sprite's front points along (-sin r, cos r) on the map;
      // the models face +z, so they turn by -r.
      const target = -(ent.rotation || 0) + ((t.def.yaw || 0) * Math.PI) / 180;
      if (inst.yaw === null) inst.yaw = target;
      let d = target - inst.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      inst.yaw += d * Math.min(1, dt * 14);
      inst.holder.rotation.y = inst.yaw;
      if (inst.lastX !== null && dt > 0) {
        const v = Math.hypot(ent.x - inst.lastX, ent.y - inst.lastY) / dt;
        inst.speed += (v - inst.speed) * Math.min(1, dt * 10);
      }
      inst.lastX = ent.x; inst.lastY = ent.y;
      const moving = !!ent.moving && inst.speed > 8;
      this.play(inst, moving ? 'walk' : 'idle');
      if (inst.actions.walk) {
        const ref = (t.def.walkSpeed || 110) * (look.height / 66) * (t.def.heightMul ?? 1);
        inst.actions.walk.timeScale = moving ? THREE.MathUtils.clamp(inst.speed / ref, 0.6, 2.2) : 1;
      }
      this.setAlpha(inst, ent.alpha ?? 1);
      inst.mixer.update(dt);
    }
    for (const [ent, inst] of this.instances) {
      if (!seen.has(ent) && inst.holder.parent) inst.holder.parent.remove(inst.holder);
    }
  }

  // ----------------------------------------------------------------- frame --

  // Called every frame before world.render(). Sets world.view3d while this
  // scene is drawn in 3D (null otherwise, so world.js draws it in 2D).
  frame(world, dt, active) {
    const has3d = this.ready && this.enabled && active && !!LAYOUTS[world.scene.id];
    world.view3d = has3d ? this : null;
    const show = has3d && !world.interior;
    let note = '';
    if (this.ready && active) {
      if (!this.enabled) note = '3D off (F4 to turn on)';
      else if (!LAYOUTS[world.scene.id]) note = '3D preview: only the farm is built in 3D so far. This area is 2D.';
      else if (world.interior) note = '';
      else note = '3D preview (F4 = 2D, F2 = camera)';
    }
    if (note !== this._note) {
      this._note = note;
      this.badge.textContent = note;
      this.badge.style.display = note ? 'block' : 'none';
    }
    this.canvas.style.visibility = show ? 'visible' : 'hidden';
    if (!show) return;

    const layout = this.layouts.get(world.scene.id) || this.buildLayout(world);
    if (this.current !== layout) {
      if (this.current) this.scene.remove(this.current.group);
      this.scene.add(layout.group);
      this.current = layout;
      this.target = null;
      this.setSky(layout.sky);
    }
    this.updateCharacters(world, dt, layout.group);
    this.updateCamera(world, dt);
    this.updateOccluders(world, dt);
    this.updateLights();
    this.renderer.render(this.scene, this.camera);
  }

  updateCamera(world, dt) {
    const L = this.look, lay = this.current;
    const cam = this.camera;
    cam.fov = L.fov;
    cam.updateProjectionMatrix();
    const pitch = THREE.MathUtils.degToRad(L.pitch);
    const D = L.distance;
    // Keep the view over the map: how far the picture reaches past the
    // point the camera looks at, toward the top, the bottom and the sides.
    const half = THREE.MathUtils.degToRad(L.fov / 2);
    const h = D * Math.sin(pitch), back = D * Math.cos(pitch);
    const far = h / Math.tan(Math.max(0.05, pitch - half)) - back;
    const near = back - h / Math.tan(Math.min(Math.PI / 2 - 0.01, pitch + half));
    const side = D * Math.tan(half) * (VIEW_W / VIEW_H) * 0.8;
    const p = world.player;
    const want = new THREE.Vector3(
      THREE.MathUtils.clamp(p.x, Math.min(side, lay.W / 2), Math.max(lay.W - side, lay.W / 2)),
      0,
      THREE.MathUtils.clamp(p.y, Math.min(far * 0.75, lay.H / 2), Math.max(lay.H - near * 0.9, lay.H / 2)),
    );
    if (!this.target) this.target = want.clone();
    else this.target.lerp(want, 1 - Math.exp(-dt * 7));
    cam.position.set(this.target.x, h, this.target.z + back);
    this.dome.position.copy(cam.position);
    cam.lookAt(this.target);
    cam.updateMatrixWorld();
    // haze: none near the player, building up toward the far distance
    this.fog.near = D * (0.9 + (1 - L.haze) * 1.2);
    this.fog.far = D * (1.6 + (1 - L.haze) * 4);
  }

  // A building or the silo fades out while it actually hides the player:
  // the player stands behind its front wall and their body falls inside the
  // building's outline on screen.
  updateOccluders(world, dt) {
    const p = world.player;
    const v = new THREE.Vector3();
    const body = [0.15, 0.5, 0.85].map((k) => v.set(p.x, this.look.height * k, p.y).project(this.camera).clone());
    for (const o of this.current.occluders) {
      let hides = false;
      if (p.y < o.z1 - 5) {
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
        for (const x of [o.x0, o.x1]) for (const z of [o.z0, o.z1]) for (const h of [0, o.height]) {
          v.set(x, h, z).project(this.camera);
          x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
        }
        hides = body.some((b) => b.x > x0 && b.x < x1 && b.y > y0 && b.y < y1);
      }
      const want = hides ? 0.3 : 1;
      o.fade += (want - o.fade) * Math.min(1, dt * 8);
      const faded = o.fade < 0.995;
      o.mat.transparent = faded;
      o.mat.opacity = o.fade;
      o.mat.depthWrite = !faded;
    }
  }

  setSky(sky) {
    const zen = new THREE.Color(sky?.zenith ?? 0x26331f), hor = new THREE.Color(sky?.horizon ?? 0x9aa58a);
    const pos = this.dome.geometry.attributes.position, col = this.dome.geometry.attributes.color, c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const up = pos.getY(i) / 15000;                         // -1 below .. 1 straight up
      const k = Math.pow(THREE.MathUtils.clamp(up / 0.4, 0, 1), 0.6);
      c.copy(hor).lerp(zen, k);
      col.setXYZ(i, c.r, c.g, c.b);
    }
    col.needsUpdate = true;
    this.fog.color.copy(hor);
    this.scene.background = hor.clone();
  }

  updateLights() {
    const L = this.look, t = this.target, sunDir = this.current.sun;
    const az = THREE.MathUtils.degToRad(sunDir.azimuth);
    const el = THREE.MathUtils.degToRad(sunDir.elevation);
    const toSun = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
    this.sun.target.position.copy(t);
    this.sun.position.copy(t).addScaledVector(toSun, 3500);
    this.sun.intensity = L.sun;
    this.hemi.intensity = L.ambient;
    this.catcherMat.opacity = L.shadow;
    this.catcher.position.set(t.x, 0.6, t.z);
  }

  // ---------------------------------------------- used by world.js (labels) --

  // Screen position (1920x1080 stage px) of a map point at a height, or null
  // if it's behind the camera.
  project(x, y, h = 0) {
    const v = new THREE.Vector3(x, h, y).project(this.camera);
    if (v.z > 1) return null;
    return { x: (v.x + 1) * VIEW_W / 2, y: (1 - v.y) * VIEW_H / 2 };
  }

  // Where a label anchored at a map point should float: over a building's
  // front wall if the point is inside one, else a little off the ground.
  labelHeight(x, y) {
    for (const o of this.current?.occluders || []) {
      if (x > o.x0 && x < o.x1 && y > o.z0 && y < o.z1 + 30) return Math.min(o.height, 140);
    }
    return 20;
  }

  headHeight(ent) {
    const t = this.templates.get(ent.id);
    return this.look.height * (t?.def.heightMul ?? 1);
  }

  // ---------------------------------------------------------- F2 panel --
  togglePanel() {
    if (this.panel) { this.panel.remove(); this.panel = null; return; }
    const p = document.createElement('div');
    p.style.cssText = 'position:fixed;left:12px;top:12px;z-index:9999;background:rgba(20,14,8,0.92);border:1px solid #c9a45c;color:#f3e6c8;font:13px Lato,sans-serif;padding:12px 14px;width:300px;border-radius:4px;';
    const title = document.createElement('div');
    title.textContent = '3D view (F2 closes, F4 toggles 3D)';
    title.style.cssText = 'font-weight:600;margin-bottom:8px;color:#f3d19b;';
    p.appendChild(title);
    const out = document.createElement('pre');
    out.style.cssText = 'white-space:pre-wrap;font:11px monospace;margin:8px 0 0;color:#cdbb98;';
    const save = () => {
      out.textContent = JSON.stringify(this.look);
      try { localStorage.setItem(LOOK_KEY, JSON.stringify({ ...this.look, v: LOOK_VERSION })); } catch { /* storage off */ }
    };
    for (const [key, label, min, max, step] of SLIDERS) {
      const row = document.createElement('label');
      row.style.cssText = 'display:block;margin:6px 0;';
      const name = document.createElement('div');
      const val = document.createElement('span');
      val.style.cssText = 'float:right;color:#f3d19b;';
      name.textContent = label;
      name.appendChild(val);
      const inp = document.createElement('input');
      inp.type = 'range'; inp.min = min; inp.max = max; inp.step = step; inp.value = this.look[key];
      inp.style.cssText = 'width:100%;';
      val.textContent = this.look[key];
      inp.addEventListener('input', () => { this.look[key] = +inp.value; val.textContent = inp.value; save(); });
      inp.addEventListener('keydown', (e) => e.stopPropagation());
      row.append(name, inp);
      p.appendChild(row);
    }
    const reset = document.createElement('button');
    reset.textContent = 'Reset to defaults';
    reset.style.cssText = 'margin-top:6px;';
    reset.addEventListener('click', () => { this.look = { ...DEFAULT_LOOK }; save(); this.togglePanel(); this.togglePanel(); });
    p.append(reset, out);
    save();
    document.body.appendChild(p);
    this.panel = p;
  }
}
