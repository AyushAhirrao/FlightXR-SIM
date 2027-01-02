// Other flights that move. Each one lives a whole day: it stands at a gate, is pushed back, taxies, waits at the holding point until
// the tower gives it the runway, leaves, and comes back from far out to land and park. They ask the same tower as the player, queue
// behind them, and are never put into or taken out of the picture where the player could see it.
import * as THREE from 'three';
import { ahead, bearing, dist, type Field, type Pt, resample, type Stand } from '../../sim/field';
import { fromRunway, toRunway } from '../../sim/places';
import { aircraft, type Block, box, type Solid, type Wings } from '../../sim/solid';
import { Tower } from '../../sim/tower';
import { LOW_MEMORY } from '../assets';
import { SUN_DIR } from '../mood';
import { heightAt } from '../terrain';
import { Lamps } from './lights';
import { flatShadow } from './life';
import { AIRLINE_COUNT, Fleet, type Parked, PLANES, type PlaneType } from './planes';

type Act = 'wait' | 'push' | 'out' | 'line' | 'roll' | 'climb' | 'final' | 'land' | 'in' | 'stand';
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
  /** metres along the path to the holding points that are still to come; the last is before lining up */
  holds: number[];
  /** how hard it slows down after landing, m/s² */
  brake: number;
  /** has the runway only to cross it */
  across: boolean;
  /** way of the main wheels while being pushed back, and the taxi route after it */
  back: Pt[];
}
export interface Player {
  x: number;
  z: number;
  /** height above the ground, m */
  up: number;
  /** where it taxies, or will */
  route: Pt[];
  /** wants to leave soon: no more arrivals are sent in */
  soon: boolean;
  /** which way it points */
  hdg: number;
  /** standing at a gate; and under way on its route */
  parked: boolean;
  rolls: boolean;
}
const STEP = 3,
  /** out of sight, m */
  AWAY = 1500;
/** The rest of somebody's way, from where they are now. */
const rest = (p: Pt[], at: Pt) => {
  let best = Infinity,
    k = 0;
  p.forEach((q, i) => {
    const l = dist(q, at);
    if (l < best) [best, k] = [l, i];
  });
  return p.slice(k);
};
/** Would two aircraft meet nose to nose on these ways? One behind the other, or crossing, is no trouble. */
const headOn = (f: Field, a: Pt[], b: Pt[]) => {
  const thin = (p: Pt[]) =>
      p.flatMap((q, i) =>
        i % 6 === 0 && i + 3 < p.length && f.offRunway(...q) > 60 ? [{ q, w: bearing(q, p[i + 3]) }] : [],
      ),
    other = thin(b);
  return thin(a).some((p) => other.some((o) => dist(p.q, o.q) < 40 && Math.cos(p.w - o.w) < -0.5));
};

