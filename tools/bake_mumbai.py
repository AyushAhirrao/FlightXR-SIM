#!/usr/bin/env python3
"""Bake the Mumbai region: VABB, Juhu (VAJJ) and Navi Mumbai (VANM) in one 82 km square.

There is no open aerial photography for India, so the ground is made from two open sources:
  Sentinel-2 L2A, 10 m per pixel (Copernicus, free and open)    colour of everything
  OpenStreetMap (ODbL)                                          runways, taxiways, roads, buildings, water, drawn sharp
Elevation: Terrain Tiles (SRTM). Building heights are estimated where OpenStreetMap has none.

Usage: PLACE=mumbai python tools/bake_mumbai.py <cache-dir>    (needs Pillow, numpy, rasterio)
"""
import json, zlib

import rasterio
from PIL import ImageDraw, ImageFilter
from rasterio.warp import transform as warp

from geo import *

rng = np.random.default_rng(11)
W_, H_ = 'https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/43/Q', ('BB', 'BA', 'CB', 'CA')
SCENES = [(q, d) for d in ('2025/1/S2A_43Q%s_20250121_0_L2A', '2025/1/S2A_43Q%s_20250118_0_L2A') for q in H_ if not (d.endswith('18_0_L2A') and q[0] == 'B')]

AIRPORTS = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'mumbai_airports.json')))


def cog(asset, bands, res):
    """Mosaic of one Sentinel-2 asset over the whole square, in the runway frame, `res` metres per pixel."""
    f = os.path.join(CACHE, f's2_{asset}_{res}.npy')
    if os.path.exists(f):
        return np.load(f)
    n = int(FAR / res)
    s = (np.arange(n) + 0.5) * res - FAR / 2
    out = np.zeros((n, n, bands), np.float32)
    done = np.zeros((n, n), bool)
    X, Z = np.meshgrid(s, s)
    la, lo = to_ll(X, Z)
    ex, ny = warp('EPSG:4326', 'EPSG:32643', lo.ravel().tolist(), la.ravel().tolist())
    ex, ny = np.array(ex, np.float64).reshape(n, n), np.array(ny, np.float64).reshape(n, n)
    for q, d in SCENES:
        u = f'/vsicurl/{W_}/{q}/{d % q}/{asset}.tif'
        with rasterio.open(u) as r:
            c, row = (~r.transform) * (ex, ny)
            inside = (c > 1) & (c < r.width - 2) & (row > 1) & (row < r.height - 2)
            if not (inside & ~done).any():
                continue
            c0, c1, r0, r1 = int(c[inside].min()) - 1, int(c[inside].max()) + 3, int(row[inside].min()) - 1, int(row[inside].max()) + 3
            a = r.read(window=((max(0, r0), min(r.height, r1)), (max(0, c0), min(r.width, c1))))
            a = np.moveaxis(a, 0, -1).astype(np.float32)
            cx, ry = c[inside] - max(0, c0) - 0.5, row[inside] - max(0, r0) - 0.5
            if bands == 1:
                v = a[np.clip(np.round(ry).astype(int), 0, a.shape[0] - 1), np.clip(np.round(cx).astype(int), 0, a.shape[1] - 1)]
            else:
                v = bilinear(a, cx, ry)
            ok = v.sum(-1) > 0
            old = done[inside] & ok
            if bands == 3 and old.sum() > 5000:  # same haze and brightness as the scenes already placed
                a0, b0 = out[inside][old], v[old]
                gain = np.clip(a0.std(0) / np.maximum(b0.std(0), 1), .6, 1.6)
                v = np.maximum((v - b0.mean(0)) * gain + a0.mean(0), 1)
            new = ok & ~done[inside]
            tmp = np.zeros((n, n), bool)
            tmp[inside] = new
            out[tmp] = v[new]
            done |= tmp
            print(asset, q, d[-15:], f'{done.mean():.3f}', flush=True)
    np.save(f, out)
    return out


