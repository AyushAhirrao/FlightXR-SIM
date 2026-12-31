#!/usr/bin/env python3
"""Real clouds for the middle distance: cut out of the sky panorama, textures/sky.webp (Poly Haven, CC0).
Writes public/textures/clouds.webp, 2 x 3 pictures of 512 x 256: colour, and how much cloud there is as opacity.

Usage: python3 tools/bake_clouds.py
"""
import os

import numpy as np
from PIL import Image, ImageFilter

T = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'textures')
im = Image.open(f'{T}/sky.webp').convert('RGB')
H = im.size[1]
# x, y, width, height in the panorama; the clouds stand on the lower edge
BOXES = [(705, 575, 450, 200), (1445, 590, 400, 215), (3110, 690, 570, 195), (2385, 650, 370, 185), (690, 365, 590, 240), (3820, 815, 215, 120)]
out = Image.new('RGBA', (1024, 768))
for k, (x, y, w, h) in enumerate(BOXES):
    a = np.asarray(im.crop((x, y, x + w, y + h))).astype(np.float32) / 255
    lin = np.where(a <= .04045, a / 12.92, ((a + .055) / 1.055)**2.4)
    m = np.clip((lin[..., 0] / np.maximum(lin[..., 2], 1e-3) - .34) / .34, 0, 1)
    # fade towards the edges of the cut-out: neighbours must not be cut off hard
    yy, xx = np.mgrid[0:h, 0:w]
    e = np.minimum.reduce([xx / (.07 * w), (w - 1 - xx) / (.07 * w), yy / (.09 * h), (h - 1 - yy) / (.07 * h)])
    m *= np.clip(e, 0, 1)
    # the blue that shines through thin parts belongs to the sky behind
    full = np.asarray(Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(5))).astype(np.float32)[..., None] / 255 + .02
    col = np.stack([np.asarray(Image.fromarray(np.clip(a[..., c] * m * 255, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(5))) for c in range(3)], -1) / 255. / full
    t = np.clip(m[..., None] * 1.4 - .3, 0, 1)
    col = a * t + col * (1 - t)
    # vertical size follows the elevation: the panorama stretches sideways away from the horizon
    q = np.dstack([np.clip(col, 0, 1), m])
    tile = Image.fromarray((q * 255).astype(np.uint8), 'RGBA').resize((512, 256), Image.LANCZOS)
    out.paste(tile, ((k % 2) * 512, (k // 2) * 256))
out.save(f'{T}/clouds.webp', quality=88, alpha_quality=92, method=6)
print(os.path.getsize(f'{T}/clouds.webp'), [round(h / (w * np.cos((.5 - (y + h / 2) / H) * np.pi)), 3) for x, y, w, h in BOXES])
