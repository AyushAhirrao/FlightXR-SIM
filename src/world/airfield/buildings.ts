// Terminals with glass fronts, hangars with metal walls and big doors, control towers, and the shadows all of them throw.
import { ON_TARMAC } from './ground';
import * as THREE from 'three';
import { ahead, bearing, dist, type Field, type Pt } from '../../sim/field';
import { LOW_MEMORY } from '../assets';
import { mood, sky, SUN_DIR } from '../mood';
import { mirrors } from '../probe';
import { painted, standing } from '../shadows';
import { worn } from '../surface';
import { heightAt } from '../terrain';

const GLASS = 0,
  SOLID = 1,
  METAL = 2,
  DOOR = 3,
  ROOF = 4,
  GEAR = 5,
  TOWER = 6;

/** Triangles with a position, a normal, metres along and up the wall, and the kind of wall. */
class Shell {
  P: number[] = [];
  N: number[] = [];
  W: number[] = [];
  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, kind: number, u0 = 0, v0 = 0, seed = 0) {
    const n = b.clone().sub(a).cross(d.clone().sub(a)).normalize(),
      w = a.distanceTo(b),
      h = a.distanceTo(d);
    for (const [p, u, v] of [
      [a, 0, 0],
      [b, w, 0],
      [c, w, h],
      [a, 0, 0],
      [c, w, h],
      [d, 0, h],
    ] as [THREE.Vector3, number, number][]) {
      this.P.push(p.x, p.y, p.z);
      this.N.push(n.x, n.y, n.z);
      this.W.push(u0 + u, v0 + v, kind, seed);
    }
  }
  flat(ring: Pt[], y: number, kind: number, seed = 0) {
    const v = ring.map((p) => new THREE.Vector2(...p));
    for (const t of THREE.ShapeUtils.triangulateShape(v, [])) {
      const [a, b, c] = t.map((i) => ring[i]),
        up = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) < 0;
      for (const p of up ? [a, b, c] : [a, c, b]) {
        this.P.push(p[0], y, p[1]);
        this.N.push(0, 1, 0);
        this.W.push(p[0], p[1], kind, seed);
      }
    }
  }
  box(p: Pt, y: number, w: number, h: number, l: number, hdg: number, kind: number, seed = 0) {
    const c = (u: number, v: number, k: number) => {
      const q = ahead(ahead(p, hdg, v * l), hdg + Math.PI / 2, u * w);
      return new THREE.Vector3(q[0], y + k * h, q[1]);
    };
    const e: [number, number][] = [
      [-0.5, -0.5],
      [0.5, -0.5],
      [0.5, 0.5],
      [-0.5, 0.5],
    ];
    e.forEach(([u, v], i) => {
      const [u2, v2] = e[(i + 1) % 4];
      this.quad(c(u, v, 0), c(u2, v2, 0), c(u2, v2, 1), c(u, v, 1), kind, 0, 0, seed);
    });
    this.quad(
      c(-0.5, -0.5, 1),
      c(0.5, -0.5, 1),
      c(0.5, 0.5, 1),
      c(-0.5, 0.5, 1),
      kind === METAL ? ROOF : kind,
      0,
      0,
      seed,
    );
  }
  mesh(m: THREE.Material) {
    const g = new THREE.BufferGeometry(),
      [x, , z] = this.P;
    for (let i = 0; i < this.P.length; i += 3) {
      this.P[i] -= x;
      this.P[i + 2] -= z;
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
    g.setAttribute('wall', new THREE.Float32BufferAttribute(this.W, 4));
    g.computeBoundingSphere();
    const o = new THREE.Mesh(g, m);
    o.position.set(x, 0, z);
    return o;
  }
}

