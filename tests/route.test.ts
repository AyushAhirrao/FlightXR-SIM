import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { Airliner } from '../src/sim/a320';
import { AutoFlight } from '../src/sim/autoflight';
import { Copilot } from '../src/sim/copilot';
import { Jet } from '../src/sim/f22';
import { Flight } from '../src/sim/flight';
import { type AirportId, AIRPORTS, airportsIn, fromRunway, RWY, toRunway, useAirport } from '../src/sim/places';
import { type CraftId, makePlan, NM } from '../src/sim/route';

const DT = 1 / 60;
/** Sea level, with each airfield at its own height. */
const ground = (x: number, z: number) => {
  let h = 0;
  for (const r of airportsIn('ksba')) {
    const d = Math.hypot(x - r.x, z - r.z);
    if (d < 6000) h = Math.max(h, r.elev * Math.min(1, (6000 - d) / 2500));
  }
  return h;
};
const LOG = process.env.LOG;
function trip(
  craft: CraftId,
  from: AirportId,
  to: AirportId,
  cruise: number,
  mode: 'fly' | 'assist' = 'fly',
  skipTo = 0,
  under = ground,
) {
  useAirport(from);
  const f =
    craft === 'a320'
      ? new Airliner(under, () => true)
      : craft === 'f22'
        ? new Jet(under, () => true)
        : new Flight(under, () => true);
  const nav = new AutoFlight(under),
    crew = new Copilot();
  const plan = makePlan(craft, from, to, cruise, under);
  nav.load(plan);
  f.reset('runway');
  crew.mode = mode;
  crew.reset();
  nav.crewFlies = true;
  if (skipTo) {
    nav.navigate(f);
    nav.skip(f, skipTo);
  }
  let touch = 0,
    maxX = 0,
    mins = 0;
  const said: string[] = [];
  for (let i = 0; i < 60 * 60 * 70 && !f.crashed; i++) {
    f.step(DT);
    for (const e of f.events) if (e.type === 'touchdown' && !touch) touch = e.vs * 196.85;
    f.events.length = 0;
    // released controls, as the input code leaves them
    f.ctl.ail = f.ctl.elev = f.ctl.rud = f.ctl.brakeL = f.ctl.brakeR = 0;
    nav.navigate(f);
    if (craft === 'a320') nav.flyLiner(f as Airliner, DT);
    else nav.fly(f, DT, craft);
    if (craft !== 'f22') {
      const a = crew.step(DT, f, craft, nav);
      if (a?.text) said.push(a.text);
      if (a?.flaps !== undefined) f.ctl.flaps = a.flaps;
      if (a?.gear !== undefined) f.ctl.gearDown = a.gear;
      if (a?.brake !== undefined) f.ctl.spoiler = a.brake;
    } else if (!f.onGround) f.ctl.gearDown = nav.stage === 'takeoff' ? f.tel.agl < 40 : nav.toGo < 9 * NM;
    if (nav.stage === 'cruise' || nav.stage === 'descent') maxX = Math.max(maxX, Math.abs(nav.guide.xtk));
    mins = i / 3600;
    if (LOG && i % (60 * 20) === 0)
      console.log(
        `${mins.toFixed(1)} ${nav.stage} ${nav.next.id} go ${(nav.toGo / NM).toFixed(1)} xtk ${nav.guide.xtk.toFixed(0)} alt ${f.tel.altFt.toFixed(0)}/${nav.guide.altFt.toFixed(0)} ias ${f.tel.ias.toFixed(0)}/${nav.guide.spd.toFixed(0)} vs ${f.tel.vsFpm.toFixed(0)} bank ${f.tel.bank.toFixed(0)} pitch ${f.tel.pitch.toFixed(0)} thr ${f.ctl.thr.toFixed(2)} fl ${f.ctl.flaps} ${craft === 'a320' ? (f as Airliner).ap.lat + (f as Airliner).ap.ver : ''}`,
      );
    if (nav.stage === 'landed' && f.tel.gs < 2) break;
  }
  const r = AIRPORTS[to],
    [u, v] = toRunway(r, f.pos.x, f.pos.z);
  if (LOG)
    console.log(
      plan.fixes.map((q) => `${q.id}@${(q.at / NM).toFixed(1)}:${q.alt}/${q.spd}`).join('  '),
      plan.minutes,
      plan.fuel,
      plan.warnings,
      { touch, u, v, mins, why: f.crashReason, said },
    );
  return { f, u, v, r, touch, mins, plan, said, maxX };
}
const landed = (t: ReturnType<typeof trip>) => {
  expect(t.f.crashReason).toBe('');
  expect(t.f.onGround).toBe(true);
  expect(Math.abs(t.u)).toBeLessThan(t.r.width / 2);
  expect(Math.abs(t.v)).toBeLessThan(t.r.len / 2);
  expect(t.touch).toBeGreaterThan(-500);
};
afterEach(() => useAirport('ksba'));

