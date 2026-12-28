import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { G, KT, RWY } from '../src/sim/flight';
import { isa, Jet } from '../src/sim/f22';

// Public figures: USAF fact sheet (Mach 2 class, supercruise above Mach 1.5, ceiling above 50,000 ft, 35,000 lb class
// engines) and the widely published +9 / -3 g limits and post-stall capability.
const DT = 1 / 60;
const make = () => {
  const f = new Jet(
    () => RWY.elev,
    () => true,
  );
  f.wind.set(0, 0, 0);
  return f;
};
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const at = (f: Jet, alt: number, V: number, thr: number) => {
  f.reset('final');
  f.wind.set(0, 0, 0);
  f.ctl.gearDown = false;
  f.gearPos = 0;
  f.eff.flap = 0;
  f.pos.y = alt;
  f.vel.set(0, 0, -V);
  f.q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.04);
  f.ctl.thr = thr;
  f.n2 = Math.min(1, 0.06 + (0.94 * thr) / 0.8);
  f.burner = thr > 0.8 ? 1 : 0;
};
/** hold altitude with the stick */
const level = (f: Jet, alt: number) => (f.ctl.elev = clamp((alt - f.pos.y) * 0.002 - f.vel.y * 0.012, -0.5, 0.5));
const speed = (f: Jet) => f.vel.length();
const cruise = (alt: number, thr: number, start: number, secs: number) => {
  const f = make();
  at(f, alt, start, thr);
  for (let i = 0; i < secs * 60; i++) {
    level(f, alt);
    f.fuel = 4500;
    f.step(DT);
  }
  return { mach: speed(f) / isa(f.pos.y).a, off: f.pos.y - alt };
};

describe('F-22A performance', () => {
  it('thrust-to-weight above 1 on full afterburner, below 1 without', () => {
    const f = make();
    f.ctl.thr = 0.8;
    for (let i = 0; i < 600; i++) f.step(DT);
    const dry = f.thrustToWeight;
    f.ctl.thr = 1;
    for (let i = 0; i < 300; i++) f.step(DT);
    console.log('T/W dry', dry.toFixed(2), 'afterburner', f.thrustToWeight.toFixed(2));
    expect(dry).toBeLessThan(1);
    expect(f.thrustToWeight).toBeGreaterThan(1.15);
    expect(f.thrustToWeight).toBeLessThan(1.4);
  });
  it('is a Mach 2 class aircraft and supercruises above Mach 1.5', () => {
    const max = cruise(12000, 1, 500, 200),
      dry = cruise(12000, 0.8, 480, 200),
      low = cruise(100, 1, 330, 90);
    console.log('Mach max', max, 'supercruise', dry, 'sea level', low);
    expect(max.mach).toBeGreaterThan(1.9);
    expect(max.mach).toBeLessThan(2.35);
    expect(dry.mach).toBeGreaterThan(1.5);
    expect(dry.mach).toBeLessThan(1.95);
    expect(low.mach).toBeLessThan(1.3);
  });
  it('takes off in a short distance', () => {
    const f = make();
    f.ctl.thr = 1;
    f.ctl.park = false;
    const z0 = f.pos.z;
    let roll = 0,
      kt = 0;
    for (let i = 0; i < 40 * 60 && !roll; i++) {
      f.ctl.elev = f.tel.ias > 125 ? 1 : 0;
      f.step(DT);
      if (!f.onGround && f.tel.agl > 0.5) {
        roll = z0 - f.pos.z;
        kt = f.tel.ias;
      }
    }
    console.log('takeoff roll', roll.toFixed(0), 'm at', kt.toFixed(0), 'kt', f.crashReason);
    expect(f.crashed).toBe(false);
    expect(roll).toBeGreaterThan(200);
    expect(roll).toBeLessThan(700);
  });
  it('climbs vertically', () => {
    const f = make();
    at(f, 500, 260, 1);
    for (let i = 0; i < 60 * 12; i++) {
      f.ctl.elev = clamp((88 - f.tel.pitch) * 0.05 - f.om.x * 0.6, -1, 1);
      f.step(DT);
    }
    console.log(
      'vertical: pitch',
      f.tel.pitch.toFixed(0),
      'vs',
      f.tel.vsFpm.toFixed(0),
      'fpm',
      'kt',
      (speed(f) * KT).toFixed(0),
    );
    expect(f.tel.vsFpm).toBeGreaterThan(35000);
  });
});

