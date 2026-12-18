// Celadune model pipeline, step 1: art -> rigged, animated 3D model (Meshy API).
//
//   node generate.mjs concept <id>     full-body reference picture from the
//                                       character's portrait (or a prompt)
//                                       -> tools/models/review/<id>_concept.png
//   node generate.mjs model <id>       concept -> 3D model -> rig -> idle + walk
//                                       -> assets/models/<id>.glb (status "pending")
//   node generate.mjs library biped|quadruped [word]
//                                       list Meshy's animation ids (free)
//
// Characters (art, body type, prompt) are listed in characters.json.
// API key: tools/models/meshy_key.txt (one line, gitignored) or $MESHY_API_KEY.
// Every request and reply is saved in tools/models/raw/<id>/log.json, and the
// raw downloads stay in raw/<id>/ (gitignored) so a step can be redone without
// paying for the earlier ones again: `model` reuses a finished 3D model or rig
// from a previous run unless you pass --fresh.
//
// Review happens in two places: the concept picture (cheap, a few credits)
// before any model is made, then the finished model in models.html.

import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const API = 'https://api.meshy.ai/openapi/v1';
const CHARS = JSON.parse(fs.readFileSync(path.join(HERE, 'characters.json'), 'utf8'));

function apiKey() {
  if (process.env.MESHY_API_KEY) return process.env.MESHY_API_KEY.trim();
  const f = path.join(HERE, 'meshy_key.txt');
  if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8').trim();
  console.error('No Meshy API key. Put it in tools/models/meshy_key.txt (one line) or set MESHY_API_KEY.');
  process.exit(1);
}

let LOG = null;
function log(entry) {
  if (!LOG) return;
  const all = fs.existsSync(LOG) ? JSON.parse(fs.readFileSync(LOG, 'utf8')) : [];
  all.push({ at: new Date().toISOString(), ...entry });
  fs.writeFileSync(LOG, JSON.stringify(all, null, 2));
}

