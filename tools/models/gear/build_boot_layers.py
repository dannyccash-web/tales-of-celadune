"""Fit Danny's boot sheets (a pair from the front, a pair from the back, one
boot from the side, toe to the right) onto the player's walk sheet, one
transparent layer per pair of boots (2026-12-31).

    python3 build_boot_layers.py <boot sheet.png> <out layer.png>

Each of the player's boots (below the boot top, split by leg) takes the
matching boot from the sheet through an affine map: top of the shaft to the top
of his boot, the sole to his sole, and in the side frames the heel and toe to
his heel and toe, so a foot pushing off or landing tilts the boot with it.
Taller boots (Coldforge) keep their height and reach further up his shin.
Uses the joints and boot tops of build_armor_layers.py.
"""
import sys, numpy as np
from PIL import Image
from scipy import ndimage
import build_armor_layers as A

FW, FH, NF = A.FW, A.FH, A.NF


def boot_parts(al):
    """the five boots on the sheet: front L, front R, back L, back R, side"""
    lab, k = ndimage.label(al)
    objs = [(o, i + 1) for i, o in enumerate(ndimage.find_objects(lab)) if (lab[o] == i + 1).sum() > 5000]
    objs.sort(key=lambda t: t[0][1].start)
    out = []
    for o, i in objs:
        m = lab == i
        ys, xs = np.nonzero(m)
        y0, y1 = ys.min(), ys.max(); h = y1 - y0
        top = xs[ys < y0 + 0.05 * h].mean()
        bot = xs[ys > y1 - 0.05 * h].mean()
        mid = ys > y0 + 0.25 * h
        mid &= ys < y0 + 0.35 * h
        hw = (xs[mid].max() - xs[mid].min()) / 2
        low = ys > y1 - 0.3 * h
        toe_x = xs[low].max(); heel_x = xs[ys > y1 - 0.12 * h].min()
        out.append(dict(top=np.array([top, y0], float), bot=np.array([bot, y1], float), hw=hw,
                        toe=np.array([toe_x, ys[low][xs[low] == toe_x].mean()], float),
                        heel=np.array([heel_x, y1], float), h=h, w=xs.max() - xs.min(), mask=m))
    return out


def affine(src3, dst3):
    """2x3 matrix taking dst points to src points (for sampling)"""
    S = np.asarray(src3, float); D = np.asarray(dst3, float)
    M = np.linalg.solve(np.c_[D, np.ones(3)], S)     # [x y 1] @ M = src
    return M


def affine_lsq(src, dst):
    """least-squares 2x3 matrix taking dst points to src points"""
    S = np.asarray(src, float); D = np.asarray(dst, float)
    return np.linalg.lstsq(np.c_[D, np.ones(len(D))], S, rcond=None)[0]


