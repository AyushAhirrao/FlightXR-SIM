// Flight planning: departure, real radio beacons on the way, an arrival pattern that ends on the runway's centre line, and
// an altitude and speed for every point. Distances are metres along the ground, altitudes feet, speeds knots.
import { type AirportId, AIRPORTS, fromLatLon, fromRunway, type RegionId, type Runway, toRunway } from './places';

export type CraftId = 'c172' | 'f22' | 'a320';
export const NM = 1852;
export const FT_M = 0.3048;

/** VOR stations (OurAirports, public domain). */
const BEACONS: { id: string; name: string; region: RegionId; lat: number; lon: number }[] = [
  { id: 'GVO', name: 'Gaviota', region: 'ksba', lat: 34.5313, lon: -120.0911 },
  { id: 'RZS', name: 'San Marcus', region: 'ksba', lat: 34.5095, lon: -119.771 },
  { id: 'VTU', name: 'Ventura', region: 'ksba', lat: 34.1151, lon: -119.049 },
  { id: 'CMA', name: 'Camarillo', region: 'ksba', lat: 34.2125, lon: -119.094 },
  { id: 'FIM', name: 'Fillmore', region: 'ksba', lat: 34.3567, lon: -118.881 },
  { id: 'VNY', name: 'Van Nuys', region: 'ksba', lat: 34.2234, lon: -118.492 },
  { id: 'SMO', name: 'Santa Monica', region: 'ksba', lat: 34.0102, lon: -118.457 },
  { id: 'LAX', name: 'Los Angeles', region: 'ksba', lat: 33.9331, lon: -118.432 },
  { id: 'SLI', name: 'Seal Beach', region: 'ksba', lat: 33.7833, lon: -118.055 },
  { id: 'PMD', name: 'Palmdale', region: 'ksba', lat: 34.6314, lon: -118.064 },
];
export const beaconsIn = (region: RegionId) =>
  BEACONS.filter((b) => b.region === region).map((b) => {
    const [x, z] = fromLatLon(region, b.lat, b.lon);
    return { ...b, x, z };
  });

/** What the planner needs to know about each aircraft. */
export interface Performance {
  cruiseFt: [min: number, usual: number, max: number];
  climb: number; // kt
  cruise: number;
  descent: number;
  approach: number; // speed at the start of the final approach
  final: number;
  climbFpm: number;
  /** distance of the point where the final approach is joined, NM, and its height above the runway, ft */
  join: number;
  joinFt: number;
  /** sideways distance of the downwind leg, NM */
  side: number;
  /** descent gradient, ft per NM, and the level stretch before the final approach where the aircraft slows down, NM */
  grad: number;
  slow: number;
  bank: number; // deg
  minRunway: number; // m
  /** fuel per hour in cruise and extra for take-off and climb, in `unit` */
  burn: number;
  extra: number;
  reserve: number;
  unit: string;
  v: [name: string, kt: number][];
  takeoffFlaps: string;
  landingFlaps: string;
}
export const PERF: Record<CraftId, Performance> = {
  c172: {
    cruiseFt: [1500, 4500, 9500],
    climb: 78,
    cruise: 108,
    descent: 105,
    approach: 80,
    final: 66,
    climbFpm: 600,
    join: 5.5,
    joinFt: 1500,
    side: 2,
    grad: 290,
    slow: 0.5,
    bank: 20,
    minRunway: 500,
    burn: 34,
    extra: 4,
    reserve: 25,
    unit: 'L',
    v: [
      ['Lift off', 55],
      ['Climb', 74],
      ['Final', 65],
    ],
    takeoffFlaps: '10°',
    landingFlaps: '30°',
  },
  f22: {
    cruiseFt: [3000, 15000, 40000],
    climb: 330,
    cruise: 380,
    descent: 300,
    approach: 200,
    final: 145,
    climbFpm: 6000,
    join: 10,
    joinFt: 2900,
    side: 5,
    grad: 330,
    slow: 6,
    bank: 40,
    minRunway: 1400,
    burn: 4200,
    extra: 400,
    reserve: 900,
    unit: 'kg',
    v: [
      ['Lift off', 140],
      ['Climb', 330],
      ['Final', 145],
    ],
    takeoffFlaps: 'automatic',
    landingFlaps: 'automatic',
  },
  a320: {
    cruiseFt: [3000, 11000, 37000],
    climb: 250,
    cruise: 290,
    descent: 250,
    approach: 185,
    final: 140,
    climbFpm: 2300,
    join: 11,
    joinFt: 3000,
    side: 5,
    grad: 250,
    slow: 9,
    bank: 25,
    minRunway: 1600,
    burn: 2500,
    extra: 900,
    reserve: 1800,
    unit: 'kg',
    v: [
      ['V1', 135],
      ['Lift off (VR)', 140],
      ['Final (VAPP)', 140],
    ],
    takeoffFlaps: '2',
    landingFlaps: 'FULL',
  },
};

