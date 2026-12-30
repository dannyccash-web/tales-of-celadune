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
        elif isinstance(kind, tuple):
            # ('up', dy): a copy of a lower part stacked dy higher (the silo's
            # second section). Textured like the part below; faces turned
            # south take the back view, so the door isn't repeated.
            dy = kind[1]
            v = max(vlist, key=lambda v: np.dot(n, NORMAL[v.dirn]) * (0.98 if v.dirn == 'T' else 1))
            flip = v.dirn == 'S'
            if flip: v = views['N']
            uvs = []
            for p in (a, b, c):
                q = np.array([-p[0], p[1] - dy, -p[2]]) if flip else np.array([p[0], p[1] - dy, p[2]])
                px, py = v.px(q)
                uvs.append(((px - x0) / W, (py - y0) / H))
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
def house(name, file, kind, s, depth_mul=1.0, t_frac=0.13):
    """A gable-ended house (door in the south gable, ridge running north-south):
    walls whose front and back are pentagons (pointed at the top), and a thick
    thatched roof sitting on them that overhangs the front, back and sides.
    (Only kind 'gable' is built this way; every farm model uses it.)"""
    m = M[file]; img = Image.open(SRC + file + '.png')
    f, e, b, w = m[0], m[1], m[2], m[3]            # front(S), right(E), back(N), left(W)
    def vs(o):                                     # world units per px for a view (match its height to the front's)
        return (f['ground'] - f['ridge']) * s / (o['ground'] - o['ridge'])
    Hr = (f['ground'] - f['ridge']) * s            # top of the ridge
    Ee = (f['ground'] - f['eave']) * s             # bottom edge of the thatch at the eaves
    across = (f['wr'] - f['wl']) * s / 2           # half width (x), wall to wall
    along = ((e['wr'] - e['wl']) * vs(e) + (w['wr'] - w['wl']) * vs(w)) / 4 * depth_mul   # half depth (z)
    o_ac = ((f['wl'] - f['rl']) + (f['rr'] - f['wr'])) / 2 * s                 # side overhang
    o_al = ((e['wl'] - e['rl']) + (e['rr'] - e['wr'])) / 2 * vs(e)             # front/back overhang
    A, B = across + o_ac, along + max(o_al, across * 0.12)
    tv = Hr * t_frac                               # roof thickness (vertical)
    Hp = Hr - tv                                   # gable point = underside of the roof at the ridge
    k = (Hp - Ee) / A                              # roof pitch (rise per unit across)
    Hw = Ee + k * o_ac                             # top of the side walls
    und = lambda x: Hp - k * abs(x)                # underside of the roof
    top = lambda x: und(x) + tv
    mesh = Mesh()
    Q = lambda *p: mesh.quad(*p[:4], kind=p[4])
    T3 = lambda a, b_, c, kd: mesh.tri(a, b_, c, kd)
    # side walls (x = +-across) up to Hw
    Q((across, 0, -along), (across, 0, along), (across, Hw, along), (across, Hw, -along), 'wallE')
    Q((-across, 0, -along), (-across, 0, along), (-across, Hw, along), (-across, Hw, -along), 'wallW')
    # front and back walls: a rectangle up to Hw and the gable triangle above it
    Q((-across, 0, along), (across, 0, along), (across, Hw, along), (-across, Hw, along), 'wallS')
    Q((-across, 0, -along), (across, 0, -along), (across, Hw, -along), (-across, Hw, -along), 'wallN')
    T3((-across, Hw, along), (across, Hw, along), (0, Hp, along), 'gableS')
    T3((-across, Hw, -along), (across, Hw, -along), (0, Hp, -along), 'gableN')
    # the roof: two thick slabs meeting at the ridge
    for su in (1, -1):
        X = su * A
        Q((X, top(A), -B), (X, top(A), B), (0, Hp + tv, B), (0, Hp + tv, -B), 'top')      # thatch
        Q((X, und(A), -B), (X, und(A), B), (0, Hp, B), (0, Hp, -B), 'dark')               # underside
        Q((X, und(A), -B), (X, und(A), B), (X, top(A), B), (X, top(A), -B), 'edgeE' if su > 0 else 'edgeW')
        for sw in (1, -1):
            Z = sw * B
            Q((X, und(A), Z), (X, top(A), Z), (0, Hp + tv, Z), (0, Hp, Z), 'endS' if sw > 0 else 'endN')
    # textures
    tb = V[file][4]                                # the top view's box
    def wall(o, d, lo, hi):                        # a wall: ground .. Hw -> ground .. the eave row
        return View(d, (lo, hi, o['wl'] + 2, o['wr'] - 2), [(0, o['ground']), (Hw, o['eave'] + 2)])
    def gable(o, d):                               # gable boards: the upper part of the side wall, stretched
        c0, c1 = o['wl'] + 0.18 * (o['wr'] - o['wl']), o['wr'] - 0.18 * (o['wr'] - o['wl'])
        return View(d, (-across, across, c0, c1), [(Hw, o['eave'] + 0.66 * (o['ground'] - o['eave'])), (Hp, o['eave'] + 12)])
    def edge(o, d):                                # the thatch edge along the eaves, from a side view
        pxv = vs(o)
        return View(d, (-B, B, o['rl'] + 2, o['rr'] - 2), [(und(A), o['eave'] - 1), (top(A), o['eave'] - 1 - tv / pxv * 0.8)])
    def end(o, d):                                 # the roof's ends, from the front/back view
        return View(d, (-A, A, o['rl'] + 2, o['rr'] - 2), [(und(A), o['eave'] - 1), (Hp + tv, o['ridge'] + 2)])
    views = {
        'wallS': wall(f, 'S', -across, across), 'wallN': wall(b, 'N', -across, across),
        'wallE': wall(e, 'E', -along, along), 'wallW': wall(w, 'W', -along, along),
        'gableS': gable(e, 'S'), 'gableN': gable(w, 'N'),
        'top': View('T', (-A, A, tb[0] + 2, tb[2] - 2), (-B, B, tb[1] + 2, tb[3] - 2)),
        'edgeE': edge(e, 'E'), 'edgeW': edge(w, 'W'),
        'endS': end(f, 'S'), 'endN': end(b, 'N'),
    }
    # face outward (from the middle of the house); undersides face down
    fixed = []
    for a_, b_, c_, kd in mesh.tris:
        n = np.cross(b_ - a_, c_ - a_); cen = (a_ + b_ + c_) / 3
        out = np.array([0, -1.0, 0]) if kd == 'dark' else (np.array([0, 1.0, 0]) if kd == 'top' else cen - np.array([0, Hw * 0.5, 0]))
        if kd == 'top': out = np.array([np.sign(cen[0]) * 0.5, 1.0, 0])
        if np.dot(n, out) < 0: b_, c_ = c_, b_
        fixed.append((a_, b_, c_, kd))
    mesh.tris = fixed
    info = export(mesh, views, img, name, (0, 0, img.size[0], img.size[1]))
    info.update(foot=[round(-across), round(-along), round(across), round(along)], door=[0, round(along)], height=round(Hr))
    print(name, info)
    return info