export class Traffic {
  private list: Mover[] = [];
  private who: Player = { x: 0, z: 0, up: 0, route: [], soon: false, hdg: 0, parked: true, rolls: false };
  readonly tower = new Tower();
  /** Is there room to push this aircraft back along these points? */
  fits: (s: Stand, back: Pt[], out: Pt[], wheelbase: number, shape: Wings) => boolean = () => true;
  /** the player's way from here on */
  private ahead: Pt[] = [];
  private field: Field | null = null;
  private group = new THREE.Group();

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
    this.tower.reset();
    if (!f) return;
    const kinds: PlaneType[] =
      f.rwy.len > 1900 && f.rwy.width > 40
        ? ['b737', 'a320', 'crj', 'a321']
        : f.rwy.len > 1300
          ? ['crj', 'ga']
          : ['ga', 'ga'];
    this.free = free;
    // one that leaves soon, one on its way in, and where there is room one that leaves later
    [0, 1, ...(f.stands.length > 12 && !LOW_MEMORY ? [2] : [])].forEach((i) =>
      this.add(kinds[Math.floor(Math.random() * kinds.length)], i === 1, [25, 45, 150][i]),
    );
  }
  /** The player starts somewhere else: everybody takes a new place. */
  restart() {
    this.use(null, this.free);
  }
  private free: () => Stand[] = () => [];
  private add(type: PlaneType, arrives: boolean, rest: number) {
    const body: Parked = { type, x: 0, y: -500, z: 0, hdg: 0, air: Math.floor(Math.random() * AIRLINE_COUNT) },
      im = new Fleet(this.group, [body], this.env, true);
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
    const m: Mover = {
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
      holds: [],
      across: false,
      brake: 1.9,
      back: [],
    };
    this.list.push(m);
    if (!arrives) this.stationed(m);
  }
  private room = (m: Mover) => (s: Stand) =>
    s.room > PLANES[m.type].span * 0.8 && !this.list.some((o) => o !== m && o.stand === s);
  /** Put it on a stand, as if it had been there all the time. */
  private stationed(m: Mover) {
    const all = this.free().filter(this.room(m));
    for (let k = 0; k < 6 && all.length; k++) {
      const [s] = all.splice(Math.floor(Math.random() * all.length), 1);
      if (!this.plan(m, s)) continue;
      m.act = 'stand';
      m.stand = s;
      const stop = s.p[s.p.length - 1];
      m.pos.set(stop[0], heightAt(...stop), stop[1]);
      m.hdg = PLANES[m.type].len > 20 ? s.hdg : bearing(m.path[0], m.path[2]);
      m.seen = true;
      m.lamp.visible = false;
      m.im.hide(0, false);
      this.place(m);
      return;
    }
  }
  /** The way from a stand to the runway: pushed back if it is large. */
  private plan(m: Mover, s: Stand) {
    const f = this.field,
      p = PLANES[m.type],
      need = Math.min(1500, f.rwy.len * 0.7);
    m.back = [];
    let q = null;
    if (p.len > 20) {
      const wb = p.len * 0.34,
        b = f.pushback(s, need, wb, (back, out) => this.fits(s, back, out, wb, p));
      if (b) [m.back, q] = [b.back, b.out];
    } else q = f.leave(s, need);
    if (!q || q.length > 6500) return false;
    m.path = resample(q.p, STEP);
    m.holds = this.lines(m);
    return true;
  }
  private drop(m: Mover) {
    m.lamp.removeFromParent();
    m.shadow.removeFromParent();
    m.im.dispose();
    m.lamp.geometry.dispose();
  }

  /** Is somebody coming the other way on the same taxiways, or about to? */
  private opposed(m: Mover, way: Pt[]) {
    const f = this.field;
    if (headOn(f, way, this.ahead)) return true;
    return this.list.some((o) => {
      if (o === m || !/push|out|in|final|land/.test(o.act) || !o.path.length) return false;
      return headOn(f, way, /out|in/.test(o.act) ? o.path.slice(Math.floor(o.s / STEP)) : o.path);
    });
  }
  private lines(m: Mover) {
    return this.field.holdsOn(m.path).map((k) => Math.max(0, k * STEP - PLANES[m.type].nose - 4));
  }
  /** From far out towards the runway, if the tower has room for it. */
  private arrive(m: Mover) {
    const f = this.field,
      r = f.rwy,
      speed = PLANES[m.type].len > 20 ? 70 : 34,
      far = Math.min(9500, speed * 135),
      all = this.free().filter(this.room(m)),
      s = all[Math.floor(Math.random() * all.length)];
    if (!s) return void (m.rest = 60);
    if (this.who.soon || !this.tower.room(far / speed)) return void (m.rest = 10);
    // only to a place that can be left again
    if (!this.plan(m, s)) return void (m.rest = 3);
    const way = f.toStand(r.tdzZ - 1100, s);
    if (!way || this.opposed(m, way.p)) return void (m.rest = 15);
    m.act = 'final';
    m.stand = s;
    m.path = way.p;
    m.s = 9500 - far;
    m.v = speed;
    m.pitch = 0.035;
    m.seen = m.lamp.visible = true;
    m.im.hide(0, false);
  }

  /** Moves everybody. `who`: where the player is. */
  update(dt: number, who: Player) {
    const f = this.field;
    if (!f || !(dt > 0)) return;
    this.who = who;
    this.ahead = who.up < 20 && who.route.length ? rest(who.route, [who.x, who.z]) : [];
    this.tower.tick(dt);
    const r = f.rwy,
      near = (m: Mover) => Math.hypot(m.pos.x - who.x, m.pos.z - who.z, who.up);
    for (const m of this.list) {
      const p = PLANES[m.type],
        big = p.len > 20;
      if (m.act === 'wait') {
        if ((m.rest -= dt) <= 0) this.arrive(m);
        continue;
      }
      if (m.act === 'push') {
        // the main wheels follow the line, the nose points the other way
        const total = (m.back.length - 1) * 1.5,
          end = total - m.s,
          stop =
            near(m) < 70 ||
            this.list.some((o) => o !== m && o.seen && dist([o.pos.x, o.pos.z], [m.pos.x, m.pos.z]) < 60),
          want = stop ? 0 : Math.min(1.9, Math.sqrt(Math.max(0, end) * 0.4) + 0.05);
        m.v += THREE.MathUtils.clamp(want - m.v, -0.6 * dt, 0.2 * dt);
        m.s = Math.min(total, m.s + Math.max(0, m.v) * dt);
        const i = Math.min(m.back.length - 2, Math.floor(m.s / 1.5)),
          k = Math.min(1, m.s / 1.5 - i),
          a = m.back[i],
          b = m.back[i + 1],
          g: Pt = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k],
          w = bearing(m.back[Math.min(m.back.length - 1, i + 3)], m.back[Math.max(0, i - 2)]);
        m.hdg += Math.atan2(Math.sin(w - m.hdg), Math.cos(w - m.hdg)) * Math.min(1, dt * 0.6);
        const n = ahead(g, m.hdg, p.len * 0.34);
        m.pos.set(n[0], heightAt(...n), n[1]);
        if (end < 0.1 && (m.rest -= dt) <= 0) {
          m.act = 'out';
          // its nose is some way along the route already
          let best = Infinity;
          m.path.slice(0, 40).forEach((q, j) => {
            const l = dist(q, n);
            if (l < best) [best, m.s] = [l, j * STEP];
          });
          m.v = 0;
          m.path = [n, ...m.path.slice(Math.floor(m.s / STEP) + 1)];
          m.path = resample(m.path, STEP);
          m.holds = this.lines(m);
          m.s = 0;
        }
      } else if (m.act === 'out' || m.act === 'in') {
        // slower in bends, and never into somebody
        const i = Math.min(m.path.length - 2, Math.floor(m.s / STEP)),
          a = m.path[i],
          b = m.path[i + 1],
          c = m.path[Math.min(m.path.length - 1, i + 6)],
          d = m.path[Math.min(m.path.length - 1, i + 14)],
          turn = bearing(b, c) - bearing(a, b),
          bend = dist(b, c) < 4 ? 0 : Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))),
          left = (m.path.length - 1) * STEP - m.s,
          e = m.path[Math.min(m.path.length - 1, i + 10)],
          ahead = (q: Pt, reach: number) => dist(q, c) < reach || dist(q, d) < reach || dist(q, e) < reach,
          facing = who.up < 20 && ahead([who.x, who.z], who.parked ? 26 : 48),
          blocked =
            facing ||
            this.list.some(
              (o) =>
                o !== m &&
                o.seen &&
                o.pos.y < heightAt(o.pos.x, o.pos.z) + 15 &&
                ahead([o.pos.x, o.pos.z], o.act === 'stand' ? 24 : 42),
            ),
          // the player goes first where two ways come together, unless this one is already there
          // and among the others whoever has been on the list longer
          way = [
            (who.rolls ? this.ahead : []).slice(0, 36),
            ...this.list
              .slice(0, this.list.indexOf(m))
              .filter((o) => (o.act === 'out' || o.act === 'in') && o.v > 0.2)
              .map((o) => o.path.slice(Math.floor(o.s / STEP), Math.floor(o.s / STEP) + 30)),
          ].flatMap((w) => w.filter((_, k) => k % 4 === 0)),
          cuts = (from: number, to: number) => {
            for (let k = Math.max(0, i + from); k < Math.min(m.path.length, i + to); k += 3)
              if (way.some((q) => dist(q, m.path[k]) < 36)) return true;
            return false;
          },
          yields = m.v > 0.2 || m.faced ? cuts(9, 24) && !cuts(-6, 7) : cuts(9, 24) && !cuts(0, 7),
          // at the holding point until the tower gives it the runway
          line = (m.holds[0] ?? Infinity) - m.s,
          asks = line < 25 && !m.across,
          wait = asks && !this.tower.ask(m),
          end = this.tower.holder !== m ? Math.min(left, Math.max(0, line)) : left,
          want =
            blocked || yields || (wait && line < 1)
              ? 0
              : Math.min(big ? 9 : 7, Math.max(1.6, 9 - bend * 7), Math.sqrt(Math.max(0, end) * 0.6) + 0.4);
        if (asks && !wait && (m.act === 'in' || m.holds.length > 1)) m.across = true;
        // head-on with the player: this one gives up. Behind the player it simply waits for its turn
        const towards = Math.cos(who.hdg - m.hdg) < -0.3;
        m.faced = blocked && (towards || !facing) && m.v < 0.3 ? m.faced + dt : 0;
        // the same for two that got stuck after all, when it is not seen
        if (m.faced > (facing ? 40 : 120) && (facing || near(m) > 500)) {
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
        if (m.act === 'out' && m.stand && dist(m.stand.p[m.stand.p.length - 1], [x, z]) > 120) m.stand = null;
        if (left < 1.5) {
          if (m.act === 'out') {
            m.act = 'line';
            m.rest = 5;
          } else {
            m.act = 'stand';
            m.rest = 90 + Math.random() * 120;
          }
        }
        // off the runway again, or on the other side of it
        if (f.offMain(x, z) > 40 && (m.across ? m.s > m.holds[0] + 60 : m.act === 'in' && line > 25)) {
          if (m.across) m.holds.shift();
          m.across = false;
          this.tower.leave(m);
        }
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
        if (m.act === 'climb' && m.pos.y > r.elev + 60) this.tower.leave(m);
        if (m.s < -r.len / 2 - 14000) this.sleep(m, 40 + Math.random() * 60);
      } else if (m.act === 'final') {
        m.s += m.v * dt;
        const v = r.tdzZ + 9500 - m.s,
          h = Math.max(0, (v - r.tdzZ) * 0.0524),
          [x, z] = fromRunway(r, 0, v);
        // not cleared in time, because somebody is still on the runway: full power and up again, over it
        if (!this.tower.ask(m, true, Math.max(0, (v - r.tdzZ) / m.v)) && h < 75) {
          this.tower.leave(m);
          m.act = 'climb';
          m.s = v;
          continue;
        }
        m.pos.set(x, Math.max(r.elev + h, heightAt(x, z)), z);
        m.hdg = r.rot;
        m.pitch = h < 12 ? 0.07 : 0.035;
        if (h <= 0) {
          m.act = 'land';
          m.s = v;
          // as hard as the runway needs, and the last turn-off if it must be
          m.brake = THREE.MathUtils.clamp((m.v * m.v) / 2 / Math.max(300, v + r.len / 2 - 320), 1.9, 3.4);
          const q = f.toStand(v - 25 - (m.v * m.v) / 2 / m.brake, m.stand) ?? f.toStand(r.tdzZ - 1100, m.stand);
          if (!q) {
            this.tower.leave(m);
            m.act = 'climb';
            continue;
          }
          m.path = resample([[x, z], ...q.p], STEP);
        }
      } else if (m.act === 'land') {
        m.v = Math.max(9, m.v - (m.v > 20 ? m.brake : 1) * dt);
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
          m.holds = this.lines(m).filter((l) => l > m.s);
          m.across = false;
        }
      } else if (m.act === 'stand') {
        m.v = 0;
        m.lamp.visible = m.rest < 12;
        // ready to go again, unless the player is right behind or comes this way
        if ((m.rest -= dt) <= 0) {
          if (near(m) < 90 || !this.plan(m, m.stand) || this.opposed(m, m.path)) {
            m.rest = 15;
            // nowhere to go from here: gone when nobody is looking
            if (!m.path.length && near(m) > AWAY) this.sleep(m, 30);
          } else {
            m.act = m.back.length ? 'push' : 'out';
            m.s = m.v = 0;
            m.rest = 14; // tug away
          }
        }
      }
      this.place(m);
    }
  }
  private sleep(m: Mover, secs: number) {
    this.tower.leave(m);
    m.act = 'wait';
    m.stand = null;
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
  /** Stands that are in use or spoken for. */
  has(s: Stand) {
    return this.list.some((m) => m.stand === s);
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
