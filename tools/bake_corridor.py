#!/usr/bin/env python3
"""Extend the Santa Barbara region down the coast to Los Angeles, in the same runway frame.

A second square of 30 x 30 tiles (154 km) joins the eastern edge of the first one. Also bakes sharp ground and buildings for
the other airports, and the shaded map used by the flight planner. Sources as in bake_scenery.py; runway ends are from
OurAirports (public domain).

Usage: python3 tools/bake_corridor.py <cache-dir>   then   node tools/encode_ktx2.mjs <cache-dir> --corridor
"""
import json
import zlib

from PIL import ImageFilter

from geo import *

N, TILE, PX = 30, 5120.0, 1024
SIZE = N * TILE
CX, CZ = -FAR / 2 + SIZE / 2, -FAR / 2 - SIZE / 2  # centre; spans x -40.96 .. 112.64 km, z -194.56 .. -40.96 km
H_N = N * 80 + 1  # 64 m
EXT = os.path.join(OUT, 'ext')
os.makedirs(EXT, exist_ok=True)
png = os.path.join(CACHE, 'ext_tiles')
os.makedirs(png, exist_ok=True)
SEA = np.array([14, 42, 62], np.float32)

# landing end first, other end, elevation used for the levelled field (m), extra paved runways
AIR = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'corridor_airports.json')))
for a in AIR:
    (x0, z0), (x1, z1) = to_xz(*a['from']), to_xz(*a['to'])
    a.update(x=(x0 + x1) / 2, z=(z0 + z1) / 2, len=math.hypot(x1 - x0, z1 - z0), rot=math.atan2(x1 - x0, -(z1 - z0)))


