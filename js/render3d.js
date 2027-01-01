// 2.5D renderer (prototype, 2026-12-19; farm redone 2026-12-28).
//
// Turns a scene into a real 3D world seen through a tilted perspective
// camera: the painted terrain becomes the ground plane, and buildings, the
// silo, the well, fences, trees and crops stand on it, along with the player
// and the NPCs. Only scenes with a layout in LAYOUTS (so far D3, the farm:
// js/data/d3_3d.js) are drawn this way; every other scene stays 2D. Loaded
// only with ?3d in the address (main.js imports it dynamically, so the normal
// game never downloads three.js).
//
// Movement, collision, routines and dialogue still run on the flat map in
// world.js; this file only draws. Map x is 3D x (east), map y is 3D z
// (south), height is 3D y, 1 unit = 1 map pixel.
//
// What's drawn (all from Danny's D3 asset pack):
//   buildings, silo, well  one GLB each in assets/models/farm/, made from the
//                          turnaround sheets by tools/models/farm/build_props.py
//   trees                  assets/models/farm/trees.glb: EZ-Tree models (MIT)
//                          wearing his bark and leaf art (gen_trees.mjs)
//   crops                  his crop pictures, standing in rows (2D sprites)
//   characters             sprite sheets (HD-2D) or GLB models (the player)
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
import LAYOUT_D2 from './data/d2_3d.js';

const LAYOUTS = { D3: LAYOUT_D3, D2: LAYOUT_D2 };

const VIEW_W = 1920;
const VIEW_H = 1080;
const LOOK_KEY = 'celadune_3d_look';
const FADED = 0.3;                       // how far something hiding the player fades
const FADED_TREE = 0.35;                 // trees (only their front-most leaves show while faded)
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);
const SHADOW_NUDGE = new THREE.Vector3();
const SMOKE_V2 = new THREE.Vector2();
const RAYCAST = new THREE.Raycaster();
const RAY_DIR = new THREE.Vector3();
const X_AXIS = new THREE.Vector3(1, 0, 0);
const LOOK_VERSION = 7; // bump when DEFAULT_LOOK changes; older saved settings are dropped
const MODELS_VERSION = '2026-12-31f'; // bump when the farm or village GLBs are rebuilt, so browsers fetch the new ones

// Tunable with the F2 panel; approved numbers get copied here.
export const DEFAULT_LOOK = {
  pitch: 35,       // camera angle below the horizon, degrees (90 = straight down)
  distance: 1290,  // camera distance from the player, map px
  fov: 30,         // vertical field of view, degrees
  height: 110,     // a person's height, map px
  sun: 2,          // sunlight strength
  ambient: 2,      // sky/ground light
  shadow: 0.5,     // shadow darkness
  haze: 0.9,       // distance haze, 0-1 (0.9: Danny, 2026-12-31)
};

const SLIDERS = [
  ['pitch', 'Camera angle (°)', 25, 85, 1],
  ['distance', 'Camera distance', 800, 3500, 10],
  ['fov', 'Lens (field of view)', 12, 60, 1],
  ['height', 'Character height', 40, 180, 1],   // 110 (the default) is the middle
  ['sun', 'Sun strength', 0, 4, 0.05],
  ['ambient', 'Ambient light', 0, 4, 0.05],
  ['shadow', 'Shadow darkness', 0, 1, 0.01],
  ['haze', 'Distance haze', 0, 1, 0.01],
];