def build(path, out):
    rgb, al = A.load_armor(path)
    parts = boot_parts(al)
    fl, fr, bl, br, side = parts
    sheet = np.asarray(Image.open(A.SHEET).convert('RGBA')).astype(np.float32)
    layer = np.zeros_like(sheet)
    gy, gx = np.mgrid[0:FH, 0:FW].astype(np.float32)
    for f in range(NF):
        P = {k: np.array(v[:2]) for k, v in A.POSE[f].items()}
        for k, v in A.POSE_FIX.get(f, {}).items(): P[k] = np.array(v, float)
        base = sheet[:, f * FW:(f + 1) * FW]
        alpha = base[..., 3] / 255.0
        view = A.VIEW[f]
        legs = sorted(['l', 'r'], key=lambda s: P[s + 'hip'][0])
        if view == 'side':
            legs = sorted(['l', 'r'], key=lambda s: P[s + 'an'][0])       # rear foot first
        # which leg each pixel belongs to: the nearer shin
        dist = {}
        for s in ('l', 'r'):
            a, b = P[s + 'kn'], P[s + 'an'] + (P[s + 'an'] - P[s + 'kn']) * 0.3
            d = b - a; L2 = (d ** 2).sum()
            t = np.clip(((gx - a[0]) * d[0] + (gy - a[1]) * d[1]) / L2, 0, 1)
            dist[s] = np.hypot(gx - (a[0] + t * d[0]), gy - (a[1] + t * d[1]))
        col = np.zeros((FH, FW, 3), np.float32); lay_a = np.zeros((FH, FW), np.float32)
        # one boot per leg; standing side-on (frame 8) the two feet are one shape
        jobs = [(i, s) for i, s in enumerate(legs)] if f != 8 else [(1, legs[1])]
        for i, s in jobs:
            kn, an = P[s + 'kn'], P[s + 'an']
            by = A.BOOT_Y[f][i]
            tt = np.clip((by - kn[1]) / max(1.0, an[1] - kn[1]), 0, 1)
            btop = kn + tt * (an - kn)
            shin = (an - kn) / np.hypot(*(an - kn))
            zone = alpha > 0.05
            if f != 8: zone &= dist[s] <= dist[legs[1 - i]]
            # below the boot top, measured along the shin
            along = (gx - btop[0]) * shin[0] + (gy - btop[1]) * shin[1]
            zone &= along > -2
            ys, xs = np.nonzero(zone)
            if len(ys) < 50: continue
            y1 = ys.max(); bh = max(20.0, y1 - btop[1])
            if view == 'side':
                src = side
                low = ys > y1 - 0.35 * bh
                toe_x = xs[low].max(); toe = np.array([toe_x, ys[low][xs[low] == toe_x].mean()])
                hb = ys > y1 - 0.18 * bh
                heel_x = xs[hb].min(); heel = np.array([heel_x, ys[hb][xs[hb] == heel_x].max()])
                foot = np.hypot(*(toe - heel))
                # the boot's own height for this foot length, at least a little
                # past his boot top (over his trouser cuff) and short of his knee
                up = (btop - heel) / np.hypot(*(btop - heel))
                tall = max(np.hypot(*(btop - heel)) + 16, src['h'] / np.hypot(*(src['toe'] - src['heel'])) * foot * 0.92)
                tall = min(tall, np.hypot(*(kn - heel)) - 10)
                top = heel + up * tall
                # also match the shaft's width just under his boot top, so the
                # new boot covers his old one (a foot pushing off looks wide)
                n = np.array([-up[1], up[0]])
                band = zone & (np.abs(((gx - btop[0]) * -up[0] + (gy - btop[1]) * -up[1]) - 14) < 5)
                pts_s = [src['top'], src['heel'], src['toe']]; pts_t = [top, heel, toe]
                if band.sum() > 10:
                    v = (gx[band] - btop[0]) * n[0] + (gy[band] - btop[1]) * n[1]
                    c = btop - up * 14
                    frac = np.hypot(*(c - heel)) / tall           # how far up the new boot that row is
                    sc = src['heel'] + frac * (src['top'] - src['heel']) * 1.0
                    sup = (src['top'] - src['heel']) / np.hypot(*(src['top'] - src['heel']))
                    sn = np.array([-sup[1], sup[0]])
                    ms = src['mask']; ys_, xs_ = np.nonzero(ms)
                    near = np.abs((xs_ - sc[0]) * sup[0] + (ys_ - sc[1]) * sup[1]) < 4
                    if near.sum() > 4:
                        vs = (xs_[near] - sc[0]) * sn[0] + (ys_[near] - sc[1]) * sn[1]
                        pts_s += [sc + sn * vs.min(), sc + sn * vs.max()]
                        pts_t += [c + n * v.min(), c + n * v.max()]
                M = affine_lsq(pts_s, pts_t)
            else:
                src = (fl, fr)[i] if view == 'front' else (bl, br)[i]
                bot = np.array([xs[ys > y1 - 6].mean(), y1], float)
                mid = (ys > btop[1] + 6) & (ys < btop[1] + 22)
                hw = (xs[mid].max() - xs[mid].min()) / 2 if mid.sum() else 18
                up = (btop - bot) / np.hypot(*(btop - bot))
                tall = max(np.hypot(*(btop - bot)) + 12, src['h'] / (2 * src['hw']) * (2 * hw) * 0.8)
                tall = min(tall, np.hypot(*(kn - bot)) - 10)
                top = bot + up * tall
                side_v = np.array([-up[1], up[0]])
                if side_v[0] < 0: side_v = -side_v
                M = affine([src['top'], src['bot'], src['top'] + np.array([src['hw'], 0])],
                           [top, bot, top + side_v * hw])
            sx = gx * M[0, 0] + gy * M[1, 0] + M[2, 0]
            sy = gx * M[0, 1] + gy * M[1, 1] + M[2, 1]
            inside = (sx >= 0) & (sy >= 0) & (sx < al.shape[1] - 1) & (sy < al.shape[0] - 1)
            # only this boot's own outline (not its neighbours on the sheet)
            sa = ndimage.map_coordinates(src['mask'].astype(np.float32), [np.clip(sy, 0, al.shape[0] - 1), np.clip(sx, 0, al.shape[1] - 1)], order=1) * inside
            # inside his own boot: all of it; elsewhere the new boot's outline
            # (taller boots climb his shin, wider ones stick out a little)
            a = np.maximum(np.where(zone, alpha, 0), np.where(sa > 0.5, sa, 0))
            c = A.sample(rgb, sx, sy)
            m = a > 0
            col[m] = c[m]; lay_a[m] = a[m]       # the front leg's boot goes over the rear one
        lay = np.zeros((FH, FW, 4), np.float32)
        lay[..., :3] = col; lay[..., 3] = lay_a * 255
        layer[:, f * FW:(f + 1) * FW] = lay
    Image.fromarray(np.clip(layer, 0, 255).astype(np.uint8)).save(out, optimize=True)


if __name__ == '__main__':
    build(sys.argv[1], sys.argv[2])