rgb = cog('TCI', 3, 10)
scl = cog('SCL', 1, 20)[..., 0]
water20 = (scl == 6)
# Sentinel's natural colour is dark and hazy compared with aerial photos: lift it
c = rgb / 255.0
land = ~np.repeat(np.repeat(water20, 2, 0), 2, 1)
lo_ = np.percentile(c[::7, ::7][land[::7, ::7]], 1, axis=0)
c = np.clip((c - lo_ * 0.8) / (1 - lo_ * 0.8), 0, 1)
# balance the dry-season reds and lift the exposure to that of an ordinary aerial photo
m_ = c[::7, ::7][land[::7, ::7]].mean(0)
c = c / m_ * np.array([0.35, 0.338, 0.278], np.float32)
lum = c.mean(-1, keepdims=True)
c = lum + (c - lum) * 0.82
rgb = np.clip(c / (1 + 0.28 * np.maximum(c - 0.45, 0)), 0, 1) * 255
print('mean colour', rgb.reshape(-1, 3).mean(0))


def osm(name, body, box):
    """box: x0, x1, z0, z1 in the runway frame"""
    la, lo = zip(*[to_ll(x, z) for x in box[:2] for z in box[2:]])
    b = f'{min(la):.5f},{min(lo):.5f},{max(la):.5f},{max(lo):.5f}'
    q = 'data=[out:json][timeout:240];(' + body.replace('BB', b) + ');out tags geom qt;'
    p = fetch('https://overpass-api.de/api/interpreter', f'osm_{name}.json', q)
    try:
        els = json.load(open(p))['elements']
    except ValueError:
        os.remove(p)
        time.sleep(30)
        p = fetch('https://overpass-api.de/api/interpreter', f'osm_{name}.json', q)
        els = json.load(open(p))['elements']
    out = []
    for e in els:
        rings = [e['geometry']] if 'geometry' in e else [m['geometry'] for m in e.get('members', []) if m.get('role') == 'outer' and 'geometry' in m]
        for g in rings:
            pts = [to_xz(v['lat'], v['lon']) for v in g if v]
            if len(pts) > 1:
                out.append((e.get('tags', {}), pts))
    print('osm', name, len(out), flush=True)
    time.sleep(6)
    return out


def square(cx, cz, h):
    return (cx - h, cx + h, cz - h, cz + h)


# airports in the runway frame: centre, heading relative to -z (clockwise), length, width
FLAT = []
for a in AIRPORTS:
    (x0, z0), (x1, z1) = to_xz(*a['from']), to_xz(*a['to'])
    a['x'], a['z'] = (x0 + x1) / 2, (z0 + z1) / 2
    a['len'] = math.hypot(x1 - x0, z1 - z0)
    a['rot'] = math.atan2(x1 - x0, -(z1 - z0))
    print(a['id'], {k: round(a[k], 3) for k in ('x', 'z', 'len', 'rot')})
P = 2300
aero = osm('aeroway', 'way["aeroway"](BB);relation["aeroway"~"apron|terminal"](BB);', (-11500, 13500, -27000, 9000)) if False else []
aero = osm('aero_vabb', 'way["aeroway"](BB);way["landuse"="grass"](BB);', square(0, 0, 2600)) \
    + osm('aero_vajj', 'way["aeroway"](BB);', square(AIRPORTS[1]['x'], AIRPORTS[1]['z'], 1400)) \
    + osm('aero_vanm', 'way["aeroway"](BB);', square(AIRPORTS[2]['x'], AIRPORTS[2]['z'], 3400))
roads_all = osm('roads_mid', 'way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|motorway_link|trunk_link|primary_link)$"](BB);', square(0, 0, 8300))
roads_big = osm('roads_far', 'way["highway"~"^(motorway|trunk|primary|secondary)$"](BB);', (-41000, 41000, -41000, 41000))
rail = osm('rail', 'way["railway"="rail"](BB);', (-41000, 41000, -41000, 41000))
wat = osm('water', 'way["natural"="water"](BB);way["waterway"="riverbank"](BB);relation["natural"="water"](BB);', (-20000, 20000, -28000, 12000))
bld = []
for a, h in zip(AIRPORTS, (2046, 1300, 3000)):
    bld += osm('bld_' + a['id'], 'way["building"](BB);', square(a['x'], a['z'], h))

# ---------- elevation ----------
def level(x, z, h):
    """airfields are levelled to their published elevation, blending into the ground around them"""
    for a in AIRPORTS:
        c_, s_ = math.cos(a['rot']), math.sin(a['rot'])
        u = (x - a['x']) * c_ + (z - a['z']) * s_
        v = -(x - a['x']) * s_ + (z - a['z']) * c_
        d = np.maximum(np.maximum(np.abs(u) - a['flatW'], 0), np.maximum(np.abs(v) - a['len'] / 2 - 160, 0))
        t = np.clip(d / a['blend'], 0, 1)
        t = t * t * (3 - 2 * t)
        h = a['elev'] * (1 - t) + h * t
    return h


