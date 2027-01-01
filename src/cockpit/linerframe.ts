// A320 exterior and flight-deck shell, built to published dimensions (length 37.57 m, span 35.8 m with sharklets,
// fuselage 3.95 x 4.14 m, wing 122.6 m2). Stations are metres aft of the nose; y = 0 is the fuselage centre line.
// Cockpit windows, cabin windows, doors and livery are signed-distance shapes in the shader, so skin, lining and glass
// share the same openings.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { A320_CG } from '../sim/a320';
import { airfoil, glowSprite, hinged, mirrorX } from './airframe';
import { glassMaterial } from './glass';
import { at, plate, skin } from './jetframe';
import { polish, ripple } from '../world/probe';
import { worn } from '../world/surface';
import { DECK } from './layout';

/** [station, half width, y of greatest width, top, bottom] */
const BODY: [number, number, number, number, number][] = [
  [0, 0.02, -0.55, -0.53, -0.57],
  [0.1, 0.27, -0.54, -0.28, -0.8],
  [0.3, 0.49, -0.52, -0.08, -1.0],
  [0.8, 0.84, -0.44, 0.2, -1.29],
  [1.3, 1.08, -0.36, 0.42, -1.48],
  [1.62, 1.2, -0.31, 0.58, -1.57],
  [1.9, 1.29, -0.27, 0.85, -1.64],
  [2.2, 1.38, -0.23, 1.12, -1.71],
  [2.6, 1.49, -0.18, 1.35, -1.79],
  [3.2, 1.63, -0.12, 1.58, -1.88],
  [4.2, 1.81, -0.05, 1.85, -1.99],
  [5.5, 1.94, 0, 2.02, -2.06],
  [6.8, 1.975, 0, 2.07, -2.07],
  [23.5, 1.975, 0, 2.07, -2.07],
  [26, 1.93, 0.08, 2.06, -1.86],
  [29, 1.67, 0.36, 2.0, -1.2],
  [32, 1.22, 0.76, 1.86, -0.36],
  [35, 0.64, 1.16, 1.64, 0.6],
  [36.8, 0.26, 1.35, 1.52, 1.12],
  [37.4, 0.12, 1.36, 1.44, 1.24],
];
const V = (x: number, y: number, st: number) => new THREE.Vector3(x, y, st - A320_CG);

function ring(st: number, inset = 0, K = 26) {
  const [, w, yc, yt, yb] = at(BODY, st),
    r: THREE.Vector3[] = [];
  for (let i = 0; i <= K * 2; i++) {
    const a = (i / (K * 2)) * Math.PI * 2, // from the top, clockwise seen from behind
      c = Math.cos(a),
      s = Math.sin(a);
    r.push(V(s * Math.max(0.002, w - inset), yc + (c > 0 ? yt - yc - inset : yc - yb - inset) * c, st));
  }
  return r;
}
/** Inset that keeps cockpit parts just inside the lining. */
const INSIDE = 0.06;
/** Pull a point (aircraft frame) back inside the fuselage if it lies outside. */
export function insideHull(p: THREE.Vector3, inset = INSIDE) {
  const [, w, yc, yt, yb] = at(BODY, p.z + A320_CG),
    x = p.x / (w - inset),
    y = (p.y - yc) / ((p.y > yc ? yt - yc : yc - yb) - inset),
    k = Math.hypot(x, y);
  if (k > 1) p.set(p.x / k, yc + (p.y - yc) / k, p.z);
  return p;
}
/** Height of the ceiling at a point, aircraft frame. */
export function ceilingAt(x: number, z: number, inset = INSIDE) {
  const [, w, yc, yt] = at(BODY, z + A320_CG);
  return yc + (yt - yc - inset) * Math.sqrt(Math.max(0, 1 - (x / (w - inset)) ** 2));
}
/** Cross-section of the cockpit at a station, for the rear wall. */
export const hullSection = (z: number) => ring(z + A320_CG, 0.036);
const steps = (a: number, b: number, d: number) => {
  const n = Math.max(1, Math.round((b - a) / d));
  return Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
};

type P2 = [number, number];
/**
 * The flight-deck windows; skin, lining, glass and shader all use these. Front ones in half width and height, side ones in
 * station and height; `r`: corner radius, `far`: where the opening ends around the nose. The posts between them are slim.
 */
const WINDOWS: { front: boolean; c: P2[]; r: number; far: number }[] = [
  {
    front: true,
    c: [
      [0.046, 0.55],
      [0.965, 0.465],
      [0.745, 1.085],
      [0.046, 1.15],
    ],
    r: 0.03,
    far: 2.68,
  },
  {
    front: false,
    c: [
      [1.999, 0.45],
      [2.945, 0.45],
      [2.985, 1.1],
      [2.632, 1.115],
      // the forward edge follows the front window all the way up
      [2.237, 0.775],
    ],
    r: 0.035,
    far: 0.66,
  },
  {
    front: false,
    c: [
      [2.993, 0.465],
      [3.58, 0.63],
      [3.52, 1.01],
      [3.032, 1.1],
    ],
    r: 0.045,
    far: 0.9,
  },
];
const vec = ([x, y]: P2) => `vec2(${x.toFixed(4)}, ${y.toFixed(4)})`;

