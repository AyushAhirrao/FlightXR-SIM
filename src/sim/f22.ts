// F-22A flight model. The real aerodynamic data is not public, so this is built from published dimensions, weights and
// thrust class plus textbook methods: leading-edge-suction lift (Polhamus), a parabolic polar with transonic drag rise,
// and flat-plate flow past the stall. The fly-by-wire laws turn stick position into rates, and are limited by what the
// tail surfaces and the +-20 degree pitch-vectoring nozzles can really deliver at that speed.
import * as THREE from 'three';
import type { Undercarriage } from './flight';
import { clamp, Flight, G, KT, RWY, T } from './flight';

const D = Math.PI / 180;
export const F22 = {
  S: 78.04, // 840 sq ft
  b: 13.56,
  c: 6.73,
  empty: 19700,
  fuelMax: 8200,
  milThrust: 116e3, // per engine, N
  abThrust: 156e3, // 35,000 lb class
  nozzle: 20 * D,
  nozzleArm: 6.0,
  gPos: 9,
  gNeg: -3,
  aMax: 62 * D,
  /** throttle lever position where the afterburner starts */
  gate: 0.8,
};
/** Station (metres aft of the nose) of the centre of gravity: about 28 % of the mean chord. */
export const F22_CG = 10.7;

const v = (x: number, y: number, st: number) => new THREE.Vector3(x, y, st - F22_CG);
const UNDER: Undercarriage = {
  gear: [
    { p: v(0, -2.06, 5.55), k: 3.4e5, d: 5.5e4, steer: true },
    { p: v(-1.62, -2.1, 11.6), k: 1.1e6, d: 1.35e5, brake: 'L' },
    { p: v(1.62, -2.1, 11.6), k: 1.1e6, d: 1.35e5, brake: 'R' },
  ],
  hard: [
    { p: v(0, -0.3, 0.6), why: 'Nose struck the ground' },
    { p: v(0, -0.95, 8), why: 'Belly landing' },
    { p: v(-6.7, -0.3, 13.6), why: 'Wing struck the ground' },
    { p: v(6.7, -0.3, 13.6), why: 'Wing struck the ground' },
    { p: v(-0.8, -0.5, 16.8), why: 'Tail strike' },
    { p: v(0.8, -0.5, 16.8), why: 'Tail strike' },
  ],
  restH: 2.0,
  maxLoad: 1.2e6,
  maxStroke: 0.48,
  maxSink: 6.5,
  steer: 0.9,
};

/** Standard atmosphere to 25 km. */
export function isa(h: number) {
  const t = h < 11000 ? 288.15 - 0.0065 * h : 216.65;
  const rho =
    h < 11000 ? 1.225 * Math.pow(t / 288.15, 4.25588) : 0.36391 * Math.exp((-G * (h - 11000)) / (287.053 * 216.65));
  return { rho, a: Math.sqrt(1.4 * 287.053 * t) };
}

const mix = (a: number, b: number, k: number) => a + (b - a) * clamp(k, 0, 1);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Lift and drag coefficients of the clean aircraft. */
export function polar(alpha: number, mach: number) {
  const s = Math.sin(alpha),
    c = Math.cos(alpha),
    as = Math.abs(s);
  const comp = mach < 1 ? 1 + 0.28 * mach * mach * mach : 1.28 / (1 + 0.75 * (mach - 1));
  const attached = 2.95 * comp * s * c * c + 1.75 * s * as * c; // potential + vortex lift
  const plate = 1.75 * s; // normal force once the flow has separated
  const sep = smooth(31 * D, 48 * D, Math.abs(alpha));
  const CL = attached * (1 - sep) + plate * c * sep;
  const rise = smooth(0.88, 1.08, mach);
  const CD0 = 0.0185 + rise * (0.0245 - 0.0105 * smooth(1.1, 2, mach));
  const K = mix(0.165, 0.36, (mach - 0.95) / 0.9);
  const low = K * attached * attached,
    high = plate * as * Math.sign(s);
  const CD = CD0 + mix(low, high, smooth(18 * D, 40 * D, Math.abs(alpha)));
  return { CL, CD, sep };
}

/** Thrust of one engine at full rating, N. */
export function thrustAt(ab: number, h: number, mach: number) {
  const sigma = Math.pow(isa(h).rho / 1.225, 0.74),
    m = Math.min(mach, 2.4),
    inlet = 1 - 0.62 * smooth(1.8, 2.45, m); // fixed inlets lose pressure recovery
  // ram compression helps at altitude; low down the engine is temperature limited
  const ram = m * m * mix(0.45, 1, h / 9000);
  const mil = F22.milThrust * (1 - 0.12 * m + 0.235 * ram),
    max = F22.abThrust * (1 - 0.05 * m + 0.19 * ram);
  return mix(mil, max, ab) * sigma * inlet;
}

