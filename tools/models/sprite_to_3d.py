# A 3D model from a character sprite sheet (2 columns x 3 rows: front, back, right).
# Usage: python3 tools/models/sprite_to_3d.py <sheet.png> <out.glb>   (first used for Brenna)
# Shape = the volume where the front and side outlines overlap, with rounded
# cross-sections; colours projected from the three pictures; a 4-bone rig
# (hips, spine, two legs) with idle + walk clips. Writes a plain .glb.
import json, struct, sys
import numpy as np
from PIL import Image
from scipy import ndimage
from skimage import measure
import fast_simplification

SRC = sys.argv[1]; OUT = sys.argv[2]
sheet = np.array(Image.open(SRC).convert('RGBA')).astype(np.float32)

def cell(r, c):
    return sheet[r*512:(r+1)*512, c*512:(c+1)*512]

front, back, side = cell(0, 0), cell(1, 0), cell(2, 1)   # side: the shorter stride

N = 320                       # voxels from head to toe
PAD = 8
def prep(img):
    a = img[..., 3] > 40
    ys, xs = np.where(a)
    y0, y1 = ys.min(), ys.max()
    s = N / (y1 - y0 + 1)     # voxels per pixel
    # horizontal anchor: centre of the head (top 3-14% of the figure)
    rows = slice(int(y0 + 0.03*(y1-y0)), int(y0 + 0.14*(y1-y0)))
    hx = np.where(a[rows])[1].mean()
    return dict(img=img, a=a, y0=y0, s=s, ax=hx)

F, B, S = prep(front), prep(back), prep(side)
W = 200; XC = W / 2; ZC = W / 2; Y = N + 2*PAD

def to_grid_mask(v, mirror=False):
    """mask[yv, hv] where hv is the horizontal voxel coordinate (world x or z)."""
    m = np.zeros((Y, W), bool)
    yv, hv = np.mgrid[0:Y, 0:W]
    py = v['y0'] + (yv - PAD) / v['s']
    dx = (hv - XC) / v['s']
    px = v['ax'] - dx if mirror else v['ax'] + dx
    ok = (py >= 0) & (py < 512) & (px >= 0) & (px < 512)
    m[ok] = v['a'][py[ok].astype(int), px[ok].astype(int)]
    return m

Fm = to_grid_mask(F)
Sm = to_grid_mask(S)
Fm = ndimage.binary_closing(Fm, iterations=2)
Sm = ndimage.binary_closing(Sm, iterations=2)

# The side frame is mid-stride: below the skirt's hem, replace the spread legs
# with feet standing together under the body, so the rig can do the walking.
width = Fm.sum(1)
skirt = width[PAD + int(0.6*N):PAD + int(0.85*N)].max()
hem = None
for y in range(PAD + int(0.6*N), PAD + N):
    if width[y] < 0.45*skirt and width[y+1] < 0.45*skirt:
        hem = y; break
# the stride also drags the bottom of the skirt forward in the side view:
# keep the last stretch above the hem within the skirt's depth higher up
ref = hem - int(0.1*N); zs = np.where(Sm[ref])[0]
for y in range(ref, hem):
    keep = np.zeros(W, bool); keep[zs.min():zs.max()+1] = True; Sm[y] &= keep
shin = int(0.045*N); shoe_top = PAD + N - int(0.04*N)
for y in range(hem, Y):
    Sm[y] = False
    if y < shoe_top: Sm[y, int(ZC - shin):int(ZC + shin)] = True
    else: Sm[y, int(ZC - shin):int(ZC + 0.08*N)] = True
print('hem at', (hem-PAD)/N)

def runs(row):
    """for each set pixel: (centre, half width) of the run it belongs to."""
    c = np.zeros(row.size); h = np.ones(row.size)
    lab, n = ndimage.label(row)
    for i in range(1, n+1):
        idx = np.where(lab == i)[0]
        c[idx] = (idx[0] + idx[-1]) / 2; h[idx] = max(1.0, (idx[-1] - idx[0] + 1) / 2)
    return c, h

P = 2.3
vol = np.zeros((Y, W, W), np.float32)
xs = np.arange(W)
for y in range(Y):
    if not Fm[y].any() or not Sm[y].any(): continue
    cx, hx = runs(Fm[y]); cz, hz = runs(Sm[y])
    u = np.abs((xs - cx) / hx)[:, None]; v = np.abs((xs - cz) / hz)[None, :]
    inside = (u**P + v**P <= 1.0) & Fm[y][:, None] & Sm[y][None, :]
    vol[y] = inside
