// What time it really is somewhere: the height of the sun from the date and the place, without asking anybody.
import { AIRPORTS, type AirportId, type RegionId, toLatLon } from './places';

export type Hour = 'morning' | 'day' | 'evening' | 'night';
const D = Math.PI / 180,
  ZONE: Record<RegionId, string> = { ksba: 'America/Los_Angeles', mumbai: 'Asia/Kolkata' };

/** Height of the sun in degrees (right to about half a degree), and whether it is still rising. */
export function sunAt(now: Date, lat: number, lon: number): { elev: number; rising: boolean } {
  // the Astronomical Almanac's short formulas; days since noon of 1 January 2000
  const n = now.getTime() / 86400000 - 10957.5,
    g = (357.528 + 0.9856003 * n) * D,
    l = (280.46 + 0.9856474 * n + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * D,
    tilt = 23.439 * D,
    ra = Math.atan2(Math.cos(tilt) * Math.sin(l), Math.cos(l)),
    dec = Math.asin(Math.sin(tilt) * Math.sin(l)),
    sidereal = (280.46062 + 360.98564737 * n + lon) * D,
    // 0 when the sun is highest, positive in the afternoon
    h = Math.atan2(Math.sin(sidereal - ra), Math.cos(sidereal - ra));
  return {
    elev: Math.asin(Math.sin(lat * D) * Math.sin(dec) + Math.cos(lat * D) * Math.cos(dec) * Math.cos(h)) / D,
    rising: h < 0,
  };
}
/** Which of the four kinds of light it is there. Dusk lasts until the sun is 5 degrees below the horizon. */
export function hourAt(now: Date, lat: number, lon: number): Hour {
  const { elev, rising } = sunAt(now, lat, lon);
  return elev < -5 ? 'night' : elev > 13 ? 'day' : rising ? 'morning' : 'evening';
}
export function hourAtAirport(id: AirportId, now = new Date()): Hour {
  const a = AIRPORTS[id];
  return hourAt(now, ...toLatLon(a.region, a.x, a.z));
}
/** The clock on the wall there, such as 21:05. */
export const clockIn = (region: RegionId, now = new Date()) =>
  now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: ZONE[region] });
