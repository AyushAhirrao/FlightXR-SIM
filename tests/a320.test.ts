import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { KT, RWY } from '../src/sim/flight';
import { Airliner } from '../src/sim/a320';
import { isa } from '../src/sim/f22';
import { toRunway, useAirport } from '../src/sim/places';

const DT = 1 / 60;
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const make = () => {
  const f = new Airliner(
    () => RWY.elev,
    () => true,
  );
  f.wind.set(0, 0, 0);
  return f;
};
const run = (f: Airliner, secs: number, each?: (i: number) => void) => {
  for (let i = 0; i < secs * 60 && !f.crashed; i++) {
    each?.(i);
    f.step(DT);
  }
};
const at = (f: Airliner, alt: number, V: number, flaps = 0) => {
  f.reset('final');
  f.wind.set(0, 0, 0);
  f.ctl.flaps = f.conf = flaps;
  f.ctl.gearDown = false;
  f.gearPos = 0;
  f.pos.y = alt;
  f.vel.set(0, 0, -V);
  f.q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.05);
};

describe('A320 performance', () => {
  it('takes off from the 1843 m runway and climbs', () => {
    const f = make();
    f.ctl.thr = 1;
    f.sys.sw.park = 0;
    const z0 = f.pos.z;
    let roll = 0,
      kt = 0;
    run(f, 60, () => {
      f.ctl.elev = f.tel.ias > 138 ? clamp((14 - f.tel.pitch) * 0.12, 0, 1) : 0;
      if (!roll && !f.onGround && f.tel.agl > 1) {
        roll = z0 - f.pos.z;
        kt = f.tel.ias;
      }
      if (f.tel.agl > 30) f.ctl.gearDown = false;
    });
    console.log(
      'takeoff',
      roll.toFixed(0),
      'm',
      kt.toFixed(0),
      'kt; after 60 s',
      f.tel.altFt.toFixed(0),
      'ft',
      f.tel.vsFpm.toFixed(0),
      'fpm',
      f.tel.ias.toFixed(0),
      'kt',
      f.crashReason,
    );
    expect(f.crashed).toBe(false);
    expect(roll).toBeGreaterThan(800);
    expect(roll).toBeLessThan(1600);
    expect(f.tel.vsFpm).toBeGreaterThan(1500);
  });
  it('cruises at Mach 0.78 at 35,000 ft on partial thrust', () => {
    const f = make();
    at(f, 10668, 0.78 * isa(10668).a);
    f.ctl.thr = 0.6;
    f.ap.athr = true;
    f.ap.spd = Math.round(f.tel.ias);
    f.update();
    f.ap.spd = Math.round(f.tel.ias);
    f.ap.alt = 35000;
    f.toggleAp();
    run(f, 150);
    const flow = (f.tel.fuelFlow as number) * 3600;
    console.log(
      'cruise mach',
      f.tel.mach.toFixed(3),
      'alt',
      f.tel.altFt.toFixed(0),
      'n1',
      f.tel.rpm.toFixed(0),
      'fuel',
      flow.toFixed(0),
      'kg/h',
      'aoa',
      f.tel.alpha.toFixed(1),
    );
    expect(Math.abs(f.tel.altFt - 35000)).toBeLessThan(150);
    expect(Math.abs(f.tel.mach - 0.78)).toBeLessThan(0.02);
    expect(flow).toBeGreaterThan(1500);
    expect(flow).toBeLessThan(3200);
  });
});

