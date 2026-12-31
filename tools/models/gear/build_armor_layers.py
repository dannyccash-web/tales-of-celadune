"""Fit Danny's armor sheets (jacket + pants, side/front/back views) onto the
player's walk sheet, one transparent layer per armor (2026-12-31).

    python3 build_armor_layers.py <armor sheet.png> <out layer.png>

The player's joints in each of the 9 frames come from MediaPipe Pose
(player_pose.json, made once by pose.py); boot tops, tunic hems, the sword and
the ponytail are measured by eye from the sheet and listed below. Each body
part (torso, upper arm, forearm, thigh, shin) samples the matching part of the
armor picture along its bone, and the result is cut to the player's own
outline, minus his head, hands, boots and sword, so the layer sits exactly on
him in every frame and the game just draws it over the sheet.
"""
import sys, json, numpy as np
from PIL import Image
from scipy import ndimage

HERE = __file__.rsplit('/', 1)[0]
SHEET = HERE + '/../../../assets/images/player_walk_sheet.png'
FW, FH, NF = 302, 508, 9
POSE = {int(k): v for k, v in json.load(open(HERE + '/player_pose.json')).items()}

# --- by eye, per frame (frame-local px) -------------------------------------
VIEW = ['front'] * 3 + ['back'] * 3 + ['side'] * 3
BOOT_Y = {0: (400, 400), 1: (395, 390), 2: (405, 405), 3: (395, 375), 4: (360, 340), 5: (405, 405),
          6: (395, 410), 7: (395, 405), 8: (405, 405)}          # (image-left leg, image-right leg); side: (rear, front)
HEM = {0: (85, 205, 300), 1: (87, 200, 300), 2: (85, 205, 300), 3: (100, 212, 290), 4: (84, 213, 265),
       5: (101, 216, 290), 6: (92, 200, 297), 7: (103, 200, 290), 8: (103, 201, 290)}   # x0, x1, y
SIDE_TOP = {6: (100, 175), 7: (98, 170), 8: (105, 185)}           # torso back/front x at the shoulders
SWORD = {0: ((190, 190), (220, 348)), 1: ((183, 190), (213, 350)), 2: ((188, 190), (218, 357)),
         3: ((112, 190), (82, 352)), 4: ((118, 172), (83, 322)), 5: ((113, 190), (86, 350)),
         6: ((155, 195), (105, 357)), 7: ((140, 205), (95, 345)), 8: ((163, 195), (106, 355))}
TAIL = {3: ((150, 50), (150, 100)), 4: ((152, 55), (152, 95)), 5: ((150, 50), (150, 100)),
        6: ((117, 55), (112, 98)), 7: ((115, 60), (110, 98)), 8: ((117, 60), (113, 100))}
NEAR_ARM = {6: 'r', 7: 'r', 8: 'l'}     # the arm in front of the body in the side frames
# where MediaPipe got a joint wrong (frame: {joint: (x, y)})
POSE_FIX = {8: {'lsh': (150, 115), 'lel': (128, 193), 'lwr': (156, 262), 'lidx': (166, 280)}}

# --- the armor sheet (Danny's layout; points measured on the steel one) ----
PANELS = {'jside': (100, 0, 500, 560), 'jfront': (560, 0, 1120, 560), 'jback': (1120, 0, 1680, 560),
          'pfront': (100, 560, 500, 1120), 'pback': (600, 560, 1100, 1120), 'pside': (1250, 560, 1650, 1120)}
SRC = {   # steel sheet
    'jfront': dict(tl=(715, 160), tr=(965, 160), bl=(705, 480), br=(975, 480),
                   arms={'L': [(715, 170), (660, 310), (648, 460)], 'R': [(965, 170), (1015, 310), (1032, 460)]}),
    'jback': dict(tl=(1285, 160), tr=(1520, 160), bl=(1270, 480), br=(1530, 480),
                  arms={'L': [(1285, 170), (1225, 320), (1210, 465)], 'R': [(1520, 170), (1580, 320), (1597, 465)]}),
    'jside': dict(arms={'S': [(245, 165), (235, 320), (262, 470)]}),
    'pfront': dict(legs={'L': [(225, 640), (225, 830), (220, 1060)], 'R': [(330, 640), (330, 830), (335, 1060)]}),
    'pback': dict(legs={'L': [(785, 640), (790, 840), (790, 1060)], 'R': [(890, 640), (895, 840), (900, 1060)]}),
    'pside': dict(legs={'S': [(1400, 640), (1405, 840), (1395, 1060)]}),
}
STEEL_BOX = {'jside': (180, 65, 382, 495), 'jfront': (625, 65, 1058, 495), 'jback': (1185, 65, 1615, 495),
             'pfront': (175, 595, 388, 1102), 'pback': (735, 595, 945, 1100), 'pside': (1330, 595, 1470, 1100)}