def elev_at(X, Z, z):
    """elevation() for any points of the frame"""
    lat, lon = to_ll(X, Z)
    px, py = merc(lat, lon, 256 * 2**z)
    tx0, tx1, ty0, ty1 = int(px.min()) // 256, int(px.max() + 1) // 256, int(py.min()) // 256, int(py.max() + 1) // 256
    m = np.zeros(((ty1 - ty0 + 1) * 256, (tx1 - tx0 + 1) * 256), np.float32)

    def one(t):
        tx, ty = t
        p = fetch(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{tx}/{ty}.png', f'e{z}_{tx}_{ty}.png')
        a = np.asarray(Image.open(p).convert('RGB')).astype(np.float32)
        m[(ty - ty0) * 256:(ty - ty0 + 1) * 256, (tx - tx0) * 256:(tx - tx0 + 1) * 256] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768

    with ThreadPoolExecutor(8) as ex:
        list(ex.map(one, [(tx, ty) for ty in range(ty0, ty1 + 1) for tx in range(tx0, tx1 + 1)]))
    return bilinear(m, px - tx0 * 256 - .5, py - ty0 * 256 - .5)


def level(h, X, Z):
    """flat airfields, blending into the ground around them"""
    for a in AIR:
        d = np.maximum(np.maximum(a['box'][0] - (X - a['x']), (X - a['x']) - a['box'][1]),
                       np.maximum(a['box'][2] - (Z - a['z']), (Z - a['z']) - a['box'][3]))
        t = np.clip(d / a['blend'], 0, 1)
        t = t * t * (3 - 2 * t)
        h = a['elev'] * (1 - t) + h * t
    return h


def pack(h, path):
    v = np.round(h * 4).astype(np.int32)
    dv = np.diff(v, axis=1, prepend=0)
    dv = ((dv << 1) ^ (dv >> 31)).astype(np.uint16)
    with open(path, 'wb') as f:
        f.write(zlib.compress((dv >> 8).astype(np.uint8).tobytes() + (dv & 255).astype(np.uint8).tobytes(), 9))


# ---------- base picture, 40 m per pixel, coloured like the first square ----------
raw = os.path.join(CACHE, 'ext_base.npy')
if not os.path.exists(raw):
    b = imagery(CX - SIZE / 2, CX + SIZE / 2, CZ - SIZE / 2, CZ + SIZE / 2, 3072, 3072, 40.0, 'base30')
    np.save(raw, b)
base = np.load(raw)
far = np.asarray(Image.open(f'{SHEETS}/far.webp').convert('RGB')).astype(np.float32)
strip = imagery(-FAR / 2, FAR / 2, -FAR / 2, -FAR / 2 + 5120, 2048, 128, 40.0, 'extjoin')
ref = np.asarray(Image.fromarray(far[:256].astype(np.uint8)).resize((2048, 128), Image.BOX)).astype(np.float32)
land = (strip.sum(-1) > 60) & (ref.sum(-1) > 150)
gain = np.clip(ref[land].mean(0) / strip[land].mean(0), .75, 1.35)
print('gain', gain, flush=True)

# ---------- sea ----------
s = np.arange(H_N) * 64.0 - SIZE / 2
X, Z = np.meshgrid(s + CX, s + CZ)
e = elev_at(X, Z, 12)
c = np.asarray(Image.fromarray(np.clip(base, 0, 255).astype(np.uint8)).resize((H_N, H_N), Image.BOX)).astype(np.float32)
blue = smooth(c[..., 2] - c[..., 0], 2)
low = (e <= 0.15) | ((e < 4) & (blue > 6)) | ((c.sum(-1) < 12) & (e < 5))
m = low & (e < -3)
for _ in range(4000):
    g = m.copy()
    g[1:] |= m[:-1]; g[:-1] |= m[1:]; g[:, 1:] |= m[:, :-1]; g[:, :-1] |= m[:, 1:]
    g &= low
    if (g == m).all():
        break
    m = g
sea = np.clip(smooth(m.astype(np.float32), 1), 0, 1)
Image.fromarray((sea * 255).astype(np.uint8)).resize((1920, 1920), Image.BILINEAR).save(f'{EXT}/water.png', optimize=True)
h = np.where(sea > .5, 0, np.maximum(e, 0))
h = level(h, X, Z)
pack(h, f'{EXT}/h.z')
np.save(os.path.join(CACHE, 'ext_h.npy'), h)

# the first square gets a flat field for the airports inside it
raw0 = os.path.join(CACHE, 'outer_h_plain.z')
if not os.path.exists(raw0):
    open(raw0, 'wb').write(open(f'{OUT}/outer_h.z', 'rb').read())
b_ = np.frombuffer(zlib.decompress(open(raw0, 'rb').read()), np.uint8).reshape(2, 1281, 1281).astype(np.int32)
q = b_[0] << 8 | b_[1]
h0 = np.cumsum((q >> 1) ^ -(q & 1), axis=1) / 4.0
s0 = np.linspace(-FAR / 2, FAR / 2, 1281)
X0, Z0 = np.meshgrid(s0, s0)
h0 = level(h0, X0, Z0)
pack(h0, f'{OUT}/outer_h.z')
np.save(os.path.join(CACHE, 'base_h.npy'), h0)

base = base * gain
big = np.asarray(Image.fromarray(sea.astype(np.float32)).resize((3072, 3072), Image.BILINEAR))[..., None]
dark = smooth((base.sum(-1) < 12).astype(np.float32), 3)[..., None]
f_ = np.clip(big * .95 + dark * 2, 0, 1)
base = base * (1 - f_) + SEA * f_
Image.fromarray(np.clip(base, 0, 255).astype(np.uint8)).save(f'{SHEETS}/ext_base.png')

# ---------- streamed tiles near the route ----------
wm = np.asarray(Image.fromarray(sea.astype(np.float32)).resize((N * 64, N * 64), Image.BILINEAR))
lax = next(a for a in AIR if a['id'] == 'klax')


def off(x, z):
    t = np.clip((x * lax['x'] + z * lax['z']) / (lax['x']**2 + lax['z']**2), 0, 1.15)
    return math.hypot(x - t * lax['x'], z - t * lax['z'])


def wanted(x, z):
    # beside the way to Los Angeles, and where one arrives at the other airports
    return (off(x, z) < 34000 and z > -164000) or any(math.hypot(x - a['x'], z - a['z']) < 13500 for a in AIR)


index = [[i, j] for j in range(N) for i in range(N)
         if wm[j * 64:(j + 1) * 64, i * 64:(i + 1) * 64].mean() <= .97
         and wanted((i + .5) * TILE + CX - SIZE / 2, (j + .5) * TILE + CZ - SIZE / 2)]
print(len(index), 'tiles', flush=True)


def corner(i, j):
    return i * TILE + CX - SIZE / 2, j * TILE + CZ - SIZE / 2


def bake(ij):
    i, j = ij
    p = f'{png}/raw_{i}_{j}.png'
    if os.path.exists(p):
        return
    x0, z0 = corner(i, j)
    im = imagery(x0, x0 + TILE, z0, z0 + TILE, PX, PX, 5.0, f'y{i}_{j}')
    Image.fromarray(np.clip(im, 0, 255).astype(np.uint8)).save(p + '.tmp', 'PNG')
    os.rename(p + '.tmp', p)


KEEP = {tuple(t) for t in json.load(open(os.path.join(CACHE, 'keep.json')))} if os.path.exists(os.path.join(CACHE, 'keep.json')) else set()


def finish(im, x0, z0, wx, wz, w, h_, r):
    """broad colours from the base picture, detail from the photo, open water painted"""
    B = Image.fromarray(np.clip(base, 0, 255).astype(np.uint8))
    k = 3072 / SIZE
    box_ = [(x0 - CX + SIZE / 2) * k, (z0 - CZ + SIZE / 2) * k, (x0 + wx - CX + SIZE / 2) * k, (z0 + wz - CZ + SIZE / 2) * k]
    ref = np.asarray(B.resize((w, h_), Image.BICUBIC, box=box_)).astype(np.float32)

    def lo(a):
        t = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r))
        return np.asarray(t).astype(np.float32)
    im = np.where(im.sum(-1, keepdims=True) > 12, im - lo(im) + lo(ref), ref)
    M = Image.fromarray(sea.astype(np.float32))
    q_ = [v / 64 for v in (x0 - CX + SIZE / 2, z0 - CZ + SIZE / 2, x0 + wx - CX + SIZE / 2, z0 + wz - CZ + SIZE / 2)]
    a = np.clip(np.asarray(M.resize((w, h_), Image.BILINEAR, box=q_))[..., None] * .95, 0, 1)
    im = im * (1 - a) + SEA * a
    return Image.fromarray(np.clip(im, 0, 255).astype(np.uint8)).filter(ImageFilter.UnsharpMask(1.0, 60, 2))


