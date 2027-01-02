// What stands on the apron: aircraft of mixed types and airlines, jet bridges, service vehicles, floodlights. Chosen by a fixed
// dice roll per airport, so an airport looks the same on every visit but no two stands look alike.
import { ON_TARMAC } from './ground';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ahead, bearing, dist, type Field, inside, type Pt, type Stand } from '../../sim/field';
import { aircraft, along, beside, type Block, box, type Solid, Solids, wider } from '../../sim/solid';
import { LOW_MEMORY } from '../assets';
import { mood, SUN_DIR } from '../mood';
import { painted, standing } from '../shadows';
import { heightAt } from '../terrain';
import { Lamps } from './lights';
import { Crowd, kitReady, type Model, sizeOf } from './kit';
import { blobAt, blobs, cone, kitMaterial } from './vehicles';
import { AIRLINE_COUNT, Fleet, type Parked, planeGeometry, PLANES, type PlaneType } from './planes';

const dice = (seed: number) => {
  let a = (seed * 2654435761) >>> 0 || 1;
  return () => (a = (a * 48271) % 2147483647) / 2147483647;
};
const UP = new THREE.Vector3(0, 1, 0);
const end = (s: Stand) => s.p[s.p.length - 1];
/** Metres from a place to a line. */
const away = (p: Pt, l: Pt[]) => {
  let m = Infinity;
  for (let i = 1; i < l.length; i++) {
    const [a, b] = [l[i - 1], l[i]],
      dx = b[0] - a[0],
      dz = b[1] - a[1],
      t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
    m = Math.min(m, Math.hypot(a[0] + dx * t - p[0], a[1] + dz * t - p[1]));
  }
  return m;
};

// ---------- small models: boxes with a colour per corner ----------
type Piece = [w: number, h: number, l: number, x: number, y: number, z: number, colour: number, tilt?: number];
function model(list: Piece[], wheels: [x: number, z: number, r: number][] = []) {
  const col = new THREE.Color(),
    paint = (g: THREE.BufferGeometry, c: number) => {
      col.set(c);
      const n = g.attributes.position.count,
        a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) col.toArray(a, i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(a, 3));
      g.deleteAttribute('uv');
      // dark bands are glass, tunnels have ribbed walls, the rest is painted metal
      const kind = c === BAND ? 1 : c === TUNNEL || c === INNER ? 8 : 6;
      g.setAttribute('kind', new THREE.BufferAttribute(new Float32Array(n).fill(kind), 1));
      return g.index ? g.toNonIndexed() : g;
    };
  return mergeGeometries([
    ...list.map(([w, h, l, x, y, z, c, t]) => {
      const g = new THREE.BoxGeometry(w, h, l);
      if (t) g.rotateX(t);
      return paint(g.translate(x, y + h / 2, z), c);
    }),
    ...wheels.flatMap(([x, z, r]) =>
      [-1, 1].map((s) =>
        paint(new THREE.CylinderGeometry(r, r, 0.24, 10).rotateZ(Math.PI / 2).translate(s * x, r, z), 0x141414),
      ),
    ),
  ]);
}
// ---------- jet bridges ----------
const TUNNEL = 0xc9cdd0,
  INNER = 0xdfe2e4,
  BAND = 0x1a232b;
