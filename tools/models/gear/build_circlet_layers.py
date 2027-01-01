"""Put a crown or circlet on the player's head from a single item picture
(2027-01-01: the Crown of Kazharoth, Morvessa's Diadem; Danny has no sheets
for these).

    python3 build_circlet_layers.py [id ...]      (default: both)

Writes assets/images/player_layer_<id>.png: the walk sheet's 9 cells, each
with PAD empty pixels on top (the crown's flames rise above his head); the
game draws cells 6-8 again for walking left.
The pictures show the ring from the front and a little above, which is how
the game's camera sees his head, so:
  front  the picture as it is, its band on his brow
  back   the picture mirrored, with the band beside the jewel carried across
         where the jewel was (there's no jewel on the back)
  side   the picture's left half and its jewel (the ring from its front jewel
         back round one side), stretched to his head's depth, the jewel at his
         brow
"""
import sys, numpy as np
from PIL import Image
from scipy import ndimage
import build_armor_layers as A

FW, FH, NF = A.FW, A.FH, A.NF
PAD = 140
IMG = A.HERE + '/../../../assets/images/'
VIEW = ['front'] * 3 + ['back'] * 3 + ['side'] * 3
# width: across his head from the front (frame px); band: the picture's y at
# the bottom of the front band, put `brow` px below the top of his hair;
# jewel: the picture's x range of the front jewel (left out from behind)
ITEMS = {
    'kazharoth_crown':  dict(img='crown of kazharoth.png', width=70, band=402, brow=27, jewel=(205, 295)),
    'morvessas_diadem': dict(img='morvessas_diadem.png',   width=66, band=300, brow=22, jewel=(205, 295)),
}


def head(alpha):
    """top of his hair, and his head's left/right edge just above the brow"""
    a = alpha > 100
    top = np.nonzero(a[:140].any(1))[0].min()
    xs = np.nonzero(a[top + 30])[0]
    return top, xs.min(), xs.max()


def build(iid):
    W = ITEMS[iid]
    src = np.asarray(Image.open(IMG + W['img']).convert('RGBA')).astype(np.float32)
    al = src[..., 3]
    x0, y0, x1, y1 = Image.fromarray(al.astype(np.uint8)).getbbox()
    cx = (x0 + x1) / 2
    idx = ndimage.distance_transform_edt(al < 20, return_distances=False, return_indices=True)
    rgb = src[..., :3][idx[0], idx[1]]            # colours stretched past the edges
    s = W['width'] / (x1 - x0)                    # picture px -> frame px
    sheet = np.asarray(Image.open(A.SHEET).convert('RGBA'))
    layer = np.zeros((FH + PAD, FW * NF, 4), np.float32)
    gy, gx = np.mgrid[-PAD:FH, 0:FW].astype(np.float32)
    for f in range(NF):
        base = sheet[:, f * FW:(f + 1) * FW]
        top, hl, hr = head(base[..., 3])
        v = VIEW[f]
        by = top + W['brow']                      # frame y of the band's bottom
        sy = W['band'] + (gy - by) / s
        if v == 'side':
            # left half, its right edge (the jewel) at his brow
            # (half the picture spans his head's whole depth; the whole jewel
            # is kept, standing just proud of his brow)
            j1 = W['jewel'][1]
            sx = j1 + (gx - (hr + 9)) * (j1 - x0) / (hr - hl + 12)
            col_src = rgb
        else:
            mid = (hl + hr) / 2
            sx = cx + (gx - mid) / s
            if v == 'back':
                sx = 2 * cx - sx                  # mirrored
                # no jewel from behind: the band next to it carries on instead
                j0, j1 = W['jewel']
                inj = (sx > j0) & (sx < j1)
                sx = np.where(inj, sx + (j1 - j0), sx)
            col_src = rgb
        a = ndimage.map_coordinates(al, [sy, sx], order=1, cval=0)
        if v == 'side':
            a *= np.clip((W['jewel'][1] - sx) / 22, 0, 1)   # the ring turning away past the jewel
        col = np.stack([ndimage.map_coordinates(col_src[..., c], [sy, sx], order=1, cval=0) for c in range(3)], -1)
        lay = np.zeros((FH + PAD, FW, 4), np.float32)
        lay[..., :3] = col
        lay[..., 3] = a
        layer[:, f * FW:(f + 1) * FW] = lay
    out = IMG + 'player_layer_' + iid + '.png'
    A.save_layer(layer, out)
    return out


if __name__ == '__main__':
    for iid in sys.argv[1:] or list(ITEMS):
        print(build(iid))
