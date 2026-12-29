# Builds the farm's 3D buildings, silo and well from Danny's turnaround sheets
# (D3_*_Turnaround.png: front, right side, back, left side, top). Each model is
# a simple mesh (walls, a thick thatched roof, ...) whose faces are textured by
# projecting the turnaround view that looks at them: south faces from the front
# view, east faces from the side view, roof slopes from the side or front view,
# and so on. Writes assets/models/farm/<name>.glb and js/data/farm_models.js.
import os, json, struct, io, sys, math
import numpy as np
from PIL import Image
from scipy import ndimage

HERE = os.path.dirname(os.path.abspath(__file__)) + '/'
SRC = os.environ.get('D3_ASSETS', HERE + 'src/')   # the unzipped Celadune_D3_Revised_Assets folder
OUT = sys.argv[1] if len(sys.argv) > 1 else HERE + '../../../assets/models/farm/'
M = json.load(open(HERE + 'meas.json'))
V = json.load(open(HERE + 'views.json'))
M['D3_Stable_Turnaround'][1].update(eave=320, ridge=99, ground=455, wl=640, wr=910, rl=612, rr=930)

def bleed(img):
    """Fill transparent pixels with nearby colour, return RGB (opaque)."""
    a = np.array(img.convert('RGBA')).astype(float)
    al = a[..., 3] > 100
    rgb = a[..., :3] * al[..., None]
    w = al.astype(float)
    acc, wacc = rgb.copy(), w.copy()
    for _ in range(10):
        acc = ndimage.uniform_filter(acc, (9, 9, 1)); wacc = ndimage.uniform_filter(wacc, 9)
        fill = acc / np.maximum(wacc[..., None], 1e-5)
        rgb = np.where(al[..., None], a[..., :3], np.where(wacc[..., None] > 1e-4, fill, rgb))
        acc = rgb * np.maximum(al, wacc > 1e-4)[..., None]; wacc = np.maximum(al, wacc > 1e-4).astype(float)
    out = np.clip(rgb, 0, 255).astype(np.uint8)
    out[~(wacc > 1e-4)] = (60, 45, 30)
    return Image.fromarray(out)

class Mesh:
    def __init__(self): self.tris = []   # (p0,p1,p2, kind)
    def tri(self, a, b, c, kind=None): self.tris.append((np.array(a, float), np.array(b, float), np.array(c, float), kind))
    def quad(self, a, b, c, d, kind=None): self.tri(a, b, c, kind); self.tri(a, c, d, kind)
    def box(self, x0, y0, z0, x1, y1, z1, kind=None, bottom=False):
        P = lambda x, y, z: (x, y, z)
        self.quad(P(x0,y0,z1), P(x1,y0,z1), P(x1,y1,z1), P(x0,y1,z1), kind)   # +z
        self.quad(P(x1,y0,z0), P(x0,y0,z0), P(x0,y1,z0), P(x1,y1,z0), kind)   # -z
        self.quad(P(x1,y0,z1), P(x1,y0,z0), P(x1,y1,z0), P(x1,y1,z1), kind)   # +x
        self.quad(P(x0,y0,z0), P(x0,y0,z1), P(x0,y1,z1), P(x0,y1,z0), kind)   # -x
        self.quad(P(x0,y1,z1), P(x1,y1,z1), P(x1,y1,z0), P(x0,y1,z0), kind)   # top
        if bottom: self.quad(P(x0,y0,z0), P(x1,y0,z0), P(x1,y0,z1), P(x0,y0,z1), kind)
    def cyl(self, cx, cz, r, y0, y1, n=24, kind=None, top=False):
        for i in range(n):
            a0, a1 = 2*math.pi*i/n, 2*math.pi*(i+1)/n
            p0 = (cx + r*math.sin(a0), y0, cz + r*math.cos(a0)); p1 = (cx + r*math.sin(a1), y0, cz + r*math.cos(a1))
            self.quad(p0, p1, (p1[0], y1, p1[2]), (p0[0], y1, p0[2]), kind)
            if top: self.tri((cx, y1, cz), (p0[0], y1, p0[2]), (p1[0], y1, p1[2]), kind)