export type FixKind = 'departure' | 'climb' | 'beacon' | 'arrival' | 'final' | 'runway';
export interface Fix {
  id: string;
  name: string;
  kind: FixKind;
  x: number;
  z: number;
  /** planned altitude, ft above sea level, and speed */
  alt: number;
  spd: number;
  /** metres flown from the start to this point */
  at: number;
}
export interface Plan {
  craft: CraftId;
  from: AirportId;
  to: AirportId;
  cruiseFt: number;
  fixes: Fix[];
  /** metres */
  length: number;
  minutes: number;
  fuel: number;
  /** highest ground on the way, ft */
  ground: number;
  warnings: string[];
}
type HeightFn = (x: number, z: number) => number;

const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

/** Beacons worth flying over: little detour, well spaced, in order. */
function between(a: { x: number; z: number }, b: { x: number; z: number }, region: RegionId) {
  const direct = dist(a, b),
    out: { id: string; name: string; x: number; z: number; t: number }[] = [];
  if (direct < 20 * NM) return out;
  const near = beaconsIn(region)
    .map((f) => ({
      ...f,
      detour: dist(a, f) + dist(f, b) - direct,
      t: ((f.x - a.x) * (b.x - a.x) + (f.z - a.z) * (b.z - a.z)) / (direct * direct),
    }))
    .filter((f) => f.t > 0.12 && f.t < 0.97 && f.detour < direct * 0.05)
    .sort((p, q) => p.detour - q.detour);
  for (const f of near) if (out.every((o) => Math.abs(o.t - f.t) * direct > 11 * NM)) out.push(f);
  return out.sort((p, q) => p.t - q.t);
}

/** Points that lead from the last beacon to the final approach, on the side with the lower ground. */
function arrival(from: { x: number; z: number }, r: Runway, p: Performance, height: HeightFn) {
  const [u, v] = toRunway(r, from.x, from.z),
    far = p.join * NM + r.thrZ,
    side = p.side * NM,
    pt = (id: string, name: string, a: number, b: number) => {
      const [x, z] = fromRunway(r, a, b);
      return { id, name, x, z };
    };
  // already out on the approach side: go straight to the joining point
  if (v > far * 0.9 && Math.abs(u) < (v - far * 0.6) * 1.2 + side) return [];
  const highest = (s: number) => {
    let h = 0;
    for (let k = 0; k <= 10; k++) h = Math.max(h, height(...fromRunway(r, s * side, (far * k) / 10)));
    return h;
  };
  const l = highest(-1),
    q = highest(1),
    s = Math.abs(l - q) > 180 ? (l < q ? -1 : 1) : u < 0 ? -1 : 1;
  const out = [];
  if (v < far * 0.25) out.push(pt('ABEAM', 'Downwind, abeam the runway', s * side, 0));
  out.push(pt('DWIND', 'End of downwind', s * side, far + 0.6 * side));
  return out;
}