vol = ndimage.gaussian_filter(vol, 1.6)
verts, faces, _, _ = measure.marching_cubes(vol, 0.5)
print('mc', len(verts), len(faces))
verts, faces = fast_simplification.simplify(verts.astype(np.float32), faces.astype(np.int32), target_reduction=1 - 36000/len(faces))
print('simplified', len(verts), len(faces))

# index space (y, x, z) -> world (X, Y, Z); model height 2.0, feet at 0, facing +Z
U = 2.0 / N
Yfeet = PAD + N - 1
Xw = (verts[:, 1] - XC) * U
Yw = (Yfeet - verts[:, 0]) * U
Zw = (verts[:, 2] - ZC) * U
pos = np.stack([Xw, Yw, Zw], 1).astype(np.float32)

# vertex normals, pointing outward
fn = np.cross(pos[faces[:, 1]] - pos[faces[:, 0]], pos[faces[:, 2]] - pos[faces[:, 0]])
nrm = np.zeros_like(pos)
for k in range(3): np.add.at(nrm, faces[:, k], fn)
nrm /= np.linalg.norm(nrm, axis=1, keepdims=True) + 1e-9
cen = pos.mean(0)
if (np.sum(nrm * (pos - cen), 1) < 0).mean() > 0.5:
    nrm = -nrm; faces = faces[:, [0, 2, 1]]

# ---- texture: unwrap, then paint every texel from the three pictures ----
import xatlas
vmap, faces2, uvs = xatlas.parametrize(pos, faces.astype(np.uint32))
pos = pos[vmap]; nrm = nrm[vmap]; verts = verts[vmap]; faces = faces2.astype(np.int64)
print('unwrapped', len(pos), 'verts')
T = 1024
for v in (F, B, S):
    rgb = v['img'][..., :3]; a = v['img'][..., 3:4] / 255
    filled = rgb * a; wsum = a.copy()
    for _ in range(8):
        filled = ndimage.uniform_filter(filled, (5, 5, 1)); wsum = ndimage.uniform_filter(wsum, (5, 5, 1))
    v['src'] = np.where(a > 0.5, rgb, filled / np.maximum(wsum, 1e-4))

def sample(v, hcoord, yidx, mirror=False):
    py = v['y0'] + (yidx - PAD) / v['s']
    dx = (hcoord - XC) / v['s']
    px = v['ax'] - dx if mirror else v['ax'] + dx
    py = np.clip(py, 0, 510.999); px = np.clip(px, 0, 510.999)
    y0 = py.astype(int); x0 = px.astype(int); fy = (py - y0)[:, None]; fx = (px - x0)[:, None]
    I = v['src']
    return (I[y0, x0]*(1-fx)*(1-fy) + I[y0, x0+1]*fx*(1-fy) + I[y0+1, x0]*(1-fx)*fy + I[y0+1, x0+1]*fx*fy)

tri_uv = uvs[faces] * T
P_all = []; N_all = []; PIX = []
for k in range(len(faces)):
    a, b, c = tri_uv[k]
    x0 = int(np.floor(min(a[0], b[0], c[0]))) - 1; x1 = int(np.ceil(max(a[0], b[0], c[0]))) + 1
    y0 = int(np.floor(min(a[1], b[1], c[1]))) - 1; y1 = int(np.ceil(max(a[1], b[1], c[1]))) + 1
    xs_, ys_ = np.meshgrid(np.arange(max(0, x0), min(T, x1)), np.arange(max(0, y0), min(T, y1)))
    px = xs_.ravel() + 0.5; py = ys_.ravel() + 0.5
    d = (b[1]-c[1])*(a[0]-c[0]) + (c[0]-b[0])*(a[1]-c[1])
    if abs(d) < 1e-12: continue
    l1 = ((b[1]-c[1])*(px-c[0]) + (c[0]-b[0])*(py-c[1])) / d
    l2 = ((c[1]-a[1])*(px-c[0]) + (a[0]-c[0])*(py-c[1])) / d
    l3 = 1 - l1 - l2
    e = -0.02
    m = (l1 >= e) & (l2 >= e) & (l3 >= e)
    if not m.any(): continue
    L = np.stack([l1[m], l2[m], l3[m]], 1)
    i3 = faces[k]
    P_all.append(L @ verts[i3]); N_all.append(L @ nrm[i3])
    PIX.append(np.stack([ys_.ravel()[m], xs_.ravel()[m]], 1))
