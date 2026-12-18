// Celadune model pipeline, step 2: turn a raw GLB into a game model.
//
//   node process.mjs --id mirelle --in raw/mirelle/rigged.glb \
//        --idle Idle --walk Walking --anim-from raw/mirelle/anims.glb \
//        (--idle/--walk take a clip name, part of one, or #n = the nth clip
//         copied by --anim-from)
//        [--skinned-only] [--drop-mesh name,name] [--status pending] \
//        [--source "Meshy, from Mirelle_Portrait.png"] [--quadruped]
//
// What it does:
//   - keeps only the idle + walk clips, renamed to "idle" and "walk"
//     (--anim-from copies clips out of another GLB with the same skeleton,
//     matching bones by name: Meshy returns animations as separate files)
//   - optionally drops loose (unskinned) meshes such as held weapons
//   - prunes everything unused and compresses the geometry (meshopt)
//   - writes assets/models/<id>.glb and records it in assets/models/manifest.json
//     with the model's standing height in its own units (the game scales it)
//
// Run from tools/models (its node_modules live there).

import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, weld, meshopt, resample, getBounds } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const MANIFEST = path.join(ROOT, 'assets/models/manifest.json');

function args() {
  const a = process.argv.slice(2), o = {};
  for (let i = 0; i < a.length; i++) {
    if (!a[i].startsWith('--')) continue;
    const k = a[i].slice(2);
    const v = a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : true;
    o[k] = v;
  }
  return o;
}

const opt = args();
if (!opt.id || !opt.in) {
  console.error('usage: node process.mjs --id <id> --in <file.glb> --idle <clip> --walk <clip> [--anim-from <file.glb>] [--skinned-only] [--drop-mesh a,b] [--status pending] [--source "..."] [--quadruped]');
  process.exit(1);
}

await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(path.resolve(opt.in));
const root = doc.getRoot();

// --- copy clips out of other files (same skeleton, bones matched by name) ---
const copied = []; // clips added by --anim-from, in file order ("#0", "#1" pick these)
function copyClips(srcPath) {
  return io.read(path.resolve(srcPath)).then((src) => {
    const byName = new Map(root.listNodes().map((n) => [n.getName(), n]));
    for (const a of src.getRoot().listAnimations()) {
      const na = doc.createAnimation(a.getName());
      let used = 0;
      for (const ch of a.listChannels()) {
        const tgt = byName.get(ch.getTargetNode()?.getName());
        if (!tgt) continue;
        const s = ch.getSampler();
        const inp = doc.createAccessor().setType(s.getInput().getType()).setArray(s.getInput().getArray().slice());
        const out = doc.createAccessor().setType(s.getOutput().getType()).setArray(s.getOutput().getArray().slice());
        const ns = doc.createAnimationSampler().setInput(inp).setOutput(out).setInterpolation(s.getInterpolation());
        na.addSampler(ns).addChannel(doc.createAnimationChannel().setTargetNode(tgt).setTargetPath(ch.getTargetPath()).setSampler(ns));
        used++;
      }
      if (!used) { na.dispose(); console.warn(`  clip "${a.getName()}" matched no bones, skipped`); }
      else { copied.push(na); console.log(`  copied clip "${a.getName()}" (${used} channels)`); }
    }
  });
}
if (opt['anim-from']) for (const f of String(opt['anim-from']).split(',')) await copyClips(f);

// --- keep only idle + walk, renamed ---
const want = { idle: opt.idle, walk: opt.walk };
const clips = root.listAnimations();
const pick = (name) => {
  if (!name) return null;
  if (String(name).startsWith('#')) { const i = +String(name).slice(1); return copied[i] || clips[i] || null; }
  const exact = clips.find((a) => a.getName() === name);
  if (exact) return exact;
  const lo = String(name).toLowerCase();
  return clips.find((a) => a.getName().toLowerCase().includes(lo)) || null;
};
const keep = new Set();
for (const [role, name] of Object.entries(want)) {
  const a = pick(name);
  if (!a) { console.error(`No clip matching "${name}" for ${role}. Clips: ${clips.map((c) => c.getName()).join(', ')}`); process.exit(2); }
  if (keep.has(a)) { // same clip used twice: duplicate it
    const d = doc.createAnimation(role);
    for (const ch of a.listChannels()) {
      const s = ch.getSampler();
      const ns = doc.createAnimationSampler().setInput(s.getInput()).setOutput(s.getOutput()).setInterpolation(s.getInterpolation());
      d.addSampler(ns).addChannel(doc.createAnimationChannel().setTargetNode(ch.getTargetNode()).setTargetPath(ch.getTargetPath()).setSampler(ns));
    }
    keep.add(d);
  } else { a.setName(role); keep.add(a); }
}
// Dispose channels + samplers too: disposing only the Animation leaves its
// samplers (and their keyframe accessors) behind, and prune() keeps them,
// so a 76-clip source file stays nearly full size.
for (const a of root.listAnimations()) {
  if (keep.has(a)) continue;
  a.listChannels().forEach((c) => c.dispose());
  a.listSamplers().forEach((s) => s.dispose());
  a.dispose();
}

// --- drop meshes we don't want (held props etc.) ---
const drop = new Set(String(opt['drop-mesh'] || '').split(',').filter(Boolean));
for (const n of root.listNodes()) {
  if (!n.getMesh()) continue;
  const loose = opt['skinned-only'] && !n.getSkin();
  if (loose || drop.has(n.getName()) || drop.has(n.getMesh().getName())) { n.setMesh(null); }
}

await doc.transform(prune(), dedup(), weld(), resample(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));

// Standing height in model units, from the skinned meshes' rest positions.
const b = getBounds(root.listScenes()[0]);
const height = +(b.max[1] - b.min[1]).toFixed(4);

const outRel = `assets/models/${opt.id}.glb`;
fs.mkdirSync(path.dirname(path.join(ROOT, outRel)), { recursive: true });
await io.write(path.join(ROOT, outRel), doc);
const bytes = fs.statSync(path.join(ROOT, outRel)).size;

const man = fs.existsSync(MANIFEST) ? JSON.parse(fs.readFileSync(MANIFEST, 'utf8')) : {};
const prev = man[opt.id] || {};
man[opt.id] = {
  ...prev,
  src: outRel,
  height,
  quadruped: !!opt.quadruped || !!prev.quadruped,
  status: opt.status || prev.status || 'pending',
  source: opt.source || prev.source || '',
  processed: new Date().toISOString().slice(0, 10),
};
fs.writeFileSync(MANIFEST, JSON.stringify(man, null, 2) + '\n');
console.log(`wrote ${outRel} (${(bytes / 1024).toFixed(0)} KB), height ${height}, clips: ${root.listAnimations().map((a) => a.getName()).join(', ')}`);
