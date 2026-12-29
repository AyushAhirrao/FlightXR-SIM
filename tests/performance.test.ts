import { describe, expect, it } from 'vitest';
import { Flight, REST_H, RWY, WIND } from '../src/sim/flight';

// Targets are from the Cessna 172S Information Manual (sea level, ISA, 2550 lb).
const DT = 1 / 60;
const make = (gross = true) => {
  const f = new Flight(
    () => RWY.elev,
    () => true,
  );
  f.wind.set(0, 0, 0);
  if (gross) f.payload = 1157 - 754 - 150 * 0.72;
  return f;
};
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
/** crude autopilot: hold airspeed with pitch, wings level */
function fly(f: Flight, secs: number, target: () => number, each?: () => void) {
  let i = 0;
  for (let n = 0; n < secs * 60; n++) {
    const t = f.tel;
    const wantPitch = clamp((t.ias - target()) * 0.8 + i, -15, 18);
    i = clamp(i + (t.ias - target()) * 0.0035, -12, 15);
    f.ctl.elev = clamp((wantPitch - t.pitch) * 0.07 - f.om.x * 0.9, -1, 1);
    f.ctl.ail = clamp(-t.bank * 0.03 + f.om.z * 0.3, -1, 1);
    f.step(DT);
    each?.();
  }
}
const airborne = (f: Flight, kt: number, y = 300) => {
  f.reset('final');
  f.wind.set(0, 0, 0);
  f.pos.y = y;
  f.vel.set(0, 0, -kt / 1.944);
  f.ctl.flaps = 0;
  f.flapDeg = 0;
};

describe('Cessna 172S handbook performance', () => {
  it('static rpm 2300-2400', () => {
    const f = make();
    f.ctl.thr = 1;
    for (let i = 0; i < 600; i++) f.step(DT);
    console.log('static rpm', f.rpm.toFixed(0), 'moved', (RWY.thrZ - 40 - f.pos.z).toFixed(1));
    expect(f.rpm).toBeGreaterThan(2280);
    expect(f.rpm).toBeLessThan(2420);
  });

  it('takeoff ground roll within 30% of 960 ft (scripted pilot, not a short-field specialist)', () => {
    const f = make();
    f.ctl.thr = 1;
    f.ctl.flaps = 1;
    for (let i = 0; i < 300; i++) f.step(DT);
    f.ctl.park = false;
    const z0 = f.pos.z;
    let roll = 0;
    for (let i = 0; i < 60 * 60 && !roll; i++) {
      f.ctl.elev = f.tel.ias > 44 ? clamp((13 - f.tel.pitch) * 0.12 - f.om.x, 0, 1) : 0.05;
      f.step(DT);
      if (!f.onGround && f.tel.agl > 0.3) roll = (z0 - f.pos.z) * 3.281;
    }
    console.log('ground roll ft', roll.toFixed(0), 'at', f.tel.ias.toFixed(0));
    expect(roll).toBeGreaterThan(960 * 0.85);
    expect(roll).toBeLessThan(960 * 1.3);
  });

  it('climbs about 730 fpm at 74 kt', () => {
    const f = make();
    airborne(f, 74, 50);
    f.ctl.thr = 1;
    fly(f, 40, () => 74);
    let vs = 0;
    fly(
      f,
      20,
      () => 74,
      () => (vs += f.tel.vsFpm / 1200),
    );
    console.log('climb fpm', vs.toFixed(0), 'ias', f.tel.ias.toFixed(0), 'alt', f.tel.altFt.toFixed(0));
    expect(vs).toBeGreaterThan(640);
    expect(vs).toBeLessThan(820);
  });

  it('maximum level speed about 126 kt at sea level', () => {
    const f = make();
    airborne(f, 115, 100);
    f.ctl.thr = 1;
    let i = 0;
    for (let n = 0; n < 150 * 60; n++) {
      const err = 100 - f.pos.y;
      i = clamp(i + err * 0.0004, -6, 6);
      f.ctl.elev = clamp((clamp(err * 0.2 - f.vel.y * 0.8, -8, 8) + i - f.tel.pitch) * 0.06 - f.om.x * 0.9, -1, 1);
      f.ctl.ail = clamp(-f.tel.bank * 0.03 + f.om.z * 0.3, -1, 1);
      f.step(DT);
    }
    console.log('Vmax', f.tel.ias.toFixed(1), 'rpm', f.rpm.toFixed(0), 'y', f.pos.y.toFixed(0));
    expect(f.tel.ias).toBeGreaterThan(120);
    expect(f.tel.ias).toBeLessThan(131);
  });

  for (const [flaps, vs] of [
    [0, 53],
    [3, 48],
  ])
    it(`power-off stall about ${vs} kt with flaps ${flaps * 10}`, () => {
      const f = make();
      airborne(f, 75, 1000);
      f.ctl.thr = 0;
      f.ctl.flaps = flaps;
      f.flapDeg = flaps * 10;
      let min = 99,
        tgt = 75;
      for (let k = 0; k < 120 && !f.tel.stall; k++)
        fly(
          f,
          0.5,
          () => (tgt -= 0.02),
          () => (min = Math.min(min, f.tel.ias)),
        );
      console.log('stall', flaps * 10, min.toFixed(1), 'stalled', f.tel.stall);
      expect(min).toBeGreaterThan(vs - 6);
      expect(min).toBeLessThan(vs + 4);
    });

  it('glides roughly 9:1 at 68 kt', () => {
    const f = make();
    airborne(f, 68, 1200);
    f.ctl.mix = 0;
    f.ctl.thr = 0;
    fly(f, 30, () => 68);
    const y = f.pos.y,
      z = f.pos.z;
    fly(f, 60, () => 68);
    const ratio = (z - f.pos.z) / (y - f.pos.y);
    console.log('glide', ratio.toFixed(1), 'rpm', f.rpm.toFixed(0));
    expect(ratio).toBeGreaterThan(7);
    expect(ratio).toBeLessThan(11);
  });
});

