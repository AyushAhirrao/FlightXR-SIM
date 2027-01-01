// Cars, vans, buses and the machines of the apron. Bodies are lofted from cross-sections, as a coachbuilder would draw them: curved
// sides, a cabin that narrows towards the roof, glass between real pillars, wheels in dark arches. Paint mirrors the sky.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { sky } from '../mood';
import { mirrors } from '../probe';

/** What a surface is; read by the shader. */
const PAINT = 0,
  GLASS = 1,
  RUBBER = 2,
  METAL = 3,
  HEAD = 4,
  TAIL = 5,
  PLAIN = 6,
  BEACON = 7;

export type VehicleKind =
  'sedan' | 'suv' | 'van' | 'bus' | 'truck' | 'tug' | 'bags' | 'belt' | 'fuel' | 'food' | 'cones';

/** Cross-section: along, half width, sill, belt line, roof, half width of the roof. Front at -z. */
type Section = [z: number, w: number, y0: number, belt: number, roof: number, rw: number];
/** glass of the piece that begins at a section: s side windows, t across the top (windscreen, rear window), b both */
type Panes = Record<number, 's' | 't' | 'b'>;

function finish(g: THREE.BufferGeometry, kind: number, colour: number) {
  const n = g.attributes.position.count,
    c = new THREE.Color(colour),
    col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(col, i * 3);
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('kind', new THREE.BufferAttribute(new Float32Array(n).fill(kind), 1));
  return g.index ? g.toNonIndexed() : g;
}
function body(s: Section[], panes: Panes, colour = 0xffffff, paint = PAINT): THREE.BufferGeometry[] {
  // right half of a section, from the floor to the roof
  const half = ([, w, y0, belt, roof, rw]: Section): [number, number][] => [
      [0, y0],
      [w * 0.9, y0],
      [w * 0.985, y0 + 0.1],
      [w, y0 + (belt - y0) * 0.45],
      [w * 0.985, belt - 0.05],
      [w * 0.955, belt],
      [rw + (w * 0.955 - rw) * 0.1, roof - 0.09],
      [rw * 0.88, roof - 0.012],
      [rw * 0.45, roof + 0.012],
      [0, roof + 0.016],
    ],
    rings = s.map((q) => {
      const h = half(q);
      return [
        ...h.map(([x, y]) => [x, y, q[0]]),
        ...h
          .slice(1, -1)
          .reverse()
          .map(([x, y]) => [-x, y, q[0]]),
      ];
    }),
    n = rings[0].length,
    P = rings.flat(2),
    I: number[] = [];
  for (let j = 0; j < rings.length - 1; j++)
    for (let i = 0; i < n; i++) {
      const a = j * n + i,
        b = j * n + ((i + 1) % n);
      I.push(a, b, a + n, b, b + n, a + n);
    }
  for (const [j, turn] of [
    [0, 1],
    [rings.length - 1, 0],
  ]) {
    const c = P.length / 3,
      r = rings[j];
    P.push(
      0,
      r.reduce((v, p) => v + p[1] / n, 0),
      r[0][2],
    );
    for (let i = 0; i < n; i++) {
      const a = j * n + i,
        b = j * n + ((i + 1) % n);
      I.push(...(turn ? [b, a, c] : [a, b, c]));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  // sort the faces into paint and glass; both keep the smooth normals of the whole body
  const out: [number[], number[]] = [[], []],
    top = n / 2;
  for (let j = 0; j < rings.length - 1; j++)
    for (let i = 0; i < n; i++) {
      const at = (j * n + i) * 6,
        h = i < top ? i : n - 1 - i, // the same strip on both sides
        k = panes[j],
        glass = (k === 's' && h === 5) || (k === 't' && h >= 6) || (k === 'b' && h >= 5);
      out[glass ? 1 : 0].push(...I.slice(at, at + 6));
    }
  out[0].push(...I.slice((rings.length - 1) * n * 6));
  return out.flatMap((ix, k) => {
    if (!ix.length) return [];
    const q = g.clone();
    q.setIndex(ix);
    return [finish(q, k ? GLASS : paint, k ? 0x0b0f13 : colour)];
  });
}
const box = (
  w: number,
  h: number,
  l: number,
  x: number,
  y: number,
  z: number,
  colour: number,
  kind = PLAIN,
  r = 0.06,
  tilt = 0,
) => {
  const big = Math.max(w, h, l) > 1.2 && Math.min(w, h, l) > 0.2,
    // rounded edges only where they can be seen
    g = big
      ? new RoundedBoxGeometry(w, h, l, 1, Math.min(r, w / 2.1, h / 2.1, l / 2.1))
      : new THREE.BoxGeometry(w, h, l);
  if (tilt) g.rotateX(tilt);
  return finish(g.translate(x, y + h / 2, z), kind, colour);
};
/** A wheel on each side, in its arch. */
const axle = (x: number, z: number, r: number, w = 0.23, arch = true) =>
  [-1, 1].flatMap((s) => [
    finish(
      new THREE.CylinderGeometry(r, r, w, 16).rotateZ(Math.PI / 2).translate(s * (x + 0.05 - w / 2), r, z),
      RUBBER,
      0x101011,
    ),
    finish(
      new THREE.CylinderGeometry(r * 0.62, r * 0.55, 0.03, 14)
        .rotateZ((s * -Math.PI) / 2)
        .translate(s * (x + 0.056), r, z),
      METAL,
      0x9a9da0,
    ),
    ...(arch
      ? [
          finish(
            new THREE.CylinderGeometry(r * 1.15, r * 1.15, w * 0.9, 16, 1, false)
              .rotateZ(Math.PI / 2)
              .translate(s * (x + 0.022 - w * 0.45), r * 1.06, z),
            RUBBER,
            0x050506,
          ),
        ]
      : []),
  ]);
const lamp = (x: number, y: number, z: number, w: number, h: number, kind: number) =>
  [-1, 1].map((s) =>
    finish(
      new THREE.BoxGeometry(w, h, 0.08).translate(s * x, y, z),
      kind,
      kind === HEAD ? 0xe9edf0 : kind === TAIL ? 0x6d0a08 : 0xd9851a,
    ),
  );

const MAKE: Record<VehicleKind, () => THREE.BufferGeometry[]> = {
  sedan: () => [
    ...body(
      [
        [-2.32, 0.6, 0.36, 0.56, 0.6, 0.5],
        [-2.2, 0.82, 0.22, 0.66, 0.72, 0.7],
        [-1.6, 0.9, 0.2, 0.8, 0.88, 0.72],
        [-0.95, 0.91, 0.2, 0.9, 0.97, 0.7],
        [-0.28, 0.915, 0.2, 0.93, 1.39, 0.57],
        [0.3, 0.915, 0.2, 0.94, 1.44, 0.58],
        [0.37, 0.915, 0.2, 0.94, 1.44, 0.58],
        [0.95, 0.91, 0.2, 0.95, 1.38, 0.57],
        [1.6, 0.9, 0.22, 0.97, 1.05, 0.66],
        [2.15, 0.84, 0.26, 0.93, 1.0, 0.64],
        [2.3, 0.66, 0.36, 0.66, 0.72, 0.52],
      ],
      { 3: 'b', 4: 's', 6: 's', 7: 'b' },
    ),
    ...axle(0.9, -1.4, 0.32),
    ...axle(0.9, 1.35, 0.32),
    ...lamp(0.62, 0.64, -2.2, 0.34, 0.12, HEAD),
    ...lamp(0.64, 0.82, 2.2, 0.3, 0.13, TAIL),
  ],
  suv: () => [
    ...body(
      [
        [-2.3, 0.68, 0.42, 0.72, 0.8, 0.6],
        [-2.18, 0.88, 0.3, 0.86, 0.96, 0.78],
        [-1.5, 0.95, 0.27, 1.02, 1.1, 0.8],
        [-0.95, 0.96, 0.27, 1.07, 1.15, 0.78],
        [-0.4, 0.96, 0.27, 1.09, 1.64, 0.67],
        [0.25, 0.96, 0.27, 1.1, 1.7, 0.68],
        [0.33, 0.96, 0.27, 1.1, 1.7, 0.68],
        [1.15, 0.96, 0.27, 1.11, 1.69, 0.67],
        [1.23, 0.96, 0.27, 1.11, 1.68, 0.67],
        [1.85, 0.94, 0.3, 1.12, 1.6, 0.64],
        [2.2, 0.9, 0.34, 1.02, 1.1, 0.74],
        [2.32, 0.78, 0.44, 0.8, 0.86, 0.64],
      ],
      { 3: 'b', 4: 's', 6: 's', 8: 's', 9: 'b' },
    ),
    ...axle(0.95, -1.42, 0.37, 0.25),
    ...axle(0.95, 1.4, 0.37, 0.25),
    ...lamp(0.68, 0.86, -2.17, 0.34, 0.14, HEAD),
    ...lamp(0.78, 1.02, 2.2, 0.16, 0.3, TAIL),
  ],
  van: () => [
    ...body(
      [
        [-2.72, 0.8, 0.42, 0.8, 0.9, 0.7],
        [-2.62, 0.96, 0.32, 1.0, 1.08, 0.84],
        [-2.05, 1.0, 0.3, 1.2, 1.28, 0.86],
        [-1.3, 1.01, 0.3, 1.24, 2.2, 0.82],
        [-0.35, 1.01, 0.3, 1.24, 2.36, 0.84],
        [-0.25, 1.01, 0.3, 1.24, 2.37, 0.84],
        [2.5, 1.01, 0.3, 1.24, 2.37, 0.84],
        [2.72, 0.95, 0.36, 1.2, 2.26, 0.78],
      ],
      { 2: 'b', 3: 's' },
    ),
    ...axle(1.0, -1.7, 0.36, 0.25),
    ...axle(1.0, 1.6, 0.36, 0.25),
    ...lamp(0.76, 0.96, -2.6, 0.26, 0.22, HEAD),
    ...lamp(0.88, 1.1, 2.68, 0.1, 0.42, TAIL),
  ],
  bus: () => [
    ...body(
      [
        [-6.3, 1.22, 0.42, 1.05, 2.9, 1.16],
        [-6.18, 1.3, 0.32, 1.1, 3.02, 1.2],
        [-5.1, 1.32, 0.3, 1.12, 3.06, 1.2],
        [-5.0, 1.32, 0.3, 1.12, 3.06, 1.2],
        [-1.9, 1.32, 0.3, 1.12, 3.06, 1.2],
        [-1.8, 1.32, 0.3, 1.12, 3.06, 1.2],
        [1.8, 1.32, 0.3, 1.12, 3.06, 1.2],
        [1.9, 1.32, 0.3, 1.12, 3.06, 1.2],
        [5.4, 1.32, 0.3, 1.12, 3.06, 1.2],
        [6.2, 1.28, 0.36, 1.12, 2.98, 1.16],
      ],
      { 1: 's', 3: 's', 5: 's', 7: 's' },
    ),
    box(2.3, 1.55, 0.08, 0, 1.2, -6.29, 0x0b0f13, GLASS, 0.03),
    box(2.5, 0.35, 1.9, 0, 3.02, 2.2, 0xb9bcbe),
    ...axle(1.3, -3.9, 0.48, 0.3),
    ...axle(1.3, 3.5, 0.48, 0.3),
    ...lamp(0.95, 0.75, -6.28, 0.36, 0.2, HEAD),
    ...lamp(1.1, 1.0, 6.22, 0.16, 0.4, TAIL),
  ],
  truck: () => [
    ...cab(-3.55, 0xffffff),
    box(2.45, 2.65, 6.1, 0, 0.98, 0.75, 0xd9dbdc, PLAIN, 0.05),
    box(0.9, 0.3, 8.4, 0, 0.62, -0.2, 0x202224),
    ...axle(1.18, -3.3, 0.48, 0.3, false),
    ...axle(1.18, 2.1, 0.48, 0.5, false),
    ...axle(1.18, 3.1, 0.48, 0.5, false),
    ...lamp(1, 0.9, 3.82, 0.2, 0.16, TAIL),
  ],
  // pushback tractor: low, wide and heavy
  tug: () => [
    ...body(
      [
        [-3.3, 1.1, 0.5, 0.85, 0.95, 1.0],
        [-3.1, 1.32, 0.34, 1.0, 1.1, 1.16],
        [2.9, 1.32, 0.34, 1.06, 1.18, 1.16],
        [3.2, 1.1, 0.5, 0.95, 1.05, 1.0],
      ],
      {},
      0xa87f22,
      PLAIN,
    ),
    ...body(
      [
        [-2.9, 0.62, 1.0, 1.36, 1.44, 0.56],
        [-2.55, 0.72, 1.0, 1.4, 2.2, 0.6],
        [-1.35, 0.72, 1.0, 1.4, 2.26, 0.6],
        [-1.15, 0.68, 1.0, 1.4, 2.16, 0.56],
      ],
      { 0: 'b', 1: 's', 2: 'b' },
      0xc9ccce,
      PLAIN,
    ).map((g) => g.translate(-0.45, 0, 0)),
    box(1.9, 0.32, 2.6, 0, 1.1, 1.4, 0x9c7416),
    box(1.5, 0.05, 1.9, 0, 1.43, 1.4, 0x2a2c2e),
    box(0.14, 0.14, 4.5, 0, 0.6, -5.3, 0x8c2f20, PLAIN, 0.05),
    box(0.9, 0.1, 0.14, 0, 0.62, -7.3, 0x3a3c3e),
    box(0.16, 0.16, 0.16, -0.45, 2.24, -2, 0xd9851a, BEACON),
    ...axle(1.3, -2, 0.55, 0.42),
    ...axle(1.3, 1.9, 0.55, 0.42),
    ...lamp(0.95, 0.82, -3.22, 0.24, 0.14, HEAD),
    ...lamp(0.95, 0.85, 3.14, 0.2, 0.12, TAIL),
  ],
  bags: () => [
    ...body(
      [
        [-1.35, 0.5, 0.4, 0.66, 0.72, 0.45],
        [-1.2, 0.64, 0.28, 0.78, 0.84, 0.56],
        [-0.25, 0.66, 0.26, 0.84, 0.9, 0.56],
        [1.2, 0.64, 0.28, 0.66, 0.72, 0.56],
      ],
      {},
      0x2b3a4a,
      PLAIN,
    ),
    box(0.5, 0.5, 0.14, 0.05, 0.72, 0.62, 0x1b1d1f),
    box(0.5, 0.12, 0.45, 0.05, 0.66, 0.36, 0x1b1d1f),
    box(0.05, 0.95, 0.05, -0.52, 0.8, 0.75, 0x2b2d2f, PLAIN, 0.02),
    box(0.05, 0.95, 0.05, 0.52, 0.8, 0.75, 0x2b2d2f, PLAIN, 0.02),
    box(1.25, 0.05, 1.4, 0, 1.75, 0.2, 0xc9cccd),
    ...axle(0.66, -0.85, 0.27, 0.18, false),
    ...axle(0.66, 0.8, 0.27, 0.18, false),
    ...[3.05, 6.3].flatMap((z, i) => [
      box(1.6, 0.12, 2.75, 0, 0.5, z, 0x4d5154),
      box(1.62, 0.06, 2.8, 0, 2.02, z, 0xa9adb0),
      ...[-0.76, 0.76].flatMap((x) =>
        [-1.3, 1.3].map((d) => box(0.05, 1.45, 0.05, x, 0.6, z + d, 0x6e7376, PLAIN, 0.02)),
      ),
      // suitcases, none like the other
      ...Array.from({ length: 11 }, (_, k) => {
        const h = (q: number) => Math.abs(Math.sin((k + 1) * 12.9 + i * 7.1 + q * 78.2)) % 1;
        return box(
          0.42 + h(1) * 0.25,
          0.26 + h(2) * 0.2,
          0.55 + h(3) * 0.3,
          -0.45 + (k % 3) * 0.45,
          0.62 + Math.floor(k / 6) * 0.42,
          z - 0.95 + (k % 6 >= 3 ? 1 : 0.1) + h(5) * 0.3,
          [0x23272c, 0x3b2a22, 0x1f2f45, 0x4b1f22, 0x50534d, 0x2c3b32][Math.floor(h(4) * 6)],
        );
      }),
      box(0.06, 0.06, 1.1, 0, 0.42, z - 1.8, 0x2b2d2f, PLAIN, 0.02),
      ...axle(0.74, z - 0.95, 0.22, 0.14, false),
      ...axle(0.74, z + 0.95, 0.22, 0.14, false),
    ]),
    ...lamp(0.4, 0.6, -1.3, 0.16, 0.1, HEAD),
  ],
  belt: () => [
    ...body(
      [
        [-2.1, 0.8, 0.4, 0.72, 0.8, 0.7],
        [-1.9, 0.98, 0.3, 0.86, 0.94, 0.86],
        [2.2, 0.98, 0.3, 0.86, 0.94, 0.86],
        [2.4, 0.84, 0.4, 0.78, 0.84, 0.7],
      ],
      {},
      0xb9bdc0,
      PLAIN,
    ),
    box(0.5, 0.5, 0.14, -0.6, 0.95, 1.5, 0x1b1d1f),
    box(0.95, 0.16, 7.6, 0.35, 1.45, -0.4, 0x6b6f72, PLAIN, 0.03, 0.25),
    box(0.72, 0.04, 7.5, 0.35, 1.6, -0.4, 0x141516, PLAIN, 0.01, 0.25),
    ...[-0.14, 0.84].map((x) => box(0.04, 0.1, 7.5, x, 1.66, -0.4, 0xa98a22, PLAIN, 0.02, 0.25)),
    ...axle(0.95, -1.2, 0.36, 0.24),
    ...axle(0.95, 1.5, 0.36, 0.24),
  ],
  fuel: () => [
    ...cab(-4, 0xe6e8e9),
    finish(
      new THREE.CapsuleGeometry(1.06, 5.3, 8, 22)
        .rotateX(Math.PI / 2)
        .scale(1.14, 0.92, 1)
        .translate(0, 2.02, 1.2),
      METAL,
      0xc6c9cb,
    ),
    box(0.7, 0.14, 6, 0, 2.94, 1.2, 0x55595c),
    box(2.4, 0.5, 1.6, 0, 0.75, 1.2, 0x8f9396),
    box(0.9, 0.3, 9.4, 0, 0.72, 0, 0x202224),
    ...axle(1.18, -3.75, 0.5, 0.3, false),
    ...axle(1.18, 2.7, 0.5, 0.5, false),
    ...axle(1.18, 3.8, 0.5, 0.5, false),
    box(0.3, 0.14, 0.2, 0, 2.75, -4.3, 0xd9851a, BEACON),
    ...lamp(1, 0.9, 4.7, 0.2, 0.16, TAIL),
  ],
  food: () => [
    ...cab(-3.3, 0xe6e8e9),
    box(2.5, 2.35, 5.5, 0, 1.3, 1.15, 0xd5d8da, PLAIN, 0.05),
    box(2.52, 0.34, 5.52, 0, 2.7, 1.15, 0x7d2b25, PLAIN, 0.03),
    box(2.2, 0.06, 1.1, 0, 3.62, -2, 0x8f9396),
    ...[-0.9, 0.9].flatMap((x) => [
      box(0.09, 0.12, 4.6, x, 0.95, 1.1, 0x6b6f72, PLAIN, 0.02, 0.1),
      box(0.09, 0.12, 4.6, x, 0.95, 1.1, 0x6b6f72, PLAIN, 0.02, -0.1),
    ]),
    box(0.9, 0.3, 7.8, 0, 0.62, 0, 0x202224),
    ...axle(1.18, -3.05, 0.48, 0.3, false),
    ...axle(1.18, 2.4, 0.48, 0.5, false),
  ],
  cones: () => [
    finish(new THREE.ConeGeometry(0.13, 0.66, 12).translate(0, 0.37, 0), PLAIN, 0xb5471c),
    finish(new THREE.CylinderGeometry(0.062, 0.088, 0.12, 12).translate(0, 0.4, 0), PLAIN, 0xd8d9d9),
    box(0.36, 0.04, 0.36, 0, 0, 0, 0x1a1b1c),
  ],
};
/** Truck cab over its engine, its middle at z. */
function cab(z: number, colour: number) {
  return [
    ...body(
      [
        [z - 0.98, 1.08, 0.5, 1.3, 1.4, 1.0],
        [z - 0.9, 1.2, 0.42, 1.36, 1.5, 1.06],
        [z - 0.72, 1.22, 0.4, 1.38, 2.55, 1.04],
        [z + 0.25, 1.22, 0.4, 1.38, 2.66, 1.05],
        [z + 0.9, 1.2, 0.42, 1.38, 2.62, 1.04],
      ],
      { 1: 'b', 2: 's' },
      colour,
    ),
    ...lamp(0.9, 0.8, z - 0.95, 0.3, 0.18, HEAD),
    ...[-1, 1].map((s) => box(0.08, 0.5, 0.22, s * 1.36, 1.55, z - 0.72, 0x1a1b1c)),
  ];
}
const done = new Map<VehicleKind, THREE.BufferGeometry>();
export function vehicleGeometry(k: VehicleKind) {
  let g = done.get(k);
  if (!g) {
    g = mergeVertices(mergeGeometries(MAKE[k]()), 1e-3);
    g.computeBoundingSphere();
    done.set(k, g);
  }
  return g;
}
/** Width and length on the ground, for the shadow under it. */
const SIZE: Record<VehicleKind, [number, number, number]> = {
  sedan: [2.1, 4.9, 0],
  suv: [2.25, 5, 0],
  van: [2.35, 5.8, 0],
  bus: [3.1, 13, 0],
  truck: [2.9, 9.3, 0],
  tug: [3, 7, 0],
  bags: [1.9, 9.6, 3.1],
  belt: [2.3, 7.4, 0],
  fuel: [2.9, 10.4, 0],
  food: [2.9, 8.9, 0.3],
  cones: [0.5, 0.5, 0],
};
let blobG: THREE.BufferGeometry, blobM: THREE.MeshBasicMaterial;
/** Soft dark patches under vehicles: what makes them stand on the ground instead of floating over it. */
export function blobs(n: number) {
  if (!blobM) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = '#000';
    g.fillRect(0, 0, 64, 64);
    g.filter = 'blur(5px)';
    g.fillStyle = '#fff';
    g.fillRect(11, 9, 42, 46);
    blobG = new THREE.PlaneGeometry(1.35, 1.25).rotateX(-Math.PI / 2);
    blobM = new THREE.MeshBasicMaterial({
      color: 0x04060a,
      alphaMap: new THREE.CanvasTexture(c),
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -24,
    });
  }
  const im = new THREE.InstancedMesh(blobG, blobM, n);
  im.renderOrder = 2;
  return im;
}
const S = new THREE.Vector3(),
  T = new THREE.Vector3();
/** Place of the shadow of a vehicle that stands at `m`. */
export function blobAt(k: VehicleKind, m: THREE.Matrix4, out: THREE.Matrix4) {
  const [w, l, z] = SIZE[k];
  return out
    .copy(m)
    .multiply(new THREE.Matrix4().makeTranslation(T.set(0, 0.03, z)))
    .scale(S.set(w, 1, l));
}
/** Paint of ordinary cars: mostly white, silver, grey and black, as on any car park. */
export const PAINTS = [
  0xd9dadb, 0xe4e4e2, 0xa9adb0, 0x8b9094, 0x5a5e62, 0x1b1d1f, 0x101112, 0x1a2431, 0x451517, 0x2c3430, 0x50483c,
  0x223446,
];

let mat: THREE.MeshStandardMaterial;
/** Painted metal, glass, rubber and lamps in one material; an instance colour goes on painted parts only. */
export function kitMaterial(env: THREE.Texture | null) {
  if (mat) return mat;
  mat = mirrors(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, envMap: env }), 1);
  mat.customProgramCacheKey = () => 'kit';
  mat.onBeforeCompile = (s) => {
    s.uniforms.uNight = sky.night;
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float kind; flat varying float vKind; varying float vTall;',
      )
      .replace(
        '#include <color_vertex>',
        '#include <color_vertex>\nvKind = kind; vTall = position.y;\nif (kind > 0.5) vColor.rgb = color;',
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nflat varying float vKind; varying float vTall; uniform float uNight;',
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float K = floor(vKind + 0.5);
        // road dust from the sills down, and the darkness under any vehicle
        if (K == 0.0 || K == 6.0) { float low = smoothstep(0.75, 0.25, vTall); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.145, 0.12), low * 0.28) * (1.0 - 0.45 * smoothstep(0.42, 0.12, vTall)); }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        'float roughnessFactor = K == 0.0 ? 0.24 : K == 1.0 ? 0.06 : K == 2.0 ? 0.9 : K == 3.0 ? 0.35 : K == 6.0 ? 0.55 : 0.2;',
      )
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = K == 3.0 ? 0.8 : 0.0;')
      .replace(
        '#include <emissivemap_fragment>',
        `totalEmissiveRadiance += uNight * (K == 4.0 ? vec3(6.0, 5.6, 4.8) : K == 5.0 ? vec3(2.2, 0.06, 0.03) : K == 7.0 ? vec3(3.0, 1.2, 0.1) : diffuseColor.rgb * vec3(0.26, 0.235, 0.19));`,
      );
  };
  return mat;
}