export const GLSL = /* glsl */ `
  varying vec3 vB;
  float edgeD(vec2 p, vec2 a, vec2 b) { vec2 d = normalize(b - a); return dot(p - a, vec2(d.y, -d.x)); }
  float boxD(vec2 p, vec2 c, vec2 h, float r) { vec2 q = abs(p - c) - h + r; return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r; }
  // where two limits meet the corner is rounded, as everywhere else
  float meet(float a, float b) { float h = max(0.05 - abs(a - b), 0.0); return max(a, b) + h * h / 0.2; }
  // the six flight-deck windows; negative = glass
  float cockpit(vec3 b) {
    float st = b.z + ${A320_CG.toFixed(1)}, ax = abs(b.x), d = 9.0;
    ${WINDOWS.map(
      (w) =>
        `{ vec2 p = vec2(${w.front ? 'ax' : 'st'}, b.y); float m = -9.0, q = 0.0, e;
        ${w.c.map((a, i) => `e = edgeD(p, ${vec(a)}, ${vec(w.c[(i + 1) % w.c.length])}) + ${w.r.toFixed(3)}; m = max(m, e); q += e > 0.0 ? e * e : 0.0;`).join('\n        ')}
        d = min(d, meet(min(m, 0.0) + sqrt(q) - ${w.r.toFixed(3)}, ${w.front ? `st - ${w.far.toFixed(2)}` : `${w.far.toFixed(2)} - ax`})); }`,
    ).join('\n    ')}
    return d;
  }
  float lineD(float d, float w) { float a = max(fwidth(d), 0.0008); return (1.0 - smoothstep(w, w + a, abs(d))) * min(1.0, w * 2.0 / a + 0.15); }
`;
const LIVERY = /* glsl */ `
  float w = cockpit(vB);
  if (w < 0.0) discard;
  float st = vB.z + ${A320_CG.toFixed(1)}, ax = abs(vB.x);
  vec3 white = vec3(0.80, 0.81, 0.82), navy = vec3(0.010, 0.030, 0.105), sky = vec3(0.02, 0.22, 0.52), grey = vec3(0.42, 0.44, 0.46);
  float aa = max(fwidth(vB.y), 0.002);
  // belly grey, tail sweeping up in the airline colours
  vec3 col = mix(grey, white, smoothstep(-1.28 - aa, -1.28 + aa, vB.y));
  float sweep = st - 25.2 - (vB.y + 2.0) * 1.35;
  float ab = max(fwidth(sweep), 0.004);
  col = mix(col, sky, smoothstep(-ab, ab, sweep));
  col = mix(col, navy, smoothstep(-ab, ab, sweep - 0.9));
  // cabin windows
  if (ax > 1.5 && st > 6.7 && st < 30.6) {
    float x = mod(st - 6.95, 0.533) - 0.2665;
    float d = boxD(vec2(x, vB.y), vec2(0.0, 0.46), vec2(0.115, 0.165), 0.1);
    float af = max(fwidth(vB.y), 0.0015);
    col = mix(vec3(0.62), col, smoothstep(0.018 - af, 0.018 + af, d));
    col = mix(vec3(0.018, 0.022, 0.03), col, smoothstep(-af, af, d));
  }
  // doors
  float seam = 0.0;
  if (ax > 1.2) {
    seam = max(seam, lineD(boxD(vec2(st, vB.y), vec2(5.55, 0.12), vec2(0.42, 0.94), 0.14), 0.008));
    seam = max(seam, lineD(boxD(vec2(st, vB.y), vec2(29.6, 0.12), vec2(0.40, 0.92), 0.14), 0.008));
    seam = max(seam, lineD(boxD(vec2(st, vB.y), vec2(16.2, 0.46), vec2(0.26, 0.5), 0.1), 0.006));
    seam = max(seam, lineD(boxD(vec2(st, vB.y), vec2(17.1, 0.46), vec2(0.26, 0.5), 0.1), 0.006));
    if (vB.x > 0.0) seam = max(seam, lineD(boxD(vec2(st, vB.y), vec2(9.0, -1.02), vec2(0.9, 0.6), 0.1), 0.006));
  }
  // skin joints
  for (int i = 0; i < 6; i++) seam = max(seam, lineD(st - (4.3 + float(i) * 5.33), 0.003) * 0.6);
  seam = max(seam, lineD(st - 0.95 , 0.003));
  col *= 1.0 - 0.5 * seam;
  col = mix(vec3(0.012), col, smoothstep(0.014, 0.019, w)); // window seals
  diffuseColor.rgb = col;
`;
const WALL_TONE = /* glsl */ `
  float axW = abs(vB.x), stW = vB.z + ${A320_CG.toFixed(1)};
  vec3 tone = mix(vec3(0.082, 0.1, 0.12), vec3(0.168, 0.192, 0.216), smoothstep(0.1, 0.75, vB.y));
  // ceiling panels begin above a dark trim band over the windows; the centre post has a dark cover
  float edge = max(fwidth(vB.y), 0.0006), band = smoothstep(1.178 - edge, 1.178 + edge, vB.y);
  float roof = smoothstep(1.262 - edge, 1.262 + edge, vB.y);
  tone = mix(tone, vec3(0.05, 0.057, 0.064), band * (1.0 - roof));
  tone = mix(tone, vec3(0.15, 0.166, 0.18), roof);
  tone = mix(tone, vec3(0.05, 0.057, 0.064), (1.0 - smoothstep(0.043, 0.047, axW)) * step(stW, 2.6));
  diffuseColor.rgb = tone;
`;
const LINER =
  /* glsl */ `
  if (cockpit(vB) < -0.0005) discard;
` + WALL_TONE;

