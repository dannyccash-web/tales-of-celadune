"""Put held things on the player's walk sheet (2026-12-31): main-hand weapons,
the off-hand torch, shields and cursed staff, and the fishing rod.

    python3 build_weapon_layers.py [id ...]          (default: all)

Writes assets/images/player_layer_<id>.png. These layers are TALLER than the
sheet: PAD empty pixels are added above every cell, so a polearm or the scythe
can rise above his head (render3d pads the sheet the same way: manifest
player.padTop). Prints the torch's flame points for manifest player.anchors.

Main hand = his right (image-left from the front, image-right from the back,
the near hand side-on). Off hand = his left; side-on it's behind his body,
so an off-hand thing only shows where his body doesn't hide it.
  blade   hangs from his fist, pointing down and a little out (shortened from
          the front/back) or down and forward along his forearm (side-on)
  pole    stands upright in his fist, side-on leaning clear of his face
  torch   upright in his fist, its painted flame cut off (the game draws a
          live flame at the head: anchors)
  shield  Danny's sheet (front, back, side): the front on his left forearm
          from the front, the back with his arm across it from behind, the
          edge side-on
  rod     Danny's fishing-rod sheet, upright in his fist (shown while fishing)
Everything is measured by eye on the pictures; each frame uses a picture as
drawn or mirrored, whichever keeps more of it in frame.
"""
import sys, math, json, numpy as np
from PIL import Image
from scipy import ndimage
import build_armor_layers as A
import build_hand_layers as H

FW, FH, NF = A.FW, A.FH, A.NF
PAD = 140                 # empty pixels above each cell (render3d: padTop)
IMG = A.HERE + '/../../../assets/images/'
SRC = A.HERE + '/src/'
# grip = middle of the grip, point = blade tip (blades) / top end (poles) /
# head (torch), butt = bottom end; measured on the 500 px pictures. length:
# grip to point in frame px. top/bottom = where a pole's ends go (frame y;
# below 0 is in PAD).
ITEMS = {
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
    # the scythe's blade sweeps down from the top of the shaft: the whole thing
    # rides high so the blade stays above his head
    'scythe_of_kazharoth': dict(img='scythe_of_kazharoth.png', kind='pole',  point=(336, 79), butt=(29, 486), top=-62, bottom=392),
    'staff':               dict(img='ysras_staff.png',         kind='pole',  point=(75, 40),  butt=(455, 485), hand='off', top=40, bottom=420),
    'torch':               dict(img='Torch.png',               kind='torch', grip=(130, 405), point=(353, 166), butt=(70, 470), length=108, hand='off'),
    'small_shield':        dict(sheet='small_shield_sprites.png', kind='shield', size=104, hand='off'),
    'large_shield':        dict(sheet='large_shield_sprites.png', kind='shield', size=205, hand='off'),
    'fishing_rod':         dict(sheet='fishing_rod_sprites.png',  kind='rod', grip=0.79, top=-110),
}
TILT = 18            # degrees a blade leans out from straight down (front/back)
SHORTEN = 0.62       # a blade seen from the front or back points partly at us
POLE_TOP, POLE_BUTT = 10, 486      # where a polearm's ends go by default


def stretched(a):
    """colours stretched past the outline (so edge sampling isn't background)"""
    al = a[..., 3] > 100
    idx = ndimage.distance_transform_edt(~al, return_distances=False, return_indices=True)
    return a[..., :3][idx[0], idx[1]], a[..., 3] / 255.0


def load_picture(name, kind):
    a = np.asarray(Image.open(IMG + name).convert('RGBA')).astype(np.float32)
    if kind == 'torch':
        # cut the painted flame: everything past the top of the charred head
        # along the torch, and any flame colour near it
        W = ITEMS['torch']
        b, p = np.array(W['butt'], float), np.array(W['point'], float)
        d = (p - b) / np.hypot(*(p - b))
        yy, xx = np.mgrid[0:a.shape[0], 0:a.shape[1]]
        t = (xx - b[0]) * d[0] + (yy - b[1]) * d[1]
        L = np.hypot(*(p - b))
        R, G, B = a[..., 0], a[..., 1], a[..., 2]
        flame = (R > 185) & (G > 70) & (R - B > 95)
        a[(t > L + 10) | (flame & (t > L - 40)), 3] = 0
    return stretched(a)


