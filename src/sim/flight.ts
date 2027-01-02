// Flight dynamics: 6-DoF rigid body, table-driven Cessna 172S aerodynamics, torque-balanced engine and propeller,
// oleo/tyre ground contact and ILS geometry.
// World frame = three.js, runway-aligned (x right of the landing runway, y up = metres above sea level, -z ahead).
// Body frame = x right, y up, z aft (nose is -z).
import * as THREE from 'three';
import {
  C172 as A,
  CD_ALPHA,
  CD_FLAP,
  CL_ALPHA,
  CL_FLAP,
  CL_R,
  CM_FLAP,
  fromStation,
  GE_CD,
  GE_CL,
  PROP_CP,
  PROP_CT,
} from './c172';
import { frame, fromRunway, RWY, toRunway } from './places';
import { lookup, lookup2 } from './tables';

export const KT = 1.943844,
  FT = 3.28084,
  G = 9.80665;
export const FLAP_DEG = [0, 10, 20, 30];
export const WIND = new THREE.Vector3(0.6, 0, 2.4); // steady wind, m/s (light headwind on runway 07)

export { RWY };

/** Height of the CG above level ground at rest. */
export const REST_H = 1.3;

export interface Contact {
  p: THREE.Vector3;
  k: number;
  d: number;
  steer?: boolean;
  brake?: 'L' | 'R';
  skid?: boolean;
}
const GEAR: Contact[] = [
  { p: new THREE.Vector3(...fromStation(-6.8, 0, -19.5)), k: 26300, d: 5200, steer: true },
  { p: new THREE.Vector3(...fromStation(58.2, -50, -15.5)), k: 78800, d: 14000, brake: 'L' },
  { p: new THREE.Vector3(...fromStation(58.2, 50, -15.5)), k: 78800, d: 14000, brake: 'R' },
  { p: new THREE.Vector3(...fromStation(188, 0, 8)), k: 60000, d: 5000, skid: true },
];
const HARD: { p: THREE.Vector3; why: string }[] = [
  { p: new THREE.Vector3(0, -1.1, -1.95), why: 'Propeller strike' },
  { p: new THREE.Vector3(-5.45, 0.65, 0.05), why: 'Wing struck the ground' },
  { p: new THREE.Vector3(5.45, 0.65, 0.05), why: 'Wing struck the ground' },
  { p: new THREE.Vector3(0, -0.85, 0.3), why: 'Belly landing' },
];

/** What the shared ground-contact and landing code needs to know about an aircraft. */
export interface Undercarriage {
  gear: Contact[];
  hard: { p: THREE.Vector3; why: string }[];
  /** height of the CG above level ground at rest */
  restH: number;
  maxLoad: number;
  /** compression at which a leg gives way, m, and hardest survivable touchdown, m/s */
  maxStroke: number;
  maxSink: number;
  /** largest angle of the nose wheel, rad; 0.5 if left out */
  steer?: number;
  /** rolling resistance on tarmac, share of the weight; 0.02 if left out */
  roll?: number;
}
const C172_GEAR: Undercarriage = {
  gear: GEAR,
  hard: HARD,
  restH: REST_H,
  maxLoad: 60000,
  maxStroke: 0.4,
  maxSink: 5.5,
};

export interface Controls {
  ail: number;
  elev: number;
  rud: number;
  thr: number;
  mix: number;
  flaps: number;
  trim: number;
  brakeL: number;
  brakeR: number;
  park: boolean;
  gearDown: boolean;
  /** speed brake lever and reverse thrust, 0-1 (airliner) */
  spoiler: number;
  rev: number;
}
export interface FlightEvent {
  type: 'touchdown' | 'crash';
  vs?: number;
  reason?: string;
}
export type Telemetry = Record<
  | 'ias'
  | 'gs'
  | 'altFt'
  | 'vsFpm'
  | 'hdg'
  | 'pitch'
  | 'bank'
  | 'alpha'
  | 'g'
  | 'slip'
  | 'turnRate'
  | 'agl'
  | 'rpm'
  | 'fuel'
  | 'fuelFlow'
  | 'thr'
  | 'flapDeg'
  | 'trim'
  | 'loc'
  | 'gs_dev'
  | 'dme'
  | 'locDeg'
  | 'gsDeg'
  | 'oilT'
  | 'egt'
  | 'power'
  | 'mach'
  | 'ab'
  | 'gear',
  number
