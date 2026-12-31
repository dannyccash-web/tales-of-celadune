# Millmere (D2) in 3D: places Danny's village models on the cleaned terrain,
# IN THE SAME PLACES AS IN D2_Background.jpg (measured off the painting,
# 2026-12-30), and works out the collision. Writes:
#   js/data/d2_3d_data.js           the layout data js/data/d2_3d.js uses
#   assets/images/D2_Terrain3D.jpg  the terrain (+ the vegetable garden's soil)
#   assets/models/village/plants.png  crop + agave pictures (one sheet)
#
#   python3 tools/models/village/layout.py <unzipped Celadune_D2_Village_Assets>
#
# Needs metrics.json from build_village.py, and two files taken from js/data/d2.js
# (regenerate them if D2's 2D collision or NPC routes change):
#   d2_obstacles.json  D2's 2D collision (kept outside the ring road)
#   d2_points.json     every NPC start/walkout/goto/patrol point, interactable,
#                      the spawn and the fast-travel point (nothing solid goes near them)
# Units are map px (x east, y/z south).
#
# 2026-12-31 (Danny): the 3D Millmere is 30% bigger than the painting (K
# below): the terrain is stretched to 3900 x 3900, every painted position is
# multiplied by K, and js/data/d2_3d.js scales d2.js's doors, routes and exits
# to match. The buildings are NOT stretched any more: each is built at its own
# size in its textures' proportions (build_village.py) and placed with its
# front wall on the painted front wall and its door on the game's door.
import os, sys, json, math, random
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage

HERE = os.path.dirname(os.path.abspath(__file__)) + '/'
ROOT = HERE + '../../../'
SRC = sys.argv[1] if len(sys.argv) > 1 else HERE + 'src/'
if not SRC.endswith('/'): SRC += '/'
MET = json.load(open(HERE + 'metrics.json'))
N = 3000                 # the painting / terrain picture
K = 1.3                  # the 3D map is this much bigger
NW = round(N * K)        # 3900: the 3D map's size
rng = random.Random(7)
def sc(v): return v * K

# --------------------------------------------------------------- buildings --
# Each: painted footprint [x0, z0, x1, z1] of the walls, the model, which way
# its door faces (the side the game's door is on: S, N, E, W), and the painted
# chimney (if any). The doors in d2.js are on the road beside each building;
# the models are turned to face them.
B = [
    # id         model               footprint                 faces  chimney
    ('bakery', 'd2_gray_large_01', (982, 495, 1250, 718), 'E', (1215, 552)),
    ('general', 'd2_gray_large_02', (965, 930, 1232, 1160), 'E', (1190, 1000)),
    ('tavern', 'd2_gray_large_03', (965, 1798, 1245, 2020), 'E', (1203, 1878)),
    ('apothecary', 'd2_gray_square_01', (1381, 1640, 1595, 1840), 'W', None),
    ('blacksmith', 'd2_gray_square_02', (1383, 2115, 1599, 2330), 'W', True),   # (a chimney for the forge, 2026-12-31)
    ('temple', 'd2_temple', (1226, 2680, 1478, 2948), 'N', None),
    ('osric', 'd2_orange_stone_03', (312, 395, 478, 540), 'E', None),
    ('alden', 'd2_orange_stone_01', (1442, 428, 1575, 645), 'S', (1510, 432)),
    ('ingrith', 'd2_orange_stone_02', (1808, 440, 1938, 682), 'S', (1873, 440)),
    ('petra', 'd2_orange_stone_02', (1560, 765, 1700, 985), 'N', (1636, 770)),
    ('jory', 'd2_orange_stone_03', (1918, 785, 2058, 1005), 'N', (1984, 790)),
    ('margery', 'd2_orange_stone_01', (2298, 830, 2442, 995), 'N', (2370, 835)),
    ('fergus', 'd2_orange_stone_03', (1620, 1180, 1750, 1420), 'S', (1690, 1180)),
    ('prisca', 'd2_orange_stone_01', (1945, 1205, 2078, 1450), 'S', (2012, 1202)),
    ('malcolm', 'd2_orange_stone_02', (2372, 1225, 2503, 1465), 'S', (2440, 1222)),
    ('amara', 'd2_wooden_shack', (455, 1205, 612, 1452), 'N', None),
    ('darius', 'd2_orange_stone_01', (385, 1645, 625, 1860), 'W', (543, 1700)),
    ('adaline', 'd2_orange_stone_02', (1880, 2110, 2058, 2345), 'S', (2005, 2163)),
]
ROT = {'S': 0, 'N': 180, 'E': 90, 'W': -90}
# Turned off square to line up with the road (2026-12-31, Danny); + = counter-clockwise on the map
TURN = {'darius': 15, 'osric': -15, 'adaline': 10}
BS = 1.2     # every building 20% bigger than its model (2026-12-31, Danny)
# a few moved back off the road their bigger corners reached (map px; the game's door moves with them)
PUSH = {'osric': (-28, -12), 'amara': (0, 28), 'darius': (18, -6)}
# the game's door (d2.js) for each building, so it can be moved onto the model's door
GAME_DOOR = {
    'bakery': (1243, 633), 'general': (1220, 1050), 'tavern': (1239, 1900), 'apothecary': (1375, 1741),
    'blacksmith': (1374, 2235), 'temple': (1338, 2680), 'osric': (463, 499), 'alden': (1489, 633),
    'ingrith': (1851, 661), 'petra': (1638, 729), 'jory': (1975, 779), 'margery': (2394, 795),
    'fergus': (1656, 1399), 'prisca': (1993, 1444), 'malcolm': (2420, 1475), 'amara': (555, 1199),
    'darius': (400, 1800), 'adaline': (1964, 2325),
}

