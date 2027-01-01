// Road traffic on the real roads around an airport, and service vehicles on its own ones. Every vehicle follows its lane; at the end
// of a road it begins again. Close by they are full models, further away simple ones, and at night points of light.
import * as THREE from 'three';
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';
import { bearing, dist, type Field, type Pt } from '../../sim/field';
import { LOW_MEMORY } from '../assets';
import { sky } from '../mood';
import { heightAt } from '../terrain';
import { lightMaterial } from './lights';
import { blobAt, blobs, kitMaterial, PAINTS, vehicleGeometry, type VehicleKind } from './vehicles';

const MOST = LOW_MEMORY ? 110 : 300,
  /** full model this close, and nothing at all beyond the second distance, m */
  NEAR = LOW_MEMORY ? 130 : 260,
  FAR = LOW_MEMORY ? 2600 : 5000;
interface Road {
  p: Pt[];
  /** metres from the start to each point */
  at: number[];
  kind: number;
  lanes: number;
  one: boolean;
}
interface Car {
  road: Road;
  s: number;
  v: number;
  /** 1 along the points, -1 against them */
  dir: number;
  /** to the right of the middle, m */
  side: number;
  kind: VehicleKind;
  colour: THREE.Color;
  i: number;
}
const thin = new Map<VehicleKind, THREE.BufferGeometry>();
function simple(k: VehicleKind) {
  let g = thin.get(k);
  if (!g) {
    const full = vehicleGeometry(k);
    g = new THREE.BufferGeometry();
    for (const n of ['position', 'normal', 'color', 'kind']) g.setAttribute(n, full.getAttribute(n));
    const ix = new Uint32Array(full.index.array);
    try {
      const [o] = MeshoptSimplifier.simplify(
        ix,
        full.attributes.position.array as Float32Array,
        3,
        Math.floor((ix.length * 0.16) / 3) * 3,
        0.12,
        ['Prune'],
      );
      g.setIndex(new THREE.BufferAttribute(o.slice(), 1));
    } catch {
      g.setIndex(full.index);
    }
    thin.set(k, g);
  }
  return g;
}

