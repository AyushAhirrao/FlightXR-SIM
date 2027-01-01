// What stands on the apron: aircraft of mixed types and airlines, jet bridges, service vehicles, floodlights. Chosen by a fixed
// dice roll per airport, so an airport looks the same on every visit but no two stands look alike.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ahead, bearing, dist, type Field, inside, type Pt, type Stand } from '../../sim/field';
import { LOW_MEMORY } from '../assets';
import { mood, sky, SUN_DIR } from '../mood';
import { heightAt } from '../terrain';
import { Lamps } from './lights';
import { AIRLINE_COUNT, type Parked, planeBatch, planeGeometry, PLANES, type PlaneType } from './planes';

const dice = (seed: number) => {
  let a = (seed * 2654435761) >>> 0 || 1;
  return () => (a = (a * 48271) % 2147483647) / 2147483647;
};
const UP = new THREE.Vector3(0, 1, 0);
const end = (s: Stand) => s.p[s.p.length - 1];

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
const GLASSY = 0x10161c;
export type VehicleKind = 'tug' | 'bags' | 'belt' | 'fuel' | 'food' | 'bus' | 'cones';
const MODELS: Record<VehicleKind, () => THREE.BufferGeometry> = {
  // pushback tractor, front at -z
  tug: () =>
    model(
      [
        [2.6, 0.75, 6.4, 0, 0.45, 0, 0xe8b418],
        [2.5, 0.35, 2.2, 0, 1.2, 1.9, 0xe8b418],
        [1.5, 1.15, 1.7, -0.45, 1.2, -1.9, 0xe2e4e6],
        [1.52, 0.55, 1.72, -0.45, 1.6, -1.9, GLASSY],
        [0.16, 0.16, 4.4, 0, 0.55, -5.2, 0xc43a22],
        [0.25, 0.22, 0.25, -0.45, 2.35, -1.9, 0xff8a1a],
      ],
      [
        [1.15, -2, 0.55],
        [1.15, 2, 0.55],
      ],
    ),
  bags: () =>
    model(
      [
        [1.3, 0.5, 2.4, 0, 0.35, 0, 0x2d6fb5],
        [1.2, 0.9, 0.12, 0, 0.85, 0.5, 0x2d6fb5],
        ...[3, 6.2].flatMap((z): Piece[] => [
          [1.6, 0.15, 2.7, 0, 0.5, z, 0x5b6064],
          [1.5, 1.1, 2.5, 0, 0.65, z, z > 4 ? 0x4b4e57 : 0x7a4a35],
          [1.65, 0.08, 2.75, 0, 1.85, z, 0xd7dadc],
        ]),
      ],
      [
        [0.6, -0.7, 0.3],
        [0.7, 2.1, 0.22],
        [0.7, 3.9, 0.22],
        [0.7, 5.3, 0.22],
        [0.7, 7.1, 0.22],
      ],
    ),
  belt: () =>
    model(
      [
        [2, 0.5, 4.2, 0, 0.35, 0.6, 0xe7e9ea],
        [0.9, 0.9, 1.1, -0.55, 0.85, 1.6, 0xe7e9ea],
        [0.95, 0.2, 7.6, 0.35, 1.45, -0.4, 0x2b2e31, 0.27],
      ],
      [
        [0.85, -0.7, 0.34],
        [0.85, 1.9, 0.34],
      ],
    ),
  fuel: () =>
    model(
      [
        [2.45, 0.5, 9.6, 0, 0.75, 0, 0x3a3f44],
        [2.3, 1.75, 6.9, 0, 1.2, 1.2, 0xf0f1f1],
        [2.32, 0.35, 6.92, 0, 1.75, 1.2, 0x1f6a3a],
        [2.4, 1.9, 2, 0, 0.85, -3.7, 0xf0f1f1],
        [2.42, 0.75, 1.6, 0, 1.75, -3.95, GLASSY],
      ],
      [
        [1.05, -3.4, 0.5],
        [1.05, 2, 0.5],
        [1.05, 3.3, 0.5],
      ],
    ),
  food: () =>
    model(
      [
        [2.4, 0.5, 8, 0, 0.7, 0, 0x3a3f44],
        [2.5, 2.4, 5.6, 0, 1.2, 1.1, 0xf5f6f6],
        [2.52, 0.5, 5.62, 0, 2.2, 1.1, 0xc4352b],
        [2.35, 1.7, 1.9, 0, 0.85, -3, 0xf5f6f6],
        [2.37, 0.7, 1.5, 0, 1.6, -3.2, GLASSY],
      ],
      [
        [1.05, -2.8, 0.48],
        [1.05, 2.4, 0.48],
      ],
    ),
  bus: () =>
    model(
      [
        [2.9, 2.5, 12.5, 0, 0.4, 0, 0xeff1f2],
        [2.93, 1.15, 11.9, 0, 1.35, 0, GLASSY],
        [2.94, 0.25, 12.52, 0, 0.75, 0, 0x1a5fa8],
      ],
      [
        [1.3, -4, 0.48],
        [1.3, 3.8, 0.48],
      ],
    ),
  cones: () =>
    model([
      [0.34, 0.05, 0.34, 0, 0, 0, 0x222222],
      [0.17, 0.62, 0.17, 0, 0.05, 0, 0xf2581c],
      [0.18, 0.16, 0.18, 0, 0.3, 0, 0xffffff],
    ]),
};
const geos = new Map<VehicleKind, THREE.BufferGeometry>();
export const vehicleGeometry = (k: VehicleKind) => {
  if (!geos.has(k)) geos.set(k, MODELS[k]());
  return geos.get(k);
};
let kitM: THREE.MeshStandardMaterial;
/** Painted metal, floodlit at night. */
export function kitMaterial(env: THREE.Texture | null) {
  if (kitM) return kitM;
  kitM = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, envMap: env, envMapIntensity: 0.7 });
  kitM.onBeforeCompile = (s) => {
    s.uniforms.uNight = sky.night;
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;')
      .replace(
        '#include <emissivemap_fragment>',
        'totalEmissiveRadiance += uNight * diffuseColor.rgb * vec3(0.3, 0.27, 0.22);',
      );
  };
  return kitM;
}