let wallM: THREE.MeshStandardMaterial;
/** Walls of every building, drawn from metres along and up: no textures, no two alike. */
export function wallMaterial(env: THREE.Texture | null) {
  if (wallM) return wallM;
  wallM = mirrors(
    new THREE.MeshStandardMaterial({
      envMap: env,
      envMapIntensity: 0.85,
      roughness: 0.8,
      side: THREE.DoubleSide,
    }),
  );
  wallM.onBeforeCompile = (s) => {
    s.uniforms.uNight = sky.night;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 wall; varying vec4 vWall;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWall = wall;');
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec4 vWall; uniform float uNight; float pane = 0.0, lit = 0.0, wallFar = 0.0;
        float h3(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        float bar(float v, float s, float w) { float f = max(fwidth(v), 0.001), d = abs(fract(v / s + 0.5) - 0.5) * s; return (1.0 - smoothstep(w, w + f, d)) * min(1.0, 2.0 * w / f); }`,
      )
      .replace(
        '#include <map_fragment>',
        `{
          float u = vWall.x, v = vWall.y, k = floor(vWall.z + 0.5), seed = vWall.w;
          vec3 tone = mix(vec3(0.62, 0.60, 0.56), vec3(0.50, 0.53, 0.56), fract(seed * 7.3));
          vec3 c = tone;
          if (k == 0.0) {
            // curtain wall: panes of 1.6 m, a floor every 4.4 m; people, lamps and furniture behind it
            float mull = max(bar(u, 1.6, 0.045), bar(v + 0.2, 2.2, 0.04)), slab = bar(v, 4.4, 0.32);
            vec2 room = floor(vec2(u / 6.4, v / 4.4)), in1 = fract(vec2(u / 6.4, v / 4.4));
            float r = h3(room + seed * 17.0);
            vec3 inside = mix(vec3(0.02, 0.028, 0.034), vec3(0.085, 0.08, 0.07), smoothstep(0.55, 0.98, in1.y) * (0.4 + r)) * (0.8 + 0.5 * h3(floor(vec2(u / 0.8, v / 1.1))));
            pane = (1.0 - mull) * (1.0 - slab);
            c = mix(mix(vec3(0.20, 0.21, 0.22), vec3(0.72), slab), inside, pane);
            lit = pane * (0.45 + 0.55 * r) * (0.55 + 0.45 * smoothstep(0.3, 1.0, in1.y));
          } else if (k == 1.0) {
            // concrete ground floor with service doors
            c = vec3(0.42, 0.41, 0.385) * (0.92 + 0.16 * h3(floor(vec2(u / 3.2, v / 2.1)) + seed));
            c *= 1.0 - 0.3 * max(bar(u, 3.2, 0.015), bar(v, 2.1, 0.015));
            float d = h3(vec2(floor(u / 9.6), seed + 3.0)), x = mod(u, 9.6);
            float door = step(0.45, d) * step(2.4, x) * step(x, 6.6) * step(v, 3.4);
            c = mix(c, mix(vec3(0.13, 0.15, 0.17), vec3(0.28, 0.29, 0.30), 0.5 + 0.5 * bar(v, 0.28, 0.05)), door);
            c *= 0.72 + 0.28 * smoothstep(0.0, 1.2, v);
            lit = 0.05;
          } else if (k == 2.0 || k == 3.0) {
            // ribbed metal
            vec3 paint = k == 3.0 ? mix(vec3(0.50, 0.52, 0.54), vec3(0.14, 0.24, 0.36), step(0.72, fract(seed * 3.7))) : mix(vec3(0.60, 0.58, 0.53), vec3(0.42, 0.46, 0.50), fract(seed * 5.1));
            float rib = k == 3.0 ? bar(u, 5.5, 0.06) * 0.5 + bar(v, 1.5, 0.03) * 0.35 : 0.22 * (0.5 + 0.5 * sin(u * 20.0)) * smoothstep(0.16, 0.05, fwidth(u));
            c = paint * (1.0 - rib) * (0.8 + 0.2 * smoothstep(0.0, 2.0, v));
            c *= 0.93 + 0.14 * h3(floor(vec2(u / 1.1, 0.0)) + seed);
            lit = k == 3.0 ? 0.02 : 0.0;
          } else if (k == 4.0) {
            c = mix(vec3(0.44, 0.43, 0.41), vec3(0.56), fract(seed * 2.9)) * (0.86 + 0.28 * h3(floor(vec2(u, v) / 6.0)));
            c *= 1.0 - 0.18 * max(bar(u, 6.0, 0.03), bar(v, 6.0, 0.03));
          } else if (k == 5.0) c = vec3(0.34, 0.35, 0.355) * (1.0 - 0.45 * bar(v, 0.3, 0.05));
          else if (k == 7.0) {
            // windows in a wall: size, spacing, colour and balconies differ from house to house
            float a1 = fract(seed * 13.7), a2 = fract(seed * 29.3), a3 = fract(seed * 47.9);
            vec3 wallC = a1 < 0.22 ? vec3(0.63, 0.58, 0.49) : a1 < 0.42 ? vec3(0.56, 0.50, 0.42) : a1 < 0.6 ? vec3(0.66, 0.65, 0.62) : a1 < 0.74 ? vec3(0.45, 0.33, 0.26) : a1 < 0.88 ? vec3(0.52, 0.55, 0.56) : vec3(0.62, 0.48, 0.36);
            float pitch = 2.6 + 2.2 * a2, fl = 3.1 + 0.7 * a3, wx = a2 > 0.7 ? 0.44 : 0.26 + 0.1 * a1, near = smoothstep(1.3, 0.4, fwidth(u) + fwidth(v) * 0.6);
            vec2 cell = vec2(floor(u / pitch), floor(v / fl)), q = vec2(fract(u / pitch) - 0.5, fract(v / fl) - 0.52);
            float fu = max(fwidth(u) / pitch, 0.002), fv = max(fwidth(v) / fl, 0.002);
            float win = clamp((wx - abs(q.x)) / fu + 0.5, 0.0, 1.0) * clamp((0.235 - abs(q.y)) / fv + 0.5, 0.0, 1.0);
            float frame = clamp((wx + 0.03 - abs(q.x)) / fu + 0.5, 0.0, 1.0) * clamp((0.27 - abs(q.y)) / fv + 0.5, 0.0, 1.0) - win;
            win = mix(wx * 2.0 * 0.47, win, near);
            float r = h3(cell + seed * 91.0);
            c = wallC * (0.94 + 0.12 * h3(floor(vec2(u, v) * 1.3))) * (1.0 - 0.14 * bar(v, fl, 0.1)) * (0.74 + 0.26 * smoothstep(0.0, 2.5, v));
            c = mix(c, vec3(0.72), frame * near * 0.6);
            c = mix(c, mix(vec3(0.03, 0.04, 0.05), vec3(0.20, 0.19, 0.17), step(0.68, r) * 0.8), win);
            pane = win * step(r, 0.68); lit = win * step(0.62, h3(cell * 1.7 + seed)) * (0.15 + 0.5 * r * r) * mix(0.35, 1.0, near);
          } else { c = vec3(0.60, 0.59, 0.57) * (1.0 - 0.2 * bar(v, 4.0, 0.05)); }
          // from afar a house is a few pixels: its own average colour, and no single window that flashes in the sun
          wallFar = smoothstep(0.7, 3.5, fwidth(u) + fwidth(v));
          c = mix(c, mix(vec3(dot(c, vec3(0.3, 0.55, 0.15))), vec3(0.40, 0.385, 0.355), 0.7), wallFar * 0.8);
          diffuseColor.rgb = c;
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        'float roughnessFactor = mix(roughness, 0.07, pane * (1.0 - wallFar));',
      )
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.0;')
      .replace(
        '#include <lights_physical_fragment>',
        '#include <lights_physical_fragment>\nmaterial.specularColor = mix(material.specularColor, vec3(0.16, 0.18, 0.2), pane * (1.0 - wallFar)); material.specularColorBlended = material.specularColor;',
      )
      .replace(
        '#include <emissivemap_fragment>',
        'totalEmissiveRadiance += uNight * (lit * vec3(1.0, 0.82, 0.58) * 0.85 + diffuseColor.rgb * vec3(0.16, 0.145, 0.12) * smoothstep(14.0, 0.0, vWall.y));',
      );
  };
  return worn(wallM, {
    dirt: 0.75,
    top: 0.25,
    low: 0.5,
    high: 'vWall.z > 3.5 && vWall.z < 6.5 ? 9.0 : vWall.y',
    where: '1.0 - 0.85 * pane',
    size: 2.6,
  });
}

/** Outline moved outwards (or inwards) by d. */
function grow(ring: Pt[], d: number): Pt[] {
  const n = ring.length;
  return ring.map((p, i) => {
    const a = ring[(i + n - 1) % n],
      b = ring[(i + 1) % n],
      w0 = bearing(a, p),
      w1 = bearing(p, b),
      t = Math.atan2(Math.sin(w1 - w0), Math.cos(w1 - w0));
    return ahead(p, w0 + t / 2 + Math.PI / 2, d / Math.max(0.4, Math.cos(t / 2)));
  });
}
/** Area with a sign: positive when going round with the outside on the right. */
const area = (r: Pt[]) =>
  r.reduce((s, p, i) => s + p[0] * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * p[1], 0) / 2;
const clean = (ring: Pt[]) => {
  const q = ring.filter((p, i) => dist(p, ring[(i + 1) % ring.length]) > 0.6);
  // outside on the left hand of the walk, whatever way round it was drawn
  return area(q) > 0 ? q : q.reverse();
};
const hash = (i: number) => {
  const s = Math.sin(i * 91.7 + 13.1) * 43758.5453;
  return s - Math.floor(s);
};

export interface Block {
  ring: Pt[];
  h: number;
}
/** Terminals, hangars and towers of an airport, and what stands for them in the shadow pass. */
export function buildBlocks(to: THREE.Object3D, f: Field, env: THREE.Texture | null): Block[] {
  const blocks: Block[] = [],
    m = wallMaterial(env);
  const low = (r: Pt[]) => Math.min(...r.map((p) => heightAt(...p))) - 0.4,
    walls = (s: Shell, ring: Pt[], y0: number, y1: number, kind: number, seed: number, v0 = 0) => {
      let u = 0;
      ring.forEach((a, i) => {
        const b = ring[(i + 1) % ring.length];
        s.quad(
          new THREE.Vector3(b[0], y0, b[1]),
          new THREE.Vector3(a[0], y0, a[1]),
          new THREE.Vector3(a[0], y1, a[1]),
          new THREE.Vector3(b[0], y1, b[1]),
          kind,
          u,
          v0,
          seed,
        );
        u += dist(a, b);
      });
    };
  f.terminals.forEach((t, i) => {
    const ring = clean(t.ring);
    if (ring.length < 3) return;
    const s = new Shell(),
      y = low(ring),
      seed = hash(i + f.rwy.len),
      h = Math.max(9, Math.min(26, t.h)),
      top = y + h;
    walls(s, ring, y, y + 4.6, SOLID, seed);
    walls(s, ring, y + 4.6, top - 1.1, GLASS, seed);
    // roof plate reaching over the glass
    const eave = grow(ring, -1.3);
    walls(s, eave, top - 1.1, top, ROOF, seed);
    s.flat(eave, top, ROOF, seed);
    s.flat(eave, top - 1.1, ROOF, seed);
    // plant rooms and coolers
    const x0 = Math.min(...ring.map((p) => p[0])),
      x1 = Math.max(...ring.map((p) => p[0])),
      z0 = Math.min(...ring.map((p) => p[1])),
      z1 = Math.max(...ring.map((p) => p[1]));
    let long = 0,
      hdg = 0;
    ring.forEach((a, k) => {
      const b = ring[(k + 1) % ring.length];
      if (dist(a, b) > long) [long, hdg] = [dist(a, b), bearing(a, b)];
    });
    for (let k = 0; k < Math.min(60, ((x1 - x0) * (z1 - z0)) / 500); k++) {
      const p: Pt = [x0 + hash(k * 3 + i) * (x1 - x0), z0 + hash(k * 5 + i + 0.3) * (z1 - z0)];
      if (![-6, 6].every((d) => within(ahead(p, hdg, d), ring) && within(ahead(p, hdg + 1.57, d), ring))) continue;
      const q = hash(k * 7 + i);
      s.box(p, top, 2.4 + q * 3.5, 1.3 + q * 1.5, 3 + q * 5, hdg, GEAR, q);
    }
    to.add(standing(s.mesh(m)));
    blocks.push({ ring, h });
  });
  // hangars of one airport share a mesh
  const s = new Shell();
  f.hangars.forEach((t, i) => {
    const ring = clean(t.ring);
    if (ring.length < 3) return;
    const y = low(ring),
      seed = hash(i * 1.7 + f.rwy.len),
      size = Math.sqrt(Math.abs(area(ring))),
      h = t.h > 3 ? Math.min(t.h, 32) : THREE.MathUtils.clamp(3.6 + size * 0.14, 4.4, 17);
    walls(s, ring, y, y + h, METAL, seed);
    blocks.push({ ring, h });
    // door on the longest wall that looks at a taxiway
    let best = -1,
      bd = Infinity;
    ring.forEach((a, k) => {
      const b = ring[(k + 1) % ring.length],
        w = dist(a, b),
        mid: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
        out = ahead(mid, bearing(a, b) - Math.PI / 2, 14),
        o2 = ahead(mid, bearing(a, b) + Math.PI / 2, 14),
        q = within(out, ring) ? o2 : out,
        d = Math.max(0, f.offStrip(...q)) * 3 - w + (w < size * 0.6 ? 60 : 0);
      if (d < bd) [bd, best] = [d, k];
    });
    const a = ring[best],
      b = ring[(best + 1) % ring.length],
      w = bearing(a, b),
      l = dist(a, b),
      side = within(ahead(ahead(a, w, l / 2), w - Math.PI / 2, 1), ring) ? 1 : -1,
      // long rows have a door for every aeroplane
      n = size < 30 && l > 26 ? Math.floor(l / 13) : 1,
      wide = (l / n) * (n > 1 ? 0.84 : 0.8);
    for (let k = 0; k < n; k++) {
      const c = ahead(ahead(a, w, ((k + 0.5) * l) / n), w + (side * Math.PI) / 2, 0.14),
        p0 = ahead(c, w, -wide / 2),
        p1 = ahead(c, w, wide / 2);
      const [l0, l1] = side < 0 ? [p0, p1] : [p1, p0];
      s.quad(
        new THREE.Vector3(l1[0], y, l1[1]),
        new THREE.Vector3(l0[0], y, l0[1]),
        new THREE.Vector3(l0[0], y + 0.4 + (h - 0.4) * 0.8, l0[1]),
        new THREE.Vector3(l1[0], y + 0.4 + (h - 0.4) * 0.8, l1[1]),
        DOOR,
        0,
        0,
        seed,
      );
    }
    // four corners get a pitched roof
    if (ring.length === 4) {
      const [e0, e1] = [dist(ring[0], ring[1]), dist(ring[1], ring[2])],
        r = e0 > e1 ? ring : [...ring.slice(1), ring[0]],
        V = (p: Pt, k: number) => new THREE.Vector3(p[0], k, p[1]),
        m0: Pt = [(r[3][0] + r[0][0]) / 2, (r[3][1] + r[0][1]) / 2],
        m1: Pt = [(r[1][0] + r[2][0]) / 2, (r[1][1] + r[2][1]) / 2],
        rise = Math.min(e0, e1) * 0.1,
        t0 = y + h;
      s.quad(V(r[0], t0), V(r[1], t0), V(m1, t0 + rise), V(m0, t0 + rise), ROOF, 0, 0, seed);
      s.quad(V(r[2], t0), V(r[3], t0), V(m0, t0 + rise), V(m1, t0 + rise), ROOF, 0, 0, seed);
      for (const [p, q, t] of [
        [r[3], r[0], m0],
        [r[1], r[2], m1],
      ])
        s.quad(V(p, t0), V(q, t0), V(t, t0 + rise), V(t, t0 + rise), METAL, 0, h, seed);
    } else s.flat(ring, y + h, ROOF, seed);
  });
  // control towers: shaft, flared cab of leaning glass, roof with aerials
  for (const t of f.towers) {
    const y = heightAt(...t.p) - 0.4,
      h = t.h > 15 ? Math.min(t.h, 85) : 32,
      ring = (r: number, n = 8, a = 0): Pt[] =>
        Array.from({ length: n }, (_, i) => ahead(t.p, a + (i / n) * 6.2832, r));
    const round = (r0: number, y0: number, r1: number, y1: number, kind: number) => {
      const a = ring(r0),
        b = ring(r1);
      a.forEach((p, i) => {
        const j = (i + 1) % a.length;
        s.quad(
          new THREE.Vector3(p[0], y0, p[1]),
          new THREE.Vector3(a[j][0], y0, a[j][1]),
          new THREE.Vector3(b[j][0], y1, b[j][1]),
          new THREE.Vector3(b[i][0], y1, b[i][1]),
          kind,
          i * r0 * 0.78,
          y0 - y,
          0.3,
        );
      });
    };
    const c = h - 8;
    round(3.9, y, 3.3, y + c, TOWER);
    round(3.3, y + c, 6, y + c + 2, TOWER);
    round(6, y + c + 2, 6, y + c + 3.2, TOWER);
    round(5.2, y + c + 3.2, 6.2, y + c + 6.4, GLASS);
    round(6.5, y + c + 6.4, 6.5, y + c + 7, ROOF);
    s.flat(ring(6.5), y + c + 7, ROOF, 0.3);
    s.flat(ring(6), y + c + 3.2, ROOF, 0.3);
    s.box(ahead(t.p, 1, 1.5), y + c + 7, 0.25, 6, 0.25, 0, GEAR);
    s.box(ahead(t.p, 4, 2), y + c + 7, 0.18, 4, 0.18, 0, GEAR);
    blocks.push({ ring: ring(4.5), h });
  }
  if (s.P.length) to.add(standing(s.mesh(m)));
  return blocks;
}
function within(p: Pt, ring: Pt[]) {
  let on = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i],
      b = ring[j];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) on = !on;
  }
  return on;
}

