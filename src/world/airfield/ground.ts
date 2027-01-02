// The ground of an airport: runways, taxiways and aprons in one surface, and the paint on it. One material, a handful of meshes.
// Slabs, seams, oil, tyre rubber and dust are worked out per pixel from the position along and across each strip, so nothing
// repeats and nothing flickers from far away.
import * as THREE from 'three';
import { ahead, bearing, dist, Field, type Pt, resample } from '../../sim/field';
import { fromRunway, type Runway, toRunway } from '../../sim/places';
import { LOW_MEMORY } from '../assets';
import { LEAN } from '../lean';
import { sky } from '../mood';
import { heightAt, shared } from '../terrain';

/** Kinds of surface, also read by the shader. */
const ASPHALT = 0,
  CONCRETE = 1,
  RUNWAY = 2,
  RUNWAY_CONCRETE = 3,
  SHOULDER = 4,
  ROAD = 5;

/** Paved surfaces overlap and lie a centimetre or two apart, which cannot be told from a distance. Each has its place in the pile,
 * and the shader brings it forward by that many steps of the depth buffer. The order must be the same as that of their heights
 * (`UP`), and no two that overlap may share a place: or one is on top from near, the other from far, and they swap as one moves. */
const LAYER = { apron: 0, shoulder: 1, road: 2, strip: 3, runway: 8, main: 9 },
  /** places for taxiways, which cross each other */
  STRIPS = 5,
  UP = { shoulder: 0.012, strip: 0.03, runway: 0.045, main: 0.055 };
/** kind, and its place in the pile (0-9) behind the point */
const stacked = (kind: number, layer: number) => kind + layer * 0.05;
/** For everything that is laid on top of them, paint first. In steps of the depth buffer. */
export const ON_TARMAC = -130;

/** Collects triangles, split into squares so that what is out of sight is not drawn. */
class Mesher {
  cells = new Map<string, { P: number[]; A: number[]; B: number[]; I: number[] }>();
  constructor(
    private nb: number,
    private size = 1024,
  ) {}
  cell(x: number, z: number) {
    const k = `${Math.floor(x / this.size)}_${Math.floor(z / this.size)}`;
    let c = this.cells.get(k);
    if (!c) this.cells.set(k, (c = { P: [], A: [], B: [], I: [] }));
    return c;
  }
  build(m: THREE.Material, names: [string, string], order: number, to: THREE.Object3D) {
    for (const c of this.cells.values()) {
      if (!c.I.length) continue;
      const g = new THREE.BufferGeometry();
      // relative to the cell: far from the origin 32-bit numbers are too coarse
      const [x, , z] = c.P;
      for (let i = 0; i < c.P.length; i += 3) {
        c.P[i] -= x;
        c.P[i + 2] -= z;
      }
      g.setAttribute('position', new THREE.Float32BufferAttribute(c.P, 3));
      // flat ground: straight up, in one byte each
      const up = new Int8Array((c.P.length / 3) * 4);
      for (let i = 1; i < up.length; i += 4) up[i] = 127;
      g.setAttribute('normal', new THREE.BufferAttribute(up, 4, true));
      g.setAttribute(names[0], new THREE.Float32BufferAttribute(c.A, 4));
      g.setAttribute(names[1], new THREE.Float32BufferAttribute(c.B, this.nb));
      g.setIndex(c.I);
      g.computeBoundingSphere();
      const o = new THREE.Mesh(g, m);
      o.position.set(x, 0, z);
      o.receiveShadow = true;
      o.renderOrder = order;
      to.add(o);
    }
  }
}
/** Both sides of a line, with mitred corners. */
function sides(p: Pt[], half: number, shift = 0): [Pt, Pt][] {
  return p.map((a, i) => {
    const b = p[Math.max(0, i - 1)],
      c = p[Math.min(p.length - 1, i + 1)],
      w0 = i ? bearing(b, a) : bearing(a, c),
      w1 = i < p.length - 1 ? bearing(a, c) : w0,
      t = Math.atan2(Math.sin(w1 - w0), Math.cos(w1 - w0)),
      w = w0 + t / 2,
      k = 1 / Math.max(0.5, Math.cos(t / 2)),
      at = (s: number): Pt => ahead(a, w + Math.PI / 2, s * k);
    return [at(shift - half), at(shift + half)];
  });
}