P_all = np.concatenate(P_all); N_all = np.concatenate(N_all); PIX = np.concatenate(PIX)
N_all /= np.linalg.norm(N_all, axis=1, keepdims=True) + 1e-9
yi, xi, zi = P_all[:, 0], P_all[:, 1], P_all[:, 2]
cf = sample(F, xi, yi); cb = sample(B, xi, yi, mirror=True); cs = sample(S, zi, yi)
nx, ny, nz = N_all[:, 0], N_all[:, 1], N_all[:, 2]
EX = 9
wf = np.clip(nz, 0, 1)**EX; wb = np.clip(-nz, 0, 1)**EX; ws = 0.5 * np.abs(nx)**EX
wt = np.abs(ny)**EX
wf = wf + wt*0.6; ws = ws + wt*0.4
feet = yi >= hem
head = yi < PAD + 0.17*N           # no side profile on the head: it ghosts a second face
ws = np.where(head, 0, ws)
wf = np.where(head, np.clip(nz + 0.35, 0, None)**4 + 1e-3, wf)
wb = np.where(head, np.clip(-nz - 0.35, 0, None)**4, wb)
ws = np.where(feet, 0, ws); wf = np.where(feet, np.maximum(wf, 0.05), wf)
tot = wf + wb + ws + 1e-6
col = (cf*wf[:, None] + cb*wb[:, None] + cs*ws[:, None]) / tot[:, None]
tex = np.zeros((T, T, 3), np.float32); cov = np.zeros((T, T), np.float32)
np.add.at(tex, (PIX[:, 0], PIX[:, 1]), col); np.add.at(cov, (PIX[:, 0], PIX[:, 1]), 1)
hit = cov > 0
tex[hit] /= cov[hit][:, None]
# pad the islands so mipmaps / filtering don't pull in black
filled = tex * hit[..., None]; w_ = hit.astype(np.float32)[..., None]
for _ in range(12):
    filled = np.where(hit[..., None], filled, ndimage.uniform_filter(filled, (3, 3, 1)) )
    w_ = np.where(hit[..., None], 1.0, ndimage.uniform_filter(w_, (3, 3, 1)))
tex_out = np.where(hit[..., None], tex, filled / np.maximum(w_, 1e-4))
import io
png = io.BytesIO(); Image.fromarray(np.clip(tex_out, 0, 255).astype(np.uint8)).save(png, 'JPEG', quality=88)
png = png.getvalue()

# ---- rig ---------------------------------------------------------------
H = 2.0
hemT = 1 - (hem - PAD) / N
hipY = 0.5 * H
legX = 0.07 * H
t = pos[:, 1] / H
side_w = np.clip(0.5 + pos[:, 0] / (0.05 * H), 0, 1)       # 1 = left (+x), 0 = right
leg = np.where(t < hemT, 1.0, np.clip(1 - (t - hemT) / (0.5 - hemT), 0, 1) * 0.65)
spine = np.clip((t - 0.5) / 0.08, 0, 1)
hips = np.clip(1 - leg - spine, 0, 1)
w = np.stack([hips, spine, leg * side_w, leg * (1 - side_w)], 1)   # joints 0..3
w /= w.sum(1, keepdims=True)
joints = np.tile(np.array([0, 1, 2, 3], np.uint8), (len(pos), 1))
print('hemT', hemT)

# ---- glTF ----------------------------------------------------------------
bin_ = bytearray(); views = []; accs = []
def add(arr, comp, typ, target=None, minmax=False, normalized=False):
    data = arr.tobytes()
    while len(bin_) % 4: bin_.append(0)
    off = len(bin_); bin_.extend(data)
    v = {"buffer": 0, "byteOffset": off, "byteLength": len(data)}
    if target: v["target"] = target
    views.append(v)
    a = {"bufferView": len(views) - 1, "componentType": comp, "count": int(arr.shape[0]), "type": typ}
    if normalized: a["normalized"] = True
    if minmax: a["min"] = arr.min(0).tolist(); a["max"] = arr.max(0).tolist()
    accs.append(a); return len(accs) - 1

FLOAT, UBYTE, UINT = 5126, 5121, 5125
aPos = add(pos, FLOAT, "VEC3", 34962, True)
aNrm = add(nrm.astype(np.float32), FLOAT, "VEC3", 34962)
aUV = add(uvs.astype(np.float32), FLOAT, "VEC2", 34962)
aJ = add(joints, UBYTE, "VEC4", 34962)
aW = add(w.astype(np.float32), FLOAT, "VEC4", 34962)
aIdx = add(faces.astype(np.uint32).reshape(-1, 1), UINT, "SCALAR", 34963)
accs[aIdx]["type"] = "SCALAR"

