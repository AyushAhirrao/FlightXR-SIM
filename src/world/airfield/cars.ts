// Road traffic on the real roads around an airport, and service vehicles on its own ones. Every vehicle follows its lane; at the end
// of a road it begins again. Close by they are full models, further away simple ones, and at night points of light.
import * as THREE from 'three';
import { ahead, bearing, dist, type Field, type Pt, resample } from '../../sim/field';
import { AIRPORTS } from '../../sim/places';
import { type Block, box, type Solid, type Solids, touch } from '../../sim/solid';
import { LOW_MEMORY } from '../assets';
import { sky } from '../mood';
import { heightAt } from '../terrain';
import { lightMaterial } from './lights';
import { Crowd, kitReady, type Model, sizeOf } from './kit';
import { blobAt, blobs, PAINTS } from './vehicles';

const MOST = LOW_MEMORY ? 110 : 300,
  /** a shadow this close, and nothing at all beyond the second distance, m */
  NEAR = LOW_MEMORY ? 390 : 780,
  FAR = LOW_MEMORY ? 2600 : 5000;
/** depth of the tunnels under runways, m */
const DEEP = 6,
  /** tunnels are looked up every so many metres */
  TEN = 10;
interface Road {
  p: Pt[];
  /** metres from the start to each point */
  at: number[];
  kind: number;
  lanes: number;
  one: boolean;
  /** traffic keeps left */
  left: boolean;
  /** how far below the ground, every `TEN` metres; null when it never is */
  deep: Float32Array | null;
  /** names of both ends, to find the roads that go on from there */
  ends: [string, string];
}
interface Car {
  road: Road;
  s: number;
  /** speed it likes, and speed right now */
  v: number;
  now: number;
  /** 1 along the points, -1 against them */
  dir: number;
  lane: number;
  /** to the right of the middle, m */
  side: number;
  kind: Model;
  size: [number, number, number];
  colour?: THREE.Color;
  i: number;
  /** seconds without getting anywhere */
  stuck: number;
  // where it is
  x: number;
  z: number;
  h: number;
  down: number;
  /** metres from the player */
  d: number;
}
const length = (q: Road) => q.at[q.at.length - 1],
  each = (q: Road) => Math.max(1, q.one ? q.lanes : Math.floor(q.lanes / 2)),
  sideOf = (q: Road, lane: number) =>
    q.one ? (lane - (each(q) - 1) / 2) * 3.5 : (1.75 + lane * 3.5) * (q.left ? -1 : 1),
  pace = (q: Road) => (q.kind === 2 ? 25 : q.kind === 1 ? 13 : 6);
/** What drives around: how often, and whether it is sold in many colours. */
const ROADS: [Model, number, boolean][] = [
    ['sedan1', 12, true],
    ['sedan2', 6, false],
    ['sedan3', 1.5, false],
    ['sedan4', 5, false],
    ['hatch', 9, true],
    ['wagon', 5, true],
    ['suv1', 10, true],
    ['suv2', 8, true],
    ['suv3', 7, false],
    ['suv4', 6, true],
    ['minivan', 7, true],
    ['pickup', 8, true],
    ['taxi', 3, false],
    ['van', 5, false],
    ['box', 4, false],
    ['bus', 1.5, false],
    ['coach', 1.5, false],
    ['shuttle', 1.5, false],
  ],
  SERVICE: [Model, number, boolean][] = [
    ['pickup', 3, false],
    ['van', 2, false],
    ['tractor', 3, false],
    ['box', 1, false],
    ['bus', 1.5, false],
    ['fuel', 1, false],
    ['suv1', 2, false],
    ['food', 0.7, false],
  ],
  LONG = new Set<Model>(['van', 'box', 'bus', 'coach', 'fuel', 'food']);
const choose = (list: typeof ROADS, t: number) => {
  t *= list.reduce((a, q) => a + q[1], 0);
  return list.find((q) => (t -= q[1]) <= 0) ?? list[0];
};

