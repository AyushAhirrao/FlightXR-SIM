#!/usr/bin/env python3
"""Bake real-world scenery for one airport into public/scenery/<id>/.

Sources (see docs/CREDITS.md):
  imagery    USGS NAIP Plus (public domain)        imagery.nationalmap.gov
  elevation  Terrain Tiles (Mapzen/AWS open data)  s3 elevation-tiles-prod
  buildings  OpenStreetMap contributors (ODbL)     Overpass API

Everything is resampled into the simulator's runway frame: origin = runway centre,
-z = along the landing runway heading, +x = right of it, metres.

Usage: python3 tools/bake_scenery.py <cache-dir>     (needs Pillow and numpy)
"""
import json, math

import numpy as np
from PIL import Image, ImageFilter

from geo import *

meta = {'id': 'KSBA', 'name': 'Santa Barbara Municipal', 'lat': LAT0, 'lon': LON0, 'headingTrue': math.degrees(HDG),
        'runwayLength': RWY_LEN, 'levels': {}}

# ---------- elevation ----------
lv = {'near': (NEAR, 129, 14), 'mid': (MID, 257, 13), 'far': (FAR, 257, 11)}
H = {k: elevation(*v) for k, v in lv.items()}
FIELD = 3.0
for k, (size, n, _) in lv.items():
    s = np.linspace(-size / 2, size / 2, n)
    X, Z = np.meshgrid(s, s)
    h = np.maximum(H[k], -0.0)
    # the airfield is levelled to the published field elevation, blending into the surrounding ground
    d = np.maximum(np.maximum(np.abs(X) - 420, 0), np.maximum(np.abs(Z) - 1250, 0))
    t = np.clip(d / 260, 0, 1)
    t = t * t * (3 - 2 * t)
    H[k] = FIELD * (1 - t) + h * t

# ---------- imagery ----------
ims = {
    'near': imagery(-NEAR / 2, NEAR / 2, -NEAR / 2, NEAR / 2, 4096, 4096, 1.0, 'near'),
    'mid': imagery(-MID / 2, MID / 2, -MID / 2, MID / 2, 4096, 4096, 4.0, 'mid'),
    'far': imagery(-FAR / 2, FAR / 2, -FAR / 2, FAR / 2, 4096, 4096, 20.0, 'far'),
    'approach': imagery(-1024, 1024, 2048, 6144, 2048, 4096, 1.0, 'appr'),
    'field': imagery(-512, 512, -1536, 1536, 2048, 6144, 0.5, 'field'),
}


def water_mask(size, px, z, img):
    """sea = connected low ground touching the open ocean; done on a grid with a flood fill"""
    e = elevation(size, px, z)
    c = smooth(img[2::4, 2::4, 2] - img[2::4, 2::4, 0], 3)  # blue minus red
    low = (e <= 0.15) | ((e < 4) & (c > 6)) | (img[2::4, 2::4].sum(-1) < 12)
    s = np.linspace(-size / 2, size / 2, px)
    X, Z = np.meshgrid(s, s)
    seed = low & (e < -3)
    m = seed.copy()
    for _ in range(px * 2):
        g = m.copy()
        g[1:] |= m[:-1]; g[:-1] |= m[1:]; g[:, 1:] |= m[:, :-1]; g[:, :-1] |= m[:, 1:]
        g &= low
        if (g == m).all():
            break
        m = g
    return m


for k, (size, n, z) in lv.items():
    px = 1024
    m = water_mask(size, px, z, ims[k])
    mk = smooth(m.astype(np.float32), 2)
    Image.fromarray((np.clip(mk, 0, 1) * 255).astype(np.uint8)).save(f'{OUT}/{k}_water.png', optimize=True)
    # offshore the photos stop: fill with open-ocean colour, feathered by the mask
    big = np.asarray(Image.fromarray(mk).resize((4096, 4096), Image.BILINEAR))
    dark = smooth((ims[k].sum(-1) < 12).astype(np.float32), 6)
    f = np.clip(big * 0.93 + dark * 2, 0, 1)[..., None]
    ims[k] = ims[k] * (1 - f) + np.array([14, 42, 62], np.float32) * f
    H[k] = np.where(np.asarray(Image.fromarray(mk).resize((n, n), Image.BILINEAR)) > 0.5, 0, H[k])

