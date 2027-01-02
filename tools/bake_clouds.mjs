// Clouds for src/world/clouds.ts: four volumes of vapour, rendered from eight sides and three heights with light from above, from the
// right and from the left. The game mixes the three for wherever the sun is. Close by it uses soft puffs at the places where the
// same volumes are dense, so a cloud keeps its shape when one comes near.
// Writes public/textures/clouds.webp, public/textures/puffs.webp and src/world/clouds.json. Needs a Chromium browser.
// Usage: BROWSER_PATH=... node tools/bake_clouds.mjs <cache-dir>
import { mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const cache = process.argv[2] ?? '.cache';
mkdirSync(cache, { recursive: true });
/** pictures: size, sides, heights of the camera seen from the cloud (sine), columns */
export const W = 384,
  H = 256,
  SIDES = 8,
  UPS = [-0.64, -0.17, 0.4],
  COLS = 10;

const dice = (a) => () => {
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
/** Heaps of balls on a common flat base. Lengths in cloud radii. */
function heap(seed, towers, tall, wide) {
  const r = dice(seed),
    out = [];
  for (let t = 0; t < towers; t++) {
    const a = r() * 6.28,
      d = t ? (0.25 + 0.45 * r()) * wide : 0.05,
      h = tall * (t ? 0.35 + 0.5 * r() : 1),
      w = t ? 0.22 + 0.13 * r() : 0.34,
      x = Math.cos(a) * d,
      z = Math.sin(a) * d * 0.8;
    for (let y = w * 0.35, k; y < h && out.length < 64; y += k * 0.62) {
      const lean = y * 0.12;
      k = w * (1 - 0.5 * (y / h)) * (0.85 + 0.3 * r());
      if (y + k > h + 0.06) k = Math.max(0.1, h + 0.06 - y);
      out.push([x + lean + (r() - 0.5) * k * 0.7, y, z + (r() - 0.5) * k * 0.7, k]);
      // smaller ones boil out of its sides
      for (let q = 0; q < 2 && out.length < 64; q++) {
        const b = r() * 6.28;
        out.push([
          x + lean + Math.cos(b) * k * 0.85,
          y + (r() - 0.3) * k * 0.5,
          z + Math.sin(b) * k * 0.85,
          k * (0.35 + 0.3 * r()),
        ]);
      }
    }
  }
  return out;
}
const flat = (seed) => {
  const r = dice(seed);
  return Array.from({ length: 34 }, () => {
    const a = r() * 6.28,
      d = Math.sqrt(r()) * 0.82;
    return [Math.cos(a) * d, 0.1 + 0.04 * r(), Math.sin(a) * d * 0.75, 0.13 + 0.1 * r()];
  });
};
const KINDS = [
  { tall: 0.4, balls: heap(11, 9, 0.4, 0.95) },
  { tall: 0.7, balls: heap(23, 7, 0.7, 0.95) },
  { tall: 0.98, balls: heap(41, 8, 0.98, 0.9) },
  { tall: 0.25, balls: flat(3), thin: 1 },
];

const browser = await chromium.launch({
  executablePath: process.env.BROWSER_PATH,
  args: ['--use-angle=metal', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage();
page.on('console', (m) => console.log(m.text()));
const pictures = await page.evaluate(
  async ({ KINDS, W, H, SIDES, UPS, COLS }) => {
    const c = document.createElement('canvas'),
      gl = c.getContext('webgl2', { preserveDrawingBuffer: true, premultipliedAlpha: false });
    const N = [224, 160, 224];
    const program = (f) => {
      const p = gl.createProgram();
      for (const [t, s] of [
        [
          gl.VERTEX_SHADER,
          `#version 300 es\nvoid main(){ vec2 q = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(q * 2.0 - 1.0, 0.0, 1.0); }`,
        ],
        [gl.FRAGMENT_SHADER, `#version 300 es\nprecision highp float; precision highp sampler3D;\n${f}`],
      ]) {
        const o = gl.createShader(t);
        gl.shaderSource(o, s);
        gl.compileShader(o);
        if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) console.log(gl.getShaderInfoLog(o));
        gl.attachShader(p, o);
      }
      gl.linkProgram(p);
      return p;
    };
    // the box of vapour: x and z from -1.3 to 1.3, y from -0.15 to 1.5
    const BOX = `const vec3 LO = vec3(-1.3, -0.15, -1.3), SZ = vec3(2.6, 1.65, 2.6);`;
    const fill =
      program(`${BOX} uniform vec4 balls[64]; uniform int n; uniform float slice, thin, seed; out vec4 o; uniform vec3 dim;
      vec3 h3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
      float worley(vec3 p) { vec3 i = floor(p), f = p - i; float m = 1.0;
        for (int a = -1; a < 2; a++) for (int b = -1; b < 2; b++) for (int c = -1; c < 2; c++) { vec3 g = vec3(a, b, c); vec3 d = g + h3(i + g + seed) - f; m = min(m, dot(d, d)); }
        return 1.0 - sqrt(m); }
      void main() {
        vec3 p = LO + SZ * vec3(gl_FragCoord.xy / dim.xy, slice).xyz;
        // wind tears a little at everything
        p += 0.035 * (h3(floor(p * 3.0)) * 0.0 + vec3(sin(p.y * 7.0 + p.z * 5.0), 0.0, sin(p.x * 6.0 + p.y * 5.0)));
        float s = 0.0;
        for (int i = 0; i < n; i++) s += exp(14.0 * (1.0 - length((p - balls[i].xyz) * vec3(1.0, thin > 0.5 ? 1.5 : 1.0, 1.0)) / balls[i].w) * balls[i].w / 0.3);
        float v = log(s + 1e-9) / 14.0;
        float k = worley(p * 5.5) * 0.5 + worley(p * 11.7 + 3.0) * 0.27 + worley(p * 24.0 + 7.0) * 0.15 + worley(p * 47.0) * 0.08;
        float d = smoothstep(0.0, 0.26, v + (k - 0.62) * (thin > 0.5 ? 1.0 : 0.72));
        // everything starts at the same height, with a ragged edge
        d *= smoothstep(-0.01, 0.07, p.y + (k - 0.6) * 0.14);
        o = vec4(d, 0.0, 0.0, 1.0);
      }`);
    const march =
      program(`${BOX} uniform sampler3D vol; uniform vec3 eye, right, up, into, mid; uniform vec2 at, half_, size; uniform float thick; out vec4 o;
      float den(vec3 p) { vec3 q = (p - LO) / SZ; if (any(lessThan(q, vec3(0.0))) || any(greaterThan(q, vec3(1.0)))) return 0.0; return texture(vol, q).r; }
      float light(vec3 p, vec3 l) { float t = 0.0, s = 0.018; for (int i = 0; i < 22; i++) { p += l * s; t += den(p) * s; s *= 1.1; } t *= 26.0 * thick;
        // light that has been scattered many times gets further than light that has not
        return 0.52 * exp(-t) + 0.30 * exp(-t * 0.28) + 0.18 * exp(-t * 0.07); }
      void main() {
        vec2 q = (gl_FragCoord.xy - at) / size * 2.0 - 1.0;
        vec3 p = mid + right * q.x * half_.x + up * q.y * half_.y - into * 1.9; float T = 1.0; vec3 L = vec3(0.0); float ds = 3.8 / 260.0;
        for (int i = 0; i < 260 && T > 0.004; i++) { p += into * ds; float d = den(p); if (d < 0.004) continue;
          float a = 1.0 - exp(-d * ds * 36.0 * thick); vec3 tilt = vec3(0.0, 0.35, 0.0);
          L += T * a * vec3(light(p, vec3(0.0, 1.0, 0.0)), light(p, normalize(right + tilt)), light(p, normalize(-right + tilt))); T *= 1.0 - a; }
        float a = 1.0 - T; vec2 e = smoothstep(vec2(1.0), vec2(0.93), abs(q)); a *= e.x * e.y;
        o = vec4(sqrt(clamp(L / max(1.0 - T, 1e-3), 0.0, 1.0)), a);
      }`);
    const fb = gl.createFramebuffer(),
      tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_3D, tex);
    gl.texStorage3D(gl.TEXTURE_3D, 1, gl.RGBA8, ...N);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R])
      gl.texParameteri(gl.TEXTURE_3D, k, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    const U = (p, n) => gl.getUniformLocation(p, n);
    const volume = (balls, thin, seed) => {
      gl.useProgram(fill);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.viewport(0, 0, N[0], N[1]);
      gl.uniform4fv(U(fill, 'balls'), balls.flat());
      gl.uniform1i(U(fill, 'n'), balls.length);
      gl.uniform1f(U(fill, 'thin'), thin ? 1 : 0);
      gl.uniform1f(U(fill, 'seed'), seed);
      gl.uniform3f(U(fill, 'dim'), ...N);
      for (let z = 0; z < N[2]; z++) {
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, tex, 0, z);
        gl.uniform1f(U(fill, 'slice'), (z + 0.5) / N[2]);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    };
    const shot = (x, y, w, h, az, up, mid, half, thick) => {
      gl.useProgram(march);
      gl.viewport(x, y, w, h);
      // the camera stands at azimuth az, `up` is the sine of its height seen from the cloud
      const k = Math.sqrt(1 - up * up),
        into = [-Math.cos(az) * k, -up, -Math.sin(az) * k],
        right = [Math.sin(az), 0, -Math.cos(az)],
        u = [
          right[1] * into[2] - right[2] * into[1],
          right[2] * into[0] - right[0] * into[2],
          right[0] * into[1] - right[1] * into[0],
        ];
      gl.uniform3f(U(march, 'into'), ...into);
      gl.uniform3f(U(march, 'right'), ...right);
      gl.uniform3f(U(march, 'up'), ...u);
      gl.uniform3f(U(march, 'mid'), 0, mid, 0);
      gl.uniform2f(U(march, 'at'), x, y);
      gl.uniform2f(U(march, 'size'), w, h);
      gl.uniform2f(U(march, 'half_'), half, (half * h) / w);
      gl.uniform1f(U(march, 'thick'), thick);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.finish();
    };
    const save = async () => {
      // straight from the graphics chip: a canvas would change colours where there is little opacity
      const w = c.width,
        h = c.height,
        a = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, a);
      let s = '';
      for (let i = 0; i < a.length; i += 32768) s += String.fromCharCode(...a.subarray(i, i + 32768));
      return [w, h, btoa(s)];
    };
    c.width = W * COLS;
    c.height = H * Math.ceil((KINDS.length * SIDES * UPS.length) / COLS);
    let i = 0;
    for (const [n, k] of KINDS.entries()) {
      volume(k.balls, k.thin, n * 13.7);
      for (const up of UPS)
        for (let s = 0; s < SIDES; s++, i++)
          shot(
            (i % COLS) * W,
            Math.floor(i / COLS) * H,
            W,
            H,
            (s / SIDES) * 2 * Math.PI,
            up,
            k.tall * 0.5,
            1.06,
            k.thin ? 0.55 : 1,
          );
      await new Promise((r) => setTimeout(r, 30));
    }
    const clouds = await save();
    c.width = c.height = 512;
    for (let q = 0; q < 4; q++) {
      const r = (a) => Math.abs(Math.sin(a * 91.7 + q * 13.1));
      volume(
        [
          [0, 0.66, 0, 0.5],
          ...Array.from({ length: 9 }, (_, j) => [
            0.4 * Math.cos(j * 0.7 + q),
            0.66 + 0.4 * (r(j) - 0.5) * 1.7,
            0.4 * Math.sin(j * 1.9),
            0.22 + 0.12 * r(j + 5),
          ]),
        ],
        false,
        50 + q * 9,
      );
      shot((q % 2) * 256, (q >> 1) * 256, 256, 256, q * 1.3, 0, 0.66, 0.98, 0.2);
    }
    return { clouds, puffs: await save() };
  },
  { KINDS, W, H, SIDES, UPS, COLS },
);
await browser.close();
for (const [name, [w, h, data]] of Object.entries(pictures)) {
  const raw = join(cache, `${name}.raw`);
  writeFileSync(raw, Buffer.from(data, 'base64'));
  // the edges get the colour of the cloud next to them, or a dark rim would show
  execFileSync('python3', [
    '-c',
    `import sys
import numpy as np
from PIL import Image
a = np.fromfile(sys.argv[1], np.uint8).reshape(${h}, ${w}, 4)
al = a[..., 3].astype(np.float32) / 255
def bl(x, r):
    x = x.astype(np.float64)
    for ax in (0, 1, 0, 1):
        c = np.cumsum(np.concatenate([np.zeros_like(x.take([0], ax)), x], ax), ax)
        n = x.shape[ax]; i = np.arange(n); lo = np.maximum(i - r, 0); hi = np.minimum(i + r + 1, n)
        x = (c.take(hi, ax) - c.take(lo, ax)) / (2 * r + 1)
    return x
out = a.astype(np.float32)
for c in range(3):
    near = bl(a[..., c] * al, 6) / np.maximum(bl(al, 6), 1e-3)
    far = bl(a[..., c] * al, 40) / np.maximum(bl(al, 40), 1e-3)
    k = np.clip(bl(al, 6) * 12, 0, 1)
    fill = near * k + far * (1 - k)
    t = np.clip(al * 5, 0, 1)
    out[..., c] = a[..., c] * t + fill * (1 - t)
Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), 'RGBA').save(sys.argv[2])`,
    raw,
    join(cache, `${name}.png`),
  ]);
}

// puffs: at the balls and on their surface, each with the share of light that reaches it from five sides
const shade = (balls, p, d) => {
  let t = 0;
  for (let s = 0.04; s < 1.2; s += 0.06) {
    const q = p.map((v, i) => v + d[i] * s);
    t +=
      0.06 *
      Math.min(
        1,
        balls.reduce((m, b) => Math.max(m, 2.2 * (1 - Math.hypot(q[0] - b[0], q[1] - b[1], q[2] - b[2]) / b[3])), 0),
      );
  }
  return 0.55 * Math.exp(-5 * t) + 0.45 * Math.exp(-1.1 * t);
};
const json = KINDS.map(({ tall, balls }) => {
  const r = dice(7),
    list = [];
  for (const b of [...balls].sort((x, y) => y[3] - x[3]).slice(0, 40)) {
    list.push([b[0], Math.max(b[1], b[3] * 0.55), b[2], b[3] * 1.02]);
    for (let q = 0; q < 2; q++) {
      const a = r() * 6.28,
        e = r() * 1.5 - 0.1,
        p = [
          b[0] + Math.cos(a) * Math.cos(e) * b[3] * 0.72,
          b[1] + Math.sin(e) * b[3] * 0.72,
          b[2] + Math.sin(a) * Math.cos(e) * b[3] * 0.72,
        ];
      if (balls.some((o) => o !== b && Math.hypot(p[0] - o[0], p[1] - o[1], p[2] - o[2]) < o[3] * 0.6) || p[1] < 0.05)
        continue;
      list.push([p[0], Math.max(p[1], b[3] * 0.3), p[2], b[3] * (0.42 + 0.2 * r())]);
    }
  }
  return {
    tall,
    puffs: list.map((p, i) =>
      [
        ...p,
        i % 4,
        ...[
          [1, 0, 0],
          [-1, 0, 0],
          [0, 1, 0],
          [0, 0, 1],
          [0, 0, -1],
        ].map((d) => shade(balls, p, d)),
      ].map((v) => +v.toFixed(3)),
    ),
  };
});
writeFileSync(
  'src/world/clouds.json',
  JSON.stringify({
    sides: SIDES,
    ups: UPS,
    cols: COLS,
    rows: Math.ceil((KINDS.length * SIDES * UPS.length) / COLS),
    half: 1.06,
    aspect: H / W,
    kinds: json,
  }),
);
console.log(
  json.map((k) => k.puffs.length),
  'puffs',
);
// WebP, not KTX2: block compression shows in the soft shades of a cloud
for (const name of ['clouds', 'puffs'])
  execFileSync('python3', [
    '-c',
    `import sys
from PIL import Image
Image.open(sys.argv[1]).save(sys.argv[2], quality=90, alpha_quality=92, method=6, exact=True)`,
    join(cache, `${name}.png`),
    `public/textures/${name}.webp`,
  ]);
