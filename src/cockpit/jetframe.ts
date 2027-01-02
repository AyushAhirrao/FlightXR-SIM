// F-22A exterior, built to published dimensions (length 18.92 m, span 13.56 m, wing 78 m2, 42 degree leading edge,
// 28 degree fin cant). Shapes and proportions were checked against photographs. Stations are metres aft of the nose.
import * as THREE from 'three';
import { worn } from '../world/surface';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { F22_CG } from '../sim/f22';
import { airfoil, glowSprite, hinged, mirrorX } from './airframe';
import { glassMaterial } from './glass';
import { JET_EYE } from './layout';

/** [station, half width, chine y, top y, bottom y, roundness above, roundness below] */
type Station = [number, number, number, number, number, number, number];
const FORE: Station[] = [
  [0.0, 0.012, -0.1, -0.09, -0.11, 2, 2],
  [0.25, 0.13, -0.095, 0.0, -0.2, 1.9, 1.7],
  [0.8, 0.33, -0.08, 0.16, -0.36, 1.9, 1.6],
  [1.6, 0.56, -0.06, 0.34, -0.55, 1.95, 1.6],
  [2.5, 0.75, -0.04, 0.52, -0.7, 2, 1.65],
  [3.2, 0.87, -0.02, 0.62, -0.79, 2.1, 1.7],
  [4.4, 1.0, 0.0, 0.7, -0.88, 2.2, 1.8],
  [5.6, 1.08, 0.03, 0.76, -0.92, 2.2, 2.0],
  [6.8, 1.1, 0.05, 0.86, -0.94, 2.1, 2.4],
  [8.5, 1.1, 0.05, 0.84, -0.95, 2.1, 3],
  [11.0, 1.05, 0.05, 0.74, -0.93, 2.1, 3],
  [13.5, 0.9, 0.04, 0.6, -0.86, 2.1, 3],
  [15.6, 0.5, 0.02, 0.38, -0.55, 2.2, 3],
  [17.0, 0.2, 0.0, 0.14, -0.2, 2.2, 2.4],
  [17.5, 0.08, 0.0, 0.05, -0.06, 2, 2],
];
/** Intake trunks and engine bays: [station, half width, chine y, top y, bottom y, bottom half width] */
const TRUNK: [number, number, number, number, number, number][] = [
  [5.0, 1.74, 0.1, 0.3, -0.92, 1.42],
  [6.4, 1.82, 0.08, 0.42, -0.96, 1.46],
  [8.6, 1.98, 0.04, 0.56, -0.97, 1.5],
  [11.0, 2.05, 0.02, 0.58, -0.95, 1.5],
  [13.4, 2.0, 0.02, 0.56, -0.86, 1.45],
  [15.0, 1.62, 0.02, 0.5, -0.66, 1.32],
  [15.9, 1.36, 0.02, 0.42, -0.46, 1.26],
];

export function at<S extends number[]>(table: S[], st: number): S {
  let i = 0;
  while (i < table.length - 2 && st > table[i + 1][0]) i++;
  const a = table[i],
    b = table[i + 1],
    f = Math.min(1, Math.max(0, (st - a[0]) / (b[0] - a[0])));
  // Catmull-Rom through the neighbours keeps the long surfaces free of kinks
  const p = table[Math.max(0, i - 1)],
    n = table[Math.min(table.length - 1, i + 2)];
  return a.map((v, k) => {
    const h = b[0] - a[0],
      m0 = ((b[k] - p[k]) / Math.max(1e-6, b[0] - p[0])) * h,
      m1 = ((n[k] - v) / Math.max(1e-6, n[0] - a[0])) * h,
      f2 = f * f,
      f3 = f2 * f;
    return (2 * f3 - 3 * f2 + 1) * v + (f3 - 2 * f2 + f) * m0 + (-2 * f3 + 3 * f2) * b[k] + (f3 - f2) * m1;
  }) as S;
}
/** Height of the upper fuselage skin. */
export function deckY(st: number, x: number) {
  const [, w, yc, yt, , n] = at(FORE, st),
    k = Math.min(1, Math.abs(x) / w);
  return yc + (yt - yc) * Math.pow(1 - Math.pow(k, n), 1 / n);
}