> & { stall: boolean; stallWarn: boolean; onGround: boolean; ilsValid: boolean; crashed: boolean };

type HeightFn = (x: number, z: number) => number;
type PavedFn = (x: number, z: number) => boolean;

export const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const v3 = () => new THREE.Vector3();
export const T = {
  qi: new THREE.Quaternion(),
  dq: new THREE.Quaternion(),
  vAir: v3(),
  vb: v3(),
  F: v3(),
  tq: v3(),
  r: v3(),
  pw: v3(),
  vc: v3(),
  f: v3(),
  l: v3(),
  right: v3(),
  fwd: v3(),
  bodyUp: v3(),
  lift: v3(),
  vh: v3(),
  w: v3(),
  ax: v3(),
  Iw: v3(),
  gy: v3(),
  tb: v3(),
  fg: v3(),
  spec: v3(),
  e: new THREE.Euler(),
};
const UP = new THREE.Vector3(0, 1, 0);

export function airDensity(altM: number) {
  return 1.225 * Math.pow(Math.max(0.3, 1 - 2.25577e-5 * altM), 4.25588);
}

export class Flight {
  pos = v3();
  vel = v3();
  q = new THREE.Quaternion();
  om = v3();
  ctl: Controls = {
    ail: 0,
    elev: 0,
    rud: 0,
    thr: 0,
    mix: 1,
    flaps: 0,
    trim: 0,
    brakeL: 0,
    brakeR: 0,
    park: true,
    gearDown: true,
    spoiler: 0,
    rev: 0,
  };
  tel = {} as Telemetry;
  events: FlightEvent[] = [];
  /** occupants + baggage, kg */
  payload = 180;
  /** 0 = smooth air, 1 = light turbulence */
  turbulence = 0;
  /** Holds the heading on the ground while the rudder is released (stands in for the pilot's feet on the pedals). */
  steeringAssist = true;
  protected heldHeading: number | null = null;
  wind = WIND.clone();
  crashed = false;
  crashReason = '';
  running = false;
  starting = 0;
  fuel = 150;
  rpm = 0;
  flapDeg = 0;
  onGround = true;
  shake = 0;
  protected t = 0;
  protected stalled = 0;
  protected alphaPrev = 0;
  protected alphaDot = 0;
  protected gust = v3();
  protected lastN = 1;
  protected slipAcc = 0;
  protected airborneFor = 0;
  protected fuelFlow = 0;
  protected power = 0;
  protected oilT = 75;
  protected aero = { alpha: 0, V: 0, rho: 1.225, stall: 0 };

  constructor(
    protected heightAt: HeightFn,
    readonly isPaved: PavedFn,
  ) {
    this.reset('runway');
  }

  /** Fixed data, as a method so it is available while the constructor runs in a subclass. */
  protected under(): Undercarriage {
    return C172_GEAR;
  }
  mass() {
    return A.emptyMass + this.payload + this.fuel * 0.72;
  }

