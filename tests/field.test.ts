import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bearing, dist, Field, type FieldData, type Pt, turnTo } from '../src/sim/field';
import { type AirportId, AIRPORTS } from '../src/sim/places';

const load = (id: AirportId) =>
  new Field(
    id,
    JSON.parse(readFileSync(`public/scenery/${AIRPORTS[id].region}/fields/${id}.json`, 'utf8')) as FieldData,
  );
/** sharpest bend over 12 m, rad */
const bend = (p: Pt[]) => {
  let m = 0;
  for (let i = 3; i < p.length - 3; i++)
    m = Math.max(m, Math.abs(turnTo(bearing(p[i - 3], p[i]), bearing(p[i], p[i + 3]))));
  return m;
};

describe.each(Object.keys(AIRPORTS) as AirportId[])('%s on the ground', (id) => {
  const f = load(id);
  it('has stands that are clear of the runways', () => {
    expect(f.stands.length).toBeGreaterThan(0);
    for (const s of f.stands) expect(f.offRunway(...s.p[s.p.length - 1])).toBeGreaterThan(25);
  });
  it('leads from a stand to the start of the runway and back', () => {
    const r = f.rwy,
      need = Math.min(1600, r.len * 0.75);
    for (const pick of [0, 0.5, 0.99]) {
      const s = f.standFor(12, false, pick),
        out = f.leave(s, need);
      expect(out, `way out of ${s.ref}`).toBeTruthy();
      const end = out.p[out.p.length - 1],
        last = out.p[out.p.length - 4];
      expect(f.offRunway(...end)).toBeLessThan(0);
      expect(Math.abs(turnTo(bearing(last, end), r.rot))).toBeLessThan(0.2);
      const home = f.toStand(-r.len * 0.1, s);
      expect(home, `way in to ${s.ref}`).toBeTruthy();
      expect(dist(home.p[home.p.length - 1], s.p[s.p.length - 1])).toBeLessThan(2);
      expect(out.length).toBeLessThan(9000);
    }
  });
});

describe('airliner at the gate', () => {
  it.each(['klax', 'vabb', 'ksba', 'kbur', 'klgb', 'ksna'] as AirportId[])(
    '%s: pushed back with the nose towards the route',
    (id) => {
      const f = load(id),
        s = f.standFor(36, true, 0.3),
        b = f.pushback(s, 1600, 12.6);
      expect(b).toBeTruthy();
      const e = b.back,
        nose = bearing(e[e.length - 1], e[e.length - 5]),
        go = bearing(b.out.p[0], b.out.p[5]);
      expect(Math.abs(turnTo(nose, go))).toBeLessThan(0.5);
      expect(bend(b.out.p)).toBeLessThan(1.5);
    },
  );
});