describe('A320 flight envelope protection', () => {
  it('stick free keeps the flight path and the bank angle', () => {
    const f = make();
    at(f, 3000, 130);
    f.ctl.thr = 0.35;
    run(f, 3, () => (f.ctl.ail = f.tel.bank < 20 ? 0.6 : 0));
    f.ctl.ail = 0;
    run(f, 1);
    const b0 = f.tel.bank,
      a0 = f.tel.altFt;
    run(f, 15);
    console.log('bank', b0.toFixed(1), '->', f.tel.bank.toFixed(1), 'alt change', (f.tel.altFt - a0).toFixed(0), 'ft');
    expect(Math.abs(f.tel.bank - b0)).toBeLessThan(2);
    expect(Math.abs(f.tel.altFt - a0)).toBeLessThan(500);
  });
  it('keeps its path when flaps move, with the nose lower', () => {
    const f = make();
    at(f, 1500, 95, 1);
    f.ctl.thr = 0.65;
    f.ap.athr = true;
    f.ap.spd = 175;
    run(f, 50, () => (f.ctl.elev = clamp((1500 - f.pos.y) * 0.004 - f.vel.y * 0.05, -0.25, 0.25)));
    f.ctl.elev = 0;
    run(f, 3);
    const p0 = f.tel.pitch,
      a0 = f.tel.altFt;
    f.ctl.flaps = 3;
    run(f, 25);
    expect(p0 - f.tel.pitch).toBeGreaterThan(1.5);
    expect(Math.abs(f.tel.altFt - a0)).toBeLessThan(150);
    expect(Math.abs(f.tel.vsFpm)).toBeLessThan(120);
  });
  it('limits bank to 67 degrees and returns to 33', () => {
    const f = make();
    at(f, 5000, 150);
    f.ctl.thr = 0.6;
    f.ctl.ail = 1;
    let b = 0;
    run(f, 10, () => (b = Math.max(b, f.tel.bank)));
    f.ctl.ail = 0;
    run(f, 12);
    console.log('max bank', b.toFixed(1), 'released', f.tel.bank.toFixed(1));
    expect(b).toBeGreaterThan(60);
    expect(b).toBeLessThan(70);
    expect(f.tel.bank).toBeLessThan(36);
    expect(f.tel.bank).toBeGreaterThan(28);
  });
  it('limits load factor to 2.5 g and pitch to 30 degrees', () => {
    const f = make();
    at(f, 3000, 165);
    f.ctl.thr = 1;
    f.ctl.elev = 1;
    let g = 0,
      p = 0;
    run(f, 14, () => {
      g = Math.max(g, f.tel.g);
      p = Math.max(p, f.tel.pitch);
    });
    console.log('max g', g.toFixed(2), 'max pitch', p.toFixed(1));
    expect(g).toBeGreaterThan(2);
    expect(g).toBeLessThan(2.75);
    expect(p).toBeLessThan(33);
  });
  it('cannot be stalled with full back stick at idle: alpha floor saves it', () => {
    const f = make();
    at(f, 3000, 95);
    f.ctl.thr = 0;
    f.ctl.elev = 1;
    let a = 0;
    run(f, 40, () => (a = Math.max(a, f.tel.alpha)));
    console.log(
      'alpha max',
      a.toFixed(1),
      'kt',
      f.tel.ias.toFixed(0),
      'n1',
      f.tel.rpm.toFixed(0),
      'stall',
      f.tel.stall,
    );
    expect(a).toBeLessThan(16);
    expect(f.tel.rpm).toBeGreaterThan(80);
    expect(f.tel.ias).toBeGreaterThan(110);
  });
  it('flies on one engine', () => {
    const f = make();
    at(f, 2000, 125);
    f.ctl.thr = 0.8;
    run(f, 4);
    f.sys.press('eng2', false);
    run(f, 30);
    console.log(
      'one engine: hdg',
      f.tel.hdg.toFixed(1),
      'bank',
      f.tel.bank.toFixed(1),
      'n1',
      f.sys.eng.map((e) => e.n1.toFixed(0)).join('/'),
      'yaw',
      f.eff.yaw.toFixed(2),
    );
    expect(f.crashed).toBe(false);
    expect(Math.abs(f.tel.bank)).toBeLessThan(12);
    expect(f.sys.eng[1].run).toBe(false);
  });
});

