// Other aircraft: seven types made from a few numbers each, painted by the shader in the colours of invented airlines. All
// parked aircraft of one type near each other are a single draw call.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { sky } from '../mood';

export type PlaneType = 'a320' | 'b737' | 'a321' | 'b777' | 'crj' | 'atr' | 'ga';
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
  crj: {
    len: 32.5,
    dia: 2.7,
    span: 23.2,
    up: 2.6,
    wing: [13.6, 19.4, 5.4, 1.3, -1, 1.1],
    tail: [5.3, 4.6, 3, 4, 8.5, true],
    eng: [[2.3, 0.35, 21.4, 0.72, 3.5]],
    nose: 4,
  },
  atr: {
    len: 27.2,
    dia: 2.87,
    span: 27,
    up: 2.7,
    wing: [11, 11.5, 2.7, 1.6, 1.45, 0.4],
    tail: [5.2, 4.8, 2.2, 3.2, 7.3, true],
    eng: [[4.05, 1.2, 9, 0.62, 4.6]],
    prop: 1.96,
    nose: 3.4,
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
  ['Norwind', 0xf2f3f4, 0x0d2c6b, 0xd8242c],
  ['Pacifica', 0xf4f5f5, 0x0a7f8f, 0xf2a71b],
  ['Mistral', 0xe9ebee, 0xb01823, 0x2b2f36],
  ['Sahyadri', 0xf5f2ea, 0xe06a12, 0x5a1d6b],
  ['Coralway', 0xf7f4f2, 0xe2506a, 0x1b3a6b],
  ['Halcyon', 0xdfe8f2, 0x123a7a, 0x59b4e6],
  ['Juniper', 0xf1f4ee, 0x1f6a3a, 0xe8c32a],
  ['SkyForge', 0xf2f3f4, 0x0c2450, 0x1e88d6],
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
    if (!small && type !== 'atr') {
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

let mat: THREE.MeshStandardMaterial;
export function planeMaterial(env: THREE.Texture | null) {
  if (mat) return mat;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, 512, 512);
  g.fillStyle = '#fff';
  g.textBaseline = 'middle';
  AIRLINES.forEach(([name], i) => {
    g.font = `${i % 2 ? 'italic ' : ''}700 50px "Avenir Next", "Helvetica Neue", Arial, sans-serif`;
    g.fillText(name, 14, i * 64 + 34, 480);
  });
  const titles = new THREE.CanvasTexture(c);
  titles.anisotropy = 4;
  titles.flipY = false;
  mat = new THREE.MeshStandardMaterial({
    envMap: env,
    envMapIntensity: 0.9,
    roughness: 0.34,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uTitles: { value: titles }, uNight: sky.night });
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float part; attribute vec3 cBody, cTail, cMark; attribute vec4 dims; varying vec3 vP, vBody, vTail, vMark; varying vec4 vDims; flat varying float vPart;',
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvP = position; vBody = cBody; vTail = cTail; vMark = cMark; vDims = dims; vPart = part;',
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vP, vBody, vTail, vMark; varying vec4 vDims; flat varying float vPart; uniform sampler2D uTitles; uniform float uNight; float cabin = 0.0, shine = 0.0;',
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
            float cock = step(D * 0.42, st) * step(st, D * 0.78) * step(0.1, y) * step(y, 0.3) * smoothstep(0.02, 0.05, abs(vP.x));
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
            float pane = step(1.55, st) * step(st, 4.1) * smoothstep(0.17, 0.19, y) * smoothstep(0.42, 0.4, y);
            col = mix(col, vec3(0.02, 0.025, 0.03), pane); shine = pane;
          }
        } else if (vPart < 1.5) col = vec3(0.47, 0.49, 0.51);
        else if (vPart < 2.5) { float b = length(vec2((st - L * 0.915) / D, y - 1.25)) ; col = mix(vTail, vMark, D > 2.0 ? smoothstep(0.36, 0.34, b) : 0.0); }
        else if (vPart < 3.5) col = mod(air, 3.0) < 0.5 ? vTail : vBody;
        else if (vPart < 4.5) col = vec3(0.62);
        else col = vec3(0.018);
        diffuseColor.rgb = col;`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        'float roughnessFactor = vPart > 4.5 ? 0.9 : mix(roughness, 0.08, shine);',
      )
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vPart > 3.5 && vPart < 4.5 ? 0.85 : 0.0;')
      .replace(
        '#include <emissivemap_fragment>',
        `// aprons are floodlit at night, and people are still on board
        totalEmissiveRadiance += uNight * (diffuseColor.rgb * vec3(0.3, 0.27, 0.22) * (0.55 + 0.45 * normal.y) + cabin * vec3(0.9, 0.72, 0.45));`,
      );
  };
  return mat;
}

export interface Parked {
  type: PlaneType;
  x: number;
  y: number;
  z: number;
  hdg: number;
  air: number;
}
/** Draw a group of aircraft of one type with one call. Returns the mesh; an aircraft is taken away by hiding its number. */
export function planeBatch(type: PlaneType, list: Parked[], env: THREE.Texture | null) {
  const s = PLANES[type],
    base = planeGeometry(type),
    g = new THREE.BufferGeometry();
  for (const k of ['position', 'normal', 'part']) g.setAttribute(k, base.getAttribute(k));
  const n = list.length,
    at = { cBody: 3, cTail: 3, cMark: 3, dims: 4 } as const,
    data = Object.fromEntries(Object.entries(at).map(([k, c]) => [k, new Float32Array(n * c)])) as Record<
      keyof typeof at,
      Float32Array
    >,
    M = new THREE.Matrix4(),
    Q = new THREE.Quaternion(),
    U = new THREE.Vector3(0, 1, 0),
    col = new THREE.Color();
  const im = new THREE.InstancedMesh(g, planeMaterial(env), n);
  list.forEach((p, i) => {
    const [, a, b, c] = AIRLINES[p.air % AIRLINES.length];
    for (const [k, v] of [
      ['cBody', a],
      ['cTail', b],
      ['cMark', c],
    ] as const)
      col.set(v).toArray(data[k], i * 3);
    data.dims.set([s.len, s.dia, s.up, (p.air % AIRLINES.length) + s.nose / 100], i * 4);
    im.setMatrixAt(
      i,
      M.compose(new THREE.Vector3(p.x, p.y, p.z), Q.setFromAxisAngle(U, -p.hdg), new THREE.Vector3(1, 1, 1)),
    );
  });
  for (const k of Object.keys(at) as (keyof typeof at)[])
    g.setAttribute(k, new THREE.InstancedBufferAttribute(data[k], at[k]));
  im.computeBoundingSphere();
  return im;
}
export const AIRLINE_COUNT = AIRLINES.length;
