// Flies a plan. navigate() works out where the aircraft is on the route and what it should do next; the A320's own
// autopilot takes that as its NAV and managed-altitude modes, while the Cessna and the F-22 are flown through their normal
// stick, throttle and trim, the way a real autopilot's servos would. The copilot uses the same code for take-off and landing.
import * as THREE from 'three';
import type { Airliner } from './a320';
import { A320 } from './a320';
import { F22 } from './f22';
import type { Flight } from './flight';
import { clamp, KT } from './flight';
import { AIRPORTS, RWY, toRunway, useAirport } from './places';
import { FT_M, NM, PERF, type Plan, profile, speedAt } from './route';

const D = Math.PI / 180;
const wrap = (x: number) => ((((x + 180) % 360) + 360) % 360) - 180;
/** One set of targets for the inner loops. */
export interface Guidance {
  /** wanted ground track and present cross-track error (positive = right of the line), deg and m */
  track: number;
  xtk: number;
  altFt: number;
  spd: number;
  /** climb or descent rate that goes with the planned path, ft/min */
  vs: number;
}
export type Stage = 'parked' | 'takeoff' | 'climb' | 'cruise' | 'descent' | 'approach' | 'landing' | 'landed';

export class AutoFlight {
  plan: Plan | null = null;
  /** index of the point ahead */
  leg = 1;
  /** metres along the plan, and to the end */
  along = 0;
  toGo = 0;
  stage: Stage = 'parked';
  guide: Guidance = { track: 0, xtk: 0, altFt: 0, spd: 0, vs: 0 };
  /** Cessna and F-22: autopilot engaged */
  on = false;
  /** who works the throttle and flies take-off and landing */
  crewFlies = false;
  /** between stand and runway: the flight has not begun yet, or is over */
  taxiing = false;
  private pitchCmd = 0;
  private thrInt = 0;
  private vsF = 0;
  private flare = false;

  constructor(private height: (x: number, z: number) => number) {}

  load(plan: Plan | null) {
    this.plan = plan;
    this.leg = 1;
    this.along = 0;
    this.toGo = plan?.length ?? 0;
    this.stage = 'parked';
    this.on = this.flare = false;
    if (plan) useAirport(plan.from);
  }
  /** Back to the start of the flight, e.g. after a crash. */
  restart() {
    this.load(this.plan);
  }
  /** The aircraft was put on the final approach: carry on from there. */
  joinFinal() {
    if (!this.plan) return;
    this.leg = this.plan.fixes.length - 1;
    this.stage = 'approach';
  }
  get next() {
    return this.plan?.fixes[this.leg] ?? null;
  }
  /** Minutes to the end at the present speed. */
  minutes(f: Flight) {
    return this.toGo / Math.max(20, f.tel.gs / KT) / 60;
  }