describe('F-22A manoeuvres', () => {
  it('pulls 9 g and is limited there', () => {
    const f = make();
    at(f, 2000, 260, 1);
    let g = 0,
      t9 = 0;
    f.ctl.elev = 1;
    for (let i = 0; i < 60 * 5; i++) {
      f.step(DT);
      g = Math.max(g, f.tel.g);
      if (!t9 && f.tel.g > 8.5) t9 = i * DT;
    }
    console.log('max g', g.toFixed(2), 'onset', t9.toFixed(2), 's');
    expect(g).toBeGreaterThan(8.5);
    expect(g).toBeLessThan(9.8);
  });
  it('push is limited to -3 g', () => {
    const f = make();
    at(f, 5000, 260, 0.8);
    let g = 0;
    f.ctl.elev = -1;
    for (let i = 0; i < 60 * 2; i++) {
      f.step(DT);
      g = Math.min(g, f.tel.g);
    }
    console.log('min g', g.toFixed(2));
    expect(g).toBeLessThan(-2);
    expect(g).toBeGreaterThan(-3.6);
  });
  it('sustains a 6 g level turn at 420 kt', () => {
    const f = make();
    at(f, 1000, 216, 1);
    let rate = 0,
      n = 0,
      slow = 999;
    for (let i = 0; i < 60 * 25; i++) {
      const bank = 80.4;
      f.ctl.thr = speed(f) < 216 ? 1 : 0.7;
      f.ctl.ail = clamp((bank - f.tel.bank) * 0.03 + f.om.z * 0.2, -1, 1);
      f.ctl.elev = clamp(0.85 + (6 - f.tel.g) * 0.4 - (f.pos.y - 1000) * 0.0008 - f.vel.y * 0.004, 0, 1);
      f.step(DT);
      if (i > 60 * 12) {
        rate += Math.abs(f.tel.turnRate);
        slow = Math.min(slow, speed(f) * KT);
        n++;
      }
    }
    console.log(
      'sustained turn',
      (rate / n).toFixed(1),
      'deg/s',
      f.tel.g.toFixed(1),
      'g, slowest',
      slow.toFixed(0),
      'kt',
    );
    expect(rate / n).toBeGreaterThan(14);
    expect(rate / n).toBeLessThan(28);
    expect(slow).toBeGreaterThan(395);
  });
  it('rolls fast and stops when the stick is centred', () => {
    const f = make();
    at(f, 5000, 230, 0.8);
    f.ctl.ail = 1;
    let p = 0;
    for (let i = 0; i < 90; i++) {
      f.step(DT);
      p = Math.max(p, -f.om.z * 57.3);
    }
    f.ctl.ail = 0;
    for (let i = 0; i < 60; i++) f.step(DT);
    console.log('roll rate', p.toFixed(0), 'deg/s');
    expect(p).toBeGreaterThan(150);
    expect(p).toBeLessThan(280);
    expect(Math.abs(f.om.z * 57.3)).toBeLessThan(4);
  });
  it('post-stall: holds 55+ degrees angle of attack under control and recovers', () => {
    const f = make();
    at(f, 5000, 95, 1);
    f.ctl.elev = 1;
    let a = 0,
      slip = 0;
    for (let i = 0; i < 60 * 6; i++) {
      f.step(DT);
      a = Math.max(a, f.tel.alpha);
      slip = Math.max(slip, Math.abs(f.om.z), Math.abs(f.om.y));
    }
    const held = f.tel.alpha;
    f.ctl.elev = -0.4;
    for (let i = 0; i < 60 * 4; i++) f.step(DT);
    console.log(
      'alpha max',
      a.toFixed(0),
      'held',
      held.toFixed(0),
      'after recovery',
      f.tel.alpha.toFixed(0),
      'kt',
      f.tel.ias.toFixed(0),
    );
    expect(a).toBeGreaterThan(55);
    expect(a).toBeLessThan(70);
    expect(slip).toBeLessThan(0.3);
    expect(f.tel.alpha).toBeLessThan(20);
  });
  it('loops inside a kilometre and a half', () => {
    const f = make();
    at(f, 1000, 200, 1);
    let turned = 0,
      top = 0,
      i = 0;
    for (; i < 60 * 40 && turned < 2 * Math.PI; i++) {
      f.ctl.elev = 0.8;
      f.step(DT);
      turned += f.om.x * DT;
      top = Math.max(top, f.pos.y);
    }
    console.log('loop', (i * DT).toFixed(1), 's, height', (top - 1000).toFixed(0), 'm');
    expect(turned).toBeGreaterThan(6.2);
    expect(top - 1000).toBeLessThan(1500);
  });
  it('approach is stable hands-off', () => {
    const f = make();
    f.reset('final');
    f.wind.set(0, 0, 0);
    f.vel.set(0, -Math.sin(3 / 57.3) * 76, -Math.cos(3 / 57.3) * 76);
    for (let i = 0; i < 60 * 20; i++) f.step(DT);
    console.log(
      'approach',
      f.tel.ias.toFixed(0),
      'kt',
      f.tel.vsFpm.toFixed(0),
      'fpm',
      'aoa',
      f.tel.alpha.toFixed(1),
      'bank',
      f.tel.bank.toFixed(1),
    );
    expect(Math.abs(f.tel.bank)).toBeLessThan(3);
    expect(f.tel.ias).toBeGreaterThan(125);
    expect(f.tel.ias).toBeLessThan(170);
    expect(G).toBeGreaterThan(9);
  });
  it('gear up before touchdown is a belly landing', () => {
    const f = make();
    f.reset('final');
    f.pos.y = 20;
    f.ctl.gearDown = false;
    for (let i = 0; i < 60 * 20 && !f.crashed; i++) f.step(DT);
    expect(f.crashReason).toBeTruthy();
  });
});
