// Builds assets/models/farm/trees.glb (2026-12-28): six tree models made with
// EZ-Tree (https://github.com/dgreenheck/ez-tree, MIT, Daniel Greenheck),
// wearing bark and leaf clusters cut from Danny's D3_Tree_Trunks.png and
// D3_Tree_Canopies.png. Each leaf card shows a whole canopy cluster; cards
// low on the tree are dropped so the trunks show.
//
// Run in a folder holding a copy of ez-tree's src/lib (imports given .js
// extensions, presets/index.js JSON imports given `with { type: 'json' }`,
// textures.js replaced by stubs) and three@0.169 from npm:
//   node gen_trees.mjs <out.glb>
// T below = the folder with bark_oak.jpg, bark_birch.jpg and canopy_q.png
// (crops of Danny's sheets; see CLAUDE.md, "Mirelle's farm redone in 3D").
import { Tree } from './lib/tree.js';
import * as THREE from 'three';
import fs from 'fs';
const OUT = process.argv[2];
const T = new URL('./tex/', import.meta.url).pathname;
// leaf atlas 4x3 tiles; colour groups
const GROUPS = { green: [0, 3, 4, 7, 9, 11], yellow: [1, 6, 8], blue: [2, 5, 10] };
const VARIANTS = [
  { preset: 'Oak Medium', seed: 101, bark: 0, leaves: 'green', count: 1, size: 22, scale: 6.2, low: 0.36 },
  { preset: 'Oak Large',  seed: 202, bark: 0, leaves: 'green', count: 1, size: 26, scale: 4.6, low: 0.36 },
  { preset: 'Ash Medium', seed: 303, bark: 0, leaves: 'yellow', count: 1, size: 21, scale: 6.0, low: 0.38 },
  { preset: 'Aspen Medium', seed: 404, bark: 1, leaves: 'blue', count: 1, size: 17, scale: 6.4, low: 0.42, trunk: 2.6 },
  { preset: 'Oak Medium', seed: 505, bark: 0, leaves: 'blue', count: 1, size: 22, scale: 5.6, low: 0.36 },
  { preset: 'Aspen Large', seed: 606, bark: 1, leaves: 'yellow', count: 1, size: 19, scale: 4.8, low: 0.42, trunk: 2.6 },
];
function rnd(s) { return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }
// 2026-12-29 (Danny: lighten the trees): trunk + main limbs only (the smaller
// branches are hidden in the crown anyway), fewer sides on each, and fewer
// but bigger leaf cards. ~2,000 -> ~500 triangles a tree.
const LEVELS = +(process.env.LEVELS ?? 1);
const MAXC = +(process.env.MAXC ?? 110);
const SIZE_MUL = +(process.env.SIZE_MUL ?? 1.3);
const meshes = []; let lp_, ln_, luv_, li_;
for (const v of VARIANTS) {
  const t = new Tree(); t.loadPreset(v.preset);
  t.options.seed = v.seed;
  t.options.leaves.count = v.count * (LEVELS < 2 ? +(process.env.PER ?? 16) : 1); t.options.leaves.size = v.size * SIZE_MUL; t.options.leaves.sizeVariance = 0.3;
  t.options.leaves.billboard = 'double';
  // fewer sides and sections on the branches (most are inside the crown)
  t.options.branch.levels = Math.min(t.options.branch.levels, LEVELS);
  const SG = t.options.branch.segments, SC = t.options.branch.sections;
  SG[0] = Math.min(SG[0], 6); SG[1] = Math.min(SG[1], 3); SG[2] = 3; SG[3] = 3;
  SC[0] = Math.min(SC[0], 6); SC[1] = Math.min(SC[1], 3); SC[2] = Math.min(SC[2], 3); SC[3] = Math.min(SC[3], 2);
  const R = t.options.branch.radius; R[0] *= v.trunk ?? 2.0; R[1] *= 1.5; R[2] *= 1.3;
  t.generate();
  const b = t.branchesMesh.geometry, l = t.leavesMesh.geometry;
  const S = v.scale;
  const bp = b.attributes.position.array.map((x) => x * S);
  const buv = Float32Array.from(b.attributes.uv.array, (x, i) => i % 2 === 0 ? x * 2 : x);
  let lp0 = Float32Array.from(l.attributes.position.array, (x) => x * S);
  const top = Math.max(...Array.from(lp0).filter((_, i) => i % 3 === 1));
  const keep = [];
  for (let q = 0; q < lp0.length / 12; q++) {
    let y = 0; for (let k = 0; k < 4; k++) y += lp0[q * 12 + k * 3 + 1] / 4;
    if (y > top * v.low) keep.push(q);
  }
  // thin out to about MAXC cards, keeping the crown's outline
  { const r0 = rnd(v.seed + 7); while (keep.length > MAXC) keep.splice(Math.floor(r0() * keep.length), 1); }
  const lp = new Float32Array(keep.length * 12);
  keep.forEach((q, i) => lp.set(lp0.subarray(q * 12, q * 12 + 12), i * 12));
  const li = new Uint32Array(keep.length * 6);
  keep.forEach((_, i) => li.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6));
  const luv0 = new Float32Array(keep.length * 8); keep.forEach((q, i) => luv0.set(l.attributes.uv.array.subarray(q * 8, q * 8 + 8), i * 8));
  // leaf cards: each quad gets one canopy tile; normals point out from the crown centre
  const n = lp.length / 3; let cx = 0, cy = 0, cz = 0;
  for (let i = 0; i < n; i++) { cx += lp[i * 3]; cy += lp[i * 3 + 1]; cz += lp[i * 3 + 2]; }
  cx /= n; cy /= n; cz /= n; cy -= 0.15 * (Math.max(...lp.filter((_, i) => i % 3 === 1)) - cy);
  const lnm = new Float32Array(lp.length);
  for (let i = 0; i < n; i++) {
    const d = new THREE.Vector3(lp[i * 3] - cx, (lp[i * 3 + 1] - cy) * 0.8, lp[i * 3 + 2] - cz).normalize();
    lnm.set([d.x, d.y + 0.25, d.z], i * 3);
  }
  // Turn every card to face the game's camera (which always looks north,
  // down at ~30 degrees), with some jitter, so no card is seen edge-on.
  { const r1 = rnd(v.seed + 13);
    for (let q = 0; q < lp.length / 12; q++) {
      const o = q * 12; let cx = 0, cy = 0, cz = 0;
      for (let k = 0; k < 4; k++) { cx += lp[o + k * 3] / 4; cy += lp[o + k * 3 + 1] / 4; cz += lp[o + k * 3 + 2] / 4; }
      const h = Math.hypot(lp[o] - lp[o + 9], lp[o + 1] - lp[o + 10], lp[o + 2] - lp[o + 11]) / 2;
      const yaw = (r1() - 0.5) * 1.0, tilt = 0.45 + (r1() - 0.5) * 0.5, spin = (r1() - 0.5) * 1.2;
      const f = new THREE.Vector3(Math.sin(yaw) * Math.cos(tilt), Math.sin(tilt), Math.cos(yaw) * Math.cos(tilt));
      const r = new THREE.Vector3(0, 1, 0).cross(f).normalize(), u = f.clone().cross(r).normalize();
      r.applyAxisAngle(f, spin); u.applyAxisAngle(f, spin);
      const P = (a, b) => [cx + r.x * a * h + u.x * b * h, cy + r.y * a * h + u.y * b * h, cz + r.z * a * h + u.z * b * h];
      lp.set([...P(-1, 1), ...P(-1, -1), ...P(1, -1), ...P(1, 1)], o);
    } }
  const luv = luv0;
  const r = rnd(v.seed); const g = GROUPS[v.leaves];
  for (let q = 0; q < n / 4; q++) {
    const tile = g[Math.floor(r() * g.length)];
    const tx = tile % 4, ty = Math.floor(tile / 4);
    for (let k = 0; k < 4; k++) {
      const j = (q * 4 + k) * 2;
      luv[j] = (tx + luv[j]) / 4;
      luv[j + 1] = (ty + (1 - luv[j + 1])) / 3; // glTF uv: v down
    }
  }
  // back faces: a reversed copy of every card with the same (outward) normals,
  // so both sides light the same; the material is single-sided
  { const nv = lp.length / 3;
    const lp2 = new Float32Array(lp.length * 2); lp2.set(lp); lp2.set(lp, lp.length);
    const ln2 = new Float32Array(lnm.length * 2); ln2.set(lnm); ln2.set(lnm, lnm.length);
    const lu2 = new Float32Array(luv.length * 2); lu2.set(luv); lu2.set(luv, luv.length);
    const li2 = new Uint32Array(li.length * 2); li2.set(li);
    for (let i = 0; i < li.length; i += 3) li2.set([li[i] + nv, li[i + 2] + nv, li[i + 1] + nv], li.length + i);
    lp_ = lp; ln_ = lnm; luv_ = luv; li_ = li; }
  meshes.push({ bp: Float32Array.from(bp), bn: Float32Array.from(b.attributes.normal.array), buv, bi: Uint32Array.from(b.index.array),
    lp: lp_, ln: ln_, luv: luv_, li: li_, bark: v.bark,
    height: Math.max(...Array.from(lp).filter((_, i) => i % 3 === 1)) });
  console.log(v.preset, 'branch tris', b.index.count / 3, 'cards', n / 4, 'height', meshes.at(-1).height.toFixed(0));
}
// ---- GLB ----
const bin = []; let off = 0; const views = [], accs = [];
function push(buf, target) {
  const pad = (4 - (off % 4)) % 4; if (pad) { bin.push(Buffer.alloc(pad)); off += pad; }
  views.push({ buffer: 0, byteOffset: off, byteLength: buf.length, ...(target ? { target } : {}) });
  bin.push(buf); off += buf.length; return views.length - 1;
}
function acc(arr, type, comp, target, minmax) {
  const v = push(Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength), target);
  const nc = { SCALAR: 1, VEC2: 2, VEC3: 3 }[type];
  const a = { bufferView: v, componentType: comp, count: arr.length / nc, type };
  if (minmax) { const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < arr.length; i++) { mn[i % 3] = Math.min(mn[i % 3], arr[i]); mx[i % 3] = Math.max(mx[i % 3], arr[i]); }
    a.min = mn; a.max = mx; }
  accs.push(a); return accs.length - 1;
}
const imgs = ['bark_oak.jpg', 'bark_birch.jpg', 'canopy_q.png'].map((f) => ({ bufferView: push(fs.readFileSync(T + f)), mimeType: f.endsWith('png') ? 'image/png' : 'image/jpeg' }));
const gltfMeshes = [], nodes = [];
meshes.forEach((m, i) => {
  const prims = [
    { attributes: { POSITION: acc(m.bp, 'VEC3', 5126, 34962, true), NORMAL: acc(m.bn, 'VEC3', 5126, 34962), TEXCOORD_0: acc(m.buv, 'VEC2', 5126, 34962) }, indices: acc(m.bi, 'SCALAR', 5125, 34963), material: m.bark },
    { attributes: { POSITION: acc(m.lp, 'VEC3', 5126, 34962, true), NORMAL: acc(m.ln, 'VEC3', 5126, 34962), TEXCOORD_0: acc(m.luv, 'VEC2', 5126, 34962) }, indices: acc(m.li, 'SCALAR', 5125, 34963), material: 2 },
  ];
  gltfMeshes.push({ name: `tree_${i}`, primitives: prims });
  nodes.push({ name: `tree_${i}`, mesh: i });
});
const gltf = {
  asset: { version: '2.0', generator: 'celadune ez-tree farm' },
  scene: 0, scenes: [{ nodes: nodes.map((_, i) => i) }], nodes, meshes: gltfMeshes,
  materials: [
    { name: 'bark_oak', pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 1 } },
    { name: 'bark_birch', pbrMetallicRoughness: { baseColorTexture: { index: 1 }, metallicFactor: 0, roughnessFactor: 1 } },
    { name: 'leaves', pbrMetallicRoughness: { baseColorTexture: { index: 2 }, metallicFactor: 0, roughnessFactor: 1 }, alphaMode: 'MASK', alphaCutoff: 0.5, doubleSided: true },
  ],
  samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 33648, wrapT: 33648 }, { magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }],
  textures: [{ source: 0, sampler: 0 }, { source: 1, sampler: 0 }, { source: 2, sampler: 1 }],
  images: imgs, accessors: accs, bufferViews: views, buffers: [{ byteLength: off }],
};
let js = Buffer.from(JSON.stringify(gltf)); while (js.length % 4) js = Buffer.concat([js, Buffer.from(' ')]);
let bb = Buffer.concat(bin); while (bb.length % 4) bb = Buffer.concat([bb, Buffer.alloc(1)]);
const head = Buffer.alloc(12); head.writeUInt32LE(0x46546C67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + js.length + 8 + bb.length, 8);
const c1 = Buffer.alloc(8); c1.writeUInt32LE(js.length, 0); c1.writeUInt32LE(0x4E4F534A, 4);
const c2 = Buffer.alloc(8); c2.writeUInt32LE(bb.length, 0); c2.writeUInt32LE(0x004E4942, 4);
fs.writeFileSync(OUT, Buffer.concat([head, c1, js, c2, bb]));
console.log('wrote', OUT, (12 + 16 + js.length + bb.length) / 1024 | 0, 'KB');