# A view of the sheet: maps a world point to image pixels.
#   dirn: the direction the view looks FROM ('S','E','N','W','T')
#   hmap: (world_lo, world_hi, px_lo, px_hi) along the view's right vector
#   vmap: list of (height, px_row) breakpoints (piecewise linear), or for 'T'
#         (world_lo, world_hi, px_lo, px_hi) for z
RIGHT = {'S': (1, 0, 0), 'E': (0, 0, -1), 'N': (-1, 0, 0), 'W': (0, 0, 1), 'T': (1, 0, 0)}
NORMAL = {'S': (0, 0, 1), 'E': (1, 0, 0), 'N': (0, 0, -1), 'W': (-1, 0, 0), 'T': (0, 1, 0)}
def lin(v, lo, hi, plo, phi): return plo + (v - lo) / (hi - lo) * (phi - plo)
def pw(v, pts):
    pts = sorted(pts)
    if v <= pts[0][0]: (a, pa), (b, pb) = pts[0], pts[1]
    elif v >= pts[-1][0]: (a, pa), (b, pb) = pts[-2], pts[-1]
    else:
        for i in range(len(pts) - 1):
            if pts[i][0] <= v <= pts[i+1][0]: (a, pa), (b, pb) = pts[i], pts[i+1]; break
    return pa + (v - a) / (b - a) * (pb - pa)
class View:
    def __init__(s, dirn, hmap, vmap, roof=None): s.dirn, s.hmap, s.vmap, s.roof = dirn, hmap, vmap, roof
    def px(s, p):
        r = RIGHT[s.dirn]; h = p[0]*r[0] + p[2]*r[2]
        x = lin(h, *s.hmap)
        if s.roof and p[1] >= s.roof['He'] - 0.01:
            # roof: stretch to the silhouette of the thatch at this row
            row = int(round(pw(p[1], s.vmap)))
            xl, xr = s.roof['ext'](row)
            g = s.roof['half'](p[1])
            c = (xl + xr) / 2
            x = c if g < 1e-3 else c + h / g * (xr - xl) / 2
        y = lin(p[2], *s.vmap) if s.dirn == 'T' else pw(p[1], s.vmap)
        return x, y

