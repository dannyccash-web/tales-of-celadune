# Builds Millmere's (D2) 3D models from Danny's face textures
# (Celadune_D2_Village_Assets, 2026-12-30): eleven houses and shops, the
# two-tier temple, a chimney, the dock, three headstones and a hedge.
# Writes assets/models/village/<name>.glb and tools/models/village/metrics.json
# (sizes the layout script needs: half extents, eave/peak heights, roof slope,
# where the painted door is).
#
#   python3 tools/models/village/build_village.py [out_dir]
#
# Two kinds of building, as Danny's README describes them:
#   'eave'  - the gray slate houses and the temple's lower tier: the front and
#             rear walls are rectangles (the door is under the eaves), the left
#             and right walls are pentagons; the ridge runs left-right.
#   'gable' - the orange houses, the wooden shack and the temple's upper tier:
#             the front and rear walls are pentagons, the sides rectangles; the
#             ridge runs front-back (like the farm's cottages).
# Every model faces +z (south) with its door; the layout turns them.
import os, io, json, math, struct, sys
import numpy as np
from PIL import Image
from scipy import ndimage

HERE = os.path.dirname(os.path.abspath(__file__)) + '/'
FACETS = HERE + 'facets/'
OUT = sys.argv[1] if len(sys.argv) > 1 else HERE + '../../../assets/models/village/'
if not OUT.endswith('/'): OUT += '/'
os.makedirs(OUT, exist_ok=True)

# ------------------------------------------------------------------ helpers --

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
    out[~(wacc > 1e-4)] = (60, 50, 40)
    return Image.fromarray(out)

