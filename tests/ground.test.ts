import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Airliner } from '../src/sim/a320';
import { Jet } from '../src/sim/f22';
import { dist, Field, type FieldData } from '../src/sim/field';
import { Flight } from '../src/sim/flight';
import { type GroundEvent, GroundOps, WHEELS } from '../src/sim/ground';
import { type AirportId, AIRPORTS, fromRunway, useAirport } from '../src/sim/places';

const fields = new Map<AirportId, Field>();
const load = (id: AirportId) => {
  if (!fields.has(id))
    fields.set(
      id,
      new Field(
        id,
        JSON.parse(readFileSync(`public/scenery/${AIRPORTS[id].region}/fields/${id}.json`, 'utf8')) as FieldData,
      ),
    );
  return fields.get(id);
};
const DT = 1 / 30;
/** Runs until the phase is over; worst distance beside the line once under way, and what was said. */
function run(g: GroundOps, f: Flight, until: (g: GroundOps) => boolean, secs: number) {
  const said: GroundEvent[] = [];
  let worst = 0,
    t = 0;
  for (; t < secs && !until(g); t += DT) {
    f.step(DT);
    const e = g.step(DT, f);
    if (e) said.push(e);
    if (/taxi/.test(g.phase) && g.along > 15) worst = Math.max(worst, g.xtk);
    if (f.crashed) throw new Error(f.crashReason);
  }
  return { worst, t, said };
}

describe.each(['ksba', 'klax', 'kbur', 'klgb', 'ksna', 'vabb', 'kpmd'] as AirportId[])('A320 at %s', (id) => {
  it('is pushed back, starts its engines, taxies to the runway by itself, and parks at a stand after landing', () => {
    useAirport(id);
    const F = load(id),
      y = AIRPORTS[id].elev,
      f = new Airliner(
        () => y,
        (x, z) => F.paved(x, z),
      ),
      g = new GroundOps();
    for (const pick of [0.2, 0.7]) {
      expect(g.park(F, f, 'a320', pick)).toBe(true);
      expect(f.running).toBe(false);
      g.auto = true;
      g.leave(f);
      const push = run(g, f, (q) => q.phase !== 'push', 180);
      expect(g.phase).toBe('taxi');
      expect(f.running).toBe(true);
      expect(push.t).toBeLessThan(200);
      const out = run(g, f, (q) => q.phase !== 'taxi', 1500);
      expect(g.phase, `${g.stand.ref}: stuck ${g.left.toFixed(0)} m before the end, ${g.xtk.toFixed(1)} m off`).toBe(
        'ready',
      );
      expect(out.worst).toBeLessThan(9);
      expect(Math.abs(f.tel.locDeg)).toBeLessThan(3);

      // rolling out after a landing
      f.reset('runway');
      const r = F.rwy,
        [x, z] = fromRunway(r, 0, -r.len * 0.12);
      f.placeAt(x, z, r.rot);
      f.ctl.park = false;
      f.sys.sw.park = 0;
      f.vel.set(Math.sin(r.rot) * 14, 0, -Math.cos(r.rot) * 14);
      f.step(DT);
      expect(g.arrive(F, f, 'a320', () => false)).toBe(true);
      g.auto = true;
      const home = run(g, f, (q) => q.phase === 'parked' || q.phase === 'off', 1500);
      expect(g.phase, `stuck ${g.left.toFixed(0)} m before the stand`).toBe('parked');
      expect(home.worst).toBeLessThan(12);
      expect(Math.abs(g.stop)).toBeLessThan(4);
      run(g, f, (q) => q.bridge >= 1, 40);
      expect(f.running).toBe(false);
      expect(dist([f.pos.x, f.pos.z], g.stand.p[g.stand.p.length - 1])).toBeLessThan(WHEELS.a320.nose + 4);
    }
  }, 60000);
});

describe.each(Object.keys(AIRPORTS) as AirportId[])('light aircraft and fighter at %s', (id) => {
  it('taxi from their stand to the runway', () => {
    useAirport(id);
    const F = load(id),
      y = AIRPORTS[id].elev;
    for (const [craft, f] of [
      [
        'c172',
        new Flight(
          () => y,
          (x, z) => F.paved(x, z),
        ),
      ],
      [
        'f22',
        new Jet(
          () => y,
          (x, z) => F.paved(x, z),
        ),
      ],
    ] as const) {
      f.turbulence = 0;
      const g = new GroundOps();
      expect(g.park(F, f, craft, 0.4)).toBe(true);
      g.auto = true;
      g.leave(f);
      const out = run(g, f, (q) => q.phase !== 'taxi', 1800);
      expect(
        g.phase,
        `${craft}: stuck ${g.left.toFixed(0)} m before the end, ${g.xtk.toFixed(1)} m off, ${f.tel.gs.toFixed(1)} kt`,
      ).toBe('ready');
      expect(out.worst, `${craft} beside the line`).toBeLessThan(8);
    }
  }, 60000);
});