/** Skin a list of equal-length rings. Rows listed in `sharp` keep a hard edge (chines). */
export function skin(rings: THREE.Vector3[][], sharp: number[] = [], close = false) {
  const n = rings[0].length,
    P: number[] = [],
    N: THREE.Vector3[] = [],
    I: number[] = [];
  // split the ring at sharp rows by duplicating them
  const cols: number[] = [];
  const spans: [number, number][] = [];
  let start = 0;
  for (const s of [...sharp, n - 1]) {
    spans.push([start, s]);
    start = s;
  }
  for (const [a, b] of spans) for (let i = a; i <= b; i++) cols.push(i);
  for (const r of rings)
    for (const c of cols) {
      P.push(r[c].x, r[c].y, r[c].z);
      N.push(new THREE.Vector3());
    }
  const w = cols.length;
  const e = new THREE.Vector3(),
    f = new THREE.Vector3(),
    v = (i: number) => new THREE.Vector3(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
  const tri = (a: number, b: number, c: number) => {
    I.push(a, b, c);
    e.copy(v(b)).sub(v(a));
    f.copy(v(c)).sub(v(a));
    e.cross(f);
    for (const i of [a, b, c]) N[i].add(e);
  };
  for (let j = 0; j < rings.length - 1; j++) {
    let o = 0;
    for (const [a, b] of spans) {
      for (let i = 0; i < b - a; i++) {
        const p = j * w + o + i;
        tri(p, p + w, p + 1);
        tri(p + 1, p + w, p + w + 1);
      }
      o += b - a + 1;
    }
  }
  if (close)
    // the first and last column are the same line: share their normals
    for (let j = 0; j < rings.length; j++) {
      const a = N[j * w],
        b = N[j * w + w - 1];
      a.add(b);
      b.copy(a);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute(
    'normal',
    new THREE.Float32BufferAttribute(
      N.flatMap((q) => q.normalize().toArray()),
      3,
    ),
  );
  g.setIndex(I);
  return g;
}

/** Thin faceted panel (tails): outline in (u, v), bevelled edge, thickness along w. */
export function plate(
  outline: [number, number][],
  t: number,
  bevel: number,
  to: (u: number, v: number, w: number) => THREE.Vector3,
) {
  const c = outline.reduce((s, p) => [s[0] + p[0] / outline.length, s[1] + p[1] / outline.length], [0, 0]);
  const inner = outline.map(([u, v]) => {
    const d = Math.hypot(c[0] - u, c[1] - v),
      k = Math.min(0.6, bevel / d);
    return [u + (c[0] - u) * k, v + (c[1] - v) * k] as [number, number];
  });
  const P: number[] = [];
  const tri = (...q: THREE.Vector3[]) => q.forEach((p) => P.push(p.x, p.y, p.z));
  const n = outline.length;
  for (const s of [1, -1])
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n,
        a = to(...outline[i], 0),
        b = to(...outline[j], 0),
        ia = to(...inner[i], (s * t) / 2),
        ib = to(...inner[j], (s * t) / 2),
        m = to(c[0], c[1], (s * t) / 2);
      if (s > 0) tri(a, b, ib, a, ib, ia, ia, ib, m);
      else tri(b, a, ib, ib, a, ia, ib, ia, m);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.computeVertexNormals();
  return g;
}

const NOISE = /* glsl */ `
  varying vec3 vB;
  float h3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float n3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }
  float seam(float d, float w) { float a = max(fwidth(d), 0.0008); return (1.0 - smoothstep(w, w + a, abs(d))) * min(1.0, w * 2.0 / a + 0.25); }
  float saw(float x, float n) { return abs(fract(x * n) - 0.5) / n; }
`;
/** Two-tone grey camouflage, saw-tooth panel joints and weathering. vB is the position in the aircraft frame. */
const PAINT = /* glsl */ `
  float st = vB.z + ${F22_CG.toFixed(2)};
  float big = n3(vec3(vB.x * 0.45 + 7.0, vB.y * 0.35, vB.z * 0.33)) * 0.7 + n3(vB * vec3(1.1, 0.8, 0.9) + 3.0) * 0.3;
  vec3 light = vec3(0.235, 0.25, 0.268), dark = vec3(0.115, 0.125, 0.14), pale = vec3(0.33, 0.345, 0.36);
  vec3 col = mix(light, dark, smoothstep(0.47, 0.56, big));
  // radome, ahead of a saw-tooth joint
  float rad = st - 1.75 - saw(atan(vB.y + 0.1, vB.x) * 0.9, 3.0) * 1.2;
  col = mix(mix(light, dark, 0.35), col, smoothstep(-0.02, 0.02, rad));
  float s = seam(rad, 0.004);
  // transverse joints
  float zz = saw(vB.x, 2.4);
  s = max(s, seam(st - 3.0 - zz, 0.003)); s = max(s, seam(st - 6.75 + zz, 0.003)); s = max(s, seam(st - 9.0 - zz * 1.4, 0.003));
  s = max(s, seam(st - 11.6 + zz, 0.003)); s = max(s, seam(st - 13.7 - zz * 1.2, 0.003)); s = max(s, seam(st - 15.2 + zz, 0.003));
  // weapon bay and gear doors underneath, access panels on top
  if (vB.y < -0.5) {
    s = max(s, seam(vB.x, 0.003) * step(7.0, st) * step(st, 11.4));
    s = max(s, seam(abs(vB.x) - 0.95 - saw(vB.z, 1.2) * 0.4, 0.003) * step(7.0, st) * step(st, 11.4));
  } else {
    s = max(s, seam(abs(vB.x) - 0.62 - saw(vB.z, 0.8) * 0.3, 0.0025) * step(7.4, st));
    s = max(s, seam(abs(vB.x) - 1.35, 0.0025) * step(9.0, st));
  }
  float grime = n3(vB * vec3(3.0, 6.0, 1.3)) * 0.6 + n3(vB * vec3(14.0, 14.0, 5.0)) * 0.4;
  col *= 0.86 + 0.28 * grime;
  col = mix(col, vec3(0.05), s * 0.75);
  col *= mix(1.0, 0.55, smoothstep(14.6, 16.4, st) * smoothstep(1.7, 1.2, abs(vB.x))); // heat around the nozzles
  diffuseColor.rgb = col;
`;
/** Radar-absorbent edge treatment: a pale border along leading and trailing edges is done with vertex position. */
const WING = PAINT.replace(
  'diffuseColor.rgb = col;',
  /* glsl */ `
  float ax = abs(vB.x), le = st - (6.5 + 0.9 * ax), te = (16.35 - 0.308 * ax) - st;
  if (ax > 2.1) {
    float edge = min(le, te);
    col = mix(pale * (0.9 + 0.2 * grime), col, smoothstep(0.2, 0.215, edge));
    col = mix(col, vec3(0.05), seam(le - 0.62, 0.003) * 0.7);
    col = mix(col, vec3(0.05), max(seam(ax - 3.4, 0.0025), seam(ax - 5.1, 0.0025)) * 0.5 * step(0.62, le));
  }
  diffuseColor.rgb = col;`,
);

function paint(m: THREE.MeshStandardMaterial, key: string, body: string) {
  m.customProgramCacheKey = () => 'jet-' + key;
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vB;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvB = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\n' + NOISE)
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + body);
  };
  return m;
}

