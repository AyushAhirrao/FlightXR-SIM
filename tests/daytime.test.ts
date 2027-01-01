import { describe, expect, it } from 'vitest';
import { clockIn, hourAt, hourAtAirport, sunAt } from '../src/sim/daytime';
import { AIRPORTS, fromLatLon, toLatLon } from '../src/sim/places';

const at = (s: string) => new Date(s);
describe('time of day', () => {
  it('knows the height of the sun', () => {
    // equinox noon at the equator, and midsummer and midwinter noon in Santa Barbara
    expect(sunAt(at('2026-03-20T12:07:00Z'), 0, 0).elev).toBeGreaterThan(89);
    expect(sunAt(at('2026-06-21T20:01:00Z'), 34.43, -119.84).elev).toBeCloseTo(79, 0);
    expect(sunAt(at('2026-12-21T19:57:00Z'), 34.43, -119.84).elev).toBeCloseTo(32.1, 0);
  });
  it('has sunrise and sunset in Santa Barbara at the right minute', () => {
    // 1 January 2027: sun up at 7:06, down at 17:00, Pacific time (upper edge, with refraction: -0.83 degrees)
    expect(sunAt(at('2027-01-01T15:06:00Z'), 34.43, -119.84).elev).toBeCloseTo(-0.83, 0);
    expect(sunAt(at('2027-01-02T01:00:00Z'), 34.43, -119.84).elev).toBeCloseTo(-0.83, 0);
  });
  it('is night in California while it is day in Mumbai', () => {
    const now = at('2027-01-02T08:00:00Z');
    expect(hourAtAirport('ksba', now)).toBe('night');
    expect(hourAtAirport('klax', now)).toBe('night');
    expect(hourAtAirport('vabb', now)).toBe('day');
    expect(clockIn('ksba', now)).toBe('00:00');
    expect(clockIn('mumbai', now)).toBe('13:30');
  });
  it('goes through the day in order, once', () => {
    const seen: string[] = [];
    for (let m = 0; m < 1440; m += 5) {
      const h = hourAt(new Date(at('2027-01-02T08:00:00Z').getTime() + m * 60000), 34.43, -119.84);
      if (h !== seen[seen.length - 1]) seen.push(h);
    }
    expect(seen).toEqual(['night', 'morning', 'day', 'evening', 'night']);
  });
  it('turns places on the map back into latitude and longitude', () => {
    for (const r of ['ksba', 'mumbai'] as const) {
      const [lat, lon] = toLatLon(r, ...fromLatLon(r, 19.5, 72.1));
      expect(lat).toBeCloseTo(19.5, 6);
      expect(lon).toBeCloseTo(72.1, 6);
    }
    const a = AIRPORTS.klax,
      [lat, lon] = toLatLon(a.region, a.x, a.z);
    expect(lat).toBeCloseTo(33.94, 1);
    expect(lon).toBeCloseTo(-118.4, 1);
  });
});
