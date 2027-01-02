// Exterior of the aircraft and the cabin shell, built to Cessna 172S dimensions (span 11 m, length 8.3 m).
// The fuselage is one loft; windows, seals, panel lines and paint are signed-distance shapes evaluated in the shader,
// so the same openings are cut in the outer skin, the cabin liner and the glass.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fromStation } from '../sim/c172';
import { polish, ripple } from '../world/probe';
import { worn } from '../world/surface';
import { glassMaterial } from './glass';
import { EYE } from './layout';

/** [z, half width, bottom y, top y, squareness] nose to tail */
const SECTIONS: [number, number, number, number, number][] = [
  [-2.02, 0.3, -0.52, -0.02, 2.4],
  [-1.98, 0.38, -0.6, 0.03, 2.6],
  [-1.8, 0.43, -0.67, 0.08, 2.9],
  [-1.45, 0.48, -0.72, 0.13, 3.2],
  [-1.13, 0.515, -0.75, 0.175, 3.6],
  [-0.88, 0.535, -0.76, 0.215, 4],
  [-0.36, 0.55, -0.77, 0.655, 4.6],
  [-0.2, 0.55, -0.77, 0.69, 4.8],
  [0.4, 0.55, -0.76, 0.7, 4.8],
  [0.95, 0.535, -0.72, 0.69, 4.4],
  [1.45, 0.48, -0.65, 0.63, 3.8],
  [2.15, 0.37, -0.52, 0.3, 3],
  [3.2, 0.24, -0.33, 0.24, 2.5],
  [4.3, 0.13, -0.15, 0.2, 2.2],
  [5.35, 0.05, 0.0, 0.16, 2],
];

function sectionAt(z: number) {
  const s = SECTIONS;
  let i = 0;
  while (i < s.length - 2 && z > s[i + 1][0]) i++;
  const f = Math.min(1, Math.max(0, (z - s[i][0]) / (s[i + 1][0] - s[i][0])));
  // smooth everywhere except along the flat windshield and rear window
  const flat = (z > -0.88 && z < -0.36) || (z > 1.45 && z < 2.15);
  const g = flat ? f : f * f * (3 - 2 * f) * 0.5 + f * 0.5;
  return s[i].map((v, k) => v + (s[i + 1][k] - v) * g) as [number, number, number, number, number];
}