def load_sheet(name):
    a = np.asarray(Image.open(SRC + name).convert('RGBA')).astype(np.float32)
    rgb, al = stretched(a)
    m0 = a[..., 3] > 100
    lab, n = ndimage.label(m0)
    sz = ndimage.sum(m0, lab, range(1, n + 1))
    keep = np.argsort(sz)[::-1][:3] + 1
    objs = ndimage.find_objects(lab)
    comps = sorted([(objs[i - 1], lab == i) for i in keep], key=lambda c: c[0][1].start)
    views = {}
    for v, (sl, m) in zip(['front', 'back', 'side'], comps):
        y0, y1, x0, x1 = sl[0].start, sl[0].stop, sl[1].start, sl[1].stop
        def mid_x(y):
            xs = np.nonzero(m[y])[0]
            return (xs.min() + xs.max()) / 2
        views[v] = dict(alpha=al * m, box=(x0, y0, x1, y1), centre=((x0 + x1) / 2, (y0 + y1) / 2),
                        top=(mid_x(y0 + 2), y0), butt=(mid_x(y1 - 3), y1))
    return rgb, views


def unit_deg(deg, up=False):
    r = math.radians(deg)
    return np.array([math.sin(r), -math.cos(r) if up else math.cos(r)])


def head_span(alpha):
    """x range of his head between brow and chin (alpha is padded)"""
    a = alpha[PAD + 20:PAD + 95] > 100
    xs = np.nonzero(a.any(0))[0]
    return xs.min(), xs.max()


def sample_alpha(al, sx, sy):
    return ndimage.map_coordinates(al, [sy, sx], order=1, cval=0)


def frame_hands(f, base, gx, gy):
    """(main hand, off hand), each: wrist W, elbow E, shoulder S, fist, hand mask"""
    P = H.pose(f)
    skin = H.skin_of(base)
    view = A.VIEW[f]
    if view == 'side':
        near = A.NEAR_ARM[f]
        main, off = near, ('l' if near == 'r' else 'r')
    else:
        ls = sorted('lr', key=lambda k: P[k + 'wr'][0])
        main, off = (ls[0], ls[1]) if view == 'front' else (ls[1], ls[0])
    out = []
    for s in (main, off):
        Wr, E, I = P[s + 'wr'], P[s + 'el'], P[s + 'idx']
        hand = H.hand_mask(skin, Wr, E, I, gx, gy)
        if hand.sum() > 20:
            ys, xs = np.nonzero(hand)
            fist = np.array([gx[0, xs].mean(), gy[ys, 0].mean()])
        else:
            fist = Wr + 1.4 * (I - Wr)
        out.append(dict(side=s, W=Wr, E=E, S=P[s + 'sh'], fist=fist, hand=hand))
    return out, skin


