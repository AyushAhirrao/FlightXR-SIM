import { afterEach, describe, expect, it } from 'vitest';
import { Airliner } from '../src/sim/a320';
import { AutoFlight } from '../src/sim/autoflight';
import { Copilot } from '../src/sim/copilot';
import { Jet } from '../src/sim/f22';
import { Flight } from '../src/sim/flight';
import { type AirportId, AIRPORTS, airportsIn, RWY, toRunway, useAirport } from '../src/sim/places';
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
) {
  useAirport(from);
  const f =
    craft === 'a320'
      ? new Airliner(ground, () => true)
      : craft === 'f22'
        ? new Jet(ground, () => true)
        : new Flight(ground, () => true);
  const nav = new AutoFlight(ground),
    crew = new Copilot();
  const plan = makePlan(craft, from, to, cruise, ground);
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