  /** Position on the route; call once a frame. */
  navigate(f: Flight) {
    const p = this.plan;
    if (!p) return;
    const t = f.tel,
      gs = Math.max(20, Math.hypot(f.vel.x, f.vel.z)),
      perf = PERF[p.craft],
      last = p.fixes.length - 1;
    let a = p.fixes[this.leg - 1],
      b = p.fixes[this.leg],
      dx = b.x - a.x,
      dz = b.z - a.z,
      len = Math.max(1, Math.hypot(dx, dz)),
      s = ((f.pos.x - a.x) * dx + (f.pos.z - a.z) * dz) / len;
    // turn early enough to roll out on the next leg
    if (this.leg < last && !f.onGround) {
      const c = p.fixes[this.leg + 1],
        turn = Math.abs(wrap((Math.atan2(c.x - b.x, -(c.z - b.z)) - Math.atan2(dx, -dz)) / D)),
        radius = (gs * gs) / (9.81 * Math.tan(perf.bank * 0.85 * D)),
        lead = Math.min(len * 0.6, radius * Math.tan(Math.min(turn, 130) * 0.5 * D) + gs * 2);
      if (len - s < lead) {
        this.leg++;
        a = b;
        b = c;
        dx = b.x - a.x;
        dz = b.z - a.z;
        len = Math.max(1, Math.hypot(dx, dz));
        s = ((f.pos.x - a.x) * dx + (f.pos.z - a.z) * dz) / len;
      }
    }
    this.along = clamp(a.at + s, 0, p.length);
    this.toGo = p.length - a.at - Math.min(s, len);
    const g = this.guide;
    g.track = Math.atan2(dx, -dz) / D;
    g.xtk = ((f.pos.x - a.x) * -dz + (f.pos.z - a.z) * dx) / len;
    // look ahead for ground, a little further than the present position
    let ground = 0;
    if (this.toGo > perf.join * NM)
      for (const k of [0, 15, 35, 60])
        ground = Math.max(ground, this.height(f.pos.x + (dx / len) * gs * k, f.pos.z + (dz / len) * gs * k));
    const free = this.stage === 'parked' || this.stage === 'takeoff' || this.stage === 'climb';
    g.altFt = profile(p, this.along, ground / FT_M, free);
    g.spd = speedAt(p, this.along);
    const ahead = profile(p, Math.min(p.length, this.along + gs * 8), ground / FT_M, free);
    g.vs = ((ahead - g.altFt) / 8) * 60;

    // the ILS receiver listens to the destination once the first half is behind us (or after the first turn of a circuit)
    const want = this.leg >= 2 && (p.from === p.to || this.along > p.length * 0.4) ? p.to : p.from;
    if (RWY.airport !== want && !f.onGround) useAirport(want);

    const goNm = this.toGo / NM,
      agl = t.agl / FT_M;
    if (f.onGround) {
      if (this.stage === 'landing' || this.stage === 'approach' || this.stage === 'landed') this.stage = 'landed';
      else this.stage = !this.taxiing && (t.gs > 12 || f.ctl.thr > 0.5) ? 'takeoff' : 'parked';
    } else if (this.stage === 'parked' || this.stage === 'takeoff') {
      this.stage = agl > (p.craft === 'c172' ? 400 : 800) ? 'climb' : 'takeoff';
    } else if (goNm < perf.join + 0.5) this.stage = goNm < 2.2 || agl < 500 ? 'landing' : 'approach';
    else if (this.along > p.length * 0.35 && g.altFt < p.cruiseFt - 250) this.stage = 'descent';
    else if (this.along < p.length * 0.5 && t.altFt < p.cruiseFt - 300 && this.leg < last - 2) this.stage = 'climb';
    else this.stage = 'cruise';
  }

  /** Bank that brings the aircraft back to the line and keeps it there. */
  bankFor(f: Flight, limit: number) {
    const g = this.guide,
      gs = Math.max(20, Math.hypot(f.vel.x, f.vel.z)),
      trk = Math.atan2(f.vel.x, -f.vel.z) / D,
      close = (Math.atan2(-g.xtk, gs * 14) / D) * 1.0,
      err = wrap(g.track + clamp(close, -40, 40) - trk);
    return clamp(err * (gs < 60 ? 1.1 : 1.5), -limit, limit);
  }

  toggle(f: Flight) {
    if (this.on) {
      this.on = false;
      return false;
    }
    if (!this.plan || f.onGround || f.crashed || f.tel.agl < 60) return false;
    this.engage(f);
    return true;
  }
  private engage(f: Flight) {
    this.on = true;
    this.pitchCmd = f.tel.pitch;
    this.thrInt = f.ctl.thr;
    this.vsF = f.tel.vsFpm;
  }

