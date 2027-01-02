// From the gate to the runway and back: boarding bridge, pushback with engine start, taxiing along green lights, and parking at a
// stand of the destination. Knows nothing about graphics; `step` says what happened in words.
import * as THREE from 'three';
import type { Airliner } from './a320';
import { ahead, bearing, dist, type Field, lengthOf, type Pt, resample, type Route, type Stand, turnTo } from './field';
import { clamp, type Flight, KT } from './flight';
import { toRunway } from './places';
import type { CraftId } from './route';
import type { Why } from './tower';

export type GroundPhase =
  /** not on the ground, or started on the runway */
  'off' | 'gate' | 'push' | 'taxi' | 'ready' | 'taxiIn' | 'dock' | 'parked';
/** nose wheel ahead of the centre of gravity, main wheels behind it, and span, m */
export const WHEELS: Record<CraftId, { nose: number; main: number; span: number; need: number }> = {
  a320: { nose: 11.33, main: 1.31, span: 35.8, need: 1700 },
  c172: { nose: 1.12, main: 0.45, span: 11, need: 500 },
  f22: { nose: 3.6, main: 1.6, span: 13.6, need: 1300 },
};
export interface GroundEvent {
  text: string;
  /** voice line, if there is one */
  say?: string;
  colour?: string;
  secs?: number;
}
const heading = (f: Flight) => {
  const v = new THREE.Vector3(0, 0, -1).applyQuaternion(f.q);
  return Math.atan2(v.x, -v.z);
};

export class GroundOps {
  phase: GroundPhase = 'off';
  field: Field | null = null;
  stand: Stand | null = null;
  route: Route | null = null;
  craft: CraftId = 'a320';
  /** the copilot steers */
  auto = false;
  /** jet bridge at the door, 0..1 */
  bridge = 0;
  /** tug in front of the nose wheel: 0 away, 1 coupled */
  tug = 0;
  /** Asks the tower for the runway: empty when it is ours, or what we wait for. */
  tower: () => Why = () => '';
  /** metres of the route behind each holding point still to come; the last is before lining up, unless it starts there */
  private beyond: number[] = [];
  private measured: Route | null = null;
  /** the runway is ours for the take-off */
  cleared = false;
  /** or to cross it on the way */
  crossing = false;
  /** metres to the holding point while we have to stop there */
  short = Infinity;
  /** nearest point of the route, metres along it and to its end, and distance beside it */
  at = 0;
  along = 0;
  left = 0;
  xtk = 0;
  back: Pt[] = [];
  private s = 0;
  private v = 0;
  private t = 0;
  private thr = 0;
  private said = new Set<string>();
  private queue: GroundEvent[] = [];
  /** hardest landing of this flight, ft/min, and when it left the gate, s */
  touch = 0;
  time = 0;

  /** The controls belong to the ground crew or the taxi driver. */
  get holds() {
    return this.phase === 'push';
  }
  /** Moving between stand and runway: the flight itself has not begun or is over. */
  get busy() {
    return this.phase !== 'off' && this.phase !== 'ready';
  }
  off() {
    this.phase = 'off';
    this.route = null;
    this.stand = null;
    this.tug = this.bridge = 0;
    this.clear = this.short = Infinity;
    this.cleared = this.crossing = false;
    this.measured = null;
    this.auto = false;
  }

  /** Put the aircraft on a stand. False if this airport has none to offer. */
  park(field: Field | null, f: Flight, craft: CraftId, pick = Math.random()): boolean {
    this.off();
    this.craft = craft;
    this.field = field;
    const w = WHEELS[craft],
      bus = craft === 'a320',
      s = field?.standFor(w.span, bus, pick);
    if (!s) return false;
    // a way out must exist before the aircraft is put there
    const need = Math.min(w.need, field.rwy.len * 0.75);
    if (bus) {
      const b = field.pushback(s, need, w.nose + w.main);
      if (!b) return false;
      this.back = b.back;
      this.route = b.out;
    } else {
      this.route = field.leave(s, need);
      if (!this.route) return false;
    }
    this.stand = s;
    const stop = s.p[s.p.length - 1],
      // light aircraft stand tail to the wall, ready to roll
      hdg = bus ? s.hdg : bearing(this.route.p[0], this.route.p[2]),
      cg = ahead(stop, hdg, bus ? -w.nose : 0);
    f.reset('runway');
    f.placeAt(cg[0], cg[1], hdg);
    f.ctl.park = true;
    f.ctl.flaps = 0;
    this.bridge = bus && s.bridge ? 1 : 0;
    this.phase = 'gate';
    this.s = this.v = this.t = this.at = this.along = this.time = this.touch = 0;
    this.left = this.route.length;
    this.said.clear();
    this.queue = [];
    if (bus) (f as Airliner).atGate();
    f.update();
    return true;
  }