def roof_top(m, xu, zu):
    """Height of the roof's top surface over model point (xu, zu), unscaled."""
    if m['kind'] == 'gable': return m['Hp'] - m['k'] * abs(xu) + m['tv']
    return m['Hp'] - m['k'] * abs(zu) + m['tv']

def scaled(m):
    """A building's metrics at BS x its model's size."""
    m = dict(m)
    for k in ('hx', 'hz', 'He', 'Hp', 'tv', 'door', 'yb'): m[k] = m[k] * BS
    return m

props, doors, chimneys, FOOT, POLY = [], {}, [], {}, {}
for n_b, (bid, model, (x0, z0, x1, z1), face, chim) in enumerate(B):
    m = scaled(MET[model])
    rot = ROT[face] + TURN.get(bid, 0)
    th = math.radians(rot)
    hx, hz = m['hx'], m['hz']
    gx, gz = (sc(v) for v in GAME_DOOR[bid])
    # local (lx, lz) -> world offset
    off = lambda lx, lz: (lx * math.cos(th) + lz * math.sin(th), -lx * math.sin(th) + lz * math.cos(th))
    # the door goes on the painted front wall (scaled), at the game's door along it
    front = {'S': sc(z1), 'N': sc(z0), 'E': sc(x1), 'W': sc(x0)}[face]
    px, pz = (gx, front) if face in ('S', 'N') else (front, gz)
    px, pz = px + PUSH.get(bid, (0, 0))[0], pz + PUSH.get(bid, (0, 0))[1]
    dx, dz = off(m['door'], hz)             # the door from the middle, in the world
    cx, cz = px - dx, pz - dz
    corners = [(cx + off(a, b)[0], cz + off(a, b)[1]) for a, b in ((-hx, -hz), (hx, -hz), (hx, hz), (-hx, hz))]
    POLY[bid] = corners
    xs, zs = [c[0] for c in corners], [c[1] for c in corners]
    foot = [round(min(xs)), round(min(zs)), round(max(xs)), round(max(zs))]
    FOOT[bid] = foot
    props.append(dict(id=bid, model=model, x=round(cx, 1), z=round(cz, 1), rot=rot, scale=BS, foot=foot))
    # the game's door: in front of the model's door, as far out as d2.js had it
    nx, nz = off(0, 1)
    gap = max(24, abs((gz - front) if face in ('S', 'N') else (gx - front)))
    doors[bid] = dict(model=[round(px), round(pz)], game=[round(gx), round(gz)], to=[round(px + nx * gap), round(pz + nz * gap)], face=face)
    if chim:
        # On the roof's side away from the door (2026-12-31, Danny): on the
        # ridge by the rear gable (orange houses: the ridge runs front-back),
        # or on the rear slope (gray houses: the ridge runs side to side).
        if m['kind'] == 'gable': xl, zl = 0.0, -0.74 * hz
        else: xl, zl = (0.45 if n_b % 2 else -0.45) * hx, -0.5 * hz
        wxc, wzc = cx + off(xl, zl)[0], cz + off(xl, zl)[1]
        cw = 46 if model.startswith('d2_gray') else 34
        hs = []
        for ox in (-cw / 2, cw / 2):
            for oz in (-cw / 2, cw / 2):
                hs.append(roof_top(m, xl + ox, zl + oz))
        base, high = min(hs) - 6, max(hs)
        top = max(high + cw * 0.9, roof_top(m, 0, 0) + cw * 0.25)
        if model.startswith('d2_orange'): top += 30   # taller on the orange houses (2026-12-31, Danny)
        chimneys.append(dict(id=bid + '_chimney', model='d2_chimney', x=round(wxc, 1), z=round(wzc, 1), y=round(base, 1),
                             sx=cw, sz=cw, sy=round(top - base, 1), rot=rot, fadeWith=bid))