/** Unit pieces; length runs along -z from 0 to 1. */
const BRIDGE = {
  outer: () =>
    stretch([
      [3.5, 3, 1, 0, -1.5, -0.5, TUNNEL],
      [3.54, 0.8, 0.98, 0, -0.35, -0.5, BAND],
      [3.7, 0.16, 1, 0, 1.45, -0.5, 0x8d9296],
      [3.7, 0.25, 1, 0, -1.62, -0.5, 0x6f757a],
    ]),
  inner: () =>
    stretch([
      [3, 2.6, 1, 0, -1.3, -0.5, INNER],
      [3.04, 0.7, 0.98, 0, -0.3, -0.5, BAND],
      [3.1, 0.2, 1, 0, -1.42, -0.5, 0x6f757a],
    ]),
  cab: () =>
    model([
      [3.9, 3.1, 2.8, 0, -1.55, -1.2, 0xb9bec2],
      [3.95, 0.9, 2.2, 0, -0.1, -1.3, BAND],
      [3.6, 2.7, 0.7, 0, -1.4, -2.85, 0x24282c],
      [3.9, 0.15, 3.4, 0, 1.55, -1.4, 0xe0a81c],
    ]),
  root: () =>
    model([
      [4.4, 3.4, 4.4, 0, -1.7, 0, 0xb4b9bd],
      [4.6, 0.2, 4.6, 0, 1.7, 0, 0x8d9296],
    ]),
  // legs reach from the floor of the tunnel to the ground: height 1
  leg: () =>
    model([
      [0.5, 1, 0.5, -1.15, -1, 0, 0x8a9095],
      [0.5, 1, 0.5, 1.15, -1, 0, 0x8a9095],
      [3.1, 0.05, 0.9, 0, -0.96, 0, 0xe0a81c],
      [0.45, 0.16, 1, -1.15, -1, 0, 0x151515],
      [0.45, 0.16, 1, 1.15, -1, 0, 0x151515],
    ]),
  post: () => model([[1.1, 1, 1.1, 0, -1, 0, 0xa4a9ad]]),
};
function stretch(list: Piece[]) {
  return model(list);
}
type Part = keyof typeof BRIDGE;
interface Gangway {
  root: Pt;
  floor: number;
  y: number;
  /** where the cab is now: 0 parked back, 1 at the door */
  k: number;
  stand: Stand;
  i: number;
  set: Record<Part, THREE.InstancedMesh>;
  solid: Solid | null;
}
/** Door of an aircraft on a stand, left side; and how high its sill is. */
const doorOf = (s: Stand, t: PlaneType): [Pt, number] => {
  const p = PLANES[t],
    nose = ahead(end(s), s.hdg, p.nose),
    at = ahead(ahead(nose, s.hdg, -p.dia * 1.28), s.hdg - Math.PI / 2, p.dia / 2 + 0.15);
  return [at, p.up - p.dia * 0.16];
};

export class Apron {
  readonly parked: {
    p: Parked;
    stand: Stand | null;
  }[] = [];
  private bridges: Gangway[] = [];
  private fixtures: { i: number; stand: Stand; u: number; at: THREE.Vector3; solid: Solid }[] = [];
  private crowd: Crowd | null = null;
  private cones: { im: THREE.InstancedMesh; stand: Stand[] } | null = null;
  private tick = 0;
  private under: THREE.InstancedMesh | null = null;
  private shadows: THREE.InstancedMesh[] = [];
  readonly stands: Map<Stand, PlaneType> = new Map();

  private bodies = new Map<Parked, Solid>();
  private body = (p: Parked) => aircraft(PLANES[p.type], [p.x, p.z], p.y, p.hdg);

