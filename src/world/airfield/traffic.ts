// Other flights that move: one leaves, one arrives, over and over, with pauses. They keep off the runway while the player needs it
// and stop for an aircraft in front of them.
import * as THREE from 'three';
import { ahead, bearing, dist, type Field, type Pt, resample, type Stand } from '../../sim/field';
import { fromRunway, toRunway } from '../../sim/places';
import { aircraft, type Block, box, type Solid } from '../../sim/solid';
import { SUN_DIR } from '../mood';
import { heightAt } from '../terrain';
import { Lamps } from './lights';
import { flatShadow } from './life';
import { AIRLINE_COUNT, Fleet, type Parked, PLANES, type PlaneType } from './planes';

type Act = 'wait' | 'out' | 'line' | 'roll' | 'climb' | 'final' | 'land' | 'in' | 'stand';
interface Mover {
  act: Act;
  type: PlaneType;
  im: Fleet;
  seen: boolean;
  lamp: THREE.Points;
  shadow: THREE.Mesh;
  path: Pt[];
  /** metres along the path, and speed */
  s: number;
  v: number;
  pos: THREE.Vector3;
  hdg: number;
  pitch: number;
  stand: Stand | null;
  rest: number;
  /** seconds face to face with the player */
  faced: number;
}
export interface Player {
  x: number;
  z: number;
  /** height above the ground, m */
  up: number;
  /** where it taxies, or will */
  route: Pt[];
  /** needs the runway now or soon */
  first: boolean;
}
const STEP = 3;
/** Do two ways come close, other than at the runway where both end or begin? */
const meets = (f: Field, a: Pt[], b: Pt[]) => {
  const thin = (p: Pt[]) => p.filter((q, i) => i % 6 === 0 && f.offRunway(...q) > 90),
    other = thin(b);
  return thin(a).some((p) => other.some((o) => dist(p, o) < 48));
};

export class Traffic {
  private list: Mover[] = [];
  private who: Player = { x: 0, z: 0, up: 0, route: [], first: false };
  private field: Field | null = null;
  private group = new THREE.Group();
  private runway: Mover | null = null;

  constructor(
    scene: THREE.Object3D,
    private env: THREE.Texture | null,
  ) {
    scene.add(this.group);
  }

  /** Work at this airport from now on. `types`: which aircraft fit. */
  use(f: Field | null, free: () => Stand[]) {
    if (f === this.field) return;
    this.field = f;
    for (const m of this.list) this.drop(m);
    this.list = [];
    this.runway = null;
    if (!f) return;
    const kinds: PlaneType[] =
      f.rwy.len > 1900 && f.rwy.width > 40
        ? ['b737', 'a320', 'crj', 'a321']
        : f.rwy.len > 1300
          ? ['crj', 'ga']
          : ['ga', 'ga'];
    this.free = free;
    [0, 1].forEach((i) => this.add(kinds[Math.floor(Math.random() * kinds.length)], i ? 'final' : 'out', 6 + i * 50));
  }
  private free: () => Stand[] = () => [];
  private add(type: PlaneType, next: 'out' | 'final', rest: number) {
    const body: Parked = { type, x: 0, y: -500, z: 0, hdg: 0, air: Math.floor(Math.random() * AIRLINE_COUNT) },
      im = new Fleet(this.group, [body], this.env);
    const l = new Lamps(),
      p = PLANES[type];
    l.add(0, p.up * 0.6, -1, 0xfff0d8, 5);
    l.add(-p.span / 2, p.up + 0.6, p.len * 0.5, 0xff2a1a, 0.9);
    l.add(p.span / 2, p.up + 0.6, p.len * 0.5, 0x2bff5a, 0.9);
    l.add(0, p.up + p.dia * 0.6, p.len * 0.4, 0xffffff, 3, 0.31);
    const lamp = l.build();
    lamp.frustumCulled = false;
    // the lamps move with the aircraft
    const at = lamp.position.clone();
    lamp.geometry.translate(at.x, 0, at.z);
    lamp.visible = false;
    const shadow = flatShadow(type);
    shadow.visible = false;
    this.group.add(lamp, shadow);
    this.list.push({
      act: 'wait',
      type,
      im,
      seen: false,
      lamp,
      shadow,
      path: [],
      s: 0,
      v: 0,
      pos: new THREE.Vector3(),
      hdg: 0,
      pitch: 0,
      stand: null,
      rest,
      faced: 0,
      next,
    } as Mover & { next: string });
  }
  private drop(m: Mover) {
    m.lamp.removeFromParent();
    m.shadow.removeFromParent();
    m.im.dispose();
    m.lamp.geometry.dispose();
  }