def mask_at(X, Z):
    """sea, creeks and lakes 0-1 at any point"""
    return np.clip(bilinear(WM[..., None], (X + FAR / 2) / 10 - .5, (Z + FAR / 2) / 10 - .5)[..., 0], 0, 1)


wm = np.repeat(np.repeat(water20, 2, 0), 2, 1).astype(np.float32)
im = Image.fromarray((wm * 255).astype(np.uint8))
dr = ImageDraw.Draw(im)
to10 = lambda pts: [((x + FAR / 2) / 10, (z + FAR / 2) / 10) for x, z in pts]
for t, pts in wat:
    if len(pts) > 3:
        dr.polygon(to10(pts), fill=255)
for a in AIRPORTS:  # wet aprons are not lakes
    c_, s_ = math.cos(a['rot']), math.sin(a['rot'])
    L, W = a['len'] / 2 + 120, 260
    dr.polygon(to10([(a['x'] + u * c_ - v * s_, a['z'] + u * s_ + v * c_) for u, v in ((-W, -L), (W, -L), (W, L), (-W, L))]), fill=0)
im = im.filter(ImageFilter.MedianFilter(5))
WM = np.asarray(im.filter(ImageFilter.GaussianBlur(1.0)), np.float32) / 255


def heights(size, n, z):
    h = np.maximum(elevation(size, n, z), 0)
    s = np.linspace(-size / 2, size / 2, n)
    X, Z = np.meshgrid(s, s)
    m = mask_at(X, Z)
    h = np.where((m > 0.5) & (h < 9), 0, np.maximum(h, 1.2))
    return level(X, Z, h), m


meta = {'id': 'mumbai', 'levels': {}}
for k, size, n, z in (('near', NEAR, 129, 14), ('mid', MID, 257, 13)):
    h, _ = heights(size, n, z)
    np.round(h * 10).astype('<i2').tofile(f'{OUT}/{k}_h.bin')
H_N = 1281
h, _ = heights(FAR, H_N, 12)
v = np.round(h * 4).astype(np.int32)
dv = np.diff(v, axis=1, prepend=0)
dv = ((dv << 1) ^ (dv >> 31)).astype(np.uint16)
open(f'{OUT}/outer_h.z', 'wb').write(zlib.compress((dv >> 8).astype(np.uint8).tobytes() + (dv & 255).astype(np.uint8).tobytes(), 9))
for k, size in (('near', NEAR), ('mid', MID), ('far', FAR)):
    s = (np.arange(1024) + 0.5) / 1024 * size - size / 2
    X, Z = np.meshgrid(s, s)
    Image.fromarray((mask_at(X, Z) * 255).astype(np.uint8)).save(f'{OUT}/{k}_water.png', optimize=True)
print('heights done', h.max(), flush=True)

# ---------- ground pictures ----------
RW = {'motorway': 24, 'trunk': 21, 'primary': 17, 'secondary': 13, 'tertiary': 9, 'residential': 6, 'unclassified': 6,
      'motorway_link': 8, 'trunk_link': 8, 'primary_link': 7}
ROOF = [(150, 146, 140), (172, 168, 160), (128, 126, 124), (186, 180, 170), (142, 118, 100), (110, 128, 146), (160, 150, 136), (200, 197, 190)]