with ThreadPoolExecutor(4) as ex:
    list(ex.map(bake, index))
for i, j in index:
    if (i, j) in KEEP:  # already in the repository
        continue
    im = np.asarray(Image.open(f'{png}/raw_{i}_{j}.png')).astype(np.float32)
    finish(im, *corner(i, j), TILE, TILE, PX, PX, 30).save(f'{png}/{i}_{j}.png')
json.dump({'n': N, 'size': TILE, 'grid': H_N, 'x': CX, 'z': CZ, 'tiles': index}, open(f'{EXT}/tiles.json', 'w'), separators=(',', ':'))

# ---------- airports: sharp ground and buildings ----------
info = []
for a in AIR:
    parts = []
    for k, (x0, x1, z0, z1) in enumerate(a['patches']):
        g64 = lambda v: round(v / 64) * 64
        x0, x1, z0, z1 = g64(a['x'] + x0), g64(a['x'] + x1), g64(a['z'] + z0), g64(a['z'] + z1)
        w, h_ = int((x1 - x0) / a['res']) // 4 * 4, int((z1 - z0) / a['res']) // 4 * 4
        im = imagery(x0, x1, z0, z1, w, h_, a['res'], f"{a['id']}{k}")
        if z1 <= -FAR / 2:
            im = finish(im, x0, z0, x1 - x0, z1 - z0, w, h_, 160)
        else:
            im = Image.fromarray(np.clip(im * gain, 0, 255).astype(np.uint8)).filter(ImageFilter.UnsharpMask(1.0, 60, 2))
        im.save(f"{SHEETS}/ext_{a['id']}_{k}.png")
        parts.append([x0, x1, z0, z1])
    R = a['radius']
    la, lo = to_ll(a['x'], a['z'])
    dla, dlo = R / MLAT, R / MLON
    q = f'data=[out:json][timeout:120];way["building"]({la-dla:.4f},{lo-dlo:.4f},{la+dla:.4f},{lo+dlo:.4f});out tags geom qt;'
    osm = json.load(open(fetch('https://overpass.kumi.systems/api/interpreter', f"osm_{a['id']}.json", q)))
    out = []
    c_, s_ = math.cos(a['rot']), math.sin(a['rot'])
    for el in osm['elements']:
        pts = [to_xz(v['lat'], v['lon']) for v in el['geometry'][:-1]]
        if len(pts) < 3:
            continue
        ar = abs(sum(pts[i][0] * pts[i - 1][1] - pts[i - 1][0] * pts[i][1] for i in range(len(pts)))) / 2
        cx, cz = sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)
        u, v = (cx - a['x']) * c_ + (cz - a['z']) * s_, -(cx - a['x']) * s_ + (cz - a['z']) * c_
        if ar < a['minArea'] or (abs(u) < 75 and abs(v) < a['len'] / 2 + 300):
            continue
        t = el['tags']
        try:
            hh = float(t.get('height', '').split(' ')[0])
        except ValueError:
            try:
                hh = float(t['building:levels']) * 3.6 + 1
            except (KeyError, ValueError):
                hh = 4.5 if ar < 260 else 7 if ar < 1500 else 11
        if t.get('aeroway') == 'terminal' or t.get('building') in ('terminal', 'hangar'):
            hh = max(hh, 14)
        out.append([round(hh * 10)] + [round(v_ * 10) for p in pts for v_ in (p[0] - a['x'], p[1] - a['z'])])
    out.sort(key=lambda b: -b[0])
    json.dump(out[:2600], open(f"{EXT}/b_{a['id']}.json", 'w'), separators=(',', ':'))
    info.append({k: a[k] for k in ('id', 'x', 'z', 'len', 'rot', 'elev')} | {'patches': parts})
    print(a['id'], round(a['x']), round(a['z']), round(a['len']), round(a['rot'], 5), len(out), 'buildings', flush=True)
json.dump(info, open(f'{EXT}/airports.json', 'w'), indent=1)
