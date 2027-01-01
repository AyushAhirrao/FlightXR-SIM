// The weather outside right now, from Open-Meteo (free for non-commercial use, CC BY 4.0). One small request at the start of a
// flight; without an answer within a few seconds the flight simply has an ordinary breezy day.
import { AIRPORTS, type AirportId, geoOf } from '../sim/places';
import type { Cover } from './mood';

export interface Now {
  /** wind over the ground in the region's frame, m/s */
  wind: [x: number, z: number];
  /** rough air, 1 = ordinary */
  rough: number;
  clouds: Cover;
  /** haze density for the fog, and how grey the sky is, 0..1 */
  haze: number;
  grey: number;
  /** in words, for the pilot */
  text: string;
}
interface Reply {
  current?: {
    wind_speed_10m?: number;
    wind_direction_10m?: number;
    wind_gusts_10m?: number;
    cloud_cover?: number;
    visibility?: number;
    temperature_2m?: number;
  };
}
const D = Math.PI / 180;
const kept = new Map<AirportId, { at: number; now: Now }>();

/** Turn a report into what the simulator needs. The runway in use is fixed, so strong tail and cross winds are softened. */
export function understand(c: Reply['current'], id: AirportId): Now {
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d),
    speed = Math.min(18, Math.max(0, num(c?.wind_speed_10m, 3))),
    from = num(c?.wind_direction_10m, 0),
    gust = Math.max(speed, num(c?.wind_gusts_10m, speed * 1.3)),
    cover = num(c?.cloud_cover, 30),
    vis = Math.min(60000, Math.max(1500, num(c?.visibility, 30000))),
    r = AIRPORTS[id],
    // towards where it blows, in the region's frame: -z lies at the frame's true heading
    to = (from + 180) * D - geoOf(r.region).hdg,
    x = Math.sin(to) * speed,
    z = -Math.cos(to) * speed,
    // along the landing direction (positive: from behind) and across it
    ax = Math.sin(r.rot),
    az = -Math.cos(r.rot),
    tail = Math.min(2.5, x * ax + z * az),
    side = Math.max(-9, Math.min(9, x * -az + z * ax));
  return {
    wind: [tail * ax - side * az, tail * az + side * ax],
    rough: Math.min(2.4, 0.25 + speed * 0.09 + (gust - speed) * 0.16),
    clouds: cover < 12 ? 'clear' : cover < 55 ? 'few' : 'many',
    // the fog formula leaves 5 % of the picture at the distance that can be seen
    haze: Math.min(0.0004, Math.max(0.00002, 1.73 / (vis * 2.2))),
    grey: Math.min(1, Math.max(0, (cover - 72) / 26)),
    text: `Wind ${String(Math.round(from / 10) * 10 || 360).padStart(3, '0')}° ${Math.round(speed * 1.944)} kt  ·  ${
      vis >= 9900 ? 'good visibility' : `visibility ${(vis / 1000).toFixed(1)} km`
    }${c?.temperature_2m === undefined ? '' : `  ·  ${Math.round(c.temperature_2m)}°C`}`,
  };
}
/** Weather at an airport now, or null. Asked once in 20 minutes at most. */
export async function weatherAt(id: AirportId): Promise<Now | null> {
  const old = kept.get(id);
  if (old && Date.now() - old.at < 1.2e6) return old.now;
  const g = geoOf(AIRPORTS[id].region),
    a = AIRPORTS[id],
    c = Math.cos(g.hdg),
    s = Math.sin(g.hdg),
    lat = g.lat + (-a.x * s - a.z * c) / g.mlat,
    lon = g.lon + (a.x * c - a.z * s) / g.mlon;
  try {
    const r = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&current=wind_speed_10m,wind_direction_10m,wind_gusts_10m,cloud_cover,visibility,temperature_2m&wind_speed_unit=ms`,
      { signal: AbortSignal.timeout(4500) },
    );
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const now = understand(((await r.json()) as Reply).current, id);
    kept.set(id, { at: Date.now(), now });
    return now;
  } catch (e) {
    console.warn('weather', (e as Error).message);
    return null;
  }
}