class Mesh:
    def __init__(self): self.tris = []   # (p0, p1, p2, kind)
    def tri(self, a, b, c, kind=None): self.tris.append((np.array(a, float), np.array(b, float), np.array(c, float), kind))
    def quad(self, a, b, c, d, kind=None): self.tri(a, b, c, kind); self.tri(a, c, d, kind)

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
    g = dict(asset=dict(version='2.0', generator='celadune village props'), scene=0, scenes=[dict(nodes=[0])],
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

def export(mesh, uvfn, atlas, name, out_fn=None):
    """uvfn(kind, point) -> atlas pixel (x, y). Faces turned so their normal
    points along out_fn(centre, kind) (default: away from the middle)."""
    tex = bleed(atlas)
    W, H = tex.size
    t = np.array(tex); t[-8:, -8:] = (40, 32, 26); tex = Image.fromarray(t)   # the dark patch
    pos, nrm, uv = [], [], []
    for a, b, c, kind in mesh.tris:
        n = np.cross(b - a, c - a); ln = np.linalg.norm(n)
        if ln < 1e-9: continue
        n /= ln
        cen = (a + b + c) / 3
        out = out_fn(cen, kind) if out_fn else cen
        if out is not None and np.dot(n, out) < 0: b, c = c, b; n = -n
        for p in (a, b, c):
            if kind == 'dark': px, py = W - 4, H - 4
            else: px, py = uvfn(kind, p)
            pos.append(p); nrm.append(n); uv.append((px / W, py / H))
    pos = np.array(pos, np.float32); nrm = np.array(nrm, np.float32); uv = np.clip(np.array(uv, np.float32), 0, 1)
    buf = io.BytesIO(); tex.save(buf, 'JPEG', quality=86)
    write_glb(OUT + name + '.glb', pos, nrm, uv, buf.getvalue(), name)
    return dict(min=[round(float(v), 1) for v in pos.min(0)], max=[round(float(v), 1) for v in pos.max(0)], tris=len(pos) // 3)

class Atlas:
    """Tiles packed side by side, two to a row."""
    def __init__(self, tiles):
        cw = max(t.size[0] for t in tiles.values()) + 8; ch = max(t.size[1] for t in tiles.values()) + 8
        rows = (len(tiles) + 1) // 2
        self.img = Image.new('RGBA', (cw * 2, ch * rows + 16), (0, 0, 0, 0))
        self.box = {}
        for i, (k, t) in enumerate(tiles.items()):
            ox, oy = (i % 2) * cw + 4, (i // 2) * ch + 4
            self.img.paste(t, (ox, oy))
            a = np.array(t)[..., 3] > 128; ys, xs = np.where(a)
            self.box[k] = (ox + xs.min() + 1, oy + ys.min() + 1, ox + xs.max() - 1, oy + ys.max() - 1)   # L, T, R, B

def shape(t):
    """A wall tile's width, height and the height of its rectangle part (the eave)."""
    a = np.array(t)[..., 3] > 128; ys, xs = np.where(a)
    W = xs.max() - xs.min(); top, bot = ys.min(), ys.max()
    eave = next(y for y in range(top, bot + 1) if a[y].sum() > 0.97 * W)
    return W, bot - top, bot - eave

L_ = lambda v, lo, hi, a, b: a + (v - lo) / (hi - lo) * (b - a)
KEYS = ('front', 'rear', 'left_side', 'right_side', 'roof_top_left', 'roof_top_right')
def tiles_of(folder):
    return {k: Image.open(FACETS + f'd2_{folder}/d2_{folder}_{k}.png').convert('RGBA') for k in KEYS}

# --------------------------------------------------------------- buildings --

def natural_depth(tiles, kind, width):
    """The depth (along z) that keeps the side walls in the textures' own
    proportions for a building `width` wide (2026-12-31, Danny: no stretching)."""
    if kind == 'gable':
        Wp, _, He_t = shape(tiles['front']); He = He_t * width / Wp
        sW, sH, _ = shape(tiles['left_side']); return sW * He / sH
    Wf, Hf, _ = shape(tiles['front']); He = Hf * width / Wf
    sW, _, sHe = shape(tiles['left_side']); return sW * He / sHe

def building(m, box, tiles, kind, width, depth=None, yb=0.0, pre='', t_frac=0.06, hmul=1.0):
    """Add one building to mesh m. width = along x (the front), depth = along z
    (None = the depth that keeps the textures' proportions).
    Returns (uv function, metrics). Kinds and texture names are prefixed with
    `pre` so two buildings (the temple's tiers) can share one atlas."""
    if depth is None: depth = natural_depth(tiles, kind, width)
    hx, hz = width / 2, depth / 2
    if kind == 'gable':
        Wp, Hp_t, He_t = shape(tiles['front'])
        sc = width / Wp
        He, Hp = He_t * sc, Hp_t * sc
        span = hx                       # half the gable's width
    else:
        Wf, Hf, _ = shape(tiles['front'])
        Wp, Hp_t, He_t = shape(tiles['left_side'])
        He = Hf * width / Wf
        Hp = He * Hp_t / He_t
        span = hz
    He, Hp = He * hmul, Hp * hmul       # (the temple's upper tier is drawn taller)
    k = (Hp - He) / span                # roof slope
    tv = Hp * t_frac                    # roof thickness
    und = lambda r: yb + Hp - k * abs(r)
    top = lambda r: und(r) + tv
    E = lambda h: yb + h
    P_ = lambda kd: kd if kd == 'dark' else pre + kd
    Q = lambda a, b, c, d, kd: m.quad(a, b, c, d, P_(kd))
    T = lambda a, b, c, kd: m.tri(a, b, c, P_(kd))
    views = {}
    if kind == 'gable':
        A, B = hx * 1.10, hz * 1.07     # roof overhang
        for z, kd in ((hz, 'front'), (-hz, 'rear')):
            Q((-hx, E(0), z), (hx, E(0), z), (hx, E(He), z), (-hx, E(He), z), kd)
            T((-hx, E(He), z), (hx, E(He), z), (0, E(Hp), z), kd)
        Q((-hx, E(0), -hz), (-hx, E(0), hz), (-hx, E(He), hz), (-hx, E(He), -hz), 'left_side')
        Q((hx, E(0), -hz), (hx, E(0), hz), (hx, E(He), hz), (hx, E(He), -hz), 'right_side')
        for su, kd in ((-1, 'roof_top_left'), (1, 'roof_top_right')):
            X = su * A
            Q((X, top(A), -B), (X, top(A), B), (0, top(0), B), (0, top(0), -B), kd)
            Q((X, und(A), -B), (X, und(A), B), (0, und(0), B), (0, und(0), -B), 'dark')
            Q((X, und(A), -B), (X, und(A), B), (X, top(A), B), (X, top(A), -B), kd + '_edge')
            for Z in (B, -B):
                Q((X, und(A), Z), (X, top(A), Z), (0, top(0), Z), (0, und(0), Z), kd + '_end')
        def wall(kd, hlo, hhi, coord, ytop):
            Lb, Tb, Rb, Bb = box[pre + kd]
            return lambda p: (L_(coord(p), hlo, hhi, Lb, Rb), L_(p[1] - yb, 0, ytop, Bb, Tb))
        def roof(kd, zs):
            Lb, Tb, Rb, Bb = box[pre + kd]
            return lambda p: (L_(p[2] * zs, -B, B, Lb, Rb), L_(abs(p[0]), A, 0, Bb, Tb))
        def edge(kd, zs):
            Lb, Tb, Rb, Bb = box[pre + kd]
            return lambda p: (L_(p[2] * zs, -B, B, Lb, Rb), L_(p[1], und(A), top(A), Bb, Bb - 14))
        def end(kd):
            Lb, Tb, Rb, Bb = box[pre + kd]
            return lambda p: (Lb + 4 + (p[1] - und(p[0])) / tv * 12, L_(abs(p[0]), A, 0, Bb, Tb))
        views.update({
            'front': wall('front', -hx, hx, lambda p: p[0], Hp), 'rear': wall('rear', hx, -hx, lambda p: p[0], Hp),
            'left_side': wall('left_side', -hz, hz, lambda p: p[2], He), 'right_side': wall('right_side', hz, -hz, lambda p: p[2], He),
            'roof_top_left': roof('roof_top_left', 1), 'roof_top_right': roof('roof_top_right', -1),
            'roof_top_left_edge': edge('roof_top_left', 1), 'roof_top_right_edge': edge('roof_top_right', -1),
            'roof_top_left_end': end('roof_top_left'), 'roof_top_right_end': end('roof_top_right')})
        roof_out = lambda c: np.array([np.sign(c[0]) * 0.5, 1.0, 0])
    else:
        A, B = hx * 1.07, hz * 1.10
        Q((-hx, E(0), hz), (hx, E(0), hz), (hx, E(He), hz), (-hx, E(He), hz), 'front')
        Q((-hx, E(0), -hz), (hx, E(0), -hz), (hx, E(He), -hz), (-hx, E(He), -hz), 'rear')
        for x, kd in ((-hx, 'left_side'), (hx, 'right_side')):
            Q((x, E(0), -hz), (x, E(0), hz), (x, E(He), hz), (x, E(He), -hz), kd)
            T((x, E(He), -hz), (x, E(He), hz), (x, E(Hp), 0), kd)
        # front slope = roof_top_left, rear = roof_top_right
        for su, kd in ((1, 'roof_top_left'), (-1, 'roof_top_right')):
            Z = su * B
            Q((-A, top(B), Z), (A, top(B), Z), (A, top(0), 0), (-A, top(0), 0), kd)
            Q((-A, und(B), Z), (A, und(B), Z), (A, und(0), 0), (-A, und(0), 0), 'dark')
            Q((-A, und(B), Z), (A, und(B), Z), (A, top(B), Z), (-A, top(B), Z), kd + '_edge')
            for X in (A, -A):
                Q((X, und(B), Z), (X, top(B), Z), (X, top(0), 0), (X, und(0), 0), kd + '_end')
        def wall(kd, hlo, hhi, coord, ytop):
            Lb, Tb, Rb, Bb = box[pre + kd]
            return lambda p: (L_(coord(p), hlo, hhi, Lb, Rb), L_(p[1] - yb, 0, ytop, Bb, Tb))
        def roof(kd, xs):
            Lb, Tb, Rb, Bb = box[pre + kd]
            return lambda p: (L_(p[0] * xs, -A, A, Lb, Rb), L_(abs(p[2]), B, 0, Bb, Tb))
        def edge(kd, xs):
            Lb, Tb, Rb, Bb = box[pre + kd]
            return lambda p: (L_(p[0] * xs, -A, A, Lb, Rb), L_(p[1], und(B), top(B), Bb, Bb - 14))
        def end(kd):
            Lb, Tb, Rb, Bb = box[pre + kd]
            return lambda p: (Lb + 4 + (p[1] - und(p[2])) / tv * 12, L_(abs(p[2]), B, 0, Bb, Tb))
        views.update({
            'front': wall('front', -hx, hx, lambda p: p[0], He), 'rear': wall('rear', hx, -hx, lambda p: p[0], He),
            'left_side': wall('left_side', -hz, hz, lambda p: p[2], Hp), 'right_side': wall('right_side', hz, -hz, lambda p: p[2], Hp),
            'roof_top_left': roof('roof_top_left', 1), 'roof_top_right': roof('roof_top_right', -1),
            'roof_top_left_edge': edge('roof_top_left', 1), 'roof_top_right_edge': edge('roof_top_right', -1),
            'roof_top_left_end': end('roof_top_left'), 'roof_top_right_end': end('roof_top_right')})
        roof_out = lambda c: np.array([0, 1.0, np.sign(c[2]) * 0.5])
    views = {pre + k: v for k, v in views.items()}
    def out(c, kd):
        if kd == 'dark': return np.array([0, -1.0, 0])
        if kd in (pre + 'roof_top_left', pre + 'roof_top_right'): return roof_out(c)
        return c - np.array([0, yb + He * 0.5, 0])
    metrics = dict(kind=kind, hx=round(float(hx), 1), hz=round(float(hz), 1), He=round(float(He), 1), Hp=round(float(Hp), 1), k=round(float(k), 4), tv=round(float(tv), 1), yb=round(float(yb), 1))
    return views, out, metrics

def single(name, folder, kind, width, door, wmul=1.0, hmul=1.0):
    """wmul/hmul: wider/lower than the textures' own proportions (the depth
    stays what the unwidened width gives)."""
    tiles = tiles_of(folder)
    at = Atlas(tiles)
    m = Mesh()
    depth = natural_depth(tiles, kind, width)
    width = width * wmul
    views, out, met = building(m, at.box, tiles, kind, width, depth, hmul=hmul)
    info = export(m, lambda kd, p: views[kd](p), at.img, name, out)
    met.update(info, door=round(float(door * width), 1), height=round(info['max'][1], 1))
    return met

def temple(name, W=300):
    """The two-tier temple at the textures' own proportions (2026-12-31): the
    upper tier is not stretched any more; it stands higher instead, its walls
    starting inside the lower roof where its ends meet it, wide enough that
    its eaves clear the lower ridge."""
    lo, up = tiles_of('temple_lower'), tiles_of('temple_upper')
    tiles = {**{'lo_' + k: v for k, v in lo.items()}, **{'up_' + k: v for k, v in up.items()}}
    at = Atlas(tiles)
    m = Mesh()
    v1, o1, met = building(m, at.box, lo, 'eave', W, pre='lo_')
    Wf, Hf, _ = shape(up['front']); Wp_, Hp_t, He_t = shape(up['front'])
    wu = 0.48 * W
    while True:
        du = natural_depth(up, 'gable', wu)
        Heu = He_t * wu / Wp_
        yb = met['Hp'] - met['k'] * du / 2 - 4          # the lower roof where the upper tier's ends meet it
        if yb + Heu > met['Hp'] + 0.18 * Heu: break    # its eaves stand clear of the lower ridge
        wu += 4
    v2, o2, m2 = building(m, at.box, up, 'gable', wu, yb=yb, pre='up_')
    views = {**v1, **v2}
    out = lambda c, kd: (o2 if kd.startswith('up_') or kd == 'dark' and c[1] > met['Hp'] + 5 else o1)(c, kd)
    info = export(m, lambda kd, p: views[kd](p), at.img, name, out)
    met.update(info, door=0, height=round(info['max'][1], 1), upper=m2)
    return met

# ---------------------------------------------------------------- the rest --

def chimney():
    """A unit chimney: x, z in -0.5..0.5, y 0..1 (the layout scales it)."""
    keys = ('front', 'rear', 'left_side', 'right_side', 'top')
    tiles = {k: Image.open(FACETS + f'd2_chimney/d2_chimney_{k}.png').convert('RGBA') for k in keys}
    at = Atlas(tiles)
    m = Mesh()
    m.quad((-.5, 0, .5), (.5, 0, .5), (.5, 1, .5), (-.5, 1, .5), 'front')
    m.quad((.5, 0, -.5), (-.5, 0, -.5), (-.5, 1, -.5), (.5, 1, -.5), 'rear')
    m.quad((-.5, 0, -.5), (-.5, 0, .5), (-.5, 1, .5), (-.5, 1, -.5), 'left_side')
    m.quad((.5, 0, .5), (.5, 0, -.5), (.5, 1, -.5), (.5, 1, .5), 'right_side')
    m.quad((-.5, 1, .5), (.5, 1, .5), (.5, 1, -.5), (-.5, 1, -.5), 'top')
    def uvf(kd, p):
        Lb, Tb, Rb, Bb = at.box[kd]
        if kd == 'top': return L_(p[0], -.5, .5, Lb, Rb), L_(p[2], -.5, .5, Tb, Bb)
        h = {'front': p[0], 'rear': -p[0], 'left_side': p[2], 'right_side': -p[2]}[kd]
        return L_(h, -.5, .5, Lb, Rb), L_(p[1], 0, 1, Bb, Tb)
    return export(m, uvf, at.img, 'd2_chimney', lambda c, kd: c - np.array([0, 0.5, 0]))

def dock():
    """The dock: a plank deck just above the ground (people walk on it) with
    round posts. Length along z (shore end at -z), 1 unit = 1 map px."""
    keys = ('deck_top', 'left_side', 'right_side', 'shore_end', 'lake_end')
    tiles = {k: Image.open(FACETS + f'd2_wooden_dock/d2_wooden_dock_{k}.png').convert('RGBA') for k in keys}
    at = Atlas(tiles)
    m = Mesh()
    hw, hl, y = 58, 98, 5
    m.quad((-hw, y, hl), (hw, y, hl), (hw, y, -hl), (-hw, y, -hl), 'deck_top')
    m.quad((-hw, -6, -hl), (-hw, -6, hl), (-hw, y, hl), (-hw, y, -hl), 'left_side')
    m.quad((hw, -6, hl), (hw, -6, -hl), (hw, y, -hl), (hw, y, hl), 'right_side')
    m.quad((-hw, -6, hl), (hw, -6, hl), (hw, y, hl), (-hw, y, hl), 'lake_end')
    m.quad((hw, -6, -hl), (-hw, -6, -hl), (-hw, y, -hl), (hw, y, -hl), 'shore_end')
    posts = [(-hw, -hl), (hw, -hl), (-hw, hl), (hw, hl), (-hw, 0), (hw, 0)]
    for (px, pz) in posts:
        r, n = 10, 10
        for i in range(n):
            a0, a1 = 2 * math.pi * i / n, 2 * math.pi * (i + 1) / n
            p0 = (px + r * math.sin(a0), -8, pz + r * math.cos(a0)); p1 = (px + r * math.sin(a1), -8, pz + r * math.cos(a1))
            m.quad(p0, p1, (p1[0], 34, p1[2]), (p0[0], 34, p0[2]), ('post', i / n, (i + 1) / n, p0, p1))
        for i in range(n):
            a0, a1 = 2 * math.pi * i / n, 2 * math.pi * (i + 1) / n
            m.tri((px, 34, pz), (px + r * math.sin(a0), 34, pz + r * math.cos(a0)), (px + r * math.sin(a1), 34, pz + r * math.cos(a1)), 'posttop')
    # posts take the end post of the side texture (its left 14%)
    Lb, Tb, Rb, Bb = at.box['left_side']
    pl, pr = Lb + 4, Lb + (Rb - Lb) * 0.12
    def uvf(kd, p):
        if isinstance(kd, tuple):
            ang = math.atan2(p[0] - kd[3][0] + 1e-9, p[2] - kd[3][2] + 1e-9)
            return L_(abs(math.sin(ang)), 0, 1, pl, pr), L_(p[1], -8, 34, Bb, Tb)
        if kd == 'posttop': return (pl + pr) / 2, Tb + 6
        L2, T2, R2, B2 = at.box[kd]
        if kd == 'deck_top': return L_(p[0], -hw, hw, L2, R2), L_(p[2], -hl, hl, T2, B2)
        h = {'left_side': p[2], 'right_side': -p[2], 'lake_end': p[0], 'shore_end': -p[0]}[kd]
        span = hl if kd in ('left_side', 'right_side') else hw
        return L_(h, -span, span, L2, R2), L_(p[1], -6, y, B2, (B2 + T2) / 2)
    def out(c, kd):
        if isinstance(kd, tuple):   # a post: outward from its own centre
            pc = min(posts, key=lambda q: (q[0] - c[0]) ** 2 + (q[1] - c[2]) ** 2)
            return np.array([c[0] - pc[0], 0, c[2] - pc[1]])
        if kd in ('deck_top', 'posttop'): return np.array([0, 1.0, 0])
        return np.array([c[0], 0, c[2]])
    info = export(m, uvf, at.img, 'd2_dock', out)
    info.update(hw=hw, hl=hl)
    return info

def headstone(i):
    """Headstone i (1-3): its front outline extruded (pointed, round or
    slanted top). x = width, z = thickness, y = height; base at y 0."""
    keys = ('front', 'rear', 'side', 'top')
    tiles = {k: Image.open(FACETS + f'd2_tombstones/d2_tombstones_0{i}_{k}.png').convert('RGBA') for k in keys}
    at = Atlas(tiles)
    fa = np.array(tiles['front'])[..., 3] > 128; ys, xs = np.where(fa)
    W_t, H_t = xs.max() - xs.min(), ys.max() - ys.min()
    sa = np.array(tiles['side'])[..., 3] > 128; sys_, sxs = np.where(sa)
    D_t = sxs.max() - sxs.min()
    Hh = 62.0; Ww = Hh * W_t / H_t; Dd = Hh * D_t / (sys_.max() - sys_.min())
    Dd = max(Dd, 9.0)
    n = 16
    prof = []
    for j in range(n + 1):
        cx = xs.min() + W_t * j / n
        col = fa[:, int(min(max(cx, xs.min() + 1), xs.max() - 1))]
        yy = np.where(col)[0]
        h = (ys.max() - yy.min()) / H_t * Hh if len(yy) else 0
        prof.append((-Ww / 2 + Ww * j / n, max(h, Hh * 0.55)))
    m = Mesh()
    hd = Dd / 2
    for j in range(n):
        (x0, h0), (x1, h1) = prof[j], prof[j + 1]
        m.quad((x0, 0, hd), (x1, 0, hd), (x1, h1, hd), (x0, h0, hd), 'front')
        m.quad((x1, 0, -hd), (x0, 0, -hd), (x0, h0, -hd), (x1, h1, -hd), 'rear')
        m.quad((x0, h0, hd), (x1, h1, hd), (x1, h1, -hd), (x0, h0, -hd), 'top')
    for (x, h), kd in ((prof[0], 'side'), (prof[-1], 'side')):
        m.quad((x, 0, -hd), (x, 0, hd), (x, h, hd), (x, h, -hd), kd)
    def uvf(kd, p):
        Lb, Tb, Rb, Bb = at.box[kd]
        if kd == 'front': return L_(p[0], -Ww / 2, Ww / 2, Lb, Rb), L_(p[1], 0, Hh, Bb, Tb)
        if kd == 'rear': return L_(-p[0], -Ww / 2, Ww / 2, Lb, Rb), L_(p[1], 0, Hh, Bb, Tb)
        if kd == 'side': return L_(p[2], -hd, hd, Lb, Rb), L_(p[1], 0, Hh, Bb, Tb)
        return L_(p[0], -Ww / 2, Ww / 2, Lb, Rb), L_(p[2], -hd, hd, Tb, Bb)
    def out(c, kd):
        if kd == 'top': return np.array([0, 1.0, 0])
        return np.array([c[0], 0, c[2]]) if kd == 'side' else np.array([0, 0, c[2]])
    info = export(m, uvf, at.img, f'd2_headstone_{i}', out)
    info.update(w=round(float(Ww), 1), d=round(float(Dd), 1), h=Hh)
    return info

def hedge():
    """A unit hedge (x, z -0.5..0.5, y 0..1), long along z, wearing one of the
    painted hedges from D2_Background.jpg: its top for the top, its left and
    right halves for the long sides, its ends for the short ones."""
    bg = Image.open(HERE + '../../../assets/images/D2_Background.jpg').convert('RGB')
    from PIL import ImageEnhance
    top = ImageEnhance.Brightness(bg.crop((1372, 1034, 1438, 1196))).enhance(0.85).resize((132, 324))
    tiles = {'top': top.convert('RGBA')}
    at = Atlas(tiles)
    Lb, Tb, Rb, Bb = at.box['top']
    m = Mesh()
    i = 0.12   # the top is rounded off: an inset top and slanted upper sides
    P = [(-.5, -.5), (.5, -.5), (.5, .5), (-.5, .5)]
    for (x0, z0), (x1, z1) in zip(P, P[1:] + P[:1]):
        kd = ('sx', x0) if x0 == x1 else ('sz', z0)        # which side: x = +-0.5 or z = +-0.5
        m.quad((x0, 0, z0), (x1, 0, z1), (x1, .78, z1), (x0, .78, z0), kd)
        m.quad((x0, .78, z0), (x1, .78, z1), (x1 * (1 - 2 * i), 1, z1 * (1 - 2 * i)), (x0 * (1 - 2 * i), 1, z0 * (1 - 2 * i)), kd)
    q = .5 - i
    m.quad((-q, 1, q), (q, 1, q), (q, 1, -q), (-q, 1, -q), 'top')
    def uvf(kd, p):
        if kd == 'top': return L_(p[0], -.5, .5, Lb, Rb), L_(p[2], -.5, .5, Tb, Bb)
        # a side: the strip of the top picture nearest that side, its height running into the middle
        h = p[1] * 0.45
        if kd[0] == 'sx':
            x = L_(h, 0, 1, Lb, Rb) if kd[1] < 0 else L_(h, 0, 1, Rb, Lb)
            return x, L_(p[2], -.5, .5, Tb, Bb)
        y = L_(h, 0, 1, Tb, Bb) if kd[1] < 0 else L_(h, 0, 1, Bb, Tb)
        return L_(p[0], -.5, .5, Lb, Rb), y
    return export(m, uvf, at.img, 'd2_hedge', lambda c, kd: c - np.array([0, 0.3, 0]))

# -------------------------------------------------------------------- run --

if __name__ == '__main__':
    # (name, folder, kind, width, depth, where the door is: share of the width from the middle)
    # Built at the size of a typical painted house of that kind; the layout
    # stretches each one to its painted footprint.
    # 2026-12-31 (Danny): built at their final size, in the textures' own
    # proportions (depth from the side walls), and placed unstretched. The
    # orange homes are about the size of Tuckwell's and Brenna's cottages on
    # the farm (230 wide, ~236 deep, ~295 tall: widths fitted to that); the
    # shops and the temple are bigger.
    HOUSES = [
        ('d2_gray_large_01', 'gray_large_01', 'eave', 330, 0.0),
        ('d2_gray_large_02', 'gray_large_02', 'eave', 300, -0.21),
        ('d2_gray_large_03', 'gray_large_03', 'eave', 330, -0.05),
        ('d2_gray_square_01', 'gray_square_01', 'eave', 280, 0.13),
        ('d2_gray_square_02', 'gray_square_02', 'eave', 280, 0.24),
        # 2026-12-31 (Danny): the orange homes a bit wider (x1.12) and a bit
        # lower (overall height x0.9; the gable scales with the width, so its
        # heights are drawn at 0.9 / 1.12), same depth.
        ('d2_orange_stone_01', 'orange_stone_01', 'gable', 198, -0.02, 1.12, 0.9 / 1.12),
        ('d2_orange_stone_02', 'orange_stone_02', 'gable', 204, -0.16, 1.12, 0.9 / 1.12),
        ('d2_orange_stone_03', 'orange_stone_03', 'gable', 212, -0.18, 1.12, 0.9 / 1.12),
        ('d2_wooden_shack', 'wooden_shack', 'gable', 250, 0.13),
    ]
    metrics = {}
    for args in HOUSES:
        metrics[args[0]] = single(*args)
        print(args[0], metrics[args[0]])
    metrics['d2_temple'] = temple('d2_temple', 300); print('temple', metrics['d2_temple'])
    metrics['d2_chimney'] = chimney(); print('chimney', metrics['d2_chimney'])
    metrics['d2_dock'] = dock(); print('dock', metrics['d2_dock'])
    for i in (1, 2, 3):
        metrics[f'd2_headstone_{i}'] = headstone(i); print('headstone', i, metrics[f'd2_headstone_{i}'])
    metrics['d2_hedge'] = hedge(); print('hedge', metrics['d2_hedge'])
    json.dump(metrics, open(HERE + 'metrics.json', 'w'), indent=1)
