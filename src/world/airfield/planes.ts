// Other aircraft: seven types made from a few numbers each, painted by the shader in the colours of invented airlines. All
// parked aircraft of one type near each other are a single draw call.
import * as THREE from 'three';
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WINDOW_GLSL } from '../../cockpit/airframe';
import { GLSL } from '../../cockpit/linerframe';
import { LOW_MEMORY } from '../assets';
import { sky } from '../mood';
import { standing } from '../shadows';
import { worn } from '../surface';
import { mirrors, polish, ripple } from '../probe';

export type PlaneType = 'a320' | 'b737' | 'a321' | 'b777' | 'crj' | 'ga';
interface Shape {
  len: number;
  dia: number;
  span: number;
  /** centre of the fuselage above the ground */
  up: number;
  /** wing: leading edge at the root and at the tip, chords, height against the fuselage centre, rise to the tip */
  wing: [root: number, tip: number, chord: number, tipChord: number, y: number, rise: number];
  tail: [height: number, chord: number, tipChord: number, sweep: number, span: number, tHigh: boolean];
  /** engines: sideways, up, front station, radius, length */
  eng: [number, number, number, number, number][];
  prop?: number;
  nose: number;
}
export const PLANES: Record<PlaneType, Shape> = {
  a320: {
    len: 37.6,
    dia: 3.95,
    span: 35.8,
    up: 3.9,
    wing: [12.2, 21.4, 7, 1.5, -1.25, 1.6],
    tail: [6, 5.8, 1.9, 5, 12.4, false],
    eng: [[5.75, -2, 11.7, 1.1, 4.2]],
    nose: 5.2,
  },
  b737: {
    len: 39.5,
    dia: 3.76,
    span: 35.8,
    up: 3.45,
    wing: [13, 21.6, 7.6, 1.5, -1.2, 1.9],
    tail: [7.1, 6, 1.7, 5.6, 14.3, false],
    eng: [[4.9, -1.55, 11.6, 1.05, 4.4]],
    nose: 4,
  },
  a321: {
    len: 44.5,
    dia: 3.95,
    span: 35.8,
    up: 3.9,
    wing: [16.2, 25.4, 7, 1.5, -1.25, 1.6],
    tail: [6, 5.8, 1.9, 5, 12.4, false],
    eng: [[5.75, -2, 15.7, 1.15, 4.3]],
    nose: 5.2,
  },
  b777: {
    len: 63.7,
    dia: 6.2,
    span: 60.9,
    up: 5.9,
    wing: [19.5, 38, 13.5, 2, -2, 3.2],
    tail: [9.4, 9.6, 3.2, 8.4, 21.5, false],
    eng: [[9.8, -2.9, 19.6, 1.75, 6.6]],
    nose: 7.5,
  },
  // regional jet with engines under the wing
  crj: {
    len: 30,
    dia: 3.12,
    span: 28.3,
    up: 2.94,
    wing: [9.8, 17.1, 5.6, 1.2, -1, 1.3],
    tail: [4.8, 4.7, 1.5, 4, 9.8, false],
    eng: [[4.54, -1.58, 9.4, 0.87, 3.4]],
    nose: 4.06,
  },
  ga: {
    len: 8.3,
    dia: 1.25,
    span: 11,
    up: 1.35,
    wing: [2.1, 2.2, 1.6, 1.1, 0.72, 0.25],
    tail: [1.5, 1.3, 0.7, 0.9, 3.4, false],
    eng: [],
    prop: 0.95,
    nose: 1,
  },
};
/** Body, tail, accent; the name is the row of the title texture. */
const AIRLINES: [string, number, number, number][] = [
  ['Norwind', 0xdcdddd, 0x0f2444, 0x9c2a2c],
  ['Pacifica', 0xdcdddd, 0x12545e, 0xb98a2c],
  ['Mistral', 0xd2d4d6, 0x7d1a20, 0x23262b],
  ['Sahyadri', 0xdedbd3, 0xa85420, 0x43244e],
  ['Coralway', 0xdfdcda, 0x8f3446, 0x1c2f4e],
  ['Halcyon', 0xced6de, 0x15305a, 0x4f86a6],
  ['Juniper', 0xdadcd7, 0x1f4a30, 0xb59a34],
  ['SkyForge', 0xdcdddd, 0x0c1f42, 0x2b6a9c],
];

