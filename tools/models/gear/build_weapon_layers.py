"""Put held things on the player's walk sheet (2026-12-31, reworked 2027-01-01):
main-hand weapons and the off-hand torch, shields and cursed staff.

    python3 build_weapon_layers.py [id ...]          (default: all)

Writes assets/images/player_layer_<id>.png in the padded layout render3d
uses for the player (manifest player.padTop / padX / leftCells): 12 cells,
each the 302x508 walk-sheet cell with PAD_X empty pixels either side and
PAD_TOP above, so a weapon can reach out past his body or above his head.
Cells 0-8 are the walk sheet's; cells 9-11 are the side frames again for
WALKING LEFT (the game mirrors them): facing right his right hand (main) is
the near one, facing left it's the far one, so those cells swap the hands.
Prints the torch's flame points and his fists (manifest player.anchors).

Main hand = his right, off hand = his left. Something in the far hand, or
anything at all while we see his back (2027-01-01), only shows where his
body doesn't hide it.
  blade   held out from his fist, not along his arm: side-on pointing
          forward; from the front pointing toward us and out (so it looks
          short, pointing down and out); from behind pointing away and out
          (short, up and out, behind him)
  pole    stands upright in his fist, side-on leaning clear of his face
  torch   upright in his fist, its painted flame cut off (the game draws a
          live flame at the head)
  shield  Danny's sheet (front, back, side), its face turned out to his left:
          its edge from the front and from behind, its inside (behind him)
          walking right, its face walking left
The fishing rod isn't a layer: render3d draws and swings it while he fishes.
Everything is measured by eye on the pictures; each cell uses a picture as
drawn or mirrored, whichever keeps more of it in the cell.
"""
import sys, math, json, numpy as np
from PIL import Image
from scipy import ndimage
import build_armor_layers as A
import build_hand_layers as H

FW, FH, NF = A.FW, A.FH, A.NF
PAD = 140                 # empty pixels above each cell (render3d: padTop)
PAD_X = 160               # empty pixels either side of each cell (render3d: padX)
CELLS = NF + 3            # 9 walk-sheet cells + the 3 side cells walking left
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
    # held like a sword (Danny, 2027-01-01), half its old size
    'staff':               dict(img='ysras_staff.png',         kind='blade', grip=(341, 352), point=(75, 40), length=134, hand='off'),
    'torch':               dict(img='Torch.png',               kind='torch', grip=(130, 405), point=(353, 166), butt=(70, 470), length=108, hand='off'),
    'small_shield':        dict(sheet='small_shield_sprites.png', kind='shield', size=104, hand='off'),
    'large_shield':        dict(sheet='large_shield_sprites.png', kind='shield', size=205, hand='off'),
}
OUT = 30             # degrees a blade held out toward/away from us also points outward
PITCH = 35           # the 3D camera's angle below the horizon: a blade pointing at us looks shorter by sin(PITCH)
SIDE_OUT = 70        # side-on: degrees the blade is turned forward from his forearm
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
    """x range of his head between brow and chin (padded alpha; x in frame px)"""
    a = alpha[PAD + 20:PAD + 95] > 100
    xs = np.nonzero(a.any(0))[0] - PAD_X
    return xs.min(), xs.max()


def sample_alpha(al, sx, sy):
    return ndimage.map_coordinates(al, [sy, sx], order=1, cval=0)


def frame_hands(f, left, base, gx, gy):
    """(main hand, off hand), each: wrist W, elbow E, shoulder S, fist, hand
    mask, near (in front of his body). left = the side cell walking left."""
    P = H.pose(f)
    skin = H.skin_of(base)
    view = A.VIEW[f]
    if view == 'side':
        near = A.NEAR_ARM[f]
        far = 'l' if near == 'r' else 'r'
        main, off = (far, near) if left else (near, far)
    else:
        near = None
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
        out.append(dict(side=s, W=Wr, E=E, S=P[s + 'sh'], fist=fist, hand=hand,
                        near=(view != 'side' or s == near)))
    return out, skin


def fits(p):
    return -PAD_X + 6 <= p[0] <= FW + PAD_X - 6 and -PAD + 4 <= p[1] <= FH - 4


def blade_dir(view, hand_main, Wr, E):
    """a blade held out from the fist: (screen direction, length factor)"""
    if view == 'side':
        fd = Wr - E
        ang = math.degrees(math.atan2(fd[0], fd[1])) + SIDE_OUT     # from straight down, + = forward
        ang = max(55.0, min(ang, 95.0))
        return unit_deg(ang), 1.0
    # pointing toward us (front) or away (back), and out to his side: seen
    # from the camera that's short, down (toward us) or up (away), and out
    o, sp = math.radians(OUT), math.sin(math.radians(PITCH))
    out_x = -1 if (view == 'front') == hand_main else 1          # his right is image-left from the front
    v = np.array([out_x * math.sin(o), (1 if view == 'front' else -1) * math.cos(o) * sp])
    k = np.hypot(*v)
    return v / k, k