# smoke from every other chimney (2026-12-31, Danny: half of them)
for i, c in enumerate(chimneys):
    if i % 2 == 0: c['smoke'] = True

# ------------------------------------------------------------ other props --
DOCK = dict(id='dock', model='d2_dock', x=sc(597), z=sc(2515), rot=-29, scale=K, noFade=True)
HEADSTONES = [(2020, 2580), (1895, 2590), (1960, 2590), (1770, 2615), (1835, 2615), (1715, 2637), (1650, 2645),
              (2085, 2745), (2020, 2755), (1950, 2772), (1865, 2785), (1730, 2805), (1800, 2815)]
HEADSTONES = [(round(sc(x)), round(sc(z))) for x, z in HEADSTONES]
stones = [dict(id=f'headstone_{i}', model=f'd2_headstone_{1 + i % 3}', x=x, z=z + 15, rot=-7 + (i * 37) % 14, scale=1, noFade=True)
          for i, (x, z) in enumerate(HEADSTONES)]
HEDGES = [(1370, 1030, 1440, 1200), (1365, 725, 1435, 900), (1205, 1610, 1265, 1780), (1200, 2030, 1265, 2180),
          (1790, 1355, 1920, 1415), (2145, 1425, 2295, 1465)]
HEDGES = [tuple(round(sc(v)) for v in h) for h in HEDGES]
# 2026-12-31 (Danny: not rectangular boxes, and smaller): each painted hedge
# is now a row of small bush models (assets/models/village/bushes.glb, EZ-Tree
# bush presets in the farm's leaf clusters, tools/models/village/gen_bushes.mjs),
# one every ~72 px down its middle with gaps between them. [x, z, variant, scale, mirror]; a bush is
# ~220 model units wide, so scale ~0.23 = ~50 px. Its collision is a narrower
# strip down the row (BUSH_HALF each side of the middle).
BUSH_HALF = 20
bushes, BUSH_ROWS = [], []
brng = random.Random(31)
for (a, b, c, d) in HEDGES:
    along_z = d - b >= c - a
    L = (d - b) if along_z else (c - a)
    n = max(2, round((L - 20) / 72))
    mx, mz = (a + c) / 2, (b + d) / 2
    for j in range(n):
        t = (j + 0.5) / n
        u = (b if along_z else a) + 10 + t * (L - 20)
        w = brng.uniform(-5, 5)
        x, z = (mx + w, u) if along_z else (u, mz + w)
        bushes.append([round(x, 1), round(z, 1), brng.randrange(3), round(brng.uniform(0.21, 0.26), 3), brng.randrange(2)])
    BUSH_ROWS.append((a + 8, round(mz) - BUSH_HALF, c - 8, round(mz) + BUSH_HALF) if not along_z
                     else (round(mx) - BUSH_HALF, b + 8, round(mx) + BUSH_HALF, d - 8))

# The cemetery's iron fence (as painted; the gate on the west side stands open)
CEM = [(1590, 2768), (1580, 2565), (2078, 2490), (2185, 2836), (1645, 2948), (1622, 2838)]
GATE = [(1590, 2768), (1667, 2772)]          # the open gate leaf, hinged at the upper post
CEM = [(round(sc(x)), round(sc(y))) for x, y in CEM]; GATE = [(round(sc(x)), round(sc(y))) for x, y in GATE]
# The vegetable garden (south-east), a parallelogram A-B-C-D as painted
GA, GB, GC, GD = np.array((2410, 2410.)), np.array((2780, 1910.)), np.array((2995, 2070.)), np.array((2635, 2575.))