def export(mesh, views, img, name, crop, dark=(48, 36, 24)):
    """Pick a view per triangle by its normal and write a GLB."""
    x0, y0, x1, y1 = crop
    tex = bleed(img.crop(crop))
    W, H = tex.size
    # a solid dark patch for undersides
    t = np.array(tex); t[-8:, -8:] = dark; tex = Image.fromarray(t)
    pos, nrm, uv = [], [], []
    vlist = [v for v in views.values()]
    for a, b, c, kind in mesh.tris:
        n = np.cross(b - a, c - a); ln = np.linalg.norm(n)
        if ln < 1e-9: continue
        n /= ln
        if kind == 'dark':
            uvs = [((W - 4) / W, (H - 4) / H)] * 3
        else:
            if kind in views: v = views[kind]
            else:
                v = max(vlist, key=lambda v: np.dot(n, NORMAL[v.dirn]) * (0.98 if v.dirn == 'T' else 1))
            uvs = []
            for p in (a, b, c):
                px, py = v.px(p)
                uvs.append(((px - x0) / W, (py - y0) / H))
        for p, q in zip((a, b, c), uvs):
            pos.append(p); nrm.append(n); uv.append(q)
    pos = np.array(pos, np.float32); nrm = np.array(nrm, np.float32); uv = np.clip(np.array(uv, np.float32), 0, 1)
    buf = io.BytesIO(); tex.save(buf, 'JPEG', quality=86); jpg = buf.getvalue()
    write_glb(OUT + name + '.glb', pos, nrm, uv, jpg, name)
    lo, hi = pos.min(0), pos.max(0)
    return dict(min=[round(float(v), 1) for v in lo], max=[round(float(v), 1) for v in hi], tris=len(pos) // 3)

def write_glb(path, pos, nrm, uv, jpg, name):
    binb = bytearray(); views = []; accs = []
    def add(data, **kw):
        while len(binb) % 4: binb.append(0)
        off = len(binb); binb.extend(data); views.append(dict(buffer=0, byteOffset=off, byteLength=len(data), **kw)); return len(views) - 1
    def acc(arr, typ, mm=False):
        v = add(arr.tobytes(), target=34962)
        a = dict(bufferView=v, componentType=5126, count=int(arr.shape[0]), type=typ)
        if mm: a['min'] = arr.min(0).tolist(); a['max'] = arr.max(0).tolist()
        accs.append(a); return len(accs) - 1
    aP, aN, aU = acc(pos, 'VEC3', True), acc(nrm, 'VEC3'), acc(uv, 'VEC2')
    iv = add(jpg)
    g = dict(asset=dict(version='2.0', generator='celadune farm props'), scene=0, scenes=[dict(nodes=[0])],
             nodes=[dict(name=name, mesh=0)],
             meshes=[dict(name=name, primitives=[dict(attributes=dict(POSITION=aP, NORMAL=aN, TEXCOORD_0=aU), material=0)])],
             materials=[dict(name=name, pbrMetallicRoughness=dict(baseColorTexture=dict(index=0), metallicFactor=0, roughnessFactor=1))],
             textures=[dict(source=0, sampler=0)], samplers=[dict(magFilter=9729, minFilter=9987, wrapS=33071, wrapT=33071)],
             images=[dict(bufferView=iv, mimeType='image/jpeg')], accessors=accs, bufferViews=views, buffers=[dict(byteLength=len(binb))])
    js = json.dumps(g).encode()
    while len(js) % 4: js += b' '
    while len(binb) % 4: binb.append(0)
    out = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(binb)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(binb), 0x004E4942) + bytes(binb)
    open(path, 'wb').write(out)