export function loft(z0: number, z1: number, inset = 0, around = 56, dz = 0.045) {
  const zs: number[] = [z0];
  for (let z = z0 + dz; z < z1 - 1e-4; z += dz + Math.max(0, z - 1.6) * 0.04) zs.push(z);
  for (const s of SECTIONS) if (s[0] > z0 && s[0] < z1 && !zs.some((z) => Math.abs(z - s[0]) < 0.004)) zs.push(s[0]);
  zs.push(z1);
  zs.sort((a, b) => a - b);
  const P: number[] = [],
    I: number[] = [];
  for (const z of zs) {
    const [, hw, y0, y1, n] = sectionAt(z),
      cy = (y0 + y1) / 2,
      hh = (y1 - y0) / 2 - inset;
    for (let i = 0; i <= around; i++) {
      const a = (i / around) * Math.PI * 2 - Math.PI / 2,
        c = Math.cos(a),
        s = Math.sin(a),
        // the cabin narrows towards the roof
        taper = 1 - 0.1 * Math.max(0, s) * (z > -0.9 && z < 1.6 ? 1 : 0.4);
      P.push(
        Math.sign(c) * Math.pow(Math.abs(c), 2 / n) * (hw - inset) * taper,
        cy + Math.sign(s) * Math.pow(Math.abs(s), 2 / n) * hh,
        z,
      );
    }
  }
  const w = around + 1;
  for (let j = 0; j < zs.length - 1; j++)
    for (let i = 0; i < around; i++) {
      const a = j * w + i;
      I.push(a, a + 1, a + w, a + 1, a + w + 1, a + w);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  // weld the seam normals
  const nA = g.attributes.normal;
  for (let j = 0; j < zs.length; j++) {
    const a = j * w,
      b = a + around,
      x = nA.getX(a) + nA.getX(b),
      y = nA.getY(a) + nA.getY(b),
      z = nA.getZ(a) + nA.getZ(b),
      l = Math.hypot(x, y, z);
    nA.setXYZ(a, x / l, y / l, z / l);
    nA.setXYZ(b, x / l, y / l, z / l);
  }
  return g;
}

export const WINDOW_GLSL = /* glsl */ `
  varying vec3 vB;
  float edge(vec2 p, vec2 a, vec2 b) { vec2 d = normalize(b - a); return dot(p - a, vec2(d.y, -d.x)); }
  float quad(vec2 p, vec2 a, vec2 b, vec2 c, vec2 d, float r) {
    vec4 e = vec4(edge(p, a, b), edge(p, b, c), edge(p, c, d), edge(p, d, a)) + r;
    vec4 q = max(e, 0.0); float m = max(max(e.x, e.y), max(e.z, e.w));
    return min(m, 0.0) + length(q) - r;
  }
  float roof(float z) { return z < -0.36 ? mix(0.215, 0.655, clamp((z + 0.88) / 0.52, 0.0, 1.0)) : mix(0.63, 0.3, clamp((z - 1.45) / 0.7, 0.0, 1.0)); }
  // signed distance to the nearest window opening (negative = glass)
  float windows(vec3 p) {
    vec2 s = vec2(p.z, p.y);
    float side = max(0.3 - abs(p.x), quad(s, vec2(-0.735, 0.085), vec2(0.30, 0.08), vec2(0.30, 0.555), vec2(-0.29, 0.57), 0.06));
    side = min(side, max(0.3 - abs(p.x), quad(s, vec2(0.42, 0.09), vec2(1.32, 0.13), vec2(1.10, 0.50), vec2(0.42, 0.54), 0.08)));
    vec3 fe = vec3(roof(p.z) - 0.15 - p.y, abs(p.x) - 0.505, abs(p.z + 0.615) - 0.232) + 0.07;
    float front = min(max(fe.x, max(fe.y, fe.z)), 0.0) + length(max(fe, 0.0)) - 0.07;
    vec3 re = vec3(roof(p.z) - 0.12 - p.y, abs(p.x) - 0.40, abs(p.z - 1.78) - 0.28) + 0.06;
    float rear = min(max(re.x, max(re.y, re.z)), 0.0) + length(max(re, 0.0)) - 0.06;
    return min(side, min(front, rear));
  }
  // the wing carries through above the cabin; this removes the part that would hang below the headliner
  bool insideCabin(vec3 p) {
    if (p.z < -0.88 || p.z > 1.4) return false;
    float top = p.z < -0.36 ? mix(0.215, 0.655, (p.z + 0.88) / 0.52) : mix(0.655, 0.695, clamp((p.z + 0.36) / 0.2, 0.0, 1.0));
    float cy = (top - 0.765) * 0.5, s = (p.y - cy) / ((top + 0.765) * 0.5 - 0.012);
    if (s <= 0.0 || s >= 1.0) return false;
    float e = pow(s, 4.8);
    return abs(p.x) < pow(1.0 - e, 1.0 / 4.8) * 0.535 * (1.0 - 0.1 * sqrt(e));
  }
  float line1(float d, float w) { return 1.0 - smoothstep(w, w + max(fwidth(d), 0.0006), abs(d)); }
`;

function shellMaterial(m: THREE.MeshStandardMaterial, key: string, body: string) {
  m.customProgramCacheKey = () => key;
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vB;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvB = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\n' + WINDOW_GLSL)
      .replace('#include <clearcoat_normal_fragment_begin>', ripple('vB'))
      .replace('#include <lights_physical_fragment>', polish)
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + body);
  };
  return m;
}

