"""Fit Danny's glove sheets (two palms, two backs, one side view) onto the
player's walk sheet, one transparent layer per pair (2026-12-31).

    python3 build_hand_layers.py <sheet.png> <out layer.png>

The player's hands are small and curled, the gloves in the sheet flat and
open, so the glove is not pasted on: each of his hands (found by its skin
colour round the wrist) takes the glove's colours and keeps its own shading,
so a fist stays a fist. The cuff is the glove's own cuff, laid up his forearm
from the wrist.
"""
import sys, json, numpy as np
from PIL import Image
from scipy import ndimage
import build_armor_layers as A

FW, FH, NF = A.FW, A.FH, A.NF
# where MediaPipe got a hand wrong (frame 4's left hand was on the sword hilt)
HAND_FIX = {3: {'rel': (236, 178), 'rwr': (229, 222), 'ridx': (219, 244)},
            4: {'lel': (66, 168), 'lwr': (84, 184), 'lidx': (93, 194)}}


def pose(f):
    P = {k: np.array(v[:2], float) for k, v in A.POSE[f].items()}
    for src in (A.POSE_FIX, HAND_FIX):
        for k, v in src.get(f, {}).items():
            P[k] = np.array(v, float)
    return P


def skin_of(base):
    rgb = base[..., :3]
    s = rgb.sum(-1) + 1
    r, g, lum = rgb[..., 0] / s, rgb[..., 1] / s, rgb.mean(-1)
    # lit skin, or skin in shadow (redder than the leather pouch and trousers)
    return (base[..., 3] > 150) & (r > 0.42) & (r < 0.52) & (g > 0.283) & (g < 0.323) & ((lum > 84) | ((r > 0.468) & (lum > 40)))


def hand_mask(skin, W, E, I, gx, gy):
    """his hand: skin past the wrist, joined to it, within reach of it"""
    fd = (W - E) / max(1.0, np.hypot(*(W - E)))
    tip = W + 2.3 * (I - W)
    reach = A.capsule(W, tip, 17, gx, gy) | (np.hypot(gx - W[0], gy - W[1]) < 15)
    past = ((gx - W[0]) * fd[0] + (gy - W[1]) * fd[1]) > -3
    m = ndimage.binary_closing(skin & reach & past, iterations=2)
    m = ndimage.binary_fill_holes(m)
    lab, n = ndimage.label(m)
    if not n:
        return m
    # the piece nearest the wrist and the knuckles
    cen = [np.array([gx[lab == i].mean(), gy[lab == i].mean()]) for i in range(1, n + 1)]
    d = [min(np.hypot(*(c - W)), np.hypot(*(c - I))) for c in cen]
    sz = ndimage.sum(m, lab, range(1, n + 1))
    keep = [i + 1 for i in range(n) if sz[i] > 25 and d[i] < 28]
    return np.isin(lab, keep) if keep else m


def glove_parts(path):
    src = np.asarray(Image.open(path).convert('RGBA')).astype(np.float32)
    al = src[..., 3] > 100
    idx = ndimage.distance_transform_edt(~al, return_distances=False, return_indices=True)
    rgb = src[..., :3][idx[0], idx[1]]
    lab, n = ndimage.label(al)
    sz = ndimage.sum(al, lab, range(1, n + 1))
    keep = np.argsort(sz)[::-1][:5] + 1
    objs = ndimage.find_objects(lab)
    comps = sorted([(objs[i - 1], lab == i) for i in keep], key=lambda c: c[0][1].start)
    out = []
    for sl, m in comps:
        y0, y1 = sl[0].start, sl[0].stop
        rows = m.any(1)
        widths = m.sum(1)
        def centre(y):
            xs = np.nonzero(m[y])[0]
            return np.array([(xs.min() + xs.max()) / 2, y], float)
        top = centre(y0 + 3)
        # the wrist: the narrowest row between the cuff and the knuckles
        a, b = int(y0 + 0.30 * (y1 - y0)), int(y0 + 0.55 * (y1 - y0))
        wy = a + int(np.argmin(widths[a:b]))
        tipy = y1 - 3
        ys, xs = np.nonzero(m[int(y1 - 0.08 * (y1 - y0)):y1])
        tip = np.array([xs.mean(), tipy], float)
        out.append(dict(m=m.astype(np.float32), top=top, wrist=centre(wy), tip=tip))
    return rgb, out