  /** Ready to go: pushback for the airliner, brakes off for the others. */
  leave(f: Flight) {
    if (this.phase !== 'gate') return;
    this.t = 0;
    if (this.craft === 'a320') {
      this.phase = 'push';
      this.queue.push({ text: 'Pushback approved. Ground crew is connecting.', say: 'g.push', secs: 4 });
    } else {
      this.phase = 'taxi';
      f.ctl.park = false;
      this.tell();
    }
  }
  private tell() {
    const r = this.route;
    this.queue.push({
      text: `Taxi to runway ${this.field.rwy.id}${r.via.length ? ` via ${r.via.join(', ')}` : ''}. Follow the green lights.`,
      say: 'g.taxi',
      secs: 6,
    });
  }

  /** Landed: find a stand and the way to it. */
  arrive(field: Field | null, f: Flight, craft: CraftId, taken: (s: Stand) => boolean) {
    this.off();
    this.craft = craft;
    this.field = field;
    if (!field) return false;
    const [, v] = toRunway(field.rwy, f.pos.x, f.pos.z),
      gs = f.tel.gs / KT,
      w = WHEELS[craft];
    for (const pick of [0.15, 0.4, 0.7, 0.95]) {
      const s = field.standFor(w.span, craft === 'a320', pick, taken),
        r = s && field.toStand(v - 25 - (gs * gs) / 2.2, s);
      if (!r) continue;
      this.stand = s;
      // what lies between the aircraft and the turn-off is runway
      r.p = resample([[f.pos.x, f.pos.z], ...r.p], 3);
      r.length = lengthOf(r.p);
      this.route = r;
      this.phase = 'taxiIn';
      this.at = this.along = this.v = this.t = this.thr = 0;
      this.left = r.length;
      this.said.clear();
      this.queue = [
        {
          text: `Welcome. Taxi to ${s.ref ? `stand ${s.ref}` : 'parking'}${r.via.length ? ` via ${r.via.join(', ')}` : ''}.`,
          say: 'g.stand',
          secs: 6,
        },
      ];
      return true;
    }
    return false;
  }

  step(dt: number, f: Flight): GroundEvent | null {
    if (this.phase === 'off' || !this.stand) return this.queue.shift() ?? null;
    this.t += dt;
    if (this.phase !== 'gate' && this.phase !== 'parked') this.time += dt;
    if (this.phase === 'push') this.pushing(dt, f);
    else if (this.phase === 'taxi' || this.phase === 'taxiIn' || this.phase === 'dock') this.taxiing(dt, f);
    else if (this.phase === 'ready' && !f.onGround) this.off();
    else if (this.phase === 'parked') this.parked(dt, f);
    return this.queue.shift() ?? null;
  }
  private once(id: string) {
    if (this.said.has(id)) return false;
    this.said.add(id);
    return true;
  }