describe('flying a plan from one airport to another', () => {
  it('A320: Santa Barbara to Los Angeles, copilot flying', () => {
    const t = trip('a320', 'ksba', 'klax', 11000);
    landed(t);
    expect(t.said).toContain('Positive climb. Gear up.');
    expect(t.said).toContain('Landing checklist complete.');
    expect(Math.abs(t.mins - t.plan.minutes)).toBeLessThan(6);
  });
  it('A320: Los Angeles to Santa Barbara', () => landed(trip('a320', 'klax', 'ksba', 12000)));
  it('Cessna: Santa Barbara to Oxnard', () => landed(trip('c172', 'ksba', 'koxr', 4500)));
  it('Cessna: Santa Barbara to Santa Ynez', () => landed(trip('c172', 'ksba', 'kiza', 4500)));
  it('Cessna: a circuit', () => landed(trip('c172', 'ksba', 'ksba', 1500)));
  it('F-22: Santa Barbara to Los Angeles', () => landed(trip('f22', 'ksba', 'klax', 15000)));
  it('continues normally after skipping ahead', () => {
    for (const craft of ['a320', 'c172', 'f22'] as const) landed(trip(craft, 'ksba', 'klax', 9000, 'fly', 3));
  });
});

describe('standing on every runway', () => {
  for (const id of Object.keys(AIRPORTS) as AirportId[])
    for (const [name, make] of [
      [
        'Cessna',
        () =>
          new Flight(
            () => RWY.elev,
            () => true,
          ),
      ],
      [
        'F-22',
        () =>
          new Jet(
            () => RWY.elev,
            () => true,
          ),
      ],
      [
        'A320',
        () =>
          new Airliner(
            () => RWY.elev,
            () => true,
          ),
      ],
    ] as [string, () => Flight][])
      it(`${name} at ${id}: stays put, whatever the wind was before`, () => {
        useAirport('ksba');
        const f = make();
        f.wind.set(9, 0, -11); // a gusty day somewhere else
        useAirport(id);
        for (let round = 0; round < 2; round++) {
          f.reset('runway');
          expect(f.vel.length()).toBe(0);
          // the slowest pictures a headset may give
          for (let i = 0; i < 120; i++) {
            f.step(0.05);
            expect(f.crashed, f.crashReason).toBe(false);
            expect(Math.abs(f.tel.pitch)).toBeLessThan(5);
          }
          expect(f.vel.length()).toBeLessThan(0.3);
        }
      });
});

/** The baked ground itself, both squares. */
const real = (() => {
  const read = (file: string, n: number) => {
    const d = inflateSync(readFileSync(`public/scenery/ksba/${file}`)),
      h = new Float32Array(n * n);
    for (let j = 0; j < n; j++) {
      let v = 0;
      for (let i = 0; i < n; i++) {
        const k = j * n + i,
          q = (d[k] << 8) | d[k + n * n];
        v += (q >>> 1) ^ -(q & 1);
        h[k] = v / 4;
      }
    }
    return h;
  };
  const t = JSON.parse(readFileSync('public/scenery/ksba/ext/tiles.json', 'utf8')) as Record<string, number>,
    a = read('outer_h.z', 1281),
    b = read('ext/h.z', t.grid),
    at = (h: Float32Array, n: number, x: number, z: number) => {
      const u = x / 64 + (n - 1) / 2,
        v = z / 64 + (n - 1) / 2,
        i = Math.floor(u),
        j = Math.floor(v),
        fu = u - i,
        fv = v - j;
      if (i < 0 || j < 0 || i >= n - 1 || j >= n - 1) return 0;
      const k = j * n + i;
      return (h[k] * (1 - fu) + h[k + 1] * fu) * (1 - fv) + (h[k + n] * (1 - fu) + h[k + n + 1] * fu) * fv;
    };
  return (x: number, z: number) => (z > -40960 ? at(a, 1281, x, z) : at(b, t.grid, x - t.x, z - t.z));
})();

describe('over the real mountains', () => {
  it('every runway lies on level ground at its own height', () => {
    for (const r of airportsIn('ksba'))
      for (const v of [-0.5, -0.25, 0, 0.25, 0.5]) {
        const [x, z] = fromRunway(r, 0, r.len * v);
        expect(Math.abs(real(x, z) - r.elev), `${r.name} at ${v}`).toBeLessThan(r.airport === 'ksba' ? 9 : 2.5);
      }
  });
  for (const [craft, from, to, ft] of [
    ['a320', 'ksba', 'kpmd', 15000],
    ['a320', 'klax', 'klgb', 6000],
    ['a320', 'ksba', 'ksna', 13000],
    ['a320', 'kpmd', 'kbur', 12000],
    ['c172', 'ksba', 'kcma', 4500],
    ['c172', 'ksmo', 'kvny', 4500],
    ['c172', 'kvny', 'ksmo', 4500],
    ['f22', 'klgb', 'kpmd', 15000],
  ] as [CraftId, AirportId, AirportId, number][])
    it(`${craft}: ${from} to ${to}`, () => landed(trip(craft, from, to, ft, 'fly', 0, real)));
});