glob = [(0, hipY, 0), (0, hipY, 0), (legX, hipY, 0), (-legX, hipY, 0)]
ibm = np.array([[1,0,0,0, 0,1,0,0, 0,0,1,0, -x,-y,-z,1] for x, y, z in glob], np.float32)
aIbm = add(ibm, FLOAT, "MAT4")
while len(bin_) % 4: bin_.append(0)
img_off = len(bin_); bin_.extend(png); views.append({'buffer': 0, 'byteOffset': img_off, 'byteLength': len(png)}); IMGVIEW = len(views) - 1

def quat_x(a): return [np.sin(a/2), 0, 0, np.cos(a/2)]
def quat_zy(rz, ry):
    qz = np.array([0, 0, np.sin(rz/2), np.cos(rz/2)]); qy = np.array([0, np.sin(ry/2), 0, np.cos(ry/2)])
    x1, y1, z1, w1 = qy; x2, y2, z2, w2 = qz
    return [w1*x2 + x1*w2 + y1*z2 - z1*y2, w1*y2 - x1*z2 + y1*w2 + z1*x2, w1*z2 + x1*y2 - y1*x2 + z1*w2, w1*w2 - x1*x2 - y1*y2 - z1*z2]

anims = []; samplers_all = []
def clip(name, dur, n, fns):
    times = np.linspace(0, dur, n + 1).astype(np.float32).reshape(-1, 1)
    aT = add(times, FLOAT, "SCALAR", None, True)
    samplers = []; channels = []
    for node, path, f in fns:
        vals = np.array([f(2*np.pi*k/n) for k in range(n + 1)], np.float32)
        aV = add(vals, FLOAT, "VEC4" if path == "rotation" else "VEC3")
        samplers.append({"input": aT, "output": aV, "interpolation": "LINEAR"})
        channels.append({"sampler": len(samplers) - 1, "target": {"node": node, "path": path}})
    anims.append({"name": name, "samplers": samplers, "channels": channels})

A = np.radians(20)
clip("walk", 1.0, 32, [
    (2, "rotation", lambda p: quat_x(A*np.sin(p))),          # hips (node 2) ...
    (3, "rotation", lambda p: quat_zy(np.radians(2.5)*np.sin(p), np.radians(4)*np.sin(p))),
    (4, "rotation", lambda p: quat_x(-A*np.sin(p))),
    (5, "rotation", lambda p: quat_x(A*np.sin(p))),
    (2, "translation", lambda p: [0, hipY + 0.018*H*np.cos(2*p), 0]),
])
anims[-1]["channels"] = [c for c in anims[-1]["channels"] if not (c["target"]["node"] == 2 and c["target"]["path"] == "rotation")]
clip("idle", 3.0, 24, [
    (3, "rotation", lambda p: quat_zy(np.radians(0.8)*np.sin(p), 0)),
    (2, "translation", lambda p: [0, hipY + 0.004*H*np.sin(p), 0]),
])

gltf = {
  "asset": {"version": "2.0", "generator": "celadune sprite-to-3d"},
  "scene": 0, "scenes": [{"nodes": [0, 1]}],
  "nodes": [
    {"name": "Brenna", "mesh": 0, "skin": 0},
    {"name": "Armature", "children": [2]},
    {"name": "hips", "translation": [0, hipY, 0], "children": [3, 4, 5]},
    {"name": "spine"},
    {"name": "leg_l", "translation": [legX, 0, 0]},
    {"name": "leg_r", "translation": [-legX, 0, 0]},
  ],
  "skins": [{"joints": [2, 3, 4, 5], "inverseBindMatrices": aIbm, "skeleton": 2}],
  "materials": [{"name": "brenna", "pbrMetallicRoughness": {"baseColorTexture": {"index": 0}, "metallicFactor": 0, "roughnessFactor": 1}, "extensions": {"KHR_materials_unlit": {}}}],
  "extensionsUsed": ["KHR_materials_unlit"],
  "textures": [{"source": 0, "sampler": 0}], "samplers": [{"magFilter": 9729, "minFilter": 9987}],
  "images": [{"bufferView": IMGVIEW, "mimeType": "image/jpeg"}],
  "meshes": [{"name": "brenna", "primitives": [{"attributes": {"POSITION": aPos, "NORMAL": aNrm, "TEXCOORD_0": aUV, "JOINTS_0": aJ, "WEIGHTS_0": aW}, "indices": aIdx, "material": 0}]}],
  "animations": anims, "accessors": accs, "bufferViews": views,
  "buffers": [{"byteLength": len(bin_)}],
}
js = json.dumps(gltf).replace('"IMGVIEW"', str(IMGVIEW)).encode()
while len(js) % 4: js += b' '
while len(bin_) % 4: bin_.append(0)
out = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(bin_))
out += struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(bin_), 0x004E4942) + bytes(bin_)
open(OUT, 'wb').write(out)
print('wrote', OUT, len(out))
