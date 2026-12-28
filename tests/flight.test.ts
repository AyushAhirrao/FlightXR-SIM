import { describe, expect, it } from 'vitest';
import { Flight } from '../src/sim/flight';

const DT = 1 / 60;
const make = () =>
  new Flight(
    () => 0,
    () => true,
  );

describe('flight model', () => {
  it('accelerates down the runway and takes off without crashing', () => {
    const f = make();
    f.ctl.park = false;
    f.ctl.thr = 1;
    f.ctl.flaps = 1;
    let rotated = false;
    for (let i = 0; i < 90 * 60; i++) {
      f.step(DT);
      const t = f.tel;
      if (t.ias > 55) rotated = true;
      f.ctl.elev = rotated && t.pitch < 8 ? 0.25 : 0.05;
    }
    expect(f.crashed).toBe(false);
    expect(f.tel.altFt).toBeGreaterThan(300);
    expect(f.tel.vsFpm).toBeGreaterThan(0);
  });

  it('stays flyable on final approach hands-off for 60 s', () => {
    const f = make();
    f.reset('final');
    for (let i = 0; i < 60 * 60; i++) f.step(DT);
    expect(f.crashed).toBe(false);
    expect(Math.abs(f.tel.bank)).toBeLessThan(30);
  });

  it('does not crash on a full back-stick yank on the ground', () => {
    const f = make();
    f.ctl.park = false;
    f.ctl.thr = 1;
    f.ctl.elev = 1;
    for (let i = 0; i < 40 * 60; i++) f.step(DT);
    expect(f.crashed).toBe(false);
  });

  it('holds the runway heading on the roll with no rudder input', () => {
    const f = make();
    f.ctl.park = false;
    f.ctl.thr = 1;
    for (let i = 0; i < 12 * 60; i++) f.step(DT);
    const h = f.tel.hdg > 180 ? f.tel.hdg - 360 : f.tel.hdg;
    expect(Math.abs(h)).toBeLessThan(8);
  });
});