def picture(x0, x1, z0, z1, w, h, detail):
    """Satellite colour, sharpened with grain, with the map drawn on top. detail: 2 = everything, 1 = roads, 0 = main roads"""
    SS = 2 if detail == 2 else 1  # supersample the vector drawing
    xs = (np.arange(w) + .5) / w * (x1 - x0) + x0
    out = np.zeros((h, w, 3), np.float32)
    for r0 in range(0, h, 256):
        zs = (np.arange(r0, min(h, r0 + 256)) + .5) / h * (z1 - z0) + z0
        X, Z = np.meshgrid(xs, zs)
        out[r0:r0 + len(zs)] = bilinear(rgb, (X + FAR / 2) / 10 - .5, (Z + FAR / 2) / 10 - .5)
    mpp = (x1 - x0) / w
    sea = np.zeros((h, w), np.float32)
    for r0 in range(0, h, 256):
        zs = (np.arange(r0, min(h, r0 + 256)) + .5) / h * (z1 - z0) + z0
        X, Z = np.meshgrid(xs, zs)
        sea[r0:r0 + len(zs)] = mask_at(X, Z)
    if mpp < 6:  # grain at several scales stands in for what 10 m pixels cannot show
        g = np.zeros((h, w), np.float32)
        for cell, amp in ((26, .5), (9, .7), (3.5, .6)):
            cw, ch = max(2, int(w * mpp / cell)), max(2, int(h * mpp / cell))
            g += (np.asarray(Image.fromarray(rng.random((ch, cw)).astype(np.float32)).resize((w, h), Image.BICUBIC)) - .5) * amp
        green = np.clip((out[..., 1] - np.maximum(out[..., 0], out[..., 2])) / 14 + .5, 0, 1)
        out *= (1 + g * (0.16 + 0.34 * green) * (1 - sea))[..., None]
    im = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8))
    if SS > 1:
        im = im.resize((w * SS, h * SS), Image.BICUBIC)
    d = ImageDraw.Draw(im)
    k = w * SS / (x1 - x0)
    T = lambda pts: [((x - x0) * k, (z - z0) * k) for x, z in pts]
    vis = lambda pts: max(p[0] for p in pts) > x0 and min(p[0] for p in pts) < x1 and max(p[1] for p in pts) > z0 and min(p[1] for p in pts) < z1

    def line(pts, width, col):
        q = T(pts)
        d.line(q, fill=col, width=max(1, round(width * k)), joint='curve')
        if width * k > 4:
            r = width * k / 2
            for (px, py) in (q[0], q[-1]):
                d.ellipse((px - r, py - r, px + r, py + r), fill=col)

    for t, pts in rail:
        if vis(pts):
            line(pts, 9 if detail else 7, (112, 104, 98))
    if detail:
        order = sorted((r for r in roads_all if vis(r[1])), key=lambda r: RW.get(r[0].get('highway'), 5))
        order += [r for r in roads_big if vis(r[1])]
        if detail == 2:
            for t, pts in order:
                line(pts, RW.get(t['highway'], 5) + 3, (138, 132, 124))
        for t, pts in order:
            w_ = RW.get(t['highway'], 5)
            line(pts, w_, (92, 91, 92) if w_ > 8 else (108, 106, 103))
            if detail == 2 and w_ > 12:
                line(pts, 1.2, (168, 160, 128))
    elif mpp < 40:
        for t, pts in roads_big:
            if vis(pts) and t['highway'] != 'secondary':
                line(pts, RW[t['highway']], (112, 110, 109))
    if detail == 2:
        for t, pts in bld:
            if len(pts) > 3 and vis(pts):
                cx, cz = pts[0]
                r = ROOF[int(abs(cx * 7.3 + cz * 3.1)) % len(ROOF)]
                j = int((abs(cx * 13.7 + cz * 5.9) % 24) - 12)
                q = T(pts)
                d.polygon([(a_ + 2.2 * k, b_ + 1.6 * k) for a_, b_ in q], fill=(52, 50, 50))  # shadow
                d.polygon(q, fill=tuple(int(np.clip(v_ + j, 0, 255)) for v_ in r))
        kinds = lambda *n: [(t, p_) for t, p_ in aero if t.get('aeroway') in n and vis(p_)]
        for a in AIRPORTS:  # mown grass between the runways
            c_, s_ = math.cos(a['rot']), math.sin(a['rot'])
            L, W = a['len'] / 2 + 60, a['grass']
            q = [(a['x'] + u * c_ - v_ * s_, a['z'] + u * s_ + v_ * c_) for u, v_ in ((-W, -L), (W, -L), (W, L), (-W, L))]
            if vis(q):
                lay = Image.new('RGBA', im.size, (0, 0, 0, 0))
                ImageDraw.Draw(lay).polygon(T(q), fill=(126, 126, 82, 165))
                im.paste(Image.alpha_composite(im.convert('RGBA'), lay.filter(ImageFilter.GaussianBlur(14 * k))).convert('RGB'))
                d = ImageDraw.Draw(im)
        for t, pts in kinds('apron'):
            if len(pts) > 3:
                d.polygon(T(pts), fill=(158, 155, 149))
        for t, pts in kinds('taxiway', 'taxilane'):
            try:
                w_ = float(t.get('width', '25').split(' ')[0])
            except ValueError:
                w_ = 25
            line(pts, w_ + 14, (112, 108, 100))
        for t, pts in kinds('taxiway', 'taxilane'):
            try:
                w_ = float(t.get('width', '25').split(' ')[0])
            except ValueError:
                w_ = 25
            line(pts, min(w_, 30), (96, 95, 95))
        for t, pts in kinds('taxiway', 'taxilane', 'parking_position'):
            line(pts, 0.5, (206, 172, 62))
        for t, pts in kinds('runway'):
            line(pts, float(t.get('width', 45)) + 15, (108, 105, 99))
            line(pts, float(t.get('width', 45)), (84, 83, 84))
        for t, pts in kinds('terminal', 'hangar', 'jet_bridge'):
            if len(pts) > 3:
                d.polygon(T(pts), fill=(196, 198, 200))
    if SS > 1:
        im = im.resize((w, h), Image.LANCZOS)
    a_ = np.asarray(im).astype(np.float32)
    if detail == 2:
        a_ *= (1 + (rng.random((h, w)) - .5) * .07)[..., None]
    s_ = np.clip(sea * 1.05 - .02, 0, 1)[..., None]
    # the photo already shows water: only smooth it, and keep Mumbai's silty green-brown
    a_ = a_ * (1 - .86 * s_) + np.array([66, 82, 74], np.float32) * .86 * s_
    return np.clip(a_, 0, 255).astype(np.uint8)


