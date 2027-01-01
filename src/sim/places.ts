// Airports and regions. A region is one 82 km square of scenery in its own frame: origin at the centre of the main runway,
// -z along its landing direction. Every other runway in the square has a position and a rotation in that frame.
export type RegionId = 'ksba' | 'mumbai';
export type AirportId =
  'ksba' | 'koxr' | 'klax' | 'kiza' | 'kcma' | 'kvny' | 'kbur' | 'ksmo' | 'klgb' | 'ksna' | 'kpmd' | 'vabb';

export interface Runway {
  airport: AirportId;
  region: RegionId;
  icao: string;
  name: string;
  /** landing direction and its reverse */
  id: string;
  back: string;
  /** localizer identifier and frequency, where published */
  ident: string;
  freq: string;
  len: number;
  width: number;
  /** landing threshold moved in from the runway end, m */
  displaced: number;
  /** centre in the region frame, and heading relative to -z, clockwise, rad */
  x: number;
  z: number;
  rot: number;
  elev: number;
  hdgMag: number;
  gsAngle: number;
  // along the runway from its centre, positive towards the approach
  startZ: number;
  thrZ: number;
  endZ: number;
  tdzZ: number;
  locZ: number;
}
type Base = Omit<Runway, 'startZ' | 'thrZ' | 'endZ' | 'tdzZ' | 'locZ' | 'gsAngle'>;
const make = (b: Base): Runway => {
  const h = b.len / 2;
  return {
    ...b,
    gsAngle: 3,
    startZ: h - 40,
    thrZ: h - b.displaced,
    endZ: -h,
    tdzZ: h - b.displaced - Math.min(300, b.len * 0.2),
    locZ: -h - 310,
  };
};

const D2R = Math.PI / 180;
/** Centre of each region's frame, metres per degree there, and true heading of its -z axis: same numbers as tools/geo.py. */
const GEO: Record<RegionId, { lat: number; lon: number; mlat: number; mlon: number; hdg: number }> = {
  ksba: {
    lat: 34.4277165,
    lon: -119.8446315,
    mlat: 110925,
    mlon: 111320 * Math.cos(34.4277165 * D2R) * 1.0017,
    hdg: 88.56411162 * D2R,
  },
  mumbai: { lat: 19.0886468, lon: 72.86418435, mlat: 110692.8, mlon: 105378.6, hdg: 269.157 * D2R },
};
/** Origin, scale and heading of a region's frame. */
export const geoOf = (r: RegionId) => GEO[r];
/** Latitude and longitude to the region's frame. */
export function fromLatLon(region: RegionId, lat: number, lon: number): [x: number, z: number] {
  const g = GEO[region],
    e = (lon - g.lon) * g.mlon,
    n = (lat - g.lat) * g.mlat;
  return [e * Math.cos(g.hdg) - n * Math.sin(g.hdg), -(e * Math.sin(g.hdg) + n * Math.cos(g.hdg))];
}
/** And back. */
export function toLatLon(region: RegionId, x: number, z: number): [lat: number, lon: number] {
  const g = GEO[region],
    c = Math.cos(g.hdg),
    s = Math.sin(g.hdg);
  return [g.lat + (-x * s - z * c) / g.mlat, g.lon + (x * c - z * s) / g.mlon];
}
/** Runway from its two ends, the landing end first (OurAirports). */
function fromEnds(b: Omit<Base, 'x' | 'z' | 'rot' | 'len' | 'hdgMag'>, a: [number, number], c: [number, number]) {
  const [x0, z0] = fromLatLon(b.region, ...a),
    [x1, z1] = fromLatLon(b.region, ...c),
    rot = Math.atan2(x1 - x0, -(z1 - z0));
  return make({
    ...b,
    x: (x0 + x1) / 2,
    z: (z0 + z1) / 2,
    rot,
    len: Math.hypot(x1 - x0, z1 - z0),
    hdgMag: (((77 + rot / D2R) % 360) + 360) % 360,
  });
}

