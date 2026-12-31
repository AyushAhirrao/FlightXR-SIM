#!/usr/bin/env python3
"""City lights at night: public/scenery/<region>/lights.png, how brightly lit each 160 m of ground is.
Source: NASA Black Marble (VIIRS, 500 m), public domain, through NASA GIBS.

Usage: [PLACE=mumbai] python3 tools/bake_lights.py <cache-dir>
"""
import json

from geo import *

ext = os.path.exists(f'{OUT}/ext/tiles.json')
# x0, x1, z0, z1 of everything that can be flown over; the same numbers are in src/world/mood.ts
X0, X1, Z0, Z1 = (-40960, 112640, -194560, 40960) if ext else (-40960, 40960, -40960, 40960)
M = 160
w, h = (X1 - X0) // M, (Z1 - Z0) // M
x, z = np.meshgrid((np.arange(w) + .5) * M + X0, (np.arange(h) + .5) * M + Z0)
lat, lon = to_ll(x, z)
a, b, c, d = lat.min() - .05, lat.max() + .05, lon.min() - .05, lon.max() + .05
W, H = int((d - c) / .0041667), int((b - a) / .0041667)
p = fetch('https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap'
          f'&LAYERS=VIIRS_Black_Marble&STYLES=&CRS=EPSG:4326&BBOX={a},{c},{b},{d}&WIDTH={W}&HEIGHT={H}'
          '&FORMAT=image/png&TIME=2016-01-01', f'lights_{PLACE}.png')
im = np.asarray(Image.open(p).convert('RGB')).astype(np.float32)
# the map paints unlit land dark blue: lights are what is warm on top of it
lum = np.clip(np.minimum(im[..., 0], im[..., 1]) - 26, 0, None)
u, v = (lon - c) / (d - c) * W - .5, (b - lat) / (b - a) * H - .5
i, j = np.clip(np.floor(u).astype(int), 0, W - 2), np.clip(np.floor(v).astype(int), 0, H - 2)
fu, fv = np.clip(u - i, 0, 1), np.clip(v - j, 0, 1)
s = (lum[j, i] * (1 - fu) + lum[j, i + 1] * fu) * (1 - fv) + (lum[j + 1, i] * (1 - fu) + lum[j + 1, i + 1] * fu) * fv
s = np.clip(s / 215, 0, 1) ** .85
# runways and aprons have lights of their own
fields = [(0, 0, 0, 3000 if ext else 3700)]
if ext:
    fields += [(q['x'], q['z'], q['rot'], q['len']) for q in json.load(open(f'{OUT}/ext/airports.json'))]
for cx, cz, rot, n in fields:
    e, f = (x - cx) * math.cos(rot) + (z - cz) * math.sin(rot), -(x - cx) * math.sin(rot) + (z - cz) * math.cos(rot)
    k = np.maximum(np.abs(e) - 330, np.abs(f) - n / 2 - 500) / 250
    s *= np.clip(k, 0, 1)
Image.fromarray((s * 255).astype(np.uint8)).save(f'{OUT}/lights.png', optimize=True)
print(PLACE, w, h, os.path.getsize(f'{OUT}/lights.png'), 'mean', s.mean())
