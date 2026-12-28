# Builds assets/models/farm/crops.png (2026-12-28): the side views (bottom
# rows) of Danny's D3_Broadleaf_Crops.png and D3_Tall_Crops_and_Vegetables.png
# packed into one sheet, 4 x 2 cells of 256 x 384, each plant standing on the
# bottom of its cell. Prints the uv rect [u0, v0, u1, v1] (image fractions, v
# down) and width/height of each, as used in js/data/d3_3d.js's crops.types.
import os, json
import numpy as np
from PIL import Image
from scipy import ndimage
HERE = os.path.dirname(os.path.abspath(__file__)) + '/'
D = os.environ.get('D3_ASSETS', HERE + 'src/')
OUT = HERE + '../../../assets/models/farm/crops.png'
names = {'D3_Broadleaf_Crops': ['beet', 'potato', 'cabbage', 'onion'],
         'D3_Tall_Crops_and_Vegetables': ['corn', 'pea', 'pumpkin', 'tomato']}
CW, CH = 256, 384
atlas = Image.new('RGBA', (CW * 4, CH * 2), (0, 0, 0, 0)); meta = {}; i = 0
for f, ns in names.items():
    im = Image.open(D + f + '.png').convert('RGBA'); a = np.array(im)[..., 3] > 40
    bot = a.copy(); bot[:a.shape[0] // 2] = False
    lab, n = ndimage.label(ndimage.binary_closing(bot, iterations=5)); objs = ndimage.find_objects(lab)
    sz = ndimage.sum(bot, lab, range(1, n + 1))
    bl = sorted([o for o, s in zip(objs, sz) if s > 4000], key=lambda o: o[1].start)
    for name, o in zip(ns, bl):
        c = im.crop((o[1].start, o[0].start, o[1].stop, o[0].stop)); w, h = c.size
        k = min((CW - 8) / w, (CH - 8) / h); c = c.resize((max(1, int(w * k)), max(1, int(h * k))), Image.LANCZOS)
        px, py = (i % 4) * CW + (CW - c.size[0]) // 2, (i // 4) * CH + CH - 4 - c.size[1]
        atlas.paste(c, (px, py))
        meta[name] = dict(uv=[px / atlas.size[0], py / atlas.size[1], (px + c.size[0]) / atlas.size[0], (py + c.size[1]) / atlas.size[1]], aspect=round(c.size[0] / c.size[1], 3))
        i += 1
arr = np.array(atlas).astype(float); al = arr[..., 3] > 110
rgb = arr[..., :3] * al[..., None]; w = al.astype(float)
for _ in range(6):
    rgb = ndimage.uniform_filter(rgb, (5, 5, 1)); w = ndimage.uniform_filter(w, 5)
fill = rgb / np.maximum(w[..., None], 1e-4)
out = np.dstack([np.where(al[..., None], arr[..., :3], fill), np.where(al, 255, 0)]).clip(0, 255).astype(np.uint8)
Image.fromarray(out).quantize(colors=255, method=Image.Quantize.FASTOCTREE).save(OUT, optimize=True)
print(json.dumps(meta, indent=1))