  // ---------- pushback ----------
  private pushing(dt: number, f: Flight) {
    const w = WHEELS.a320,
      total = (this.back.length - 1) * 1.5;
    // bridge away and tug coupled before anything moves
    this.bridge = Math.max(0, this.bridge - dt / 7);
    if (this.bridge < 0.4 && this.s < total - 0.05) this.tug = Math.min(1, this.tug + dt / 4);
    const rolling = this.bridge <= 0 && (this.tug >= 1 || this.s > 0),
      end = total - this.s;
    if (rolling && end > 0.05) {
      if (this.once('go')) this.queue.push({ text: 'Brakes released. Starting engines.', say: 'g.engines', secs: 4 });
      this.v += clamp(Math.min(2.4, Math.sqrt(end * 0.4)) - this.v, -0.5 * dt, 0.22 * dt);
      this.s = Math.min(total, this.s + Math.max(0.03, this.v) * dt);
      if (this.s > 9 && this.once('start')) f.start();
    } else this.v = 0;
    const k = this.s / 1.5,
      i = Math.min(this.back.length - 2, Math.floor(k)),
      a = this.back[i],
      b = this.back[i + 1],
      u = Math.min(1, k - i),
      gear: Pt = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u],
      // nose opposite to the way the wheels roll; eased between the points
      dir = (j: number) => bearing(this.back[Math.min(this.back.length - 1, j + 3)], this.back[Math.max(0, j - 2)]),
      h0 = this.s > 0 ? dir(i) : this.stand.hdg,
      hdg = h0 + turnTo(h0, dir(i + 1)) * u,
      now = this.s < 6 ? this.stand.hdg + turnTo(this.stand.hdg, hdg) * (this.s / 6) : hdg,
      cg = ahead(gear, now, w.main);
    f.hold(cg[0], cg[1], now, this.v);
    if (end <= 0.05 && this.s > 0) {
      f.ctl.park = true;
      const sys = (f as Airliner).sys;
      if (sys) sys.sw.park = 1;
      this.tug = Math.max(0, this.tug - dt / 5);
      if (this.tug <= 0 && f.running) {
        this.phase = 'taxi';
        this.t = 0;
        this.tell();
      }
    }
  }

  // ---------- taxiing ----------
  private locate(f: Flight) {
    const p = this.route.p,
      w = WHEELS[this.craft],
      h = heading(f),
      me = ahead([f.pos.x, f.pos.z], h, -w.main);
    let best = Infinity,
      at = this.at;
    // the point nearest to the main wheels, looking ahead only a little so that crossings do not confuse
    for (let i = Math.max(0, this.at - 4); i < Math.min(p.length, this.at + 30); i++) {
      const d = dist(p[i], me);
      if (d < best) [best, at] = [d, i];
    }
    for (let i = this.at; i < at; i++) this.along += dist(p[i], p[i + 1]);
    this.at = Math.max(this.at, at);
    this.xtk = best;
    this.left = Math.max(0, this.route.length - this.along);
    return { me, h };
  }
  /** Points of the route in front of the aircraft, for the green lights. */
  greens(reach: number): Pt[] {
    if (!this.route || !/taxi|dock/.test(this.phase)) return [];
    const out: Pt[] = [];
    let d = 0;
    for (let i = this.at; i < this.route.p.length - 1 && d < reach; i++) {
      d += dist(this.route.p[i], this.route.p[i + 1]);
      out.push(this.route.p[i + 1]);
    }
    return out;
  }
  private taxiing(dt: number, f: Flight) {
    const { me, h } = this.locate(f),
      r = this.route,
      w = WHEELS[this.craft],
      last = r.p[r.p.length - 1],
      gs = f.tel.gs;
    if (!f.onGround) return void (f.tel.agl > 20 && this.off());
    // lost the way: a new one from here
    if (this.xtk > 45 && gs < 25 && this.t > 6) {
      this.t = 0;
      const n = this.field.nearest(me),
        q =
          this.phase === 'taxi'
            ? this.field.toRunway(n, Math.min(w.need, this.field.rwy.len * 0.75), h)
            : this.field.between(n, this.stand, h);
      if (q) {
        q.p = resample([me, ...q.p], 3);
        q.length = lengthOf(q.p);
        this.route = q;
        this.at = this.along = 0;
        this.queue.push({ text: 'New way. Follow the green lights.', secs: 3 });
      }
      return;
    }
    if (gs > 32 && this.along > 120 && this.t > 8 && this.phase === 'taxi') {
      this.t = 0;
      this.queue.push({ text: 'Too fast for taxiing. 20 knots at most.', colour: '#ffb95e', secs: 3 });
    }
    if (this.phase === 'taxi') {
      const [u, v] = toRunway(this.field.rwy, f.pos.x, f.pos.z),
        on = Math.abs(u) < this.field.rwy.width / 2 && Math.abs(v) < this.field.rwy.len / 2 + 5,
        lined = Math.abs(turnTo(h, this.field.rwy.rot)) < 0.12;
      this.askTower(w.nose, f.pos.x, f.pos.z);
      const stopped = this.left < 4 && gs < 1.5 && Math.abs(turnTo(h, this.field.rwy.rot)) < 0.5;
      if (
        on &&
        (lined || stopped) &&
        Math.abs(u) < 12 &&
        (this.left < 40 || gs > 40 || (!this.auto && f.ctl.thr > 0.5))
      ) {
        this.phase = 'ready';
        if (this.auto) f.ctl.brakeL = f.ctl.brakeR = 0;
        return;
      }
    } else {
      const nose = ahead([f.pos.x, f.pos.z], h, this.craft === 'a320' ? w.nose : 0),
        d = dist(nose, last);
      if (this.phase === 'taxiIn' && this.left < 75) {
        this.phase = 'dock';
        this.queue.push({ text: 'Slowly to the stop line.', secs: 2 });
      }
      if (this.phase === 'dock') {
        this.stop = d * (Math.cos(turnTo(h, bearing(nose, last))) >= 0 ? 1 : -1);
        if (gs < 0.6 && (Math.abs(this.stop) < 3.2 || (this.stop < 0 && d < 8))) {
          f.ctl.park = true;
          if (this.craft === 'a320') (f as Airliner).sys.sw.park = 1;
          f.ctl.thr = 0;
          this.phase = 'parked';
          this.t = 0;
          this.auto = false;
          this.queue.push({
            text: `Parked${this.stand.ref ? ` at stand ${this.stand.ref}` : ''}. Engines off. Well done.`,
            say: 'g.parked',
            colour: '#9f9',
            secs: 6,
          });
          return;
        }
      }
    }
    if (this.auto) this.drive(dt, f, me, h);
  }
  /** Nobody enters the runway without being told to. */
  private askTower(nose: number, x: number, z: number) {
    const r = this.route,
      id = this.field.rwy.id;
    if (this.measured !== r) {
      this.measured = r;
      const p = r.p,
        rest = this.field.holdsOn(p).map((k) => lengthOf(p.slice(k)));
      // a stand right beside the runway: the whole way is behind the line
      if (!rest.length || this.field.offMain(...p[0]) < 2) rest.push(r.length);
      this.beyond = rest;
    }
    if (this.cleared) return;
    // measured from the main wheels: the nose stops a few metres before the line
    const final = this.beyond.length === 1,
      to = this.left - this.beyond[0] - nose - WHEELS[this.craft].main - 5;
    if (this.crossing) {
      // on the other side
      if (this.left < this.beyond[0] - 60 && this.field.offMain(x, z) > 40) {
        this.crossing = false;
        this.beyond.shift();
        for (const k of ['landing', 'departing', 'queue']) this.said.delete('hold-' + k);
      }
      return;
    }
    if (to > 150) return;
    const why = this.tower();
    if (!why) {
      this.short = Infinity;
      if (!final) {
        this.crossing = true;
        this.queue.push({ text: `Cross runway ${id}.`, say: 'static', colour: '#9f9', secs: 3 });
        return;
      }
      this.cleared = true;
      this.queue.push({
        text: `Runway ${id}: line up, cleared for take-off.`,
        say: 'g.cleared',
        colour: '#9f9',
        secs: 5,
      });
      return;
    }
    this.short = Math.max(0, to);
    if (this.field.offMain(x, z) < 8) {
      if (this.once('incursion'))
        this.queue.push({ text: 'You are on the runway without clearance!', colour: '#ff7b6b', secs: 4 });
    } else if (this.once('hold-' + why))
      this.queue.push({
        text: `Hold short of runway ${id}. ${
          { landing: 'Traffic is landing.', departing: 'Traffic is departing.', queue: 'You are next in line.' }[why]
        }`,
        say: 'static',
        colour: '#ffb95e',
        secs: 5,
      });
  }
  /** nose wheel to the stop mark, m; negative when past it */
  stop = 99;

  /** metres of the way ahead that are free of other traffic */
  clear = Infinity;
  private get room() {
    return Math.min(this.clear, this.short);
  }

  /** Follows the route with rudder pedals, thrust and brakes, as a pilot would. */
  private drive(dt: number, f: Flight, me: Pt, h: number) {
    const p = this.route.p,
      w = WHEELS[this.craft],
      c = f.ctl,
      v = f.tel.gs / KT,
      base = w.nose + w.main,
      bus = this.craft === 'a320',
      look = (bus ? 11 : 5) + v * (bus ? 1.1 : 1.4);
    // steer at a point a little ahead
    let i = this.at,
      d = 0;
    while (i < p.length - 1 && d < look) d += dist(p[i], p[++i]);
    const aim =
        d < look ? ahead(p[p.length - 1], bearing(p[Math.max(0, p.length - 4)], p[p.length - 1]), look - d) : p[i],
      a = turnTo(h, bearing(me, aim)),
      l = Math.max(3, dist(me, aim)),
      curve = (2 * Math.sin(clamp(a, -1.5, 1.5))) / l;
    c.rud = clamp(Math.atan(curve * base) / f.steerAngle(v), -1, 1);
    // as fast as the sharpest bend ahead allows, and slower still towards the end
    let sharp = 0,
      far = 0;
    for (let k = Math.max(2, this.at - 2); k < p.length - 3 && far < 12 + v * 5; k += 2) {
      const t =
        Math.abs(turnTo(bearing(p[k - 2], p[k]), bearing(p[k], p[k + 2]))) / Math.max(1, dist(p[k - 2], p[k + 2]) / 2);
      sharp = Math.max(sharp, t * (far < 15 ? 1 : 15 / far + 0.35));
      far += dist(p[k], p[k + 2]);
    }
    const nose =
        this.phase === 'taxi'
          ? this.left
          : Math.max(0, dist(ahead([f.pos.x, f.pos.z], h, bus ? w.nose : 0), p[p.length - 1]) - 0.5),
      end = this.phase === 'taxi' ? this.left : Math.min(this.left + 12, nose + (this.left > 30 ? 30 : 0)),
      want = Math.min(
        this.phase === 'dock' ? 2.2 : 9.5,
        Math.sqrt(0.75 / Math.max(0.004, sharp)),
        Math.sqrt(Math.max(0, end) * 0.55) + (end > 1 ? 0.25 : 0),
        Math.sqrt(Math.max(0, this.room) * 0.6),
      ),
      e = want - v;
    c.park = false;
    if (bus) (f as Airliner).sys.sw.park = 0;
    this.thr = clamp(this.thr + e * dt * (bus ? 0.03 : 0.05), 0, bus ? 0.3 : 0.45);
    c.thr = e < -0.6 || end < 2 ? 0 : clamp(this.thr + e * (bus ? 0.035 : 0.07), 0, bus ? 0.32 : 0.5);
    if (e < -0.6) this.thr *= 1 - Math.min(1, dt * 3);
    c.brakeL = c.brakeR = end < 0.6 || this.room <= 0.5 ? 0.8 : e < -0.35 ? clamp(-e * 0.16, 0.05, 0.5) : 0;
  }

  // ---------- at the stand ----------
  private parked(dt: number, f: Flight) {
    if (this.craft !== 'a320') return;
    const b = f as Airliner;
    if (this.t > 2.5 && this.once('down')) b.shutDown();
    if (this.t > 7) this.bridge = Math.min(1, this.bridge + dt / 10);
  }
  /** Where the tug stands: nose wheel position and heading. */
  tugAt(f: Flight): { p: Pt; hdg: number } {
    const h = heading(f);
    return { p: ahead([f.pos.x, f.pos.z], h, WHEELS.a320.nose), hdg: h };
  }
}