describe('A320 autopilot', () => {
  it('turns, climbs and levels off', () => {
    const f = make();
    at(f, 1500, 125, 0);
    f.ctl.thr = 0.65;
    f.ap.athr = true;
    f.ap.spd = 250;
    f.ap.alt = 8000;
    f.toggleAp();
    f.ap.hdg = 170;
    run(f, 150);
    console.log(
      'ap',
      f.ap.on,
      f.ap.ver,
      'hdg',
      f.tel.hdg.toFixed(1),
      'alt',
      f.tel.altFt.toFixed(0),
      'kt',
      f.tel.ias.toFixed(0),
    );
    expect(f.ap.on).toBe(true);
    expect(Math.abs(f.tel.hdg - 170)).toBeLessThan(2);
    expect(Math.abs(f.tel.altFt - 8000)).toBeLessThan(80);
    expect(Math.abs(f.tel.ias - 250)).toBeLessThan(6);
  });
  it('lands itself from the ILS, in crosswind, and stops', () => {
    const f = make();
    f.reset('final');
    f.wind.set(3, 0, 3);
    f.ap.athr = true;
    f.ctl.thr = 0.65;
    f.ap.appr = true;
    f.toggleAp();
    f.pos.x = 150;
    let vs = 0,
      x = 0,
      z = 0;
    run(f, 260, () => {
      if (f.ap.ver === 'FLARE') f.ctl.thr = 0;
      if (f.onGround && !z) {
        vs = f.tel.vsFpm;
        x = f.pos.x;
        z = f.pos.z;
      }
      for (const e of f.events) if (e.type === 'touchdown') vs = e.vs * 196.85;
      f.events.length = 0;
    });
    console.log(
      'autoland',
      f.ap.lat,
      f.ap.ver,
      vs.toFixed(0),
      'fpm, x',
      x.toFixed(1),
      'm, past threshold',
      (RWY.thrZ - z).toFixed(0),
      'stop at',
      (RWY.thrZ - f.pos.z).toFixed(0),
      'gs',
      f.tel.gs.toFixed(0),
      f.crashReason,
    );
    expect(f.crashed).toBe(false);
    expect(z).not.toBe(0);
    expect(Math.abs(x)).toBeLessThan(8);
    expect(vs).toBeGreaterThan(-420);
    expect(RWY.thrZ - f.pos.z).toBeLessThan(RWY.len);
    expect(f.tel.gs).toBeLessThan(25);
  });
  it('lands itself on a runway that is not lined up with the map', () => {
    useAirport('vabb');
    Object.assign(RWY, { x: -11800, z: 21000, rot: 3.023109, hdgMag: 82 });
    try {
      const f = make();
      f.reset('final');
      const [u0, v0] = toRunway(RWY, f.pos.x, f.pos.z);
      expect(Math.abs(u0)).toBeLessThan(5);
      expect(v0).toBeGreaterThan(8000);
      expect(Math.abs(f.tel.hdg - RWY.hdgMag)).toBeLessThan(3);
      expect(f.tel.ilsValid).toBe(true);
      f.ap.athr = true;
      f.ctl.thr = 0.65;
      f.ap.appr = true;
      f.toggleAp();
      let u = 99;
      run(f, 260, () => {
        if (f.onGround && u === 99) u = toRunway(RWY, f.pos.x, f.pos.z)[0];
      });
      expect(f.crashReason).toBe('');
      expect(Math.abs(u)).toBeLessThan(8);
      expect(f.tel.gs).toBeLessThan(25);
      f.reset('runway');
      expect(toRunway(RWY, f.pos.x, f.pos.z)[1]).toBeCloseTo(RWY.startZ, 0);
    } finally {
      useAirport('ksba');
    }
  });
});

describe('A320 slowing down', () => {
  /** Idle thrust on a steady path; returns the speed after `secs` and the highest engine speed on the way. */
  const glide = (slope: number, flaps: number, gear: boolean, brake: number, secs: number) => {
    const f = make(),
      g = (slope * Math.PI) / 180,
      V = 104;
    f.turbulence = 0;
    at(f, 1200, V, flaps);
    f.vel.set(0, Math.sin(g) * V, -Math.cos(g) * V);
    f.q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.06 + g);
    f.ctl.gearDown = gear;
    f.gearPos = gear ? 1 : 0;
    f.ctl.spoiler = brake;
    f.ctl.thr = 0;
    let n1 = 0;
    run(f, secs, (i) => {
      f.ctl.elev = clamp((Math.sin(g) * f.vel.length() - f.vel.y) * 0.15, -1, 1);
      if (i > 600) n1 = Math.max(n1, f.tel.rpm);
    });
    return { ias: f.tel.ias, n1 };
  };
  it('needs gear and flaps to slow down on the glide path', () => {
    const clean = glide(-3, 0, false, 0, 40).ias,
      dirty = glide(-3, 3, true, 0, 40).ias;
    expect(clean).toBeGreaterThan(180); // a clean airliner hardly slows on 3 degrees
    expect(dirty).toBeLessThan(160);
  });
  it('slows with the speed brake instead of waking the automatic power', () => {
    const r = glide(-3, 0, false, 1, 40);
    expect(r.ias).toBeLessThan(180);
    expect(r.n1).toBeLessThan(25);
  });
});