const FUS = 0,
  WING = 1,
  FIN = 2,
  NACELLE = 3,
  METAL = 4,
  DARK = 5;
function tagged(g: THREE.BufferGeometry, part: number) {
  const n = g.attributes.position.count;
  g.deleteAttribute('uv');
  g.setAttribute('part', new THREE.BufferAttribute(new Float32Array(n).fill(part), 1));
  return g.index ? g.toNonIndexed() : g;
}
/** Rings of points, skinned; each ring has the same number of points and closes itself. */
function loft(rings: [number, number, number][][]) {
  const n = rings[0].length,
    P = rings.flat(2),
    I: number[] = [];
  for (let j = 0; j < rings.length - 1; j++)
    for (let i = 0; i < n; i++) {
      const a = j * n + i,
        b = j * n + ((i + 1) % n);
      I.push(a, b, a + n, b, b + n, a + n);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  return g;
}
/** Wing, stabilizer or fin between two sections. */
function surface(a: THREE.Vector3, ca: number, b: THREE.Vector3, cb: number, t: number, upright = false) {
  const prof: [number, number][] = [
      [0, 0],
      [0.06, 0.55],
      [0.3, 1],
      [0.65, 0.66],
      [1, 0.05],
      [0.65, -0.4],
      [0.3, -0.6],
      [0.06, -0.42],
    ],
    ring = (p: THREE.Vector3, c: number): [number, number, number][] =>
      prof.map(([u, v]) =>
        upright ? [p.x + (v * t * c) / 2, p.y, p.z + u * c] : [p.x, p.y + (v * t * c) / 2, p.z + u * c],
      ),
    g = loft([ring(a, ca), ring(b, cb), ring(b.clone().addScaledVector(b.clone().sub(a).normalize(), 0.02), 0.02)]);
  return g;
}
const geos = new Map<PlaneType, THREE.BufferGeometry>();
/** Nose at z = 0 looking along -z, standing on y = 0. */
export function planeGeometry(type: PlaneType): THREE.BufferGeometry {
  const old = geos.get(type);
  if (old) return old;
  const s = PLANES[type],
    parts: THREE.BufferGeometry[] = [],
    V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z),
    R = s.dia / 2,
    N = type === 'ga' ? 10 : 18,
    small = type === 'ga';
  // fuselage: station, radius, how far the centre is from the middle
  const prof: [number, number, number][] = small
    ? [
        [0, 0.28, -0.1],
        [0.5, 0.55, -0.05],
        [1.6, 0.78, 0],
        [2.2, 1.05, 0.12],
        [4.2, 1, 0.1],
        [6, 0.42, 0.15],
        [8.3, 0.1, 0.3],
      ]
    : [
        [0, 0.02, -0.28],
        [0.25, 0.28, -0.26],
        [0.8, 0.52, -0.2],
        [1.7, 0.74, -0.12],
        [2.9, 0.9, -0.05],
        [5, 1, 0],
        [s.len * 0.36, 1, 0],
        [s.len * 0.66, 1, 0],
        [s.len * 0.78, 0.86, 0.12],
        [s.len * 0.9, 0.5, 0.4],
        [s.len * 0.985, 0.16, 0.62],
        [s.len, 0.03, 0.66],
      ];
  const k = small ? 1 : Math.min(1.5, s.dia / 3.95);
  parts.push(
    tagged(
      loft(
        prof.map(([z, r, y], i) => {
          const zz = !small && i < 5 ? z * k : z;
          return Array.from({ length: N }, (_, j): [number, number, number] => {
            const a = (-j / N) * Math.PI * 2;
            return [
              Math.sin(a) * r * R * (small ? 0.85 : 1),
              s.up + y * R + Math.cos(a) * r * R * (small ? 1 : 1.04),
              zz,
            ];
          });
        }),
      ),
      FUS,
    ),
  );
  const [rz, tz, rc, tc, wy, rise] = s.wing,
    [fh, fc, ft, fs, hs, high] = s.tail,
    top = s.up + R * 0.55,
    fz = s.len - fc * (small ? 1 : 1.25);
  for (const q of [-1, 1]) {
    const w0 = V(q * R * 0.3, s.up + wy, rz),
      w1 = V((q * s.span) / 2, s.up + wy + rise, tz);
    // a kink a third of the way out, as real wings have
    if (!small) {
      const m = w0.clone().lerp(w1, 0.34),
        mc = rc * 0.62;
      parts.push(tagged(surface(w0, rc, m, mc, 0.12), WING), tagged(surface(m, mc, w1, tc, 0.11), WING));
      parts.push(
        tagged(surface(w1, tc, V(w1.x + q * 0.55, w1.y + s.span * 0.055, w1.z + tc * 0.9), tc * 0.45, 0.1), FIN),
      );
    } else parts.push(tagged(surface(w0, rc, w1, tc, 0.13), WING));
    // stabilizer
    const ty = high ? top + fh * 0.93 : s.up + R * 0.5,
      tzz = high ? fz + fs * 0.95 : s.len - fc * (small ? 0.95 : 0.95),
      c0 = fc * (high ? 0.55 : 0.68);
    parts.push(
      tagged(
        surface(
          V(q * 0.1, ty, tzz),
          c0,
          V((q * hs) / 2, ty + (high ? -0.1 : hs * 0.05), tzz + hs * 0.26),
          c0 * 0.4,
          0.1,
        ),
        WING,
      ),
    );
    for (const [x, y, z, r, l] of s.eng) {
      const cx = q * x,
        cy = s.up + y,
        M = 16,
        ring = (rr: number, zz: number): [number, number, number][] =>
          Array.from({ length: M }, (_, j) => {
            const a = (-j / M) * Math.PI * 2;
            return [cx + Math.sin(a) * rr, cy + Math.cos(a) * rr, zz];
          });
      parts.push(
        tagged(loft([ring(r * 0.84, z + 0.5), ring(r * 0.88, z + 0.06), ring(r, z), ring(r * 1.05, z + 0.22)]), METAL),
        tagged(
          loft([
            ring(r * 1.05, z + 0.22),
            ring(r * 1.08, z + l * 0.35),
            ring(r * 0.94, z + l * 0.68),
            ring(r * 0.78, z + l * 0.72),
          ]),
          NACELLE,
        ),
        tagged(loft([ring(r * 0.62, z + l * 0.6), ring(r * 0.5, z + l * 0.9), ring(0.05, z + l * 1.05)]), DARK),
        tagged(loft([ring(r * 0.84, z + 0.45), ring(0.03, z + 0.5)]), DARK),
      );
      // pylon
      if (!high)
        parts.push(
          tagged(
            surface(V(cx, cy + r * 0.9, z + 0.8), l * 0.95, V(cx, s.up + wy + 0.35, z + l * 0.5), l * 0.8, 0.06, true),
            NACELLE,
          ),
        );
      if (s.prop)
        for (let b = 0; b < 6; b++)
          parts.push(
            tagged(
              new THREE.BoxGeometry(0.2, s.prop, 0.05)
                .translate(0, s.prop / 2, 0)
                .rotateZ((b / 6) * 6.283 + 0.3)
                .translate(cx, cy, z - 0.1),
              DARK,
            ),
          );
    }
  }
  if (small && s.prop)
    for (const a of [0.5, 0.5 + Math.PI])
      parts.push(
        tagged(
          new THREE.BoxGeometry(0.13, s.prop, 0.03)
            .translate(0, s.prop / 2, 0)
            .rotateZ(a)
            .translate(0, s.up - 0.06, -0.06),
          DARK,
        ),
      );
  parts.push(tagged(surface(V(0, top, fz), fc, V(0, top + fh, fz + fs), ft, 0.1, true), FIN));
  // gear: nose, mains
  const wheel = (x: number, r: number, w: number, z: number) =>
      parts.push(tagged(new THREE.CylinderGeometry(r, r, w, 12).rotateZ(Math.PI / 2).translate(x, r, z), DARK)),
    strut = (x: number, h: number, z: number) =>
      parts.push(
        tagged(
          new THREE.CylinderGeometry(0.06 * (small ? 0.6 : 1.4), 0.06 * (small ? 0.6 : 1.4), h, 6).translate(
            x,
            h / 2 + 0.2,
            z,
          ),
          METAL,
        ),
      );
  const wr = small ? 0.2 : R * 0.22,
    mr = small ? 0.22 : R * 0.29,
    mz = rz + rc * (small ? 0.55 : 0.78),
    mx = small ? 1.2 : Math.max(R * 1.6, s.span * 0.1);
  wheel(small ? 0 : -0.25, wr, 0.2, s.nose);
  if (!small) wheel(0.25, wr, 0.2, s.nose);
  strut(0, s.up - R * 0.7, s.nose);
  for (const q of [-1, 1]) {
    for (const d of small ? [0] : type === 'b777' ? [-0.7, 0.7] : [0])
      for (const e of small ? [0] : [-0.42, 0.42]) wheel(q * mx + e, mr, 0.34 * (small ? 0.5 : 1), mz + d * 1.3);
    strut(q * mx, s.up + wy * 0.9 - 0.2, mz);
  }
  const g = mergeGeometries(parts);
  // wheels at the origin: the nose wheel stands on the stop mark
  g.translate(0, 0, -s.nose);
  g.computeBoundingSphere();
  geos.set(type, g);
  return g;
}

