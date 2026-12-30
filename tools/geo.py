"""Shared by the bake scripts: runway frame, map projections and cached downloads."""
import math, os, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
CACHE = sys.argv[1]
os.makedirs(CACHE, exist_ok=True)
# runway ends (landing end first) that define the local frame, and the output folder
PLACES = {
    'ksba': ((34.427508, -119.854663), (34.427925, -119.834600)),  # OurAirports, runway 07
    'mumbai': ((19.0888772, 72.88067), (19.0884168, 72.8476987)),  # OpenStreetMap, VABB runway 27
}
PLACE = os.environ.get('PLACE', 'ksba')
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'scenery', PLACE)
os.makedirs(OUT, exist_ok=True)
SHEETS = os.path.join(CACHE, 'sheets')  # full-size photos, input for encode_ktx2.mjs
os.makedirs(SHEETS, exist_ok=True)

A, B = PLACES[PLACE]
LAT0, LON0 = (A[0] + B[0]) / 2, (A[1] + B[1]) / 2
MLAT = 111132.95 - 559.85 * math.cos(2 * math.radians(LAT0)) if PLACE != 'ksba' else 110925.0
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
        cmd = ['curl', '-sSL', '-f', '-m', '180', '-A', 'scenery-bake/1.0', '-H', 'Accept: */*', '-o', p, url]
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