/** Canopy outline: station limits and half width of the opening. */
const CAN = { a: 2.75, b: 6.35 };
export const canopyHalf = (st: number) => {
  const t = (st - CAN.a) / (CAN.b - CAN.a);
  return 0.545 * Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(t, 0.82))), 0.62);
};
const canopyTop = (st: number) => {
  const t = Math.min(1, Math.max(0, (st - CAN.a) / (CAN.b - CAN.a)));
  // steep windscreen, crown just behind the pilot's head, long fairing into the spine
  return 0.72 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.72)), 0.8);
};
/** Same outline for the shader that opens the fuselage under the canopy. */
const OPENING = /* glsl */ `
  { float ct = (vB.z + ${F22_CG.toFixed(2)} - ${CAN.a}) / ${(CAN.b - CAN.a).toFixed(2)};
    if (ct > 0.04 && ct < 0.9 && vB.y > 0.1 && abs(vB.x) < 0.545 * pow(max(0.0, sin(3.14159 * pow(ct, 0.82))), 0.62) - 0.03) discard; }
`;

/** Streaks and uneven gloss of an aircraft in service. */
const USED = { dirt: 0.3, top: 0.05, high: '9.0', size: 2 };
export function buildJetframe() {
  const ext = new THREE.Group(),
    glass = new THREE.Group();
  const base = { metalness: 0.25, roughness: 0.46, envMapIntensity: 0.75, clearcoat: 0.12, clearcoatRoughness: 0.4 };
  const body = worn(paint(new THREE.MeshPhysicalMaterial({ ...base }), 'body', PAINT), USED);
  const fore = worn(paint(new THREE.MeshPhysicalMaterial({ ...base }), 'fore', OPENING + PAINT), USED);
  const wingM = worn(paint(new THREE.MeshPhysicalMaterial({ ...base, side: THREE.DoubleSide }), 'wing', WING), USED);
  const tailM = worn(new THREE.MeshPhysicalMaterial({ ...base, color: 0x6a7076, side: THREE.DoubleSide }), USED);
  const finM = worn(new THREE.MeshPhysicalMaterial({ ...base, color: 0x71777d, side: THREE.DoubleSide }), USED);
  const pale = new THREE.MeshStandardMaterial({
    color: 0x8d9296,
    metalness: 0.3,
    roughness: 0.45,
    envMapIntensity: 0.8,
  });
  const dark = new THREE.MeshStandardMaterial({
    color: 0x08090a,
    roughness: 0.9,
    envMapIntensity: 0.3,
    side: THREE.DoubleSide,
  });
  const hot = new THREE.MeshStandardMaterial({
    color: 0x4a443e,
    metalness: 0.75,
    roughness: 0.5,
    envMapIntensity: 0.8,
    side: THREE.DoubleSide,
  });
  const metal = new THREE.MeshStandardMaterial({ color: 0xd5d7d8, metalness: 0.6, roughness: 0.38 });
  const tyre = new THREE.MeshStandardMaterial({ color: 0x131313, roughness: 0.92, envMapIntensity: 0.4 });
  const V = (x: number, y: number, st: number) => new THREE.Vector3(x, y, st - F22_CG);
  const add = (g: THREE.BufferGeometry, m: THREE.Material, p: THREE.Object3D = ext) => {
    const o = new THREE.Mesh(g, m);
    p.add(o);
    return o;
  };

  // ---------- fuselage ----------
  const steps = (a: number, b: number, d: number) =>
    Array.from({ length: Math.round((b - a) / d) + 1 }, (_, i) => a + ((b - a) * i) / Math.round((b - a) / d));
  {
    const K = 13; // points per quadrant
    const ring = (st: number) => {
      const [, w, yc, yt, yb, nu, nl] = at(FORE, st),
        r: THREE.Vector3[] = [];
      const quad = (sx: number, y1: number, n: number, down: boolean) => {
        for (let i = 0; i <= K; i++) {
          const t = ((down ? i : K - i) / K) * (Math.PI / 2); // 0 = centre line, 90 deg = chine
          const x = Math.pow(Math.sin(t), 2 / n) * w,
            y = yc + (y1 - yc) * Math.pow(Math.cos(t), 2 / n);
          if (r.length && i === 0) continue;
          r.push(V(sx * x, y, st));
        }
      };
      quad(1, yt, nu, true); // top centre -> right chine
      quad(1, yb, nl, false); // right chine -> bottom centre
      quad(-1, yb, nl, true);
      quad(-1, yt, nu, false);
      return r;
    };
    const sts = [...steps(0, 0.8, 0.1), ...steps(1, 7, 0.15), ...steps(7.3, 17.5, 0.3)];
    add(skin(sts.map(ring), [K, 3 * K], true), fore).name = 'skin';
  }

  // ---------- intake trunks and engine bays ----------
  for (const s of [-1, 1]) {
    const ring = (st: number) => {
      const [, w, yc, yt, yb, wb] = at(TRUNK, st),
        shear = Math.max(0, 1 - (st - 5) / 2.2),
        inner = 0.55 + 0.52 * shear,
        r: THREE.Vector3[] = [];
      const pts: [number, number][] = [[inner, yt + 0.06 * (1 - shear)]];
      for (let i = 1; i <= 6; i++) {
        const t = i / 6;
        pts.push([inner + (w - inner) * t, yc + (yt - yc) * Math.pow(1 - Math.pow(t, 2.4), 1 / 2.4)]);
      }
      pts.push([(w + wb) / 2, (yc + yb) / 2], [wb, yb], [(wb + inner) / 2, yb], [inner, yb]);
      // the lip is swept in plan and raked in side view
      for (const [x, y] of pts) r.push(V(s * x, y, st + shear * ((x - 1.07) * 1.15 + (yt - y) * 0.5)));
      return s > 0 ? r : r.reverse();
    };
    const sts = [...steps(5, 7.2, 0.2), ...steps(7.6, 15.9, 0.35)];
    const last = ring(5).length - 1,
      sharp = s > 0 ? [6, 8] : [last - 8, last - 6];
    add(skin(sts.map(ring), sharp), body);
    // duct: dark walls running back from a thin bright lip
    const front = ring(5),
      mid = front.reduce((m, p) => m.add(p), new THREE.Vector3()).divideScalar(front.length);
    const shrink = (k: number, dz: number) =>
      front.map((p) =>
        p
          .clone()
          .sub(mid)
          .multiplyScalar(k)
          .add(mid)
          .add(new THREE.Vector3(0, 0, dz)),
      );
    const loop = (r: THREE.Vector3[]) => [...r, r[0]];
    add(
      skin([loop(shrink(1, 0)), loop(shrink(0.955, 0.02))], []),
      new THREE.MeshStandardMaterial({ ...pale, color: 0x8d9296, side: THREE.DoubleSide, roughness: 0.45 }),
    );
    add(skin([loop(shrink(0.955, 0.02)), loop(shrink(0.86, 1.6)), loop(shrink(0.02, 2.4))], []), dark);
    // boom carrying the tailplane
    const boom = [
      [12.6, 0.12, 0.14],
      [14.2, 0.26, 0.2],
      [16.2, 0.24, 0.17],
      [17.7, 0.05, 0.03],
    ].map(([st, w, h]) =>
      [
        [0, h],
        [w, 0],
        [0, -h * 1.5],
        [-w, 0],
        [0, h],
      ].map(([x, y]) => V(s * 1.82 + x, y - 0.02, st)),
    );
    add(skin(boom, [1, 2, 3]), body);
  }

  // ---------- wings ----------
  const parts = {} as JetParts;
  const wst = (x: number, cut = 0) => ({
    x,
    y: 0.02 - (x - 1.9) * Math.tan((3.25 * Math.PI) / 180),
    le: 6.5 + 0.9 * x - F22_CG + cut,
    c: 9.85 - 1.208 * x - cut,
  });
  const T = 0.05;
  const fixed: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    const flip = (g: THREE.BufferGeometry) => (s < 0 ? mirrorX(g) : g),
      part = (x0: number, x1: number, f0: number, f1: number) => flip(airfoil(wst(x0), wst(x1), f0, f1, T, 0.004));
    fixed.push(part(1.6, 4.0, 0, 0.79), part(4.0, 6.2, 0, 0.77));
    // clipped tip
    fixed.push(flip(airfoil(wst(6.2), { ...wst(6.78), le: wst(6.78).le + 0.12, c: 0.95 }, 0, 1, T, 0.004)));
    const hp = (x: number, f: number) => {
      const q = wst(x);
      return new THREE.Vector3(s * x, q.y, q.le + f * q.c);
    };
    const flap = hinged(part(2.12, 3.98, 0.795, 1), wingM, hp(2.12, 0.795), hp(3.98, 0.795)),
      ail = hinged(part(4.03, 6.16, 0.775, 1), wingM, hp(4.03, 0.775), hp(6.16, 0.775));
    ext.add(flap.outer, ail.outer);
    // all-moving tailplane, pivoting about a cross axis near mid chord
    const stab = new THREE.Group();
    const pivot = V(s * 1.95, -0.02, 16.6);
    stab.position.copy(pivot);
    ext.add(stab);
    const outline: [number, number][] = [
      [1.95, 14.85],
      [4.42, 17.07],
      [4.42, 18.0],
      [3.2, 18.92],
      [1.98, 17.95],
    ];
    add(
      plate(outline, 0.11, 0.42, (u, v, w) => V(s * u, -0.02 + w, v).sub(pivot)),
      tailM,
      stab,
    );
    // canted fin with rudder
    const cant = (28 * Math.PI) / 180,
      root = V(s * 1.72, 0.3, 0);
    const up = (u: number, v: number, w: number) =>
      new THREE.Vector3(
        root.x + s * (v * Math.sin(cant) + w * Math.cos(cant)),
        root.y + v * Math.cos(cant) - w * Math.sin(cant),
        u - F22_CG,
      );
    const fin: [number, number][] = [
      [12.55, -0.25],
      [14.75, 3.05],
      [15.7, 3.05],
      [15.75, -0.25],
    ];
    const fm = add(plate(fin, 0.17, 0.5, up), finM);
    fm.name = 'fin';
    const rud = plate(
      [
        [15.79, 0.05],
        [15.74, 3.05],
        [16.25, 3.05],
        [16.95, 0.05],
      ],
      0.09,
      0.2,
      up,
    );
    const rh = hinged(rud, finM, up(15.79, 0.05, 0), up(15.74, 3.05, 0));
    ext.add(rh.outer);
    // tail code
    const code = decal(s);
    const quad = new THREE.BufferGeometry();
    const P = [
      [13.95, 1.0],
      [15.45, 1.0],
      [15.45, 1.75],
      [13.95, 1.75],
    ].map(([u, v]) => up(u, v, 0.09));
    quad.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [0, 1, 2, 0, 2, 3].flatMap((i) => P[i].toArray()),
        3,
      ),
    );
    const flipU = s > 0 ? 1 : 0;
    quad.setAttribute(
      'uv',
      new THREE.Float32BufferAttribute(
        [0, 1, 2, 0, 2, 3].flatMap((i) => [Math.abs(flipU - [0, 1, 1, 0][i]), [0, 0, 1, 1][i]]),
        2,
      ),
    );
    quad.computeVertexNormals();
    add(quad, code);
    if (s < 0) Object.assign(parts, { flapL: flap.inner, ailL: ail.inner, stabL: stab, rudL: rh.inner });
    else Object.assign(parts, { flapR: flap.inner, ailR: ail.inner, stabR: stab, rudR: rh.inner });
  }
  add(mergeGeometries(fixed), wingM);

  // ---------- two-dimensional vectoring nozzles ----------
  parts.nozzles = [];
  parts.flames = [];
  for (const s of [-1, 1]) {
    const cx = s * 0.78;
    const box = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.8, 0.9), dark);
    box.position.copy(V(cx, -0.03, 15.55));
    ext.add(box);
    for (const u of [1, -1]) {
      const flap = new THREE.Group();
      flap.position.copy(V(cx, -0.03 + u * 0.37, 15.95));
      ext.add(flap);
      const W = 0.52,
        L = 1.05,
        g = new THREE.BufferGeometry();
      // wedge with a pointed trailing edge
      const top = [
        [-W, 0, 0],
        [W, 0, 0],
        [W, -0.13 * u, L * 0.72],
        [0, -0.17 * u, L],
        [-W, -0.13 * u, L * 0.72],
      ];
      const low = top.map(([x, y, z]) => [x * 0.98, y - u * 0.05, z]);
      const tri = (a: number[], b: number[], c: number[]) => [...a, ...b, ...c];
      const P: number[] = [];
      for (const q of [top, low]) P.push(...tri(q[0], q[1], q[2]), ...tri(q[0], q[2], q[3]), ...tri(q[0], q[3], q[4]));
      for (let i = 0; i < 5; i++) {
        const j = (i + 1) % 5;
        P.push(...tri(top[i], top[j], low[j]), ...tri(top[i], low[j], low[i]));
      }
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      g.computeVertexNormals();
      add(g, hot, flap);
      flap.userData.u = u;
      parts.nozzles.push(flap);
    }
    for (const e of [-1, 1]) {
      const side = add(new THREE.BoxGeometry(0.05, 0.62, 0.75), hot);
      side.position.copy(V(cx + e * 0.54, -0.03, 16.2));
    }
    const flame = new THREE.Mesh(
      new THREE.CylinderGeometry(0.1, 0.42, 1, 20, 12, true).rotateX(Math.PI / 2).translate(0, 0, 0.5),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: { k: { value: 0 }, t: { value: 0 } },
        vertexShader:
          'varying vec2 u; varying float f; void main(){ u = uv; vec4 p = modelViewMatrix * vec4(position,1.); vec3 n = normalize(normalMatrix * normal); f = abs(dot(n, normalize(p.xyz))); gl_Position = projectionMatrix * p;\n#include <own_depth>\n}',
        fragmentShader: `varying vec2 u; varying float f; uniform float k, t; void main(){
          float z = 1.0 - u.y; z = 1.0 - z;
          float shock = 0.6 + 0.4 * pow(abs(sin(z * 19.0)), 3.0);
          float a = pow(1.0 - z, 1.6) * smoothstep(0.0, 0.7, f) * shock * (0.9 + 0.1 * sin(t * 90.0));
          vec3 c = mix(vec3(0.75, 0.85, 1.6), vec3(1.7, 0.75, 0.25), smoothstep(0.05, 0.6, z));
          gl_FragColor = vec4(c * a * k, 1.0); }`,
      }),
    );
    flame.scale.set(1, 0.72, 5.5);
    flame.position.copy(V(cx, -0.03, 16.3));
    flame.renderOrder = 7;
    ext.add(flame);
    parts.flames.push(flame);
  }

  // ---------- canopy ----------
  {
    const N = 20,
      ring = (st: number) => {
        const w = Math.max(0.004, canopyHalf(st)),
          y0 = deckY(st, w) - 0.015,
          h = Math.max(0.004, deckY(st, 0) * 0 + 0.66 + canopyTop(st) - y0);
        return Array.from({ length: N + 1 }, (_, i) => {
          const t = (1 - i / N) * Math.PI;
          return V(
            w * Math.sign(Math.cos(t)) * Math.pow(Math.abs(Math.cos(t)), 0.9),
            y0 + h * Math.pow(Math.sin(t), 0.82),
            st,
          );
        });
      };
    const sts = steps(CAN.a + 0.02, CAN.b - 0.02, 0.09),
      g = skin(sts.map(ring));
    const tint = glassMaterial({
      centre: JET_EYE,
      radius: 0.75,
      side: THREE.BackSide,
    });
    add(g, tint, glass).renderOrder = 8;
    // from outside the gold film hides most of the cockpit
    const film = new THREE.MeshPhysicalMaterial({
      color: 0x5d4210,
      metalness: 0.85,
      roughness: 0.07,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      envMapIntensity: 1.1,
    });
    const o = add(g, film, glass);
    o.renderOrder = 9;
    parts.film = o;
    // serrated frame around the base
    for (const s of [-1, 1]) {
      const rail = sts.map((st, i) => {
        const w = canopyHalf(st),
          y = deckY(st, w) - 0.02,
          z = 0.02 * (i % 4 < 2 ? 1 : 0.2);
        const q = [
          [w - 0.035, y + 0.05],
          [w + 0.012, y + 0.045],
          [w + 0.05 + z, deckY(st, w + 0.05 + z) + 0.004],
        ].map(([x, yy]) => V(s * x, yy, st));
        return s > 0 ? q : q.reverse();
      });
      add(skin(rail, [1]), pale);
    }
    // the two halves meet at the nose of the canopy
    const st = CAN.a + 0.02,
      w = canopyHalf(st) + 0.06,
      cap = add(new THREE.BoxGeometry(w * 2, 0.05, 0.05), pale);
    cap.position.copy(V(0, deckY(st, w * 0.5) + 0.004, st));
    cap.rotation.x = 0.35;
  }

  // ---------- landing gear ----------
  parts.gear = [];
  const wheel = (r: number, w: number, p: THREE.Object3D, x: number, y: number) => {
    const t = add(new THREE.CylinderGeometry(r, r, w, 28).rotateZ(Math.PI / 2), tyre, p);
    t.position.set(x, y, 0);
    const h = add(new THREE.CylinderGeometry(r * 0.55, r * 0.55, w * 1.04, 20).rotateZ(Math.PI / 2), pale, p);
    h.position.set(x, y, 0);
  };
  const leg = (at: THREE.Vector3, len: number, r: number, w: number, offset: number, fold: number, axis: 'x' | 'z') => {
    const g = new THREE.Group();
    g.position.copy(at);
    ext.add(g);
    const strut = add(new THREE.CylinderGeometry(0.055, 0.045, len, 14), metal, g);
    strut.position.y = -len / 2;
    const brace = add(new THREE.CylinderGeometry(0.025, 0.025, len * 0.8, 8), metal, g);
    brace.position.set(0, -len * 0.36, 0.2);
    brace.rotation.x = 0.5;
    wheel(r, w, g, offset, -len);
    g.userData = { fold, axis, dyn: true };
    parts.gear.push(g);
    return g;
  };
  // the wheels touch the ground 2.0 m below the CG
  leg(V(0, -0.7, 5.55), 1.0, 0.3, 0.2, 0, 1.65, 'x');
  for (const s of [-1, 1]) {
    leg(V(s * 1.45, -0.75, 11.6), 0.81, 0.44, 0.28, s * 0.17, s * -1.5, 'z');
    const door = add(new THREE.BoxGeometry(0.03, 0.62, 1.3), body);
    door.position.copy(V(s * 1.86, -0.98, 11.6));
    door.rotation.z = s * 0.2;
    door.userData.dyn = true;
    (parts.doors ??= []).push(door);
  }
  for (const s of [-1, 1]) {
    const door = add(new THREE.BoxGeometry(0.02, 0.4, 0.95), body);
    door.position.copy(V(s * 0.28, -1.05, 5.7));
    door.userData.dyn = true;
    parts.doors.push(door);
  }

  // ---------- lights ----------
  parts.strobes = [-1, 1].map((s) => {
    const g = glowSprite(0xffffff, 0.8);
    g.position.copy(V(s * 1.8, 0.45, 17.6));
    ext.add(g);
    return g;
  });
  for (const [s, c] of [
    [-1, 0xd01010],
    [1, 0x10c030],
  ])
    add(new THREE.SphereGeometry(0.03, 10, 8), new THREE.MeshBasicMaterial({ color: c })).position.copy(
      V(s * 6.7, -0.24, 12.9),
    );
  parts.landing = new THREE.SpotLight(0xfff4dd, 0, 900, 0.26, 0.6, 1);
  parts.landing.position.copy(V(0, -1.2, 5.3));
  parts.landing.target.position.copy(V(0, -4.6, -45));
  ext.add(parts.landing, parts.landing.target);
  for (const o of [
    parts.flapL,
    parts.flapR,
    parts.ailL,
    parts.ailR,
    parts.stabL,
    parts.stabR,
    parts.rudL,
    parts.rudR,
    ...parts.nozzles,
    ...parts.flames,
  ])
    o.userData.dyn = true;
  return { ext, glass, parts };
}

export interface JetParts {
  flapL: THREE.Object3D;
  flapR: THREE.Object3D;
  ailL: THREE.Object3D;
  ailR: THREE.Object3D;
  stabL: THREE.Object3D;
  stabR: THREE.Object3D;
  rudL: THREE.Object3D;
  rudR: THREE.Object3D;
  nozzles: THREE.Object3D[];
  flames: THREE.Mesh[];
  gear: THREE.Object3D[];
  doors: THREE.Object3D[];
  strobes: THREE.Sprite[];
  landing: THREE.SpotLight;
  film: THREE.Mesh;
}

/** Invented unit markings: no real squadron. */
function decal(side: number) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#b4b9bd';
  g.textAlign = 'center';
  g.font = 'bold 150px "Arial Narrow", Arial, sans-serif';
  g.fillText('XR', 256, 130);
  g.font = 'bold 74px "Arial Narrow", Arial, sans-serif';
  g.fillText('SF 022', 256, 222);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  void side;
  return new THREE.MeshStandardMaterial({
    map: t,
    transparent: true,
    roughness: 0.6,
    side: THREE.DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
}