# ------------------------------------------------------------------ masks --
terr = Image.open(SRC + 'D3_Terrain.jpg').convert('RGB')     # (it is D2's terrain, misnamed in the pack)
t = np.array(terr).astype(int)
Rr, Gg, Bb = t[..., 0], t[..., 1], t[..., 2]
path0 = ndimage.median_filter(((Rr >= Gg) & (Bb > 0.6 * Gg) & (Rr > 95)).astype(np.uint8), 9) > 0
water0 = ndimage.median_filter(((Bb > Rr + 8) & (Bb > 45)).astype(np.uint8), 9) > 0
water0 = ndimage.binary_opening(water0, iterations=3)
# up to the 3D map's size (nearest pixel)
def up(mask):
    idx = (np.arange(NW) / K).astype(int).clip(0, N - 1)
    return mask[idx][:, idx]
path, water = up(path0), up(water0)

def poly_mask(pts, size=NW):
    im = Image.new('L', (size, size), 0); ImageDraw.Draw(im).polygon([tuple(p) for p in pts], fill=1)
    return np.array(im) > 0

bmask = np.zeros((NW, NW), bool)
for pts in POLY.values(): bmask |= poly_mask(pts)
cem_mask = poly_mask(CEM)
GA, GB, GC, GD = (q * K for q in (GA, GB, GC, GD))
garden_mask = poly_mask([GA, GB, GC, GD])
def box(a, b, c, d): return slice(round(sc(b)), round(sc(d))), slice(round(sc(a)), round(sc(c)))
dock_mask = np.zeros((NW, NW), bool); dock_mask[box(480, 2400, 720, 2640)] = True
# the three roads out (to D1, C2 and D3) stay clear of trees and plants
dock_mask[box(2650, 1300, 3000, 1600)] = True; dock_mask[box(1240, 0, 1450, 220)] = True; dock_mask[box(0, 960, 320, 1165)] = True

# -------------------------------------------------------------- the trees --
# painted trees one by one: (x, y, crown radius)
TREES = [
    (790, 810, 170), (1080, 310, 150), (1650, 320, 170), (2330, 530, 170), (2070, 470, 105),
    (830, 1490, 170), (700, 1900, 140), (650, 2110, 120), (1750, 1050, 140), (1840, 1640, 150), (1900, 1920, 135),
    (2200, 1230, 150), (2470, 1080, 140), (2200, 1720, 160), (2385, 1845, 150),
    (1100, 2270, 150), (1100, 2780, 130), (1450, 2610, 60), (2200, 2100, 120), (2245, 2590, 105),
    (2930, 1850, 120), (2960, 1620, 90), (2920, 2300, 130),
]
TREES = [(sc(x), sc(y), r) for x, y, r in TREES]   # (crowns keep their size: the map grew, not the trees)
# the painted forest round the village, filled with trees
FOREST = [
    [(0, 0), (1260, 0), (1260, 50), (1000, 85), (760, 135), (560, 225), (260, 255), (232, 320), (232, 1010), (0, 1010)],
    [(1430, 0), (2000, 0), (2000, 45), (1430, 45)],
    [(2000, 0), (3000, 0), (3000, 1480), (2735, 1480), (2720, 1100), (2700, 720), (2610, 460), (2360, 345), (2100, 245), (2000, 215)],
    [(2250, 2445), (2420, 2445), (2640, 2610), (3000, 2140), (3000, 3000), (2190, 3000), (2195, 2860)],
    [(1680, 2960), (2190, 2870), (2190, 3000), (1680, 3000)],
]
FOREST = [[(sc(x), sc(y)) for x, y in poly] for poly in FOREST]
# agave fields (south-west), and agaves one by one: (x, y, radius)
AGAVE_FIELDS = [
    [(0, 1110), (228, 1110), (238, 1300), (232, 2000), (0, 2000)],
    [(0, 2000), (262, 2000), (560, 2390), (610, 2470), (0, 2470)],
    [(640, 2470), (900, 2480), (1225, 2560), (1225, 3000), (640, 3000)],
]
AGAVE_FIELDS = [[(sc(x), sc(y)) for x, y in poly] for poly in AGAVE_FIELDS]
AGAVES = [
    (380, 280, 40), (445, 305, 40), (525, 295, 40), (525, 220, 35), (495, 360, 45), (340, 590, 55), (640, 515, 30), (705, 520, 25),
    (935, 465, 25), (930, 660, 30), (820, 65, 30), (870, 60, 25), (355, 345, 22),
    (1085, 30, 40), (1435, 240, 40), (1890, 300, 45), (1435, 450, 25), (1415, 590, 25), (1530, 770, 25), (1580, 40, 35), (1530, 80, 30),
    (420, 1210, 60), (760, 1090, 40), (900, 1150, 35), (950, 1200, 30), (830, 1120, 25), (570, 1580, 35), (630, 1590, 30),
    (980, 1760, 30), (850, 1790, 25), (1520, 1530, 40), (1575, 1560, 40), (1550, 1592, 35), (1125, 1280, 25), (1020, 1270, 25),
    (2520, 1630, 35), (2830, 1420, 35), (2580, 1390, 25), (2560, 1230, 25),
    (1060, 2950, 60), (1550, 2930, 70), (1180, 2580, 40), (1240, 2630, 45), (1272, 2560, 35), (1560, 2060, 40), (1810, 2300, 45),
    (1860, 2318, 40), (1370, 2160, 25), (1520, 2372, 22), (2420, 2520, 35), (2630, 2625, 30), (2780, 2470, 30),
]
AGAVES = [(sc(x), sc(y), r) for x, y, r in AGAVES]