const PAINT = /* glsl */ `
  float w = windows(vB);
  if (w < 0.0) discard;
  vec3 white = vec3(0.86, 0.865, 0.86), navy = vec3(0.012, 0.035, 0.12), gold = vec3(0.50, 0.30, 0.04);
  // sweeping stripes along the side, lower at the nose
  float t = clamp((vB.z + 2.0) / 7.2, 0.0, 1.0);
  float sy = vB.y + 0.30 - 0.34 * t - 0.10 * sin(t * 3.1);
  float aa = max(fwidth(vB.y), 0.001);
  float taper = 1.0 - 0.75 * t;
  vec3 col = mix(white, navy, 1.0 - smoothstep(0.085 * taper, 0.085 * taper + aa, abs(sy)));
  col = mix(col, gold, 1.0 - smoothstep(0.016, 0.016 + aa, abs(sy - 0.125 * taper - 0.01)));
  col = mix(col, navy, 1.0 - smoothstep(0.012, 0.012 + aa, abs(sy + 0.125 * taper + 0.005)));
  if (vB.y < -0.62 + 0.45 * t && vB.z < 4.0) col = mix(col, white * 0.93, 0.7);
  // panel lines: cowl, firewall, doors, tail cone skins
  float seam = 0.0;
  seam = max(seam, line1(vB.z + 1.13, 0.002)); seam = max(seam, line1(vB.z - 1.45, 0.0015));
  seam = max(seam, line1(vB.z - 2.3, 0.0015)); seam = max(seam, line1(vB.z - 3.2, 0.0015)); seam = max(seam, line1(vB.z - 4.2, 0.0015));
  if (vB.z < -1.13) seam = max(seam, line1(vB.y + 0.2, 0.002));
  float door = quad(vec2(vB.z, vB.y), vec2(-0.77, -0.56), vec2(0.36, -0.56), vec2(0.36, 0.60), vec2(-0.31, 0.61), 0.09);
  if (abs(vB.x) > 0.3) seam = max(seam, line1(door, 0.003));
  // rivet rows next to the seams
  float rz = min(min(abs(vB.z - 1.47), abs(vB.z - 2.32)), min(abs(vB.z - 3.22), min(abs(vB.z - 4.22), abs(vB.z + 1.11))));
  float rv = (1.0 - smoothstep(0.003, 0.0045, length(vec2(rz, mod(vB.y, 0.03) - 0.015)))) * (1.0 - smoothstep(0.0015, 0.004, fwidth(vB.y)));
  col *= 1.0 - 0.65 * seam - 0.22 * rv;
  col = mix(vec3(0.012), col, smoothstep(0.008, 0.011, w)); // rubber window seal
  col *= mix(0.86, 1.0, smoothstep(-0.8, -0.3, vB.y)); // road film on the belly
  diffuseColor.rgb = col;
`;
const LINER = /* glsl */ `
  float w = windows(vB);
  if (w < -0.004) discard;
  vec3 head = vec3(0.56, 0.54, 0.50), low = vec3(0.36, 0.345, 0.32);
  float up = smoothstep(0.045, 0.055, vB.y);
  vec3 col = mix(low, head, up) * (0.75 + 0.5 * diffuseColor.g);
  float door = quad(vec2(vB.z, vB.y), vec2(-0.77, -0.56), vec2(0.36, -0.56), vec2(0.36, 0.60), vec2(-0.31, 0.61), 0.09);
  if (abs(vB.x) > 0.3) col *= 1.0 - 0.75 * line1(door, 0.004);
  col *= 1.0 - 0.45 * line1(vB.y - 0.05, 0.002);
  col = mix(vec3(0.02), col, smoothstep(0.006, 0.009, w));
  if (vB.z < -0.78) col *= 0.25;
  diffuseColor.rgb = col;
`;

