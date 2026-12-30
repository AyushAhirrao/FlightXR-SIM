import { describe, expect, it } from 'vitest';
import { Airliner } from '../src/sim/a320';
import { Alerts } from '../src/sim/alerts';
import { Jet } from '../src/sim/f22';
import { RWY } from '../src/sim/places';

const DT = 1 / 60;
const level = () => RWY.elev;
const airliner = (mode: 'runway' | 'final') => {
  const f = new Airliner(level, () => true);
  f.reset(mode);
  f.wind.set(0, 0, 0);
  return f;
};
const fly = (f: Airliner | Jet, a: Alerts, secs: number, kind: 'a320' | 'f22', each?: () => void) => {
  const said: string[] = [];
  for (let i = 0; i < secs * 60 && !f.crashed; i++) {
    each?.();
    f.step(DT);
    said.push(...a.step(DT, f, kind));
  }
  return said;
};

describe('what the aircraft says', () => {
  it('calls the heights in order on an automatic landing, with no warnings', () => {
    const f = airliner('final'),
      a = new Alerts();
    f.ap.appr = true;
    f.toggleAthr();
    f.toggleAp();
    f.ctl.thr = 0.8;
    const said = fly(f, a, 240, 'a320', () => {
      if (f.tel.agl < 6) f.ctl.thr = 0;
    });
    expect(f.crashed).toBe(false);
    const heights = said.filter((s) => /^v\.(\d+|above|minimum)$/.test(s));
    expect(heights).toEqual([
      'v.1000',
      'v.500',
      'v.400',
      'v.above',
      'v.minimum',
      'v.100',
      'v.50',
      'v.40',
      'v.30',
      'v.20',
      'v.10',
    ]);
    expect(said).toContain('v.retard');
    for (const bad of ['v.sink', 'v.pullup', 'v.glideslope', 'v.gear', 'v.flaps']) expect(said).not.toContain(bad);
  });

  it('calls the speeds once on take-off', () => {
    const f = airliner('runway'),
      a = new Alerts();
    f.sys.sw.park = 0;
    f.ctl.park = false;
    f.ctl.thr = 1;
    const said = fly(f, a, 60, 'a320', () => (f.ctl.elev = f.tel.ias > 142 ? 0.6 : 0));
    expect(said.filter((s) => ['v.kt100', 'v.v1', 'v.rotate', 'v.climb'].includes(s))).toEqual([
      'v.kt100',
      'v.v1',
      'v.rotate',
      'v.climb',
    ]);
    expect(said).not.toContain('v.dontsink');
  });

  it('warns about wrong flaps at take-off power until acknowledged', () => {
    const f = airliner('runway'),
      a = new Alerts();
    f.ctl.flaps = 0;
    fly(f, a, 2, 'a320');
    expect(a.warning).toBe(false);
    f.ctl.thr = 1;
    fly(f, a, 1, 'a320');
    expect(a.warning && a.chime).toBe(true);
    a.acknowledge();
    fly(f, a, 1, 'a320');
    expect(a.warning || a.chime).toBe(false);
    expect(a.notices.some((n) => n[0].includes('FLAPS'))).toBe(true);
  });

  it('shouts "pull up" in a dive close to the ground, not high above it', () => {
    const f = new Jet(level, () => true),
      a = new Alerts();
    f.reset('final');
    fly(f, a, 4, 'f22');
    f.pos.y = 3000;
    f.vel.set(0, -90, -160);
    f.update();
    expect(a.step(DT, f, 'f22')).toEqual([]);
    f.pos.y = 300;
    f.update();
    expect(a.step(DT, f, 'f22')).toContain('v.pullup');
  });
});