SRC_HALF = {'upper': 44, 'fore': 30, 'thigh': 50, 'shin': 40}     # armor half-widths (sheet px)
DST_HALF = {'upper': 19, 'fore': 13, 'thigh': 26, 'shin': 21}     # player half-widths (frame px)
REACH = {'upper': 1.5, 'fore': 1.6, 'thigh': 1.6, 'shin': 1.6}  # how far round a bone the part paints


def load_armor(path):
    a = np.asarray(Image.open(path).convert('RGBA')).astype(np.float32)
    al = a[..., 3] > 100
    # stretch the armor's own colours out past its edges, so sampling just
    # outside an outline still gets armor, not background
    idx = ndimage.distance_transform_edt(~al, return_distances=False, return_indices=True)
    rgb = a[..., :3][idx[0], idx[1]]
    return rgb, al


def boxes_of(al):
    out = {}
    for k, (x0, y0, x1, y1) in PANELS.items():
        ys, xs = np.nonzero(al[y0:y1, x0:x1])
        out[k] = (xs.min() + x0, ys.min() + y0, xs.max() + x0, ys.max() + y0)
    return out


def remap(pt, a, b):
    """a point measured on the steel sheet, moved to the same place on this sheet"""
    sx = (b[2] - b[0]) / (a[2] - a[0]); sy = (b[3] - b[1]) / (a[3] - a[1])
    return (b[0] + (pt[0] - a[0]) * sx, b[1] + (pt[1] - a[1]) * sy)


def sample(rgb, xs, ys):
    h, w, _ = rgb.shape
    xs = np.clip(xs, 0, w - 1); ys = np.clip(ys, 0, h - 1)
    out = np.empty(xs.shape + (3,), np.float32)
    for c in range(3):
        out[..., c] = ndimage.map_coordinates(rgb[..., c], [ys, xs], order=1)
    return out


def bone_part(rgb, sa, sb, ta, tb, kind, gx, gy, u0=0.0, u1=1.0):
    """pixels near the player's bone ta->tb take the armor at the same spot
    along/across the armor's bone sa->sb. Returns (mask, colours)."""
    ta, tb, sa, sb = map(np.asarray, (ta, tb, sa, sb))
    d = tb - ta; L = np.hypot(*d); t = d / L; n = np.array([-t[1], t[0]])
    rx, ry = gx - ta[0], gy - ta[1]
    u = (rx * t[0] + ry * t[1]) / L
    v = rx * n[0] + ry * n[1]
    hw = DST_HALF[kind]
    m = (u >= u0) & (u <= u1) & (np.abs(v) <= hw * REACH[kind])
    # round joint ends
    for c in (ta, tb):
        m |= (np.hypot(gx - c[0], gy - c[1]) <= hw * REACH[kind] * 0.9) & (u >= u0 - 0.2) & (u <= u1 + 0.05)
    sd = sb - sa; sL = np.hypot(*sd); st = sd / sL; sn = np.array([-st[1], st[0]])
    # the whole painted width maps onto the armor's own width (sampling past
    # its edge would smear the edge colour outward)
    vs = v / (hw * REACH[kind]) * SRC_HALF[kind] * 0.95
    sx = sa[0] + u * sL * st[0] + vs * sn[0]
    sy = sa[1] + u * sL * st[1] + vs * sn[1]
    return m, sample(rgb, sx, sy)


def quad_part(rgb, sq, tq, region, gx, gy):
    """torso: the armor's torso quad (tl,tr,br,bl) mapped onto the player's."""
    from skimage.transform import ProjectiveTransform
    pt = ProjectiveTransform.from_estimate(np.array(tq, float), np.array(sq, float))
    src = pt(np.stack([gx.ravel(), gy.ravel()], 1))
    sx, sy = src[:, 0].reshape(gx.shape), src[:, 1].reshape(gx.shape)
    return region, sample(rgb, sx, sy), sx, sy