  constructor(
    to: THREE.Object3D,
    private f: Field,
    env: THREE.Texture | null,
    /** everything solid at this airport; the buildings are in it already */
    private solid: Solids,
  ) {
    const r = dice([...f.id].reduce((a, c) => a * 31 + c.charCodeAt(0), 7)),
      list: { p: Parked; stand: Stand | null }[] = [],
      most = LOW_MEMORY ? 70 : 150;
    const free = (at: Pt, span: number) =>
      list.every((o) => Math.hypot(o.p.x - at[0], o.p.z - at[1]) > (span + PLANES[o.p.type].span) / 2 + 2.5);
    // the ones near the runway first: they are seen most
    const order = [...f.stands].sort((a, b) => f.offRunway(...end(a)) - f.offRunway(...end(b)));
    for (const s of order) {
      if (list.length > most) break;
      if (r() < 0.24) continue;
      const jet = !!s.bridge || (f.rwy.width > 40 && dist(s.p[0], end(s)) > 30 && s.room > 30),
        q = r();
      let t: PlaneType = !jet
        ? 'ga'
        : s.room > 62 && q < 0.5
          ? 'b777'
          : s.room > 36
            ? (['a320', 'b737', 'a321', 'b737', 'a320', 'crj', 'a321'] as const)[Math.floor(q * 7)]
            : s.room > 25
              ? 'crj'
              : 'ga';
      // what the neighbours leave room for
      const at = end(s);
      if (!free(at, PLANES[t].span)) t = free(at, PLANES.crj.span) && jet ? 'crj' : 'ga';
      if (!free(at, PLANES[t].span) || (t === 'ga' && s.bridge)) continue;
      // tail clear of the taxiway
      if (t !== 'ga' && f.offRunway(...ahead(at, s.hdg, -PLANES[t].len)) < 20) continue;
      const p: Parked = {
        type: t,
        x: at[0],
        y: heightAt(...at),
        z: at[1],
        hdg: s.hdg,
        air: Math.floor(r() * AIRLINE_COUNT),
      };
      // the nose may reach up to the terminal, but not into it, and nothing hangs over a taxiway
      if (!this.fits(p) && (t === 'crj' || !jet || !this.fits({ ...p, type: 'crj' }))) continue;
      if (!this.fits(p)) p.type = t = 'crj';
      this.bodies.set(p, this.solid.add('another aircraft', this.body(p)));
      list.push({ stand: s, p });
      this.stands.set(s, t);
    }
    this.small(list, r);
    this.fly(to, list, env);
    this.gangways(to, env);
    this.masts(to);
    this.service(to, r, env);
  }

  /** Room for this aircraft: not in anything, and its tail and wing tips clear of whoever taxies past. */
  private fits(p: Parked) {
    const a = PLANES[p.type],
      at: Pt = [p.x, p.z],
      aft = a.nose - a.len;
    if (!this.solid.free(wider(this.body(p), 0.5))) return false;
    if (p.type === 'ga') return true;
    const tips: Pt[] = [
      beside(at, p.hdg, 0, aft),
      beside(at, p.hdg, a.span / 2, aft * 0.6),
      beside(at, p.hdg, -a.span / 2, aft * 0.6),
    ];
    return tips.every((q) => this.f.strips.every((t) => t.lane || t.width < 14 || away(q, t.p) > 19.5));
  }
  /** Light aircraft in rows on the aprons that airliners do not use. */
  private small(list: { p: Parked; stand: Stand | null }[], r: () => number) {
    const { f } = this;
    let left = LOW_MEMORY ? 30 : 60;
    for (const a of f.aprons) {
      if (a.ring.length < 3 || f.stands.some((s) => s.bridge && dist(end(s), a.ring[0]) < 400)) continue;
      let hdg = 0,
        l = 0;
      a.ring.forEach((p, i) => {
        const q = a.ring[(i + 1) % a.ring.length];
        if (dist(p, q) > l) [l, hdg] = [dist(p, q), bearing(p, q)];
      });
      const o = a.ring[0];
      for (let u = -30; u < 30 && left > 0; u++)
        for (let v = -30; v < 30 && left > 0; v++) {
          const p = ahead(ahead(o, hdg, u * 14.5 + 7), hdg + Math.PI / 2, v * 15 + 8);
          if (r() > 0.5) continue;
          if (![0, 1, 2, 3].every((k) => inside(ahead(p, (k * Math.PI) / 2, 8), a.ring))) continue;
          if (f.offStrip(...p) < 13 || f.offRunway(...p) < 40) continue;
          if (f.hangars.some((h) => h.ring.some((q) => dist(q, p) < 14) || inside(p, h.ring))) continue;
          if (!list.every((q) => Math.hypot(q.p.x - p[0], q.p.z - p[1]) > (PLANES[q.p.type].span + 11) / 2 + 2))
            continue;
          if (f.stands.some((s) => dist(end(s), p) < 16)) continue;
          const one: Parked = {
            type: 'ga',
            x: p[0],
            y: heightAt(...p),
            z: p[1],
            hdg: hdg + Math.PI / 2 + (v % 2 ? Math.PI : 0) + (r() - 0.5) * 0.08,
            air: Math.floor(r() * 8),
          };
          if (!this.fits(one)) continue;
          left--;
          this.bodies.set(one, this.solid.add('another aircraft', this.body(one)));
          list.push({ stand: null, p: one });
        }
    }
  }
  private fleet: Fleet;
  private fly(to: THREE.Object3D, list: { p: Parked; stand: Stand | null }[], env: THREE.Texture | null) {
    this.fleet = new Fleet(
      to,
      list.map((q) => q.p),
      env,
    );
    const groups = new Map<PlaneType, typeof list>();
    for (const q of list) {
      if (!groups.has(q.p.type)) groups.set(q.p.type, []);
      groups.get(q.p.type).push(q);
    }
    for (const [type, g] of groups) {
      const shadow = new THREE.InstancedMesh(shadowGeometry(type), shadowMaterial(type), g.length);
      shadow.renderOrder = 2;
      shadow.userData.list = g.map((q) => q.p);
      this.shadows.push(shadow);
      to.add(shadow);
    }
    this.parked.push(...list);
    this.relight();
  }
  /** Shadows follow the hour. */
  relight() {
    const k = 1 / Math.max(0.2, SUN_DIR.y),
      M = new THREE.Matrix4(),
      Q = new THREE.Quaternion();
    for (const s of this.shadows) {
      (s.userData.list as Parked[]).forEach((p, i) => {
        const h = PLANES[p.type].up * 0.85 * k;
        M.compose(
          new THREE.Vector3(p.x - SUN_DIR.x * h, p.y + 0.06, p.z - SUN_DIR.z * h),
          Q.setFromAxisAngle(UP, -p.hdg),
          new THREE.Vector3(1, 1, 1),
        );
        if (this.gone.has(p)) M.scale(new THREE.Vector3(0, 0, 0));
        s.setMatrixAt(i, M);
      });
      s.instanceMatrix.needsUpdate = true;
      s.computeBoundingSphere();
      (s.material as THREE.MeshBasicMaterial).opacity = mood.night > 0.9 ? 0.35 : 0.66 - 0.2 * mood.night;
    }
  }
  private gone = new Set<Parked>();