function shell(m: THREE.MeshStandardMaterial, key: string, body: string) {
  m.customProgramCacheKey = () => 'liner-' + key;
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vB;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvB = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\n' + GLSL)
      .replace('#include <clearcoat_normal_fragment_begin>', ripple('vB'))
      .replace('#include <lights_physical_fragment>', polish)
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + body);
  };
  return m;
}

// ---------- the moulded wall around the windows ----------
const meet = (a: number, b: number) => Math.max(a, b) + Math.max(0.05 - Math.abs(a - b), 0) ** 2 / 0.2;
/** Distance to one window along the wall, m; negative inside the opening. */
function distance({ front, c, r, far }: (typeof WINDOWS)[0], x: number, y: number, st: number) {
  const px = front ? Math.abs(x) : st;
  let m = -9,
    q = 0;
  c.forEach((a, i) => {
    const b = c[(i + 1) % c.length],
      l = Math.hypot(b[0] - a[0], b[1] - a[1]),
      e = ((px - a[0]) * (b[1] - a[1]) - (y - a[1]) * (b[0] - a[0])) / l + r;
    m = Math.max(m, e);
    q += Math.max(e, 0) ** 2;
  });
  return meet(Math.min(m, 0) + Math.sqrt(q) - r, front ? st - far : far - Math.abs(x));
}
const toWindow = (x: number, y: number, st: number) => Math.min(...WINDOWS.map((w) => distance(w, x, y, st)));
const WALL = 0.034,
  /** the wall is this much thicker around the windows, and how far it takes to get there */
  SWELL = 0.008;
const thickness = (d: number) => WALL + SWELL * (1 - THREE.MathUtils.smoothstep(d, 0.025, 0.09));

/** Inner wall of the flight deck in one piece. Between two windows it is thick all the way across: that is the post. */
function innerWall() {
  const rows = steps(1.2, 4.1, 0.032),
    // fine above the window sills, coarse below
    turns: number[] = [];
  for (let a = 0; a < Math.PI * 2 - 1e-6;) {
    turns.push(a);
    const low = a > 1.55 && a < Math.PI * 2 - 1.55;
    a += low ? 0.13 : 0.016;
  }
  turns.push(Math.PI * 2);
  const at3 = (st: number, a: number) => {
    const [, w, yc, yt, yb] = at(BODY, st),
      c = Math.cos(a),
      s = Math.sin(a),
      put = (inset: number) =>
        V(s * Math.max(0.002, w - inset), yc + (c > 0 ? yt - yc - inset : yc - yb - inset) * c, st),
      p = put(WALL);
    return put(thickness(toWindow(p.x, p.y, st)));
  };
  const P: number[] = [],
    N: number[] = [],
    I: number[] = [],
    n = turns.length,
    e = 0.006;
  rows.forEach((st, j) =>
    turns.forEach((a, i) => {
      const p = at3(st, a),
        u = at3(st, a + e).sub(at3(st, a - e)),
        v = at3(st + e, a).sub(at3(st - e, a)),
        q = u.cross(v).normalize();
      // into the cabin
      if (q.x * p.x + q.y * (p.y - 0.2) > 0) q.negate();
      P.push(p.x, p.y, p.z);
      N.push(q.x, q.y, q.z);
      if (i < n - 1 && j < rows.length - 1) {
        const k = j * n + i;
        I.push(k, k + 1, k + n, k + 1, k + n + 1, k + n);
      }
    }),
  );
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setIndex(I);
  return g;
}