def stick_options(W, view, hd, main, base, kind, behind):
    """ways to hold a blade, pole or torch: [(direction, image grip, image
    axis, frame px per picture px)]"""
    fist, Wr, E = hd['fist'], hd['W'], hd['E']
    if kind == 'blade':
        g, pt = np.array(W['grip'], float), np.array(W['point'], float)
        D, k = blade_dir(view, main, Wr, E)
        L = W['length'] * k
        # keep it in the cell: turn it down a little at a time if it isn't
        while not fits(fist + L * D) and D[1] < 0.99:
            a = math.atan2(D[0], D[1])
            a -= math.copysign(math.radians(3), a)
            D = np.array([math.sin(a), math.cos(a)])
        return [(D, g, pt - g, L / np.hypot(*(pt - g)))]
    if kind == 'torch':
        g, pt = np.array(W['grip'], float), np.array(W['point'], float)
        L = W['length']
        sc = L / np.hypot(*(pt - g))
        if behind and view == 'back':
            tilts = np.arange(-30, 31, 3.0)        # leaning out either way, so its head shows past his body
        elif behind:
            tilts = np.arange(0, 25, 3.0)          # a few forward leans, keep the one that shows most
        elif view == 'side':
            tilts = [12.0]                         # in the near hand: leaning a little forward
        else:
            tilts = [10.0 if view == 'front' else -10.0]   # leaning out, away from his body
        opts = [(unit_deg(t, up=True), g, pt - g, sc) for t in tilts if fits(fist + L * unit_deg(t, up=True))]
        return opts or [(unit_deg(0, up=True), g, pt - g, sc)]
    # pole: top end up, its top at `top`
    top_y = W.get('top', POLE_TOP)
    top, butt = np.array(W['point'], float), np.array(W['butt'], float)
    span = W.get('bottom', POLE_BUTT) - top_y
    h0, h1 = head_span(base[..., 3])
    def option(t):
        c = math.cos(math.radians(t))
        sc = span / c / np.hypot(*(top - butt))
        q0 = top + (butt - top) * ((fist[1] - top_y) / c / sc) / np.hypot(*(top - butt))
        return (unit_deg(t, up=True), q0, top - butt, sc)
    if view != 'side':
        return [option(0.0)]
    if behind:
        return [option(t) for t in np.arange(2, 15, 2.0)]     # a small forward lean, like the near hand's
    for t in sorted(np.arange(-14, 31, 1.0), key=lambda t: abs(t - 8)):
        xs = [fist[0] + math.tan(math.radians(t)) * (fist[1] - y) for y in (25, 60, 95)]
        ttop = fist[0] + math.tan(math.radians(t)) * (fist[1] - top_y)
        if all(x < h0 - 8 or x > h1 + 8 for x in xs) and -PAD_X + 28 <= ttop <= FW + PAD_X - 28:
            return [option(t)]
    return [option(8.0)]


def mirrored(W, rgb, al, w):
    M = dict(W)
    for k in ('grip', 'point', 'butt'):
        if k in W:
            M[k] = (w - W[k][0], W[k][1])
    return M, rgb[:, ::-1].copy(), al[:, ::-1].copy()


def cell_frame(c):
    """walk-sheet frame for a cell, and whether it's the walking-left copy"""
    return (c, False) if c < NF else (c - 3, True)


def hands_anchors():
    """his fists in every cell (padded px): {main: [...], off: [...]}"""
    sheet = np.asarray(Image.open(A.SHEET).convert('RGBA')).astype(np.float32)
    gy, gx = np.mgrid[-PAD:FH, -PAD_X:FW + PAD_X].astype(np.float32)
    out = {'main': [], 'off': []}
    for c in range(CELLS):
        f, left = cell_frame(c)
        base = np.pad(sheet[:, f * FW:(f + 1) * FW], ((PAD, 0), (PAD_X, PAD_X), (0, 0)))
        (mh, oh), _ = frame_hands(f, left, base, gx, gy)
        for k, hd in (('main', mh), ('off', oh)):
            out[k].append([round(float(hd['fist'][0]) + PAD_X, 1), round(float(hd['fist'][1]) + PAD, 1)])
    return out