def save(name, a):
    Image.fromarray(a).filter(ImageFilter.UnsharpMask(1.1, 60, 2)).save(f'{SHEETS}/{name}.png')
    print('sheet', name, a.shape, flush=True)


save('near', picture(-2048, 2048, -2048, 2048, 4096, 4096, 2))
save('field', picture(-512, 512, -2048, 2048, 1536, 6144, 2))
save('approach', picture(-1024, 1024, 2048, 6144, 2048, 4096, 1))
save('mid', picture(-MID / 2, MID / 2, -MID / 2, MID / 2, 3072, 3072, 1))
save('far', picture(-FAR / 2, FAR / 2, -FAR / 2, FAR / 2, 3072, 3072, 0))
patches = []
snap = lambda v, up: (math.ceil if up else math.floor)(v / 64) * 64
for a, (hx, hz, res) in zip(AIRPORTS[1:], ((620, 860, 1.0), (1100, 2300, 1.5))):
    x0, x1, z0, z1 = snap(a['x'] - hx, 0), snap(a['x'] + hx, 1), snap(a['z'] - hz, 0), snap(a['z'] + hz, 1)
    w, h_ = int((x1 - x0) / res) // 4 * 4, int((z1 - z0) / res) // 4 * 4
    save('patch_' + a['id'], picture(x0, x1, z0, z1, w, h_, 2))
    patches.append({'id': a['id'], 'x0': x0, 'x1': x1, 'z0': z0, 'z1': z1})
meta['patches'] = patches
meta['airports'] = [{k: (round(a[k], 5) if isinstance(a[k], float) else a[k]) for k in ('id', 'x', 'z', 'len', 'rot', 'elev')} for a in AIRPORTS]

# ---------- buildings ----------
def clear(x, z):
    """distance from any runway centre line and from its extended line: nothing tall there"""
    lim = 999.
    for a in AIRPORTS:
        c_, s_ = math.cos(a['rot']), math.sin(a['rot'])
        u, v_ = (x - a['x']) * c_ + (z - a['z']) * s_, -(x - a['x']) * s_ + (z - a['z']) * c_
        out = max(0., abs(v_) - a['len'] / 2)
        side = abs(u) - 90 - out * .12
        lim = min(lim, 0 if side < 0 and out == 0 else max(out / 45, side / 6))
    return lim