  /** Bodies with more or less detail, by distance. */
  update(x: number, z: number, up: number) {
    this.fleet.update(x, z, up);
    if (!this.crowd || this.tick-- > 0) return;
    this.tick = 15;
    for (const v of this.fixtures) if (v.u >= 0) this.crowd.seen(v.i, Math.hypot(v.at.x - x, v.at.z - z, up), 4500);
  }

  /** Take away whatever stands where the player's aircraft is, or comes back to, and whatever its wings would touch on `way`. */
  clear(at: Pt, span: number, way: Block[] = []) {
    const zero = new THREE.Matrix4().makeScale(0, 0, 0),
      hit = new Set(way.length ? this.solid.hits(way) : []);
    for (const q of this.parked) {
      if (this.gone.has(q.p)) continue;
      const s = this.bodies.get(q.p);
      if (Math.hypot(q.p.x - at[0], q.p.z - at[1]) > (span + PLANES[q.p.type].span) / 2 + 4 && !hit.has(s)) continue;
      this.gone.add(q.p);
      this.solid.remove(s);
      this.fleet.hide(this.parked.indexOf(q));
    }
    for (const v of this.fixtures) {
      if (v.u < 0 || (dist(end(v.stand), at) > 12 && !hit.has(v.solid))) continue;
      this.solid.remove(v.solid);
      this.crowd.seen(v.i, 1, 0);
      this.under.setMatrixAt(v.u, zero);
      this.under.instanceMatrix.needsUpdate = true;
      v.u = -1;
    }
    this.cones?.stand.forEach((s, i) => {
      if (dist(end(s), at) > 12) return;
      this.cones.im.setMatrixAt(i, zero);
      this.cones.im.instanceMatrix.needsUpdate = true;
    });
    this.relight();
  }