/** Real bodies: our own A320 and Cessna, in three levels of detail. Null until the cockpits are built. */
export const bodies: Record<
  'jet' | 'ga',
  { lod: THREE.BufferGeometry[]; up: number; nose: number; len: number; dia: number } | null
> = {
  jet: null,
  ga: null,
};
/** Size of each airliner against the A320 (across, along), and metres of extra fuselage. */
const FIT: Record<Exclude<PlaneType, 'ga'>, [across: number, along: number, plug: number]> = {
  a320: [1, 1, 0],
  a321: [1, 1, 4.33],
  b737: [0.955, 1.04, 0],
  b777: [1.55, 1.6, 2.2],
  crj: [0.79, 0.8, 0],
};
/** What a part is, from the colour it has on our own aircraft. */
const PART: Record<string, number> = {
  '9a9ea2': 6,
  '8f9499': WING,
  d4d6d8: NACELLE,
  dededb: NACELLE,
  '0a1c44': FIN,
  '0c1a3a': FIN,
  cfd2d5: METAL,
  c8cacd: METAL,
  '55595d': DARK,
  '6b645c': DARK,
  '0b0c0d': DARK,
  '0b0b0c': DARK,
  '141414': DARK,
};
/** Take the outside of a finished aircraft, without lining, glass and lettering, and thin it out for use in numbers. */
export async function adopt(
  kind: 'jet' | 'ga',
  ext: THREE.Object3D,
  skip: THREE.Object3D[],
  wheel: number,
  up: number,
  tip: number,
  len: number,
  dia: number,
) {
  await MeshoptSimplifier.ready;
  ext.updateWorldMatrix(true, true);
  const inv = ext.matrixWorld.clone().invert(),
    parts: { p: Float32Array; i: Uint32Array; part: number }[] = [];
  ext.traverse((o) => {
    const m = o as THREE.Mesh,
      a = m.material as THREE.MeshStandardMaterial;
    if (!m.isMesh || skip.includes(m) || !a?.isMeshStandardMaterial || a.transparent || !m.geometry.attributes.position)
      return;
    const hex = a.color.getHexString(),
      part = m.name === 'skin' ? FUS : PART[hex];
    if (part === undefined) return;
    // weld: the simplifier needs shared corners
    const g = m.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld)),
      q = g.attributes.position,
      n = g.index ? g.index.count : q.count,
      known = new Map<string, number>(),
      P: number[] = [],
      I: number[] = [];
    for (let k = 0; k < n; k++) {
      const v = g.index ? g.index.getX(k) : k,
        x = q.getX(v),
        y = q.getY(v),
        z = q.getZ(v),
        id = `${Math.round(x * 400)}_${Math.round(y * 400)}_${Math.round(z * 400)}`;
      let w = known.get(id);
      if (w === undefined) {
        known.set(id, (w = P.length / 3));
        // nose wheel at the origin, ground at zero
        P.push(x, y + up, z + wheel);
      }
      I.push(w);
    }
    parts.push({ p: new Float32Array(P), i: new Uint32Array(I), part });
  });
  const lod = (LOW_MEMORY ? [0.4, 0.09, 0.022] : [0.62, 0.17, 0.035]).map((ratio, l) => {
    const list = parts.map(({ p, i, part }) => {
      const want = Math.max(12, Math.floor((i.length * ratio) / 3) * 3),
        [ix] =
          i.length > 60
            ? MeshoptSimplifier.simplify(i, p, 3, want, [0.005, 0.03, 0.12][l], l > 1 ? ['Prune'] : [])
            : [i],
        g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(p, 3));
      g.setIndex(new THREE.BufferAttribute(ix.slice(), 1));
      // only corners still in use
      const flat = g.toNonIndexed();
      flat.computeVertexNormals();
      const smooth = toCreasedNormals(flat, 0.7);
      return tagged(smooth, part);
    });
    const g = mergeGeometries(list);
    g.computeBoundingSphere();
    return g;
  });
  bodies[kind] = { lod, up, nose: tip - wheel, len, dia };
}