// A material whose opacity comes from a per-instance attribute `aFade`
// (applied after the alpha test, so a fading leaf card keeps its outline).
function fadeByInstance(mat) {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = 'attribute float aFade;\nvarying float vFade;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vFade = aFade;');
    sh.fragmentShader = 'varying float vFade;\n' + sh.fragmentShader.replace('#include <alphatest_fragment>', '#include <alphatest_fragment>\n  diffuseColor.a *= vFade;');
  };
  mat.customProgramCacheKey = () => 'fadeByInstance';
}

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
    this.makeVignette();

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
    // drawn first among the see-through things, so shadows lie on the ground
    // under the characters, never over them (2026-12-29)
    this.catcher.renderOrder = -10;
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
    await Promise.all([...grounds, this.loadLayoutAssets(), ...Object.entries(manifest).map(([id, def]) => this.loadTemplate(id, def))]);
    this.ready = true;
  }

  // Models and pictures the layouts use: buildings/silo/well (one GLB each),
  // the tree models, the crop sprite sheet.
  async loadLayoutAssets() {
    this.models = new Map();
    const jobs = [];
    const want = new Map();   // model name -> its folder (a layout's modelDir, the farm's by default)
    for (const L of Object.values(LAYOUTS)) for (const p of L.props || []) want.set(p.model, L.modelDir || 'assets/models/farm/');
    for (const [name, dir] of want) {
      jobs.push(this.loader.loadAsync(`${dir}${name}.glb?v=${MODELS_VERSION}`).then((g) => this.models.set(name, g.scene))
        .catch((err) => console.warn(`[3d] could not load ${name}.glb`, err)));
    }
    const treeFiles = new Set(Object.values(LAYOUTS).flatMap((L) => [L.treeModels, L.bushModels]).filter(Boolean));
    this.treeSets = new Map();
    for (const f of treeFiles) {
      jobs.push(this.loader.loadAsync(f).then((g) => this.treeSets.set(f, g.scene.children.map((node) => {
        const parts = [];
        node.traverse((o) => { if (o.isMesh) parts.push({ geo: o.geometry, map: o.material.map, leaves: o.material.alphaTest > 0 }); });
        return parts;
      }))).catch((err) => console.warn('[3d] could not load trees', err)));
    }
    this.cropTex = new Map();
    for (const L of Object.values(LAYOUTS)) {
      if (!L.crops) continue;
      jobs.push(new THREE.TextureLoader().loadAsync(L.crops.sheet).then((t) => {
        t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
        this.cropTex.set(L.crops.sheet, t);
      }).catch((err) => console.warn('[3d] could not load crops', err)));
    }
    // fence pictures (the cemetery's iron fence): flat cards along a line
    this.cardTex = new Map();
    for (const L of Object.values(LAYOUTS)) for (const f of L.cardFences || []) {
      if (this.cardTex.has(f.tex)) continue;
      this.cardTex.set(f.tex, null);
      jobs.push(new THREE.TextureLoader().loadAsync(`${f.tex}?v=${MODELS_VERSION}`).then((t) => {
        t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
        this.cardTex.set(f.tex, t);
      }).catch((err) => console.warn('[3d] could not load', f.tex, err)));
    }
    await Promise.all(jobs);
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
      // The cells, laid out (2026-12-31 / 2027-01-01). def.padTop = empty
      // pixels above every cell (a polearm or the scythe rises above the
      // head), def.padX = either side (a sword held out in front). def.leftCells
      // = sheet cells drawn again as extra cells for walking LEFT (the game
      // still mirrors them): the sheet only walks right, and walking left his
      // right hand is the far one, so his gear layers draw those differently.
      // def.gridCols = cells per row of the texture (it has to stay under
      // 4096 px wide). Without any of these it's the sheet as it is.
      const cols = def.cols, FW = img.width / cols, FH = img.height;
      const pad = def.padTop || 0, padX = def.padX || 0;
      const leftCells = def.leftCells || [];
      const nCells = cols + leftCells.length;
      const gridCols = def.gridCols || nCells, rows = Math.ceil(nCells / gridCols);
      const CW = FW + 2 * padX, CH = FH + pad;
      const srcOf = (c) => (c < cols ? c : leftCells[c - cols]);
      // draw a picture laid out like the sheet (or like the padded cells, one
      // row of nCells) into an atlas-sized canvas
      const place = (g, im) => {
        const padded = im.width === nCells * CW && im.height === CH;
        for (let c = 0; c < nCells; c++) {
          const dx = (c % gridCols) * CW, dy = Math.floor(c / gridCols) * CH;
          if (padded) g.drawImage(im, c * CW, 0, CW, CH, dx, dy, CW, CH);
          else {
            const top = im.height === FH ? pad : 0;   // old-size layers go below the padding
            g.drawImage(im, srcOf(c) * FW, 0, FW, im.height, dx + padX, dy + top, FW, im.height);
          }
        }
      };
      let base = img;
      if (pad || padX || leftCells.length) {
        base = document.createElement('canvas');
        base.width = CW * gridCols; base.height = CH * rows;
        place(base.getContext('2d'), img);
        tex.image = base; tex.needsUpdate = true;
      }
      const shrink = FH / CH;    // the share of a padded cell the old cell fills
      const cellAspect = CW / CH;
      // Gear drawn on the figure (2026-12-31, the player's armor): def.layers =
      // { itemId: picture }, each laid out like the sheet (or the padded cells),
      // transparent except the item. setGear() stacks the worn ones on top.
      // Each picture is fetched the first time that item is worn.
      this.templates.set(id, { sprite: true, tex, cellAspect, height: 1, minY: 0, def, baseImg: base,
        pad, padX, cellW: CW, cellH: CH, gridCols, rows, nCells, cols, leftCells, place,
        content: (def.content ?? 1) * shrink, foot: 0.012 * shrink,
        layerSrc: def.layers || {}, layers: {}, pending: {}, want: [], wantOpts: {}, gearKey: '',
        glowImg: null, flame: null, rod: null });
      // the fishing rod he swings while fishing (2027-01-01)
      if (def.rod) {
        new THREE.TextureLoader().loadAsync(`${def.rod.src}?v=${def.layersVersion || ''}`).then((rt) => {
          rt.colorSpace = THREE.SRGBColorSpace;
          rt.anisotropy = tex.anisotropy;
          this.templates.get(id).rod = { tex: rt, aspect: rt.image.width / rt.image.height, ...def.rod };
        }).catch(() => console.warn(`[3d] could not load ${def.rod.src}`));
      }
    } catch (err) {
      console.warn(`[3d] could not load sprite "${id}":`, err);
    }
  }

  // Draw these items over a sprite character's sheet (ids in stacking order;
  // ids with no layer are ignored). Every copy of the sheet shares one
  // picture, so this changes the character everywhere at once.
  // opts.glow = { itemId: css colour }: that item glows (an enchanted weapon,
  // 2026-12-31), pulsing like it does in the inventory.
  setGear(id, items, opts = {}) {
    const t = this.templates.get(id);
    if (!t?.sprite) return;
    t.want = items; t.wantOpts = opts;
    const worn = items.filter((i) => t.layerSrc[i]);
    const glows = worn.filter((i) => opts.glow?.[i]).map((i) => [i, opts.glow[i]]);
    const key = worn.join(',') + '|' + glows.map((g) => g.join(':')).join(',');
    if (key === t.gearKey) return;
    // fetch any layer not loaded yet; the figure changes once they're in
    const missing = worn.filter((i) => !t.layers[i]);
    if (missing.length) {
      for (const i of missing) {
        if (t.pending[i]) continue;
        t.pending[i] = new THREE.ImageLoader().loadAsync(`${t.layerSrc[i]}?v=${t.def.layersVersion || ''}`)
          .then((im) => { t.layers[i] = im; })
          .catch(() => { console.warn(`[3d] could not load gear layer ${t.layerSrc[i]}`); delete t.layerSrc[i]; })
          .finally(() => { delete t.pending[i]; this.setGear(id, t.want, t.wantOpts); });
      }
      return;
    }
    t.gearKey = key;
    const W = t.baseImg.width, Hh = t.baseImg.height;
    let pic = t.baseImg;
    if (worn.length) {
      const c = document.createElement('canvas');
      c.width = W; c.height = Hh;
      const g = c.getContext('2d');
      g.drawImage(t.baseImg, 0, 0);
      for (const i of worn) t.place(g, t.layers[i]);
      pic = c;
    }
    // the glow: the item's outline blurred in its colour, minus the item
    // (drawn off the canvas, its shadow thrown back on: shadows ignore the
    // transform)
    t.glowImg = null;
    if (glows.length) {
      const c = document.createElement('canvas');
      c.width = W; c.height = Hh;
      const g = c.getContext('2d');
      for (const [i, colour] of glows) {
        const im = t.layers[i];
        g.save();
        g.translate(-W, 0);
        g.shadowColor = colour; g.shadowBlur = 18; g.shadowOffsetX = W;
        t.place(g, im);
        g.shadowBlur = 7;
        t.place(g, im);
        g.restore();
        g.globalCompositeOperation = 'destination-out';
        t.place(g, im);
        g.globalCompositeOperation = 'source-over';
      }
      t.glowImg = c;
    }
    // pictures of things he's not wearing any more are let go (fetched again,
    // from the browser's cache, if he puts them back on)
    for (const k of Object.keys(t.layers)) if (!worn.includes(k)) delete t.layers[k];
    // a held light (the torch): where its flame goes in each cell
    t.flame = null;
    for (const i of worn) if (t.def.anchors?.[i]) t.flame = t.def.anchors[i];
    t.tex.image = pic;
    t.tex.needsUpdate = true;
    // each figure on screen has its own copy of the texture (same picture,
    // own upload counter), so each one has to be told too
    for (const inst of this.instances.values()) {
      if (inst.id !== id || !inst.tex) continue;
      inst.tex.image = pic; inst.tex.needsUpdate = true;
      if (inst.glow) {
        inst.glow.visible = !!t.glowImg;
        if (t.glowImg) { inst.glowTex.image = t.glowImg; inst.glowTex.needsUpdate = true; }
      }
    }
  }

  // Depth from an upright card (see makeSpriteInstance): the material's
  // depth is worked out with `u` (a matrix uniform) in place of the model's.
  uprightDepth(m, key, u) {
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uUpright = u;
      sh.vertexShader = 'uniform mat4 uUpright;\nvarying vec2 vUpZW;\n' + sh.vertexShader.replace('#include <project_vertex>',
        '#include <project_vertex>\n  vec4 upClip = projectionMatrix * viewMatrix * uUpright * vec4(transformed, 1.0);\n  vUpZW = upClip.zw;');
      sh.fragmentShader = 'varying vec2 vUpZW;\n' + sh.fragmentShader.replace('#include <dithering_fragment>',
        '#include <dithering_fragment>\n  gl_FragDepth = clamp(vUpZW.x / vUpZW.y * 0.5 + 0.5, 0.0, 1.0);');
    };
    m.customProgramCacheKey = () => key;
  }

  makeSpriteInstance(id) {
    const t = this.templates.get(id);
    const tex = t.tex.clone();
    tex.needsUpdate = true;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide });
    // The sprite leans back toward the camera, but its DEPTH is taken from an
    // upright card standing at its feet (2026-12-29): leaning back pushed the
    // top of a figure standing at a wall into the wall, and its upper half
    // vanished. uUpright = the sprite's matrix without the lean.
    const uUpright = { value: new THREE.Matrix4() };
    const uprightDepth = (m, key) => this.uprightDepth(m, key, uUpright);
    uprightDepth(mat, 'uprightDepth');
    const geo = new THREE.PlaneGeometry(t.cellAspect, 1);
    geo.translate(0, 0.5 - (t.foot ?? 0.012), 0);  // feet at the origin (the sheets leave ~1% empty below the feet; that sinks under the ground)
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    // An enchanted weapon's glow (2026-12-31): its halo on a copy of the card,
    // added on top, pulsing. Same depth as the figure.
    // (its own Texture, not a clone: clones share one picture)
    const glowTex = new THREE.Texture(t.glowImg || t.baseImg);
    glowTex.colorSpace = t.tex.colorSpace;
    glowTex.anisotropy = t.tex.anisotropy;
    glowTex.needsUpdate = true;
    const glowMat = new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    uprightDepth(glowMat, 'uprightDepthGlow');
    const glow = new THREE.Mesh(geo, glowMat);
    glow.frustumCulled = false; glow.renderOrder = 2; glow.visible = !!t.glowImg;
    mesh.add(glow);
    // a held torch's flame
    const flame = this.makeFlame();
    mesh.add(flame.pts);
    // The shadow comes from an invisible copy nudged toward the sun (and a
    // touch into the ground), so it starts right under the feet instead of a
    // little away from them (shadow-map bias). Cut to the figure's outline.
    const shadow = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.35, colorWrite: false, depthWrite: false, transparent: true, side: THREE.DoubleSide }));
    shadow.castShadow = true;
    shadow.frustumCulled = false;
    shadow.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: tex, alphaTest: 0.35 });
    mesh.add(shadow);
    const holder = new THREE.Group();
    holder.add(mesh);
    return { id, sprite: true, holder, mesh, shadow, uUpright, tex, mats: [mat], dir: 'front', flip: false, frameT: 0, frame: -1,
      lastX: null, lastY: null, speed: 0, alpha: 1, glow, glowTex, flame };
  }

  setSpriteFrame(inst, t, cell, flip) {
    if (inst.frame === cell && inst.flip === flip) return;
    inst.frame = cell; inst.flip = flip;
    const n = t.gridCols ?? t.def.cols, rows = t.rows ?? 1;
    const col = cell % n, row = Math.floor(cell / n);
    inst.tex.repeat.set((flip ? -1 : 1) / n, 1 / rows);
    inst.tex.offset.set((col + (flip ? 1 : 0)) / n, (rows - 1 - row) / rows);
    if (inst.glowTex) { inst.glowTex.repeat.copy(inst.tex.repeat); inst.glowTex.offset.copy(inst.tex.offset); }
  }

  // A small flame (2026-12-31, the torch): warm puffs rising from one point
  // of a sprite card, added on top, plus a soft glow round it.
  makeFlame() {
    const N = 26;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((N + 1) * 3), 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(N + 1), 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(N + 1), 1));
    geo.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array((N + 1) * 3), 3));
    if (!this.flameTex) {
      const c = document.createElement('canvas'); c.width = c.height = 64;
      const g = c.getContext('2d'), rg = g.createRadialGradient(32, 32, 1, 32, 32, 31);
      rg.addColorStop(0, 'rgba(255,255,255,1)'); rg.addColorStop(0.35, 'rgba(255,255,255,0.7)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = rg; g.fillRect(0, 0, 64, 64);
      this.flameTex = new THREE.CanvasTexture(c);
    }
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: this.flameTex }, scale: { value: 1 }, unit: { value: 1 } },
      vertexShader: `attribute float aSize; attribute float aAlpha; attribute vec3 aColor; varying float vA; varying vec3 vC;
        uniform float scale; uniform float unit;
        void main() { vA = aAlpha; vC = aColor; vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * unit * scale / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D map; varying float vA; varying vec3 vC;
        void main() { float a = texture2D(map, gl_PointCoord).a * vA; if (a < 0.01) discard; gl_FragColor = vec4(vC * a, a); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false; pts.renderOrder = 3; pts.visible = false;
    const seeds = Array.from({ length: N }, (_, k) => ({ s: (k * 0.618) % 1, w: ((k * 0.377) % 1) - 0.5 }));
    return { pts, N, seeds, t: 0 };
  }

  updateFlame(inst, t, cell, flip, h, dt) {
    const F = inst.flame;
    const at = t.flame?.[cell];
    F.pts.visible = !!at;
    if (!at) return;
    F.t += dt;
    const cellW = t.cellW, cellH = t.cellH;
    const bx = (at[0] / cellW - 0.5) * t.cellAspect * (flip ? -1 : 1);
    const by = 1 - at[1] / cellH - t.foot;
    const u = F.pts.material.uniforms;
    u.scale.value = this.renderer.getDrawingBufferSize(SMOKE_V2).y / 2 / Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
    u.unit.value = h;
    const geo = F.pts.geometry;
    const pos = geo.attributes.position.array, size = geo.attributes.aSize.array,
      alpha = geo.attributes.aAlpha.array, col = geo.attributes.aColor.array;
    const fade = inst.alpha ?? 1;
    for (let k = 0; k < F.N; k++) {
      const sd = F.seeds[k];
      const p = (F.t * 1.7 + sd.s) % 1;        // 0 = just born at the head, 1 = gone
      const sway = Math.sin(F.t * 7 + k * 2.3) * 0.006 * p;
      pos[3 * k] = bx + sd.w * 0.022 * (1 - p * 0.6) + sway;
      pos[3 * k + 1] = by + p * 0.1;
      pos[3 * k + 2] = 1.5 + k * 0.01;
      size[k] = 0.018 + 0.04 * (1 - p);
      alpha[k] = fade * Math.min(1, p * 7) * Math.pow(1 - p, 1.3) * 0.9;
      // white-yellow at the base, orange, then red as it rises
      const r = 1, gc = p < 0.3 ? 0.9 - p : 0.6 - (p - 0.3) * 0.7, b = p < 0.2 ? 0.55 - p * 2 : 0.08;
      col[3 * k] = r; col[3 * k + 1] = Math.max(0.12, gc); col[3 * k + 2] = Math.max(0.02, b);
    }
    // the glow round it, flickering
    const k = F.N;
    pos[3 * k] = bx; pos[3 * k + 1] = by + 0.03; pos[3 * k + 2] = 1.4;
    size[k] = 0.22;
    alpha[k] = fade * (0.32 + 0.06 * Math.sin(F.t * 13) + 0.04 * Math.sin(F.t * 29));
    col[3 * k] = 1; col[3 * k + 1] = 0.55; col[3 * k + 2] = 0.18;
    geo.attributes.position.needsUpdate = true; geo.attributes.aSize.needsUpdate = true;
    geo.attributes.aAlpha.needsUpdate = true; geo.attributes.aColor.needsUpdate = true;
  }

  updateSprite(ent, inst, t, dt, isPlayer = false) {
    const look = this.look;
    const def = t.def;
    const h = (look.height * (def.heightMul ?? 1)) / (t.content ?? def.content ?? 1);
    inst.holder.position.set(ent.x, 0, ent.y);
    inst.mesh.scale.set(h, h, 1);
    // Upright, but leaning back to face the camera like an HD-2D sprite:
    // def.lean 0 = standing straight up, 1 = facing the camera square on.
    const pitch = THREE.MathUtils.degToRad(look.pitch);
    inst.mesh.rotation.x = -pitch * (def.lean ?? 0.55);
    inst.uUpright.value.makeScale(h, h, 1).setPosition(ent.x, 0, ent.y);
    {
      const sun = this.current?.sun || { azimuth: -35 };
      const az = THREE.MathUtils.degToRad(sun.azimuth);
      const off = SHADOW_NUDGE.set(Math.sin(az) * 16, -5, -Math.cos(az) * 16)
        .applyAxisAngle(X_AXIS, -inst.mesh.rotation.x).divideScalar(h);
      inst.shadow.position.copy(off);
    }
    // Which way she's facing on the map: (-sin r, cos r); +y = south = towards the camera.
    const r = ent.rotation || 0;
    const fx = -Math.sin(r), fy = Math.cos(r);
    let dir = inst.dir;
    const side = Math.abs(fx), ud = Math.abs(fy);
    if (side > ud * 1.15) dir = fx > 0 ? 'right' : 'left';
    else if (ud > side * 1.15) dir = fy > 0 ? 'front' : 'back';
    // fishing (2027-01-01): he turns side-on toward the water to cast
    const fish = isPlayer ? this._world?.fishing : null;
    if (fish) dir = fish.x < ent.x - 1 ? 'left' : (fish.x > ent.x + 1 ? 'right' : (dir === 'left' ? 'left' : 'right'));
    inst.dir = dir;
    if (inst.lastX !== null && dt > 0) {
      const v = Math.hypot(ent.x - inst.lastX, ent.y - inst.lastY) / dt;
      inst.speed += (v - inst.speed) * Math.min(1, dt * 10);
    }
    inst.lastX = ent.x; inst.lastY = ent.y;
    const moving = !fish && !!ent.moving && inst.speed > 8;
    const d = dir === 'left' ? 'right' : dir;
    const cycle = def.frames[d];
    let cell;
    if (moving) {
      // Walk cycle: step A, standing, step B, standing. Two frames a step,
      // and a step covers `stride` (share of the figure's height) of ground,
      // so the feet keep pace with the ground at any speed (2026-12-29).
      const stride = (def.stride ?? 0.42) * look.height * (def.heightMul ?? 1);
      const fps = THREE.MathUtils.clamp((2 * inst.speed) / stride, 1.5, 10);
      inst.frameT += dt * fps;
      cell = cycle[Math.floor(inst.frameT) % cycle.length];
    } else {
      inst.frameT = 0;
      cell = def.stand ? def.stand[d] : cycle[0];   // standing still: the standing pose
    }
    // walking left: the cells drawn for walking left, if the sheet has them
    // (his gear swaps hands there), still mirrored
    const flip = dir === 'left';
    if (flip && t.leftCells?.length) {
      const k = t.leftCells.indexOf(cell);
      if (k >= 0) cell = t.cols + k;
    }
    this.setSpriteFrame(inst, t, cell, flip);
    this.setAlpha(inst, ent.alpha ?? 1);
    if (inst.glow?.visible) {
      // the inventory's enchantment pulse: 2.8 s a breath
      inst.glowT = (inst.glowT || 0) + dt;
      inst.glow.material.opacity = (0.55 + 0.45 * (0.5 + 0.5 * Math.sin((inst.glowT * 2 * Math.PI) / 2.8))) * inst.alpha;
    }
    if (inst.flame) this.updateFlame(inst, t, cell, flip, h, dt);
    if (isPlayer) this.updateFishing(ent, inst, t, cell, flip, dt, fish);
  }

  // Fishing (2027-01-01): the rod in his main hand, swung back and cast,
  // then held out; the line flies out to the spot and hangs slack, with a
  // bobber and rings spreading on the water. Only while world.fishing is set.
  updateFishing(ent, inst, t, cell, flip, dt, fish) {
    const R = t.rod;
    const fx = this.fishFx;
    if (!fish || !R) {
      if (inst.rod) inst.rod.visible = false;
      if (fx) fx.group.visible = false;
      inst.fishKey = null;
      return;
    }
    if (!inst.rod) {
      const L = R.length / t.cellH, w = L * R.aspect;
      const geo = new THREE.PlaneGeometry(w, L);
      geo.translate(w * (0.5 - R.gripX), L * (R.grip - 0.5), 0);   // the grip at the origin
      const mat = new THREE.MeshBasicMaterial({ map: R.tex, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide });
      inst.rodUp = { value: new THREE.Matrix4() };
      this.uprightDepth(mat, 'uprightDepthRod', inst.rodUp);
      inst.rod = new THREE.Mesh(geo, mat);
      inst.rod.frustumCulled = false;
      inst.rod.matrixAutoUpdate = false;
      inst.rodTip = L * R.grip;
      inst.mesh.add(inst.rod);
      inst.mats.push(mat);
    }
    if (!this.fishFx) this.fishFx = this.makeFishFx();
    const F = this.fishFx;
    const key = fish.x + ',' + fish.y;
    if (inst.fishKey !== key) { inst.fishKey = key; inst.fishT = 0; }
    inst.fishT += dt;
    const tc = inst.fishT;
    // the rod in his main-hand fist
    const at = t.def.hands?.main?.[cell] || [t.cellW / 2, t.cellH * 0.62];
    const bx = (at[0] / t.cellW - 0.5) * t.cellAspect * (flip ? -1 : 1);
    const by = 1 - at[1] / t.cellH - t.foot;
    // degrees from upright, + = forward: back over the shoulder, the cast,
    // then held out, nodding a little
    const ease = (u) => u * u * (3 - 2 * u), out = (u) => 1 - (1 - u) * (1 - u);
    let a;
    if (tc < 0.35) a = 15 - 50 * ease(tc / 0.35);
    else if (tc < 0.6) a = -35 + 113 * out((tc - 0.35) / 0.25);
    else if (tc < 1.2) a = 78 - 23 * ease((tc - 0.6) / 0.6);
    else a = 55 + 2.5 * Math.sin((tc - 1.2) * 1.3);
    const rod = inst.rod;
    rod.visible = true;
    // walking right his right (main) hand is the near one, in front of him;
    // facing left it's the far one, behind
    rod.position.set(bx, by, flip ? -3 : 3);
    rod.rotation.set(0, 0, (flip ? 1 : -1) * THREE.MathUtils.degToRad(a));
    rod.scale.set(flip ? -1 : 1, 1, 1);
    rod.updateMatrix();
    inst.rodUp.value.multiplyMatrices(inst.uUpright.value, rod.matrix);
    // where its tip is now
    inst.holder.updateMatrixWorld(true);
    const tip = rod.localToWorld(F.tip.set(0, inst.rodTip, 0));
    const spot = F.spot.set(fish.x, 0.6, fish.y);
    F.group.visible = true;
    if (F.group.parent !== this.current?.group && this.current) this.current.group.add(F.group);
    // the line: off the tip as the rod comes forward, out to the water in
    // half a second, then hanging slack
    const lt = tc - 0.42;
    F.line.visible = lt > 0;
    const FLY = 0.5;
    const u = THREE.MathUtils.clamp(lt / FLY, 0, 1);
    const end = F.end.copy(tip).lerp(spot, out(u));
    end.y += Math.sin(u * Math.PI) * 70 * (1 - u * 0.3);
    if (u >= 1) end.copy(spot);
    const mid = F.mid.copy(tip).lerp(end, 0.5);
    if (u < 1) mid.y += 18 * (1 - u);
    else mid.y = Math.min(tip.y, end.y) * 0.12 - 4 + Math.sin(tc * 1.6) * 3;   // slack: it sags down toward the water
    const pos = F.line.geometry.attributes.position.array;
    for (let k = 0; k < F.N; k++) {
      const s2 = k / (F.N - 1), i2 = 1 - s2;
      pos[3 * k] = i2 * i2 * tip.x + 2 * i2 * s2 * mid.x + s2 * s2 * end.x;
      pos[3 * k + 1] = i2 * i2 * tip.y + 2 * i2 * s2 * mid.y + s2 * s2 * end.y;
      pos[3 * k + 2] = i2 * i2 * tip.z + 2 * i2 * s2 * mid.z + s2 * s2 * end.z;
    }
    F.line.geometry.attributes.position.needsUpdate = true;
    F.line.material.opacity = 0.85 * (inst.alpha ?? 1);
    // the bobber rides the end of the line, then bobs on the water
    const landed = lt - FLY;
    F.bobber.visible = lt > 0;
    F.bobber.position.copy(end);
    if (landed > 0) F.bobber.position.y = 2 + Math.sin(tc * 3) * 1.2;
    // rings spreading out from it
    for (let k = 0; k < F.rings.length; k++) {
      const ring = F.rings[k];
      ring.visible = landed > 0;
      if (landed <= 0) continue;
      const f = ((landed / 1.7) + k / F.rings.length) % 1;
      const r = 4 + f * 48;
      ring.position.set(spot.x, 0.6, spot.z);
      ring.scale.set(r, r, r);
      ring.material.opacity = (1 - f) * 0.6 * Math.min(1, landed * 2);
    }
  }

  makeFishFx() {
    const group = new THREE.Group();
    const N = 28;
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    const line = new THREE.Line(lg, new THREE.LineBasicMaterial({ color: 0xece6d4, transparent: true, opacity: 0.85 }));
    line.frustumCulled = false;
    group.add(line);
    const bobber = new THREE.Mesh(new THREE.SphereGeometry(3.2, 12, 8), new THREE.MeshBasicMaterial({ color: 0xd8402e }));
    group.add(bobber);
    const rings = [];
    for (let k = 0; k < 3; k++) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 48).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0xd6eaf2, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
      ring.renderOrder = 3;
      group.add(ring); rings.push(ring);
    }
    return { group, line, bobber, rings, N, tip: new THREE.Vector3(), spot: new THREE.Vector3(),
      end: new THREE.Vector3(), mid: new THREE.Vector3() };
  }

  // ---------------------------------------------------------------- layout --

  buildLayout(world) {
    const L = LAYOUTS[world.scene.id];
    const img = world.images[world.scene.background];
    const W = world.scene.width, H = world.scene.height;
    const IW = img.width, IH = img.height;
    const group = new THREE.Group();

    const tex = this.pictureTexture(img);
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
    const open = this.addNeighbourGround(world, group);
    // Beyond the map edge: dark forest floor fading into the haze
    // (2026-12-30, Danny: 25% smaller, 4.5x the map instead of 6x, and darker).
    const skirt = new THREE.Mesh(new THREE.PlaneGeometry(W * 4.5, H * 4.5).rotateX(-Math.PI / 2).translate(W / 2, -2, H / 2),
      new THREE.MeshBasicMaterial({ color: 0x212d19 }));
    group.add(skirt);

    const wood = new THREE.MeshLambertMaterial({ color: 0x765335 });
    const occluders = [];
    const fadeSets = [];   // instanced things (trees, tall crops) that fade one by one
    this.building = { fadeSets };
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();

    // Buildings, the silo and the well: one model each (assets/models/farm/,
    // made from Danny's turnaround sheets by tools/models/farm/build_props.py).
    // Their doors face south unless `rot` turns them.
    for (const p of L.props || []) {
      const src = this.models.get(p.model);
      if (!src) continue;
      const obj = src.clone(true);
      const mats = [];
      obj.traverse((o) => {
        if (!o.isMesh) return;
        const map = o.material.map;
        if (map) map.anisotropy = maxAniso;
        o.material = new THREE.MeshLambertMaterial({ map });
        mats.push(o.material);
        o.castShadow = true; o.receiveShadow = true;
      });
      // sx/sy/sz stretch a model to fit its footprint (the old farm's layout)
      const sc = p.scale ?? 1;
      obj.scale.set(p.sx ?? sc, p.sy ?? sc, p.sz ?? sc);
      obj.rotation.y = THREE.MathUtils.degToRad(p.rot ?? 0);
      obj.position.set(p.x, p.y ?? 0, p.z);
      group.add(obj);
      const box = new THREE.Box3().setFromObject(obj);
      occluders.push({ id: p.id, fadeWith: p.fadeWith, obj, mats, noFade: !!p.noFade, x0: box.min.x, x1: box.max.x, z0: box.min.z, z1: box.max.z, height: box.max.y, fade: 1 });
    }
    // `fadeWith` (2026-12-31): a chimney fades with the house it stands on
    for (const o of occluders) if (o.fadeWith) o.fadeWith = occluders.find((q) => q.id === o.fadeWith) || null;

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
          const s = corner ? 12 : 9, h = corner ? 58 : 50;
          parts.push(new THREE.BoxGeometry(s, h, s).translate(px, h / 2, pz));
        }
        for (const y of [20, 40]) {
          parts.push(new THREE.BoxGeometry(len, 6, 5).rotateY(-ang).translate((ax + bx) / 2, y, (az + bz) / 2));
        }
      };
      for (const f of L.fences || []) {
        const pts = f.rect
          ? [[f.rect[0], f.rect[1]], [f.rect[2], f.rect[1]], [f.rect[2], f.rect[3]], [f.rect[0], f.rect[3]], [f.rect[0], f.rect[1]]]
          : f.line;
        for (let i = 0; i < pts.length - 1; i++) segment(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
      }
      if (parts.length) {
        const fence = new THREE.Mesh(mergeGeometries(parts.map((g) => g.toNonIndexed())), wood);
        fence.castShadow = true; fence.receiveShadow = true;
        group.add(fence);
      }
    }

    // Card fences (Millmere's cemetery): the fence picture standing upright
    // along a line, repeated every `seg` px (2026-12-30).
    for (const f of L.cardFences || []) {
      const tx = this.cardTex.get(f.tex);
      if (!tx) continue;
      const parts = [];
      for (let i = 0; i < f.pts.length - 1; i++) {
        const [ax, az] = f.pts[i], [bx, bz] = f.pts[i + 1];
        const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(len / f.seg)), ang = Math.atan2(bz - az, bx - ax);
        for (let j = 0; j < n; j++) {
          const t0 = (j + 0.5) / n;
          parts.push(new THREE.PlaneGeometry(len / n, f.h).translate(0, f.h / 2, 0).rotateY(-ang)
            .translate(ax + (bx - ax) * t0, 0, az + (bz - az) * t0));
        }
      }
      const mesh = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshLambertMaterial({ map: tx, alphaTest: 0.5, side: THREE.DoubleSide }));
      mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: tx, alphaTest: 0.5 });
      mesh.castShadow = true; mesh.receiveShadow = true;
      group.add(mesh);
    }

    // Crops: flat pictures standing in rows on the painted furrows, leaning
    // back toward the camera like the character sprites (2D on purpose: they
    // match the painted art better than any free vegetable models).
    const crops = [];
    if (L.crops && this.cropTex.has(L.crops.sheet)) {
      const tex = this.cropTex.get(L.crops.sheet);
      const rand = rng(17);
      const byType = new Map();
      for (const f of L.crops.fields) {
        const t = L.crops.types[f.crop];
        const [x0, z0, x1, z1] = f.rect;
        for (let x = f.x0; x < x1 - 15; x += f.period) {
          if (x < x0 + 15) continue;
          for (let z = z0 + t.step * 0.6; z < z1 - 8; z += t.step) {
            if (!byType.has(f.crop)) byType.set(f.crop, []);
            byType.get(f.crop).push([x + (rand() - 0.5) * 10, z + (rand() - 0.5) * 12, 0.85 + rand() * 0.3, rand() < 0.5 ? -1 : 1]);
          }
        }
      }
      for (const [crop, x, z, k] of L.crops.plants || []) {     // k: its own size (else about 1)
        if (!byType.has(crop)) byType.set(crop, []);
        byType.get(crop).push([x, z, (k ?? 1) * (0.9 + rand() * 0.2), rand() < 0.5 ? -1 : 1]);
      }
      for (const [name, list] of byType) {
        const t = L.crops.types[name];
        const [u0, v0, u1, v1] = t.uv;                 // image fractions, v down
        const geo = new THREE.PlaneGeometry(t.h * t.aspect, t.h).translate(0, t.h / 2, 0);
        const uv = geo.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), (1 - v1) + uv.getY(i) * (v1 - v0));
        const mat = new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, color: 0xe8e8e8 });
        const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: tex, alphaTest: 0.5 });
        const mats = list.map(([x, z, k, flip]) => new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion(), new THREE.Vector3(k * flip, k, k)));
        if (t.h >= 85) {
          // tall crops (corn, peas, tomatoes) can hide the player: they fade like the trees
          const items = list.map(([x, z, k], i) => {
            const hw = t.h * t.aspect * k * 0.4;
            return { i, fade: 1, x0: x - hw, x1: x + hw, z0: z - 8, z1: z + 8, y0: t.h * k * 0.2, height: t.h * k, front: z + 6 };
          });
          const set = this.fadeSet(group, [{ geo, mat, depth, leaves: true }], mats, items);
          crops.push({ geos: set.meshes.flatMap((m) => [m.solid.geometry, m.ghost.geometry]), lean: 0 });
        } else {
          const mesh = new THREE.InstancedMesh(geo, mat, list.length);
          mats.forEach((m, i) => mesh.setMatrixAt(i, m));
          mesh.castShadow = true;
          mesh.customDepthMaterial = depth;
          mesh.frustumCulled = false;
          group.add(mesh);
          crops.push({ geos: [geo], lean: 0 });
        }
      }
    }

    // Trees: models made with EZ-Tree (MIT, Daniel Greenheck), wearing bark
    // and leaf clusters cut from Danny's tree sheets
    // (tools/models/farm/gen_trees.mjs). [x, y, variant, scale, turn°]
    // Bushes (2026-12-31, D2's rows of bushes) are the same kind of model
    // (EZ-Tree bush presets) and are drawn the same way.
    for (const [file, list0] of [[L.treeModels, L.trees], [L.bushModels, L.bushes]]) {
    const treeSet = file && this.treeSets.get(file);
    if (treeSet && list0?.length) {
      const byVar = new Map();
      for (const t of list0) { if (!byVar.has(t[2])) byVar.set(t[2], []); byVar.get(t[2]).push(t); }
      for (const [v, list] of byVar) {
        const parts = treeSet[v % treeSet.length];
        // the variant's size (all its parts), for telling when a tree hides the player
        const vb = new THREE.Box3();
        for (const part of parts) { part.geo.computeBoundingBox(); vb.union(part.geo.boundingBox); }
        const ps = parts.map((part) => {
          if (part.map) part.map.anisotropy = maxAniso;
          // Leaf cards face the camera and are unlit (the canopy art is
          // already painted with light), like the crops and the characters.
          const mat = part.leaves
            ? new THREE.MeshBasicMaterial({ map: part.map, alphaTest: 0.5, side: THREE.DoubleSide, color: 0xdedede })
            : new THREE.MeshLambertMaterial({ map: part.map });
          const depth = part.leaves ? new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: part.map, alphaTest: 0.5 }) : null;
          return { geo: part.geo, mat, depth, leaves: part.leaves };
        });
        // no turning (the cards must keep facing the camera): odd `turn`s mirror the tree instead
        const mats = list.map(([x, z, , k, r]) => new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion(), new THREE.Vector3(r % 2 ? -k : k, k, k)));
        const trees = list.map(([x, z, , k], i) => ({
          i, fade: 1,
          // a box round the crown (a little inside its outline) and the trunk
          x0: x + vb.min.x * k * 0.85, x1: x + vb.max.x * k * 0.85,
          z0: z + vb.min.z * k * 0.85, z1: z + vb.max.z * k * 0.85,
          y0: vb.max.y * k * 0.18, height: vb.max.y * k * 0.92, front: z + Math.max(25, vb.max.z * k * 0.3),
        }));
        this.fadeSet(group, ps, mats, trees);
      }
    }
    }

    const smoke = this.buildSmoke(group, (L.props || []).filter((p) => p.smoke));
    const layout = { group, occluders, fadeSets, crops, smoke, open, W, H, sun: L.sun || { azimuth: -35, elevation: 42 }, sky: L.sky };
    this.layouts.set(world.scene.id, layout);
    return layout;
  }

  // A map picture as a texture, made once per picture (an area's own ground
  // and its neighbours' share them).
  pictureTexture(img) {
    this.texCache ??= new Map();
    let t = this.texCache.get(img);
    if (!t) {
      t = new THREE.Texture(img);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.needsUpdate = true;
      this.texCache.set(img, t);
    }
    return t;
  }

  // The areas next door (2026-12-31, Danny): beyond each road out, the
  // neighbour's ground lies against this one's edge, so walking to the edge
  // doesn't look like walking off into nowhere. Its picture is its 3D terrain
  // if it has one (its scene's background), else its 2D painting. It is
  // placed so the two ends of the road meet (the exit bands' middles line
  // up), at the size that makes the two bands the same width. Ground only:
  // the neighbour's buildings and trees aren't drawn. main.js sets
  // this.scenes (= SCENES).
  addNeighbourGround(world, group) {
    const me = world.scene, W = me.width, H = me.height;
    const open = {};   // the sides with a neighbour, where the camera may look past the edge
    let i = 0;
    for (const e of me.exits || []) {
      const nb = this.scenes?.[e.to];
      const back = nb?.exits?.find((q) => q.to === me.id);
      const img = nb && world.images[nb.background];
      if (!back || !img) continue;
      const side = e.edge === 'left' || e.edge === 'right';
      const [a0, a1] = side ? [e.yMin, e.yMax] : [e.xMin, e.xMax];
      const [b0, b1] = side ? [back.yMin, back.yMax] : [back.xMin, back.xMax];
      // Two 3D terrains painted to meet (no toBand between them, see
      // scale3d.js seamless): same size, no offset, so the roads join exactly.
      // Otherwise (a 2D painting next door): line up the exit bands' middles
      // at the size that makes the two bands the same width.
      const exact = me.terrain3d && nb.terrain3d && !e.toBand;
      const s = exact ? 1 : THREE.MathUtils.clamp((a1 - a0) / (b1 - b0), 0.6, 1.7);
      const off = exact ? 0 : (a0 + a1) / 2 - ((b0 + b1) / 2) * s;   // where the neighbour's 0 falls on this side's axis
      const nw = nb.width * s, nh = nb.height * s;
      let x0, z0;
      if (e.edge === 'left') { x0 = -nw; z0 = off; }
      else if (e.edge === 'right') { x0 = W; z0 = off; }
      else if (e.edge === 'top') { x0 = off; z0 = -nh; }
      else { x0 = off; z0 = H; }
      const geo = new THREE.PlaneGeometry(nw, nh).rotateX(-Math.PI / 2).translate(x0 + nw / 2, -0.5 - 0.3 * i++, z0 + nh / 2);
      const p = geo.attributes.position, uv = geo.attributes.uv;
      for (let k = 0; k < p.count; k++) uv.setXY(k, (p.getX(k) - x0) / nw, 1 - (p.getZ(k) - z0) / nh);
      group.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: this.pictureTexture(img) })));
      open[e.edge] = true;
    }
    return open;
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
    for (const m of inst.mats) {
      const tr = inst.sprite || a < 1;
      if (m.transparent !== tr) { m.transparent = tr; m.needsUpdate = true; }
      m.opacity = a; m.depthWrite = a >= 1;
    }
  }

  updateCharacters(world, dt, group) {
    const look = this.look;
    const seen = new Set();
    const ents = [[world.player, true]];
    for (const npc of world.npcs) ents.push([npc, false]);
    for (const [ent, isPlayer] of ents) {
      if (!isPlayer && (ent.atHome || ent.defeated || ent.hidden)) continue;
      // people with no sprite sheet yet walk as a layout's stand-in (Millmere, 2026-12-30)
      const id = isPlayer ? 'player' : this.templates.has(ent.id) ? ent.id : LAYOUTS[world.scene.id]?.standIns?.[ent.id];
      if (!id || !this.templates.has(id)) continue;
      let inst = this.instances.get(ent);
      const t = this.templates.get(id);
      if (!inst) { inst = t.sprite ? this.makeSpriteInstance(id) : this.makeInstance(id); this.instances.set(ent, inst); }
      if (inst.holder.parent !== group) group.add(inst.holder);
      seen.add(ent);
      if (t.sprite) { this.updateSprite(ent, inst, t, dt, isPlayer); continue; }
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
    this._world = world;
    const show = has3d && !world.interior;
    let note = '';
    if (this.ready && active) {
      if (!this.enabled) note = '3D off (F4 to turn on)';
      else if (!LAYOUTS[world.scene.id]) note = '3D preview: only the farm and Millmere are built in 3D so far. This area is 2D.';
      else if (world.interior) note = '';
      else note = '3D preview (F4 = 2D, F2 = camera)';
    }
    if (note !== this._note) {
      this._note = note;
      this.badge.textContent = note;
      this.badge.style.display = note ? 'block' : 'none';
    }
    this.canvas.style.visibility = show ? 'visible' : 'hidden';
    // The screen-edge vignette (2027-01-01): drawn by the 3D renderer itself
    // while the 3D view shows, so it can't be lost to the browser's blending
    // over a WebGL canvas; the page's own #vignette comes back whenever the 3D
    // view isn't what's on screen (2D areas, homes, a fight's backdrop).
    const backdrop = !!this.backdropEl?.classList.contains('active');
    if (this.vigEl) this.vigEl.style.visibility = show && !backdrop && this.vig ? 'hidden' : '';
    if (!show) return;

    const layout = this.layouts.get(world.scene.id) || this.buildLayout(world);
    if (this.current !== layout) {
      if (this.current) this.scene.remove(this.current.group);
      this.scene.add(layout.group);
      this.current = layout;
      this.target = null;
      this.setSky(layout.sky);
    }
    this.updateCrops(layout);
    this.updateSmoke(layout, dt);
    this.updateCharacters(world, dt, layout.group);
    this.updateCamera(world, dt);
    this.updateOccluders(world, dt);
    this.updateLights();
    this.renderer.render(this.scene, this.camera);
    this.drawVignette();
  }

  // The page's vignette picture laid over the whole view, multiplied in the
  // same way (at the same 70%): fixed to the screen like the rest of the UI.
  makeVignette() {
    this.vigEl = document.getElementById('vignette');
    this.backdropEl = document.getElementById('scene-backdrop');
    if (!this.vigEl) return;
    new THREE.TextureLoader().loadAsync(this.vigEl.getAttribute('src')).then((tex) => {
      // raw picture values, like the page's CSS multiply (no colour conversion)
      tex.colorSpace = THREE.NoColorSpace;
      const strength = parseFloat(getComputedStyle(this.vigEl).opacity) || 0.7;
      const mat = new THREE.ShaderMaterial({
        uniforms: { map: { value: tex }, strength: { value: strength } },
        vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
        // (the page's picture overshoots the stage by 4px each side, style.css)
        fragmentShader: 'uniform sampler2D map; uniform float strength; varying vec2 vUv;\n'
          + 'void main() { vec2 uv = (vUv * vec2(1920.0, 1080.0) + 4.0) / vec2(1928.0, 1088.0);\n'
          + '  gl_FragColor = vec4(mix(vec3(1.0), texture2D(map, uv).rgb, strength), 1.0); }',
        depthTest: false, depthWrite: false,
        blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
        blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor,
      });
      const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
      quad.frustumCulled = false;
      const scene = new THREE.Scene();
      scene.add(quad);
      this.vig = { scene, cam: new THREE.Camera() };
    }).catch(() => console.warn('[3d] no vignette picture; the page keeps its own'));
  }

  drawVignette() {
    if (!this.vig) return;
    const r = this.renderer, auto = r.autoClear;
    r.autoClear = false;
    r.render(this.vig.scene, this.vig.cam);
    r.autoClear = auto;
  }

  // Chimney smoke (2026-12-31): soft grey puffs rising from the top of every
  // prop with `smoke: true` (a chimney), drifting with the wind, growing and
  // thinning out. One Points object for the whole map; each puff loops.
  buildSmoke(group, chimneys) {
    if (!chimneys.length) return null;
    const PER = 16, LIFE = 7;
    const n = chimneys.length * PER;
    const pos = new Float32Array(n * 3), size = new Float32Array(n), alpha = new Float32Array(n);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
    // a soft round puff
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'), rg = g.createRadialGradient(32, 32, 2, 32, 32, 31);
    rg.addColorStop(0, 'rgba(255,255,255,1)'); rg.addColorStop(0.5, 'rgba(255,255,255,0.55)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = rg; g.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: tex }, scale: { value: 1 }, color: { value: new THREE.Color(0xd8d4cf) } },
      vertexShader: `attribute float aSize; attribute float aAlpha; varying float vA; uniform float scale;
        void main() { vA = aAlpha; vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * scale / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D map; uniform vec3 color; varying float vA;
        void main() { float a = texture2D(map, gl_PointCoord).a * vA; if (a < 0.01) discard; gl_FragColor = vec4(color, a); }`,
      transparent: true, depthWrite: false,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false; pts.renderOrder = 5;
    group.add(pts);
    const src = chimneys.map((p, j) => ({ x: p.x, y: (p.y ?? 0) + (p.sy ?? 0) + 4, z: p.z, seed: (j * 0.37) % 1 }));
    return { pts, src, PER, LIFE, t: 0 };
  }

  updateSmoke(layout, dt) {
    const S = layout.smoke;
    if (!S) return;
    S.t += dt;
    // point size in px = world size * (drawing-buffer height / 2) / tan(fov / 2) / distance
    S.pts.material.uniforms.scale.value = this.renderer.getDrawingBufferSize(SMOKE_V2).y / 2 / Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
    const pos = S.pts.geometry.attributes.position.array, size = S.pts.geometry.attributes.aSize.array, alpha = S.pts.geometry.attributes.aAlpha.array;
    let i = 0;
    for (const c of S.src) {
      for (let k = 0; k < S.PER; k++, i++) {
        const u = ((S.t / S.LIFE + k / S.PER + c.seed) % 1);
        const wob = Math.sin((u * 3 + k * 1.7 + c.seed * 9) * 2.1) * 10 * u;
        pos[3 * i] = c.x + u * 70 + wob;          // the wind takes it east (and a little south)
        pos[3 * i + 1] = c.y + u * 260;
        pos[3 * i + 2] = c.z + u * 25 + wob * 0.5;
        size[i] = 30 + u * 140;
        alpha[i] = 0.75 * Math.min(1, u * 5) * (1 - u) * (1 - u);
      }
    }
    S.pts.geometry.attributes.position.needsUpdate = true;
    S.pts.geometry.attributes.aSize.needsUpdate = true;
    S.pts.geometry.attributes.aAlpha.needsUpdate = true;
  }

  // Instanced things that fade one by one when they hide the player (trees,
  // tall crops). Each part is drawn twice: a solid mesh, and a "ghost" mesh
  // (transparent, per-instance opacity) that takes an item while it fades.
  // Shadows stay the same either way. Added to this.building's fadeSets.
  fadeSet(group, parts, mats, items) {
    const meshes = [];
    for (const part of parts) {
      const solid = new THREE.InstancedMesh(part.geo, part.mat, mats.length);
      const ghostMat = part.mat.clone();
      ghostMat.transparent = true; ghostMat.depthWrite = false;
      fadeByInstance(ghostMat);
      const ghostGeo = part.geo.clone();
      ghostGeo.setAttribute('aFade', new THREE.InstancedBufferAttribute(new Float32Array(mats.length).fill(1), 1));
      const ghost = new THREE.InstancedMesh(ghostGeo, ghostMat, mats.length);
      ghost.count = 0;
      // A tree is ~200 overlapping leaf cards: faded one by one they'd pile
      // up into a solid smear. So the ghost first writes only its depth
      // (front-most cards), then draws its colour where that depth matches.
      const preMat = new THREE.MeshBasicMaterial({ map: part.mat.map, alphaTest: part.leaves ? 0.5 : 0, side: part.mat.side, colorWrite: false, transparent: true, depthWrite: true });
      const pre = new THREE.InstancedMesh(ghostGeo, preMat, mats.length);
      pre.instanceMatrix = ghost.instanceMatrix;
      pre.count = 0;
      pre.renderOrder = 1; ghost.renderOrder = 2;
      for (const mesh of [solid, ghost]) {
        mesh.castShadow = true;
        mesh.receiveShadow = !part.leaves;
        if (part.depth) mesh.customDepthMaterial = part.depth;
      }
      for (const mesh of [solid, ghost, pre]) { mesh.frustumCulled = false; group.add(mesh); }
      mats.forEach((m, i) => solid.setMatrixAt(i, m));
      meshes.push({ solid, ghost, pre });
    }
    const set = { meshes, mats, trees: items };
    this.building.fadeSets.push(set);
    return set;
  }

  // Crops lean back toward the camera by the same share of the camera angle
  // as the character sprites; redone only when the angle changes (F2 panel).
  updateCrops(layout) {
    const want = -THREE.MathUtils.degToRad(this.look.pitch) * 0.45;
    for (const c of layout.crops) {
      if (Math.abs(c.lean - want) < 1e-4) continue;
      for (const g of c.geos) g.rotateX(want - c.lean);
      c.lean = want;
    }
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
    // At a low camera angle the view reaches the horizon, so the top margin
    // is capped (the haze and the trees hide the map's far edge anyway).
    const top = Math.min(far * 0.75, D * 0.5);
    // (a side with a neighbouring area's ground beyond it isn't held back:
    // the camera follows the player right up to the edge, 2026-12-31)
    const o = lay.open || {};
    const want = new THREE.Vector3(
      THREE.MathUtils.clamp(p.x, o.left ? -Infinity : Math.min(side, lay.W / 2), o.right ? Infinity : Math.max(lay.W - side, lay.W / 2)),
      0,
      THREE.MathUtils.clamp(p.y, o.top ? -Infinity : Math.min(top, lay.H / 2), o.bottom ? Infinity : Math.max(lay.H - near * 0.9, lay.H / 2)),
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

  // Anything standing between the camera and the player fades out while it
  // actually hides them (2026-12-29, Danny). Buildings and the silo: tested by
  // rays from the camera; trees and tall crops: the player is behind one and
  // their body falls inside its outline on screen. The well never fades.
  updateOccluders(world, dt) {
    const p = world.player;
    const v = new THREE.Vector3();
    const body = [0.15, 0.5, 0.85].map((k) => v.set(p.x, this.look.height * k, p.y).project(this.camera).clone());
    const camZ = this.camera.position.z;
    const hides = (o, front, y0 = 0, near = body) => {
      if (p.y >= front) return false;
      if (o.z1 > camZ - 40) return false;          // reaches behind the camera: its outline can't be projected
      let x0 = Infinity, x1 = -Infinity, ya = Infinity, yb = -Infinity;
      for (const x of [o.x0, o.x1]) for (const z of [o.z0, o.z1]) for (const h of [y0, o.height]) {
        v.set(x, h, z).project(this.camera);
        x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); ya = Math.min(ya, v.y); yb = Math.max(yb, v.y);
      }
      return near.some((b) => b.x > x0 && b.x < x1 && b.y > ya && b.y < yb);
    };
    const step = Math.min(1, dt * 8);
    // Buildings and the silo: fade only when they really hide the player,
    // i.e. the lines of sight from the camera to their head and chest both
    // run into the building (approaching from the front never does).
    const eye = this.camera.position;
    const aims = [0.55, 0.85].map((k) => new THREE.Vector3(p.x, this.look.height * k, p.y));
    for (const o of this.current.occluders) {
      let hidden = false;
      if (!o.noFade && !o.fadeWith && Math.abs((o.x0 + o.x1) / 2 - p.x) < 900 && p.y < o.z1 && o.z0 < eye.z) {
        hidden = aims.every((a) => {
          const dir = RAY_DIR.subVectors(a, eye); const dist = dir.length();
          RAYCAST.set(eye, dir.divideScalar(dist)); RAYCAST.far = dist - 4;
          return RAYCAST.intersectObject(o.obj, true).length > 0;
        });
      }
      const want = hidden ? FADED : 1;
      if (o.fadeWith) o.fade = o.fadeWith.fade;
      else o.fade += (want - o.fade) * step;
      const faded = o.fade < 0.995;
      for (const m of o.mats) {
        // switching to/from transparent needs a recompile (three.js forces
        // opaque materials' alpha to 1), so only touch it when it changes
        if (m.transparent !== faded) { m.transparent = faded; m.depthWrite = !faded; m.needsUpdate = true; }
        m.opacity = o.fade;
      }
    }
    // Trees and tall crops: a fading one moves from its solid mesh to the "ghost" one.
    // (a little room either side of the figure, so a crown that only just
    // covers them still fades)
    const tight = [];
    for (const b of body) for (const dx of [-0.05, 0, 0.05]) tight.push(new THREE.Vector3(b.x + dx, b.y, b.z));
    for (const g of this.current.fadeSets || []) {
      let changed = false;
      for (const t of g.trees) {
        if (Math.abs(t.x0 + t.x1 - 2 * p.x) > 900 || t.front < p.y - 5) { if (t.fade === 1) continue; }
        const want = hides(t, t.front, t.y0, tight) ? FADED_TREE : 1;
        const was = t.fade < 0.995;
        t.fade += (want - t.fade) * step;
        if (t.fade > 0.995) t.fade = 1;
        if (was !== (t.fade < 0.995)) changed = true;
      }
      const ghosted = g.trees.filter((t) => t.fade < 1);
      if (changed || ghosted.length) {
        for (const { solid, ghost, pre } of g.meshes) {
          const fadeAttr = ghost.geometry.getAttribute('aFade');
          ghosted.forEach((t, j) => { ghost.setMatrixAt(j, g.mats[t.i]); fadeAttr.setX(j, t.fade); });
          ghost.count = pre.count = ghosted.length;
          ghost.instanceMatrix.needsUpdate = true; fadeAttr.needsUpdate = true;
          if (changed) {
            for (const t of g.trees) solid.setMatrixAt(t.i, t.fade < 1 ? HIDDEN : g.mats[t.i]);
            solid.instanceMatrix.needsUpdate = true;
          }
        }
      }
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