describe('handling', () => {
  it('ignores invalid time steps', () => {
    const f = make(false);
    for (const dt of [-0.01, 0, NaN]) f.step(dt);
    f.step(DT);
    expect(Number.isFinite(f.pos.y)).toBe(true);
  });
  it('sits still on the parking brake', () => {
    const f = make(false);
    for (let i = 0; i < 600; i++) f.step(DT);
    console.log('rest', (f.pos.y - RWY.elev).toFixed(3), 'pitch', f.tel.pitch.toFixed(2), 'rpm', f.rpm.toFixed(0));
    expect(Math.abs(f.pos.y - RWY.elev - REST_H)).toBeLessThan(0.05);
    expect(f.vel.length()).toBeLessThan(0.02);
    expect(f.crashed).toBe(false);
  });
  it('flies the ILS hands-off from the final reset without upset', () => {
    const f = make(false);
    f.reset('final');
    for (let i = 0; i < 60 * 60; i++) f.step(DT);
    console.log('final', f.tel.gsDeg.toFixed(2), f.tel.ias.toFixed(0), f.tel.bank.toFixed(1), f.tel.locDeg.toFixed(2));
    expect(f.crashed).toBe(false);
    expect(Math.abs(f.tel.bank)).toBeLessThan(15);
    expect(Math.abs(f.tel.gsDeg - 3)).toBeLessThan(1);
  });
  it('tracks the runway to rotation speed without rudder, in the default wind', () => {
    const f = make(false);
    f.wind.copy(WIND);
    f.ctl.park = false;
    f.ctl.thr = 1;
    for (let i = 0; i < 60 * 60 && f.tel.ias < 60; i++) f.step(DT);
    console.log('roll', f.tel.ias.toFixed(0), 'dx', f.pos.x.toFixed(2), 'hdg', f.tel.hdg.toFixed(1));
    expect(Math.abs(f.pos.x)).toBeLessThan(5);
  });
  it('full aft yoke on takeoff does not end the flight', () => {
    const f = make(false);
    f.ctl.park = false;
    f.ctl.thr = 1;
    f.ctl.elev = 1;
    for (let i = 0; i < 14 * 60; i++) f.step(DT);
    console.log('yank', f.crashReason, f.tel.pitch.toFixed(0), f.tel.agl.toFixed(1));
    expect(f.crashed).toBe(false);
  });
  it('is damped in pitch after a stick tap', () => {
    const f = make(false);
    airborne(f, 100, 500);
    f.ctl.thr = 0.6;
    fly(f, 30, () => 100);
    const e = f.ctl.elev;
    f.ctl.elev = e + 0.3;
    for (let i = 0; i < 30; i++) f.step(DT);
    f.ctl.elev = e;
    for (let i = 0; i < 180; i++) f.step(DT);
    expect(Math.abs(f.om.x)).toBeLessThan(0.05);
  });
});

describe('engine management', () => {
  const run = (f: Flight, secs: number) => {
    for (let i = 0; i < secs * 60; i++) f.step(DT);
  };
  it('mixture cut-off stops the engine; in flight, rich mixture alone brings it back', () => {
    const f = make();
    airborne(f, 80, 900);
    run(f, 1);
    f.ctl.mix = 0;
    run(f, 2);
    expect(f.running).toBe(false);
    f.ctl.mix = 1;
    run(f, 1);
    expect(f.running).toBe(true);
    expect(f.tel.rpm).toBeGreaterThan(700);
  });
  it('on the ground the starter is needed, and START enriches the mixture', () => {
    const f = make();
    f.ctl.mix = 0;
    run(f, 10);
    f.ctl.mix = 1;
    run(f, 2);
    expect(f.running).toBe(false);
    f.ctl.mix = 0;
    f.start();
    run(f, 6);
    expect(f.running).toBe(true);
    expect(f.tel.rpm).toBeGreaterThan(500);
  });
});

describe('flap trim change, hands off', () => {
  const after = (from: number, to: number) => {
    const f = make(false);
    f.reset('final'); // trimmed with flaps 10
    f.wind.set(0, 0, 0);
    f.pos.y = 900;
    const secs = (n: number) => {
      for (let i = 0; i < n * 60; i++) {
        f.ctl.ail = clamp(-f.tel.bank * 0.03 + f.om.z * 0.3, -1, 1);
        f.step(DT);
      }
    };
    f.ctl.flaps = from;
    secs(60);
    const p0 = f.tel.pitch;
    f.ctl.flaps = to;
    secs(4);
    return f.tel.pitch - p0;
  };
  it('lowering flaps raises the nose, raising them drops it', () => {
    const down = after(1, 2),
      up = after(1, 0);
    expect(down).toBeGreaterThan(0.5);
    expect(down).toBeLessThan(8);
    expect(up).toBeLessThan(-0.5);
    expect(up).toBeGreaterThan(-10);
  });
});