  reset(mode: 'runway' | 'final') {
    const c = this.ctl;
    this.crashed = false;
    this.crashReason = '';
    this.heldHeading = null;
    this.t = 0;
    this.fuel = 150;
    this.om.set(0, 0, 0);
    this.q.identity();
    this.gust.set(0, 0, 0);
    this.shake = this.stalled = this.alphaDot = this.airborneFor = this.starting = 0;
    this.lastN = 1;
    c.ail = c.elev = c.rud = c.brakeL = c.brakeR = 0;
    c.mix = 1;
    this.running = true;
    c.gearDown = true;
    if (mode === 'final') {
      const spd = 35,
        gam = THREE.MathUtils.degToRad(-RWY.gsAngle),
        d = 7000;
      this.pos.set(2, RWY.elev + d * Math.tan(-gam), RWY.tdzZ + d);
      this.vel.set(0, Math.sin(gam) * spd, -Math.cos(gam) * spd).add(this.wind);
      this.onGround = false;
      this.airborneFor = 10;
      c.flaps = 1;
      this.flapDeg = 10;
      c.park = false;
      this.trimFor(spd, gam);
    } else {
      this.pos.set(0, RWY.elev + REST_H, RWY.startZ);
      this.vel.set(0, 0, 0);
      this.onGround = true;
      this.q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.05);
      this.flapDeg = 0;
      c.thr = 0;
      c.flaps = 0;
      c.park = true;
      c.trim = 0;
      this.rpm = 700;
    }
    this.placeOnRunway();
    this.update();
  }

  /** Angle of the nose wheel with full pedal: large for parking, small when fast. */
  steerAngle(v: number) {
    const big = this.under().steer;
    return big ? big / (1 + Math.pow(v / 9, 1.6)) : 0.5 / (1 + v / 14);
  }
  /** Stand still at a place, nose towards `hdg` (clockwise from -z, rad). */
  placeAt(x: number, z: number, hdg: number) {
    this.hold(x, z, hdg, 0);
    this.heldHeading = null;
    this.onGround = true;
    this.airborneFor = 0;
  }
  /** Moved by a tug: position and heading are given, `back` is the speed tail first, m/s. */
  hold(x: number, z: number, hdg: number, back: number) {
    const e = T.e.setFromQuaternion(this.q, 'YXZ');
    this.q.setFromEuler(T.e.set(back || this.onGround ? clamp(e.x, -0.06, 0.06) : 0.0, -hdg, 0, 'YXZ'));
    this.pos.x = x;
    this.pos.z = z;
    const ground = this.heightAt(x, z) + this.under().restH;
    this.pos.y = Math.abs(this.pos.y - ground) > 0.4 ? ground : this.pos.y;
    this.vel.set(-Math.sin(hdg) * back, clamp(this.vel.y, -0.3, 0.3), Math.cos(hdg) * back);
    this.om.multiplyScalar(0.5);
    this.heldHeading = null;
  }

  /** reset() works in the frame of the runway in use; this moves the result to where that runway really is. */
  protected placeOnRunway() {
    if (!RWY.rot && !RWY.x && !RWY.z) return;
    const turn = T.dq.setFromAxisAngle(UP, -RWY.rot);
    [this.pos.x, this.pos.z] = fromRunway(RWY, this.pos.x, this.pos.z);
    this.vel.sub(this.wind).applyQuaternion(turn);
    this.wind.copy(WIND).applyQuaternion(turn); // always a light headwind
    // parked is parked: the wind that blew before must not turn into speed over the ground
    if (this.onGround) this.vel.set(0, 0, 0);
    else this.vel.add(this.wind);
    this.q.premultiply(turn);
  }

  /** Solve attitude, trim and throttle for steady flight at airspeed V on flight-path angle gam. */
  protected trimFor(V: number, gam: number) {
    const rho = airDensity(this.pos.y),
      qS = 0.5 * rho * V * V * A.S,
      W = this.mass() * G;
    let al = 0.05,
      de = 0;
    for (let i = 0; i < 40; i++) {
      const CL = (W * Math.cos(gam)) / qS;
      const have = lookup2(CL_ALPHA, al, 0) + lookup(CL_FLAP, this.flapDeg) + A.CLde * de;
      al += (CL - have) / 5.5;
      de = -(A.Cm0 + A.Cma * al + A.Cmcl * CL + lookup(CM_FLAP, this.flapDeg)) / (A.Cmde * 1.12);
    }
    const CD = A.CD0 + lookup(CD_FLAP, this.flapDeg) + lookup2(CD_ALPHA, al, this.flapDeg) + A.CDde * Math.abs(de);
    const need = qS * CD + W * Math.sin(gam);
    let lo = 0,
      hi = 1;
    for (let i = 0; i < 24; i++) {
      this.ctl.thr = (lo + hi) / 2;
      this.rpm = 1500;
      for (let k = 0; k < 400; k++) this.engine(0.02, V, rho);
      if (this.propThrust(V, rho) < need) lo = this.ctl.thr;
      else hi = this.ctl.thr;
    }
    this.ctl.trim = clamp(de < 0 ? -de / A.elevUp : -de / A.elevDn, -1, 1);
    this.q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), al + gam);
    this.alphaPrev = al;
    this.fuel = 150;
  }

  start() {
    if (this.running || this.fuel <= 0 || this.crashed) return;
    this.ctl.mix = Math.max(this.ctl.mix, 0.9);
    this.starting = 2.2;
  }

  step(dt: number) {
    if (this.crashed || !(dt > 0)) return;
    const n = Math.max(1, Math.ceil(dt * 160)),
      h = dt / n;
    for (let i = 0; i < n && !this.crashed; i++) this.sub(h);
    this.update();
  }

  protected propThrust(V: number, rho: number) {
    const n = Math.max(this.rpm, 1) / 60,
      J = V / (n * A.propD);
    return lookup(PROP_CT, J) * rho * n * n * Math.pow(A.propD, 4);
  }

  /** Piston engine driving a fixed-pitch propeller: shaft speed follows from the torque balance. */
  protected engine(h: number, V: number, rho: number) {
    const c = this.ctl;
    // in flight the airstream keeps the propeller turning: fuel alone brings the engine back
    if (!this.running && this.fuel > 0 && c.mix > 0.2 && V > 15 && this.rpm > 400) {
      this.running = true;
      this.starting = 0;
    }
    if (this.starting > 0) {
      this.starting -= h;
      this.rpm += (240 - this.rpm) * Math.min(1, h * 4);
      if (this.starting <= 0 && c.mix > 0.15) {
        this.running = true;
        this.rpm = 500;
      }
      return;
    }
    if (this.running && (this.fuel <= 0 || c.mix < 0.12)) this.running = false;
    const sigma = rho / 1.225,
      n = Math.max(this.rpm, 60) / 60,
      w = n * 2 * Math.PI;
    let P: number;
    if (this.running) {
      const thr = clamp(c.thr, 0, 1);
      const map = 0.13 + 0.87 * Math.pow(thr, 0.8); // manifold pressure fraction
      // mixture: 1 = full rich at sea level; best power near 0.85 of the density ratio
      const lambda = c.mix / sigma;
      const mixF = clamp(
        1 - 0.35 * Math.pow(Math.max(0, lambda - 1.05), 1.2) - 4 * Math.pow(Math.max(0, 0.62 - lambda), 1.3),
        0,
        1,
      );
      const r = this.rpm / A.maxRpm;
      const friction = 0.055 * r; // pumping / friction losses
      const altF = 1.132 * sigma - 0.132; // Gagg-Farrar
      P = A.maxPower * ((map * altF * mixF + 0.055) * Math.min(r, 1.04) - friction);
      if (this.rpm < 620) P += (620 - this.rpm) * 25; // idle governor (carb idle circuit)
      this.fuelFlow = (0.9 + 38 * Math.max(0, P / A.maxPower)) * (0.75 + 0.25 * c.mix); // L/h
      this.fuel = Math.max(0, this.fuel - (this.fuelFlow / 3600) * h);
    } else {
      P = -A.maxPower * 0.05 * (this.rpm / A.maxRpm);
      this.fuelFlow = 0;
    }
    this.power = P;
    const J = V / (n * A.propD);
    const Pp = lookup(PROP_CP, J) * A.cpScale * rho * n * n * n * Math.pow(A.propD, 5);
    this.rpm += (((P - Pp) / w / A.propI) * h * 60) / (2 * Math.PI);
    this.rpm = clamp(this.rpm, 0, 2950);
  }

  /** Rudder / nose-wheel demand including the ground steering assist. */
  protected rudder() {
    const rud = clamp(this.ctl.rud, -1, 1);
    if (!this.steeringAssist || !this.onGround || Math.abs(rud) > 0.04 || this.vel.length() < 1.5) {
      this.heldHeading = null;
      return rud;
    }
    const f = T.fwd.set(0, 0, -1).applyQuaternion(this.q),
      hdg = Math.atan2(f.x, -f.z);
    this.heldHeading ??= hdg;
    const e = Math.atan2(Math.sin(this.heldHeading - hdg), Math.cos(this.heldHeading - hdg));
    return clamp(e * 9 + this.om.y * 1.6, -0.7, 0.7);
  }

  protected sub(h: number) {
    const c = this.ctl,
      q = this.q,
      om = this.om,
      m = this.mass();
    this.t += h;
    const rud = this.rudder();
    this.flapDeg += clamp(FLAP_DEG[c.flaps] - this.flapDeg, -7 * h, 7 * h);
    const f = this.flapDeg;
    const rho = airDensity(this.pos.y);
    const hgt = this.pos.y - this.heightAt(this.pos.x, this.pos.z);

    // turbulence: band-limited random gusts, weaker close to the ground
    if (this.turbulence > 0) {
      const s = this.turbulence * 0.75 * clamp((hgt - 5) / 120, 0.1, 1),
        k = Math.sqrt(2 * h * 0.7);
      const g = this.gust,
        rn = () => (Math.random() + Math.random() + Math.random() - 1.5) * 2;
      g.x += -g.x * 0.7 * h + s * k * rn();
      g.y += -g.y * 1.1 * h + s * 0.7 * k * rn();
      g.z += -g.z * 0.7 * h + s * k * rn();
    }

    T.qi.copy(q).invert();
    T.vAir.copy(this.vel).sub(this.wind).sub(this.gust);
    T.vb.copy(T.vAir).applyQuaternion(T.qi);
    const V = Math.max(T.vb.length(), 0.5);
    const alpha = Math.atan2(-T.vb.y, Math.max(1e-3, -T.vb.z)),
      beta = Math.asin(clamp(T.vb.x / V, -1, 1));
    const p = -om.z,
      pq = om.x,
      r = -om.y;
    const moving = clamp((V - 4) / 8, 0, 1); // aerodynamic angles are meaningless at taxi speed
    this.alphaDot += (clamp((alpha - this.alphaPrev) / h, -3, 3) * moving - this.alphaDot) * Math.min(1, h * 25);
    this.alphaPrev = alpha;

    const Vax = Math.max(0, -T.vb.z);
    this.engine(h, Vax, rho);
    const thrust = this.propThrust(Vax, rho);
    // propwash over the tail (momentum theory)
    const disc = (Math.PI * A.propD * A.propD) / 4;
    const vi = thrust > 0 ? 0.5 * (-Vax + Math.sqrt(Vax * Vax + (2 * thrust) / (rho * disc))) : 0;
    const qb = 0.5 * rho * V * V,
      qTail = 0.5 * rho * Math.pow(V + 1.2 * vi, 2);

    // surfaces
    const e = clamp(c.elev + c.trim, -1, 1);
    const de = e > 0 ? -e * A.elevUp : -e * A.elevDn,
      da = clamp(c.ail, -1, 1) * A.ail,
      dr = rud * A.rud;

    // stall hysteresis: once fully stalled, lift stays low until alpha is reduced
    if (alpha > 0.34) this.stalled = Math.min(1, this.stalled + h * 5);
    else if (alpha < 0.12) this.stalled = Math.max(0, this.stalled - h * 5);
    const post = clamp((alpha - 0.27) / 0.08, 0, 1) * moving;
    const hb = clamp((hgt + 0.58) / A.b, 0, 1.1);
    const c2V = A.c / (2 * V),
      b2V = A.b / (2 * V);
    const CLw = (lookup2(CL_ALPHA, alpha, this.stalled) + lookup(CL_FLAP, f) * (1 - 0.5 * post)) * lookup(GE_CL, hb);
    const CL = CLw + A.CLde * de + (A.CLq * pq + A.CLad * this.alphaDot) * c2V;
    const CD =
      A.CD0 +
      (lookup(CD_FLAP, f) + lookup2(CD_ALPHA, Math.abs(alpha), f)) * lookup(GE_CD, hb) +
      A.CDde * Math.abs(de) +
      A.CDb * Math.abs(beta);
    const CY = A.CYb * beta + A.CYdr * dr + (-0.11 * p + 0.24 * r) * b2V;

    const qS = qb * A.S;
    T.right.set(1, 0, 0).applyQuaternion(q);
    T.fwd.set(0, 0, -1).applyQuaternion(q);
    T.vh.copy(T.vAir).divideScalar(V);
    T.lift.crossVectors(T.right, T.vh);
    if (T.lift.lengthSq() < 0.01) T.lift.set(0, 1, 0);
    T.lift.normalize();
    T.F.set(0, 0, 0)
      .addScaledVector(T.lift, qS * CL)
      .addScaledVector(T.vh, -qS * CD)
      .addScaledVector(T.right, qS * CY)
      .addScaledVector(T.fwd, thrust);

    const buffet = post * (Math.sin(this.t * 41) * 0.6 + Math.sin(this.t * 27.3)) * 0.015;
    const am = clamp(alpha, -0.6, 0.6);
    const Cm =
      A.Cm0 + A.Cma * am + A.Cmcl * CL + (A.Cmq * pq + A.Cmad * this.alphaDot) * c2V + lookup(CM_FLAP, f) + buffet;
    // roll damping collapses past the stall, so a stalled wing can drop
    const Cl =
      A.Clb * beta +
      A.Clp * (1 - 0.95 * post) * p * b2V +
      lookup2(CL_R, alpha, f) * r * b2V +
      A.Clda * (1 - 0.5 * post) * da +
      A.Cldr * dr +
      buffet;
    const Cn = A.Cnb * beta + (A.Cnp * p + A.Cnr * r) * b2V + A.Cnda * da;
    const M = qS * A.c * Cm + qTail * A.S * A.c * A.Cmde * de;
    // engine torque and P-factor. Only part of the real left-turning tendency is kept: with a thumbstick for
    // rudder pedals the full value is tiring to hold.
    const w = Math.max(this.rpm, 300) * 0.10472;
    const left = 0.35,
      leftV = clamp(1.6 - V / 22, 0, 1);
    const L = qS * A.b * Cl - left * (Math.max(0, this.power) / w) * leftV;
    const N =
      qS * A.b * Cn +
      qTail * A.S * A.b * A.Cndr * dr -
      0.2 * left * thrust * (0.02 + 0.25 * clamp(alpha, 0, 0.3) * moving) * leftV;
    this.shake = Math.max(post, this.stalled) * Math.min(1, V / 25) * (this.onGround ? 0 : 1);
    this.aero = { alpha, V, rho, stall: Math.max(post, this.stalled) };
    this.finish(h, m, M, N, L, A.Iyy, A.Izz, A.Ixx, rud);
    this.oilT += ((this.running ? 70 + 25 * Math.max(0, this.power / A.maxPower) : 20) - this.oilT) * h * 0.02;
  }

  /** Shared second half of a step: gravity, wheels, crash points and integration. T.F holds the aerodynamic force. */
  protected finish(
    h: number,
    m: number,
    M: number,
    N: number,
    L: number,
    Iyy: number,
    Izz: number,
    Ixx: number,
    rud: number,
  ) {
    const { q, om, ctl: c } = this,
      U = this.under();
    T.spec.copy(T.F);
    T.F.y -= m * G;
    T.tq.set(0, 0, 0);

    // ground contact
    let contact = false;
    for (const g of c.gearDown ? U.gear : []) {
      T.r.copy(g.p).applyQuaternion(q);
      T.pw.copy(T.r).add(this.pos);
      const comp = this.heightAt(T.pw.x, T.pw.z) - T.pw.y;
      if (comp <= 0) continue;
      contact = true;
      T.w.copy(om).applyQuaternion(q);
      T.vc.crossVectors(T.w, T.r).add(this.vel);
      if (comp > U.maxStroke) return this.crash('Landing gear collapsed');
      const Nf = clamp(g.k * comp - g.d * T.vc.y * Math.min(1, comp / 0.02), 0, U.maxLoad);
      T.f.set(0, 0, -1).applyQuaternion(q);
      T.f.y = 0;
      if (T.f.lengthSq() < 1e-4) T.f.set(0, 0, -1);
      T.f.normalize();
      if (g.steer) T.f.applyAxisAngle(UP, -rud * this.steerAngle(T.vc.length()));
      T.l.crossVectors(T.f, UP);
      const vlong = T.vc.dot(T.f),
        vlat = T.vc.dot(T.l),
        paved = this.isPaved(T.pw.x, T.pw.z);
      const brake = g.brake ? (c.park ? 1 : g.brake === 'L' ? c.brakeL : c.brakeR) : 0;
      const mu = (paved ? (U.roll ?? 0.02) : 0.06) + brake * 0.5 + (g.skid ? 0.3 : 0);
      let Fx = -Nf * mu * clamp(vlong / 0.3, -1, 1),
        Fy = -Nf * (paved ? 0.8 : 0.55) * clamp(vlat / (0.4 + 0.05 * Math.abs(vlong)), -1, 1);
      const tot = Math.hypot(Fx, Fy),
        max = Nf * 0.85; // friction circle
      if (tot > max) {
        Fx *= max / tot;
        Fy *= max / tot;
      }
      T.fg.set(0, Nf, 0).addScaledVector(T.f, Fx).addScaledVector(T.l, Fy);
      T.F.add(T.fg);
      T.spec.add(T.fg);
      T.tq.add(T.w.crossVectors(T.r, T.fg));
    }
    if (contact) {
      if (this.airborneFor > 0.7) {
        const vs = this.vel.y;
        this.events.push({ type: 'touchdown', vs });
        if (vs < -U.maxSink) return this.crash(`Hard landing (${Math.round(-vs * 196.85)} fpm)`);
      }
      this.airborneFor = 0;
    } else this.airborneFor += h;
    this.onGround = contact;
    for (const s of U.hard) {
      T.pw.copy(s.p).applyQuaternion(q).add(this.pos);
      if (T.pw.y < this.heightAt(T.pw.x, T.pw.z) - 0.02) return this.crash(s.why);
    }

    // integrate
    this.vel.addScaledVector(T.F, h / m);
    this.pos.addScaledVector(this.vel, h);
    T.tq.applyQuaternion(T.qi);
    T.tb.set(M, -N, -L).add(T.tq);
    T.Iw.set(Iyy * om.x, Izz * om.y, Ixx * om.z);
    T.gy.crossVectors(om, T.Iw);
    om.x += ((T.tb.x - T.gy.x) / Iyy) * h;
    om.y += ((T.tb.y - T.gy.y) / Izz) * h;
    om.z += ((T.tb.z - T.gy.z) / Ixx) * h;
    const wl = om.length();
    if (wl > 1e-6) q.multiply(T.dq.setFromAxisAngle(T.ax.copy(om).divideScalar(wl), wl * h)).normalize();
    const k = Math.min(1, h * 12);
    this.lastN += (T.spec.dot(T.bodyUp.set(0, 1, 0).applyQuaternion(q)) / (m * G) - this.lastN) * k;
    this.slipAcc += (T.spec.dot(T.right) / (m * G) - this.slipAcc) * k;
  }

  /** Centre of gravity above the ground when standing. */
  get restHeight() {
    return this.under().restH;
  }
  /** It has hit something that is not the ground. */
  collide(reason: string) {
    if (!this.crashed) this.crash(reason);
  }
  protected crash(reason: string) {
    this.crashed = true;
    this.crashReason = reason;
    this.events.push({ type: 'crash', reason });
    this.vel.set(0, 0, 0);
    this.om.set(0, 0, 0);
  }

  update() {
    const { restH } = this.under(),
      t = this.tel,
      q = this.q,
      a = this.aero,
      deg = THREE.MathUtils.radToDeg;
    const e = T.e.setFromQuaternion(q, 'YXZ');
    t.hdg = (((deg(-e.y) + frame.hdgMag) % 360) + 360) % 360;
    t.ias =
      T.vAir.copy(this.vel).sub(this.wind).sub(this.gust).length() * Math.sqrt(airDensity(this.pos.y) / 1.225) * KT;
    t.gs = Math.hypot(this.vel.x, this.vel.z) * KT;
    t.altFt = (this.pos.y - restH) * FT;
    t.vsFpm = this.vel.y * FT * 60;
    t.pitch = deg(e.x);
    t.bank = deg(-e.z);
    t.alpha = deg(a.alpha);
    t.g = this.lastN;
    t.slip = this.slipAcc;
    t.turnRate = deg(-T.w.copy(this.om).applyQuaternion(q).y);
    t.agl = this.pos.y - restH - this.heightAt(this.pos.x, this.pos.z);
    t.rpm = this.rpm;
    t.fuel = this.fuel;
    t.fuelFlow = this.fuelFlow;
    t.power = Math.max(0, this.power / A.maxPower);
    t.oilT = this.oilT;
    t.egt = this.running ? 500 + 250 * t.power + 180 * (1 - this.ctl.mix) : 20;
    t.thr = this.ctl.thr;
    t.flapDeg = this.flapDeg;
    t.trim = this.ctl.trim;
    t.onGround = this.onGround;
    t.stall = a.stall > 0.4 && !this.onGround;
    t.stallWarn = a.alpha > 0.21 && a.V > 12 && !this.onGround;
    t.crashed = this.crashed;
    t.mach = a.V / 340;
    t.ab = 0;
    t.gear = 1;
    // ILS: localizer antenna past the far end, glideslope at the touchdown zone
    const [across, along] = toRunway(RWY, this.pos.x, this.pos.z),
      dz = along - RWY.locZ,
      dg = along - RWY.tdzZ;
    t.locDeg = deg(Math.atan2(across, Math.max(1, dz)));
    t.gsDeg = deg(Math.atan2(this.pos.y - restH - RWY.elev, Math.max(1, dg)));
    t.ilsValid = dg > 30 && dz < 37000 && Math.abs(t.locDeg) < 25 && t.gsDeg > 0 && t.gsDeg < 12;
    t.loc = clamp(-t.locDeg / 2.5, -1.2, 1.2);
    t.gs_dev = clamp(-(t.gsDeg - RWY.gsAngle) / 0.7, -1.2, 1.2);
    t.dme = Math.hypot(across, this.pos.y - RWY.elev, along - RWY.thrZ) / 1852;
    return t;
  }
}
