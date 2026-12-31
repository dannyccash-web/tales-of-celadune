"""Put the main-hand weapons (the inventory pictures, one each) in the
player's sword hand on every frame of his walk sheet (2026-12-31).

    python3 build_weapon_layers.py [weapon id ...]     (default: all)

Writes assets/images/player_layer_<id>.png. Blades hang from his fist,
pointing down and a little out (from the front or back, shortened, since
they point partly toward or away from us) or down and forward (from the side,
following his forearm). Polearms stand upright in his fist. His hand and
forearm stay in front of the weapon.
"""
import sys, math, numpy as np
from PIL import Image
from scipy import ndimage
import build_armor_layers as A
import build_hand_layers as H

FW, FH, NF = A.FW, A.FH, A.NF
IMG = A.HERE + '/../../../assets/images/'
# grip = middle of the grip, point = blade tip (blades) / top end (poles),
# butt = bottom end (poles); measured on the 500 px pictures.
# length: grip to point in frame px (blades); poles fill the frame height.
WEAPONS = {
    'dagger':              dict(img='dagger.png',              kind='blade', grip=(336, 89),  point=(107, 486), length=70),
    'short_sword':         dict(img='short_sword.png',         kind='blade', grip=(383, 79),  point=(74, 479),  length=120),
    'longsword':           dict(img='long_sword.png',          kind='blade', grip=(93, 411),  point=(486, 14),  length=205),
    'broadsword':          dict(img='broadsword.png',          kind='blade', grip=(86, 421),  point=(493, 7),   length=212),
    'sword_of_swiftness':  dict(img='sword_of_swiftness.png',  kind='blade', grip=(86, 436),  point=(490, 11),  length=205),
    'cutlass':             dict(img='maras_cutlass.png',       kind='blade', grip=(100, 414), point=(490, 11),  length=178),
    'vargoth_sword':       dict(img='sword of vargoth.png',    kind='blade', grip=(64, 114),  point=(471, 400), length=210),
    'infernal_glaive':     dict(img='the_infernal_glaive.png', kind='pole',  point=(486, 7),  butt=(21, 489)),
    'trident':             dict(img='trident.png',             kind='pole',  point=(386, 26), butt=(111, 483)),
    'sythra_spear':        dict(img='spear of sythra.png',     kind='pole',  point=(450, 21), butt=(43, 483)),
    'scythe_of_kazharoth': dict(img='scythe_of_kazharoth.png', kind='pole',  point=(336, 79), butt=(29, 486), top=78),
}
TILT = 18            # degrees a blade leans out from straight down (front/back)
SHORTEN = 0.62       # a blade seen from the front or back points partly at us
POLE_TOP, POLE_BUTT = 10, 486      # where a polearm's ends go (frame y; 'top' overrides)


def load(img):
    a = np.asarray(Image.open(IMG + img).convert('RGBA')).astype(np.float32)
    al = a[..., 3] > 100
    idx = ndimage.distance_transform_edt(~al, return_distances=False, return_indices=True)
    return a[..., :3][idx[0], idx[1]], a[..., 3] / 255.0


def unit_deg(deg, up=False):
    r = math.radians(deg)
    return np.array([math.sin(r), -math.cos(r) if up else math.cos(r)])


def head_span(alpha):
    """x range of his head between brow and chin"""
    a = alpha[20:95] > 100
    xs = np.nonzero(a.any(0))[0]
    return xs.min(), xs.max()


def mirrored(W, rgb, wal):
    w = rgb.shape[1] - 1
    M = dict(W)
    for k in ('grip', 'point', 'butt'):
        if k in W:
            M[k] = (w - W[k][0], W[k][1])
    return M, rgb[:, ::-1].copy(), wal[:, ::-1].copy()