let letters: THREE.CanvasTexture;
/** Names of the airlines, one row each. */
function lettering() {
  if (letters) return letters;
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 1024;
  const g = c.getContext('2d');
  g.scale(2, 2);
  g.fillStyle = '#000';
  g.fillRect(0, 0, 512, 512);
  g.fillStyle = '#fff';
  g.textBaseline = 'middle';
  AIRLINES.forEach(([name], i) => {
    g.font = `${i % 2 ? 'italic ' : ''}700 50px "Avenir Next", "Helvetica Neue", Arial, sans-serif`;
    g.fillText(name, 14, i * 64 + 34, 480);
  });
  letters = new THREE.CanvasTexture(c);
  letters.anisotropy = 4;
  letters.flipY = false;
  return letters;
}
const mats = new Map<string, THREE.MeshPhysicalMaterial>();
/** `kind`: the shape it is painted on; the real bodies know where their windows are. */
export function planeMaterial(env: THREE.Texture | null, kind: 'plain' | 'jet' | 'ga' = 'plain') {
  const had = mats.get(kind);
  if (had) return had;
  const titles = lettering();
  const mat = mirrors(
    new THREE.MeshPhysicalMaterial({
      envMap: env,
      envMapIntensity: 1,
      roughness: 0.38,
      metalness: 0,
      clearcoat: 0.85,
      clearcoatRoughness: 0.05,
      side: THREE.DoubleSide,
    }),
  );
  mats.set(kind, mat);
  mat.customProgramCacheKey = () => 'fleet-' + kind;
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uTitles: { value: titles }, uNight: sky.night });
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float part, plug; attribute vec3 cBody, cTail, cMark; attribute vec4 dims; varying vec3 vP, vBody, vTail, vMark; varying vec4 vDims; flat varying float vPart;',
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n' +
          (kind === 'jet' ? 'transformed.z += plug * (0.6 * step(6.9, position.z) + step(14.6, position.z));' : '') +
          'vP = position; vP.z = transformed.z; vBody = cBody; vTail = cTail; vMark = cMark; vDims = dims; vPart = part;',
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vP, vBody, vTail, vMark; varying vec4 vDims; flat varying float vPart; uniform sampler2D uTitles; uniform float uNight; float cabin = 0.0, shine = 0.0;\n' +
          (kind === 'jet' ? GLSL : kind === 'ga' ? WINDOW_GLSL : ''),
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        // dims: length, diameter, height of the centre line, airline + nose wheel station / 100
        float L = vDims.x, D = vDims.y, air = floor(vDims.w), st = vP.z + fract(vDims.w) * 100.0, y = (vP.y - vDims.z) / D;
        vec3 col = vBody;
        if (vPart < 0.5) {
          float aa = max(fwidth(y), 0.002);
          col = mix(vec3(0.5, 0.52, 0.54), col, smoothstep(-0.3 - aa, -0.3 + aa, y));
          // the tail colour runs down the rear fuselage, in a shape of each airline's own
          float sweep = st - L * (0.78 + 0.02 * mod(air, 3.0)) - y * D * (mod(air, 2.0) < 0.5 ? 1.5 : -0.9), sa = max(fwidth(sweep), 0.01);
          col = mix(col, vTail, smoothstep(-sa, sa, sweep));
          col = mix(col, vMark, smoothstep(-sa, sa, sweep + 0.9) * (1.0 - smoothstep(-sa, sa, sweep + 0.25)));
          if (mod(air, 4.0) > 2.5) col = mix(col, vMark, smoothstep(0.03 + aa, 0.03, abs(y + 0.07)) * step(3.0, st));
          if (D > 2.0) {
            // cabin windows, cockpit glass, doors
            float near = smoothstep(0.35, 0.08, fwidth(st));
            float w = mod(st, 0.54) - 0.27;
            float win = smoothstep(0.13, 0.1, abs(w)) * smoothstep(0.048, 0.036, abs(y - 0.13)) * step(D * 1.5, st) * step(st, L * 0.8) * step(0.2, abs(vP.x) / D);
            win = mix(0.3 * smoothstep(0.05, 0.03, abs(y - 0.13)) * step(D * 1.5, st) * step(st, L * 0.8), win, near);
${
  kind === 'jet'
    ? `float cw = cockpit(vec3(vP.x, vP.y - vDims.z, st - 16.4)), cock = smoothstep(0.004, -0.004, cw);
            col = mix(vec3(0.02), col, smoothstep(0.012, 0.022, cw));`
    : `float cock = step(D * 0.42, st) * step(st, D * 0.78) * step(0.1, y) * step(y, 0.3) * smoothstep(0.02, 0.05, abs(vP.x));`
}
            col = mix(col, vec3(0.015, 0.018, 0.025), max(win, cock)); shine = max(win, cock); cabin = win * step(0.3, fract(sin(floor(st / 0.54) * 12.9 + air) * 43758.5));
            float door = min(abs(abs(st - D * 1.28) - 0.42), 9.0);
            col *= 1.0 - 0.4 * smoothstep(0.03, 0.01, door) * step(abs(y - 0.06), 0.24) * near;
            // titles, readable from both sides
            float tl = D * 2.4, t0 = D * 1.75, u = vP.x < 0.0 ? (st - t0) / tl : 1.0 - (st - t0) / tl, v = (0.36 - y) / 0.155;
            vec2 tuv = vec2(u, (air + clamp(v, 0.02, 0.98)) / 8.0);
            float ink = texture2D(uTitles, tuv).r * step(0.0, u) * step(u, 1.0) * step(0.0, v) * step(v, 1.0);
            col = mix(col, vTail, ink);
          } else {
            col = mix(col, vTail, smoothstep(0.02, 0.0, abs(y - 0.02) - 0.06));
            ${
              kind === 'ga'
                ? 'float gw = windows(vec3(vP.x, vP.y - vDims.z, vP.z - 1.12)), pane = smoothstep(0.004, -0.004, gw); col = mix(vec3(0.03), col, smoothstep(0.008, 0.016, gw));'
                : 'float pane = step(1.55, st) * step(st, 4.1) * smoothstep(0.17, 0.19, y) * smoothstep(0.42, 0.4, y);'
            }
            col = mix(col, vec3(0.02, 0.025, 0.03), pane); shine = pane;
          }
        } else if (vPart < 1.5) col = vec3(0.47, 0.49, 0.51);
        else if (vPart < 2.5) { float b = length(vec2((st - L * 0.915) / D, y - 1.25)) ; col = mix(vTail, vMark, D > 2.0 ? smoothstep(0.36, 0.34, b) : 0.0); }
        else if (vPart < 3.5) col = mod(air, 3.0) < 0.5 ? vTail : vBody;
        else if (vPart < 4.5) col = vec3(0.62);
        else if (vPart < 5.5) col = vec3(0.018);
        else col = vec3(0.40, 0.41, 0.42);
        {
          // joints between the skin plates, and the grime that airflow and rain draw along them
          float fst = max(fwidth(st), 0.0015), clean = 1.0;
          if (vPart < 0.5 && D > 2.0) {
            float j = abs(fract(st / 2.665) - 0.5) * 2.665;
            clean -= 0.3 * (1.0 - smoothstep(0.004, 0.004 + fst, j)) * min(1.0, 0.012 / fst);
            clean -= 0.1 * smoothstep(-0.12, -0.5, y);
            clean -= 0.06 * smoothstep(0.3, 1.0, sin(st * 1.7 + 3.0 * sin(vP.x * 2.3 + st * 0.31)) * sin(y * 23.0 + st * 0.6));
          } else if (vPart < 1.5) {
            clean -= 0.16 * smoothstep(0.35, 1.0, sin(vP.x * 2.9) * sin(vP.x * 1.13 + 0.7));
            clean -= 0.25 * (1.0 - smoothstep(0.006, 0.006 + fst, abs(fract(vP.x / 1.9) - 0.5) * 1.9)) * min(1.0, 0.014 / fst);
          } else if (vPart > 2.5 && vPart < 3.5) clean -= 0.1 * smoothstep(0.2, 1.0, sin(vP.x * 7.0 + vP.y * 5.0));
          col *= clean * mix(0.72, 1.0, smoothstep(0.0, D * 0.75, vP.y));
        }
        diffuseColor.rgb = col * 0.86;`,
      )
      .replace('#include <clearcoat_normal_fragment_begin>', ripple('vP'))
      .replace('#include <lights_physical_fragment>', polish)
      .replace(
        '#include <roughnessmap_fragment>',
        'float roughnessFactor = vPart > 4.5 && vPart < 5.5 ? 0.85 : mix(roughness, 0.08, shine);',
      )
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vPart > 3.5 && vPart < 4.5 ? 0.9 : 0.0;')
      .replace(
        '#include <emissivemap_fragment>',
        `// people are still on board
        totalEmissiveRadiance += uNight * cabin * vec3(0.9, 0.72, 0.45);`,
      );
  };
  return worn(mat, { dirt: 0.32, top: 0.07, high: '9.0', where: '1.0 - shine', size: 2, flood: 0.8 });
}

export interface Parked {
  type: PlaneType;
  x: number;
  y: number;
  z: number;
  hdg: number;
  air: number;
}
/** Metres from the aircraft at which a body is exchanged for a simpler one. */
const NEAR = LOW_MEMORY ? [130, 520] : [200, 800];
const ATTR = { cBody: 3, cTail: 3, cMark: 3, dims: 4, plug: 1 } as const;
type Attr = keyof typeof ATTR;

/**
 * Any number of other aircraft. They appear once the real bodies are there. Far away they are simple; near the player they have
 * the same body as the one that is being flown. Each level of detail is one draw call for all airliners together.
 */
export class Fleet {
  private sets: { kind: 'jet' | 'ga'; lod: number; im: THREE.InstancedMesh }[] = [];
  private at: THREE.Matrix4[];
  private hidden = new Set<number>();
  private real = false;
  private tick = 0;
  constructor(
    private to: THREE.Object3D,
    readonly list: Parked[],
    private env: THREE.Texture | null,
    /** under way: no part in the stored shadows of things that stand, or their shadow would stay behind */
    private moving = false,
  ) {
    const Q = new THREE.Quaternion(),
      U = new THREE.Vector3(0, 1, 0);
    this.at = list.map((p) =>
      new THREE.Matrix4().compose(
        new THREE.Vector3(p.x, p.y, p.z),
        Q.setFromAxisAngle(U, -p.hdg),
        new THREE.Vector3(1, 1, 1),
      ),
    );
  }
  hide(i: number, off = true) {
    if (off) this.hidden.add(i);
    else this.hidden.delete(i);
    this.tick = 0;
  }
  /** For those that move. */
  move(i: number, m: THREE.Matrix4) {
    this.at[i].copy(m);
    this.tick = 0;
  }
  private build() {
    for (const { im } of this.sets) {
      im.removeFromParent();
      im.dispose();
    }
    this.sets = [];
    for (const kind of ['jet', 'ga'] as const) {
      const n = this.list.filter((p) => (p.type === 'ga') === (kind === 'ga')).length;
      if (!n) continue;
      bodies[kind].lod.forEach((base, lod) => {
        const g = new THREE.BufferGeometry();
        for (const k of ['position', 'normal', 'part']) g.setAttribute(k, base.getAttribute(k));
        for (const k of Object.keys(ATTR) as Attr[])
          g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(n * ATTR[k]), ATTR[k]));
        const im = new THREE.InstancedMesh(g, planeMaterial(this.env, kind), n);
        im.frustumCulled = false;
        im.count = 0;
        im.receiveShadow = true;
        this.to.add(this.moving ? im : standing(im));
        this.sets.push({ kind, lod, im });
      });
    }
  }
  /** Sort everybody by distance; a few times a second is enough. */
  update(x: number, z: number, up: number) {
    if (!bodies.jet || !bodies.ga || this.tick-- > 0) return;
    this.tick = 20;
    if (!this.real) {
      this.real = true;
      this.build();
    }
    const M = new THREE.Matrix4(),
      S = new THREE.Vector3(),
      col = new THREE.Color();
    for (const s of this.sets) s.im.count = 0;
    this.list.forEach((p, i) => {
      if (this.hidden.has(i)) return;
      const e = this.at[i].elements,
        d = Math.hypot(e[12] - x, e[14] - z, up),
        // a Cessna is a third of an airliner: it looks small much sooner
        size = p.type === 'ga' ? 0.33 : 1,
        lod = d < NEAR[0] * size ? 0 : d < NEAR[1] * size ? 1 : 2,
        kind = p.type === 'ga' ? 'ga' : 'jet',
        { im } = this.sets.find((s) => s.kind === kind && s.lod === lod);
      if (d > 14000) return;
      const k = im.count++,
        b = bodies[kind],
        [across, along, plug] = p.type === 'ga' ? [1, 1, 0] : FIT[p.type],
        g = im.geometry.attributes,
        [, c0, c1, c2] = AIRLINES[p.air % AIRLINES.length];
      im.setMatrixAt(k, M.copy(this.at[i]).scale(S.set(across, across, along)));
      (
        [
          ['cBody', c0],
          ['cTail', c1],
          ['cMark', c2],
        ] as const
      ).forEach(([n, c]) => {
        col.set(c);
        (g[n] as THREE.BufferAttribute).setXYZ(k, col.r, col.g, col.b);
      });
      (g.dims as THREE.BufferAttribute).setXYZW(
        k,
        b.len + plug * 1.6,
        b.dia,
        b.up,
        (p.air % AIRLINES.length) + b.nose / 100,
      );
      (g.plug as THREE.BufferAttribute).setX(k, plug);
    });
    for (const { im } of this.sets) {
      im.visible = im.count > 0;
      im.instanceMatrix.needsUpdate = true;
      for (const k of Object.keys(ATTR)) im.geometry.attributes[k].needsUpdate = true;
    }
  }
  dispose() {
    for (const { im } of this.sets) {
      im.removeFromParent();
      im.dispose();
    }
    this.sets = [];
  }
}
export const AIRLINE_COUNT = AIRLINES.length;