  /** Works the controls of the Cessna and the F-22. Call after the pilot's input was read, once a frame. */
  fly(f: Flight, dt: number, craft: 'c172' | 'f22') {
    const c = f.ctl,
      t = f.tel,
      p = this.plan;
    // the pilot always wins
    if (this.on && !this.crewFlies && Math.max(Math.abs(c.ail), Math.abs(c.elev)) > 0.35) this.on = false;
    if (!p || f.crashed || !(dt > 0)) return;
    if (this.crewFlies && !this.on) {
      if (f.onGround || t.agl < 60) return this.groundWork(f, dt, craft);
      this.engage(f);
    }
    if (!this.on) return;
    if (f.onGround) return this.crewFlies ? this.groundWork(f, dt, craft) : void (this.on = false);
    const g = this.guide,
      jet = craft === 'f22',
      perf = PERF[craft],
      final = this.toGo < perf.join * NM,
      fine = final && t.ilsValid;
    // a normal autopilot hands over at 200 ft; the copilot lands
    if (final && t.agl < 60 && !this.crewFlies) {
      this.on = false;
      return;
    }
    // ---- roll ----
    let bank = this.bankFor(f, final ? 25 : perf.bank);
    if (t.agl < 12) bank = clamp(bank, -4, 4);
    const roll = -f.om.z / D; // deg/s
    c.ail = clamp(
      (bank - t.bank) * (jet ? 0.018 : 0.045) - roll * (jet ? 0.006 : 0.03),
      jet ? -0.4 : -0.7,
      jet ? 0.4 : 0.7,
    );

    // ---- pitch ----
    let vs: number;
    const [, v] = toRunway(RWY, f.pos.x, f.pos.z);
    if (this.crewFlies && final && t.agl < (jet ? 9 : 6)) this.flare = true;
    if (this.flare) vs = -clamp(t.agl * (jet ? 70 : 60), jet ? 130 : 70, jet ? 650 : 330);
    else if (fine && this.toGo < (perf.join - 0.4) * NM) {
      const path = RWY.elev + Math.max(0, v - RWY.tdzZ) * Math.tan(RWY.gsAngle * D),
        err = f.pos.y - (jet ? 2 : 1.3) - path;
      vs = -(t.gs / KT) * Math.tan(RWY.gsAngle * D) * 196.85 - clamp(err * (jet ? 26 : 22), -500, 500);
      if (err < -8 && t.agl > 60) vs = Math.max(vs, -100); // below the path: wait for it
    } else {
      const err = g.altFt - t.altFt;
      vs = g.vs + err * (jet ? 6 : 4);
      const up = jet ? clamp(6000 + (t.ias - g.spd) * 90, 300, 9000) : clamp(560 + (t.ias - (g.spd - 3)) * 45, 0, 900);
      vs = clamp(vs, jet ? -4500 : -900, Math.max(up, 0));
    }
    this.vsF += clamp(vs - this.vsF, -(jet ? 2500 : 450) * dt, (jet ? 2500 : 450) * dt);
    if (this.flare) this.vsF = vs;
    const gs = Math.max(25, t.gs / KT),
      gErr = (Math.atan2((this.vsF - t.vsFpm) / 196.85, gs) / D) * (this.flare ? 1.4 : 1),
      q = f.om.x / D;
    if (jet) {
      // the stick asks for a pitch rate: turn the path error into one, plus what the bank needs
      const need = (9.81 / gs / D) * (1 / Math.cos(clamp(t.bank, -60, 60) * D) - Math.cos(clamp(t.bank, -60, 60) * D)),
        rate = clamp(gErr * 0.9, -5, 6) + need;
      c.elev = clamp((rate + (rate - q) * 0.35) * 0.021, -0.35, 0.5);
    } else {
      this.pitchCmd = clamp(this.pitchCmd + gErr * dt * 0.55, -9, 13);
      const e = this.pitchCmd + gErr * 0.55 + (1 / Math.cos(t.bank * D) - 1) * 14 - t.pitch,
        x = e * 0.055 - q * 0.03;
      c.elev = clamp(x, -0.6, 0.6);
      c.trim = clamp(c.trim + clamp(x, -0.3, 0.3) * dt * 0.35, -1, 1); // take the load off the yoke
      // slow aeroplanes stall: never hold the nose up against that
      if (t.stallWarn) this.pitchCmd = Math.min(this.pitchCmd, t.pitch - 2);
    }

    // ---- speed: always in the F-22, in the Cessna only when somebody is there to work the throttle ----
    if (jet || this.crewFlies || this.throttleHelp) this.throttle(f, dt, jet);
  }
  /** Cessna: the copilot minds the throttle while the autopilot flies */
  throttleHelp = false;

