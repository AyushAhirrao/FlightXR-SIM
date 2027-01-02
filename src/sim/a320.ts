// A320-200 flight model: published dimensions, weights and CFM56-5B4 thrust; a parabolic polar with drag rise; slat / flap
// settings; and the Airbus "normal law": the stick commands load factor and roll rate, trim is automatic, and the
// computers limit g, bank, pitch, angle of attack and speed. Includes autopilot, autothrust and a fail-operational
// approach mode that lands the aircraft.
import * as THREE from 'three';
import { isa } from './f22';
import type { Undercarriage } from './flight';
import { clamp, Flight, FT, G, KT, RWY, T } from './flight';
import { toRunway } from './places';
import { Systems } from './systems';

const D = Math.PI / 180;
export const A320 = {
  S: 122.6,
  b: 35.8,
  c: 4.19,
  len: 37.57,
  empty: 42600,
  payload: 14000, // about 150 passengers
  fuelMax: 19000,
  thrust: 120e3, // CFM56-5B4, per engine
  arm: 5.75, // engine offset
  /** thrust lever detents: climb, flex / max continuous, take-off */
  clb: 0.65,
  mct: 0.82,
  vmo: 350,
  mmo: 0.82,
};
export const A320_CG = 16.4;
/** lever positions 0, 1, 2, 3, FULL: slats, flaps (deg), lift, drag, alpha max, maximum speed (kt) */
export const CONF = [
  { name: '0', slat: 0, flap: 0, cl: 0, cd: 0, a: 13, vfe: 350 },
  { name: '1', slat: 18, flap: 10, cl: 0.38, cd: 0.011, a: 15.5, vfe: 215 },
  { name: '2', slat: 22, flap: 15, cl: 0.62, cd: 0.026, a: 15.5, vfe: 200 },
  { name: '3', slat: 22, flap: 20, cl: 0.8, cd: 0.04, a: 15, vfe: 185 },
  { name: 'FULL', slat: 27, flap: 35, cl: 1.06, cd: 0.074, a: 14, vfe: 177 },
];

const v = (x: number, y: number, st: number) => new THREE.Vector3(x, y, st - A320_CG);
const UNDER: Undercarriage = {
  gear: [
    { p: v(0, -3.86, 5.07), k: 2.6e5, d: 6e4, steer: true },
    { p: v(-3.795, -3.86, 17.71), k: 1.12e6, d: 2e5, brake: 'L' },
    { p: v(3.795, -3.86, 17.71), k: 1.12e6, d: 2e5, brake: 'R' },
  ],
  hard: [
    { p: v(0, -1.6, 1.5), why: 'Nose struck the ground' },
    { p: v(0, -2.07, 14), why: 'Belly landing' },
    { p: v(-5.75, -3.0, 13), why: 'Engine struck the ground' },
    { p: v(5.75, -3.0, 13), why: 'Engine struck the ground' },
    { p: v(-17, 0.2, 21), why: 'Wing struck the ground' },
    { p: v(17, 0.2, 21), why: 'Wing struck the ground' },
    { p: v(0, -1.28, 29.6), why: 'Tail strike' },
  ],
  restH: 3.6,
  maxLoad: 3e6,
  maxStroke: 0.85,
  maxSink: 5.2,
  steer: 1.05,
  // large tyres at high pressure: idle thrust alone gets it rolling, slowly
  roll: 0.013,
};

const lerp = (a: number, b: number, k: number) => a + (b - a) * clamp(k, 0, 1);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** Thrust available per engine at full rating. */
export const maxThrust = (h: number, m: number) =>
  A320.thrust * Math.pow(isa(h).rho / 1.225, 0.75) * (1 - 0.9 * m + 0.36 * m * m);

/** Thrust for a lever position: the climb detent already gives most of it. */
export const leverThrust = (l: number) =>
  l < A320.clb ? (l / A320.clb) * 0.88 : 0.88 + ((l - A320.clb) / (1 - A320.clb)) * 0.12;
const thrustLever = (p: number) => (p < 0.88 ? (p / 0.88) * A320.clb : A320.clb + ((p - 0.88) / 0.12) * (1 - A320.clb));

export type Vertical = 'ALT' | 'VS' | 'PATH' | 'GS' | 'LAND' | 'FLARE';
export type Lateral = 'HDG' | 'NAV' | 'LOC' | 'ROLLOUT';