# colour match the coarse levels to the near one where they overlap (different flight dates)
ref = ims['near'][::8, ::8].reshape(-1, 3)
for k, c in (('mid', slice(1536, 2560)), ('far', slice(1946, 2150))):
    p = ims[k][c, c].reshape(-1, 3)
    if k == 'mid':
        a_ = ims['approach']
        ims['approach'] = (a_ - p.mean(0)) * np.clip(ref.std(0) / p.std(0), .8, 1.3) + ref.mean(0)
    ims[k] = (ims[k] - p.mean(0)) * np.clip(ref.std(0) / p.std(0), .8, 1.3) + ref.mean(0) if k == 'mid' else ims[k] * np.clip(ref.mean(0) / p.mean(0), .8, 1.3)

# ---------- trees from the imagery ----------
im = ims['near']
g = im / 255.0
lum = g.mean(-1)
green = (g[..., 1] - np.maximum(g[..., 0], g[..., 2]))
veg = (green > 0.006) & (lum < 0.34) & (lum > 0.08)
den = smooth(veg.astype(np.float32), 2)
rng = np.random.default_rng(7)
wm = np.asarray(Image.open(f'{OUT}/near_water.png').resize((4096, 4096))) > 60
trees = []
cell = 9
for j in range(0, 4096 - cell, cell):
    for i in range(0, 4096 - cell, cell):
        d = den[j:j + cell, i:i + cell]
        q = np.unravel_index(d.argmax(), d.shape)
        if d[q] < 0.72 or wm[j, i]:
            continue
        x, zc = i + q[1] - 2048, j + q[0] - 2048
        if abs(x) < 420 and abs(zc) < 1250:
            continue
        c = im[max(0, j + q[0] - 1):j + q[0] + 2, max(0, i + q[1] - 1):i + q[1] + 2].mean((0, 1))
        trees.append((x, zc, 5 + 9 * rng.random() ** 1.6, *c))
rng.shuffle(trees)
trees = trees[:14000]
np.array([[t[0], t[1], round(t[2] * 100), int(t[3]) << 8 | int(t[4])] for t in trees], np.int32).astype('<i4').tofile(f'{OUT}/trees.bin')

# ---------- buildings ----------
s_, w_ = LAT0 - 0.0215, LON0 - 0.0255
n_, e_ = LAT0 + 0.0215, LON0 + 0.0255
q = f'data=[out:json][timeout:90];way["building"]({s_:.4f},{w_:.4f},{n_:.4f},{e_:.4f});out tags geom qt;'
p = fetch('https://overpass.kumi.systems/api/interpreter', 'osm.json', q)
b = []
for e in json.load(open(p))['elements']:
    pts = [to_xz(v['lat'], v['lon']) for v in e['geometry'][:-1]]
    if len(pts) < 3 or any(abs(v) > NEAR / 2 - 4 for q_ in pts for v in q_):
        continue
    ar = abs(sum(pts[i][0] * pts[i - 1][1] - pts[i - 1][0] * pts[i][1] for i in range(len(pts)))) / 2
    if ar < 45:
        continue
    t = e['tags']
    try:
        h = float(t.get('height', '').split(' ')[0])
    except ValueError:
        try:
            h = float(t['building:levels']) * 3.4 + 1
        except (KeyError, ValueError):
            h = 4.2 if ar < 260 else 6.5 if ar < 1500 else 9
    if t.get('aeroway') == 'hangar' or t.get('building') == 'hangar':
        h = max(h, 9)
    b.append([round(h * 10)] + [round(v * 10) for q_ in pts for v in q_])
json.dump(b, open(f'{OUT}/buildings.json', 'w'), separators=(',', ':'))

# ---------- write ----------
for k, a in ims.items():
    a = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).filter(ImageFilter.UnsharpMask(1.2, 90, 2))
    a.save(f'{SHEETS}/{k}.webp', quality=80 if k != 'field' else 84, method=6)
for k, (size, n, _) in lv.items():
    np.round(H[k] * 10).astype('<i2').tofile(f'{OUT}/{k}_h.bin')
    meta['levels'][k] = {'size': size, 'n': n}
json.dump(meta, open(f'{OUT}/meta.json', 'w'), indent=1)
print(meta, len(trees), 'trees', len(b), 'buildings')