// ---------- jet bridges ----------
const TUNNEL = 0xc9cdd0,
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
      [3, 2.6, 1, 0, -1.3, -0.5, 0xdfe2e4],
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
    im: THREE.InstancedMesh;
    i: number;
    shadow: THREE.InstancedMesh;
  }[] = [];
  private bridges: Gangway[] = [];
  private fixtures: { im: THREE.InstancedMesh; i: number; stand: Stand }[] = [];
  private shadows: THREE.InstancedMesh[] = [];
  readonly stands: Map<Stand, PlaneType> = new Map();

  constructor(
    to: THREE.Object3D,
    private f: Field,
    env: THREE.Texture | null,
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
            ? (['a320', 'b737', 'a321', 'b737', 'a320', 'crj', 'atr'] as const)[Math.floor(q * 7)]
            : s.room > 25
              ? q < 0.6
                ? 'crj'
                : 'atr'
              : 'ga';
      // what the neighbours leave room for
      const at = end(s);
      if (!free(at, PLANES[t].span)) t = free(at, PLANES.crj.span) && jet ? 'crj' : 'ga';
      if (!free(at, PLANES[t].span) || (t === 'ga' && s.bridge)) continue;
      // tail clear of the taxiway
      if (t !== 'ga' && f.offRunway(...ahead(at, s.hdg, -PLANES[t].len)) < 20) continue;
      list.push({
        stand: s,
        p: { type: t, x: at[0], y: heightAt(...at), z: at[1], hdg: s.hdg, air: Math.floor(r() * AIRLINE_COUNT) },
      });
      this.stands.set(s, t);
    }
    this.small(list, r);
    this.fly(to, list, env);
    this.gangways(to, env);
    this.service(to, r, env);
    this.masts(to);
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
          left--;
          list.push({
            stand: null,
            p: {
              type: 'ga',
              x: p[0],
              y: heightAt(...p),
              z: p[1],
              hdg: hdg + Math.PI / 2 + (v % 2 ? Math.PI : 0) + (r() - 0.5) * 0.08,
              air: Math.floor(r() * 8),
            },
          });
        }
    }
  }
  private fly(to: THREE.Object3D, list: { p: Parked; stand: Stand | null }[], env: THREE.Texture | null) {
    const groups = new Map<string, typeof list>();
    for (const q of list) {
      const k = `${q.p.type}_${Math.floor(q.p.x / 900)}_${Math.floor(q.p.z / 900)}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(q);
    }
    for (const [k, g] of groups) {
      const type = k.split('_')[0] as PlaneType,
        im = planeBatch(
          type,
          g.map((q) => q.p),
          env,
        ),
        shadow = new THREE.InstancedMesh(shadowGeometry(type), shadowMaterial(type), g.length);
      shadow.renderOrder = 2;
      shadow.userData.list = g.map((q) => q.p);
      this.shadows.push(shadow);
      to.add(im, shadow);
      g.forEach((q, i) => this.parked.push({ ...q, im, i, shadow }));
    }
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

  /** Take away whatever stands where the player's aircraft is, or comes back to. */
  clear(at: Pt, span: number) {
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const q of this.parked) {
      if (this.gone.has(q.p) || Math.hypot(q.p.x - at[0], q.p.z - at[1]) > (span + PLANES[q.p.type].span) / 2 + 4)
        continue;
      this.gone.add(q.p);
      q.im.setMatrixAt(q.i, zero);
      q.im.instanceMatrix.needsUpdate = true;
    }
    for (const v of this.fixtures) {
      if (dist(end(v.stand), at) > 12) continue;
      v.im.setMatrixAt(v.i, zero);
      v.im.instanceMatrix.needsUpdate = true;
    }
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
        to.add(set[k]);
      }
      g.forEach((s, i) => {
        const t = this.stands.get(s),
          y = heightAt(...s.bridge),
          b: Gangway = {
            root: s.bridge,
            floor: y + 4.9,
            y,
            k: t && t !== 'ga' && t !== 'atr' ? 1 : 0,
            stand: s,
            i,
            set,
          };
        this.bridges.push(b);
        this.pose(b, t ?? 'a320');
      });
      for (const m of Object.values(set)) m.computeBoundingSphere();
    }
  }
  /** Rotunda at the building, two tunnels sliding into each other, cab at the door, legs on wheels. */
  private pose(b: Gangway, type: PlaneType) {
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
  }
  /** Move the bridge of a stand: 1 at the door, 0 clear of the aircraft. */
  bridge(s: Stand, k: number, type: PlaneType = 'a320') {
    const b = this.bridges.find((q) => q.stand === s);
    if (!b || (Math.abs(b.k - k) < 1e-4 && b.i < 0)) return !!b;
    b.k = k;
    this.pose(b, type);
    return true;
  }

  // ---------- vehicles ----------
  private service(to: THREE.Object3D, r: () => number, env: THREE.Texture | null) {
    const put: Record<VehicleKind, { p: Pt; hdg: number; s: Stand }[]> = {
      tug: [],
      bags: [],
      belt: [],
      fuel: [],
      food: [],
      bus: [],
      cones: [],
    };
    let n = 0;
    for (const s of this.f.stands) {
      const t = this.stands.get(s);
      if (t === 'ga' || (!t && !s.bridge) || ++n > (LOW_MEMORY ? 26 : 60)) continue;
      const d = PLANES[t ?? 'a320'],
        at = (right: number, aft: number): Pt => ahead(ahead(end(s), s.hdg, -aft), s.hdg + Math.PI / 2, right),
        add = (k: VehicleKind, right: number, aft: number, turn: number, chance: number) => {
          if (r() < chance) put[k].push({ p: at(right, aft), hdg: s.hdg + turn + (r() - 0.5) * 0.1, s });
        };
      if (t) {
        const side = d.dia / 2;
        add('belt', side + 3.4, d.len * 0.2, -Math.PI / 2, 0.6);
        add('bags', side + 7.5, d.len * 0.26, 0.5 + r(), 0.75);
        add('bags', side + 8, d.len * 0.62, 2 + r(), 0.35);
        add('fuel', d.span * 0.24, d.len * 0.22, Math.PI * 0.55, 0.4);
        add('food', side + 4.9, d.len * 0.68, -Math.PI / 2, 0.45);
        add('tug', 0, -9.5, Math.PI, 0.7);
        for (const q of [-1, 1]) add('cones', q * (d.span / 2 + 0.6), d.len * 0.55, 0, 1);
        add('cones', 0, d.len - 2, 0, 1);
      } else {
        add('bags', 21, 6, r() * 6, 0.5);
        add('tug', 19, 15, r() * 6, 0.35);
      }
      if (!s.bridge) add('bus', -d.span / 2 - 5, 4, r() < 0.5 ? 0 : Math.PI, 0.4);
    }
    const M = new THREE.Matrix4(),
      Q = new THREE.Quaternion(),
      one = new THREE.Vector3(1, 1, 1);
    for (const k of Object.keys(put) as VehicleKind[]) {
      if (!put[k].length) continue;
      const im = new THREE.InstancedMesh(vehicleGeometry(k), kitMaterial(env), put[k].length);
      put[k].forEach(({ p, hdg, s }, i) => {
        im.setMatrixAt(
          i,
          M.compose(new THREE.Vector3(p[0], heightAt(...p) + 0.01, p[1]), Q.setFromAxisAngle(UP, -hdg), one),
        );
        this.fixtures.push({ im, i, stand: s });
      });
      im.computeBoundingSphere();
      to.add(im);
    }
  }

  /** Floodlights in front of the buildings. */
  private masts(to: THREE.Object3D) {
    const at: Pt[] = [];
    for (const s of this.f.stands) {
      if (!s.bridge && !this.stands.has(s)) continue;
      const p = ahead(ahead(end(s), s.hdg, 7), s.hdg + Math.PI / 2, 15);
      if (at.every((q) => dist(p, q) > 70) && this.f.offStrip(...p) > 6) at.push(p);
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
    to.add(im, lamps.build());
  }

  /** Distance to the nearest parked aircraft's outline, roughly: for the collision check. */
  hits(x: number, z: number, reach: number) {
    return this.parked.some(
      (q) => !this.gone.has(q.p) && Math.hypot(q.p.x - x, q.p.z - z) < reach + PLANES[q.p.type].dia,
    );
  }
}
const pieces: Partial<Record<Part, THREE.BufferGeometry>> = {};

// ---------- shadows of aircraft: the outline from above, soft ----------
const shadowG = new Map<PlaneType, THREE.BufferGeometry>(),
  shadowM = new Map<PlaneType, THREE.MeshBasicMaterial>();
/** Shadow of one moving aircraft. */
export function flatShadow(t: PlaneType) {
  const m = new THREE.Mesh(shadowGeometry(t), shadowMaterial(t));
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
function shadowMaterial(t: PlaneType) {
  if (!shadowM.has(t)) {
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
    shadowM.set(
      t,
      new THREE.MeshBasicMaterial({
        color: 0x05070c,
        alphaMap: map,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -5,
        polygonOffsetUnits: -22,
      }),
    );
  }
  return shadowM.get(t);
}
