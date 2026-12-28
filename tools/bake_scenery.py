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
import io, json, math, os, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image, ImageFilter

Image.MAX_IMAGE_PIXELS = None
CACHE = sys.argv[1]
os.makedirs(CACHE, exist_ok=True)
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'scenery', 'ksba')
os.makedirs(OUT, exist_ok=True)

# KSBA runway 07/25 ends (OurAirports)
A = (34.427508, -119.854663)  # 07 threshold end
B = (34.427925, -119.834600)  # 25 threshold end
LAT0, LON0 = (A[0] + B[0]) / 2, (A[1] + B[1]) / 2
MLAT = 110925.0
MLON = 111320.0 * math.cos(math.radians(LAT0)) * 1.0017
HDG = math.atan2((B[1] - A[1]) * MLON, (B[0] - A[0]) * MLAT)  # true heading, rad
RWY_LEN = math.hypot((B[1] - A[1]) * MLON, (B[0] - A[0]) * MLAT)

NEAR, MID, FAR = 4096.0, 16384.0, 81920.0


def to_ll(x, z):
    """runway frame -> lat, lon"""
    f, r = -z, x
    e = f * math.sin(HDG) + r * math.cos(HDG)
    n = f * math.cos(HDG) - r * math.sin(HDG)
    return LAT0 + n / MLAT, LON0 + e / MLON


def to_xz(lat, lon):
    e, n = (lon - LON0) * MLON, (lat - LAT0) * MLAT
    f = e * math.sin(HDG) + n * math.cos(HDG)
    r = e * math.cos(HDG) - n * math.sin(HDG)
    return r, -f


def fetch(url, name, data=None):
    p = os.path.join(CACHE, name)
    if os.path.exists(p) and os.path.getsize(p) > 0:
        return p
    for k in range(5):
        cmd = ['curl', '-sSL', '-f', '-m', '180', '-A', 'scenery-bake/1.0', '-o', p, url]
        if data:
            cmd += ['--data-urlencode', data]
        if subprocess.run(cmd).returncode == 0:
            return p
        time.sleep(2 + 3 * k)
    raise SystemExit('download failed: ' + url)


def merc(lat, lon, n):
    x = (lon + 180) / 360 * n
    y = (1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * n
    return x, y


def grid(size, px):
    s = (np.arange(px) + 0.5) / px * size - size / 2
    return np.meshgrid(s, s)


def bilinear(img, x, y):
    h, w = img.shape[:2]
    x, y = np.clip(x, 0, w - 1.001), np.clip(y, 0, h - 1.001)
    x0, y0 = x.astype(np.int32), y.astype(np.int32)
    fx, fy = x - x0, y - y0
    if img.ndim == 3:
        fx, fy = fx[..., None], fy[..., None]
    return (img[y0, x0] * (1 - fx) + img[y0, x0 + 1] * fx) * (1 - fy) + (
        img[y0 + 1, x0] * (1 - fx) + img[y0 + 1, x0 + 1] * fx) * fy


RE = 20037508.342789244


def imagery(x0, x1, z0, z1, w, h, res, tag):
    """NAIP resampled to the runway-frame rectangle; res = source metres per pixel.
    Requests are in Web Mercator with square pixels: ArcGIS silently grows the extent otherwise."""
    la, lo = zip(*[to_ll(x, z) for x in (x0, x1) for z in (z0, z1)])
    mx0, my0 = merc(max(la), min(lo), 1.0)
    mx1, my1 = merc(min(la), max(lo), 1.0)
    mpp = res / math.cos(math.radians(LAT0)) / (2 * RE)  # mercator units per pixel
    W, H = math.ceil((mx1 - mx0) / mpp), math.ceil((my1 - my0) / mpp)
    T = 1600
    src = np.zeros((H, W, 3), np.uint8)

    def tile(ij):
        i, j = ij
        a, b, c, d = i * T, min(W, (i + 1) * T), j * T, min(H, (j + 1) * T)
        X = lambda v: (mx0 + v * mpp) * 2 * RE - RE
        Y = lambda v: RE - (my0 + v * mpp) * 2 * RE
        u = ('https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage?bbox='
             + ','.join(f'{v:.3f}' for v in (X(a), Y(d), X(b), Y(c)))
             + f'&bboxSR=3857&imageSR=3857&size={b-a},{d-c}&format=jpgpng&bandIds=0,1,2&f=image&interpolation=RSP_BilinearInterpolation')
        p = fetch(u, f'm_{tag}_{i}_{j}.img')
        src[c:d, a:b] = np.asarray(Image.open(p).convert('RGB'))
        print(tag, i, j, flush=True)

    with ThreadPoolExecutor(6) as ex:
        list(ex.map(tile, [(i, j) for j in range(math.ceil(H / T)) for i in range(math.ceil(W / T))]))
    out = np.zeros((h, w, 3), np.float32)
    xs = (np.arange(w) + 0.5) / w * (x1 - x0) + x0
    for r0 in range(0, h, 256):
        zs = (np.arange(r0, min(h, r0 + 256)) + 0.5) / h * (z1 - z0) + z0
        X, Z = np.meshgrid(xs, zs)
        px, py = merc(*to_ll(X, Z), 1.0)
        out[r0:r0 + len(zs)] = bilinear(src, (px - mx0) / mpp - .5, (py - my0) / mpp - .5)
    return out


def elevation(size, n, z):
    s = np.linspace(-size / 2, size / 2, n)
    X, Z = np.meshgrid(s, s)
    lat, lon = to_ll(X, Z)
    px, py = merc(lat, lon, 256 * 2**z)
    tx0, tx1, ty0, ty1 = int(px.min()) // 256, int(px.max() + 1) // 256, int(py.min()) // 256, int(py.max() + 1) // 256
    m = np.zeros(((ty1 - ty0 + 1) * 256, (tx1 - tx0 + 1) * 256), np.float32)
    for ty in range(ty0, ty1 + 1):
        for tx in range(tx0, tx1 + 1):
            p = fetch(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{tx}/{ty}.png', f'e{z}_{tx}_{ty}.png')
            a = np.asarray(Image.open(p).convert('RGB')).astype(np.float32)
            m[(ty - ty0) * 256:(ty - ty0 + 1) * 256, (tx - tx0) * 256:(tx - tx0 + 1) * 256] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
    return bilinear(m, px - tx0 * 256 - .5, py - ty0 * 256 - .5)


def smooth(a, r):
    im = Image.fromarray(a.astype(np.float32), 'F') if a.dtype != np.uint8 else Image.fromarray(a)
    n = a.shape[0]
    k = max(1, int(r))
    c = np.pad(np.asarray(im, np.float64), k, mode='edge')
    for ax in (0, 1):
        s = np.cumsum(c, axis=ax)
        s = np.insert(s, 0, 0, axis=ax)
        w = 2 * k + 1
        s = (s[w:] - s[:-w]) / w if ax == 0 else (s[:, w:] - s[:, :-w]) / w
        c = s
    return c.astype(np.float32)[:n, :n]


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
    a.save(f'{OUT}/{k}.webp', quality=80 if k != 'field' else 84, method=6)
for k, (size, n, _) in lv.items():
    np.round(H[k] * 10).astype('<i2').tofile(f'{OUT}/{k}_h.bin')
    meta['levels'][k] = {'size': size, 'n': n}
json.dump(meta, open(f'{OUT}/meta.json', 'w'), indent=1)
print(meta, len(trees), 'trees', len(b), 'buildings')