def in_poly(poly, gx, gy):
    from matplotlib.path import Path
    return Path(poly).contains_points(np.stack([gx.ravel(), gy.ravel()], 1)).reshape(gx.shape)


def capsule(a, b, r, gx, gy):
    a, b = np.asarray(a, float), np.asarray(b, float)
    d = b - a; L2 = (d ** 2).sum()
    t = np.clip(((gx - a[0]) * d[0] + (gy - a[1]) * d[1]) / L2, 0, 1)
    return np.hypot(gx - (a[0] + t * d[0]), gy - (a[1] + t * d[1])) <= r


def save_layer(layer, out):
    """save a layer, with nothing stored under its see-through pixels (smaller files)"""
    lay = np.clip(layer, 0, 255).astype(np.uint8)
    lay[lay[..., 3] == 0, :3] = 0
    Image.fromarray(lay).save(out, optimize=True)


def build(path, out):
    rgb, al = load_armor(path)
    box = boxes_of(al)
    S = {}
    for view, spec in SRC.items():
        f = lambda p, v=view: remap(p, STEEL_BOX[v], box[v])
        s = {}
        for k in ('tl', 'tr', 'bl', 'br'):
            if k in spec: s[k] = f(spec[k])
        for grp in ('arms', 'legs'):
            if grp in spec: s[grp] = {side: [f(p) for p in pts] for side, pts in spec[grp].items()}
        S[view] = s
    sheet = np.asarray(Image.open(SHEET).convert('RGBA')).astype(np.float32)
    layer = np.zeros_like(sheet)
    gy, gx = np.mgrid[0:FH, 0:FW].astype(np.float32)
    for f in range(NF):
        P = {k: np.array(v[:2]) for k, v in POSE[f].items()}
        for k, v in POSE_FIX.get(f, {}).items(): P[k] = np.array(v, float)
        base = sheet[:, f * FW:(f + 1) * FW]
        alpha = base[..., 3] / 255.0
        R, G = base[..., 0], base[..., 1]
        red = (R > 60) & (R > 1.72 * G)          # the tunic
        dimred = (R > 35) & (R > 1.6 * G)         # the tunic, in shadow too
        col = np.zeros((FH, FW, 3), np.float32); cov = np.zeros((FH, FW), bool)
        view = VIEW[f]
        def paint(m, c):
            col[m] = c[m]; cov[m] = True
        # which arm/leg is on which side of the picture
        arms = sorted(['l', 'r'], key=lambda s: P[s + 'sh'][0])
        legs = sorted(['l', 'r'], key=lambda s: P[s + 'hip'][0])
        def shin_end(sp, s, bt):
            # the boot covers the rest of the greave: end the armor's shin as
            # far down as the boot top is down the player's shin
            kn, an = P[s + 'kn'], P[s + 'an']
            t = np.hypot(*(bt - kn)) / max(1.0, np.hypot(*(an - kn)))
            return np.asarray(sp[1]) + t * (np.asarray(sp[2]) - np.asarray(sp[1]))
        def boottop(s, y):
            kn, an = P[s + 'kn'], P[s + 'an']
            t = (y - kn[1]) / max(1.0, an[1] - kn[1])
            return kn + np.clip(t, 0, 1) * (an - kn)
        # --- legs
        if view == 'side':
            order = sorted(['l', 'r'], key=lambda s: P[s + 'an'][0])      # rear foot first
            pv = S['pside']['legs']['S']
            for i, s in enumerate(order):
                bt = boottop(s, BOOT_Y[f][i])
                paint(*bone_part(rgb, pv[0], pv[1], P[s + 'hip'], P[s + 'kn'], 'thigh', gx, gy, -0.1, 1.0))
                paint(*bone_part(rgb, pv[1], shin_end(pv, s, bt), P[s + 'kn'], bt, 'shin', gx, gy, 0.0, 1.0))
        else:
            pv = S['pfront' if view == 'front' else 'pback']['legs']
            for i, s in enumerate(legs):
                sp = pv['L' if i == 0 else 'R']
                bt = boottop(s, BOOT_Y[f][i])
                paint(*bone_part(rgb, sp[0], sp[1], P[s + 'hip'], P[s + 'kn'], 'thigh', gx, gy, -0.15, 1.0))
                paint(*bone_part(rgb, sp[1], shin_end(sp, s, bt), P[s + 'kn'], bt, 'shin', gx, gy, 0.0, 1.0))
        # --- torso (+ the far arm first in a side frame)
        x0, x1, hy = HEM[f]
        sh_y = (P['lsh'][1] + P['rsh'][1]) / 2
        if view == 'side':
            far = 'l' if NEAR_ARM[f] == 'r' else 'r'
            av = S['jside']['arms']['S']
            paint(*bone_part(rgb, av[0], av[1], P[far + 'sh'], P[far + 'el'], 'upper', gx, gy, -0.25, 1.0))
            paint(*bone_part(rgb, av[1], av[2], P[far + 'el'], P[far + 'wr'], 'fore', gx, gy, 0.0, 1.0))
            bx, fx = SIDE_TOP[f]
            tq = [(bx, sh_y - 8), (fx, sh_y - 8), (x1, hy), (x0, hy)]
            src = S['jfront']; sq = [src['tl'], src['tr'], src['br'], src['bl']]
            # the front of the jacket squeezed onto the side of the body
            region = in_poly([(bx - 6, sh_y - 22), (fx + 6, sh_y - 22), (x1 + 6, hy + 5), (x0 - 6, hy + 5)], gx, gy)
        else:
            a, b = arms
            tq = [(P[a + 'sh'][0], sh_y - 4), (P[b + 'sh'][0], sh_y - 4), (x1, hy), (x0, hy)]
            src = S['jfront' if view == 'front' else 'jback']
            sq = [src['tl'], src['tr'], src['br'], src['bl']]
            region = in_poly([(P[a + 'sh'][0] - 10, sh_y - 22), (P[b + 'sh'][0] + 10, sh_y - 22),
                              (x1 + 6, hy + 5), (x0 - 6, hy + 5)], gx, gy)
        m, c, sx, sy = quad_part(rgb, sq, tq, region, gx, gy)
        # the jacket's own lower outline (its skirt) shows over the legs;
        # higher up it fills the whole body. Any tunic red left round the
        # neck or the hem is painted too.
        skirt_y = sq[3][1] - 0.28 * (sq[3][1] - sq[0][1])
        sal = ndimage.map_coordinates(al.astype(np.float32), [np.clip(sy, 0, al.shape[0] - 1), np.clip(sx, 0, al.shape[1] - 1)], order=1)
        band = (gy > sh_y - 45) & (gy < hy + 30)
        paint((m & ((sy < skirt_y) | (sal > 0.5))) | (red & band & ~cov), c)
        # --- arms
        if view == 'side':
            s = NEAR_ARM[f]; av = S['jside']['arms']['S']
            paint(*bone_part(rgb, av[0], av[1], P[s + 'sh'], P[s + 'el'], 'upper', gx, gy, -0.25, 1.0))
            paint(*bone_part(rgb, av[1], av[2], P[s + 'el'], P[s + 'wr'], 'fore', gx, gy, 0.0, 1.0))
        else:
            src = S['jfront' if view == 'front' else 'jback']['arms']
            for i, s in enumerate(arms):
                sp = src['L' if i == 0 else 'R']
                paint(*bone_part(rgb, sp[0], sp[1], P[s + 'sh'], P[s + 'el'], 'upper', gx, gy, -0.25, 1.0))
                paint(*bone_part(rgb, sp[1], sp[2], P[s + 'el'], P[s + 'wr'], 'fore', gx, gy, 0.0, 1.0))
        # --- what stays on top: the sword, the ponytail and the hands
        keep = capsule(*SWORD[f], 9, gx, gy) | capsule(SWORD[f][0], np.add(SWORD[f][0], (0, 18)), 10, gx, gy)
        if f in TAIL: keep |= capsule(*TAIL[f], 13, gx, gy)
        keep &= ~dimred
        for s in ('l', 'r'):
            w, i = P[s + 'wr'], P[s + 'idx']
            d = (i - w) / max(1.0, np.hypot(*(i - w)))
            keep |= capsule(w + d * 4, i + d * 10, 13, gx, gy)
        m = cov & ~keep
        lay = np.zeros((FH, FW, 4), np.float32)
        lay[..., :3] = col
        lay[..., 3] = np.where(m, alpha * 255, 0)
        layer[:, f * FW:(f + 1) * FW] = lay
    save_layer(layer, out)


if __name__ == '__main__':
    build(sys.argv[1], sys.argv[2])