// ---------- surface ----------
let surf: THREE.MeshStandardMaterial;
function surfaceMaterial(map: THREE.Texture, normal: THREE.Texture, env: THREE.Texture | null) {
  if (surf) return surf;
  surf = new THREE.MeshStandardMaterial({
    map,
    normalMap: normal,
    normalScale: new THREE.Vector2(0.5, 0.5),
    envMap: env,
    envMapIntensity: 0.5,
    roughness: 0.82,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -30,
  });
  if (LEAN) surf.defines = { ...surf.defines, LEAN_GLOSS: '' }; // keeps the glare of a low sun
  surf.customProgramCacheKey = () => 'tarmac';
  surf.onBeforeCompile = (s) => {
    s.uniforms.uNoise = shared.uNoise;
    s.uniforms.uNight = sky.night;
    s.uniforms.uOrigin = shared.uOrigin;
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec4 road; attribute vec3 wear; varying vec4 vRoad; varying vec3 vWear; varying vec2 vG; uniform vec3 uOrigin;',
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        vec2 gw = (modelMatrix * vec4(position, 1.0)).xz + uOrigin.xz; vG = mod(gw, 4096.0);
        vRoad = road; vWear = wear; vMapUv = vG / 4.0; vNormalMapUv = vG / 4.0;`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        gl_Position.z -= floor(fract(road.w + 0.01) * 20.0 + 0.1) * 9.0 * 1.2e-7 * gl_Position.w;`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec4 vRoad; varying vec3 vWear; varying vec2 vG; uniform sampler2D uNoise; uniform float uNight; float gloss = 0.0;
        float h2(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        /** seam every s metres, w wide: fades instead of flickering when it gets thinner than a pixel */
        float seam(float v, float s, float w, float f) { float d = abs(fract(v / s + 0.5) - 0.5) * s; return (1.0 - smoothstep(w, w + f, d)) * min(1.0, 2.0 * w / f); }`,
      )
      .replace(
        '#include <map_fragment>',
        `{
          float ac = vRoad.x, al = vRoad.y, hw = vRoad.z, kind = floor(vRoad.w + 0.5);
          vec3 t = texture2D(map, vMapUv).rgb, t2 = texture2D(map, vMapUv.yx * 0.231 + 0.37).rgb;
          vec4 n1 = texture2D(uNoise, vG / 83.0), n2 = texture2D(uNoise, vG.yx / 512.0 + 0.2);
          float fx = max(fwidth(ac), 0.002), fy = max(fwidth(al), 0.002);
          bool rwy = kind > 1.5 && kind < 3.5, conc = kind == 1.0 || kind == 3.0;
          float grain = conc ? 0.25 + 0.5 * (t.b * 0.55 + t2.b * 0.45) : t.r * 0.6 + t2.b * 0.4;
          vec3 c = conc ? vec3(0.335, 0.318, 0.288) : rwy ? vec3(0.118, 0.119, 0.122) : vec3(0.150, 0.149, 0.147);
          if (kind == 4.0) c = vec3(0.205, 0.196, 0.178);
          if (kind == 5.0) c = vec3(0.128, 0.127, 0.126);
          float patchy = (n1.b - 0.5) * 0.34 + (n2.a - 0.5) * 0.42;
          c *= (0.42 + grain * 1.16) * (1.0 + patchy);
          if (conc) {
            // poured slabs, each a shade of its own, joints sealed with black
            vec2 cell = floor(vec2(ac, al) / 7.5 + 0.5);
            float calm = 1.0 - smoothstep(1.5, 6.0, max(fx, fy));
            c *= 1.0 + 0.2 * (h2(cell) - 0.5) * calm;
            c *= 1.0 - 0.62 * max(seam(ac + 3.75, 7.5, 0.016, fx), seam(al + 3.75, 7.5, 0.016, fy));
          } else {
            // lanes of the paving machine, and the cold joints between two days of work
            float lane = floor(ac / 7.5 + 0.5);
            c *= 1.0 + 0.12 * (h2(vec2(lane, floor(al / 210.0 + h2(vec2(lane, 3.0))))) - 0.5) * (1.0 - smoothstep(1.5, 6.0, fx));
            c *= 1.0 - 0.45 * max(seam(ac + 3.75, 7.5, 0.022, fx), seam(al, 210.0, 0.03, fy));
          }
          // wheels: two dark tracks on taxiways, oil along the middle
          if (!rwy && hw > 7.0 && kind != 4.0) {
            float tr = exp(-pow((abs(ac) - 3.9) / 1.5, 2.0)) * 0.6 + exp(-ac * ac / 2.2) * 0.5;
            c *= 1.0 - vWear.y * tr * (0.2 + 0.5 * texture2D(uNoise, vec2(ac * 0.11, al * 0.0031)).b);
          }
          if (kind == 5.0) {
            // where the wheels run the surface is polished, between them it is dark with oil
            float la = abs(fract(ac / 3.5 + (mod(floor(hw / 1.75 + 0.3), 2.0) < 0.5 ? 0.0 : 0.5)) - 0.5) * 3.5;
            c *= 1.0 + (0.16 * exp(-pow((la - 0.85) / 0.35, 2.0)) - 0.2 * exp(-la * la / 0.12)) * (0.5 + n1.b);
          }
          // rubber left by thousands of landings: streaks along the runway where the wheels come down
          if (vWear.x > 0.0) {
            float s1 = texture2D(uNoise, vec2(ac * 0.061, al * 0.0009)).b, s2 = texture2D(uNoise, vec2(ac * 0.23 + 0.4, al * 0.0023)).a;
            float side = exp(-pow((abs(ac) - 4.4) / 3.4, 2.0)) + 0.35 * exp(-ac * ac / 90.0);
            float r = clamp(vWear.x * side * (0.25 + 1.1 * s1) * (0.45 + 0.85 * s2), 0.0, 0.8);
            c = mix(c, vec3(0.022, 0.022, 0.024) * (0.7 + 0.6 * grain), r); gloss = r;
          }
          // dust and grass seed blown in from the edge
          float edge = smoothstep(hw - 1.6 - 2.4 * n1.a, hw, abs(ac));
          c = mix(c, vec3(0.25, 0.205, 0.135) * (0.6 + 0.8 * grain), edge * (kind == 4.0 ? 0.6 : 0.42) * step(0.5, hw));
          diffuseColor.rgb = c;
        }`,
      )
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness - gloss * 0.28;')
      .replace(
        '#include <emissivemap_fragment>',
        'totalEmissiveRadiance += uNight * vWear.z * diffuseColor.rgb * vec3(0.62, 0.54, 0.42);',
      );
    if (LEAN)
      // at a distance the grain is smaller than a pixel: no need to work it out
      s.fragmentShader = s.fragmentShader.replace(
        'vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz',
        'vec3 mapN = texture2D( normalMap, vNormalMapUv, 0.5 ).xyz',
      );
  };
  return surf;
}

// ---------- paint ----------
const COLOURS = {
  white: [0.8, 0.79, 0.76],
  yellow: [0.84, 0.5, 0.03],
  black: [0.022, 0.022, 0.024],
  red: [0.55, 0.02, 0.015],
} as const;
type Ink = keyof typeof COLOURS;
let paintM: THREE.MeshStandardMaterial;
function paintMaterial(map: THREE.Texture, env: THREE.Texture | null) {
  if (paintM) return paintM;
  paintM = new THREE.MeshStandardMaterial({
    map,
    transparent: true,
    depthWrite: false,
    envMap: env,
    envMapIntensity: 0.5,
    roughness: 0.7,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: ON_TARMAC,
  });
  paintM.customProgramCacheKey = () => 'groundpaint';
  paintM.onBeforeCompile = (s) => {
    s.uniforms.uNoise = shared.uNoise;
    s.uniforms.uOrigin = shared.uOrigin;
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec4 line; attribute vec3 ink; varying vec4 vLine; flat varying float vPad; varying vec3 vInk; varying vec2 vG; uniform vec3 uOrigin;',
      )
      .replace(
        '#include <uv_vertex>',
        '#include <uv_vertex>\nvec2 gw = (modelMatrix * vec4(position, 1.0)).xz + uOrigin.xz; vG = mod(gw, 4096.0); vMapUv = vG / 4.0; vLine = line; vPad = abs(line.x); vInk = ink;',
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec4 vLine; flat varying float vPad; varying vec3 vInk; varying vec2 vG; uniform sampler2D uNoise;',
      )
      .replace(
        '#include <map_fragment>',
        `{
          // vLine: across, along, half width, pattern (0 solid, above 0 dashes of that length, below 0 two lines side by side)
          float f = max(fwidth(vLine.x), 0.001), g = max(fwidth(vLine.y), 0.001), d = abs(vLine.x), w = vLine.z;
          // the share of the pixel that is painted. Far away, where all of the strip is thinner than a pixel, its average: nothing
          // comes and goes as the view moves
          float a = mix(clamp((min(w, d + f * 0.5) - max(-w, d - f * 0.5)) / f, 0.0, 1.0), w / vPad, smoothstep(vPad, 2.5 * vPad, f));
          if (vLine.w < 0.0) a *= mix(clamp((d - w * 0.34) / f + 0.5, 0.0, 1.0), 0.66, smoothstep(0.1, 0.4, f / w));
          if (vLine.w > 0.0) { float q = abs(fract(vLine.y / (vLine.w * 2.0)) - 0.5) * vLine.w * 2.0; a *= mix(clamp((vLine.w * 0.5 - q) / g + 0.5, 0.0, 1.0), 0.5, smoothstep(0.3, 0.9, g / vLine.w)); }
          float worn = texture2D(map, vMapUv).r, old = texture2D(uNoise, vG / 61.0).b;
          a *= 0.97 - 0.5 * smoothstep(0.42, 0.9, worn * 0.6 + old * 0.55);
          diffuseColor = vec4(vInk * (0.82 + 0.36 * worn), a * opacity);
        }`,
      );
  };
  return paintM;
}

export class Ground {
  private tar = new Mesher(3);
  private ink = new Mesher(3);
  constructor(
    private lift: (x: number, z: number) => number = heightAt,
    /** how brightly floodlights shine on a place at night, 0..1 */
    private lamp: (x: number, z: number) => number = () => 0,
  ) {}

  /** A strip of surface. `rub`: tyre rubber at a place along it. */
  strip(
    p: Pt[],
    half: number,
    kind: number,
    layer: number,
    rub: (along: number) => number = () => 0,
    tracks = 1,
    from = 0,
    up = 0,
  ) {
    const e = sides(p, half),
      rank = stacked(kind, layer);
    let along = from,
      c: ReturnType<Mesher['cell']> = null,
      last = -1;
    e.forEach(([a, b], i) => {
      if (i) along += dist(p[i], p[i - 1]);
      const n = this.tar.cell(...p[i]),
        put = (t: typeof n) => {
          const k = t.P.length / 3;
          t.P.push(a[0], this.lift(...a) + up, a[1], b[0], this.lift(...b) + up, b[1]);
          t.A.push(-half, along, half, rank, half, along, half, rank);
          const r = rub(along);
          t.B.push(r, tracks, this.lamp(...a), r, tracks, this.lamp(...b));
          return k;
        };
      if (c) {
        // the piece belongs to the cell it starts in
        const k = put(c);
        c.I.push(last, last + 1, k, last + 1, k + 1, k);
        last = n === c ? k : put(n);
      } else last = put(n);
      c = n;
    });
  }
  /** A paved area of any outline, cut along the terrain's own squares so that it lies on the ground everywhere. */
  area(ring: Pt[], kind: number, layer: number, grid = 32) {
    const x0 = Math.min(...ring.map((p) => p[0])),
      x1 = Math.max(...ring.map((p) => p[0])),
      z0 = Math.min(...ring.map((p) => p[1])),
      z1 = Math.max(...ring.map((p) => p[1]));
    // slabs run with the longest side
    let hdg = 0,
      l = 0;
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length];
      if (dist(a, b) > l) [l, hdg] = [dist(a, b), bearing(a, b)];
    });
    const c = Math.cos(hdg),
      s = Math.sin(hdg);
    for (let gx = Math.floor(x0 / grid); gx * grid < x1; gx++)
      for (let gz = Math.floor(z0 / grid); gz * grid < z1; gz++) {
        let q = ring;
        for (const [axis, v, side] of [
          [0, gx * grid, 1],
          [0, (gx + 1) * grid, -1],
          [1, gz * grid, 1],
          [1, (gz + 1) * grid, -1],
        ]) {
          const o: Pt[] = [];
          q.forEach((a, i) => {
            const b = q[(i + 1) % q.length],
              da = (a[axis] - v) * side,
              db = (b[axis] - v) * side;
            if (da >= 0) o.push(a);
            if (da >= 0 !== db >= 0) {
              const k = da / (da - db);
              o.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]);
            }
          });
          q = o;
          if (q.length < 3) break;
        }
        if (q.length < 3) continue;
        const v2 = q.map((p) => new THREE.Vector2(...p));
        if (THREE.ShapeUtils.area(v2) < 0) v2.reverse();
        const t = this.tar.cell(gx * grid, gz * grid),
          k = t.P.length / 3;
        for (const p of v2) {
          t.P.push(p.x, this.lift(p.x, p.y), p.y);
          t.A.push(p.x * c + p.y * s, -p.x * s + p.y * c, 0, stacked(kind, layer));
          t.B.push(0, 0, this.lamp(p.x, p.y));
        }
        for (const f of THREE.ShapeUtils.triangulateShape(v2, [])) t.I.push(k + f[0], k + f[2], k + f[1]);
      }
  }
  /** A painted line. `pattern` as in the shader. */
  paint(p: Pt[], width: number, colour: Ink, pattern = 0, shift = 0, up = 0) {
    if (p.length < 2) return;
    const half = width / 2,
      // wider than the paint: room for soft edges, also where a pixel covers a metre
      pad = half + Math.min(0.8, Math.max(0.4, half * 0.7)),
      e = sides(p, pad, shift),
      c = COLOURS[colour],
      t = this.ink.cell(...p[0]);
    let along = 0;
    e.forEach(([a, b], i) => {
      if (i) along += dist(p[i], p[i - 1]);
      const k = t.P.length / 3;
      t.P.push(a[0], this.lift(...a) + up, a[1], b[0], this.lift(...b) + up, b[1]);
      t.A.push(-pad, along, half, pattern, pad, along, half, pattern);
      t.B.push(...c, ...c);
      if (i) t.I.push(k - 2, k - 1, k, k - 1, k + 1, k);
    });
  }
  /** Yellow guide line, with a black border where the ground is pale. */
  guide(p: Pt[], pale: boolean, up = 0) {
    if (pale) this.paint(p, 0.5, 'black', 0, 0, up);
    this.paint(p, 0.2, 'yellow', 0, 0, up);
  }

  build(to: THREE.Object3D, maps: { map: THREE.Texture; normal: THREE.Texture }, env: THREE.Texture | null) {
    this.tar.build(surfaceMaterial(maps.map, maps.normal, env), ['road', 'wear'], -4, to);
    this.ink.build(paintMaterial(maps.map, env), ['line', 'ink'], 1, to);
  }
}

/** Fewer points where a road is straight; it still follows the ground. */
const straight = (p: Pt[]) => {
  const out = [p[0]];
  for (let i = 1; i < p.length - 1; i++) {
    const a = out[out.length - 1],
      t = bearing(p[i], p[i + 1]) - bearing(a, p[i]);
    if (Math.abs(Math.sin(t)) > 0.012 || dist(a, p[i + 1]) > 58) out.push(p[i]);
  }
  out.push(p[p.length - 1]);
  return out;
};
/** Public roads around an airport and the service roads on it, with their lines. */
function layRoads(g: Ground, f: Field) {
  const LANE = 3.5,
    middle: Pt = [f.rwy.x, f.rwy.z],
    reach = f.rwy.len / 2 + (LOW_MEMORY ? 1800 : 5000),
    CELL = 60,
    width = Field.roadWidth;
  // pieces of road by square, to know where two cross
  const near = new Map<string, { a: Pt; b: Pt; w: number; half: number; q: Field['roads'][0] }[]>();
  for (const q of f.roads)
    q.p.forEach((b, i) => {
      if (!i) return;
      const a = q.p[i - 1],
        one = { a, b, w: bearing(a, b), half: width(q) / 2, q };
      for (let k = 0, n = Math.ceil(dist(a, b) / CELL); k <= n; k++) {
        const c = `${Math.round((a[0] + ((b[0] - a[0]) * k) / n) / CELL)}_${Math.round((a[1] + ((b[1] - a[1]) * k) / n) / CELL)}`,
          l = near.get(c);
        if (!l) near.set(c, [one]);
        else if (!l.includes(one)) l.push(one);
      }
    });
  /** another road goes across here */
  const crossed = (p: Pt, way: number, q: Field['roads'][0]) => {
    const x = Math.round(p[0] / CELL),
      z = Math.round(p[1] / CELL);
    for (let i = -1; i < 2; i++)
      for (let j = -1; j < 2; j++)
        for (const o of near.get(`${x + i}_${z + j}`) ?? []) {
          if (o.q === q || o.q.kind < q.kind || Math.abs(Math.sin(o.w - way)) < 0.3) continue;
          const l = dist(o.a, o.b) || 1,
            dx = (o.b[0] - o.a[0]) / l,
            dz = (o.b[1] - o.a[1]) / l,
            t = Math.min(l, Math.max(0, (p[0] - o.a[0]) * dx + (p[1] - o.a[1]) * dz));
          if (Math.hypot(p[0] - o.a[0] - dx * t, p[1] - o.a[1] - dz * t) < o.half + 2) return true;
        }
    return false;
  };
  // the busy ones on top where two meet
  for (const q of [...f.roads].sort((a, b) => a.kind - b.kind || a.lanes - b.lanes)) {
    const lanes = q.one ? q.lanes : Math.max(2, q.lanes),
      half = width(q) / 2,
      // on the airport itself everything else lies over them
      p = resample(q.p, LOW_MEMORY ? 20 : 14),
      up = 0.03 + 0.015 * q.kind,
      on = up + 0.045;
    if (p.length < 2 || q.p.every((a) => dist(a, middle) > reach)) continue;
    const runs: Pt[][] = [[]],
      tar: Pt[][] = [[]],
      add = (to: Pt[][], a: Pt, yes: boolean) => {
        if (yes) to[to.length - 1].push(a);
        else if (to[to.length - 1].length) to.push([]);
      };
    p.forEach((a, i) => {
      const way = i ? bearing(p[i - 1], a) : bearing(a, p[1]),
        free = f.offStrip(...a) > 2 && f.offRunway(...a) > 2,
        apron = f.onApron(...a);
      // concrete stays concrete; a service road across it is only painted on
      add(tar, a, free && !apron);
      add(runs, a, free && (!apron || q.kind === 0) && !crossed(a, way, q));
    });
    for (const run of tar) if (run.length > 1) g.strip(straight(run), half, ROAD, LAYER.road, undefined, 0, 0, up);
    for (const all of runs) {
      if (all.length < 2) continue;
      const run = straight(all),
        edge = (lanes * LANE) / 2 - (q.kind ? 0 : 0.25);
      for (const s of [-1, 1]) g.paint(run, 0.14, q.one && s < 0 && q.kind === 2 ? 'yellow' : 'white', 0, s * edge, on);
      for (let i = 1; i < lanes; i++) {
        const at = -lanes * LANE * 0.5 + i * LANE;
        if (!q.one && Math.abs(at) < 0.1)
          g.paint(run, q.kind ? 0.42 : 0.14, q.kind ? 'yellow' : 'white', q.kind ? -1 : 3, 0, on);
        else g.paint(run, 0.14, 'white', q.kind === 2 ? 6 : 3.5, at, on);
      }
    }
  }
}
/** A place from 0 to STRIPS - 1 for each taxiway, different for any two that overlap: the wide ones on top. */
function piled(strips: { q: Pt[]; width: number; lane: boolean }[]): number[] {
  const CELL = 30,
    near = new Map<string, Set<number>>(),
    out: number[] = strips.map(() => -1),
    squares = strips.map((s) => {
      const k = new Set<string>();
      for (const p of s.q)
        for (const u of [-1, 0, 1])
          for (const v of [-1, 0, 1])
            k.add(`${Math.floor((p[0] + (u * s.width) / 2) / CELL)}_${Math.floor((p[1] + (v * s.width) / 2) / CELL)}`);
      return k;
    });
  squares.forEach((k, i) =>
    k.forEach((c) => {
      if (!near.has(c)) near.set(c, new Set());
      near.get(c).add(i);
    }),
  );
  const order = strips.map((_, i) => i).sort((a, b) => strips[b].width - strips[a].width || a - b);
  for (const i of order) {
    const used = new Array(STRIPS).fill(0);
    for (const c of squares[i]) for (const o of near.get(c)) if (out[o] >= 0) used[out[o]]++;
    // the highest that is free, or the one shared with the fewest
    let best = STRIPS - 1;
    for (let k = STRIPS - 1; k >= 0; k--) if (used[k] < used[best]) best = k;
    out[i] = best;
  }
  return out;
}
/** Everything flat at an airport except the markings of its main runway. */
export function layGround(g: Ground, f: Field) {
  layRoads(g, f);
  // aprons first, then taxiways over them, then runways
  for (const a of f.aprons) g.area(a.ring, CONCRETE, LAYER.apron);
  const strips = f.strips.map((s) => ({ ...s, q: resample(s.p, 12) })),
    place = piled(strips);
  strips.forEach((s, i) =>
    g.strip(
      s.q,
      s.width / 2,
      s.concrete ? CONCRETE : ASPHALT,
      LAYER.strip + place[i],
      undefined,
      s.lane ? 0.5 : 1,
      0,
      UP.strip + place[i] * 0.002,
    ),
  );
  for (const s of f.stands) {
    const stop = s.p[s.p.length - 1],
      back = ahead(stop, s.hdg, -14);
    // stand line with its stop bar
    g.guide(resample(s.p, 6), true, 0.078);
    g.paint(
      [ahead(stop, s.hdg - Math.PI / 2, 1.4), ahead(stop, s.hdg + Math.PI / 2, 1.4)],
      0.35,
      'yellow',
      0,
      0,
      0.078,
    );
    // red safety line around the place of an airliner
    if (s.bridge) {
      const at = (u: number, v: number) => ahead(ahead(back, s.hdg, v), s.hdg + Math.PI / 2, u);
      g.paint(
        resample(
          [
            at(-3.5, 20),
            at(-3.5, 10),
            at(-20, -10),
            at(-20, -22),
            at(-4, -27),
            at(4, -27),
            at(20, -22),
            at(20, -10),
            at(3.5, 10),
            at(3.5, 20),
          ],
          6,
        ),
        0.15,
        'red',
        0,
        0,
        0.078,
      );
    }
  }
  strips.forEach((s, i) => {
    g.guide(s.q, s.concrete, 0.078);
    if (s.lane) return;
    // double yellow edge, only where the pavement really ends
    for (const side of [-1, 1]) {
      let run: Pt[] = [];
      const edge = sides(s.q, s.width / 2 - 0.7).map((e) => e[side < 0 ? 0 : 1]),
        flush = () => {
          if (run.length > 1) g.paint(run, 0.5, 'yellow', -1, 0, 0.078);
          run = [];
        };
      for (const p of edge) {
        if (f.offStrip(...p, i) > 0.4 && f.offRunway(...p) > 3 && !f.onApron(...p)) run.push(p);
        else flush();
      }
      flush();
    }
  });
  // holding points: two solid and two dashed lines; the solid ones are on the side where aircraft wait
  for (const h of f.holds) {
    const line = (d: number): Pt[] => {
      const m = ahead(h.p, h.way, d),
        w = h.width / 2 - 0.3;
      return [ahead(m, h.way - Math.PI / 2, w), ahead(m, h.way + Math.PI / 2, w)];
    };
    if (!h.runway) {
      g.paint(line(0), 0.3, 'yellow', 0.9, 0, 0.08);
      continue;
    }
    g.paint(line(0.45), 2.9, 'black', 0, 0, 0.074);
    for (const [d, dash] of [
      [-0.45, 0],
      [0.15, 0],
      [0.75, 0.9],
      [1.35, 0.9],
    ])
      g.paint(line(d), 0.3, 'yellow', dash, 0, 0.082);
  }
  // the other runways of the airport
  for (const r of f.runways) {
    if (r.main) continue;
    const q = resample([r.a, r.b], 20),
      l = dist(r.a, r.b),
      hw = r.width / 2,
      way = bearing(r.a, r.b),
      cross = Math.abs(toRunway(f.rwy, ...r.a)[0]) > 30;
    g.strip(q, hw, r.concrete ? RUNWAY_CONCRETE : RUNWAY, LAYER.runway, rubber(l, 0), 0, 0, UP.runway);
    if (!cross) continue;
    for (const s of [-1, 1]) g.paint(q, 0.9, 'white', 0, s * (hw - 0.9), 0.085);
    g.paint(resample([ahead(r.a, way, 70), ahead(r.b, way, -70)], 20), 0.9, 'white', 30, 0, 0.085);
    for (const [end, w] of [
      [r.a, way],
      [r.b, way + Math.PI],
    ] as [Pt, number][])
      for (let i = 0, n = Math.floor((hw - 3) / 3.5); i < n; i++)
        for (const s of [-1, 1])
          g.paint([ahead(end, w, 6), ahead(end, w, 51)], 1.75, 'white', 0, s * (2.7 + i * 3.5), 0.085);
  }
}
/** How black a runway is along its length, landings from both ends. */
const rubber = (len: number, moved: number) => (v: number) => {
  const hill = (d: number) =>
    THREE.MathUtils.smoothstep(d, 60, 330) * (1 - THREE.MathUtils.smoothstep(d, 420, Math.min(1150, len * 0.5)));
  return Math.min(1, hill(v - moved) + 0.6 * hill(len - v) + 0.1);
};
/** The main runway with shoulders and blast pads, along its own axis. */
export function layRunway(g: Ground, r: Runway, concrete: boolean) {
  const h = r.len / 2,
    on = (v: number): Pt => fromRunway(r, 0, v),
    line = (a: number, b: number) => resample([on(a), on(b)], 15),
    side = r.width > 36 ? 7.5 : 3;
  // blast pads and shoulders first, slightly lower
  g.strip(line(h + 60, -h - 60), r.width / 2 + side, SHOULDER, LAYER.shoulder, undefined, 0, 0, UP.shoulder);
  g.strip(
    line(h + 2, -h - 2),
    r.width / 2 + 0.75,
    concrete ? RUNWAY_CONCRETE : RUNWAY,
    LAYER.main,
    rubber(r.len, r.displaced),
    0,
    0,
    UP.main,
  );
}

/** FAA precision markings, except the numbers. */
export function markRunway(g: Ground, r: Runway) {
  const h = r.len / 2,
    hw = r.width / 2,
    q = (x: number, v: number, w: number, l: number) =>
      g.paint(resample([fromRunway(r, x, v + l / 2), fromRunway(r, x, v - l / 2)], 30), w, 'white', 0, 0, 0.09);
  for (const s of [-1, 1]) q(s * (hw - 0.9), 0, 0.9, r.len);
  for (let v = -h + 100; v < h - 100; v += 61) q(0, v, 0.9, 36.6);
  for (const e of [-1, 1]) {
    // e = +1 is the landing end
    const at = (d: number) => e * (h - (e > 0 ? r.displaced : 0) - d),
      bars = Math.floor((hw - 3) / 3.5);
    for (let i = 0; i < bars; i++) for (const s of [-1, 1]) q(s * (2.7 + i * 3.5), at(6 + 22.9), 1.75, 45.7);
    // the threshold itself, across
    g.paint([fromRunway(r, -hw, at(1)), fromRunway(r, hw, at(1))], 1.5, 'white', 0, 0, 0.09);
    for (const s of [-1, 1]) {
      if (r.len < 1500) {
        q(s * 6, at(160), 4, 30);
        continue;
      }
      q(s * (hw - 11), at(311 + 22.9), 9.1, 45.7); // aiming point
      for (const [d, n] of [
        [152, 3],
        [457, 2],
        [610, 1],
      ])
        for (let k = 0; k < n; k++) q(s * (9.2 + 0.9 + k * 3.35), at(d + 11), 1.8, 22.9);
    }
  }
}