/** A point `inset` inside the skin at a station and height, right-hand side, aircraft frame. */
export const hullAt = (st: number, y: number, inset: number) => V(half(st, y, inset), y, st);
/** The same for the nose, from half width and height. */
export const noseAt = (x: number, y: number, inset: number) => V(x, y, station(x, y, inset));
/** Half width of the body at a height, and the station where it has a given half width. */
function half(st: number, y: number, inset: number) {
  const [, w, yc, yt] = at(BODY, st),
    k = (y - yc) / Math.max(0.01, yt - yc - inset);
  return Math.abs(k) >= 1 ? 0 : (w - inset) * Math.sqrt(1 - k * k);
}
function station(x: number, y: number, inset: number) {
  let lo = 1.0,
    hi = 3.4;
  for (let i = 0; i < 26; i++) {
    const m = (lo + hi) / 2;
    if (half(m, y, inset) < x) lo = m;
    else hi = m;
  }
  return hi;
}
/** Outline of an opening as it really is, and the direction away from it, found by feeling for the edge all around. */
function outline(w: (typeof WINDOWS)[0]) {
  const d = ([u, y]: P2) =>
      w.front ? (u < 0.01 ? 1 : distance(w, u, y, station(u, y, WALL))) : distance(w, half(u, y, WALL), y, u),
    mid: P2 = [0, 1].map((k) => w.c.reduce((a, p) => a + p[k] / w.c.length, 0)) as P2,
    raw: P2[] = [];
  for (let i = 0; i < 720; i++) {
    const a = (i / 720) * Math.PI * 2;
    let lo = 0,
      hi = 0.9;
    for (let k = 0; k < 22; k++) {
      const m = (lo + hi) / 2;
      if (d([mid[0] + Math.cos(a) * m, mid[1] + Math.sin(a) * m]) < 0) lo = m;
      else hi = m;
    }
    raw.push([mid[0] + Math.cos(a) * lo, mid[1] + Math.sin(a) * lo]);
  }
  // even steps along the edge
  const out: { p: P2; n: P2 }[] = [];
  let walked = 1;
  raw.forEach((p, i) => {
    const q = raw[(i + 1) % raw.length],
      b = raw[(i + raw.length - 1) % raw.length];
    walked += Math.hypot(p[0] - b[0], p[1] - b[1]);
    if (walked < 0.014) return;
    walked = 0;
    const l = Math.hypot(q[0] - b[0], q[1] - b[1]);
    out.push({ p, n: [(q[1] - b[1]) / l, -(q[0] - b[0]) / l] });
  });
  return out;
}
/**
 * The returns of the openings: from the face of the wall in a soft curve back to the glass, and the rubber seal there.
 * Starts under the wall's own surface, so there is no edge between the two.
 */
