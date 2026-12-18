// 3D character layer (prototype, 2026-12-18).
//
// Draws real 3D models for the player and NPCs over the painted 2D map.
// Everything else — background, collision, effects, labels, UI — stays as it
// is. Loaded only with ?3d in the URL (main.js imports it dynamically, so the
// normal game never downloads three.js).
//
// HOW IT FITS THE PAINTED MAP: the maps are painted looking straight down, so
// the camera can't really tilt without the painting looking wrong. Instead the
// camera uses an OBLIQUE projection: the ground (y = 0) maps to the screen
// exactly as the 2D canvas draws it (1 world px = 1 screen px), and height
// (y) is pushed straight UP the screen by `tilt` px per px. So the floor stays
// the untouched painting while characters stand up and show their fronts,
// like classic top-down RPGs draw people. The models are seen from
// atan(1/tilt) above the ground (tilt 1.25 = 39°). Only the models get the
// lower angle: the painted map can't show the sides of its buildings.
//
// World axes here: x = map x (east), z = map y (south), y = height. One unit
// = one map pixel. A model is scaled so it stands `look.height` px tall.
//
// Sprites: world.js skips drawing the 2D icon for anything in world.modelled,
// which this file fills each frame with the entities whose model is loaded.
// Anything without a model (Tuckwell, Brenna, chests...) keeps its sprite.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const VIEW_W = 1920;
const VIEW_H = 1080;
const LOOK_KEY = 'celadune_3d_look';
// Bump when DEFAULT_LOOK changes enough that old saved slider settings
// should be dropped (v2, 2026-12-18: lower camera).
const LOOK_VERSION = 2;

// Tunable with the F2 panel. Danny approves numbers, then they become these.
export const DEFAULT_LOOK = {
  height: 60,        // standing height of a person on screen at tilt 1 (px)
  tilt: 1.25,        // how far height rises up the screen per px; the camera's
                     // angle above the ground is atan(1/tilt): 0.75 = 53°,
                     // 1 = 45°, 1.25 = 39° (Danny: lower the camera, 2026-12-18)
  sunAzimuth: 35,    // where the sun is, degrees clockwise from north. The painted
                     // D3 shadows fall to the south-west, so the sun is north-east.
  sunElevation: 48,  // degrees above the horizon
  shadow: 0.6,       // ground shadow darkness
  sun: 2.2,          // key light strength
  fill: 1.1,         // light on the side facing the camera
  ambient: 1.3,      // sky/ground light
};

const SLIDERS = [
  ['height', 'Character height', 30, 120, 1],
  ['tilt', 'Camera lowness', 0.3, 2, 0.01],
  ['sunAzimuth', 'Sun direction', 0, 359, 1],
  ['sunElevation', 'Sun height', 15, 85, 1],
  ['shadow', 'Shadow darkness', 0, 1, 0.01],
  ['sun', 'Sun strength', 0, 5, 0.05],
  ['fill', 'Front fill light', 0, 4, 0.05],
  ['ambient', 'Ambient light', 0, 4, 0.05],
];

function loadLook() {
  try {
    const saved = JSON.parse(localStorage.getItem(LOOK_KEY) || '{}');
    return saved.v === LOOK_VERSION ? { ...DEFAULT_LOOK, ...saved } : { ...DEFAULT_LOOK };
  }
  catch { return { ...DEFAULT_LOOK }; }
}