def place(W, rgb, wal, view, fist, Wr, E, base, gx, gy):
    """the weapon in his fist: alpha, colours and how much of it falls off
    the frame (gx/gy may reach past the frame to measure that)"""
    def fits(p):
        return 6 <= p[0] <= FW - 6 and p[1] <= FH - 4
    if W['kind'] == 'blade':
        g, pt = np.array(W['grip'], float), np.array(W['point'], float)
        L = W['length'] * (1 if view == 'side' else SHORTEN)
        if view == 'side':
            fd = Wr - E
            ang = math.degrees(math.atan2(fd[0], fd[1])) + 25     # + = forward
            ang = max(0.0, min(ang, 42.0))
        else:
            ang = -TILT if view == 'front' else TILT
        while not fits(fist + L * unit_deg(ang)) and abs(ang) > 1:
            ang -= math.copysign(3, ang)
        D = unit_deg(ang)
        q0, gaxis, sc = g, pt - g, L / np.hypot(*(pt - g))
    else:
        top, butt = np.array(W['point'], float), np.array(W['butt'], float)
        ptop = W.get('top', POLE_TOP)
        span = POLE_BUTT - ptop
        h0, h1 = head_span(base[..., 3])
        best = 0.0
        if view == 'side':
            best = None
            for t in sorted(np.arange(-14, 31, 1.0), key=lambda t: abs(t - 8)):
                xs = [fist[0] + math.tan(math.radians(t)) * (fist[1] - y) for y in (25, 60, 95)]
                ttop = fist[0] + math.tan(math.radians(t)) * (fist[1] - ptop)
                if all(x < h0 - 8 or x > h1 + 8 for x in xs) and 28 <= ttop <= FW - 28:
                    best = t
                    break
            if best is None:
                best = 8.0
        D = unit_deg(best, up=True)
        c = math.cos(math.radians(best))
        dtop = (fist[1] - ptop) / c
        sc = span / c / np.hypot(*(top - butt))
        q0 = top + (butt - top) * (dtop / sc) / np.hypot(*(top - butt))
        gaxis = top - butt
    sx, sy, _ = H.warp(fist, D, q0, gaxis, sc, gx, gy)
    a = ndimage.map_coordinates(wal, [sy, sx], order=1, cval=0)
    inside = (gx >= 0) & (gx < FW)
    return a, sx, sy, a[~inside].sum()


def build(wid):
    W0 = WEAPONS[wid]
    rgb0, wal0 = load(W0['img'])
    sheet = np.asarray(Image.open(A.SHEET).convert('RGBA')).astype(np.float32)
    layer = np.zeros((FH, FW * NF, 4), np.float32)
    gy, gx = np.mgrid[0:FH, 0:FW].astype(np.float32)
    pad = 160
    gyp, gxp = np.mgrid[0:FH, -pad:FW + pad].astype(np.float32)
    for f in range(NF):
        P = H.pose(f)
        base = sheet[:, f * FW:(f + 1) * FW]
        skin = H.skin_of(base)
        view = A.VIEW[f]
        if view == 'side':
            s = A.NEAR_ARM[f]
        else:
            ls = sorted('lr', key=lambda k: P[k + 'wr'][0])
            s = ls[0] if view == 'front' else ls[1]          # his right hand
        Wr, E, I = P[s + 'wr'], P[s + 'el'], P[s + 'idx']
        hand = H.hand_mask(skin, Wr, E, I, gx, gy)
        if hand.sum() > 20:
            ys, xs = np.nonzero(hand)
            fist = np.array([xs.mean(), ys.mean()])
        else:
            fist = Wr + 1.4 * (I - Wr)
        # the picture as drawn, or mirrored if that keeps more of it in frame
        best = None
        for W, rgb, wal in ((W0, rgb0, wal0), mirrored(W0, rgb0, wal0)):
            a, sx, sy, lost = place(W, rgb, wal, view, fist, Wr, E, base, gxp, gyp)
            if best is None or lost < best[0] - 30:
                best = (lost, a[:, pad:pad + FW], sx[:, pad:pad + FW], sy[:, pad:pad + FW], rgb)
        _, a, sx, sy, rgb = best
        col = A.sample(rgb, sx, sy)
        # his hand and forearm in front
        front = ndimage.binary_dilation(hand, iterations=1) | A.capsule(E + 0.35 * (Wr - E), Wr, 11, gx, gy)
        a[front & (base[..., 3] > 100)] = 0
        lay = np.zeros((FH, FW, 4), np.float32)
        lay[..., :3] = col * (a[..., None] > 0.004)
        lay[..., 3] = a * 255
        layer[:, f * FW:(f + 1) * FW] = lay
    out = IMG + 'player_layer_' + wid + '.png'
    A.save_layer(layer, out)
    return out


if __name__ == '__main__':
    for wid in (sys.argv[1:] or WEAPONS):
        print(build(wid))