def clearance(mask, r):
    return ndimage.distance_transform_edt(~mask) <= r if r > 0 else mask

# where nothing may stand (roads with a margin, water, buildings, the cemetery, the garden, the dock)
block_tree = clearance(path, 30) | clearance(water, 20) | clearance(bmask, 40) | clearance(cem_mask, 25) | clearance(garden_mask, 25) | dock_mask
block_agave = clearance(path, 14) | clearance(water, 10) | clearance(bmask, 25) | cem_mask | clearance(garden_mask, 15) | dock_mask

# places people stand or walk to (d2.js: NPC routes, doors' walkouts, spawn, ...):
# nothing solid may be put within reach of them
POINTS = [(sc(a), sc(b)) for a, b in json.load(open(HERE + 'd2_points.json'))]
def near_point(x, y, rr): return any(abs(x - a) < rr + 30 and abs(y - b) < rr + 30 for a, b in POINTS)
TREES = [t for t in TREES if not near_point(t[0], t[1], max(22, 80 * t[2] / 215))]
AGAVES = [a for a in AGAVES if not near_point(a[0], a[1], a[2] * 0.6)]

trees = []
def free_tree(x, y, r, others, f=0.72):
    xi, yi = int(x), int(y)
    if not (0 <= xi < NW and 0 <= yi < NW) or block_tree[yi, xi] or near_point(x, y, max(22, 80 * r / 215)): return False
    return all(math.hypot(x - a, y - b) > f * (r + c) for a, b, c in others)