function returns(): { wall: THREE.BufferGeometry; seal: THREE.BufferGeometry } {
  const place = (front: boolean, s: number, [u, y]: P2, inset: number) =>
      front ? V(s * u, y, station(u, y, inset)) : V(s * half(u, y, inset), y, u),
    top = WALL + SWELL,
    // away from the opening, depth below the skin
    wall: P2[] = [
      [0.01, top - 0.005],
      [0.006, top - 0.0012],
      [0.003, top - 0.002],
      [-0.0005, top - 0.006],
      [-0.002, top - 0.014],
      [-0.003, 0.01],
    ],
    // begins inside the wall: two faces in one place would flicker
    seal: P2[] = [
      [0.006, 0.0115],
      [-0.003, 0.0115],
      [-0.0052, 0.009],
      [-0.0055, 0.002],
    ];
  const sweep = (profile: P2[]) => {
    const P: number[] = [],
      I: number[] = [];
    for (const s of [-1, 1])
      for (const w of WINDOWS) {
        const o = outline(w),
          at0 = P.length / 3,
          m = profile.length;
        o.forEach(({ p, n }, i) => {
          for (const [away, deep] of profile)
            P.push(...place(w.front, s, [p[0] + n[0] * away, p[1] + n[1] * away], deep).toArray());
          const next = (i + 1) % o.length;
          for (let k = 0; k < m - 1; k++) {
            const a = at0 + i * m + k,
              b = at0 + next * m + k;
            I.push(a, b, a + 1, b, b + 1, a + 1);
          }
        });
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setIndex(I);
    g.computeVertexNormals();
    return g;
  };
  return { wall: sweep(wall), seal: sweep(seal) };
}

export interface LinerParts {
  ail: THREE.Object3D[]; // left, right
  flaps: THREE.Object3D[]; // left inner, left outer, right inner, right outer
  slats: THREE.Object3D[];
  spoilers: THREE.Object3D[];
  elev: THREE.Object3D[];
  rudder: THREE.Object3D;
  fans: THREE.Object3D[];
  sleeves: THREE.Object3D[];
  gear: THREE.Object3D[];
  doors: THREE.Object3D[];
  strobes: THREE.Sprite[];
  beacons: THREE.Sprite[];
  navs: THREE.Mesh[];
  landing: THREE.SpotLight[];
  taxi: THREE.SpotLight;
  liner: THREE.Mesh;
  /** returns of the windows and their seals: belong to the inside, like the lining */
  trims: THREE.Mesh[];
}

/** Streaks and uneven gloss of an aircraft in service. */
const USED = { dirt: 0.3, top: 0.05, high: '9.0', size: 2 };
export function buildLinerframe() {
  const ext = new THREE.Group(),
    glass = new THREE.Group(),
    parts = {} as LinerParts;
  const gloss = { roughness: 0.32, clearcoat: 0.8, clearcoatRoughness: 0.08, envMapIntensity: 0.75 };
  const paint = worn(shell(new THREE.MeshPhysicalMaterial({ color: 0xffffff, ...gloss }), 'skin', LIVERY), USED);
  const wingM = worn(
    new THREE.MeshPhysicalMaterial({
      color: 0x8f9499,
      roughness: 0.42,
      clearcoat: 0.4,
      envMapIntensity: 0.8,
      side: THREE.DoubleSide,
    }),
    USED,
  );
  const white = worn(new THREE.MeshPhysicalMaterial({ color: 0xd4d6d8, ...gloss, side: THREE.DoubleSide }), USED);
  const navy = worn(new THREE.MeshPhysicalMaterial({ color: 0x0a1c44, ...gloss, side: THREE.DoubleSide }), USED);
  const metal = new THREE.MeshStandardMaterial({
    color: 0xcfd2d5,
    metalness: 0.95,
    roughness: 0.22,
    envMapIntensity: 0.9,
    side: THREE.DoubleSide,
  });
  const hot = new THREE.MeshStandardMaterial({
    color: 0x6b645c,
    metalness: 0.8,
    roughness: 0.45,
    side: THREE.DoubleSide,
  });
  const dark = new THREE.MeshStandardMaterial({
    color: 0x0b0c0d,
    roughness: 0.85,
    envMapIntensity: 0.3,
    side: THREE.DoubleSide,
  });
  const tyre = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.92, envMapIntensity: 0.4 });
  const add = (g: THREE.BufferGeometry, m: THREE.Material, p: THREE.Object3D = ext) => {
    const o = new THREE.Mesh(g, m);
    p.add(o);
    return o;
  };

  // ---------- fuselage ----------
  const sts = [
    ...steps(0, 0.3, 0.05),
    ...steps(0.4, 4.2, 0.1),
    ...steps(4.5, 7, 0.4),
    12,
    18,
    23.5,
    ...steps(24.2, 37.4, 0.8),
  ];
  add(
    skin(
      sts.map((s) => ring(s)),
      [],
      true,
    ),
    paint,
  ).name = 'skin';
  add(new THREE.SphereGeometry(0.115, 14, 10), dark).position.copy(V(0, 1.34, 37.36)); // APU exhaust
  // wing-body fairing
  {
    const g = new THREE.SphereGeometry(1, 36, 20).scale(1.95, 0.62, 4.6);
    add(g, new THREE.MeshPhysicalMaterial({ color: 0x9a9ea2, ...gloss })).position.copy(V(0, -1.72, 16.6));
  }
  {
    const look = { roughness: 0.42, envMapIntensity: 1.15 },
      r = returns();
    parts.liner = add(
      innerWall(),
      shell(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, ...look }), 'lining', LINER),
    );
    // part of the wall: same colour, same light, no edge
    parts.trims = [
      add(r.wall, shell(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, ...look }), 'returns', WALL_TONE)),
      add(r.seal, new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, color: 0x0b0d0f, roughness: 0.75 })),
    ];
  }
  {
    const gm = glassMaterial({
      centre: DECK,
      radius: 1.3,
      shape: [GLSL.replace('varying vec3 vB;', ''), 'if (cockpit(vB) > 0.006) discard;'],
    });
    add(
      skin(
        [...steps(1.4, 3.7, 0.1)].map((s) => ring(s, 0.02)),
        [],
        true,
      ),
      gm,
      glass,
    ).renderOrder = 8;
  }

  // ---------- wings ----------
  const DIH = Math.tan((5.1 * Math.PI) / 180);
  const wst = (x: number) => ({
    x,
    y: -1.22 + (x - 1.9) * DIH + Math.pow(Math.max(0, x - 6) / 11, 2) * 0.35, // the tip bends up in flight
    le: 12.15 + 0.521 * x - A320_CG,
    c: x < 6.4 ? 19.27 - (12.15 + 0.521 * x) : 3.79 - ((x - 6.4) / 10.65) * 2.25,
  });
  const TH = 0.115;
  parts.ail = [];
  parts.flaps = [];
  parts.slats = [];
  parts.spoilers = [];
  const fixed: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    const flip = (g: THREE.BufferGeometry) => (s < 0 ? mirrorX(g) : g),
      part = (x0: number, x1: number, f0: number, f1: number, t = TH) =>
        flip(airfoil(wst(x0), wst(x1), f0, f1, t, 0.015));
    fixed.push(
      part(1.5, 6.4, 0.1, 0.76),
      part(6.4, 13.2, 0.13, 0.74),
      part(13.2, 16.95, 0.13, 0.74),
      part(16.2, 16.95, 0.74, 1),
    );
    const hp = (x: number, f: number) => {
      const q = wst(x);
      return new THREE.Vector3(s * x, q.y - 0.01 * q.c, q.le + f * q.c);
    };
    for (const [a, b, f] of [
      [2.1, 6.3, 0.765],
      [6.5, 13.1, 0.745],
    ]) {
      const h = hinged(part(a, b, f, 1), wingM, hp(a, f), hp(b, f));
      ext.add(h.outer);
      parts.flaps.push(h.inner);
    }
    const al = hinged(part(13.3, 16.1, 0.745, 1), wingM, hp(13.3, 0.745), hp(16.1, 0.745));
    ext.add(al.outer);
    parts.ail.push(al.inner);
    for (const [a, b, f] of [
      [2.3, 5.0, 0.1],
      [6.6, 16.9, 0.13],
    ]) {
      const h = hinged(part(a, b, 0, f), metal, hp(a, f), hp(b, f));
      ext.add(h.outer);
      parts.slats.push(h.inner);
    }
    // spoiler panels on the upper surface
    for (const [a, b] of [
      [3.6, 5.9],
      [6.9, 8.6],
      [8.7, 10.4],
      [10.5, 12.2],
    ]) {
      const up = (x: number, f: number) => {
        const q = wst(x);
        return new THREE.Vector3(s * x, q.y + 0.052 * q.c * (f < 0.65 ? 1 : 0.62) + 0.012, q.le + f * q.c);
      };
      const c = [up(a, 0.6), up(b, 0.6), up(b, 0.735), up(a, 0.735)],
        g = new THREE.BufferGeometry();
      g.setAttribute(
        'position',
        new THREE.Float32BufferAttribute(
          (s > 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]).flatMap((i) => c[i].toArray()),
          3,
        ),
      );
      g.computeVertexNormals();
      const h = hinged(g, wingM, c[0], c[1]);
      ext.add(h.outer);
      parts.spoilers.push(h.inner);
    }
    // sharklet
    const t = wst(16.95),
      base = new THREE.Vector3(16.95, t.y, t.le);
    const lift = (u: number, v: number, w: number) => {
      const k = Math.min(1, v / 0.9),
        ang = k * 1.32;
      return new THREE.Vector3(
        s * (base.x + (v < 0.9 ? Math.sin(ang) * 0.62 : 0.6 + (v - 0.9) * 0.2) + w),
        base.y + (v < 0.9 ? (1 - Math.cos(ang)) * 0.7 : 0.53 + (v - 0.9)),
        base.z + u,
      );
    };
    const O: [number, number][] = [
      [0.05, 0],
      [0.45, 0.45],
      [0.8, 0.9],
      [2.05, 2.75],
      [2.55, 2.75],
      [1.95, 0.9],
      [1.62, 0.45],
      [1.54, 0],
    ];
    add(plate(O, 0.07, 0.25, lift), navy);
    // flap track fairings
    for (const x of [4.6, 8.1, 11.2]) {
      const q = wst(x),
        g = add(new THREE.SphereGeometry(1, 12, 10).scale(0.13, 0.17, q.c * 0.3), wingM);
      g.position.set(s * x, q.y - 0.06 * q.c - 0.08, q.le + q.c * 0.8);
      g.rotation.x = 0.06;
    }

    // ---------- engine ----------
    const cx = s * 5.75,
      cy = -1.93;
    const lathe = (pts: [number, number][], m: THREE.Material, n = 40) => {
      const g = new THREE.LatheGeometry(
        pts.map(([st, rr]) => new THREE.Vector2(rr, st)),
        n,
      ).rotateX(Math.PI / 2);
      // LatheGeometry turns about y; after the rotation +y points aft
      const o = add(g, m);
      o.position.copy(V(cx, cy, 11.7));
      return o;
    };
    lathe(
      [
        [0.42, 0.83],
        [0.12, 0.9],
        [0.0, 0.965],
        [0.05, 1.04],
        [0.22, 1.09],
      ],
      metal,
    );
    lathe(
      [
        [0.22, 1.09],
        [0.9, 1.15],
        [1.7, 1.14],
      ],
      white,
    );
    const sleeve = lathe(
      [
        [1.7, 1.14],
        [2.5, 1.05],
        [3.15, 0.9],
        [3.13, 0.87],
        [2.0, 0.9],
      ],
      white,
    );
    sleeve.userData.dyn = true;
    parts.sleeves = [...(parts.sleeves ?? []), sleeve];
    lathe(
      [
        [0.42, 0.83],
        [1.0, 0.85],
        [3.1, 0.86],
      ],
      dark,
    );
    lathe(
      [
        [2.2, 0.62],
        [3.2, 0.6],
        [4.1, 0.42],
        [4.08, 0.39],
        [3.3, 0.4],
      ],
      hot,
    );
    lathe(
      [
        [3.3, 0.3],
        [4.0, 0.25],
        [4.75, 0.02],
      ],
      hot,
      24,
    );
    const fan = new THREE.Group();
    fan.position.copy(V(cx, cy, 12.2));
    ext.add(fan);
    parts.fans = [...(parts.fans ?? []), fan];
    {
      const P: number[] = [];
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2,
          q = (r: number, da: number, z: number) => [Math.cos(a + da) * r, Math.sin(a + da) * r, z];
        const A = q(0.24, -0.12, 0.1),
          B = q(0.24, 0.12, -0.06),
          C = q(0.82, 0.17, 0.02),
          E = q(0.82, 0.02, 0.16);
        P.push(...A, ...B, ...C, ...A, ...C, ...E);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      g.computeVertexNormals();
      add(
        g,
        new THREE.MeshStandardMaterial({ color: 0x55595d, metalness: 0.8, roughness: 0.35, side: THREE.DoubleSide }),
        fan,
      );
      const cone = add(new THREE.ConeGeometry(0.25, 0.42, 24).rotateX(-Math.PI / 2), dark, fan);
      cone.position.z = -0.2;
      const swirl = add(new THREE.TorusGeometry(0.11, 0.013, 6, 24, 4), white, fan);
      swirl.position.z = -0.24;
    }
    // pylon
    const w0 = wst(5.75);
    add(
      plate(
        [
          [12.3 - A320_CG, cy + 1.08],
          [w0.le + 0.6, w0.y + 0.12],
          [w0.le + 2.6, w0.y - 0.1],
          [16.6 - A320_CG, w0.y - 0.25],
          [15.2 - A320_CG, cy + 0.45],
        ],
        0.3,
        0.2,
        (u, vv, w) => new THREE.Vector3(cx + w, vv, u),
      ),
      white,
    );
  }
  add(mergeGeometries(fixed), wingM);

  // ---------- tail ----------
  parts.elev = [];
  for (const s of [-1, 1]) {
    const h = (x: number) => ({ x, y: 0.95 + (x - 0.6) * 0.105, le: 31.9 + x * 0.6 - A320_CG, c: 4.05 - x * 0.43 }),
      flip = (g: THREE.BufferGeometry) => (s < 0 ? mirrorX(g) : g);
    add(flip(airfoil(h(0.3), h(6.2), 0, 0.7, 0.09, 0)), white);
    const p = (x: number) => new THREE.Vector3(s * x, h(x).y, h(x).le + 0.705 * h(x).c);
    const e = hinged(flip(airfoil(h(1.0), h(6.1), 0.71, 1, 0.09, 0)), white, p(1.0), p(6.1));
    ext.add(e.outer);
    parts.elev.push(e.inner);
  }
  {
    const f = (y: number) => ({ x: 0, y, le: 28.4 + (y - 1.9) * 0.84 - A320_CG, c: 5.9 - (y - 1.9) * 0.655 });
    add(airfoil(f(1.7), f(8.05), 0, 0.7, 0.1, 0, true), navy);
    const p = (y: number) => new THREE.Vector3(0, y, f(y).le + 0.705 * f(y).c);
    const rud = hinged(airfoil(f(2.1), f(7.95), 0.71, 1, 0.1, 0, true), navy, p(2.1), p(7.95));
    ext.add(rud.outer);
    parts.rudder = rud.inner;
    // dorsal fillet
    add(
      airfoil(
        { x: 0, y: 1.7, le: 26.4 - A320_CG, c: 4 },
        { x: 0, y: 2.75, le: 29.1 - A320_CG, c: 1.2 },
        0,
        0.9,
        0.05,
        0,
        true,
      ),
      navy,
    );
  }
  // titles and tail badge
  titles(add);

  // ---------- landing gear ----------
  parts.gear = [];
  parts.doors = [];
  const wheel = (r: number, w: number, p: THREE.Object3D, x: number, y: number) => {
    add(new THREE.CylinderGeometry(r, r, w, 30).rotateZ(Math.PI / 2), tyre, p).position.set(x, y, 0);
    add(new THREE.CylinderGeometry(r * 0.52, r * 0.52, w * 1.05, 20).rotateZ(Math.PI / 2), wingM, p).position.set(
      x,
      y,
      0,
    );
  };
  const leg = (p: THREE.Vector3, len: number, r: number, w: number, dx: number, fold: number, axis: 'x' | 'z') => {
    const g = new THREE.Group();
    g.position.copy(p);
    g.userData = { dyn: true, fold, axis };
    ext.add(g);
    add(new THREE.CylinderGeometry(0.11, 0.085, len, 16), metal, g).position.y = -len / 2;
    add(new THREE.CylinderGeometry(0.055, 0.055, dx * 2.4, 12).rotateZ(Math.PI / 2), metal, g).position.y = -len;
    const b = add(new THREE.CylinderGeometry(0.045, 0.045, len * 0.85, 8), metal, g);
    b.position.set(0, -len * 0.38, axis === 'x' ? -0.4 : 0.35);
    b.rotation.x = axis === 'x' ? 0.55 : -0.45;
    for (const q of [-1, 1]) wheel(r, w, g, q * dx, -len);
    parts.gear.push(g);
  };
  leg(V(0, -1.6, 5.07), 1.63, 0.38, 0.22, 0.25, 1.7, 'x');
  for (const s of [-1, 1]) {
    leg(V(s * 3.795, -1.3, 17.71), 1.74, 0.585, 0.42, 0.46, s * -1.45, 'z');
    const d = add(new THREE.BoxGeometry(0.03, 1.15, 0.9), wingM);
    d.position.copy(V(s * 4.15, -2.0, 17.6));
    d.userData.dyn = true;
    const n = add(new THREE.BoxGeometry(0.025, 0.55, 1.5), white);
    n.position.copy(V(s * 0.42, -2.2, 5.0));
    n.userData.dyn = true;
    parts.doors.push(d, n);
  }

  // ---------- lights ----------
  parts.strobes = [
    [-17.75, 1.0, 22.2],
    [17.75, 1.0, 22.2],
    [0, 1.4, 37.5],
  ].map(([x, y, z]) => {
    const g = glowSprite(0xffffff, 1.6);
    g.position.copy(V(x, y, z));
    ext.add(g);
    return g;
  });
  parts.beacons = [2.2, -2.35].map((y) => {
    const g = glowSprite(0xff2010, 1.1);
    g.position.copy(V(0, y, 15));
    ext.add(g);
    return g;
  });
  parts.navs = [
    [-17.3, 0xff1010],
    [17.3, 0x10ff40],
  ].map(([x, c]) => {
    const m = add(new THREE.SphereGeometry(0.06, 10, 8), new THREE.MeshBasicMaterial({ color: c }));
    m.position.copy(V(x, wst(16.95).y + 0.12, 21.0));
    m.userData.dyn = true;
    return m;
  });
  const spot = (x: number, y: number, st: number, a: number, tx: number, tz: number) => {
    const l = new THREE.SpotLight(0xfff4dd, 0, 1100, a, 0.6, 1);
    l.position.copy(V(x, y, st));
    l.target.position.copy(V(tx, -9, tz));
    ext.add(l, l.target);
    return l;
  };
  // one lamp stands for the pair: every extra spot light costs time in all materials
  parts.landing = [spot(0, -2.15, 4.2, 0.27, 0, -95)];
  parts.taxi = parts.landing[0];

  for (const o of [
    ...parts.ail,
    ...parts.flaps,
    ...parts.slats,
    ...parts.spoilers,
    ...parts.elev,
    parts.rudder,
    ...parts.fans,
  ])
    o.userData.dyn = true;
  return { ext, glass, parts };
}