  // ---------- jet bridges ----------
  private gangways(to: THREE.Object3D, env: THREE.Texture | null) {
    const list = this.f.stands.filter((s) => s.bridge),
      groups = new Map<string, Stand[]>();
    for (const s of list) {
      const k = `${Math.floor(s.bridge[0] / 900)}_${Math.floor(s.bridge[1] / 900)}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(s);
    }
    for (const g of groups.values()) {
      const set = {} as Gangway['set'];
      for (const k of Object.keys(BRIDGE) as Part[]) {
        set[k] = new THREE.InstancedMesh((pieces[k] ??= BRIDGE[k]()), kitMaterial(env), g.length);
        to.add(standing(set[k]));
      }
      g.forEach((s, i) => {
        const t = this.stands.get(s),
          y = heightAt(...s.bridge),
          b: Gangway = {
            root: s.bridge,
            floor: y + 4.9,
            y,
            k: t && t !== 'ga' ? 1 : 0,
            stand: s,
            i,
            set,
            solid: null,
          },
          own = this.parked.find((q) => q.stand === s),
          mine = own && this.bodies.get(own.p);
        this.bridges.push(b);
        // not through a neighbour: then it stays folded back, or there is none
        let way = this.pose(b, t ?? 'a320');
        if (b.k && !this.solid.free(way.slice(1), (o) => o === mine)) {
          b.k = 0;
          way = this.pose(b, t);
        }
        if (!this.solid.free(way.slice(1))) {
          for (const k of Object.keys(set) as Part[]) set[k].setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0));
          b.i = -1;
        } else b.solid = this.solid.add('a jet bridge', way);
      });
      for (const m of Object.values(set)) m.computeBoundingSphere();
    }
  }
  /** Rotunda at the building, two tunnels sliding into each other, cab at the door, legs on wheels. */
  private pose(b: Gangway, type: PlaneType): Block[] {
    const s = b.stand,
      [door, sill] = doorOf(s, type),
      ground = heightAt(...door),
      // pulled back: shorter, and swung away from the wing
      far = ahead(ahead(door, s.hdg - Math.PI / 2, 9), s.hdg, 3.5),
      e = b.k * b.k * (3 - 2 * b.k),
      at: Pt = [far[0] + (door[0] - far[0]) * e, far[1] + (door[1] - far[1]) * e],
      y1 = b.floor + (ground + sill + 1.35 - b.floor) * (0.25 + 0.75 * e),
      // the cab faces the aircraft
      face = s.hdg + Math.PI / 2,
      joint = ahead(at, face, -3.1),
      way = bearing(b.root, joint),
      l = Math.max(4, dist(b.root, joint)),
      tilt = Math.atan2(y1 - b.floor, l),
      M = new THREE.Matrix4(),
      E = new THREE.Euler(tilt, -way, 0, 'YXZ'),
      Q = new THREE.Quaternion().setFromEuler(E),
      level = new THREE.Quaternion().setFromAxisAngle(UP, -way),
      V = (p: Pt, y: number) => new THREE.Vector3(p[0], y, p[1]),
      on = (k: number) => V(ahead(b.root, way, l * k), b.floor + (y1 - b.floor) * k),
      put = (k: Part, p: THREE.Vector3, q: THREE.Quaternion, sx = 1, sy = 1, sz = 1) =>
        b.set[k].setMatrixAt(b.i, M.compose(p, q, new THREE.Vector3(sx, sy, sz)));
    put('root', V(b.root, b.floor), level);
    put('post', V(b.root, b.floor - 1.6), level, 1, b.floor - 1.6 - b.y, 1);
    put('outer', on(0.02), Q, 1, 1, l * 0.58);
    put('inner', on(0.42), Q, 1, 1, l * 0.6);
    const leg = on(0.84);
    put('leg', leg.clone().setY(leg.y - 1.4), level, 1, Math.max(0.5, leg.y - 1.4 - heightAt(leg.x, leg.z)), 1);
    put('cab', V(joint, y1), new THREE.Quaternion().setFromAxisAngle(UP, -face));
    for (const m of Object.values(b.set)) m.instanceMatrix.needsUpdate = true;
    // the first piece belongs to the building
    const tunnel = (k0: number, k1: number) => {
      const y = [k0, k1].map((k) => b.floor + (y1 - b.floor) * k);
      return box(
        ahead(b.root, way, (l * (k0 + k1)) / 2),
        way,
        3.6,
        l * (k1 - k0),
        Math.min(...y) - 1.6,
        Math.max(...y) + 1.6,
      );
    };
    return [
      box(b.root, way, 4.4, 4.4, b.y, b.floor + 1.8),
      tunnel(Math.min(0.5, 7 / l), 0.6),
      tunnel(0.6, 1),
      box(ahead(joint, face, 1.5), face, 3.7, 3, y1 - 1.6, y1 + 1.7),
      box([leg.x, leg.z], way, 3.2, 1.1, heightAt(leg.x, leg.z), leg.y),
    ];
  }
  /** Move the bridge of a stand: 1 at the door, 0 clear of the aircraft. */
  bridge(s: Stand, k: number, type: PlaneType = 'a320') {
    const b = this.bridges.find((q) => q.stand === s);
    if (!b || b.i < 0) return !!b;
    b.k = k;
    this.solid.move(b.solid, this.pose(b, type));
    return true;
  }

  // ---------- vehicles ----------
  private service(to: THREE.Object3D, r: () => number, env: THREE.Texture | null) {
    const put: { k: Model | 'cone'; p: Pt; hdg: number; s: Stand }[] = [];
    // kept free while vehicles are put down: service roads, taxiways, and every empty stand with the way into it
    const keep: Solid[] = [],
      ways = new Map<Stand, Block[]>(),
      hold = (parts: Block[]) => keep.push(this.solid.add('', parts));
    for (const q of this.f.roads) if (q.kind === 0) hold(along(q.p, 7.6, -1e4, 1e4));
    for (const t of this.f.strips) if (!t.lane) hold(along(t.p, t.width + 5, -1e4, 1e4));
    for (const s of this.f.stands) {
      const y = heightAt(...end(s));
      const way = along(s.p, this.stands.get(s) === 'ga' ? 3 : 13, y - 5, y + 2.6);
      hold(way);
      if (this.stands.has(s)) ways.set(s, way);
      if (!this.stands.has(s) && s.room > 30) hold(aircraft(PLANES.a320, end(s), y, s.hdg));
    }
    const body = (q: { k: Model | 'cone'; p: Pt; hdg: number }): Block[] => {
        if (q.k === 'cone' || !kitReady()) return [];
        const [w, h, l] = sizeOf(q.k),
          y = heightAt(...q.p);
        return [box(q.p, q.hdg, w + 0.3, l + 0.3, y, y + h)];
      },
      solids = new Map<(typeof put)[0], Solid>(),
      // `own`: the way into its own stand may be used while an aircraft stands there
      room = (q: (typeof put)[0]) => {
        const b = body(q);
        if (!b.length) return true;
        const line = keep.find((o) => o.what === '' && o.parts === ways.get(q.s));
        if (!this.solid.free(b, (o) => o === line)) return false;
        solids.set(q, this.solid.add('a vehicle', b));
        return true;
      };
    let n = 0;
    for (const s of this.f.stands) {
      const t = this.stands.get(s);
      if (t === 'ga' || (!t && !s.bridge) || ++n > (LOW_MEMORY ? 26 : 60)) continue;
      const d = PLANES[t ?? 'a320'],
        at = (right: number, aft: number): Pt => ahead(ahead(end(s), s.hdg, -aft), s.hdg + Math.PI / 2, right),
        add = (k: Model | 'cone', right: number, aft: number, turn: number, chance: number) => {
          const hdg = s.hdg + turn + (r() - 0.5) * 0.1;
          if (r() >= chance) return false;
          // a few metres further along if the place is taken
          for (const d of k === 'cone' ? [0] : [0, 2, -2, 4.5, 7]) {
            const q = { k, p: at(right + Math.sign(right) * Math.abs(d) * 0.5, aft + d), hdg, s };
            if (!room(q)) continue;
            put.push(q);
            return true;
          }
          return false;
        },
        // a tractor with its carts behind it, in a slight bend
        bags = (right: number, aft: number, turn: number, chance: number) => {
          if (!add('tractor', right, aft, turn, chance)) return;
          let { p, hdg } = put[put.length - 1],
            gap = 3.3;
          const bend = (r() - 0.5) * 0.24;
          for (let i = 1 + Math.floor(r() * 3); i > 0; i--) {
            p = ahead(p, hdg, -gap / 2);
            hdg += bend;
            p = ahead(p, hdg, -gap / 2);
            gap = 3.1;
            const c = { k: 'cart' as const, p, hdg, s };
            if (!room(c)) return;
            put.push(c);
          }
        };
      if (t) {
        const side = d.dia / 2,
          big = d.dia > 3;
        // its belt rises towards the tail of the truck: it backs up to the hold, in front of the engine
        add('belt', side + 4.2, d.len * 0.085, Math.PI / 2, 0.55);
        if (big) add('loader', side + 4.6, d.len * 0.72, -Math.PI / 2, 0.3);
        else add('gpu', 2.6, -1.5, r(), 0.5);
        bags(side + 9.5, d.len * 0.24, 0.5 + r(), 0.75);
        bags(side + 10, d.len * 0.5, 2 + r(), 0.3);
        add('fuel', d.span * 0.24, d.len * 0.22, Math.PI * 0.55, 0.4);
        if (big) add('food', side + 5.2, d.len * 0.86, -Math.PI / 2, 0.3);
        add('tug', 0, -d.nose - 3.6, Math.PI, 0.7);
        add(r() < 0.5 ? 'van' : 'pickup', side + 15, d.len * 0.45, 2 + r() * 2, 0.45);
        if (big) add('gpu', -2.8, 1.5, Math.PI / 2, 0.4);
        if (!s.bridge && big) add('stairs', -side - 5.2, d.dia * 1.28 - d.nose, -Math.PI / 2, 0.8);
        for (const q of [-1, 1]) add('cone', q * (d.span / 2 + 0.6), d.len * 0.55, 0, 1);
        add('cone', 0, d.len - 2, 0, 1);
      } else {
        bags(21, 6, r() * 6, 0.5);
        add('tug', 19, 15, r() * 6, 0.35);
        if (r() < 0.3) add('gpu', 18, 2, r() * 6, 1);
      }
      if (!s.bridge) add(r() < 0.5 ? 'bus' : 'shuttle', -d.span / 2 - 5, 4, r() < 0.5 ? 0 : Math.PI, 0.4);
    }
    const M = new THREE.Matrix4(),
      Q = new THREE.Quaternion(),
      one = new THREE.Vector3(1, 1, 1),
      stand = (q: { p: Pt; hdg: number }) =>
        M.compose(new THREE.Vector3(q.p[0], heightAt(...q.p) + 0.01, q.p[1]), Q.setFromAxisAngle(UP, -q.hdg), one);
    for (const o of keep) this.solid.remove(o);
    const few = put.filter((q) => q.k === 'cone');
    if (few.length) {
      const im = new THREE.InstancedMesh(cone(), kitMaterial(env), few.length);
      few.forEach((q, i) => im.setMatrixAt(i, stand(q)));
      im.computeBoundingSphere();
      to.add(standing(im));
      this.cones = { im, stand: few.map((q) => q.s) };
    }
    const list = put.filter((q) => q.k !== 'cone') as { k: Model; p: Pt; hdg: number; s: Stand }[],
      solidOf = (q: (typeof list)[0]) => solids.get(q);
    if (!list.length || !kitReady()) return;
    this.crowd = new Crowd(list.length);
    const im = (this.under = blobs(list.length));
    list.forEach((q, u) => {
      const i = this.crowd.add(q.k);
      this.crowd.place(i, stand(q));
      im.setMatrixAt(u, blobAt(q.k, M, new THREE.Matrix4()));
      this.fixtures.push({
        i,
        stand: q.s,
        u,
        solid: solidOf(q),
        at: new THREE.Vector3(M.elements[12], 0, M.elements[14]),
      });
    });
    im.computeBoundingSphere();
    to.add(im, standing(this.crowd.mesh));
  }

  /** Floodlights in front of the buildings. */
  private masts(to: THREE.Object3D) {
    const at: Pt[] = [];
    for (const s of this.f.stands) {
      if (!s.bridge && !this.stands.has(s)) continue;
      for (const [u, v] of [
        [15, 7],
        [18, 8],
        [-17, 8],
        [15, 11],
      ]) {
        const p = beside(end(s), s.hdg, u, v),
          y = heightAt(...p),
          b = [box(p, 0, 1, 1, y, y + 22)];
        if (
          !at.every((q) => dist(p, q) > 70) ||
          this.f.strips.some((t) => away(p, t.p) < (t.width < 14 ? 9 : 20)) ||
          !this.solid.free(wider(b, 0.6))
        )
          continue;
        at.push(p);
        this.solid.add('a light mast', b);
        break;
      }
    }
    if (!at.length) return;
    const g = model([
        [0.36, 22, 0.36, 0, 0, 0, 0x9aa0a4],
        [3.6, 0.25, 0.3, 0, 21.6, 0, 0x8a9095],
        ...[-1.5, -0.5, 0.5, 1.5].map((x): Piece => [0.7, 0.4, 0.35, x, 21.8, 0.2, 0xdfe3e6]),
      ]),
      im = new THREE.InstancedMesh(g, kitMaterial(null), at.length),
      M = new THREE.Matrix4(),
      lamps = new Lamps();
    at.forEach((p, i) => {
      const y = heightAt(...p);
      im.setMatrixAt(i, M.makeTranslation(p[0], y, p[1]));
      lamps.add(p[0], y + 22.1, p[1], 0xffdfae, 3.4);
    });
    im.computeBoundingSphere();
    to.add(standing(im), lamps.build());
  }
}
const pieces: Partial<Record<Part, THREE.BufferGeometry>> = {};

// ---------- shadows of aircraft: the outline from above, soft ----------
const shadowG = new Map<PlaneType, THREE.BufferGeometry>(),
  shadowM = new Map<string, THREE.MeshBasicMaterial>();
/** Shadow of one moving aircraft. */
export function flatShadow(t: PlaneType) {
  const m = new THREE.Mesh(shadowGeometry(t), shadowMaterial(t, true));
  m.renderOrder = 2;
  return m;
}
function shadowGeometry(t: PlaneType) {
  if (!shadowG.has(t)) {
    const s = PLANES[t],
      w = s.span + 6,
      l = s.len + 6;
    shadowG.set(t, new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2).translate(0, 0, s.len / 2 - s.nose));
  }
  return shadowG.get(t);
}
/** `moving`: also where things that stand have real shadows. */
function shadowMaterial(t: PlaneType, moving = false) {
  const key = `${t} ${moving}`;
  if (!shadowM.has(key)) {
    const s = PLANES[t],
      N = 256,
      c = document.createElement('canvas'),
      w = s.span + 6,
      l = s.len + 6;
    c.width = c.height = N;
    const g = c.getContext('2d'),
      pos = planeGeometry(t).attributes.position;
    g.fillStyle = '#000';
    g.fillRect(0, 0, N, N);
    g.filter = 'blur(2px)';
    // every triangle of the model seen from above
    g.beginPath();
    for (let i = 0; i < pos.count; i += 3) {
      const p = [0, 1, 2].map((k): Pt => [
        ((pos.getX(i + k) + w / 2) / w) * N,
        ((pos.getZ(i + k) + s.nose + 3) / l) * N,
      ]);
      if ((p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[1][1] - p[0][1]) * (p[2][0] - p[0][0]) < 0) p.reverse();
      p.forEach((q, k) => (k ? g.lineTo(...q) : g.moveTo(...q)));
      g.closePath();
    }
    g.fillStyle = '#fff';
    g.fill('nonzero');
    const map = new THREE.CanvasTexture(c);
    map.flipY = true;
    const mat = new THREE.MeshBasicMaterial({
      color: 0x05070c,
      // as light as the real shadows next to it
      opacity: moving ? 0.8 : 1,
      alphaMap: map,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: ON_TARMAC - 20,
    });
    shadowM.set(key, moving ? mat : painted(mat));
  }
  return shadowM.get(key);
}