describe('A320 thrust levers with autothrust', () => {
  const cruise = (thr: number) => {
    const f = make();
    f.turbulence = 0;
    at(f, 900, 90);
    f.ctl.thr = 0.65;
    f.ap.athr = true;
    f.ap.spd = 175;
    f.step(DT);
    f.ctl.thr = thr;
    return f;
  };
  const level = (f: Airliner) => () => (f.ctl.elev = clamp(-f.vel.y * 0.1, -1, 1));
  it('holds the selected speed in the climb detent', () => {
    const f = cruise(0.65);
    run(f, 40, level(f));
    expect(Math.abs(f.tel.ias - 175)).toBeLessThan(6);
  });
  it('gives full thrust in TO/GA and goes back to the selected speed afterwards', () => {
    const f = cruise(1);
    run(f, 25, level(f));
    expect(f.tel.ias).toBeGreaterThan(220);
    expect(f.ap.athr).toBe(true);
    f.ctl.thr = 0.65;
    run(f, 12, level(f));
    expect(f.tel.rpm).toBeLessThan(30);
  });
  it('switches autothrust off when the levers are pulled to idle', () => {
    const f = cruise(0);
    run(f, 5, level(f));
    expect(f.ap.athr).toBe(false);
    expect(f.tel.rpm).toBeLessThan(40);
  });
});

describe('A320 systems', () => {
  it('starts from cold and dark, one switch at a time', () => {
    const f = make();
    f.coldAndDark();
    const s = f.sys,
      p = (id: Parameters<typeof s.press>[0]) => s.press(id, true);
    run(f, 1);
    expect(s.dc).toBe(false);
    p('bat1');
    p('bat2');
    run(f, 1);
    expect(s.dc && !s.ac).toBe(true);
    p('apumaster');
    p('apustart');
    run(f, 30);
    expect(s.apu).toBe(100);
    expect(s.ac).toBe(true);
    // no bleed air yet: the engine must not turn
    p('pumpL1');
    p('eng1');
    run(f, 5);
    expect(s.eng[0].n2).toBeLessThan(1);
    p('apubleed');
    run(f, 25);
    expect(s.eng[0].run).toBe(true);
    p('pumpR1');
    p('eng2');
    run(f, 25);
    expect(s.eng[1].run).toBe(true);
    expect(s.hyd.g).toBeGreaterThan(0.9);
    f.ctl.thr = 0.3;
    run(f, 8);
    expect(f.tel.rpm).toBeGreaterThan(45);
  });
  it('cutting fuel or pushing a fire button stops that engine only', () => {
    const f = make();
    f.sys.press('fire1', true);
    run(f, 1);
    expect(f.sys.eng.map((e) => e.run)).toEqual([false, true]);
    expect(f.running).toBe(true);
    expect(f.sys.ac).toBe(true); // the other generator carries on
  });
  it('without hydraulics the controls go weak', () => {
    const f = make();
    at(f, 3000, 130);
    for (const i of ['hydG', 'hydY', 'hydB', 'ptu'] as const) f.sys.press(i, false);
    run(f, 25);
    expect(f.sys.controls).toBeLessThan(0.2);
  });
});
void KT;

describe('autopilot knobs', () => {
  const plan = () => {
    const f = new Airliner(
      () => 0,
      () => false,
    );
    f.reset('final');
    f.route = { guide: { altFt: 3000, spd: 180, vs: 0 }, bankFor: () => 0 };
    f.ctl.flaps = 1;
    f.navOn(true);
    f.step(0.02);
    return f;
  };
  it('a turned knob takes over from the flight plan, a pushed one gives back', () => {
    const f = plan();
    f.turnKnob('spd', 5);
    const v = f.ap.spd;
    for (let i = 0; i < 50; i++) f.step(0.02);
    expect(f.ap.spd).toBe(v);
    f.turnKnob('hdg', 3);
    expect(f.ap.lat).toBe('HDG');
    f.turnKnob('alt', 30);
    expect(f.ap.ver).toBe('VS');
    expect(f.pushKnob('spd') && f.pushKnob('hdg') && f.pushKnob('alt')).toBe(true);
    expect([f.ap.own, f.ap.lat, f.ap.ver]).toEqual([false, 'NAV', 'PATH']);
  });
});