export class Cars {
  private list: Car[] = [];
  private sets = new Map<VehicleKind, { full: THREE.InstancedMesh; far: THREE.InstancedMesh }>();
  private lights: THREE.Points | null = null;
  private under: THREE.InstancedMesh;
  private B = new THREE.Matrix4();
  private tick = 0;
  constructor(
    private to: THREE.Object3D,
    f: Field,
    private env: THREE.Texture | null,
  ) {
    let a = [...f.id].reduce((n, c) => n * 33 + c.charCodeAt(0), 5) >>> 0;
    const r = () => (a = (a * 48271) % 2147483647) / 2147483647,
      mid: Pt = [f.rwy.x, f.rwy.z];
    const roads = f.roads
      .map((q): Road & { d: number } => {
        const at = [0];
        for (let i = 1; i < q.p.length; i++) at.push(at[i - 1] + dist(q.p[i - 1], q.p[i]));
        return { ...q, at, d: Math.min(...q.p.map((p) => dist(p, mid))) };
      })
      .filter((q) => q.at[q.at.length - 1] > 30);
    // service roads first, then the busiest and nearest ones
    const wish = (q: Road & { d: number }) => (q.kind === 0 ? 0 : q.kind === 2 ? q.d * 0.6 : q.d);
    roads.sort((p, q) => wish(p) - wish(q));
    for (const q of roads) {
      const l = q.at[q.at.length - 1],
        gap = q.kind === 2 ? 55 : q.kind === 1 ? 85 : 190,
        n = Math.max(r() < l / gap ? 1 : 0, Math.floor((l / gap) * (q.kind === 2 ? q.lanes * 0.55 : 1)));
      for (let k = 0; k < n && this.list.length < MOST; k++) {
        const dir = q.one || r() < 0.5 ? 1 : -1,
          each = Math.max(1, q.one ? q.lanes : Math.floor(q.lanes / 2)),
          lane = Math.floor(r() * each),
          t = r(),
          kind: VehicleKind =
            q.kind === 0
              ? (['van', 'bags', 'truck', 'van', 'bus', 'fuel', 'suv'] as const)[Math.floor(t * 7)]
              : t < 0.46
                ? 'sedan'
                : t < 0.82
                  ? 'suv'
                  : t < 0.92
                    ? 'van'
                    : t < 0.975
                      ? 'truck'
                      : 'bus';
        this.list.push({
          road: q,
          s: r() * l,
          v:
            (q.kind === 2 ? 25 : q.kind === 1 ? 13 : 6) *
            (0.85 + r() * 0.3) *
            (kind === 'truck' || kind === 'bus' ? 0.85 : 1),
          dir,
          side: q.one ? (lane - (each - 1) / 2) * 3.5 : 1.9 + lane * 3.4 + (q.kind > 0 && each > 1 ? 0.8 : 0),
          kind,
          colour: new THREE.Color(
            PAINTS[Math.floor(r() * (q.kind === 0 || kind === 'bus' || kind === 'truck' ? 4 : PAINTS.length))],
          ),
          i: 0,
        });
      }
    }
  }
  private build() {
    const count = new Map<VehicleKind, number>();
    for (const c of this.list) count.set(c.kind, (count.get(c.kind) ?? 0) + 1);
    for (const [k, n] of count) {
      const [full, far] = [vehicleGeometry(k), simple(k)].map((g) => {
        const im = new THREE.InstancedMesh(g, kitMaterial(this.env), n);
        im.frustumCulled = false;
        im.count = 0;
        // makes the colour list exist before the first picture
        im.setColorAt(0, this.list[0].colour);
        this.to.add(im);
        return im;
      });
      this.sets.set(k, { full, far });
    }
    this.under = blobs(this.list.length);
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

  update(dt: number, x: number, z: number, up: number) {
    if (!this.list.length) return;
    this.late += dt;
    const c0 = this.list[0].road.p[0],
      away = Math.hypot(c0[0] - x, c0[1] - z, up);
    // from far away nobody sees them move: seldom, or not at all
    if (away > FAR + 6000) {
      for (const { full, far } of this.sets.values()) full.visible = far.visible = false;
      if (this.lights) this.lights.visible = this.under.visible = false;
      return;
    }
    if (up > 500 && this.tick++ % 3) return;
    dt = this.late;
    this.late = 0;
    if (!this.lights) this.build();
    for (const s of this.sets.values()) s.full.count = s.far.count = 0;
    const night = sky.night.value > 0.3,
      pos = this.lights.geometry.attributes.position as THREE.BufferAttribute,
      tint = this.lights.geometry.attributes.tint as THREE.BufferAttribute;
    let n = 0,
      shade = 0;
    for (const c of this.list) {
      const { at, p } = c.road,
        l = at[at.length - 1];
      c.s += c.v * c.dir * dt;
      if (c.s > l) c.s -= l;
      else if (c.s < 0) c.s += l;
      while (c.i < at.length - 2 && c.s > at[c.i + 1]) c.i++;
      while (c.i > 0 && c.s < at[c.i]) c.i--;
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
      if (d > FAR) continue;
      const y = heightAt(cx, cz) + 0.1,
        s = this.sets.get(c.kind),
        im = d < NEAR ? s.full : s.far,
        q = im.count++;
      im.setMatrixAt(q, this.M.compose(this.P.set(cx, y, cz), this.Q.setFromAxisAngle(this.up, -h), this.one));
      im.setColorAt(q, c.colour);
      if (d < NEAR * 3) this.under.setMatrixAt(shade++, blobAt(c.kind, this.M, this.B));
      if (night) {
        // white when it comes, red when it goes
        const comes = Math.sin(h) * (x - cx) - Math.cos(h) * (z - cz) > 0;
        pos.setXYZ(n, cx + Math.sin(h) * (comes ? 2.3 : -2.3), y + 0.7, cz - Math.cos(h) * (comes ? 2.3 : -2.3));
        if (comes) tint.setXYZ(n, 1, 0.93, 0.8);
        else tint.setXYZ(n, 0.75, 0.03, 0.01);
        n++;
      }
    }
    for (const { full, far } of this.sets.values())
      for (const im of [full, far]) {
        im.visible = im.count > 0;
        if (!im.visible) continue;
        im.instanceMatrix.needsUpdate = true;
        im.instanceColor.needsUpdate = true;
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