  private throttle(f: Flight, dt: number, jet: boolean) {
    const t = f.tel,
      c = f.ctl,
      top = jet ? F22.gate : 1;
    if (this.flare) {
      this.thrInt = 0;
      c.thr = Math.max(0, c.thr - dt * 0.5);
      return;
    }
    const climbing = !jet && this.guide.altFt - t.altFt > 150 && this.stage !== 'approach' && this.stage !== 'landing';
    const err = this.guide.spd - t.ias;
    this.thrInt = clamp(this.thrInt + err * dt * (jet ? 0.0035 : 0.006), 0, top);
    const want = climbing ? 1 : clamp(this.thrInt + err * (jet ? 0.012 : 0.022), 0, top);
    c.thr += clamp(want - c.thr, -dt * 0.35, dt * 0.35);
  }

  /** Take-off run, lift off, touchdown and braking, flown by the copilot. */
  private groundWork(f: Flight, dt: number, craft: 'c172' | 'f22') {
    const c = f.ctl,
      t = f.tel,
      jet = craft === 'f22',
      q = f.om.x / D;
    if (this.stage === 'landed' || this.stage === 'landing') {
      c.thr = Math.max(0, c.thr - dt);
      c.elev = f.onGround ? (t.gs > 35 ? 0.05 : 0.15) : c.elev;
      if (f.onGround && t.gs < (jet ? 125 : 45)) c.brakeL = c.brakeR = jet ? 0.7 : 0.5;
      // keep to the centre line: turn towards it, less the drift there already is
      const [u] = toRunway(RWY, f.pos.x, f.pos.z),
        slide = f.vel.x * Math.cos(RWY.rot) + f.vel.z * Math.sin(RWY.rot);
      c.rud = t.gs > 12 ? clamp(-u * 0.012 - slide * 0.09, -0.25, 0.25) : 0;
      if (t.gs < 2) {
        c.park = true;
        this.on = false;
      }
      return;
    }
    if (!f.running) return;
    c.park = false;
    c.thr = Math.min(jet ? F22.gate : 1, c.thr + dt * 0.5);
    const vr = PERF[craft].v[0][1],
      aim = f.onGround ? (t.ias > vr ? (jet ? 10 : 8) : 0) : jet ? 12 : 7.5;
    if (t.ias > vr - 2 || !f.onGround)
      c.elev = clamp((aim - t.pitch) * (jet ? 0.05 : 0.06) - q * 0.02, -0.3, jet ? 0.6 : 0.45);
    if (!f.onGround) c.ail = clamp(-t.bank * 0.04, -0.4, 0.4);
  }