def build(iid):
    W0 = dict(ITEMS[iid])
    kind = W0['kind']
    off = W0.get('hand') == 'off'
    sheet = np.asarray(Image.open(A.SHEET).convert('RGBA')).astype(np.float32)
    CW, CH = FW + 2 * PAD_X, FH + PAD
    layer = np.zeros((CH, CW * CELLS, 4), np.float32)
    gy, gx = np.mgrid[-PAD:FH, -PAD_X:FW + PAD_X].astype(np.float32)
    padw = 200
    gyp, gxp = np.mgrid[-PAD:FH, -PAD_X - padw:FW + PAD_X + padw].astype(np.float32)
    if 'sheet' in W0:
        rgb_s, views = load_sheet(W0['sheet'])
    else:
        rgb0, al0 = load_picture(W0['img'], kind)
    anchors = []
    for c in range(CELLS):
        f, left = cell_frame(c)
        base = np.pad(sheet[:, f * FW:(f + 1) * FW], ((PAD, 0), (PAD_X, PAD_X), (0, 0)))
        view = A.VIEW[f]
        (mh, oh), skin = frame_hands(f, left, base, gx, gy)
        hd, other = (oh, mh) if off else (mh, oh)
        Wr, E, fist, hand = hd['W'], hd['E'], hd['fist'], hd['hand']
        # behind his body: the far hand side-on, and anything at all while we
        # see his back (2027-01-01, Danny)
        behind = not hd['near'] or view == 'back'
        vis = None
        if behind:
            vis = base[..., 3] < 128
            if view == 'side':
                # his far forearm/hand shows where it swings clear of his body;
                # his near arm is always in front
                far = A.capsule(E, Wr + 1.6 * (fist - Wr), 15, gx, gy) & skin
                near = ndimage.binary_dilation(other['hand'], iterations=2) | A.capsule(other['E'], other['W'], 14, gx, gy)
                vis = (vis | ndimage.binary_dilation(far, iterations=2)) & ~near
        h0, h1 = head_span(base[..., 3])
        tip = None
        if kind == 'shield':
            # its face turned out to his left (2027-01-01, Danny): from the
            # front or behind we see its edge; side-on walking right his left
            # is the far side, so we see the inside of it behind him; walking
            # left, its face, in front of him
            if view == 'side':
                v = views['back'] if not left else views['front']
            else:
                v = views['side']
            if vis is not None and view == 'side':
                # on his far arm it's further away than the arm itself
                vis = (base[..., 3] < 128) & ~ndimage.binary_dilation(other['hand'], iterations=2)
            s = W0['size'] / (views['front']['box'][3] - views['front']['box'][1])
            M = E + 0.6 * (Wr - E)              # the middle of his forearm
            if view != 'side':
                # the edge stands just outside his forearm (his left: image
                # right from the front, image left from behind)
                M = M + np.array([(1 if view == 'front' else -1) * 0.12 * W0['size'], 0.0])
            cc = np.array(v['centre'])
            sx = cc[0] + (gx - M[0]) / s
            sy = cc[1] + (gy - M[1]) / s
            a, rgb = sample_alpha(v['alpha'], sx, sy), rgb_s
        else:
            best = None
            for Wi, rgb_i, al_i in ((W0, rgb0, al0), mirrored(W0, rgb0, al0, rgb0.shape[1] - 1)):
                for D, q0, gaxis, sc in stick_options(Wi, view, hd, not off, base, kind, behind):
                    sxp, syp, _ = H.warp(fist, D, q0, gaxis, sc, gxp, gyp)
                    ap = sample_alpha(al_i, sxp, syp)
                    inside = ap[:, padw:padw + CW]
                    lost = ap.sum() - inside.sum()
                    score = (inside * vis).sum() if vis is not None else inside.sum()
                    # nothing should sit in front of his face
                    face = inside[PAD + 18:PAD + 100, max(0, PAD_X + h0 - 4):PAD_X + h1 + 5]
                    score -= 3 * lost + 6 * face.sum()
                    if best is None or score > best[0] + 30:
                        t = None
                        if kind == 'torch':
                            # the torch head in the cell (the warp run backwards)
                            g = gaxis / np.hypot(*gaxis); gn = np.array([-g[1], g[0]])
                            n_ = np.array([-D[1], D[0]])
                            rel = (np.array(Wi['point'], float) - q0) * sc
                            t = fist + D * (rel @ g) + n_ * (rel @ gn)
                        best = (score, inside, sxp[:, padw:padw + CW], syp[:, padw:padw + CW], rgb_i, t)
            _, a, sx, sy, rgb, tip = best
        col = A.sample(rgb, sx, sy)
        if vis is not None:
            a = a * vis
        elif kind == 'shield':
            pass                                # strapped outside his arm: it covers the arm
        else:
            # his hand and forearm in front of what he holds
            front = ndimage.binary_dilation(hand, iterations=1) | A.capsule(E + 0.35 * (Wr - E), Wr, 11, gx, gy)
            a[front & (base[..., 3] > 100)] = 0
        if kind == 'torch':
            ok = tip is not None and fits(tip)
            if ok and vis is not None:
                ix, iy = int(round(tip[0])) + PAD_X, int(round(tip[1])) + PAD
                ok = bool(vis[min(max(iy, 0), CH - 1), min(max(ix, 0), CW - 1)])
            anchors.append([round(float(tip[0]) + PAD_X, 1), round(float(tip[1]) + PAD, 1)] if ok else None)
        lay = np.zeros((CH, CW, 4), np.float32)
        lay[..., :3] = col
        lay[..., 3] = a * 255
        layer[:, c * CW:(c + 1) * CW] = lay
    out = IMG + 'player_layer_' + iid + '.png'
    A.save_layer(layer, out)
    return out, anchors


if __name__ == '__main__':
    found = {}
    ids = sys.argv[1:] or list(ITEMS)
    for iid in ids:
        out, anchors = build(iid)
        print(out)
        if anchors:
            found[iid] = anchors
    found.update(hands_anchors())
    print('anchors', json.dumps(found))