async function call(method, route, body) {
  const res = await fetch(API + route, {
    method,
    headers: { Authorization: `Bearer ${apiKey()}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = { raw: text }; }
  const shown = body ? JSON.stringify(body).replace(/data:[^"]{40}[^"]*/g, 'data:…') : '';
  log({ method, route, body: shown.slice(0, 2000), status: res.status, reply: json });
  if (!res.ok) {
    const hint = res.status === 402 ? ' (402: the Meshy plan or credits do not allow this)' : res.status === 401 ? ' (401: the API key was refused)' : '';
    throw new Error(`${method} ${route} -> ${res.status}${hint}: ${text.slice(0, 300)}`);
  }
  return json;
}

// Meshy nests some results under `result` and some at the top level; search both.
function find(obj, key) {
  if (!obj || typeof obj !== 'object') return undefined;
  if (key in obj && obj[key]) return obj[key];
  for (const v of Object.values(obj)) { const f = find(v, key); if (f) return f; }
  return undefined;
}

async function waitFor(route, id, label) {
  const t0 = Date.now();
  for (;;) {
    const t = await call('GET', `${route}/${id}`);
    const st = t.status || find(t, 'status');
    const pr = t.progress ?? find(t, 'progress') ?? '';
    process.stdout.write(`\r  ${label}: ${st} ${pr}%   `);
    if (st === 'SUCCEEDED') { process.stdout.write('\n'); return t; }
    if (st === 'FAILED' || st === 'CANCELED') { process.stdout.write('\n'); throw new Error(`${label} ${st}: ${JSON.stringify(t.task_error || find(t, 'task_error') || t)}`); }
    if (Date.now() - t0 > 30 * 60 * 1000) throw new Error(`${label} timed out`);
    await new Promise((r) => setTimeout(r, 6000));
  }
}

async function download(u, file) {
  const res = await fetch(u);
  if (!res.ok) throw new Error(`download ${res.status}: ${u}`);
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  console.log(`  saved ${path.relative(ROOT, file)} (${(fs.statSync(file).size / 1024).toFixed(0)} KB)`);
}

function dataUri(file) {
  const ext = path.extname(file).slice(1).toLowerCase().replace('jpg', 'jpeg');
  return `data:image/${ext};base64,${fs.readFileSync(file).toString('base64')}`;
}

function charOf(id) {
  const c = CHARS.characters[id];
  if (!c) { console.error(`"${id}" is not in characters.json. Known: ${Object.keys(CHARS.characters).join(', ')}`); process.exit(1); }
  const dir = path.join(HERE, 'raw', id);
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(path.join(HERE, 'review'), { recursive: true });
  LOG = path.join(dir, 'log.json');
  return { c, dir };
}

async function concept(id) {
  const { c } = charOf(id);
  const prompt = `${c.prompt} ${CHARS.style}`;
  const aspect = c.type === 'quadruped' ? '4:3' : '3:4';
  console.log(`Concept for ${id}...`);
  let task;
  if (c.art) {
    task = await call('POST', '/image-to-image', {
      ai_model: CHARS.imageModel, prompt, aspect_ratio: aspect, remove_background: true,
      reference_image_urls: [dataUri(path.join(ROOT, c.art))],
    });
    task = await waitFor('/image-to-image', task.result, 'concept');
  } else {
    task = await call('POST', '/text-to-image', { ai_model: CHARS.imageModel, prompt, aspect_ratio: aspect, remove_background: true });
    task = await waitFor('/text-to-image', task.result, 'concept');
  }
  const img = (find(task, 'image_urls') || [])[0];
  if (!img) throw new Error('no image in the reply');
  const out = path.join(HERE, 'review', `${id}_concept.png`);
  await download(img, out);
  fs.writeFileSync(path.join(HERE, 'raw', id, 'concept_task.json'), JSON.stringify({ id: task.id || null }, null, 2));
  console.log(`Concept ready: tools/models/review/${id}_concept.png (check it before running "model").`);
}

async function libraryPick(rigType, word) {
  const res = await call('GET', `/animations/library?search=${encodeURIComponent(word)}&page_size=50`);
  const list = (Array.isArray(res) ? res : res.result || res.data || res.items || []).filter((a) => !a.rig_type || a.rig_type === rigType);
  return list;
}

async function model(id, fresh) {
  const { c, dir } = charOf(id);
  const conceptFile = path.join(HERE, 'review', `${id}_concept.png`);
  if (!fs.existsSync(conceptFile)) { console.error(`Run "concept ${id}" first (or add review/${id}_concept.png by hand).`); process.exit(1); }
  const state = path.join(dir, 'tasks.json');
  const tasks = !fresh && fs.existsSync(state) ? JSON.parse(fs.readFileSync(state, 'utf8')) : {};
  const save = () => fs.writeFileSync(state, JSON.stringify(tasks, null, 2));
  const rigType = c.type === 'quadruped' ? 'quadruped' : 'biped';

  if (!tasks.model) {
    console.log('3D model from the concept...');
    const t = await call('POST', '/image-to-3d', {
      image_url: dataUri(conceptFile), ai_model: 'latest', should_texture: true, enable_pbr: false,
      should_remesh: true, topology: 'triangle', target_polycount: c.polycount || 15000,
      remove_lighting: true, target_formats: ['glb'], texture_resolution: '2k',
      ...(rigType === 'biped' ? { pose_mode: 'a-pose' } : {}),
    });
    tasks.model = t.result; save();
  }
  const m = await waitFor('/image-to-3d', tasks.model, '3D model');
  await download(find(m, 'model_urls').glb, path.join(dir, 'model.glb'));
  const thumb = find(m, 'thumbnail_url');
  if (thumb) await download(thumb, path.join(HERE, 'review', `${id}_model.png`));

  if (!tasks.rig) {
    console.log('Rigging...');
    const t = await call('POST', '/rigging', {
      input_task_id: tasks.model, animation_type: rigType,
      ...(rigType === 'biped' ? { height_meters: c.heightMeters || 1.7 } : {}),
    });
    tasks.rig = t.result; save();
  }
  const rig = await waitFor('/rigging', tasks.rig, 'rig');
  await download(find(rig, 'rigged_character_glb_url'), path.join(dir, 'rigged.glb'));

  if (!tasks.anim) {
    const idle = c.idleAction ?? (await libraryPick(rigType, 'idle'))[0]?.action_id;
    const walk = c.walkAction ?? (await libraryPick(rigType, 'walk'))[0]?.action_id;
    if (idle == null || walk == null) throw new Error(`could not find idle/walk animations for ${rigType}; run "library ${rigType} idle" and set idleAction/walkAction in characters.json`);
    console.log(`Animating (idle ${idle}, walk ${walk})...`);
    const t = await call('POST', '/animations', { rig_task_id: tasks.rig, action_ids: [idle, walk] });
    tasks.anim = t.result; tasks.actions = { idle, walk }; save();
  }
  const an = await waitFor('/animations', tasks.anim, 'animation');
  await download(find(an, 'animation_glb_url'), path.join(dir, 'anims.glb'));

  // The animation file holds one clip per action, in the order asked for.
  console.log('Processing for the game...');
  const r = spawnSync(process.execPath, [
    path.join(HERE, 'process.mjs'), '--id', id, '--in', path.join(dir, 'rigged.glb'),
    '--anim-from', path.join(dir, 'anims.glb'), '--idle', '#0', '--walk', '#1',
    '--status', 'pending', '--source', `Meshy, from ${c.art || 'a text prompt'} (${new Date().toISOString().slice(0, 10)})`,
    ...(rigType === 'quadruped' ? ['--quadruped'] : []),
  ], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('process.mjs failed');
  console.log(`Done. Review it in models.html, then tell Claude whether to approve ${id}.`);
}

const [cmd, a, b] = process.argv.slice(2);
try {
  if (cmd === 'concept' && a) await concept(a);
  else if (cmd === 'model' && a) await model(a, process.argv.includes('--fresh'));
  else if (cmd === 'library' && a) {
    LOG = null;
    const list = await libraryPick(a, b || '');
    for (const x of list) console.log(`${String(x.action_id).padStart(5)}  ${x.name}  [${x.category || ''}${x.sub_category ? ' / ' + x.sub_category : ''}]`);
  } else {
    console.log('usage: node generate.mjs concept <id> | model <id> [--fresh] | library biped|quadruped [word]');
  }
} catch (err) {
  console.error('\n' + err.message);
  process.exit(1);
}