/** Invented airline: titles on both sides and a badge on the fin. */
function titles(add: (g: THREE.BufferGeometry, m: THREE.Material) => THREE.Mesh) {
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#0c2450';
  g.font = 'italic 700 250px "Avenir Next", "Helvetica Neue", Arial, sans-serif';
  g.textBaseline = 'middle';
  g.fillText('SkyForge', 20, 150);
  g.font = '600 74px "Helvetica Neue", Arial, sans-serif';
  g.fillText('N320SF', 24, 400);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  const m = new THREE.MeshStandardMaterial({
    map: t,
    transparent: true,
    roughness: 0.4,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
  });
  const strip = (
    s: number,
    st0: number,
    st1: number,
    y0: number,
    y1: number,
    u0: number,
    u1: number,
    v0: number,
    v1: number,
  ) => {
    const P: number[] = [],
      U: number[] = [],
      I: number[] = [],
      N = 10;
    for (let j = 0; j <= N; j++) {
      const y = y0 + ((y1 - y0) * j) / N,
        x = 1.975 * Math.sqrt(1 - (y / 2.07) ** 2) + 0.006;
      for (const k of [0, 1]) {
        P.push(s * x, y, (k ? st1 : st0) - A320_CG);
        // read from nose to tail on the left, tail to nose on the right
        U.push(s < 0 ? (k ? u1 : u0) : k ? u0 : u1, v0 + ((v1 - v0) * j) / N);
      }
      if (j) {
        const a = (j - 1) * 2;
        if (s < 0) I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        else I.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }
    const q = new THREE.BufferGeometry();
    q.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    q.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    q.setIndex(I);
    q.computeVertexNormals();
    add(q, m);
  };
  for (const s of [-1, 1]) {
    strip(s, 7.2, 12.6, 0.78, 1.72, 0, 0.62, 0.45, 0.98);
    strip(s, 25.0, 27.0, -0.75, -0.35, 0, 0.2, 0.12, 0.32);
  }
}