# ---------------------------------------------------------------- buildings --
def house(name, file, kind, s, depth_mul=1.0, t_frac=0.07):
    """kind 'gable' = door in a gable end (ridge runs north-south);
       'long' = door in a long side (ridge runs east-west)."""
    m = M[file]; img = Image.open(SRC + file + '.png')
    f, e, b, w = m[0], m[1], m[2], m[3]            # front(S), right(E), back(N), left(W)
    Hr = (f['ground'] - f['ridge']) * s
    def vs(o):                                     # world units per px for a view (match its height to the front's)
        return Hr / (o['ground'] - o['ridge'])
    He = (f['ground'] - f['eave']) * s
    if kind == 'gable':
        across = (f['wr'] - f['wl']) * s / 2       # half width across the ridge (x)
        along = ((e['wr'] - e['wl']) * vs(e) + (w['wr'] - w['wl']) * vs(w)) / 4 * depth_mul   # half depth (z)
        o_ac = ((f['wl'] - f['rl']) + (f['rr'] - f['wr'])) / 2 * s
        o_al = ((e['wl'] - e['rl']) + (e['rr'] - e['wr'])) / 2 * vs(e)
    else:
        along = (f['wr'] - f['wl']) * s / 2        # half length along the ridge (x)
        across = ((e['wr'] - e['wl']) * vs(e) + (w['wr'] - w['wl']) * vs(w)) / 4 * depth_mul   # half depth (z)
        o_al = ((f['wl'] - f['rl']) + (f['rr'] - f['wr'])) / 2 * s
        o_ac = ((e['wl'] - e['rl']) + (e['rr'] - e['wr'])) / 2 * vs(e)
    t = Hr * t_frac
    A, B = across + o_ac, along + o_al
    # ridge half-length: the side silhouette's width near the top (the thatch
    # ends lean in, like a half-hipped roof)
    img_a = np.array(img.convert('RGBA'))[..., 3] > 60
    def top_half(o, sc):
        y = int(o['ridge'] + 0.12 * (o['ground'] - o['ridge']))
        xs = np.where(img_a[y, o['box'][0]:o['box'][2]])[0]
        return (xs[-1] - xs[0]) / 2 * sc
    sv = e if kind == 'gable' else f
    Bt = min(B * 0.9, top_half(sv, vs(sv) if kind == 'gable' else s))
    Bt = max(Bt, B * 0.25)
    mesh = Mesh()
    def P(u, y, w_):
        return (u, y, w_) if kind == 'gable' else (w_, y, u)
    def Q(*pts): mesh.quad(*[P(*p) for p in pts])
    def T(*pts): mesh.tri(*[P(*p) for p in pts])
    # walls up to the eave
    Q((across, 0, -along), (across, 0, along), (across, He, along), (across, He, -along))
    Q((-across, 0, -along), (-across, 0, along), (-across, He, along), (-across, He, -along))
    Q((-across, 0, along), (across, 0, along), (across, He, along), (-across, He, along))
    Q((-across, 0, -along), (across, 0, -along), (across, He, -along), (-across, He, -along))
    # flat dark ceiling under the roof
    mesh.quad(P(-A, He, -B), P(A, He, -B), P(A, He, B), P(-A, He, B), kind='dark')
    # fascia (the thatch edge) all round
    for su in (1, -1):
        Q((su * A, He, -B), (su * A, He, B), (su * A, He + t, B), (su * A, He + t, -B))
    for sw in (1, -1):
        Q((-A, He, sw * B), (A, He, sw * B), (A, He + t, sw * B), (-A, He, sw * B) if False else (-A, He + t, sw * B))
    # roof: two slopes and two leaning ends
    for su in (1, -1):
        Q((su * A, He + t, -B), (su * A, He + t, B), (0, Hr, Bt), (0, Hr, -Bt))
    for sw in (1, -1):
        T((-A, He + t, sw * B), (A, He + t, sw * B), (0, Hr, sw * Bt))
    # views: per direction, horizontal wall edges in world, vertical breakpoints
    def vmap(o, sc):
        return [(0, o['ground']), (He, o['eave']), (Hr, o['ridge'])]
    def ext_fn(o):
        x0_, x1_ = o['box'][0], o['box'][2]
        def ext(row):
            row = min(max(row, int(o['ridge'] + 0.13 * (o['ground'] - o['ridge']))), o['ground'] - 1)
            xs = np.where(img_a[row, x0_:x1_])[0]
            if len(xs) < 2: return (x0_ + x1_) / 2, (x0_ + x1_) / 2
            return x0_ + xs[0] + 3, x0_ + xs[-1] - 3
        return ext
    def roof_for(o, e0, e1):
        # e0 = half extent at the eave, e1 = at the ridge
        def half(y):
            if y <= He + t: return e0
            return e0 + (y - He - t) / (Hr - He - t) * (e1 - e0)
        return dict(He=He, ext=ext_fn(o), half=half)
    if kind == 'gable':
        views = {'S': View('S', (-across, across, f['wl'], f['wr']), vmap(f, s), roof_for(f, A, 0)),
                 'N': View('N', (-across, across, b['wl'], b['wr']), vmap(b, s), roof_for(b, A, 0)),
                 'E': View('E', (-along, along, e['wl'], e['wr']), vmap(e, s), roof_for(e, B, Bt)),
                 'W': View('W', (-along, along, w['wl'], w['wr']), vmap(w, s), roof_for(w, B, Bt))}
    else:
        views = {'S': View('S', (-along, along, f['wl'], f['wr']), vmap(f, s), roof_for(f, B, Bt)),
                 'N': View('N', (-along, along, b['wl'], b['wr']), vmap(b, s), roof_for(b, B, Bt)),
                 'E': View('E', (-across, across, e['wl'], e['wr']), vmap(e, s), roof_for(e, A, 0)),
                 'W': View('W', (-across, across, w['wl'], w['wr']), vmap(w, s), roof_for(w, A, 0))}
    # fix winding to face outward (from the centre)
    fixed = []
    for a_, b_, c_, k in mesh.tris:
        n = np.cross(b_ - a_, c_ - a_); cen = (a_ + b_ + c_) / 3
        out = cen - np.array([0, He * 0.5, 0])
        if k == 'dark': out = np.array([0, -1.0, 0])
        if np.dot(n, out) < 0: b_, c_ = c_, b_
        fixed.append((a_, b_, c_, k))
    mesh.tris = fixed
    bb = V[file]; crop = (0, 0, img.size[0], int(max(v[3] for v in bb[:4]) + 4))
    info = export(mesh, views, img, name, crop)
    halfx, halfz = (across, along) if kind == 'gable' else (along, across)
    info.update(foot=[round(-halfx), round(-halfz), round(halfx), round(halfz)], door=[0, round(halfz)], height=round(Hr))
    print(name, info)
    return info