/** KSBA: OurAirports. Mumbai: OpenStreetMap geometry; positions as computed by tools/bake_mumbai.py. */
export const AIRPORTS: Record<AirportId, Runway> = {
  ksba: {
    airport: 'ksba',
    region: 'ksba',
    icao: 'KSBA',
    name: 'Santa Barbara',
    id: '07',
    back: '25',
    ident: 'ISBA',
    freq: '110.30',
    len: 1843,
    width: 45.7,
    displaced: 0,
    x: 0,
    z: 0,
    rot: 0,
    elev: 3,
    hdgMag: 77, // true 88.6, variation 11.5 E
    gsAngle: 3,
    startZ: 881,
    thrZ: 921,
    endZ: -921,
    tdzZ: 621,
    locZ: -1230,
  },
  koxr: fromEnds(
    {
      airport: 'koxr',
      region: 'ksba',
      icao: 'KOXR',
      name: 'Oxnard',
      id: '25',
      back: '07',
      ident: 'IOXR',
      freq: '108.70',
      width: 30.5,
      displaced: 137,
      elev: 12,
    },
    [34.200744, -119.197409],
    [34.200891, -119.217102],
  ),
  klax: fromEnds(
    {
      airport: 'klax',
      region: 'ksba',
      icao: 'KLAX',
      name: 'Los Angeles',
      id: '25L',
      back: '07R',
      ident: 'ILAX',
      freq: '109.90',
      width: 61,
      displaced: 0,
      elev: 32,
    },
    [33.937371, -118.3827],
    [33.933659, -118.419074],
  ),
  kiza: fromEnds(
    {
      airport: 'kiza',
      region: 'ksba',
      icao: 'KIZA',
      name: 'Santa Ynez',
      id: '08',
      back: '26',
      ident: 'PATH',
      freq: '---.--',
      width: 23,
      displaced: 0,
      elev: 202,
    },
    [34.60739899, -120.0800018],
    [34.60630035, -120.0709991],
  ),
  kcma: fromEnds(
    {
      airport: 'kcma',
      region: 'ksba',
      icao: 'KCMA',
      name: 'Camarillo',
      id: '26',
      back: '08',
      ident: 'PATH',
      freq: '---.--',
      width: 46,
      displaced: 0,
      elev: 23,
    },
    [34.213677, -119.084411],
    [34.213839, -119.104297],
  ),
  kvny: fromEnds(
    {
      airport: 'kvny',
      region: 'ksba',
      icao: 'KVNY',
      name: 'Van Nuys',
      id: '16R',
      back: '34L',
      ident: 'IVNY',
      freq: '111.30',
      width: 46,
      displaced: 436,
      elev: 238,
    },
    [34.218915, -118.491258],
    [34.197001, -118.489186],
  ),
  kbur: fromEnds(
    {
      airport: 'kbur',
      region: 'ksba',
      icao: 'KBUR',
      name: 'Burbank',
      id: '08',
      back: '26',
      ident: 'IBUR',
      freq: '109.50',
      width: 46,
      displaced: 0,
      elev: 226,
    },
    [34.197918, -118.369165],
    [34.197654, -118.349982],
  ),
  ksmo: fromEnds(
    {
      airport: 'ksmo',
      region: 'ksba',
      icao: 'KSMO',
      name: 'Santa Monica',
      id: '21',
      back: '03',
      ident: 'PATH',
      freq: '---.--',
      width: 46,
      displaced: 0,
      elev: 50,
    },
    [34.019252, -118.447272],
    [34.012371, -118.455409],
  ),
  klgb: fromEnds(
    {
      airport: 'klgb',
      region: 'ksba',
      icao: 'KLGB',
      name: 'Long Beach',
      id: '30',
      back: '12',
      ident: 'ILGB',
      freq: '110.30',
      width: 61,
      displaced: 610,
      elev: 14,
    },
    [33.80687, -118.13816],
    [33.826209, -118.161553],
  ),
  ksna: fromEnds(
    {
      airport: 'ksna',
      region: 'ksba',
      icao: 'KSNA',
      name: 'Orange County',
      id: '20R',
      back: '02L',
      ident: 'ISNA',
      freq: '111.75',
      width: 46,
      displaced: 0,
      elev: 15,
    },
    [33.681655, -117.86508],
    [33.667812, -117.873852],
  ),
  kpmd: fromEnds(
    {
      airport: 'kpmd',
      region: 'ksba',
      icao: 'KPMD',
      name: 'Palmdale',
      id: '25',
      back: '07',
      ident: 'IPMD',
      freq: '110.70',
      width: 61,
      displaced: 0,
      elev: 770,
    },
    [34.632775, -118.073262],
    [34.6306, -118.112999],
  ),
  vabb: make({
    airport: 'vabb',
    region: 'mumbai',
    icao: 'VABB',
    name: 'Mumbai',
    id: '27',
    back: '09',
    ident: 'ILS27',
    freq: '---.--',
    len: 3475,
    width: 60,
    displaced: 485,
    x: 0,
    z: 0,
    rot: 0,
    elev: 8,
    hdgMag: 269,
  }),
};

/** Magnetic heading of -z in each region. */
const FRAME: Record<RegionId, number> = { ksba: 77, mumbai: 269 };

/** The runway in use: where flights start and what the ILS points at. One object, updated in place. */
export const RWY: Runway = { ...AIRPORTS.ksba };
export const frame = { region: 'ksba' as RegionId, hdgMag: FRAME.ksba };

export function useAirport(id: AirportId) {
  Object.assign(RWY, AIRPORTS[id]);
  frame.region = RWY.region;
  frame.hdgMag = FRAME[RWY.region];
}
/** Other paved strips, as rectangles around an airport's runway centre: across from / to, along from / to. */
export const APRONS: Partial<Record<AirportId, [number, number, number, number][]>> = {
  klax: [[-1900, 330, -2200, 2200]],
  koxr: [[-150, -60, -900, 900]],
  kiza: [[40, 110, -420, 420]],
};
export const airportsIn = (r: RegionId) => Object.values(AIRPORTS).filter((a) => a.region === r);

/** Position along (v, positive towards the approach) and across (u, positive right of landing) a runway. */
export function toRunway(r: Runway, x: number, z: number): [u: number, v: number] {
  const c = Math.cos(r.rot),
    s = Math.sin(r.rot);
  return [(x - r.x) * c + (z - r.z) * s, -(x - r.x) * s + (z - r.z) * c];
}
export function fromRunway(r: Runway, u: number, v: number): [x: number, z: number] {
  const c = Math.cos(r.rot),
    s = Math.sin(r.rot);
  return [r.x + u * c - v * s, r.z + u * s + v * c];
}