def stick_options(W, view, fist, Wr, E, base, kind, behind):
    """ways to hold a blade, pole, torch or rod: [(direction, image grip,
    image axis, frame px per picture px)]"""
    def fits(p):
        return 6 <= p[0] <= FW - 6 and -PAD + 4 <= p[1] <= FH - 4
    if kind == 'blade':
        g, pt = np.array(W['grip'], float), np.array(W['point'], float)
        L = W['length'] * (1 if view == 'side' else SHORTEN)
        if view == 'side':
            fd = Wr - E
            ang = max(0.0, min(math.degrees(math.atan2(fd[0], fd[1])) + 25, 42.0))   # + = forward
        else:
            ang = -TILT if view == 'front' else TILT
        while not fits(fist + L * unit_deg(ang)) and abs(ang) > 1:
            ang -= math.copysign(3, ang)
        return [(unit_deg(ang), g, pt - g, L / np.hypot(*(pt - g)))]
    if kind == 'torch':
        g, pt = np.array(W['grip'], float), np.array(W['point'], float)
        L = W['length']
        sc = L / np.hypot(*(pt - g))
        # side-on (behind him) try every lean and keep the most visible;
        # front/back it leans out, away from his body
        tilts = np.arange(-45, 46, 3.0) if behind else [10.0 if view == 'front' else -10.0]
        opts = [(unit_deg(t, up=True), g, pt - g, sc) for t in tilts if fits(fist + L * unit_deg(t, up=True))]
        return opts or [(unit_deg(0, up=True), g, pt - g, sc)]
    # pole or rod: top end up, its top at `top`
    top_y = W.get('top', POLE_TOP)
    if kind == 'pole':
        top, butt = np.array(W['point'], float), np.array(W['butt'], float)
        span = W.get('bottom', POLE_BUTT) - top_y
    else:
        top, butt = np.array(W['top_pt'], float), np.array(W['butt_pt'], float)
        span = (fist[1] - top_y) / W['grip']
    h0, h1 = head_span(base[..., 3])
    def option(t):
        c = math.cos(math.radians(t))
        sc = span / c / np.hypot(*(top - butt))
        q0 = top + (butt - top) * ((fist[1] - top_y) / c / sc) / np.hypot(*(top - butt))
        return (unit_deg(t, up=True), q0, top - butt, sc)
    if view != 'side':
        return [option(0.0)]
    if behind:
        return [option(t) for t in np.arange(-30, 31, 3.0)]
    pref = 20 if kind == 'rod' else 8
    for t in sorted(np.arange(-14, 31, 1.0), key=lambda t: abs(t - pref)):
        xs = [fist[0] + math.tan(math.radians(t)) * (fist[1] - y) for y in (25, 60, 95)]
        ttop = fist[0] + math.tan(math.radians(t)) * (fist[1] - top_y)
        if all(x < h0 - 8 or x > h1 + 8 for x in xs) and 28 <= ttop <= FW - 28:
            return [option(t)]
    return [option(8.0)]


def mirrored(W, rgb, al, w):
    M = dict(W)
    for k in ('grip', 'point', 'butt'):
        if k in W:
            M[k] = (w - W[k][0], W[k][1])
    return M, rgb[:, ::-1].copy(), al[:, ::-1].copy()