  /** The A320 flies itself on NAV; this presses the buttons and handles take-off and landing for the copilot. */
  flyLiner(f: Airliner, dt: number) {
    const c = f.ctl,
      t = f.tel,
      a = f.ap;
    f.route = this.plan ? this : null;
    if (!this.plan || f.crashed) return;
    if (!f.onGround && this.crewFlies) f.sys.sw.autobrk = 2;
    const final = this.toGo < PERF.a320.join * NM;
    // on the last leg the aircraft follows the ILS beams instead of the plan
    if (a.on && a.lat === 'NAV' && final) a.appr = true;
    if (!this.crewFlies) return;
    if (f.onGround && (this.stage === 'landed' || this.stage === 'landing')) {
      c.thr = 0;
      c.rev = t.gs > 70 ? Math.min(1, c.rev + dt) : Math.max(0, c.rev - dt);
      if (t.gs < 75) c.brakeL = c.brakeR = 0.45;
      // along the centre line, gently
      const [u] = toRunway(RWY, f.pos.x, f.pos.z),
        slide = f.vel.x * Math.cos(RWY.rot) + f.vel.z * Math.sin(RWY.rot);
      c.rud = t.gs > 8 ? clamp(-u * 0.012 - slide * 0.09, -0.25, 0.25) : 0;
      if (t.gs < 2) {
        f.sys.sw.park = 1;
        c.rev = 0;
      }
      return;
    }
    if (!f.running) return;
    if (f.onGround || t.agl < 35) {
      if (this.stage === 'landing') {
        if (t.agl < 6) c.thr = 0;
        return;
      }
      f.sys.sw.park = 0;
      c.thr = Math.min(1, c.thr + dt * 0.4);
      const q = f.om.x / D,
        aim = f.onGround ? (t.ias > 139 ? 11 : 0) : 14;
      if (t.ias > 137 || !f.onGround) c.elev = clamp((aim - t.pitch) * 0.09 - q * 0.05, -0.2, 0.75);
      c.ail = f.onGround ? 0 : clamp(-t.bank * 0.04, -0.3, 0.3);
      return;
    }
    if (!a.on && this.stage !== 'landing') {
      if (!a.athr) f.toggleAthr();
      c.thr = A320.clb;
      f.navOn();
    }
  }

  /** Move ahead to `index` (default: the next point), arriving in steady flight a little before it. */
  skip(f: Flight, index = this.leg) {
    const p = this.plan;
    if (!p) return;
    const i = clamp(index, 1, p.fixes.length - 2),
      a = p.fixes[i - 1],
      b = p.fixes[i],
      len = Math.max(1, Math.hypot(b.x - a.x, b.z - a.z)),
      before = Math.min(len * 0.5, (p.craft === 'c172' ? 0.8 : 2.5) * NM),
      k = 1 - before / len,
      at = b.at - before,
      trk = Math.atan2(b.x - a.x, -(b.z - a.z)),
      fuel = f.fuel,
      share = Math.max(0, at - this.along) / p.length,
      perf = PERF[p.craft],
      x = a.x + (b.x - a.x) * k,
      z = a.z + (b.z - a.z) * k,
      alt = profile(p, at, this.height(x, z) / FT_M),
      ias = speedAt(p, at);
    useAirport(p.to);
    f.reset('final');
    f.fuel = Math.max(fuel - p.fuel * share, fuel * 0.15);
    f.pos.set(x, alt * FT_M, z);
    const V = (ias / KT) * (1 + (alt / 1000) * 0.016),
      up = f.q.clone(),
      e = new THREE.Euler().setFromQuaternion(up, 'YXZ');
    f.vel.set(Math.sin(trk) * V, 0, -Math.cos(trk) * V).add(f.wind);
    f.q.setFromEuler(new THREE.Euler(clamp(e.x, 0.02, 0.06), -trk, 0, 'YXZ'));
    f.om.set(0, 0, 0);
    this.leg = i;
    this.stage = 'cruise';
    this.flare = false;
    if (p.craft === 'a320') {
      const l = f as Airliner;
      const flaps = ias > 215 ? 0 : ias > 195 ? 1 : ias > 178 ? 2 : 3;
      l.ctl.flaps = l.conf = flaps;
      l.ctl.gearDown = false;
      l.gearPos = 0;
      l.update();
      l.ap.athr = true;
      l.ctl.thr = A320.clb;
      l.route = this;
      l.navOn(true);
    } else {
      f.ctl.flaps = 0;
      f.flapDeg = 0;
      if (p.craft === 'f22') {
        f.ctl.gearDown = false;
        (f as unknown as { gearPos: number }).gearPos = 0;
        f.ctl.thr = 0.35;
      } else f.ctl.thr = 0.7;
      f.update();
      this.on = false;
      this.engage(f);
      this.pitchCmd = 2;
      this.vsF = 0;
    }
    this.navigate(f);
    void perf;
    void AIRPORTS;
  }
}