export class Render3D {
  constructor(stage, before) {
    this.look = loadLook();
    this.enabled = true;
    this.manifest = {};
    this.templates = new Map();   // id -> { scene, clips, height }
    this.instances = new Map();   // entity object (npc / player) -> instance
    this.ready = false;

    const canvas = document.createElement('canvas');
    canvas.id = 'game3d';
    canvas.width = VIEW_W;
    canvas.height = VIEW_H;
    canvas.style.cssText = 'position:absolute;inset:0;width:1920px;height:1080px;pointer-events:none;';
    stage.insertBefore(canvas, before || null);
    this.canvas = canvas;

    const r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: true });
    r.setPixelRatio(1);
    r.setSize(VIEW_W, VIEW_H, false);
    r.setClearColor(0x000000, 0);
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    this.renderer = r;

    this.scene = new THREE.Scene();
    this.camera = new THREE.Camera();
    this.camera.matrixAutoUpdate = false;

    this.hemi = new THREE.HemisphereLight(0xfff1d6, 0x6e5a3e, 1);
    this.sun = new THREE.DirectionalLight(0xfff0d0, 2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -1300; sc.right = 1300; sc.top = 1300; sc.bottom = -1300; sc.near = 10; sc.far = 6000;
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.6;
    this.sun.shadow.radius = 4;
    this.fill = new THREE.DirectionalLight(0xffe8cc, 1);
    this.scene.add(this.hemi, this.sun, this.sun.target, this.fill, this.fill.target);

    // Invisible ground that only shows the characters' shadows, laid over the
    // painting (the 2D canvas underneath shows through everywhere else).
    this.catcherMat = new THREE.ShadowMaterial({ color: 0x1c1208, opacity: 0.4, depthWrite: false });
    this.catcher = new THREE.Mesh(new THREE.PlaneGeometry(4200, 4200).rotateX(-Math.PI / 2), this.catcherMat);
    this.catcher.receiveShadow = true;
    this.catcher.frustumCulled = false;
    this.catcher.renderOrder = -1;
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
    this.manifest = await res.json();
    await Promise.all(Object.entries(this.manifest).map(([id, def]) => this.loadTemplate(id, def)));
    this.ready = true;
  }

  async loadTemplate(id, def) {
    try {
      const gltf = await this.loader.loadAsync(def.src + (def.processed ? `?v=${def.processed}` : ''));
      const root = gltf.scene;
      root.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = true;
          o.receiveShadow = false;
          o.frustumCulled = false;
        }
      });
      const box = new THREE.Box3().setFromObject(root, true);
      const height = Math.max(0.001, box.max.y - box.min.y);
      this.templates.set(id, { root, clips: gltf.animations, height, minY: box.min.y, def });
    } catch (err) {
      console.warn(`[3d] could not load model "${id}":`, err);
    }
  }

  // Model id for an entity: the player is "player", an NPC uses its id.
  modelIdFor(ent, isPlayer) {
    const id = isPlayer ? 'player' : ent.id;
    return this.templates.has(id) ? id : null;
  }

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
      m.transparent = a < 1;
      m.opacity = a;
      m.depthWrite = a >= 1;
    }
  }

  // Called every frame BEFORE world.render(), so world.modelled is current
  // when the 2D canvas decides which sprites to skip.
  frame(world, dt, active) {
    const show = this.ready && this.enabled && active && !world.interior;
    this.canvas.style.visibility = show ? 'visible' : 'hidden';
    if (!world.modelled) world.modelled = new Set();
    if (!world.modelLift) world.modelLift = new Map();
    world.modelled.clear();
    world.modelLift.clear();
    if (!show) return;

    const look = this.look;
    const seen = new Set();
    const ents = [[world.player, true]];
    for (const npc of world.npcs) ents.push([npc, false]);

    for (const [ent, isPlayer] of ents) {
      if (!isPlayer && (ent.atHome || ent.defeated || ent.hidden)) continue;
      const id = this.modelIdFor(ent, isPlayer);
      if (!id) continue;
      let inst = this.instances.get(ent);
      if (!inst) {
        inst = this.makeInstance(id);
        this.instances.set(ent, inst);
      }
      if (!inst.holder.parent) this.scene.add(inst.holder);
      seen.add(ent);
      world.modelled.add(isPlayer ? 'player' : ent);

      const t = this.templates.get(id);
      const def = t.def;
      const scale = (look.height * (def.heightMul ?? 1)) / t.height;
      inst.holder.position.set(ent.x, 0, ent.y);
      inst.root.scale.setScalar(scale);
      inst.root.position.y = -t.minY * scale;
      if (!isPlayer) world.modelLift.set(ent, look.height * (def.heightMul ?? 1) * look.tilt);

      // Facing: the sprites' rotation puts the icon's bottom (its front) along
      // (-sin r, cos r) on the map, so the model (which faces +z) turns by -r.
      const target = -(ent.rotation || 0) + ((def.yaw || 0) * Math.PI) / 180;
      if (inst.yaw === null) inst.yaw = target;
      let d = target - inst.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      inst.yaw += d * Math.min(1, dt * 14);
      inst.holder.rotation.y = inst.yaw;

      // Walk vs idle, and walk playback matched to how fast it is moving.
      if (inst.lastX !== null && dt > 0) {
        const v = Math.hypot(ent.x - inst.lastX, ent.y - inst.lastY) / dt;
        inst.speed += (v - inst.speed) * Math.min(1, dt * 10);
      }
      inst.lastX = ent.x; inst.lastY = ent.y;
      const moving = !!ent.moving && inst.speed > 8;
      this.play(inst, moving ? 'walk' : 'idle');
      const walk = inst.actions.walk;
      if (walk) {
        const ref = (def.walkSpeed || 110) * (look.height / 64) * (def.heightMul ?? 1);
        walk.timeScale = moving ? THREE.MathUtils.clamp(inst.speed / ref, 0.6, 2.2) : 1;
      }
      this.setAlpha(inst, ent.alpha ?? 1);
      inst.mixer.update(dt);
    }
    for (const [ent, inst] of this.instances) {
      if (!seen.has(ent) && inst.holder.parent) this.scene.remove(inst.holder);
    }

    this.updateCamera(world);
    this.updateLights(world);
    this.renderer.render(this.scene, this.camera);
  }

  updateCamera(world) {
    const k = Math.max(0.001, this.look.tilt);
    const cx = world.cameraX, cy = world.cameraY;
    const W = VIEW_W, H = VIEW_H;
    const target = new THREE.Vector3(cx + W / 2, 0, cy + H / 2);
    // A real view matrix looking down the projection direction (0, 1, k), so
    // the lighting shaders see a sensible camera; the oblique part goes into
    // the projection matrix: P = M · V⁻¹, which makes P · V = M exactly.
    const dir = new THREE.Vector3(0, 1, k).normalize();
    const cam = this.camera;
    cam.position.copy(target).addScaledVector(dir, 3000);
    cam.up.set(0, 1, 0);
    cam.lookAt(target);
    cam.updateMatrix();
    cam.matrixWorld.copy(cam.matrix);
    cam.matrixWorldInverse.copy(cam.matrixWorld).invert();

    const dmin = k * (cy - 700) - 100;
    const dmax = k * (cy + H + 700) + 800;
    const R = dmax - dmin;
    const M = new THREE.Matrix4().set(
      2 / W, 0, 0, -1 - (2 * cx) / W,
      0, (2 * k) / H, -2 / H, 1 + (2 * cy) / H,
      0, -2 / R, (-2 * k) / R, 1 + (2 * dmin) / R,
      0, 0, 0, 1,
    );
    cam.projectionMatrix.multiplyMatrices(M, cam.matrixWorld);
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  }

  updateLights(world) {
    const L = this.look;
    const cx = world.cameraX + VIEW_W / 2, cz = world.cameraY + VIEW_H / 2;
    const az = THREE.MathUtils.degToRad(L.sunAzimuth);
    const el = THREE.MathUtils.degToRad(L.sunElevation);
    const toSun = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
    this.sun.target.position.set(cx, 0, cz);
    this.sun.position.set(cx, 0, cz).addScaledVector(toSun, 3000);
    this.sun.intensity = L.sun;
    // Fill comes from the camera's side (south, above) so faces aren't black
    // when the sun is behind them.
    this.fill.target.position.set(cx, 0, cz);
    this.fill.position.set(cx - 400, 1200, cz + 1400);
    this.fill.intensity = L.fill;
    this.hemi.intensity = L.ambient;
    this.catcherMat.opacity = L.shadow;
    this.catcher.position.set(cx, 0, cz);
  }

  // ---- F2 tuning panel ----
  togglePanel() {
    if (this.panel) { this.panel.remove(); this.panel = null; return; }
    const p = document.createElement('div');
    p.style.cssText = 'position:fixed;left:12px;top:12px;z-index:9999;background:rgba(20,14,8,0.92);border:1px solid #c9a45c;color:#f3e6c8;font:13px Lato,sans-serif;padding:12px 14px;width:300px;border-radius:4px;';
    const title = document.createElement('div');
    title.textContent = '3D look (F2 to close, F4 toggles 3D/2D)';
    title.style.cssText = 'font-weight:600;margin-bottom:8px;color:#f3d19b;';
    p.appendChild(title);
    const out = document.createElement('pre');
    out.style.cssText = 'white-space:pre-wrap;font:11px monospace;margin:8px 0 0;color:#cdbb98;';
    const refresh = () => {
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
      inp.addEventListener('input', () => { this.look[key] = +inp.value; val.textContent = inp.value; refresh(); });
      inp.addEventListener('keydown', (e) => e.stopPropagation());
      row.append(name, inp);
      p.appendChild(row);
    }
    const reset = document.createElement('button');
    reset.textContent = 'Reset to defaults';
    reset.style.cssText = 'margin-top:6px;';
    reset.addEventListener('click', () => { this.look = { ...DEFAULT_LOOK }; refresh(); this.togglePanel(); this.togglePanel(); });
    p.append(reset, out);
    refresh();
    document.body.appendChild(p);
    this.panel = p;
  }
}
