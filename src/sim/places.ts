// Airports and regions. A region is one 82 km square of scenery in its own frame: origin at the centre of the main runway,
// -z along its landing direction. Every other runway in the square has a position and a rotation in that frame.
export type RegionId = 'ksba' | 'mumbai';
export type AirportId = 'ksba' | 'vabb' | 'vajj' | 'vanm';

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
  vajj: make({
    airport: 'vajj',
    region: 'mumbai',
    icao: 'VAJJ',
    name: 'Juhu',
    id: '08',
    back: '26',
    ident: 'PATH',
    freq: '---.--',
    len: 1130,
    width: 30,
    displaced: 98,
    x: 1102.5,
    z: -3243.88,
    rot: 2.978786,
    elev: 4,
    hdgMag: 80,
  }),
  vanm: make({
    airport: 'vanm',
    region: 'mumbai',
    icao: 'VANM',
    name: 'Navi Mumbai',
    id: '08',
    back: '26',
    ident: 'ILS08',
    freq: '---.--',
    len: 3702,
    width: 60,
    displaced: 0,
    x: -11824.05,
    z: 21025.78,
    rot: 3.023109,
    elev: 7,
    hdgMag: 82,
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