/** Wing-like surface between two chord sections, keeping only chord fractions [f0, f1] (for flaps, ailerons, tail). */
export function airfoil(
  a: { x: number; y: number; le: number; c: number },
  b: { x: number; y: number; le: number; c: number },
  f0: number,
  f1: number,
  thick = 0.12,
  camber = 0.02,
  vertical = false,
) {
  const N = 14,
    S = 6;
  const prof = (f: number) => {
    const t = 5 * thick * (0.2969 * Math.sqrt(f) - 0.126 * f - 0.3516 * f * f + 0.2843 * f ** 3 - 0.1036 * f ** 4);
    const p = 0.4,
      cm = f < p ? (camber / (p * p)) * (2 * p * f - f * f) : (camber / (1 - p) ** 2) * (1 - 2 * p + 2 * p * f - f * f);
    return [cm + t, cm - t];
  };
  const ring: [number, number][] = [];
  for (let i = 0; i <= N; i++) {
    const f = f0 + (f1 - f0) * (1 - Math.cos((i / N) * Math.PI)) * 0.5;
    ring.push([f, prof(f)[0]]);
  }
  for (let i = N; i >= 0; i--) {
    const f = f0 + (f1 - f0) * (1 - Math.cos((i / N) * Math.PI)) * 0.5;
    ring.push([f, prof(f)[1]]);
  }
  const P: number[] = [],
    I: number[] = [],
    R = ring.length;
  const put = (s: number, f: number, t: number) => {
    const c = a.c + (b.c - a.c) * s,
      x = a.x + (b.x - a.x) * s,
      y = a.y + (b.y - a.y) * s,
      z = a.le + (b.le - a.le) * s + f * c;
    if (vertical) P.push(t * c, y, z);
    else P.push(x, y + t * c, z);
  };
  for (let j = 0; j <= S; j++) for (const [f, t] of ring) put(j / S, f, t);
  for (let j = 0; j < S; j++)
    for (let i = 0; i < R; i++) {
      const p = j * R + i,
        q = j * R + ((i + 1) % R);
      I.push(p, q, p + R, q, q + R, p + R);
    }
  for (const j of [0, S]) {
    const base = P.length / 3;
    for (const [f, t] of ring) put(j / S, f, t);
    for (let i = 1; i < R - 1; i++)
      if (j) I.push(base, base + i, base + i + 1);
      else I.push(base, base + i + 1, base + i);
  }
  let g: THREE.BufferGeometry = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setIndex(I);
  g = g.toNonIndexed();
  g.computeVertexNormals();
  // smooth along the chord, crisp at the edges
  const nA = g.attributes.normal,
    pA = g.attributes.position,
    acc = new Map<string, THREE.Vector3[]>();
  const key = (i: number) => `${pA.getX(i).toFixed(4)},${pA.getY(i).toFixed(4)},${pA.getZ(i).toFixed(4)}`;
  for (let i = 0; i < pA.count; i++) {
    const n = new THREE.Vector3().fromBufferAttribute(nA, i),
      l = acc.get(key(i));
    if (l) l.push(n);
    else acc.set(key(i), [n]);
  }
  for (let i = 0; i < pA.count; i++) {
    const n = new THREE.Vector3().fromBufferAttribute(nA, i),
      s = new THREE.Vector3();
    for (const m of acc.get(key(i))) if (m.dot(n) > 0.6) s.add(m);
    s.normalize();
    nA.setXYZ(i, s.x, s.y, s.z);
  }
  return g;
}

/** A control surface hinged at its leading edge. */
export function hinged(geo: THREE.BufferGeometry, mat: THREE.Material, h0: THREE.Vector3, h1: THREE.Vector3) {
  const outer = new THREE.Group(),
    inner = new THREE.Group();
  outer.position.copy(h0);
  outer.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), h1.clone().sub(h0).normalize());
  const inv = new THREE.Matrix4().compose(outer.position, outer.quaternion, new THREE.Vector3(1, 1, 1)).invert();
  const m = new THREE.Mesh(geo.clone().applyMatrix4(inv), mat);
  inner.add(m);
  outer.add(inner);
  return { outer, inner };
}