/** A loaded flight plan, as the autopilot sees it. */
export interface RouteGuide {
  guide: { altFt: number; spd: number; vs: number };
  bankFor(f: Flight, limit: number): number;
}

export class Airliner extends Flight {
  /** flight plan for NAV and managed altitude */
  route: RouteGuide | null = null;
  // assigned in reset(), which runs inside the base constructor
  declare sys: Systems;
  /** actual slat / flap position between lever settings */
  declare conf: number;
  declare gearPos: number;
  declare spoil: number;
  declare revPos: number;
  declare eff: { pitch: number; roll: number; yaw: number };
  declare ap: {
    on: boolean;
    athr: boolean;
    appr: boolean;
    lat: Lateral;
    ver: Vertical;
    hdg: number;
    alt: number;
    spd: number;
    vs: number;
    /** speed set by the pilot, not by the flight plan */
    own: boolean;
  };
  declare private mach: number;
  declare private cmd: number;
  declare private gInt: number;
  /** summed load factor error, g s: brings the aircraft back to its path after flaps, gusts or thrust changes */
  declare private nInt: number;
  /** bank angle kept while the stick is centred, degrees */
  declare private heldBank: number | null;
  declare alphaMax: number;
  declare vls: number;
  /** alpha floor: the computers have taken the thrust because the wing is close to its limit */
  declare floor: boolean;
  /** as slow as the computers allow with these flaps: they lower the nose to keep the speed */
  declare slow: boolean;
  /** thrust lever position in the previous step */
  declare private lever: number;

  protected override under() {
    return UNDER;
  }
  override mass() {
    return A320.empty + A320.payload + this.fuel;
  }