/** Service roads end where something stands on them; public roads dive under runways, taxiways and aprons. */
function pieces(q: Field['roads'][0], f: Field, solid: Solids): Road[] {
  const make = (p: Pt[], ends: [string, string], deep: Float32Array | null = null): Road => {
      const at = [0];
      for (let i = 1; i < p.length; i++) at.push(at[i - 1] + dist(p[i - 1], p[i]));
      return { ...q, p, at, deep, ends, left: AIRPORTS[f.id].region === 'mumbai' };
    },
    name = (p: Pt) => `${Math.round(p[0])}_${Math.round(p[1])}`,
    ends: [string, string] = [name(q.p[0]), name(q.p[q.p.length - 1])];
  if (q.kind === 0) {
    const out: Road[] = [],
      p = resample(q.p, 5),
      wide = (q.one ? q.lanes : 2) * 3.3;
    let run: Pt[] = [],
      from = 0;
    const flush = (to: number) => {
      if (run.length > 8)
        out.push(make(run, [from ? `${ends[0]}>${from}` : ends[0], to < p.length ? `${ends[0]}<${to}` : ends[1]]));
      run = [];
    };
    p.forEach((a, i) => {
      const y = heightAt(...a),
        w = i ? bearing(p[i - 1], a) : bearing(a, p[1]);
      if (f.offRunway(...a) > 3 && solid.free([box(a, w, wide, 7, y + 0.1, y + 3.4)])) {
        if (!run.length) from = i;
        run.push(a);
      } else flush(i);
    });
    flush(p.length);
    return out;
  }
  const r = make(q.p, ends),
    n = Math.ceil(length(r) / TEN) + 1,
    deep = new Float32Array(n),
    p = resample(q.p, TEN);
  let any = false;
  for (let i = 0; i < n; i++) {
    const k = Math.min(p.length - 1, Math.round((i * (p.length - 1)) / (n - 1))),
      a = p[k],
      y = heightAt(...a),
      way = k ? bearing(p[k - 1], a) : bearing(a, p[1] ?? a),
      inside = !solid.free([box(a, way, 5, TEN, y + 0.3, y + 3)]);
    if (f.offStrip(...a) < 4 || f.offRunway(...a) < 8 || f.onApron(...a) || inside) {
      deep[i] = DEEP;
      any = true;
    }
  }
  if (any)
    // ramps of eighty metres
    for (const d of [1, -1])
      for (let i = d > 0 ? 1 : n - 2; i >= 0 && i < n; i += d) deep[i] = Math.max(deep[i], deep[i - d] - DEEP / 8);
  r.deep = any ? deep : null;
  return [r];
}

export class Cars {
  private list: Car[] = [];
  private crowd: Crowd | null = null;
  private lights: THREE.Points | null = null;
  private under: THREE.InstancedMesh;
  private B = new THREE.Matrix4();
  private tick = 0;
  private joins = new Map<string, { q: Road; dir: number }[]>();
  private r: () => number;
  private roads: Road[] = [];
  /** where the player is */
  private px = 0;
  private pz = 0;
  constructor(
    private to: THREE.Object3D,
    f: Field,
    solid: Solids,
  ) {
    if (!kitReady()) return;
    let a = [...f.id].reduce((n, c) => n * 33 + c.charCodeAt(0), 5) >>> 0;
    const r = (this.r = () => (a = (a * 48271) % 2147483647) / 2147483647),
      mid: Pt = [f.rwy.x, f.rwy.z];
    const roads = f.roads
      .flatMap((q) => pieces(q, f, solid))
      .map((q) => ({ ...q, d: Math.min(...q.p.map((p) => dist(p, mid))) }))
      .filter((q) => length(q) > 30);
    // what goes on from where
    for (const q of roads)
      [1, -1].forEach((dir) => {
        if (dir < 0 && q.one) return;
        const k = q.ends[dir > 0 ? 0 : 1];
        if (!this.joins.has(k)) this.joins.set(k, []);
        this.joins.get(k).push({ q, dir });
      });
    this.roads = roads;
    // service roads first, then the busiest and nearest ones
    const wish = (q: Road & { d: number }) => (q.kind === 0 ? 0 : q.kind === 2 ? q.d * 0.6 : q.d);
    roads.sort((p, q) => wish(p) - wish(q));
    const taken = new Map<string, number[]>();
    for (const q of roads) {
      const l = length(q),
        gap = q.kind === 2 ? 55 : q.kind === 1 ? 85 : 190,
        n = Math.max(r() < l / gap ? 1 : 0, Math.floor((l / gap) * (q.kind === 2 ? q.lanes * 0.55 : 1)));
      for (let k = 0; k < n && this.list.length < MOST; k++) {
        const dir = q.one || r() < 0.5 ? 1 : -1,
          lane = Math.floor(r() * each(q)),
          [kind, , many] = choose(q.kind === 0 ? SERVICE : ROADS, r()),
          // not on top of another one
          key = `${roads.indexOf(q)}_${dir}_${lane}`,
          here = taken.get(key) ?? [];
        let at = r() * l;
        for (let t = 0; t < 8 && here.some((o) => Math.abs(o - at) < 18); t++) at = r() * l;
        if (here.some((o) => Math.abs(o - at) < 18)) continue;
        taken.set(key, [...here, at]);
        const v = pace(q) * (0.85 + r() * 0.3) * (LONG.has(kind) ? 0.85 : 1);
        this.list.push({
          road: q,
          s: at,
          v,
          now: v,
          dir,
          lane,
          side: sideOf(q, lane),
          kind,
          size: sizeOf(kind),
          colour: many ? new THREE.Color(PAINTS[Math.floor(r() * PAINTS.length)]) : undefined,
          i: 0,
          stuck: 0,
          x: 1e9,
          z: 0,
          h: 0,
          down: 0,
          d: 1e9,
        });
      }
    }
  }
  /** Cars near a place, as solid things. */
  near(x: number, z: number, reach: number): Solid[] {
    return this.list
      .filter((c) => c.down < 2 && Math.abs(c.x - x) < reach && Math.abs(c.z - z) < reach)
      .map((c) => ({ what: 'a vehicle', parts: [this.block(c)] }));
  }
  private block(c: Car, more = 0) {
    const y = heightAt(c.x, c.z);
    return box(ahead([c.x, c.z], c.h, more / 2), c.h, c.size[0], c.size[2] + more, y, y + c.size[1]);
  }