  private begin(m: Mover & { next?: string }, who: Player) {
    const f = this.field,
      r = f.rwy,
      all = this.free().filter(
        (s) => s.room > PLANES[m.type].span * 0.8 && dist(s.p[s.p.length - 1], [who.x, who.z]) > 130,
      ),
      s = all[Math.floor(Math.random() * all.length)];
    if (!s) return void (m.rest = 60);
    if (m.next === 'final') {
      if (who.first || this.runway) return void (m.rest = 12);
      const way = f.toStand(r.tdzZ - 1100, s);
      if (way && meets(f, way.p, who.route)) return void (m.rest = 15);
      this.runway = m;
      m.act = 'final';
      m.stand = s;
      m.s = 0;
      m.v = PLANES[m.type].len > 20 ? 70 : 34;
      m.next = 'out';
    } else {
      const q = f.toRunway(s.node, Math.min(1500, r.len * 0.7));
      if (!q || q.length > 5200) return void (m.rest = 30);
      if (meets(f, q.p, who.route)) return void (m.rest = 15);
      m.path = q.p;
      m.act = 'out';
      m.s = m.v = 0;
      m.next = 'final';
    }
    m.seen = m.lamp.visible = true;
    m.im.hide(0, false);
  }

  /** Moves everybody. `who`: where the player is. */
  update(dt: number, who: Player) {
    const f = this.field;
    if (!f || !(dt > 0)) return;
    this.who = who;
    const r = f.rwy;
    for (const m of this.list as (Mover & { next?: string })[]) {
      const p = PLANES[m.type],
        big = p.len > 20;
      if (m.act === 'wait') {
        if ((m.rest -= dt) <= 0) this.begin(m, who);
        continue;
      }
      if (m.act === 'out' || m.act === 'in') {
        // slower in bends, and never into somebody
        const i = Math.min(m.path.length - 2, Math.floor(m.s / STEP)),
          a = m.path[i],
          b = m.path[i + 1],
          c = m.path[Math.min(m.path.length - 1, i + 6)],
          d = m.path[Math.min(m.path.length - 1, i + 14)],
          turn = bearing(b, c) - bearing(a, b),
          bend = dist(b, c) < 4 ? 0 : Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))),
          left = (m.path.length - 1) * STEP - m.s,
          ahead = (q: Pt, reach: number) => dist(q, c) < reach || dist(q, d) < reach,
          facing = who.up < 20 && ahead([who.x, who.z], 48),
          blocked =
            facing ||
            this.list.some(
              (o) => o !== m && o.seen && o.pos.y < heightAt(o.pos.x, o.pos.z) + 15 && ahead([o.pos.x, o.pos.z], 42),
            ),
          // short of the runway until it is free
          hold = m.act === 'out' && left < 190 && this.runway !== m && (who.first || !!this.runway || left < 150),
          want =
            blocked || (hold && left < 165)
              ? 0
              : Math.min(big ? 9 : 7, Math.max(1.6, 9 - bend * 7), Math.sqrt(Math.max(0, left) * 0.6) + 0.4);
        if (m.act === 'out' && left < 190 && !this.runway && !who.first) this.runway = m;
        // two that wait for each other: this one gives up
        m.faced = facing && m.v < 0.3 ? m.faced + dt : 0;
        if (m.faced > 25) {
          m.faced = 0;
          this.sleep(m, 30);
          continue;
        }
        m.v += THREE.MathUtils.clamp(want - m.v, -1.4 * dt, 0.5 * dt);
        m.s = Math.min((m.path.length - 1) * STEP, m.s + Math.max(0, m.v) * dt);
        const k = m.s / STEP - i,
          x = a[0] + (b[0] - a[0]) * Math.min(1, k),
          z = a[1] + (b[1] - a[1]) * Math.min(1, k),
          w = bearing(m.path[Math.max(0, i - 3)], m.path[Math.min(m.path.length - 1, i + 3)]);
        m.hdg += Math.atan2(Math.sin(w - m.hdg), Math.cos(w - m.hdg)) * Math.min(1, dt * 2.5);
        m.pos.set(x, heightAt(x, z), z);
        m.pitch = 0;
        if (left < 1.5) {
          if (m.act === 'out') {
            m.act = 'line';
            m.rest = 5;
          } else {
            m.act = 'stand';
            m.rest = 70;
          }
        }
        if (m.act === 'in' && this.runway === m && f.offRunway(x, z) > 40) this.runway = null;
      } else if (m.act === 'line') {
        m.v = 0;
        if ((m.rest -= dt) <= 0) {
          m.act = 'roll';
          m.s = toRunway(r, m.pos.x, m.pos.z)[1];
        }
      } else if (m.act === 'roll' || m.act === 'climb') {
        const fast = big ? 74 : 34;
        m.v = Math.min(fast * 1.25, m.v + (big ? 2.1 : 1.6) * dt);
        m.s -= m.v * dt;
        if (m.v > fast) m.act = 'climb';
        m.pitch += ((m.act === 'climb' ? 0.19 : 0) - m.pitch) * Math.min(1, dt * 0.7);
        const [x, z] = fromRunway(r, 0, m.s);
        m.pos.x = x;
        m.pos.z = z;
        m.pos.y = m.act === 'climb' ? m.pos.y + m.v * Math.max(0, m.pitch - 0.07) * dt : heightAt(x, z);
        m.hdg = r.rot;
        if (m.act === 'climb' && m.pos.y > r.elev + 60 && this.runway === m) this.runway = null;
        if (m.s < -r.len / 2 - 14000) this.sleep(m, 40);
      } else if (m.act === 'final') {
        m.s += m.v * dt;
        const v = r.tdzZ + 9500 - m.s,
          h = Math.max(0, (v - r.tdzZ) * 0.0524),
          [x, z] = fromRunway(r, 0, v);
        // the player turned in: go around by leaving the picture far away
        if (who.first && h > 120) {
          this.runway = null;
          this.sleep(m, 50);
          continue;
        }
        m.pos.set(x, Math.max(r.elev + h, heightAt(x, z)), z);
        m.hdg = r.rot;
        m.pitch = h < 12 ? 0.07 : 0.035;
        if (h <= 0) {
          m.act = 'land';
          m.s = v;
          const q = f.toStand(v - 25 - (m.v * m.v) / 3.2, m.stand);
          if (!q) {
            this.runway = null;
            this.sleep(m, 60);
            continue;
          }
          m.path = resample([[x, z], ...q.p], STEP);
        }
      } else if (m.act === 'land') {
        m.v = Math.max(9, m.v - (m.v > 20 ? 1.9 : 1) * dt);
        m.pitch = Math.max(0, m.pitch - dt * 0.04);
        m.s -= m.v * dt;
        const [x, z] = fromRunway(r, 0, m.s);
        m.pos.set(x, heightAt(x, z), z);
        if (m.v <= 10) {
          m.act = 'in';
          // carry on from the nearest point of the way
          let best = 0,
            bd = Infinity;
          m.path.forEach((q, i) => {
            const l = Math.hypot(q[0] - x, q[1] - z);
            if (l < bd) [bd, best] = [l, i];
          });
          m.s = best * STEP;
        }
      } else if (m.act === 'stand' && (m.rest -= dt) <= 0) this.sleep(m, 5 + Math.random() * 40);
      this.place(m);
    }
  }
  private sleep(m: Mover, secs: number) {
    if (this.runway === m) this.runway = null;
    m.act = 'wait';
    m.rest = secs;
    m.seen = m.lamp.visible = m.shadow.visible = false;
    m.im.hide(0);
  }
  private M = new THREE.Matrix4();
  private Q = new THREE.Quaternion();
  private E = new THREE.Euler();
  private one = new THREE.Vector3(1, 1, 1);
  private place(m: Mover) {
    this.Q.setFromEuler(this.E.set(m.pitch, -m.hdg, 0, 'YXZ'));
    // tilts about the main wheels, which are behind the nose wheel the model is measured from
    const back = PLANES[m.type].len * 0.34,
      up = new THREE.Vector3(0, Math.sin(m.pitch) * back, 0);
    this.M.compose(up.add(m.pos), this.Q, this.one);
    m.im.move(0, this.M);
    m.im.update(this.who.x, this.who.z, this.who.up);
    m.lamp.position.copy(up);
    m.lamp.quaternion.copy(this.Q);
    // the shadow lies where the sun throws it
    const g = heightAt(m.pos.x, m.pos.z),
      h = m.pos.y - g + PLANES[m.type].up * 0.85,
      k = h / Math.max(0.2, SUN_DIR.y);
    m.shadow.visible = m.seen && h < 120;
    m.shadow.position.set(m.pos.x - SUN_DIR.x * k, g + 0.13, m.pos.z - SUN_DIR.z * k);
    m.shadow.rotation.y = -m.hdg;
  }
  /** Everybody who can be seen, as solid things. */
  bodies(): Solid[] {
    return this.list
      .filter((m) => m.seen)
      .map((m) => ({ what: 'another aircraft', parts: aircraft(PLANES[m.type], [m.pos.x, m.pos.z], m.pos.y, m.hdg) }));
  }
  /** The ground in front of those that taxi. */
  soon(): Block[][] {
    return this.list
      .filter((m) => m.seen && m.v > 0.3 && (m.act === 'in' || m.act === 'out'))
      .map((m) => {
        const p = PLANES[m.type],
          l = 14 + m.v * 3;
        return [
          box(ahead([m.pos.x, m.pos.z], m.hdg, p.nose + l / 2), m.hdg, p.dia * 3, l, m.pos.y - 1, m.pos.y + 4),
          box(ahead([m.pos.x, m.pos.z], m.hdg, l / 2 - p.len * 0.3), m.hdg, p.span + 2, l, m.pos.y + 1.8, m.pos.y + 9),
        ];
      });
  }
  /** On or near the runway right now. */
  get busy() {
    return !!this.runway;
  }
  /** For tests. */
  get state() {
    return this.list.map((m) => [
      m.type,
      m.act,
      Math.round(m.pos.x),
      Math.round(m.pos.y),
      Math.round(m.pos.z),
      Math.round(m.v),
    ]);
  }
}