class FnView:
    """A 'view' that maps a 3D point straight to atlas pixels with a function."""
    def __init__(s, f): s.dirn = 'S'; s.f = f; s.roof = None
    def px(s, p): return s.f(p)

FACETS = os.environ.get('D3_FACETS', HERE + 'facets/')
if not FACETS.endswith('/'): FACETS += '/'

def facet_house(name, folder, width, depth_mul=1.1, t_frac=0.10):
    """A cottage built from Danny's flat face textures (2026-12-30): two
    pentagonal gable walls (front with the door, rear), two side walls, and a
    thick roof whose two slopes are the two thatch planes. `width` = the
    front wall's width in map px; everything else follows the textures'
    proportions (depth from the side walls, x depth_mul)."""
    KEYS = ('front', 'rear', 'left_side', 'right_side', 'roof_top_left', 'roof_top_right')
    tiles = {k: Image.open(FACETS + f'{folder}/{folder}_{k}.png').convert('RGBA') for k in KEYS}
    # pack the six tiles into one atlas (2 x 3 grid)
    cw = max(t.size[0] for t in tiles.values()) + 8; ch = max(t.size[1] for t in tiles.values()) + 8
    atlas = Image.new('RGBA', (cw * 2, ch * 3 + 16), (0, 0, 0, 0))
    box = {}
    for i, k in enumerate(KEYS):
        ox, oy = (i % 2) * cw + 4, (i // 2) * ch + 4
        atlas.paste(tiles[k], (ox, oy))
        a = np.array(tiles[k])[..., 3] > 128; ys, xs = np.where(a)
        box[k] = (ox + xs.min() + 1, oy + ys.min() + 1, ox + xs.max() - 1, oy + ys.max() - 1)   # L, T, R, B
    fa = np.array(tiles['front'])[..., 3] > 128; ys, xs = np.where(fa)
    Wp = xs.max() - xs.min(); top, bot = ys.min(), ys.max()
    eave = next(y for y in range(top, bot + 1) if fa[y].sum() > 0.97 * Wp)
    sc = width / Wp                                 # map px per texture px
    across = width / 2
    He, Hp = (bot - eave) * sc, (bot - top) * sc
    sb = box['left_side']
    along = (sb[2] - sb[0]) * (He / (sb[3] - sb[1])) / 2 * depth_mul
    o_ac, o_al = across * 0.13, along * 0.09
    A, B = across + o_ac, along + o_al
    k = (Hp - He) / across
    tv = Hp * t_frac
    und = lambda x: Hp - k * abs(x)
    top_ = lambda x: und(x) + tv
    m = Mesh()
    Q = lambda a, b, c, d, kd: m.quad(a, b, c, d, kd)
    # walls: the gables are pentagons (a rectangle up to the eave, a triangle to the point)
    for z, kd in ((along, 'front'), (-along, 'rear')):
        Q((-across, 0, z), (across, 0, z), (across, He, z), (-across, He, z), kd)
        m.tri((-across, He, z), (across, He, z), (0, Hp, z), kd)
    Q((-across, 0, -along), (-across, 0, along), (-across, He, along), (-across, He, -along), 'left_side')
    Q((across, 0, -along), (across, 0, along), (across, He, along), (across, He, -along), 'right_side')
    # the roof: two thick slabs sitting on the walls, overhanging all round
    for su, kd in ((-1, 'roof_top_left'), (1, 'roof_top_right')):
        X = su * A
        Q((X, top_(A), -B), (X, top_(A), B), (0, Hp + tv, B), (0, Hp + tv, -B), kd)
        Q((X, und(A), -B), (X, und(A), B), (0, Hp, B), (0, Hp, -B), 'dark')
        Q((X, und(A), -B), (X, und(A), B), (X, top_(A), B), (X, top_(A), -B), kd + '_edge')
        for Z in (B, -B):
            Q((X, und(A), Z), (X, top_(A), Z), (0, Hp + tv, Z), (0, Hp, Z), kd + '_end')
    L_ = lambda v, lo, hi, a, b: a + (v - lo) / (hi - lo) * (b - a)
    def wallmap(kd, hlo, hhi, coord):              # horizontal coord -> L..R, height 0..top -> bottom..top row
        L, T, R, Bt = box[kd]
        ytop = Hp if kd in ('front', 'rear') else He
        return FnView(lambda p: (L_(coord(p), hlo, hhi, L, R), L_(p[1], 0, ytop, Bt, T)))
    def roofmap(kd, zsign):                         # along the ridge -> L..R, eave .. ridge -> bottom .. top row
        L, T, R, Bt = box[kd]
        return FnView(lambda p: (L_(p[2] * zsign, -B, B, L, R), L_(abs(p[0]), A, 0, Bt, T)))
    def edgemap(kd, zsign):                         # the thick eave edge: the thatch's last rows
        L, T, R, Bt = box[kd]
        return FnView(lambda p: (L_(p[2] * zsign, -B, B, L, R), L_(p[1], und(A), top_(A), Bt, Bt - 26)))
    def endmap(kd):                                 # the roof's cut ends: a strip of thatch along the slope
        L, T, R, Bt = box[kd]
        return FnView(lambda p: (L + 4 + (p[1] - und(p[0])) / tv * 24, L_(abs(p[0]), A, 0, Bt, T)))
    # Seen from outside: the front's left is -x, the rear's left is +x, the
    # left (west) wall's left is north (-z), the right (east) wall's left is south.
    views = {
        'front': wallmap('front', -across, across, lambda p: p[0]),
        'rear': wallmap('rear', across, -across, lambda p: p[0]),
        'left_side': wallmap('left_side', -along, along, lambda p: p[2]),
        'right_side': wallmap('right_side', along, -along, lambda p: p[2]),
        'roof_top_left': roofmap('roof_top_left', 1), 'roof_top_right': roofmap('roof_top_right', -1),
        'roof_top_left_edge': edgemap('roof_top_left', 1), 'roof_top_right_edge': edgemap('roof_top_right', -1),
        'roof_top_left_end': endmap('roof_top_left'), 'roof_top_right_end': endmap('roof_top_right'),
    }
    fixed = []
    for a_, b_, c_, kd in m.tris:
        n = np.cross(b_ - a_, c_ - a_); cen = (a_ + b_ + c_) / 3
        if kd == 'dark': out = np.array([0, -1.0, 0])
        elif kd in ('roof_top_left', 'roof_top_right'): out = np.array([np.sign(cen[0]) * 0.5, 1.0, 0])
        else: out = cen - np.array([0, He * 0.5, 0])
        if np.dot(n, out) < 0: b_, c_ = c_, b_
        fixed.append((a_, b_, c_, kd))
    m.tris = fixed
    info = export(m, views, atlas, name, (0, 0, atlas.size[0], atlas.size[1]))
    # where the painted door is, as a share of the width from the middle
    door = {'player_cottage': 0.17, 'tuckwell_cottage': -0.14, 'brenna_cottage': -0.05, 'mirelle_farmhouse': -0.01}.get(folder, 0)
    info.update(foot=[round(-across), round(-along), round(across), round(along)], door=[round(door * width), round(along)], height=round(Hp + tv))
    print(name, info)
    return info

models = {}
# 2026-12-30: the four homes come from Danny's face textures (Celadune_D3_
# Cottage_Facets.zip, unzipped into tools/models/farm/facets/ or D3_FACETS).
# Mirelle's farmhouse is ~20% wider than the cottages, as its README asks.
models['mirelle_farmhouse'] = facet_house('mirelle_farmhouse', 'mirelle_farmhouse', 280)
models['tuckwell_cottage'] = facet_house('tuckwell_cottage', 'tuckwell_cottage', 230)
models['brenna_cottage'] = facet_house('brenna_cottage', 'brenna_cottage', 230)
models['player_cottage'] = facet_house('player_cottage', 'player_cottage', 230)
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
    # 2026-12-29 (Danny): twice as tall: a second plank section on top of the
    # first, then the roof
    dy = He - hb
    m.cyl(0, 0, r, He, He + dy, 32, kind=('up', dy))
    He += dy; Hr += dy
    m.cyl(0, 0, rr, He - 6, He, 32, kind=('up', dy))          # roof rim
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
    if isinstance(k, tuple):
        if np.dot(n, np.array([cen[0], 0, cen[2]])) < 0: b, c = c, b
        return (a, b, c, k)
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
        m.quad(P(R, Hring, a0), P(R, Hring, a1), P(Ri, Hring, a1), P(Ri, Hring, a0), 'ring')
        m.tri((0, Hring * 0.7, 0), P(Ri, Hring * 0.7, a0), P(Ri, Hring * 0.7, a1), 'ring')
        m.quad(P(Ri, Hring * 0.7, a1), P(Ri, Hring * 0.7, a0), P(Ri, Hring, a0), P(Ri, Hring, a1), 'inner')   # faces the middle
        m.quad(P(R, 0.5, a1), P(R, 0.5, a0), P(Ri, 0.5, a0), P(Ri, 0.5, a1), 'dark')
    # posts, beam and bucket (boxes; each face takes the view that looks at it)
    pw_, pd = 44 * s, 52 * s
    ctr = vw['S'].hmap[2] + 100 / s       # ring centre px in the front view
    top = (g - 40) * s
    for px0, px1 in ((68, 112), (380, 425)):
        xa, xb = (px0 - ctr) * s, (px1 - ctr) * s
        m.box(xa, 0, -pd / 2, xb, top, pd / 2)
    m.box((54 - ctr) * s, (g - 110) * s, -20 * s, (446 - ctr) * s, (g - 62) * s, 20 * s)
    m.cyl((205 - ctr) * s, 0, 38 * s, (g - 265) * s, (g - 185) * s, 14, top=True)
    bx_ = (205 - ctr) * s
    for i in range(14):                     # bucket bottom
        a0, a1 = 2 * math.pi * i / 14, 2 * math.pi * (i + 1) / 14
        yb = (g - 265) * s
        m.tri((bx_, yb, 0), (bx_ + 38 * s * math.sin(a1), yb, 38 * s * math.cos(a1)), (bx_ + 38 * s * math.sin(a0), yb, 38 * s * math.cos(a0)), 'dark')
    # The top view: the ring's real centre and radius (the box also holds the
    # crank, which threw the old centre off by ~25 px). The beam, rope and
    # bucket painted across it are wiped (each covered pixel takes the one a
    # quarter turn round, which is clean stone or water), since they're
    # modelled separately.
    tx0, ty0 = V[file][4][0], V[file][4][1]
    cxp, cyp, rpx = tx0 + 192, ty0 + 180.5, 180.0
    arr = np.array(img.convert('RGBA'))
    yy, xx = np.mgrid[0:arr.shape[0], 0:arr.shape[1]]
    dx, dy = xx - cxp, yy - cyp
    inring = dx * dx + dy * dy < (rpx - 2) ** 2
    mask = inring & (((dy > -40) & (dy < 27)) | ((dy >= 27) & (dy < 75) & (np.abs(dx + 0) < 55)))
    sx = np.clip(np.round(cxp - dy).astype(int), 0, arr.shape[1] - 1)
    sy = np.clip(np.round(cyp + dx).astype(int), 0, arr.shape[0] - 1)
    rot = mask & ~mask[sy, sx]
    arr[rot] = arr[sy[rot], sx[rot]]
    # the middle (still covered after a quarter turn): plain water from above the beam
    mid = mask & ~rot
    sy2 = np.clip(np.round(cyp - np.abs(dy) - 45).astype(int), 0, arr.shape[0] - 1)
    arr[mid] = arr[sy2[mid], xx[mid]]
    # The cleaned top view goes in an empty corner of the sheet; the beam,
    # posts and bucket keep the original (their tops are painted there).
    bw, bh = int(2 * rpx + 8), int(2 * rpx + 8)
    clean = Image.fromarray(arr).crop((int(cxp - rpx - 4), int(cyp - rpx - 4), int(cxp - rpx - 4) + bw, int(cyp - rpx - 4) + bh))
    img = img.convert('RGBA'); px0, py0 = img.size[0] - bw - 4, img.size[1] - bh - 4
    img.paste(clean, (px0, py0))
    views = {d: vw[d] for d in 'SENW'}
    views['T'] = TopView(t['cx'], t['cy'], t['r'], R * 1.25)                      # beam/post/bucket tops
    views['ring'] = TopView(px0 + rpx + 4, py0 + rpx + 4, rpx, R)               # the stone rim and the water
    # the inside of the ring: stone from the back view, seen through the opening
    views['inner'] = vw['N']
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