  private cells = new Map<number, Car[]>();
  private static key = (x: number, z: number) => Math.floor(x / 32) * 65536 + Math.floor(z / 32);
  /** How fast a car may go, for everything in front of it. */
  private allowed(c: Car, planes: Block[][], soon: Block[][]) {
    let v = c.v;
    const sin = Math.sin(c.h),
      cos = Math.cos(c.h),
      [w, , l] = c.size,
      reach = 10 + l + c.now * 2.4;
    for (let i = -1; i < 2; i++)
      for (let j = -1; j < 2; j++)
        for (const o of this.cells.get(Cars.key(c.x + sin * reach * 0.5 + i * 32, c.z - cos * reach * 0.5 + j * 32)) ??
          []) {
          if (o === c || Math.abs(o.down - c.down) > 3) continue;
          const dx = o.x - c.x,
            dz = o.z - c.z,
            front = dx * sin - dz * cos,
            lat = dx * cos + dz * sin,
            t = o.h - c.h,
            st = Math.abs(Math.sin(t)),
            ct = Math.abs(Math.cos(t)),
            long = (ct * o.size[2] + st * o.size[0]) / 2,
            wide = (st * o.size[2] + ct * o.size[0]) / 2,
            room = (w / 2 + wide + 0.4) as number;
          if (front > 0 && Math.abs(lat) < room) {
            const gap = front - l / 2 - long;
            // side by side: the later one in the list waits
            if (gap > -2 || this.list.indexOf(o) < this.list.indexOf(c)) v = Math.min(v, Math.max(0, (gap - 2) / 1.4));
          } else if (st > 0.3 && o.now > 1) {
            // it comes from the side: who is on the smaller road gives way
            const first =
              o.road.kind - c.road.kind || o.road.lanes - c.road.lanes || this.list.indexOf(c) - this.list.indexOf(o);
            if (first <= 0) continue;
            for (let q = 0.5; q < 3; q += 0.5) {
              const f2 = front + (Math.cos(t) * o.now - c.now) * q,
                l2 = lat + Math.sin(t) * o.now * q;
              if (Math.abs(l2) < room && Math.abs(f2) < l / 2 + long + 1) {
                v = Math.min(v, Math.max(0, (front - l / 2 - long - 3) / 1.6));
                break;
              }
            }
          }
        }
    if (c.down < 2)
      for (const p of soon) {
        if (!p.some((q) => Math.hypot(q.ring[0][0] - c.x, q.ring[0][1] - c.z) < 60)) continue;
        // already in the way: out of it, and quickly
        if (touch([this.block(c)], p)) continue;
        for (const q of [4, 9, 17, 27])
          if (touch([this.block(c, q)], p)) {
            v = Math.min(v, q <= 4 ? 0 : (q - 6) * 0.35);
            break;
          }
      }
    if (c.down < 2)
      for (const p of planes) {
        if (Math.hypot(p[0].ring[0][0] - c.x, p[0].ring[0][1] - c.z) > 90) continue;
        for (const q of [3, 8, 16, 26])
          if (touch([this.block(c, q)], p)) {
            v = Math.min(v, q <= 3 ? 0 : (q - 6) * 0.35);
            break;
          }
      }
    return v;
  }
  /** To another road of the same sort, out of sight and not on top of anybody. */
  private elsewhere(c: Car) {
    c.stuck = 0;
    for (let t = 0; t < 30; t++) {
      const q = this.roads[Math.floor(this.r() * this.roads.length)];
      if ((q.kind === 0) !== (c.road.kind === 0)) continue;
      const s = this.r() * length(q);
      let i = 0;
      while (i < q.at.length - 2 && s > q.at[i + 1]) i++;
      const k = (s - q.at[i]) / (q.at[i + 1] - q.at[i] || 1),
        x = q.p[i][0] + (q.p[i + 1][0] - q.p[i][0]) * k,
        z = q.p[i][1] + (q.p[i + 1][1] - q.p[i][1]) * k;
      if (Math.hypot(x - this.px, z - this.pz) < 250 || this.list.some((o) => Math.hypot(o.x - x, o.z - z) < 25))
        continue;
      c.v *= pace(q) / pace(c.road);
      c.road = q;
      c.s = s;
      c.i = i;
      c.dir = q.one || this.r() < 0.5 ? 1 : -1;
      c.lane = Math.min(c.lane, each(q) - 1);
      c.side = sideOf(q, c.lane);
      c.x = x;
      c.z = z;
      return;
    }
    // no room anywhere: wait here
    c.s = Math.max(0, Math.min(length(c.road), c.s));
  }
  /** At the end of a road: into the next one, or back. */
  private turn(c: Car) {
    const from = c.road,
      over = c.dir > 0 ? c.s - length(from) : -c.s,
      go = (this.joins.get(from.ends[c.dir > 0 ? 1 : 0]) ?? []).filter(({ q, dir }) => {
        if (q === from) return false;
        const [a, b] = dir > 0 ? [q.p[0], q.p[1]] : [q.p[q.p.length - 1], q.p[q.p.length - 2]],
          t = bearing(a, b) - c.h;
        return Math.cos(t) > -0.3;
      });
    if (go.length) {
      const { q, dir } = go[Math.floor(this.r() * go.length)];
      c.v *= pace(q) / pace(from);
      c.road = q;
      c.dir = dir;
    } else if (!from.one) {
      // turns round on the spot, and then moves over to its own side
      c.dir = -c.dir;
      c.side = -c.side;
    } else return this.elsewhere(c);
    c.lane = Math.min(c.lane, each(c.road) - 1);
    const l = length(c.road);
    c.s = Math.max(0, Math.min(l, c.dir > 0 ? over : l - over));
    c.i = c.dir > 0 ? 0 : c.road.at.length - 2;
  }
  private build() {
    this.crowd = new Crowd(this.list.length);
    for (const c of this.list) this.crowd.add(c.kind, c.colour);
    this.crowd.mesh.receiveShadow = true;
    this.to.add(this.crowd.mesh);
    this.under = blobs(this.list.length, true);
    this.under.frustumCulled = false;
    this.to.add(this.under);
    const g = new THREE.BufferGeometry(),
      n = this.list.length;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('tint', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute(
      'how',
      new THREE.BufferAttribute(
        new Float32Array(n * 2).map((_, i) => (i % 2 ? 0 : 1.5)),
        2,
      ),
    );
    this.lights = new THREE.Points(g, lightMaterial());
    this.lights.frustumCulled = false;
    this.lights.renderOrder = -2;
    this.to.add(this.lights);
  }
  private M = new THREE.Matrix4();
  private Q = new THREE.Quaternion();
  private P = new THREE.Vector3();
  private one = new THREE.Vector3(1, 1, 1);
  private up = new THREE.Vector3(0, 1, 0);
  private late = 0;

  /** `planes`: aircraft on the ground that may be in the way; `soon`: where they are about to be. */
  update(dt: number, x: number, z: number, up: number, planes: Block[][] = [], soon: Block[][] = []) {
    if (!this.list.length) return;
    this.px = x;
    this.pz = z;
    this.late += dt;
    const c0 = this.list[0].road.p[0],
      away = Math.hypot(c0[0] - x, c0[1] - z, up);
    // from far away nobody sees them move: seldom, or not at all
    if (away > FAR + 6000) {
      if (this.lights) this.lights.visible = this.under.visible = this.crowd.mesh.visible = false;
      return;
    }
    if (up > 500 && this.tick++ % 3) return;
    dt = this.late;
    this.late = 0;
    if (!this.lights) this.build();
    this.crowd.mesh.visible = true;
    const night = sky.night.value > 0.3,
      pos = this.lights.geometry.attributes.position as THREE.BufferAttribute,
      tint = this.lights.geometry.attributes.tint as THREE.BufferAttribute;
    let n = 0,
      shade = 0;
    this.cells.clear();
    for (const c of this.list) {
      const k = Cars.key(c.x, c.z),
        l = this.cells.get(k);
      if (l) l.push(c);
      else this.cells.set(k, [c]);
    }
    for (const c of this.list) {
      const v = this.allowed(c, planes, soon);
      c.now += THREE.MathUtils.clamp(v - c.now, -9 * dt, 2.2 * dt);
      if (v === 0 && c.now < 0.6) c.now = 0;
      c.stuck = c.now < 0.2 ? c.stuck + dt : 0;
      // nobody gives way for ever
      if (c.stuck > (c.d > 200 ? 12 : 45)) {
        this.elsewhere(c);
      }
    }
    for (let id = 0; id < this.list.length; id++) {
      const c = this.list[id];
      c.s += c.now * c.dir * dt;
      if (c.s > length(c.road) || c.s < 0) this.turn(c);
      const { at, p } = c.road;
      while (c.i < at.length - 2 && c.s > at[c.i + 1]) c.i++;
      while (c.i > 0 && c.s < at[c.i]) c.i--;
      const lane = sideOf(c.road, c.lane);
      c.side += THREE.MathUtils.clamp(lane - c.side, -1.5 * dt, 1.5 * dt);
      const a = p[c.i],
        b = p[c.i + 1],
        len = at[c.i + 1] - at[c.i] || 1,
        k = (c.s - at[c.i]) / len,
        w = bearing(a, b) + (c.dir < 0 ? Math.PI : 0),
        // ease into the next piece of road
        next = c.dir > 0 ? p[Math.min(p.length - 1, c.i + 2)] : p[Math.max(0, c.i - 1)],
        here = c.dir > 0 ? b : a,
        left = c.dir > 0 ? (1 - k) * len : k * len,
        turn = left < 9 && next !== here ? bearing(here, next) - w : 0,
        h = w + Math.atan2(Math.sin(turn), Math.cos(turn)) * 0.5 * Math.max(0, 1 - left / 9),
        cx = a[0] + (b[0] - a[0]) * k + Math.cos(h) * c.side,
        cz = a[1] + (b[1] - a[1]) * k + Math.sin(h) * c.side,
        d = Math.hypot(cx - x, cz - z, up);
      c.x = cx;
      c.z = cz;
      c.h = h;
      c.d = d;
      c.down = c.road.deep ? c.road.deep[Math.min(c.road.deep.length - 1, Math.round(c.s / TEN))] : 0;
      const shown = d < FAR && c.down < DEEP - 0.5;
      this.crowd.seen(id, d, shown ? FAR : 0);
      if (!shown) continue;
      const y = heightAt(cx, cz) + 0.1 - c.down;
      this.crowd.place(id, this.M.compose(this.P.set(cx, y, cz), this.Q.setFromAxisAngle(this.up, -h), this.one));
      if (d < NEAR && c.down < 0.3) this.under.setMatrixAt(shade++, blobAt(c.kind, this.M, this.B));
      if (night && c.down < 1) {
        // white when it comes, red when it goes
        const comes = Math.sin(h) * (x - cx) - Math.cos(h) * (z - cz) > 0;
        pos.setXYZ(n, cx + Math.sin(h) * (comes ? 2.3 : -2.3), y + 0.7, cz - Math.cos(h) * (comes ? 2.3 : -2.3));
        if (comes) tint.setXYZ(n, 1, 0.93, 0.8);
        else tint.setXYZ(n, 0.75, 0.03, 0.01);
        n++;
      }
    }
    this.under.count = shade;
    this.under.visible = shade > 0;
    this.under.instanceMatrix.needsUpdate = true;
    this.lights.visible = n > 0;
    if (n) {
      this.lights.geometry.setDrawRange(0, n);
      pos.needsUpdate = tint.needsUpdate = true;
    }
  }
}