models = {}
models['farmhouse'] = house('farmhouse', 'D3_Farmhouse_Turnaround', 'long', 0.96)
models['house'] = house('house', 'D3_Farmhouse_Turnaround_v2', 'gable', 0.95, depth_mul=0.85)
models['cottage'] = house('cottage', 'D3_Small_Cottage_Turnaround', 'gable', 0.9, depth_mul=0.85)
models['hut'] = house('hut', 'D3_Small_Cottage_Turnaround_v2', 'gable', 1.15, depth_mul=0.7)
models['barn'] = house('barn', 'D3_Farm_Barn_Turnaround', 'gable', 1.0, depth_mul=0.9)
models['stable'] = house('stable', 'D3_Stable_Turnaround', 'long', 0.95)
models['barn2'] = house('barn2', 'D3_Farm_Barn_Turnaround_v2', 'gable', 1.0)
json.dump(models, open(OUT + 'models.json', 'w'), indent=1)

# ------------------------------------------------------------ silo & well --
def turned_views(file, ref_frac, s, ground_off):
    """Calibrate the 4 side views + top view of a round object."""
    img = Image.open(SRC + file + '.png'); a = np.array(img.convert('RGBA'))[..., 3] > 60
    bx = V[file]; out = {}
    for k, d in enumerate('SENW'):
        x0, y0, x1, y1 = bx[k]
        row = int(y0 + ref_frac * (y1 - y0)); xs = np.where(a[row, x0:x1])[0]
        c = x0 + (xs[0] + xs[-1]) / 2; g = y1 - ground_off
        out[d] = View(d, (-100, 100, c - 100 / s, c + 100 / s), [(0, g), (100, g - 100 / s)])
    x0, y0, x1, y1 = bx[4]
    out['T'] = dict(cx=(x0 + x1) / 2, cy=(y0 + y1) / 2, r=(x1 - x0) / 2)
    return img, out

class TopView(View):
    def __init__(s, cx, cy, rpx, rw): s.dirn = 'T'; s.cx, s.cy, s.k = cx, cy, rpx / rw; s.roof = None
    def px(s, p): return s.cx + p[0] * s.k, s.cy + p[2] * s.k

def silo():
    file = 'D3_Silo_Turnaround'; s = 0.56
    img, vw = turned_views(file, 0.5, s, 12)
    g = V[file][0][3] - 12
    rb, r, rr = 195 * s, 186 * s, 199 * s
    hb, He, Hr = (g - 431) * s, (g - 133) * s, (g - 23) * s
    m = Mesh()
    m.cyl(0, 0, rb, 0, hb, 32); m.cyl(0, 0, r, hb, He, 32)
    for i in range(32):
        a0, a1 = 2 * math.pi * i / 32, 2 * math.pi * (i + 1) / 32
        m.quad((rb * math.sin(a0), hb, rb * math.cos(a0)), (rb * math.sin(a1), hb, rb * math.cos(a1)), (r * math.sin(a1), hb, r * math.cos(a1)), (r * math.sin(a0), hb, r * math.cos(a0)), 'S')
    m.cyl(0, 0, rr, He - 6, He, 32)          # roof rim
    n = 32
    for i in range(n):
        a0, a1 = 2 * math.pi * i / n, 2 * math.pi * (i + 1) / n
        m.tri((0, Hr, 0), (rr * math.sin(a0), He, rr * math.cos(a0)), (rr * math.sin(a1), He, rr * math.cos(a1)), 'T')
        m.quad((rr * math.sin(a0), He - 6, rr * math.cos(a0)), (rr * math.sin(a1), He - 6, rr * math.cos(a1)), (r * math.sin(a1), He - 6, r * math.cos(a1)), (r * math.sin(a0), He - 6, r * math.cos(a0)), 'dark')
    t = vw['T']; views = {d: vw[d] for d in 'SENW'}; views['T'] = TopView(t['cx'], t['cy'], t['r'], rr)
    m.tris = [fix_out(*tr) for tr in m.tris]
    info = export(m, views, img, 'silo', (0, 0, img.size[0], img.size[1]))
    info.update(foot=[-round(rb), -round(rb), round(rb), round(rb)], door=[0, round(rb)], height=round(Hr))
    print('silo', info); return info