  override reset(mode: 'runway' | 'final') {
    const c = this.ctl;
    this.crashed = false;
    this.crashReason = '';
    this.heldHeading = null;
    this.t = 0;
    this.fuel = 8000;
    this.om.set(0, 0, 0);
    this.q.identity();
    this.gust.set(0, 0, 0);
    this.shake = this.stalled = this.alphaDot = this.airborneFor = this.starting = 0;
    this.lastN = 1;
    this.eff = { pitch: 0, roll: 0, yaw: 0 };
    this.mach = this.spoil = this.revPos = this.gInt = this.nInt = 0;
    this.heldBank = null;
    this.alphaMax = 13 * D;
    this.vls = 0;
    this.floor = this.slow = false;
    this.lever = 0;
    this.gearPos = 1;
    this.sys ??= new Systems();
    this.sys.ready();
    Object.assign(c, {
      ail: 0,
      elev: 0,
      rud: 0,
      brakeL: 0,
      brakeR: 0,
      trim: 0,
      mix: 1,
      spoiler: 0,
      rev: 0,
      gearDown: true,
    });
    this.ap = {
      on: false,
      athr: false,
      appr: false,
      lat: 'HDG',
      ver: 'ALT',
      hdg: RWY.hdgMag,
      alt: 3000,
      spd: 160,
      vs: 0,
      own: false,
    };
    this.running = true;
    if (mode === 'final') {
      const V = 72,
        gam = -RWY.gsAngle * D,
        d = 11000;
      this.pos.set(2, RWY.elev + d * Math.tan(-gam), RWY.tdzZ + d);
      this.vel.set(0, Math.sin(gam) * V, -Math.cos(gam) * V).add(this.wind);
      this.onGround = false;
      this.airborneFor = 10;
      c.park = false;
      c.flaps = 4;
      this.conf = 4;
      const { rho } = isa(this.pos.y),
        qS = 0.5 * rho * V * V * A320.S,
        CL = (this.mass() * G) / qS,
        al = (CL - 0.2 - CONF[4].cl) / 5.6;
      this.q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), al + gam);
      const need = qS * (0.0195 + 0.0385 * CL * CL + CONF[4].cd + 0.018) + this.mass() * G * Math.sin(gam);
      this.cmd = clamp(need / (2 * maxThrust(this.pos.y, 0.21)), 0, 1);
      c.thr = thrustLever(this.cmd);
      this.sys.eng.forEach((e) => (e.n1 = this.n1For(this.cmd)));
      this.ap.spd = 140;
      this.ap.alt = 2000;
      this.sys.sw.autobrk = 2;
    } else {
      this.pos.set(0, RWY.elev + UNDER.restH, RWY.startZ);
      this.vel.set(0, 0, 0);
      this.onGround = true;
      c.thr = 0;
      c.park = true;
      c.flaps = 2;
      this.conf = 2;
      this.cmd = 0;
      this.sys.eng.forEach((e) => (e.n1 = 20));
      this.sys.sw.autobrk = 3;
    }
    this.sys.sw.park = c.park ? 1 : 0;
    this.placeOnRunway();
    this.update();
  }

  /** At the gate: engines off, power from the APU, ready for boarding. */
  atGate() {
    const s = this.sys;
    s.ready();
    s.eng.forEach((e) => Object.assign(e, { n1: 0, n2: 0, egt: 30, lit: false, run: false }));
    s.sw.eng1 = s.sw.eng2 = 0;
    s.sw.apumaster = s.sw.apustart = s.sw.apubleed = 1;
    s.apu = 100;
    s.sw.landL = s.sw.landR = s.sw.nose = s.sw.strobe = 0;
    s.sw.park = 1;
    s.rev++;
    this.running = false;
    this.ctl.park = true;
    this.ctl.flaps = this.conf = 0;
  }
  /** Arrived: fuel off, APU keeps the lights on. */
  shutDown() {
    const s = this.sys;
    s.sw.apumaster = s.sw.apustart = s.sw.apubleed = 1;
    s.apu = 100;
    s.sw.eng1 = s.sw.eng2 = 0;
    s.sw.landL = s.sw.landR = s.sw.nose = s.sw.strobe = 0;
    s.rev++;
  }

  /** Parked with everything off. */
  coldAndDark() {
    this.reset('runway');
    this.sys.coldAndDark();
    this.running = false;
    this.ctl.flaps = 0;
    this.conf = 0;
    this.update();
  }
  /** Quick start: sets every switch for flight; the engines still take their time. */
  override start() {
    const s = this.sys,
      cold = s.eng.map((e) => ({ ...e }));
    s.ready();
    s.eng.forEach((e, i) => {
      if (!cold[i].run) Object.assign(e, cold[i], { lit: cold[i].n2 > 19 });
    });
    s.sw.apumaster = s.sw.apustart = s.sw.apubleed = 1;
    s.apu = 100;
    s.sw.park = this.ctl.park ? 1 : 0;
  }

  n1For(p: number) {
    return 20 + 78 * Math.pow(clamp(p, 0, 1), 0.62);
  }

  // ---------- autopilot panel ----------
  toggleAp() {
    const a = this.ap;
    a.on = !a.on && !this.onGround && this.sys.ac && this.tel.agl > 30;
    if (a.on && !(a.appr && a.lat === 'LOC')) {
      a.lat = 'HDG';
      a.ver = Math.abs(a.alt - this.tel.altFt) < 200 ? 'ALT' : 'VS';
      a.vs = clamp(Math.round(this.tel.vsFpm / 100) * 100, -2000, 2200);
      // towards the selected altitude, at a normal rate unless already moving that way
      const up = a.alt > this.tel.altFt;
      if (a.ver === 'VS' && (a.vs > 0 !== up || Math.abs(a.vs) < 500)) a.vs = up ? 1800 : -1200;
      a.hdg = Math.round(this.tel.hdg) % 360;
    }
    return a.on;
  }
  /** Follow the flight plan: track, altitude and speed. */
  navOn(quiet = false) {
    const a = this.ap;
    if (!this.route || this.onGround || (!quiet && this.tel.agl < 30)) return false;
    a.on = true;
    a.lat = 'NAV';
    a.ver = 'PATH';
    a.own = false;
    return true;
  }
  /** Turning a knob is an order: it takes that value over from the flight plan. `by` in steps of the knob. */
  turnKnob(k: 'spd' | 'hdg' | 'alt' | 'vs', by: number) {
    const a = this.ap;
    if (k === 'spd') {
      a.own = true;
      a.spd = clamp(a.spd + by, 100, 350);
    } else if (k === 'hdg') {
      a.hdg = (((Math.round(a.hdg) + by) % 360) + 360) % 360;
      if (a.lat !== 'ROLLOUT') a.lat = 'HDG';
    } else if (k === 'alt') {
      a.alt = clamp((Math.round(a.alt / 100) + by) * 100, 100, 39000);
      if (a.on && (a.ver === 'ALT' || a.ver === 'PATH') && Math.abs(a.alt - this.tel.altFt) > 250) {
        a.ver = 'VS';
        a.vs = a.alt > this.tel.altFt ? 1800 : -1200;
      } else if (a.on && a.ver === 'VS' && a.vs > 0 !== a.alt > this.tel.altFt)
        a.vs = a.alt > this.tel.altFt ? 1800 : -1200;
    } else {
      a.vs = clamp((a.ver === 'VS' ? a.vs : Math.round(this.tel.vsFpm / 100) * 100) + by * 100, -5000, 5000);
      a.ver = 'VS';
    }
  }
  /** Pushing a knob hands its value back to the flight plan. False when there is no plan to follow. */
  pushKnob(k: 'spd' | 'hdg' | 'alt' | 'vs') {
    const a = this.ap;
    if (k === 'vs') {
      a.ver = 'ALT';
      a.alt = Math.round(this.tel.altFt / 100) * 100;
      return true;
    }
    if (!this.route) return false;
    if (k === 'spd') a.own = false;
    else if (a.on && k === 'hdg') a.lat = 'NAV';
    else if (a.on) a.ver = 'PATH';
    return true;
  }
  toggleAthr() {
    const a = this.ap;
    a.athr = !a.athr;
    if (a.athr && !this.onGround) {
      a.spd = clamp(Math.round(this.tel.ias), Math.ceil(this.vls || 120), 340);
      this.ctl.thr = A320.clb; // where the levers belong while autothrust works
    }
    return a.athr;
  }

  private laws(h: number, V: number, alpha: number, nz: number) {
    const c = this.ctl,
      a = this.ap,
      t = this.tel,
      e = T.e.setFromQuaternion(this.q, 'YXZ'),
      pitch = e.x,
      bank = -e.z;
    let stickP = clamp(c.elev, -1, 1),
      stickR = clamp(c.ail, -1, 1);
    // moving the stick firmly takes over from the autopilot
    if (a.on && Math.max(Math.abs(stickP), Math.abs(stickR)) > 0.3) a.on = false;
    const [across, along] = toRunway(RWY, this.pos.x, this.pos.z),
      cr = Math.cos(RWY.rot),
      sr = Math.sin(RWY.rot),
      drift = this.vel.x * cr + this.vel.z * sr, // speed across and towards the runway
      closing = this.vel.x * sr - this.vel.z * cr;
    let bankCmd: number | null = null,
      vsCmd: number | null = null;
    if (a.on) {
      stickP = stickR = 0;
      const wrap = (x: number) => ((((x + 180) % 360) + 360) % 360) - 180;
      if (a.appr && t.ilsValid) {
        const near = a.lat === 'NAV' ? Math.abs(t.locDeg) < 1.2 && Math.abs(drift) < 12 : Math.abs(t.locDeg) < 2.2;
        if ((a.lat === 'HDG' || a.lat === 'NAV') && near) a.lat = 'LOC';
        if (a.lat === 'LOC' && (a.ver === 'ALT' || a.ver === 'VS' || a.ver === 'PATH') && Math.abs(t.gs_dev) < 0.35)
          a.ver = 'GS';
      }
      if (a.lat === 'LOC') {
        // track back to the centre line: intercept angle from the offset, damped by the drift towards it
        const want = clamp(-across * 0.028 - drift * 0.05, -25, 25),
          trk = Math.atan2(drift, closing) / D;
        bankCmd = clamp((want - trk) * 1.5, -25, 25);
      } else if (a.lat === 'NAV' && this.route) {
        bankCmd = this.route.bankFor(this, 25);
        a.hdg = Math.round(t.hdg) % 360;
      } else bankCmd = clamp(wrap(a.hdg - t.hdg) * 1.3, -25, 25);
      if (a.ver === 'GS') {
        const err = this.pos.y - UNDER.restH - RWY.elev - Math.max(0, along - RWY.tdzZ) * Math.tan(RWY.gsAngle * D);
        vsCmd = -this.vel.clone().setY(0).length() * Math.tan(RWY.gsAngle * D) - clamp(err * 0.18, -3, 3);
        if (t.agl < 15) a.ver = 'FLARE';
        if (this.route && !a.own && t.agl > 15) a.spd = Math.round(this.managedSpeed(this.route.guide.spd));
      } else if (a.ver === 'PATH' && this.route) {
        // planned altitude; climbs are limited by the speed they cost
        const g = this.route.guide,
          up = clamp(2300 + (t.ias - a.spd) * 55, 500, 3800);
        vsCmd = clamp(g.vs + (g.altFt - t.altFt) * 5, -2600, up) / 196.85;
        a.alt = Math.round(g.altFt / 100) * 100;
        if (!a.own) a.spd = Math.round(this.managedSpeed(g.spd));
      } else if (a.ver === 'FLARE') vsCmd = -Math.max(0.55, t.agl * 0.16);
      else {
        const err = (a.alt - t.altFt) / FT;
        if (a.ver === 'VS' && Math.abs(err) < Math.max(40, Math.abs(this.vel.y) * 9)) a.ver = 'ALT';
        vsCmd = a.ver === 'ALT' ? clamp(err * 0.11, -9, 9) : a.vs / 196.85;
      }
      if (a.ver === 'FLARE' && t.agl < 5) bankCmd = clamp(-drift * 1.5, -3, 3);
    }

    // ---- pitch: load factor demand, compensated for bank up to 33 degrees ----
    const cosB = Math.cos(clamp(Math.abs(bank), 0, 33 * D)),
      clean = this.conf < 0.5,
      nMax = clean ? 2.5 : 2,
      nMin = clean ? -1 : 0,
      hold = Math.cos(pitch) / cosB;
    let nCmd = hold + (stickP > 0 ? stickP * (nMax - 1) : stickP * (1 - nMin));
    if (vsCmd !== null) nCmd = hold + clamp((vsCmd - this.vel.y) * 0.075, -0.3, 0.35);
    // high speed protection pulls gently, attitude limits fade the demand out
    const over = Math.max((t.ias - A320.vmo - 6) / 25, (this.mach - A320.mmo - 0.01) / 0.03);
    if (over > 0) nCmd = Math.max(nCmd, hold + clamp(over, 0, 1) * 0.35);
    nCmd = clamp(nCmd, nMin, nMax);
    const held = this.onGround || t.agl < 12 || vsCmd !== null;
    this.nInt = held ? 0 : clamp(this.nInt + (nCmd - nz) * h, -0.8, 0.8);
    let qCmd = ((nCmd - T.bodyUp.y) * G) / Math.max(V, 45) + (nCmd - nz) * 0.1 + this.nInt * 0.045;
    const pMax = (this.conf > 3.5 ? 25 : 30) * D;
    qCmd = clamp(qCmd, (-15 * D - pitch) * 1.2, (pMax - pitch) * 1.2);
    // angle of attack: stick free holds alpha prot, full back stick reaches alpha max
    const path = ((nz - T.bodyUp.y) * G) / Math.max(V, 45),
      aLim = lerp(this.alphaMax - 2.5 * D, this.alphaMax, stickP);
    qCmd = Math.min(qCmd, path + (aLim - alpha) * 1.6);

    // ---- roll: rate demand, 33 degrees held stick-free, 67 at full deflection ----
    let pCmd = stickR * 15 * D;
    const b = bank / D;
    const free = bankCmd === null && Math.abs(stickR) < 0.03 && !this.onGround;
    if (!free || Math.abs(b) > 33) this.heldBank = null;
    // capture once the roll has stopped, then hold it through gusts
    else if (this.heldBank === null && Math.abs(this.om.z) < 0.012) this.heldBank = Math.abs(b) < 1 ? 0 : b;
    if (free && this.heldBank !== null) pCmd = clamp((this.heldBank - b) * 0.6, -4, 4) * D;
    else if (bankCmd !== null) pCmd = clamp((bankCmd - b) * 0.09, -5 * D * 6, 5 * D * 6) * 0.35;
    else {
      if (Math.abs(stickR) < 0.03 && Math.abs(b) > 33) pCmd = -Math.sign(b) * Math.min(7, (Math.abs(b) - 33) * 0.8) * D;
      pCmd = clamp(pCmd, (-67 - b) * D * 0.7, (67 - b) * D * 0.7);
    }
    pCmd = clamp(pCmd, -15 * D, 15 * D);
    return { qCmd, pCmd };
  }

  /** Plan speed, kept inside what the present flaps allow. On the glide path it comes down to the landing speed. */
  managedSpeed(plan: number) {
    const top = CONF[clamp(this.ctl.flaps, 0, 4)].vfe - 6;
    return clamp(plan, Math.min(top, Math.max(128, this.vls + 3)), top);
  }

  private power2(h: number) {
    const c = this.ctl,
      a = this.ap,
      t = this.tel,
      s = this.sys;
    // alpha floor: too slow, full thrust whatever the levers say
    if (!this.onGround && t.agl > 30 && this.aero.alpha > this.alphaMax - 1.2 * D) this.floor = true;
    if (this.onGround || (this.floor && this.aero.alpha < this.alphaMax - 5 * D)) this.floor = false;
    if (!this.onGround && t.agl > 30 && this.aero.alpha > this.alphaMax - 3.2 * D) this.slow = true;
    else if (this.onGround || this.aero.alpha < this.alphaMax - 5 * D) this.slow = false;
    let want = leverThrust(clamp(c.thr, 0, 1));
    // the levers have the last word: pulled to idle they switch autothrust off, beyond CL they set the thrust directly
    // and autothrust waits until they are back in CL
    if (a.athr && !this.onGround && this.lever >= 0.03 && c.thr < 0.03 && t.agl > 15) a.athr = false;
    this.lever = c.thr;
    if (a.athr && !this.onGround && c.thr < A320.clb + 0.03) {
      // autothrust works between idle and climb thrust
      const err = a.spd - t.ias,
        acc = -this.accel;
      this.gInt = clamp(this.gInt + err * h * 0.006, -0.3, 0.9);
      want = clamp(err * 0.035 + this.gInt + acc * 0.09, 0, leverThrust(A320.clb));
      if (a.ver === 'FLARE' && a.on && t.agl < 9) want = this.gInt = 0;
    } else this.gInt = this.cmd;
    if (this.floor) want = 1;
    if (c.rev > 0) want = 0;
    this.cmd += clamp(want - this.cmd, -0.5 * h, 0.5 * h);
    this.revPos += clamp((this.onGround ? c.rev : 0) - this.revPos, -0.8 * h, 0.6 * h);
    s.step(h, this.pos.y, this.onGround, this.fuel, t.ias ?? 0);
    const full = maxThrust(this.pos.y, this.mach);
    let flow = 0;
    const out = s.eng.map((e) => {
      if (!e.run) return 0;
      const goal = this.revPos > 0.1 ? 20 + 50 * this.revPos : this.n1For(this.cmd);
      // slow to accelerate from idle, about 7 s to take-off power
      e.n1 += clamp((goal - e.n1) * 1.4, -11, 3 + 0.26 * e.n1) * h;
      e.n2 = 60 + (e.n1 - 20) * 0.47;
      const p = Math.pow(clamp((e.n1 - 20) / 78, 0, 1), 1 / 0.62);
      e.egt += (430 + 420 * p - e.egt) * h * 0.5;
      // idle gives little net thrust once moving: the air has to be swallowed first
      const idle = 0.045 * Math.max(0.2, 1 - 1.9 * this.mach),
        F = full * (idle + (1 - idle) * p);
      flow += 0.09 + (F / 1e3) * 0.0098; // kg/s
      return this.revPos > 0.1 ? -F * 0.55 : F;
    });
    this.fuelFlow = flow;
    this.fuel = Math.max(0, this.fuel - flow * h);
    this.running = s.eng.some((e) => e.run);
    return out;
  }
  private accel = 0;

  protected override sub(h: number) {
    const c = this.ctl,
      { q, om } = this,
      m = this.mass(),
      e = this.eff,
      s = this.sys;
    this.t += h;
    if (this.onGround) c.gearDown = true;
    c.park = !!s.sw.park;
    this.gearPos += clamp((c.gearDown ? 1 : 0) - this.gearPos, -h / 9, h / 9);
    this.conf += clamp(clamp(c.flaps, 0, 4) - this.conf, -h / 4.5, h / 4.5);
    const rud = this.rudder();
    const { rho, a } = isa(this.pos.y),
      hgt = this.pos.y - this.heightAt(this.pos.x, this.pos.z);
    if (this.turbulence > 0) {
      const k = Math.sqrt(2 * h * 0.5),
        s2 = this.turbulence * 0.55 * clamp((hgt - 5) / 150, 0.1, 1) * clamp(1.6 - this.pos.y / 6000, 0.15, 1),
        g = this.gust,
        rn = () => (Math.random() + Math.random() + Math.random() - 1.5) * 2;
      g.x += -g.x * 0.5 * h + s2 * k * rn();
      g.y += -g.y * 0.8 * h + s2 * 0.7 * k * rn();
      g.z += -g.z * 0.5 * h + s2 * k * rn();
    }
    T.qi.copy(q).invert();
    T.vAir.copy(this.vel).sub(this.wind).sub(this.gust);
    T.vb.copy(T.vAir).applyQuaternion(T.qi);
    const V = Math.max(T.vb.length(), 0.5),
      mach = (this.mach = V / a),
      fly = smooth(18, 45, V),
      alpha = Math.atan2(-T.vb.y, -T.vb.z) * smooth(5, 18, V),
      beta = Math.asin(clamp(T.vb.x / V, -1, 1)) * smooth(5, 18, V),
      qS = 0.5 * rho * V * V * A320.S;
    const thrust = this.power2(h),
      total = thrust[0] + thrust[1];

    // ---- aerodynamics ----
    const i = Math.min(3, Math.floor(this.conf)),
      f = this.conf - i,
      cl = lerp(CONF[i].cl, CONF[i + 1].cl, f),
      cdf = lerp(CONF[i].cd, CONF[i + 1].cd, f);
    this.alphaMax = lerp(CONF[i].a, CONF[i + 1].a, f) * D * (1 - 0.45 * smooth(0.5, 0.82, mach));
    this.vls = 1.23 * Math.sqrt((2 * m * G) / (1.225 * A320.S * (0.2 + cl + 5.6 * this.alphaMax))) * KT;
    // speed brake in flight, all spoilers after touchdown or a rejected take-off
    const dump = this.onGround && c.thr < 0.03 && V > 28 && (s.sw.spoilArm || c.rev > 0),
      // the speed brake comes in by itself near the stall and with full flaps
      brake = this.conf > 3.5 || this.floor || alpha > this.alphaMax - 2 * D ? 0 : c.spoiler,
      spoilCmd = dump ? 1 : brake * 0.5;
    this.spoil += clamp(spoilCmd - this.spoil, -h * 1.2, h * 1.6);
    const comp = mach < 0.8 ? 1 / Math.sqrt(1 - 0.75 * mach * mach) : 1.39,
      stall = smooth(this.alphaMax + 1.5 * D, this.alphaMax + 7 * D, Math.abs(alpha)),
      ground = 1 + 0.1 * clamp(1 - hgt / A320.b, 0, 1),
      CL =
        ((0.2 + cl) * (1 - 0.35 * stall) + 5.3 * comp * alpha * (1 - 0.7 * stall)) *
        ground *
        (1 - (this.onGround ? 0.72 : 0.25) * this.spoil),
      K = 0.0385 * (1 - 0.35 * clamp(1 - hgt / A320.b, 0, 1)),
      CD =
        0.0195 +
        K * CL * CL +
        0.9 * Math.pow(Math.max(0, mach - 0.76), 2) * 12 +
        cdf +
        0.018 * this.gearPos +
        0.09 * this.spoil +
        0.4 * stall +
        0.5 * beta * beta;
    T.fwd.set(0, 0, -1).applyQuaternion(q);
    T.right.set(1, 0, 0).applyQuaternion(q);
    T.bodyUp.set(0, 1, 0).applyQuaternion(q);
    const nz = (qS * (CL * Math.cos(alpha) + CD * Math.sin(alpha))) / (m * G);

    // ---- flight control laws ----
    const p = -om.z,
      pq = om.x,
      r = -om.y,
      air = this.laws(h, V, alpha, nz);
    let { qCmd, pCmd } = air;
    const pitch = Math.asin(clamp(T.fwd.y, -1, 1));
    if (this.onGround) {
      // rotation: the stick moves the elevator directly; protect the tail
      qCmd = Math.min(clamp(c.elev, -1, 1) * 0.075 * smooth(45, 62, V), (9.5 * D - pitch) * 1.2);
      pCmd = 0;
    } else if (hgt < UNDER.restH + 2) qCmd = Math.min(qCmd, (9.5 * D - pitch) * 1.2);
    const yawCmd = (this.onGround ? 0 : rud * 6 * D - (T.right.y * G) / Math.max(V, 50)) + beta * 0.9 * fly;
    const Ixx = 0.0154 * m * A320.b * A320.b,
      Iyy = 0.0286 * m * A320.len * A320.len,
      Izz = 0.0386 * m * Math.pow((A320.b + A320.len) / 2, 2);
    const c2V = A320.c / (2 * V),
      b2V = A320.b / (2 * V);
    const Mair = qS * A320.c * (-22 * pq * c2V - 0.25 * stall),
      Lair = qS * A320.b * (-0.1 * beta - 0.45 * p * b2V),
      Nair = qS * A320.b * (0.13 * beta - 0.22 * r * b2V),
      // one engine out swings the nose; the rudder has to hold it
      Nasym = (thrust[0] - thrust[1]) * A320.arm;
    const power = s.controls,
      Mmax = qS * A320.c * 0.72 * power,
      Lmax = qS * A320.b * 0.038 * power,
      Nmax = qS * A320.b * 0.085 * power;
    const act = (now: number, want: number, max: number, rate: number) =>
      now + clamp(clamp(want / Math.max(max, 1), -1, 1) - now, -rate * h, rate * h);
    const mixIn = (want: number, max: number, stick: number) => lerp(stick * max, want, fly);
    e.pitch = act(e.pitch, mixIn(Iyy * (qCmd - pq) * 2.6 - Mair, Mmax, clamp(c.elev, -1, 1)), Mmax, 3);
    e.roll = act(e.roll, mixIn(Ixx * (pCmd - p) * 3 - Lair, Lmax, clamp(c.ail, -1, 1)), Lmax, 3.5);
    e.yaw = act(e.yaw, mixIn(this.onGround ? rud * Nmax : Izz * (yawCmd - r) * 1.8 - Nair - Nasym, Nmax, rud), Nmax, 2);
    const gp = this.onGround ? smooth(38, 60, V) : 1,
      M = Mair + e.pitch * Mmax * gp,
      L = Lair + e.roll * Lmax * fly,
      N = Nair + Nasym + e.yaw * Nmax * fly;

    // autobrake
    if (this.onGround && s.sw.autobrk && !c.park && V > 9) {
      const rto = s.sw.autobrk === 3;
      if (this.spoil > 0.5 && c.thr < 0.03) {
        const goal = rto ? 5 : s.sw.autobrk === 2 ? 3 : 1.8;
        const b = clamp((goal + this.accel) * 0.35 + 0.25, 0, 1);
        c.brakeL = Math.max(c.brakeL, b);
        c.brakeR = Math.max(c.brakeR, b);
      }
    }

    T.vh.copy(T.vAir).divideScalar(V);
    T.lift.crossVectors(T.right, T.vh);
    if (T.lift.lengthSq() < 0.01) T.lift.set(0, 1, 0);
    T.lift.normalize();
    T.F.set(0, 0, 0)
      .addScaledVector(T.lift, qS * CL)
      .addScaledVector(T.vh, -qS * CD)
      .addScaledVector(T.right, qS * -0.75 * beta)
      .addScaledVector(T.fwd, total);
    this.shake = this.onGround
      ? 0
      : clamp(stall + smooth(A320.mmo, A320.mmo + 0.05, mach) * 0.5 + 0.18 * this.spoil * smooth(90, 160, V), 0, 1);
    this.aero = { alpha, V, rho, stall };
    this.power = total;
    const v0 = this.vel.length();
    this.finish(h, m, M, N, L, Iyy, Izz, Ixx, rud);
    this.accel += ((this.vel.length() - v0) / h - this.accel) * Math.min(1, h * 2);
    if (this.onGround && this.ap.on) {
      this.ap.lat = 'ROLLOUT';
      if (V < 30) this.ap.on = this.ap.appr = false;
      c.thr = 0;
    }
    if (this.onGround) this.ap.athr = this.ap.athr && c.thr > 0.5;
  }

  override update() {
    const t = super.update(),
      e = this.sys?.eng;
    t.mach = this.mach ?? 0;
    t.gear = this.gearPos ?? 1;
    t.rpm = e ? Math.max(e[0].n1, e[1].n1) : 0;
    t.power = e ? clamp((t.rpm - 20) / 78, 0, 1) : 0;
    t.stall = t.stallWarn = !this.onGround && (this.aero?.stall ?? 0) > 0.3;
    const i = Math.min(3, Math.floor(this.conf ?? 0));
    t.flapDeg = lerp(CONF[i].flap, CONF[i + 1].flap, (this.conf ?? 0) - i);
    return t;
  }
}