export function makePlan(craft: CraftId, from: AirportId, to: AirportId, cruiseFt: number, height: HeightFn): Plan {
  const p = PERF[craft],
    A = AIRPORTS[from],
    B = AIRPORTS[to],
    loop = from === to,
    warnings: string[] = [];
  const raw: Omit<Fix, 'alt' | 'spd' | 'at'>[] = [];
  raw.push({ id: `${A.icao}`, name: `${A.name}, runway ${A.id}`, kind: 'departure', x: A.x, z: A.z });
  const out = (craft === 'c172' ? (loop ? 1.2 : 2) : 4) * NM,
    [dx, dz] = fromRunway(A, 0, A.endZ - out);
  raw.push({ id: 'DEP', name: 'Straight ahead after take-off', kind: 'climb', x: dx, z: dz });
  const start = raw[1];
  if (!loop)
    for (const b of between(start, B, A.region))
      raw.push({ id: b.id, name: `${b.name} beacon`, kind: 'beacon', x: b.x, z: b.z });
  for (const f of arrival(raw[raw.length - 1], B, p, height)) raw.push({ ...f, kind: 'arrival' });
  const [jx, jz] = fromRunway(B, 0, B.thrZ + p.join * NM),
    fin = p.join * 0.45,
    [fx, fz] = fromRunway(B, 0, B.thrZ + fin * NM);
  raw.push({ id: 'JOIN', name: 'Lined up with the runway', kind: 'final', x: jx, z: jz });
  raw.push({ id: 'FINAL', name: 'Ready to land', kind: 'final', x: fx, z: fz });
  const [tx, tz] = fromRunway(B, 0, B.tdzZ);
  raw.push({ id: `RW${B.id}`, name: `${B.name}, runway ${B.id}`, kind: 'runway', x: tx, z: tz });

  let at = 0;
  const fixes: Fix[] = raw.map((f, i) => {
    if (i) at += dist(raw[i - 1], f);
    return { ...f, at, alt: 0, spd: 0 };
  });
  const length = at,
    join = fixes[fixes.length - 3 + (fixes.length > 2 ? 0 : 0)];
  // ground below the way there
  let ground = 0;
  for (let i = 1; i < fixes.length - 2; i++) {
    const a = fixes[i - 1],
      b = fixes[i],
      n = Math.max(2, Math.ceil(dist(a, b) / 800));
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      ground = Math.max(ground, height(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t) / FT_M);
    }
  }
  const field = B.elev / FT_M,
    lowest = Math.ceil((ground + 1000) / 500) * 500;
  let cruise = Math.min(p.cruiseFt[2], Math.max(p.cruiseFt[0], cruiseFt));
  if (loop) cruise = Math.min(cruise, Math.round((field + p.joinFt) / 100) * 100);
  if (!loop && cruise < lowest) {
    cruise = lowest;
    warnings.push(`Raised to ${lowest.toLocaleString('en')} ft to clear the ground.`);
  }
  // no higher than there is room to climb and come down again
  const nm = length / NM,
    room = (nm - p.join - p.slow - 2) * 0.45,
    top = Math.round((field + p.joinFt + room * Math.min(p.grad, (p.climbFpm / p.climb) * 60 * 0.8)) / 500) * 500;
  if (!loop && cruise > Math.max(top, lowest, field + p.joinFt)) {
    cruise = Math.max(top, lowest, Math.ceil((field + p.joinFt) / 500) * 500);
    warnings.push(`Lowered to ${cruise.toLocaleString('en')} ft: the flight is too short to go higher.`);
  }
  if (B.len < p.minRunway) warnings.push(`${B.name} is too short for this aircraft (${Math.round(B.len)} m).`);
  if (A.len < p.minRunway * 0.9)
    warnings.push(`${A.name} is too short to take off with this aircraft (${Math.round(A.len)} m).`);

  const plan: Plan = {
    craft,
    from,
    to,
    cruiseFt: cruise,
    fixes,
    length,
    minutes: 0,
    fuel: 0,
    ground,
    warnings,
  };
  for (const f of fixes) {
    f.alt = Math.round(profile(plan, f.at, height(f.x, f.z) / FT_M) / 100) * 100;
    f.spd = speedAt(plan, f.at);
  }
  fixes[0].alt = Math.round(A.elev / FT_M);
  fixes[0].spd = 0;
  fixes[fixes.length - 1].alt = Math.round(field);
  void join;
  // time at the planned speeds; true airspeed grows about 1.6 % per 1,000 ft
  let hours = 0;
  for (let s = 0; s < length; s += 500) {
    const alt = profile(plan, s, 0);
    hours += 500 / NM / (Math.max(p.final, speedAt(plan, s)) * (1 + alt * 0.000016));
  }
  plan.minutes = Math.round(hours * 60) + 1;
  plan.fuel = Math.round(p.extra + p.burn * hours);
  return plan;
}

/** Planned altitude after `s` metres, ft. `free`: climb as fast as the aircraft can instead of at the average rate. */
export function profile(plan: Plan, s: number, ground = 0, free = false) {
  const p = PERF[plan.craft],
    A = AIRPORTS[plan.from],
    B = AIRPORTS[plan.to],
    a = A.elev / FT_M,
    b = B.elev / FT_M,
    go = (plan.length - s) / NM,
    up = free ? 1e6 : a + ((s - A.len / 2) / NM) * (p.climbFpm / p.climb) * 60 * (plan.craft === 'c172' ? 1 : 0.9),
    level = p.join + p.slow,
    down = b + p.joinFt + Math.max(0, go - level) * p.grad,
    slope = b + go * 318.4;
  const h = Math.max(a, Math.min(up, plan.cruiseFt, down));
  if (go < p.join) return Math.min(h, b + p.joinFt, slope);
  return Math.max(h, Math.min(up, ground + 1000));
}

/** Planned indicated airspeed after `s` metres, kt. */
export function speedAt(plan: Plan, s: number) {
  const p = PERF[plan.craft],
    go = (plan.length - s) / NM,
    alt = profile(plan, s);
  if (go < p.join * 0.5) return p.final;
  if (go < p.join) return p.final + (p.approach - p.final) * Math.min(1, (go - p.join * 0.5) / (p.join * 0.45));
  if (go < p.join + p.slow + 1 && plan.craft !== 'c172') return p.approach + Math.min(20, (go - p.join) * 5);
  if (plan.from === plan.to) return plan.craft === 'c172' ? 90 : p.approach + 25;
  if (alt < plan.cruiseFt - 200) return s < plan.length / 2 ? p.climb : p.descent;
  return alt < 10000 && plan.craft === 'a320' ? 250 : p.cruise;
}