def fix_out(a, b, c, k):
    n = np.cross(b - a, c - a); cen = (a + b + c) / 3
    out = np.array([0, -1.0, 0]) if k == 'dark' else np.array([cen[0], 0.001 if k != 'T' else 1e6, cen[2]])
    if k == 'T': out = np.array([0, 1.0, 0])
    if k not in ('dark', 'T') and abs(n[1]) > 0.9 * np.linalg.norm(n): out = np.array([0, 1.0, 0])
    if np.dot(n, out) < 0: b, c = c, b
    return (a, b, c, k)

def well():
    file = 'D3_Well_Turnaround'; s = 0.42
    img, vw = turned_views(file, 0.85, s, 4)
    g = V[file][0][3] - 4
    R = 145 * s; Hring = (g - 285) * s
    m = Mesh()
    m.cyl(0, 0, R, 0, Hring, 28)
    t = vw['T']
    # rim (annulus) and water, textured from the top view
    n = 28; Ri = R * 0.74
    for i in range(n):
        a0, a1 = 2 * math.pi * i / n, 2 * math.pi * (i + 1) / n
        P = lambda rad, h, a: (rad * math.sin(a), h, rad * math.cos(a))
        m.quad(P(R, Hring, a0), P(R, Hring, a1), P(Ri, Hring, a1), P(Ri, Hring, a0), 'T')
        m.tri((0, Hring * 0.7, 0), P(Ri, Hring * 0.7, a0), P(Ri, Hring * 0.7, a1), 'T')
        m.quad(P(Ri, Hring * 0.7, a0), P(Ri, Hring * 0.7, a1), P(Ri, Hring, a1), P(Ri, Hring, a0), 'S')
    # posts, beam and bucket (boxes; each face takes the view that looks at it)
    pw_, pd = 44 * s, 52 * s
    ctr = vw['S'].hmap[2] + 100 / s       # ring centre px in the front view
    top = (g - 40) * s
    for px0, px1 in ((68, 112), (380, 425)):
        xa, xb = (px0 - ctr) * s, (px1 - ctr) * s
        m.box(xa, 0, -pd / 2, xb, top, pd / 2)
    m.box((54 - ctr) * s, (g - 110) * s, -20 * s, (446 - ctr) * s, (g - 62) * s, 20 * s)
    m.cyl((205 - ctr) * s, 0, 38 * s, (g - 265) * s, (g - 185) * s, 14)
    views = {d: vw[d] for d in 'SENW'}; views['T'] = TopView(t['cx'], t['cy'] + 0, t['r'], R * 1.25)
    m.tris = [fix_box(*tr) for tr in m.tris]
    info = export(m, views, img, 'well', (0, 0, img.size[0], img.size[1]))
    info.update(foot=[-round(R), -round(R), round(R), round(R)], height=round(top))
    print('well', info); return info

def fix_box(a, b, c, k):
    # boxes and cylinders here are built with outward winding already
    return (a, b, c, k)

models['silo'] = silo()
models['well'] = well()
json.dump(models, open(OUT + 'models.json', 'w'), indent=1)