def warp(p0, axis, q0, gaxis, s, gx, gy):
    """frame px -> sheet px: p0/axis on the player match q0/gaxis on the
    sheet, s = frame px per sheet px"""
    a = axis / np.hypot(*axis); n = np.array([-a[1], a[0]])
    g = gaxis / np.hypot(*gaxis); gn = np.array([-g[1], g[0]])
    t = (gx - p0[0]) * a[0] + (gy - p0[1]) * a[1]
    q = (gx - p0[0]) * n[0] + (gy - p0[1]) * n[1]
    return q0[0] + (t * g[0] + q * gn[0]) / s, q0[1] + (t * g[1] + q * gn[1]) / s, t


def build(path, out):
    rgb, G = glove_parts(path)
    sheet = np.asarray(Image.open(A.SHEET).convert('RGBA')).astype(np.float32)
    layer = np.zeros((FH, FW * NF, 4), np.float32)
    gy, gx = np.mgrid[0:FH, 0:FW].astype(np.float32)
    for f in range(NF):
        P = pose(f)
        base = sheet[:, f * FW:(f + 1) * FW]
        skin = skin_of(base)
        lum = base[..., :3].mean(-1)
        col = np.zeros((FH, FW, 3), np.float32); al = np.zeros((FH, FW), np.float32)
        view = A.VIEW[f]
        hands = sorted('lr', key=lambda s: P[s + 'wr'][0])
        for i, s in enumerate(hands):
            W, E, I = P[s + 'wr'], P[s + 'el'], P[s + 'idx']
            g = G[4] if view == 'side' else G[2 + i]
            H = hand_mask(skin, W, E, I, gx, gy)
            if H.sum() < 20:
                continue
            ys, xs = np.nonzero(H)
            c = np.array([xs.mean(), ys.mean()])
            hd = c - W
            hd /= max(1e-3, np.hypot(*hd))
            reach = ((xs - W[0]) * hd[0] + (ys - W[1]) * hd[1]).max()
            gl = np.hypot(*(g['tip'] - g['wrist']))
            sc = max(reach, 20) / gl
            # the hand: glove colours, his own shading
            sx, sy, _ = warp(W, hd, g['wrist'], g['tip'] - g['wrist'], sc, gx, gy)
            gc = A.sample(rgb, sx, sy)
            Hd = ndimage.binary_dilation(H, iterations=1)
            shade = lum / max(1.0, np.median(lum[H]))
            hc = gc * np.clip(0.5 + 0.5 * shade, 0.6, 1.3)[..., None]
            col[Hd] = hc[Hd]; al[Hd] = np.maximum(al[Hd], (base[..., 3] / 255.0)[Hd])
            # the cuff, up the forearm from the wrist
            fd = W - E
            cx, cy, t = warp(W, fd, g['wrist'], g['tip'] - g['wrist'], sc, gx, gy)
            ca = ndimage.map_coordinates(g['m'], [cy, cx], order=1, cval=0)
            cuff = (ca > 0.5) & (t <= 1.5) & (t > -np.hypot(*(g['wrist'] - g['top'])) * sc - 2)
            if view == 'side' and s != A.NEAR_ARM[f]:
                # the far arm is behind his body: only where his forearm shows
                cuff &= ndimage.binary_dilation(skin, iterations=3)
            cc = A.sample(rgb, cx, cy)
            col[cuff] = cc[cuff]; al[cuff] = 1.0
        lay = np.zeros((FH, FW, 4), np.float32)
        lay[..., :3] = col; lay[..., 3] = al * 255
        layer[:, f * FW:(f + 1) * FW] = lay
    A.save_layer(layer, out)


if __name__ == '__main__':
    build(sys.argv[1], sys.argv[2])