def build(iid):
    W0 = dict(ITEMS[iid])
    kind = W0['kind']
    off = W0.get('hand') == 'off'
    sheet = np.asarray(Image.open(A.SHEET).convert('RGBA')).astype(np.float32)
    FHP = FH + PAD
    layer = np.zeros((FHP, FW * NF, 4), np.float32)
    gy, gx = np.mgrid[-PAD:FH, 0:FW].astype(np.float32)
    padw = 160
    gyp, gxp = np.mgrid[-PAD:FH, -padw:FW + padw].astype(np.float32)
    if 'sheet' in W0:
        rgb_s, views = load_sheet(W0['sheet'])
    else:
        rgb0, al0 = load_picture(W0['img'], kind)
    anchors = []
    for f in range(NF):
        base = np.pad(sheet[:, f * FW:(f + 1) * FW], ((PAD, 0), (0, 0), (0, 0)))
        view = A.VIEW[f]
        (mh, oh), skin = frame_hands(f, base, gx, gy)
        hd = oh if off else mh
        Wr, E, fist, hand = hd['W'], hd['E'], hd['fist'], hd['hand']
        behind = off and view == 'side'
        vis = None
        if behind:
            # his body hides it, except where his far forearm/hand shows; his
            # near arm is always in front
            far = A.capsule(E, Wr + 1.6 * (fist - Wr), 15, gx, gy) & skin
            near = ndimage.binary_dilation(mh['hand'], iterations=2) | A.capsule(mh['E'], mh['W'], 14, gx, gy)
            vis = ((base[..., 3] < 128) | ndimage.binary_dilation(far, iterations=2)) & ~near
        tip = None
        h0, h1 = head_span(base[..., 3])
        if kind == 'shield':
            v = views[view]
            s = W0['size'] / (views['front']['box'][3] - views['front']['box'][1])
            M = E + 0.6 * (Wr - E)              # the middle of his forearm
            c = np.array(v['centre'])
            sx = c[0] + (gx - M[0]) / s
            sy = c[1] + (gy - M[1]) / s
            a, rgb = sample_alpha(v['alpha'], sx, sy), rgb_s
        else:
            if kind == 'rod':
                v = views[view]
                W0['top_pt'], W0['butt_pt'] = v['top'], v['butt']
                sources = [(W0, rgb_s, v['alpha'])]
            else:
                sources = [(W0, rgb0, al0), mirrored(W0, rgb0, al0, rgb0.shape[1] - 1)]
            best = None
            for Wi, rgb_i, al_i in sources:
                for D, q0, gaxis, sc in stick_options(Wi, view, fist, Wr, E, base, kind, behind):
                    sxp, syp, _ = H.warp(fist, D, q0, gaxis, sc, gxp, gyp)
                    ap = sample_alpha(al_i, sxp, syp)
                    inside = ap[:, padw:padw + FW]
                    lost = ap.sum() - inside.sum()
                    score = (inside * vis).sum() if vis is not None else inside.sum()
                    # nothing should sit in front of his face
                    face = inside[PAD + 18:PAD + 100, max(0, h0 - 4):h1 + 5]
                    score -= 3 * lost + 6 * face.sum()
                    if best is None or score > best[0] + 30:
                        t = None
                        if kind == 'torch':
                            # the torch head in the frame (the warp run backwards)
                            g = gaxis / np.hypot(*gaxis); gn = np.array([-g[1], g[0]])
                            n_ = np.array([-D[1], D[0]])
                            rel = (np.array(Wi['point'], float) - q0) * sc
                            t = fist + D * (rel @ g) + n_ * (rel @ gn)
                        best = (score, inside, sxp[:, padw:padw + FW], syp[:, padw:padw + FW], rgb_i, t)
            _, a, sx, sy, rgb, tip = best
        col = A.sample(rgb, sx, sy)
        if vis is not None:
            a = a * vis
        elif kind == 'shield':
            if view == 'back':
                # from behind, his arm lies across the inside of the shield
                arm = A.capsule(hd['S'], E, 16, gx, gy) | A.capsule(E, Wr, 13, gx, gy) | ndimage.binary_dilation(hand, iterations=1)
                a[arm & (base[..., 3] > 100)] = 0
        else:
            # his hand and forearm in front of what he holds
            front = ndimage.binary_dilation(hand, iterations=1) | A.capsule(E + 0.35 * (Wr - E), Wr, 11, gx, gy)
            a[front & (base[..., 3] > 100)] = 0
        if kind == 'torch':
            ok = tip is not None and 0 <= tip[0] < FW and -PAD <= tip[1] < FH
            if ok and vis is not None:
                ix, iy = int(round(tip[0])), int(round(tip[1])) + PAD
                ok = bool(vis[min(max(iy, 0), FHP - 1), min(max(ix, 0), FW - 1)])
            anchors.append([round(float(tip[0]), 1), round(float(tip[1]) + PAD, 1)] if ok else None)
        lay = np.zeros((FHP, FW, 4), np.float32)
        lay[..., :3] = col
        lay[..., 3] = a * 255
        layer[:, f * FW:(f + 1) * FW] = lay
    out = IMG + 'player_layer_' + iid + '.png'
    A.save_layer(layer, out)
    return out, anchors


if __name__ == '__main__':
    found = {}
    for iid in (sys.argv[1:] or ITEMS):
        out, anchors = build(iid)
        print(out)
        if anchors:
            found[iid] = anchors
    if found:
        print('anchors', json.dumps(found))