export class Jet extends Flight {
  // set in reset(), which already runs inside the base constructor
  declare n2: number;
  declare burner: number;
  declare gearPos: number;
  /** effector positions, -1..1, for the visible surfaces and nozzles */
  declare eff: { pitch: number; roll: number; yaw: number; nozzle: number; brake: number; flap: number };
  declare private mach: number;
  declare private thrust: number;

  protected override under() {
    return UNDER;
  }
  override mass() {
    return F22.empty + 110 + this.fuel;
  }
  /** weight-specific thrust at the current rating */
  get thrustToWeight() {
    return this.thrust / (this.mass() * G);
  }

  override reset(mode: 'runway' | 'final') {
    const c = this.ctl;
    this.crashed = false;
    this.crashReason = '';
    this.heldHeading = null;
    this.t = 0;
    this.fuel = 5200;
    this.om.set(0, 0, 0);
    this.q.identity();
    this.gust.set(0, 0, 0);
    this.shake = this.stalled = this.alphaDot = this.airborneFor = this.starting = 0;
    this.lastN = 1;
    this.eff = { pitch: 0, roll: 0, yaw: 0, nozzle: 0, brake: 0, flap: 0 };
    this.burner = this.thrust = this.mach = 0;
    this.gearPos = 1;
    Object.assign(c, { ail: 0, elev: 0, rud: 0, brakeL: 0, brakeR: 0, trim: 0, mix: 1, flaps: 0, gearDown: true });
    this.running = true;
    if (mode === 'final') {
      const V = 76,
        gam = -RWY.gsAngle * D,
        d = 7000;
      this.pos.set(2, RWY.elev + d * Math.tan(-gam), RWY.tdzZ + d);
      this.vel.set(0, Math.sin(gam) * V, -Math.cos(gam) * V).add(this.wind);
      this.onGround = false;
      this.airborneFor = 10;
      c.park = false;
      this.eff.flap = 1;
      // angle of attack for 1 g, then the throttle that holds the speed
      const { rho } = isa(this.pos.y),
        qS = 0.5 * rho * V * V * F22.S;
      let al = 0.1;
      for (let i = 0; i < 30; i++) al += (((this.mass() * G) / qS - polar(al, 0.22).CL - 0.32) / 3) * 0.8;
      this.q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), al + gam);
      const need = qS * (polar(al, 0.22).CD + 0.05) + this.mass() * G * Math.sin(gam);
      this.n2 = clamp(need / (2 * thrustAt(0, this.pos.y, 0.22)), 0.06, 1);
      c.thr = this.n2ToLever(this.n2);
    } else {
      this.pos.set(0, RWY.elev + UNDER.restH, RWY.startZ);
      this.vel.set(0, 0, 0);
      this.onGround = true;
      c.thr = 0;
      c.park = true;
      this.n2 = 0.06;
    }
    this.placeOnRunway();
    this.update();
  }

  private n2ToLever(p: number) {
    return (F22.gate * (p - 0.06)) / 0.94;
  }

  private power2(h: number) {
    const c = this.ctl;
    if (this.starting > 0 && (this.starting -= h) <= 0) this.running = true;
    if (this.fuel <= 0) this.running = false;
    const dry = this.running ? 0.06 + 0.94 * clamp(c.thr / F22.gate, 0, 1) : 0;
    const wet = this.running && this.n2 > 0.93 ? clamp((c.thr - F22.gate) / (1 - F22.gate), 0, 1) : 0;
    // spool: slower from idle, about 3 s from idle to military power
    this.n2 += clamp((dry - this.n2) * 3, -0.45, 0.22 + 0.45 * this.n2) * h;
    this.burner += clamp((wet - this.burner) * 6, -2.5, 1.6) * h;
    this.thrust = 2 * this.n2 * thrustAt(this.burner, this.pos.y, this.mach);
    this.fuelFlow = (this.thrust / 1e3) * mix(0.0225, 0.05, this.burner); // kg/s
    this.fuel = Math.max(0, this.fuel - this.fuelFlow * h);
  }

  protected override sub(h: number) {
    const c = this.ctl,
      { q, om } = this,
      m = this.mass(),
      e = this.eff;
    this.t += h;
    if (this.onGround && !this.crashed) c.gearDown = true; // weight-on-wheels lock
    this.gearPos += clamp((c.gearDown ? 1 : 0) - this.gearPos, -h / 4, h / 4);
    const rud = this.rudder();
    const { rho, a } = isa(this.pos.y),
      hgt = this.pos.y - this.heightAt(this.pos.x, this.pos.z);
    if (this.turbulence > 0) {
      const s = this.turbulence * 0.5 * clamp((hgt - 5) / 120, 0.1, 1) * clamp(1.5 - this.pos.y / 6000, 0.1, 1),
        k = Math.sqrt(2 * h * 0.7),
        g = this.gust,
        rn = () => (Math.random() + Math.random() + Math.random() - 1.5) * 2;
      g.x += -g.x * 0.7 * h + s * k * rn();
      g.y += -g.y * 1.1 * h + s * 0.7 * k * rn();
      g.z += -g.z * 0.7 * h + s * k * rn();
    }
    T.qi.copy(q).invert();
    T.vAir.copy(this.vel).sub(this.wind).sub(this.gust);
    T.vb.copy(T.vAir).applyQuaternion(T.qi);
    const V = Math.max(T.vb.length(), 0.5),
      mach = (this.mach = V / a),
      fly = smooth(15, 45, V);
    const alpha = Math.atan2(-T.vb.y, -T.vb.z) * smooth(4, 14, V),
      beta = Math.asin(clamp(T.vb.x / V, -1, 1)) * smooth(4, 14, V);
    this.power2(h);

    const qb = 0.5 * rho * V * V,
      qS = qb * F22.S;
    // flaps and leading edge droop follow gear and speed by themselves
    e.flap += clamp((this.gearPos > 0.5 && V < 130 ? 1 : 0) - e.flap, -h / 3, h / 3);
    const brakeCmd = this.onGround
      ? Math.max(c.brakeL, c.brakeR) > 0.5 && V > 20
        ? 1
        : 0
      : Math.max(c.brakeL, c.brakeR);
    e.brake += clamp(brakeCmd - e.brake, -h * 2.5, h * 2.5);
    const P = polar(alpha, mach);
    const ground = 1 + 0.12 * clamp(1 - hgt / F22.b, 0, 1);
    const CL = (P.CL + 0.32 * e.flap * (1 - P.sep)) * ground,
      CD = P.CD + 0.028 * e.flap + 0.022 * this.gearPos + 0.055 * e.brake + 0.6 * beta * beta,
      CY = -0.95 * beta;

    // ---- fly-by-wire ----
    const p = -om.z,
      pq = om.x,
      r = -om.y;
    T.fwd.set(0, 0, -1).applyQuaternion(q);
    T.right.set(1, 0, 0).applyQuaternion(q);
    T.bodyUp.set(0, 1, 0).applyQuaternion(q);
    const W = m * G;
    // pitch: stick commands a rate, bounded so neither the g limit nor the angle-of-attack limit is exceeded
    const nz = (qS * (CL * Math.cos(alpha) + CD * Math.sin(alpha))) / W; // load factor, body axis
    const slope = Math.max(0.15, (3.2 * qS) / W); // g per radian
    const path = ((nz - T.bodyUp.y) * G) / Math.max(V, 30); // rate at which the flight path already turns
    const s = clamp(c.elev, -1, 1);
    // the last part of the stick travel releases the angle-of-attack limiter for post-stall manoeuvres
    const aLim = mix(24 * D, mix(F22.aMax, 26 * D, (V - 130) / 60), smooth(0.86, 0.98, s)),
      hiA = alpha + Math.min((F22.gPos - nz) / slope, aLim - alpha),
      loA = alpha + Math.max((F22.gNeg - nz) / slope, -25 * D - alpha);
    const qMax = clamp((F22.gPos * G * 1.25) / Math.max(V, 60), 0.2, 0.95);
    let qCmd = s * (s > 0 ? qMax : qMax * 0.6);
    const low = hgt < UNDER.restH + 1.5; // rotation: protect the nozzles
    if (this.onGround) qCmd *= 0.32;
    if (low) qCmd = Math.min(qCmd, (11 * D - Math.asin(clamp(T.fwd.y, -1, 1))) * 1.5);
    if (!this.onGround) qCmd = clamp(qCmd, path + (loA - alpha) * 3, path + (hiA - alpha) * 3);
    // roll about the velocity vector, so the nose does not swing out at high angle of attack
    const hiAlpha = smooth(18 * D, 45 * D, alpha);
    const pMax = Math.min(mix(230, 70, hiAlpha) * D, 0.24 * ((2 * V) / F22.b) * 1.1);
    const pS = this.onGround ? 0 : clamp(c.ail, -1, 1) * pMax;
    const pCmd = pS * Math.cos(alpha),
      yawCmd =
        pS * Math.sin(alpha) +
        (this.onGround ? 0 : rud * mix(14, 30, hiAlpha) * D) +
        (this.onGround ? 0 : ((T.right.y * G) / Math.max(V, 40)) * -1) +
        beta * 1.6 * fly;

    const Ixx = 0.0132 * m * F22.b * F22.b,
      Iyy = 0.0361 * m * 18.92 * 18.92,
      Izz = 0.0676 * m * Math.pow((F22.b + 18.92) / 2, 2);
    const c2V = F22.c / (2 * V),
      b2V = F22.b / (2 * V);
    // the bare airframe: slightly unstable, pitching nose-down when stalled, with natural rate damping
    const Mair = qS * F22.c * (0.06 * Math.sin(alpha) * (1 - P.sep) - 0.16 * P.sep * Math.sin(alpha) - 3.2 * pq * c2V),
      Lair = qS * F22.b * (-0.09 * beta - 0.25 * p * b2V),
      Nair = qS * F22.b * ((0.11 - 0.13 * hiAlpha) * beta - 0.3 * r * b2V);
    // what each axis can produce
    const vec = this.thrust * Math.sin(F22.nozzle),
      Mtail = qS * F22.c * 0.24 * (1 - 0.45 * hiAlpha),
      Mvec = vec * F22.nozzleArm,
      Lmax = qS * F22.b * 0.062 * (1 - 0.5 * hiAlpha) + vec * 0.8,
      Nmax = qS * F22.b * 0.042 * (1 - 0.35 * hiAlpha);
    const Mwant = Iyy * (qCmd - pq) * 6 - Mair,
      Lwant = Ixx * (pCmd - p) * 7 - Lair,
      Nwant = Izz * (yawCmd - r) * 4 - Nair;
    const live = this.running ? 1 : 0.6;
    const act = (now: number, want: number, max: number) =>
      now + clamp(clamp(want / Math.max(max, 1), -1, 1) - now, -9 * h, 9 * h);
    // on the ground at walking pace the surfaces simply follow the stick
    const demand = (want: number, max: number, stick: number) => mix(stick * max, want, fly);
    e.pitch = act(e.pitch, demand(Mwant, Mtail + Mvec, s), (Mtail + Mvec) * live);
    e.roll = act(e.roll, demand(Lwant, Lmax, c.ail), Lmax * live);
    e.yaw = act(e.yaw, demand(Nwant, Nmax, rud), Nmax * live);
    e.nozzle = e.pitch;
    const groundPitch = this.onGround ? smooth(30, 55, V) : 1;
    const M = Mair + e.pitch * (Mtail + Mvec) * groundPitch,
      L = Lair + e.roll * Lmax * fly,
      N = Nair + e.yaw * Nmax * fly;

    // forces
    T.vh.copy(T.vAir).divideScalar(V);
    T.lift.crossVectors(T.right, T.vh);
    if (T.lift.lengthSq() < 0.01) T.lift.set(0, 1, 0);
    T.lift.normalize();
    const dn = e.nozzle * F22.nozzle * groundPitch;
    T.F.set(0, 0, 0)
      .addScaledVector(T.lift, qS * CL)
      .addScaledVector(T.vh, -qS * CD)
      .addScaledVector(T.right, qS * CY)
      .addScaledVector(T.fwd, this.thrust * Math.cos(dn))
      .addScaledVector(T.bodyUp, -this.thrust * Math.sin(dn));
    this.shake =
      (this.onGround
        ? 0
        : clamp(
            P.sep + smooth(6, 9, this.lastN) * 0.5 + 0.25 * smooth(0.96, 1, mach) * (1 - smooth(1.02, 1.08, mach)),
            0,
            1,
          )) * Math.min(1, V / 60);
    this.aero = { alpha, V, rho, stall: this.shake };
    this.power = this.thrust;
    this.finish(h, m, M, N, L, Iyy, Izz, Ixx, rud);
  }

  override start() {
    if (this.running || this.fuel <= 0 || this.crashed) return;
    this.starting = 5;
  }

  override update() {
    const t = super.update();
    t.mach = this.mach ?? 0;
    t.ab = this.burner ?? 0;
    t.gear = this.gearPos ?? 1;
    const n = this.n2 ?? 0;
    t.rpm = (62 + 38 * n) * clamp(n / 0.06, 0, 1); // idle is about 64 %
    t.power = (this.n2 ?? 0) * 1;
    t.stall = false;
    t.stallWarn = false;
    t.flapDeg = (this.eff?.flap ?? 0) * 20;
    t.egt = 420 + 480 * (this.n2 ?? 0) + 60 * (this.burner ?? 0);
    return t;
  }
}
export const kts = (ms: number) => ms * KT;