export interface AirframeParts {
  flapL: THREE.Object3D;
  flapR: THREE.Object3D;
  ailL: THREE.Object3D;
  ailR: THREE.Object3D;
  elevator: THREE.Object3D;
  rudder: THREE.Object3D;
  blades: THREE.Object3D;
  blur: THREE.Mesh;
  strobes: THREE.Sprite[];
  beacon: THREE.Sprite;
  navs: THREE.Sprite[];
  landing: THREE.SpotLight;
  landingGlow: THREE.Sprite;
  nose: THREE.Object3D;
  liner: THREE.Mesh;
}

export function glowSprite(color: number, size: number) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d'),
    r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, '#fff');
  r.addColorStop(0.2, 'rgba(255,255,255,.8)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  const s = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: new THREE.CanvasTexture(c),
      color,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  s.scale.setScalar(size);
  return s;
}

/** Streaks and uneven gloss of an aircraft in service. */
const USED = { dirt: 0.3, top: 0.05, high: '9.0', size: 2 };
export function buildAirframe(linerMap: THREE.Texture, linerNormal: THREE.Texture) {
  const ext = new THREE.Group(),
    glass = new THREE.Group();
  const paint = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.38,
    clearcoat: 0.8,
    clearcoatRoughness: 0.08,
    envMapIntensity: 0.7,
  });
  const white = worn(
    new THREE.MeshPhysicalMaterial({
      color: 0xdededb,
      roughness: 0.42,
      clearcoat: 0.7,
      clearcoatRoughness: 0.1,
      envMapIntensity: 0.7,
    }),
    USED,
  );
  const navy = worn(
    new THREE.MeshPhysicalMaterial({
      color: 0x0c1a3a,
      roughness: 0.4,
      clearcoat: 0.8,
      clearcoatRoughness: 0.1,
      envMapIntensity: 0.7,
    }),
    USED,
  );
  const metal = new THREE.MeshStandardMaterial({
    color: 0xc8cacd,
    metalness: 0.95,
    roughness: 0.28,
    envMapIntensity: 0.8,
  });
  const dark = new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.75, envMapIntensity: 0.4 });
  const tyre = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.92, envMapIntensity: 0.4 });
  const add = (g: THREE.BufferGeometry, m: THREE.Material, p: THREE.Object3D = ext) => {
    const o = new THREE.Mesh(g, m);
    p.add(o);
    return o;
  };

  const skin = add(loft(-2.02, 5.35), shellMaterial(paint, 'skin', PAINT));
  skin.name = 'skin';
  const lm = new THREE.MeshStandardMaterial({
    side: THREE.BackSide,
    map: linerMap,
    normalMap: linerNormal,
    roughness: 0.9,
    envMapIntensity: 0.85,
  });
  const lg = loft(-1.0, 1.9, 0.022, 64, 0.04);
  {
    const p = lg.attributes.position,
      uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) uv.set([p.getZ(i) * 4, (p.getY(i) + Math.abs(p.getX(i))) * 4], i * 2);
    lg.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  }
  const liner = add(lg, shellMaterial(lm, 'liner', LINER));
  const gl = add(
    loft(-0.95, 2.2, 0.006, 56, 0.06),
    glassMaterial({
      centre: EYE,
      radius: 0.8,
      shape: [WINDOW_GLSL.replace('varying vec3 vB;', ''), 'if (windows(vB) > 0.006) discard;'],
    }),
    glass,
  );
  gl.renderOrder = 8;

  // nose: cowl face, air inlets, spinner
  const face = new THREE.Mesh(new THREE.CircleGeometry(1, 40).rotateY(Math.PI).scale(0.3, 0.25, 1), white);
  face.position.set(0, -0.27, -2.02);
  ext.add(face);
  for (const s of [-1, 1]) {
    const inlet = add(new THREE.SphereGeometry(1, 20, 14).scale(0.105, 0.085, 0.03), dark);
    inlet.position.set(s * 0.2, -0.22, -2.02);
  }
  const scoop = add(new THREE.BoxGeometry(0.16, 0.08, 0.04), dark);
  scoop.position.set(0, -0.5, -2.0);
  const nose = new THREE.Group();
  nose.position.set(0, -0.24, -2.09);
  ext.add(nose);
  const spin = new THREE.LatheGeometry(
    Array.from({ length: 14 }, (_, i) => new THREE.Vector2(0.155 * Math.sqrt(1 - (i / 13) ** 1.8), (i / 13) * 0.27)),
    28,
  ).rotateX(-Math.PI / 2);
  const blades = new THREE.Group();
  nose.add(blades);
  add(spin, white, blades).position.z = 0.02;
  for (const s of [0, Math.PI]) {
    // twisted blade
    const P: number[] = [],
      I: number[] = [],
      C: number[] = [];
    for (let i = 0; i <= 16; i++) {
      const f = i / 16,
        r = 0.1 + f * 0.865,
        c = 0.075 * (0.7 + 1.2 * f * (1 - f) + 0.15 * (1 - f)) * (f > 0.94 ? 0.75 : 1),
        tw = Math.atan(0.55 / (r * 2 * Math.PI * 0.42 + 0.12)) + 0.05,
        k = f > 0.9 ? 0.75 : 0.03;
      for (const [u, v] of [
        [-1, 0],
        [0, 0.14],
        [1, 0],
        [0, -0.05],
      ]) {
        const px = u * c,
          pz = v * c;
        P.push(px * Math.cos(tw) - pz * Math.sin(tw), r, px * Math.sin(tw) + pz * Math.cos(tw));
        C.push(k, k, k * 0.98);
      }
      if (i)
        for (let q = 0; q < 4; q++) {
          const a = (i - 1) * 4 + q,
            b = (i - 1) * 4 + ((q + 1) % 4);
          I.push(a, b, a + 4, b, b + 4, a + 4);
        }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    g.setIndex(I);
    g.computeVertexNormals();
    add(
      g,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.45,
        side: THREE.DoubleSide,
        envMapIntensity: 0.6,
      }),
      blades,
    ).rotation.z = s;
  }
  const blur = new THREE.Mesh(
    new THREE.RingGeometry(0.16, 0.965, 64, 1),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { o: { value: 0 }, a: { value: 0 } },
      vertexShader:
        'varying vec2 p; void main(){ p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);\n#include <own_depth>\n}',
      fragmentShader: `varying vec2 p; uniform float o, a; void main(){ float r = length(p), t = atan(p.y, p.x) - a;
        float s = pow(abs(cos(t)), 6.0); float tip = smoothstep(.88,.9,r) * (1.-smoothstep(.95,.965,r));
        gl_FragColor = vec4(mix(vec3(.05), vec3(.7), tip), o * (.35 + .9 * s) * (1. - .3 * r)); }`,
    }),
  );
  blur.renderOrder = 7;
  nose.add(blur);

  // wings, flaps, ailerons
  const dih = Math.tan((1.73 * Math.PI) / 180),
    wy = 0.655,
    LE = -0.52;
  const st = (x: number) => {
    const t = Math.max(0, (Math.abs(x) - 2.5) / 2.95);
    return { x, y: wy + Math.abs(x) * dih, le: LE + 0.12 * t, c: 1.63 - 0.51 * t };
  };
  const surf = {} as AirframeParts;
  const fixed: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    const flip = (g: THREE.BufferGeometry) => (s < 0 ? mirrorX(g) : g);
    const part = (x0: number, x1: number, f0: number, f1: number) => flip(airfoil(st(x0), st(x1), f0, f1));
    fixed.push(part(0.0, 2.5, 0, 0.72), part(2.5, 5.45, 0, 0.76), part(5.2, 5.45, 0.76, 1), part(0, 0.56, 0.72, 1));
    const hp = (x: number, f: number) => {
      const q = st(x);
      return new THREE.Vector3(s * x, q.y + 0.012 * q.c, q.le + f * q.c);
    };
    const flap = hinged(part(0.58, 2.48, 0.725, 1), white, hp(0.58, 0.725), hp(2.48, 0.725)),
      ail = hinged(part(2.52, 5.18, 0.765, 1), white, hp(2.52, 0.765), hp(5.18, 0.765));
    ext.add(flap.outer, ail.outer);
    if (s < 0) {
      surf.flapL = flap.inner;
      surf.ailL = ail.inner;
    } else {
      surf.flapR = flap.inner;
      surf.ailR = ail.inner;
    }
    // wing tip, strut, main gear leg, wheel and fairing
    const tip = add(new THREE.SphereGeometry(1, 16, 20).scale(0.09, 0.062, 0.52), white);
    const te = st(5.45);
    tip.position.set(s * 5.45, te.y + 0.015, te.le + 0.47);
    const a = new THREE.Vector3(s * 0.53, -0.56, -0.02),
      b = new THREE.Vector3(s * 2.62, st(2.62).y - 0.03, LE + 0.55),
      d = b.clone().sub(a);
    const strut = add(new THREE.CylinderGeometry(1, 1, d.length(), 16).scale(0.022, 1, 0.062), white);
    strut.position.copy(a).addScaledVector(d, 0.5);
    strut.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    const wheel = new THREE.Vector3(...fromStation(58.2, s * 50, -15.5)).add(new THREE.Vector3(0, 0.215, 0));
    const leg = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(s * 0.35, -0.68, wheel.z - 0.06),
        new THREE.Vector3(s * 0.8, -0.82, wheel.z - 0.03),
        new THREE.Vector3(wheel.x - s * 0.08, wheel.y, wheel.z),
      ]),
      14,
      0.03,
      8,
    );
    add(leg, white);
    const tw = add(new THREE.TorusGeometry(0.145, 0.07, 14, 28).rotateY(Math.PI / 2), tyre);
    tw.position.copy(wheel);
    const pant = add(new THREE.SphereGeometry(1, 24, 16).scale(0.115, 0.16, 0.42), white);
    pant.position.copy(wheel).add(new THREE.Vector3(0, 0.05, 0.08));
    const step = add(new THREE.BoxGeometry(0.12, 0.015, 0.09), dark);
    step.position.set(s * 0.72, -0.78, wheel.z - 0.03);
  }
  const wingSkin = white.clone();
  wingSkin.side = THREE.DoubleSide; // the cut-out above the windshield looks into the wing
  add(mergeGeometries(fixed), shellMaterial(wingSkin, 'wing', 'if (abs(vB.x) < 0.00005 || insideCabin(vB)) discard;'));
  // nose gear
  const nw = new THREE.Vector3(...fromStation(-6.8, 0, -19.5)).add(new THREE.Vector3(0, 0.19, 0));
  add(new THREE.CylinderGeometry(0.03, 0.03, 0.62, 12), metal).position.set(0, nw.y + 0.36, nw.z + 0.02);
  add(new THREE.TorusGeometry(0.125, 0.065, 14, 26).rotateY(Math.PI / 2), tyre).position.copy(nw);
  add(new THREE.SphereGeometry(1, 24, 16).scale(0.105, 0.15, 0.36), white)
    .position.copy(nw)
    .add(new THREE.Vector3(0, 0.05, 0.06));

  // tail
  const tail: THREE.BufferGeometry[] = [];
  const els: THREE.BufferGeometry[] = [];
  const h = (x: number) => ({ x, y: 0.09, le: 4.33 + x * 0.16, c: 1.22 - x * 0.24 });
  for (const s of [-1, 1]) {
    const mir = (g: THREE.BufferGeometry) => (s < 0 ? mirrorX(g) : g);
    tail.push(mir(airfoil(h(0), h(1.72), 0, 0.58, 0.09, 0)));
    els.push(mir(airfoil(h(0.06), h(1.72), 0.59, 1, 0.09, 0)));
  }
  add(mergeGeometries(tail), white);
  const elev = hinged(mergeGeometries(els), white, new THREE.Vector3(-1, 0.09, 5.06), new THREE.Vector3(1, 0.09, 5.06));
  ext.add(elev.outer);
  surf.elevator = elev.inner;
  const fin = (y: number) => ({ x: 0, y, le: 4.05 + (y - 0.12) * 0.86, c: 1.52 - (y - 0.12) * 0.62 });
  add(airfoil(fin(0.12), fin(1.5), 0, 0.62, 0.08, 0, true), navy);
  navy.side = THREE.DoubleSide;
  const rud = hinged(airfoil(fin(0.06), fin(1.5), 0.63, 1, 0.08, 0, true), navy, hp2(fin(0.06)), hp2(fin(1.5)));
  function hp2(f: { y: number; le: number; c: number }) {
    return new THREE.Vector3(0, f.y, f.le + 0.63 * f.c);
  }
  ext.add(rud.outer);
  surf.rudder = rud.inner;
  // dorsal fillet
  add(airfoil({ x: 0, y: 0.2, le: 3.2, c: 1.5 }, { x: 0, y: 0.5, le: 4.35, c: 0.5 }, 0, 0.9, 0.05, 0, true), white);
  // antennas, pitot, exhaust
  add(new THREE.CylinderGeometry(0.004, 0.006, 0.45, 6), dark).position.set(0.1, 0.95, 0.9);
  add(new THREE.CylinderGeometry(0.03, 0.03, 0.22, 12).rotateX(0.5), metal).position.set(0.22, -0.78, -1.25);
  add(new THREE.CylinderGeometry(0.008, 0.008, 0.18, 8).rotateX(Math.PI / 2), metal).position.set(
    -2.3,
    0.675,
    LE + 0.02,
  );

  // lights
  surf.strobes = [-1, 1].map((s) => {
    const g = glowSprite(0xffffff, 0.7);
    g.position.set(s * 5.55, 0.83, LE + 0.5);
    ext.add(g);
    return g;
  });
  surf.navs = [-1, 1].map((s) => {
    const g = glowSprite(s < 0 ? 0xff1a10 : 0x18ff50, 0.34);
    g.position.set(s * 5.55, 0.83, LE + 0.12);
    ext.add(g);
    return g;
  });
  surf.beacon = glowSprite(0xff2010, 0.5);
  surf.beacon.position.set(0, 1.58, 5.35);
  ext.add(surf.beacon);
  for (const [s, c] of [
    [-1, 0xd01010],
    [1, 0x10c030],
  ])
    add(new THREE.SphereGeometry(0.028, 10, 8), new THREE.MeshBasicMaterial({ color: c })).position.set(
      s * 5.53,
      0.825,
      LE + 0.22,
    );
  surf.landing = new THREE.SpotLight(0xfff4dd, 0, 700, 0.24, 0.6, 1);
  surf.landing.position.set(-1.7, 0.72, LE);
  surf.landing.target.position.set(-1.4, -3.5, -45);
  ext.add(surf.landing, surf.landing.target);
  surf.landingGlow = glowSprite(0xfff4dd, 0.6);
  surf.landingGlow.position.set(-1.7, 0.72, LE - 0.04);
  ext.add(surf.landingGlow);
  Object.assign(surf, { blades, blur, nose, liner });
  for (const o of [
    surf.flapL,
    surf.flapR,
    surf.ailL,
    surf.ailR,
    surf.elevator,
    surf.rudder,
    blades,
    ...blades.children,
    blur,
    skin,
  ])
    o.userData.dyn = true;
  return { ext, glass, parts: surf };
}

export function mirrorX(g: THREE.BufferGeometry) {
  const p = g.attributes.position,
    n = g.attributes.normal;
  for (let i = 0; i < p.count; i += 3)
    for (const at of [p, n]) {
      const b = [at.getX(i + 1), at.getY(i + 1), at.getZ(i + 1)] as const;
      at.setXYZ(i + 1, at.getX(i + 2), at.getY(i + 2), at.getZ(i + 2));
      at.setXYZ(i + 2, ...b);
    }
  for (let i = 0; i < p.count; i++) {
    p.setX(i, -p.getX(i));
    n.setX(i, -n.getX(i));
  }
  return g;
}
