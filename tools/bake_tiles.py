#!/usr/bin/env python3
"""Bake the streamed outer terrain: 16 x 16 tiles of 5.12 km at 5 m per pixel, and a 64 m height grid.

Usage: python3 tools/bake_tiles.py <cache-dir>   then   node tools/encode_ktx2.mjs <cache-dir>
Tiles that are entirely sea are left out; index.json lists the ones that exist.
"""
import json
import zlib

from PIL import ImageFilter

from geo import *

N, TILE, PX = 16, 5120.0, 1024
H_N = 1281  # 64 m
png = os.path.join(CACHE, 'tiles')
os.makedirs(png, exist_ok=True)

# heights, stored as 16-bit decimetres split over two channels: row differences compress well
h = np.maximum(elevation(FAR, H_N, 12), 0)
water = np.asarray(Image.open(f'{OUT}/far_water.png').convert('L').resize((H_N, H_N), Image.BILINEAR)) > 127
h = np.where(water, 0, h)
s = np.linspace(-FAR / 2, FAR / 2, H_N)
X, Z = np.meshgrid(s, s)
d = np.maximum(np.maximum(np.abs(X) - 420, 0), np.maximum(np.abs(Z) - 1250, 0))
t = np.clip(d / 260, 0, 1)
t = t * t * (3 - 2 * t)
h = 3.0 * (1 - t) + h * t
v = np.round(h * 4).astype(np.int32)  # 0.25 m steps
dv = np.diff(v, axis=1, prepend=0)
dv = ((dv << 1) ^ (dv >> 31)).astype(np.uint16)  # zigzag
# high bytes, then low bytes; deflate, because a browser may alter pixels read back from an image
with open(f'{OUT}/outer_h.z', 'wb') as f:
    f.write(zlib.compress((dv >> 8).astype(np.uint8).tobytes() + (dv & 255).astype(np.uint8).tobytes(), 9))

# photographs
wm = np.asarray(Image.open(f'{OUT}/far_water.png').convert('L').resize((N * 64, N * 64), Image.BILINEAR)) / 255.0
base = Image.open(f'{SHEETS}/far.webp').convert('RGB')


def bake(ij):
    i, j = ij
    raw = f'{png}/raw_{i}_{j}.png'
    if os.path.exists(raw):
        return
    x0, z0 = i * TILE - FAR / 2, j * TILE - FAR / 2
    im = imagery(x0, x0 + TILE, z0, z0 + TILE, PX, PX, 5.0, f't{i}_{j}')
    Image.fromarray(np.clip(im, 0, 255).astype(np.uint8)).save(raw + '.tmp', 'PNG')
    os.rename(raw + '.tmp', raw)


def blend(ij):
    """Take the broad colours from the base layer and the detail from the tile, so no tile edge shows."""
    i, j = ij
    w = wm[j * 64:(j + 1) * 64, i * 64:(i + 1) * 64]
    im = np.asarray(Image.open(f'{png}/raw_{i}_{j}.png')).astype(np.float32)
    ref = base.crop((i * 256, j * 256, (i + 1) * 256, (j + 1) * 256)).resize((PX, PX), Image.BICUBIC)
    low = lambda a: np.stack([smooth(np.asarray(a)[..., k].astype(np.float32), 36) for k in range(3)], -1)
    im = np.where(im.sum(-1, keepdims=True) > 12, im - low(im) + low(ref), np.asarray(ref))
    sea = np.asarray(Image.fromarray(w.astype(np.float32)).resize((PX, PX), Image.BILINEAR))[..., None]
    sea = np.clip(sea * 0.95, 0, 1)
    im = im * (1 - sea) + np.array([14, 42, 62], np.float32) * sea
    im = Image.fromarray(np.clip(im, 0, 255).astype(np.uint8)).filter(ImageFilter.UnsharpMask(1.0, 60, 2))
    im.save(f'{png}/{i}_{j}.png')


index = [[i, j] for j in range(N) for i in range(N)
         if wm[j * 64:(j + 1) * 64, i * 64:(i + 1) * 64].mean() <= 0.97]
# tiles wholly inside the detailed 16 km square are never drawn
index = [t for t in index if not all(-MID / 2 <= v * TILE - FAR / 2 and (v + 1) * TILE - FAR / 2 <= MID / 2 for v in t)]
with ThreadPoolExecutor(6) as ex:
    list(ex.map(bake, index))
for t in index:
    blend(t)
json.dump({'n': N, 'size': TILE, 'grid': H_N, 'tiles': index}, open(f'{OUT}/tiles.json', 'w'), separators=(',', ':'))
print(len(index), 'tiles')