rows = []
seen = set()
for t, pts in bld + [q for q in aero if q[0].get('aeroway') in ('terminal', 'hangar')]:
    pts = pts[:-1]
    key = (round(pts[0][0]), round(pts[0][1])) if pts else None
    if len(pts) < 3 or len(pts) > 400 or key in seen:
        continue
    seen.add(key)
    ar = abs(sum(pts[i][0] * pts[i - 1][1] - pts[i - 1][0] * pts[i][1] for i in range(len(pts)))) / 2
    if ar < 70:
        continue
    cx, cz = np.mean(pts, 0)
    try:
        h_ = float(t.get('height', '').split(' ')[0])
    except ValueError:
        try:
            h_ = float(t['building:levels']) * 3.2 + 1
        except (KeyError, ValueError):
            u = rng.random()
            # low sheds and slums, walk-ups, and now and then a tower
            h_ = 4 + 3 * u if ar < 130 else (7 + 12 * u if u < .86 else 30 + 180 * (u - .86)) if ar < 1200 else 9 + 9 * u
    if len(pts) > 40 and ar < 5000:
        continue
    if t.get('aeroway') == 'terminal' and 'height' not in t:
        h_ = 24
    if t.get('building') == 'hangar' or t.get('aeroway') == 'hangar':
        h_ = 14
    h_ = min(h_, max(0, clear(cx, cz)))
    if h_ < 3:
        continue
    rows.append((ar, [round(h_ * 10)] + [round(v_ * 10) for q_ in pts for v_ in q_], cx, cz))
rows.sort(key=lambda r: -r[0])
keep = []
for lim, a in ((8200, AIRPORTS[0]), (1500, AIRPORTS[1]), (1100, AIRPORTS[2])):
    mine = [r for r in rows if min(AIRPORTS, key=lambda q: math.hypot(r[2] - q['x'], r[3] - q['z'])) is a]
    keep += [r[1] for r in mine[:lim]]
json.dump(keep, open(f'{OUT}/buildings.json', 'w'), separators=(',', ':'))

# ---------- trees where the satellite sees green ----------
trees = []
occ = Image.new('L', (4096, 4096))
od = ImageDraw.Draw(occ)
for t, pts in bld:
    if len(pts) > 3:
        od.polygon([(x + 2048, z + 2048) for x, z in pts], fill=255)
for t, pts in roads_all + aero:
    od.line([(x + 2048, z + 2048) for x, z in pts], fill=255, width=34 if 'aeroway' in t else 9)
occ = np.asarray(occ)
for a, half, lim in ((AIRPORTS[0], 2040, 11500), (AIRPORTS[1], 1200, 1200), (AIRPORTS[2], 2600, 2600)):
    got = 0
    for _ in range(400000):
        x, z = a['x'] + (rng.random() * 2 - 1) * half, a['z'] + (rng.random() * 2 - 1) * half
        i, j = int((x + FAR / 2) / 10), int((z + FAR / 2) / 10)
        p_ = rgb[j, i]
        if p_[1] - max(p_[0], p_[2]) < 1.5 or p_.mean() > 120 or WM[j, i] > .2 or clear(x, z) < 6:
            continue
        if a is AIRPORTS[0] and occ[int(z + 2048), int(x + 2048)]:
            continue
        trees.append((x, z, 5 + 9 * rng.random() ** 1.5, 62, 78))
        got += 1
        if got >= lim:
            break
rng.shuffle(trees)
np.array([[t[0], t[1], round(t[2] * 100), int(t[3]) << 8 | int(t[4])] for t in trees], np.int32).astype('<i4').tofile(f'{OUT}/trees.bin')

# ---------- streamed tiles ----------
N, TILE, PX = 16, 5120.0, 1024
png = os.path.join(CACHE, 'tiles')
os.makedirs(png, exist_ok=True)
index = []
for j in range(N):
    for i in range(N):
        x0, z0 = i * TILE - FAR / 2, j * TILE - FAR / 2
        s = np.arange(64) / 64 * TILE
        X, Z = np.meshgrid(x0 + s, z0 + s)
        if mask_at(X, Z).mean() > .985:
            continue
        if all(-MID / 2 <= q and q + TILE <= MID / 2 for q in (x0, z0)):
            continue
        index.append([i, j])
        Image.fromarray(picture(x0, x0 + TILE, z0, z0 + TILE, PX, PX, 1)).save(f'{png}/{i}_{j}.png')
json.dump({'n': N, 'size': TILE, 'grid': H_N, 'tiles': index}, open(f'{OUT}/tiles.json', 'w'), separators=(',', ':'))
json.dump(meta, open(f'{OUT}/meta.json', 'w'), indent=1)
print(len(index), 'tiles', len(keep), 'buildings', len(trees), 'trees')
