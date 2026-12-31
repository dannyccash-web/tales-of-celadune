"""Fit Danny's headwear sheets (front, back, side facing right) onto the
player's walk sheet, one transparent layer per helm or hood (2026-12-31).

    python3 build_head_layers.py <sheet.png> <out layer.png> [helm|hood]

Each view of the headwear is scaled once (the same size in every frame) and
placed on the player's head: centred on it from the front and back, with its
face opening over his face from the side. The dark inside of the face opening
is cut away so his face shows through.
"""
import sys, json, numpy as np
from PIL import Image
from scipy import ndimage
import build_armor_layers as A

HERE = __file__.rsplit('/', 1)[0]
SHEET = HERE + '/../../../assets/images/player_walk_sheet.png'
FW, FH, NF = 302, 508, 9
POSE = {int(k): v for k, v in json.load(open(HERE + '/player_pose.json')).items()}
VIEW = ['front'] * 3 + ['back'] * 3 + ['side'] * 3

# per kind: height on the player (frame px) and where it sits
KIND = {
    # top of the helm above the top of his hair; whole helm height; side:
    # how far its front edge reaches past his nose
    'helm': dict(lift=7, height=96, nose=7),
    # the hood's top above his hair; height down to the bottom of the mantle
    'hood': dict(lift=9, height=142, nose=9),
}


def components(al, n):
    lab, k = ndimage.label(al)
    sz = ndimage.sum(al, lab, range(1, k + 1))
    keep = np.argsort(sz)[::-1][:n] + 1
    objs = ndimage.find_objects(lab)
    out = []
    for i in keep:
        sl = objs[i - 1]
        out.append((sl[1].start, sl[0].start, sl[1].stop, sl[0].stop, lab == i))
    return sorted(out, key=lambda c: c[0])


def opening(rgb, m, bottom_open):
    """the dark inside of the face opening: dark pixels in one big patch,
    filled to its edge"""
    lum = rgb[..., :3].mean(-1)
    dark = m & (lum < 52)
    dark = ndimage.binary_opening(dark, iterations=3)
    lab, k = ndimage.label(dark)
    if not k:
        return np.zeros_like(m)
    sz = ndimage.sum(dark, lab, range(1, k + 1))
    big = lab == (np.argmax(sz) + 1)
    if sz.max() < 0.02 * m.sum():
        return np.zeros_like(m)
    big = ndimage.binary_closing(big, iterations=6)
    return ndimage.binary_dilation(big, iterations=2) & m


def head_box(alpha, f):
    a = alpha > 100
    ys, xs = np.nonzero(a[:120])
    top = ys.min()
    row = a[top + 25]
    lab, _ = ndimage.label(row)
    nx = POSE[f]['nose'][0]
    xs = np.nonzero(row)[0]
    l = lab[xs[np.argmin(abs(xs - nx))]]
    run = np.nonzero(lab == l)[0]
    return top, (run.min() + run.max()) / 2


def build(path, out, kind):
    K = KIND[kind]
    src = np.asarray(Image.open(path).convert('RGBA')).astype(np.float32)
    al = src[..., 3] > 100
    idx = ndimage.distance_transform_edt(~al, return_distances=False, return_indices=True)
    rgb = src[..., :3][idx[0], idx[1]]          # colours stretched past the edges
    comps = dict(zip(['front', 'back', 'side'], components(al, 3)))
    cuts = {}
    for v, (x0, y0, x1, y1, m) in comps.items():
        cuts[v] = opening(src, m, True) if v != 'back' else np.zeros_like(m)
    fh = comps['front'][3] - comps['front'][1]
    s = K['height'] / fh                       # sheet px -> frame px
    sheet = np.asarray(Image.open(SHEET).convert('RGBA'))
    layer = np.zeros((FH, FW * NF, 4), np.float32)
    gy, gx = np.mgrid[0:FH, 0:FW].astype(np.float32)
    for f in range(NF):
        base = sheet[:, f * FW:(f + 1) * FW]
        top, cx = head_box(base[..., 3], f)
        v = VIEW[f]
        x0, y0, x1, y1, m = comps[v]
        if v == 'front' or 'lift_px' not in K:
            # the top of the face opening goes at his brow
            ys = np.nonzero(cuts['front'].any(1))[0]
            otop = (ys.min() - comps['front'][1]) * s if len(ys) and kind == 'helm' else None
            brow = POSE[2]['nose'][1] - K.get('brow', 17)
            K['lift_px'] = (top - (brow - otop)) if otop is not None else K['lift']
        ty = top - K['lift_px']
        if v == 'side':
            tx = POSE[f]['nose'][0] + K['nose'] - (x1 - x0) * s     # left edge
        else:
            tx = cx - (x1 - x0) * s / 2
        # frame px -> sheet px
        sx = x0 + (gx - tx) / s
        sy = y0 + (gy - ty) / s
        # thin slivers left round a cut (a strap edge) read as stray lines
        keep = ndimage.binary_opening(m & ~cuts[v], iterations=6) & m
        a = ndimage.map_coordinates(keep.astype(np.float32), [sy, sx], order=1, cval=0)
        # the inside of the opening is cut only where his head is behind it;
        # elsewhere it stays (the inside of the helm or hood)
        ac = ndimage.map_coordinates(cuts[v].astype(np.float32), [sy, sx], order=1, cval=0)
        a = np.maximum(a, ac * (1 - base[..., 3] / 255.0))
        col = np.stack([ndimage.map_coordinates(rgb[..., c], [sy, sx], order=1, cval=0) for c in range(3)], -1)
        lay = np.zeros((FH, FW, 4), np.float32)
        lay[..., :3] = col
        lay[..., 3] = np.clip((a - 0.25) / 0.5, 0, 1) * 255
        layer[:, f * FW:(f + 1) * FW] = lay
    A.save_layer(layer, out)


if __name__ == '__main__':
    build(sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else 'helm')
