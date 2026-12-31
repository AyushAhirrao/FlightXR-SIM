#!/usr/bin/env python3
"""Shaded, north-up base maps for the flight planner: public/maps/<region>.webp with their extent in maps.json.

Usage: [PLACE=mumbai] python3 tools/bake_charts.py <cache-dir>
"""
import json
import zlib

from geo import *

MAPS = os.path.join(OUT, '..', '..', 'maps')
os.makedirs(MAPS, exist_ok=True)


def heights(path, n):
    b = np.frombuffer(zlib.decompress(open(path, 'rb').read()), np.uint8).reshape(2, n, n).astype(np.int32)
    q = b[0] << 8 | b[1]
    return (np.cumsum((q >> 1) ^ -(q & 1), axis=1) / 4.0).astype(np.float32)


H0 = heights(f'{OUT}/outer_h.z', 1281)
W0 = np.asarray(Image.open(f'{OUT}/far_water.png').convert('L').resize((1281, 1281), Image.BILINEAR)).astype(np.float32) / 255
ext = os.path.exists(f'{OUT}/ext/tiles.json')
E0, E1, N0, N1, M = (-41000, 196000, -118000, 44000, 90) if ext else (-40500, 40500, -40500, 40500, 60)
if ext:
    t = json.load(open(f'{OUT}/ext/tiles.json'))
    H1 = heights(f'{OUT}/ext/h.z', t['grid'])
    W1 = np.asarray(Image.open(f'{OUT}/ext/water.png').convert('L').resize((t['grid'], t['grid']), Image.BILINEAR)).astype(np.float32) / 255
w, h = (E1 - E0) // M, (N1 - N0) // M
e, n = np.meshgrid((np.arange(w) + .5) * M + E0, N1 - (np.arange(h) + .5) * M)
f = e * math.sin(HDG) + n * math.cos(HDG)
x, z = e * math.cos(HDG) - n * math.sin(HDG), -f


def pick(a, size, cx, cz):
    k = (a.shape[0] - 1) / size
    return bilinear(a, (x - cx + size / 2) * k, (z - cz + size / 2) * k)


hgt, wat = pick(H0, FAR, 0, 0), pick(W0, FAR, 0, 0)
inside = (np.abs(x) < FAR / 2) & (np.abs(z) < FAR / 2)
if ext:
    s = t['n'] * t['size']
    in1 = (np.abs(x - t['x']) < s / 2) & (np.abs(z - t['z']) < s / 2) & ~inside
    hgt, wat = np.where(in1, pick(H1, s, t['x'], t['z']), hgt), np.where(in1, pick(W1, s, t['x'], t['z']), wat)
    known = inside | in1
else:
    known = inside
gy, gx = np.gradient(smooth(hgt, 1) if hgt.shape[0] == hgt.shape[1] else hgt, M)
L = np.array([-.55, .6, .58])
shade = (-gx * L[0] * 2.2 + gy * L[1] * 2.2 + L[2]) / np.sqrt((gx * 2.2)**2 + (gy * 2.2)**2 + 1)
stops = np.array([0, 60, 250, 600, 1100, 1900, 3000.])
cols = np.array([[52, 63, 62], [58, 71, 66], [72, 84, 70], [92, 95, 76], [114, 107, 84], [138, 126, 103], [170, 160, 140]], np.float32)
c = np.stack([np.interp(hgt, stops, cols[:, k]) for k in range(3)], -1)
c *= np.clip(.55 + .78 * shade, .45, 1.5)[..., None]
sea = np.array([19, 34, 49], np.float32)
wt = np.clip((wat - .35) / .3, 0, 1)[..., None]
c = c * (1 - wt) + sea * wt
c = np.where(known[..., None], c, sea)
edge = (np.abs(wat - .5) < .16) & known
c[edge] = c[edge] * .5 + np.array([110, 140, 158]) * .5
Image.fromarray(np.clip(c, 0, 255).astype(np.uint8)).save(f'{MAPS}/{PLACE}.webp', quality=80, method=6)
p = f'{MAPS}/maps.json'
d = json.load(open(p)) if os.path.exists(p) else {}
# highest ground in each 1 km square, 12 m steps, for the planner
K = 1000
gw, gh = (E1 - E0) // K, (N1 - N0) // K
hi = np.zeros((gh, gw), np.uint8)
for r in range(gh):
    for q in range(gw):
        a = hgt[int(r * K / M):int((r + 1) * K / M) + 1, int(q * K / M):int((q + 1) * K / M) + 1]
        kn = known[int(r * K / M):int((r + 1) * K / M) + 1, int(q * K / M):int((q + 1) * K / M) + 1]
        hi[r, q] = min(255, math.ceil((a * kn).max() / 12))
hi.tofile(f'{MAPS}/{PLACE}_h.bin')
d[PLACE] = {'e0': E0, 'e1': E1, 'n0': N0, 'n1': N1, 'hdg': HDG, 'gw': gw, 'gh': gh}
json.dump(d, open(p, 'w'), indent=1)
print(PLACE, w, h)