// ---------- shadows on the ground ----------
const CELL = LOW_MEMORY ? 128 : 256,
  GRID = 8;
/**
 * Shadows of everything that does not move, painted into one picture when the hour changes: soft edges, no second darkening
 * where two of them meet, and the price of one textured polygon each.
 */
export class Shade {
  private c = document.createElement('canvas');
  private tex: THREE.CanvasTexture;
  private mesh: THREE.Mesh;
  private list: Block[];
  private mat: THREE.MeshBasicMaterial;
  constructor(to: THREE.Object3D, blocks: Block[]) {
    this.list = [...blocks]
      .sort((a, b) => Math.abs(area(b.ring)) * b.h - Math.abs(area(a.ring)) * a.h)
      .slice(0, GRID * GRID);
    this.c.width = this.c.height = CELL * GRID;
    this.tex = new THREE.CanvasTexture(this.c);
    this.tex.flipY = false;
    this.mat = painted(
      new THREE.MeshBasicMaterial({
        color: 0x05070c,
        alphaMap: this.tex,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -5,
        polygonOffsetUnits: ON_TARMAC - 20,
      }),
    );
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.mat);
    this.mesh.renderOrder = 2;
    this.mesh.frustumCulled = false;
    to.add(this.mesh);
    this.draw();
  }
  draw() {
    const g = this.c.getContext('2d'),
      k = 1 / Math.max(0.16, SUN_DIR.y / Math.hypot(SUN_DIR.x, SUN_DIR.z)),
      l = Math.hypot(SUN_DIR.x, SUN_DIR.z),
      dir: Pt = [(-SUN_DIR.x / l) * k, (-SUN_DIR.z / l) * k],
      P: number[] = [],
      U: number[] = [],
      I: number[] = [];
    g.filter = 'none';
    g.fillStyle = '#000';
    g.fillRect(0, 0, this.c.width, this.c.height);
    this.list.forEach((b, i) => {
      const s: Pt = [dir[0] * b.h, dir[1] * b.h],
        far = b.ring.map((p): Pt => [p[0] + s[0], p[1] + s[1]]),
        all = [...b.ring, ...far],
        x0 = Math.min(...all.map((p) => p[0])) - 6,
        x1 = Math.max(...all.map((p) => p[0])) + 6,
        z0 = Math.min(...all.map((p) => p[1])) - 6,
        z1 = Math.max(...all.map((p) => p[1])) + 6,
        ox = (i % GRID) * CELL,
        oy = Math.floor(i / GRID) * CELL,
        sx = CELL / (x1 - x0),
        sz = CELL / (z1 - z0);
      g.save();
      g.beginPath();
      g.rect(ox, oy, CELL, CELL);
      g.clip();
      g.filter = `blur(${Math.max(0.6, Math.min(4, 0.9 * Math.min(sx, sz)))}px)`;
      g.fillStyle = '#fff';
      g.setTransform(sx, 0, 0, sz, ox - x0 * sx, oy - z0 * sz);
      // the outline swept along the light, as one shape
      g.beginPath();
      for (const r of [b.ring, far]) {
        r.forEach((p, k2) => (k2 ? g.lineTo(...p) : g.moveTo(...p)));
        g.closePath();
      }
      b.ring.forEach((p, k2) => {
        const q = b.ring[(k2 + 1) % b.ring.length],
          p2 = far[k2],
          q2 = far[(k2 + 1) % far.length],
          // all pieces in one sense of rotation, so that none cuts a hole into another
          way = (q[0] - p[0]) * s[1] - (q[1] - p[1]) * s[0] > 0;
        const ring = way ? [p, q, q2, p2] : [p2, q2, q, p];
        ring.forEach((v, k3) => (k3 ? g.lineTo(...v) : g.moveTo(...v)));
        g.closePath();
      });
      g.fill('nonzero');
      g.restore();
      // laid over the ground in pieces that follow it
      const nx = Math.max(1, Math.ceil((x1 - x0) / 32)),
        nz = Math.max(1, Math.ceil((z1 - z0) / 32)),
        at = P.length / 3,
        inset = 1 / (CELL * 2);
      for (let b2 = 0; b2 <= nz; b2++)
        for (let a = 0; a <= nx; a++) {
          const x = x0 + ((x1 - x0) * a) / nx,
            z = z0 + ((z1 - z0) * b2) / nz;
          P.push(x, heightAt(x, z) + 0.05, z);
          U.push(
            ((i % GRID) + Math.min(1 - inset, Math.max(inset, a / nx))) / GRID,
            (Math.floor(i / GRID) + Math.min(1 - inset, Math.max(inset, b2 / nz))) / GRID,
          );
          if (a < nx && b2 < nz) {
            const q = at + b2 * (nx + 1) + a;
            I.push(q, q + nx + 1, q + 1, q + 1, q + nx + 1, q + nx + 2);
          }
        }
    });
    if (!P.length) return;
    const geo = new THREE.BufferGeometry(),
      [cx, , cz] = P;
    for (let i = 0; i < P.length; i += 3) {
      P[i] -= cx;
      P[i + 2] -= cz;
    }
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    geo.setIndex(I);
    this.mesh.geometry.dispose();
    this.mesh.geometry = geo;
    this.mesh.position.set(cx, 0, cz);
    this.tex.needsUpdate = true;
    this.relight();
  }
  relight() {
    this.mat.opacity = mood.night > 0.9 ? 0.12 : 0.62 - 0.25 * mood.night;
  }
}