for x, y, r in TREES: trees.append((x, y, r))
placed = list(trees)
for poly in FOREST:
    pm = poly_mask(poly)
    ys, xs = np.where(pm & ~block_tree)
    if not len(xs): continue
    idx = list(range(len(xs))); rng.shuffle(idx)
    small = max(p[1] for p in poly) < sc(60)
    for i in idx[: len(idx) // 8]:
        x, y = float(xs[i]), float(ys[i])
        r = rng.uniform(55, 75) if small else rng.uniform(95, 150)
        if free_tree(x, y, r, placed, 0.62): placed.append((x, y, r))
forest_trees = placed[len(trees):]

agaves = list(AGAVES)
ag_placed = [(x, y, r) for x, y, r in agaves]
tree_trunks = [(x, y, max(22, 80 * (r / 215))) for x, y, r in placed]
for poly in AGAVE_FIELDS:
    pm = poly_mask(poly)
    ys, xs = np.where(pm & ~block_agave)
    idx = list(range(len(xs))); rng.shuffle(idx)
    for i in idx[: len(idx) // 12]:
        x, y = float(xs[i]), float(ys[i])
        r = rng.uniform(32, 62)
        if any(math.hypot(x - a, y - b) < 0.8 * (r + c) for a, b, c in ag_placed): continue
        if any(math.hypot(x - a, y - b) < c + r * 0.6 for a, b, c in tree_trunks): continue
        if near_point(x, y, r * 0.6): continue
        if rng.random() < 0.12:     # a few leafy bushes among the agaves
            if free_tree(x, y, 70, placed, 0.8): placed.append((x, y, rng.uniform(60, 85))); tree_trunks.append((x, y, 40))
            continue
        ag_placed.append((x, y, r))
forest_trees = placed[len(trees):]

def tree_rows(lst):
    out = []
    for x, y, r in lst:
        k = round(r / 215, 3)
        out.append([round(x), round(y), rng.randrange(6), k, rng.randrange(2)])
    return out
all_trees = tree_rows(trees) + tree_rows(forest_trees)

# ----------------------------------------------------------- the terrain --
# The garden's soil: furrowed soil from the farm's potato field (D3), laid
# into the painted parallelogram with its furrows along the rows.
d3 = Image.open(ROOT + 'assets/images/D3_Terrain3D.jpg').convert('RGB')
soil = d3.crop((240, 1720, 240 + 582, 1720 + 840))           # 6 furrows across, along the furrows
PA, PB, PD = GA / K, GB / K, GD / K          # (the terrain picture is in painting px)
along = PB - PA; across = PD - PA
la, lc = np.linalg.norm(along), np.linalg.norm(across)
# affine map: output (x, y) -> soil (u, v): u across (0..582), v along (840..0)
M = np.array([[across[0], along[0]], [across[1], along[1]]])
Mi = np.linalg.inv(M)
# u = 582 * s, v = 840 * (1 - t) where (x - A) = s * across + t * along
a = Mi[0] * 582; b = -Mi[1] * 840
coef = (a[0], a[1], -(a[0] * PA[0] + a[1] * PA[1]), b[0], b[1], 840 - (b[0] * PA[0] + b[1] * PA[1]))
warped = soil.transform((N, N), Image.AFFINE, coef, resample=Image.BICUBIC)
mask = Image.fromarray((poly_mask([PA, PB, GC / K, PD], N) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(4))
ground = terr.copy(); ground.paste(warped, (0, 0), mask)
# (2026-12-31: Danny made his own 4000 px D2_Terrain3D.jpg from this; don't overwrite it)
if not os.path.exists(ROOT + 'assets/images/D2_Terrain3D.jpg'):
    ground.save(ROOT + 'assets/images/D2_Terrain3D.jpg', quality=92, subsampling=0)

# crops in the garden: 6 rows along its length
garden_plants = []
w_along, w_across = (GB - GA), (GD - GA)
for i in range(8):
    s = (i + 0.5) / 8
    for j in range(13):
        tt = 0.06 + 0.88 * (j + 0.5) / 13
        p = GA + w_across * s + w_along * tt
        garden_plants.append(['potato', round(float(p[0])), round(float(p[1]))])
# garden fence, a little outside the soil
cen = (GA + GB + GC + GD) / 4
gf = [(cen + (q - cen) * (1 + 16 / max(la * K, lc * K) * 2)).round().tolist() for q in (GA, GB, GC, GD, GA)]

# -------------------------------------------------- the plant picture sheet --
crops = Image.open(ROOT + 'assets/models/farm/crops.png').convert('RGBA')
ag = [Image.open(SRC + f'd2_agave_plants/d2_agave_plants_0{i}_side.png').convert('RGBA') for i in (1, 2, 3)]
rowh = 236
sheet = Image.new('RGBA', (1024, crops.size[1] + rowh), (0, 0, 0, 0))
sheet.paste(crops, (0, 0))
x = 4; agtypes = {}
for i, im in enumerate(ag):
    s = (rowh - 8) / im.size[1]
    w = int(im.size[0] * s)
    if x + w > 1020: s = (1020 - x) / im.size[0]; w = 1020 - x
    im2 = im.resize((w, int(im.size[1] * s)))
    y0 = crops.size[1] + 4
    sheet.alpha_composite(im2, (x, y0))
    H = sheet.size[1]
    agtypes[f'agave{i + 1}'] = dict(uv=[round(x / 1024, 4), round(y0 / H, 4), round((x + w) / 1024, 4), round((y0 + im2.size[1]) / H, 4)],
                                    aspect=round(w / im2.size[1], 3))
    x += w + 6
sheet.save(ROOT + 'assets/models/village/plants.png')
# the farm's crop uvs were fractions of a 768-tall sheet; this one is taller
f = crops.size[1] / sheet.size[1]
def remap(uv): return [uv[0], round(uv[1] * f, 4), uv[2], round(uv[3] * f, 4)]

# ------------------------------------------------------------- collision --
# Outside the ring road (the forest, the agave fields, the pond, the
# cemetery) the collision stays as Danny painted it for 2D; inside it is
# made from the 3D objects (buildings, tree trunks, agaves, hedges, fences).
C = 10
G = NW // C
orig = np.zeros((NW, NW), bool)
for r in json.load(open(HERE + 'd2_obstacles.json')):
    if r.get('npcOnly'): continue
    orig[round(sc(r['y'])):round(sc(r['y'] + r['h'])), round(sc(r['x'])):round(sc(r['x'] + r['w']))] = True
# outside the ring = connected to the map's edge without crossing a road
lab, _ = ndimage.label(~path)
edge = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
outside = np.isin(lab, list(edge))
obj = np.zeros((NW, NW), bool)
for pts in POLY.values(): obj |= poly_mask(pts)
for hd in BUSH_ROWS: obj[hd[1]:hd[3], hd[0]:hd[2]] = True
for x, y, r in placed:
    rr = int(max(22, 80 * r / 215)); obj[max(0, int(y) - rr):int(y) + rr, max(0, int(x) - rr):int(x) + rr] = True
for x, y, r in ag_placed:
    rr = int(r * 0.6); obj[max(0, int(y) - rr):int(y) + rr, max(0, int(x) - rr):int(x) + rr] = True
for x, z in HEADSTONES: obj[z - 12:z + 22, x - 24:x + 24] = True
im = Image.new('L', (NW, NW), 0); dr = ImageDraw.Draw(im)
dr.line(CEM, fill=1, width=14); dr.polygon([tuple(q) for q in gf[:4]], fill=1)
obj |= np.array(im) > 0
blocked = obj | (orig & outside)
# 10 px cells, a cell is blocked if more than a third of it is
cells = blocked.reshape(G, C, G, C).mean((1, 3)) > 0.34
rects = []
used = np.zeros_like(cells)
for gy in range(G):
    gx = 0
    while gx < G:
        if cells[gy, gx] and not used[gy, gx]:
            w = 1
            while gx + w < G and cells[gy, gx + w] and not used[gy, gx + w]: w += 1
            h = 1
            while gy + h < G and cells[gy + h, gx:gx + w].all() and not used[gy + h, gx:gx + w].any(): h += 1
            used[gy:gy + h, gx:gx + w] = True
            rects.append([gx * C, gy * C, w * C, h * C])
            gx += w
        else: gx += 1

# --------------------------------------------------------------- write --
data = dict(
    props=props + chimneys + [DOCK] + stones,
    bushes=bushes,
    doors=doors,
    scale=K, size=NW,
    trees=all_trees,
    cardFences=[
        dict(tex='assets/models/village/cemetery_fence.png', h=72, pts=CEM, seg=88),
        dict(tex='assets/models/village/cemetery_gate.png', h=74, pts=GATE, seg=200),
    ],
    fences=[dict(line=gf)],
    plants=dict(sheet='assets/models/village/plants.png',
                types={**{k: dict(h=round(2.2 * (38, 52, 66)[i] / v['aspect']), step=60, aspect=v['aspect'], uv=v['uv']) for i, (k, v) in enumerate(agtypes.items())},
                       'potato': dict(h=55, step=60, aspect=1.127, uv=remap([0.2539, 0.2083, 0.4961, 0.4948]))},
                plants=garden_plants + [[('agave1' if r < 38 else 'agave2' if r < 52 else 'agave3'), round(x), round(y), round(r / (38 if r < 38 else 52 if r < 52 else 66), 2)] for x, y, r in ag_placed]),
    obstacles=rects,
)
with open(ROOT + 'js/data/d2_3d_data.js', 'w') as fo:
    fo.write('// GENERATED by tools/models/village/layout.py (2026-12-31): do not edit by hand.\n')
    fo.write('// Millmere (D2) in 3D: model placements, trees, plants and collision.\n')
    fo.write('export default ' + json.dumps(data, separators=(',', ':')) + ';\n')
print('props', len(data['props']), 'trees', len(all_trees), '(painted', len(trees), ') agaves', len(ag_placed), 'rects', len(rects))
for k, v in doors.items(): print(k, v)
