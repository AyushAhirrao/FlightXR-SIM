// An airport on the ground: taxiways as a network, stands, and the way from a stand to the runway and back. Made from the
// layout files of tools/bake_airport.py. No graphics in here, so every airport can be checked in tests.
import { type AirportId, AIRPORTS, fromLatLon, type RegionId, type Runway, toRunway } from './places';

export type Pt = [x: number, z: number];
/** As stored: whole 1e-7 degrees from `lat`, `lon`. */
export interface FieldData {
  lat: number;
  lon: number;
  runways: [width: number, id: string, back: string, concrete: number, ...at: number[]][];
  taxi: [width: number, ref: string, lane: number, concrete: number, ...at: number[]][];
  hold: [runway: number, lat: number, lon: number][];
  apron: [concrete: number, ...at: number[]][];
  stands: [ref: string, ...at: number[]][];
  bridges: number[][];
  terminals: [height: number, ...at: number[]][];
  hangars: [height: number, ...at: number[]][];
  towers: [height: number, lat: number, lon: number][];
  socks: [number, number][];
  roads?: [kind: number, lanes: number, oneway: number, ...at: number[]][];
}
export interface Strip {
  width: number;
  ref: string;
  lane: boolean;
  concrete: boolean;
  p: Pt[];
}
export interface Stand {
  ref: string;
  /** where the nose wheel stops, and the way in to it, network end first */
  p: Pt[];
  /** direction the nose points: x right, -z ahead, rad clockwise */
  hdg: number;
  /** end of the jet bridge at the terminal */
  bridge: Pt | null;
  /** network node the way in begins at */
  node: number;
  /** free space to the next stand, m */
  room: number;
}
export interface Hold {
  p: Pt;
  /** along the taxiway, towards the runway */
  way: number;
  width: number;
  runway: boolean;
  /** what the red sign says */
  sign: string;
}
interface Edge {
  a: number;
  b: number;
  len: number;
  cost: number;
}
export const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const lerp = (a: Pt, b: Pt, k: number): Pt => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
/** Direction from a to b, clockwise from -z. */
export const bearing = (a: Pt, b: Pt) => Math.atan2(b[0] - a[0], -(b[1] - a[1]));
export const turnTo = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
export const ahead = (p: Pt, hdg: number, d: number): Pt => [p[0] + Math.sin(hdg) * d, p[1] - Math.cos(hdg) * d];

/** Nearest point of a segment. */
function near(p: Pt, a: Pt, b: Pt): [Pt, number] {
  const dx = b[0] - a[0],
    dz = b[1] - a[1],
    k = Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return [[a[0] + dx * k, a[1] + dz * k], k];
}
export function inside(p: Pt, ring: Pt[]) {
  let on = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i],
      b = ring[j];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) on = !on;
  }
  return on;
}
/** Even steps along a line; the last point stays. */
export function resample(q: Pt[], step: number): Pt[] {
  const out: Pt[] = [q[0]];
  let left = step;
  for (let i = 0; i < q.length - 1; i++) {
    let a = q[i];
    const b = q[i + 1];
    let l = dist(a, b);
    while (l >= left) {
      a = lerp(a, b, left / l);
      out.push(a);
      l -= left;
      left = step;
    }
    left -= l;
  }
  if (dist(out[out.length - 1], q[q.length - 1]) > step * 0.4) out.push(q[q.length - 1]);
  else if (out.length > 1) out[out.length - 1] = q[q.length - 1];
  return out;
}
/** A line with its corners rounded over about `soft` metres, in steps of `step`. Both ends and straight parts stay. */
export function smoothLine(p: Pt[], soft = 11, step = 3): Pt[] {
  let q = resample(p, step);
  for (let k = Math.round(2 * (soft / step) ** 2); k > 0; k--)
    q = q.map((a, i) =>
      i && i < q.length - 1
        ? [(q[i - 1][0] + 2 * a[0] + q[i + 1][0]) / 4, (q[i - 1][1] + 2 * a[1] + q[i + 1][1]) / 4]
        : a,
    );
  return resample(q, step);
}

/** Length of a line, m. */
export const lengthOf = (p: Pt[]) => p.reduce((l, a, i) => l + (i ? dist(a, p[i - 1]) : 0), 0);

/** Ways to taxi, as the pilot sees them. */
export interface Route {
  p: Pt[];
  /** taxiway names in order */
  via: string[];
  length: number;
}

export class Field {
  readonly strips: Strip[];
  readonly runways: { width: number; id: string; back: string; a: Pt; b: Pt; concrete: boolean; main: boolean }[];
  readonly aprons: { ring: Pt[]; concrete: boolean }[];
  readonly terminals: { h: number; ring: Pt[] }[];
  readonly hangars: { h: number; ring: Pt[] }[];
  readonly towers: { h: number; p: Pt }[];
  readonly socks: Pt[];
  /** 2 motorway, 1 main road, 0 service road of the airport */
  readonly roads: { kind: number; lanes: number; one: boolean; p: Pt[] }[];
  readonly holds: Hold[] = [];
  readonly stands: Stand[] = [];
  readonly nodes: Pt[] = [];
  private edges: Edge[] = [];
  private out: number[][] = [];
  private cells = new Map<string, [number, number][]>();
  readonly rwy: Runway;
  /** extent in the region's frame: x0, x1, z0, z1 */
  readonly box: [number, number, number, number];

  constructor(
    readonly id: AirportId,
    d: FieldData,
    region: RegionId = AIRPORTS[id].region,
  ) {
    const rwy = (this.rwy = AIRPORTS[id]),
      at = (la: number, lo: number): Pt => fromLatLon(region, d.lat + la / 1e7, d.lon + lo / 1e7),
      line = (v: (number | string)[]) => {
        const o: Pt[] = [];
        for (let i = 0; i + 1 < v.length; i += 2) o.push(at(+v[i], +v[i + 1]));
        return o;
      };
    this.runways = d.runways
      .map(([w, name, back, concrete, ...p]) => {
        const [a, b] = line(p),
          main = [a, b].every((q) => Math.abs(toRunway(rwy, ...q)[0]) < 25);
        return { width: w || (main ? rwy.width : 30), id: name, back, a, b, concrete: !!concrete, main };
      })
      .filter((r) => dist(r.a, r.b) > 120);
    const narrow = Math.max(rwy.width, ...this.runways.map((r) => r.width)) < 36;
    this.strips = d.taxi.map(([w, ref, lane, concrete, ...p]) => ({
      width: Math.min(38, w > 45 ? w * 0.3048 : w) || (narrow ? 11 : lane ? 16 : 22),
      ref,
      lane: !!lane,
      concrete: !!concrete,
      p: line(p),
    }));
    this.aprons = d.apron.map(([concrete, ...p]) => ({ ring: line(p), concrete: !!concrete }));
    this.terminals = d.terminals.map(([h, ...p]) => ({ h, ring: line(p) }));
    this.hangars = d.hangars.map(([h, ...p]) => ({ h, ring: line(p) }));
    this.towers = d.towers.map(([h, la, lo]) => ({ h, p: at(la, lo) }));
    this.socks = d.socks.map((p) => at(...p));
    this.roads = (d.roads ?? []).map(([kind, lanes, one, ...p]) => ({ kind, lanes, one: !!one, p: line(p) }));
    this.network(d);
    this.signs(d, at);
    this.park(
      d.stands.map(([ref, ...p]) => [ref, line(p)] as [string, Pt[]]),
      d.bridges.map(line),
    );
    // gates whose apron nobody mapped get a place of concrete each
    for (const s of this.stands) {
      if (!s.bridge && (this.rwy.width < 40 || s.room < 30 || dist(s.p[0], s.p[s.p.length - 1]) < 28)) continue;
      const stop = s.p[s.p.length - 1];
      if (this.onApron(...ahead(stop, s.hdg, -12))) continue;
      const w = Math.min(24, Math.max(16, s.room / 2)) + 0.3,
        at = (u: number, v: number) => ahead(ahead(stop, s.hdg, v), s.hdg + Math.PI / 2, u);
      this.aprons.push({ ring: [at(-w, 14), at(w, 14), at(w, -50), at(-w, -50)], concrete: true });
    }
    const all = [...this.nodes, ...this.aprons.flatMap((a) => a.ring), ...this.runways.flatMap((r) => [r.a, r.b])];
    this.box = [0, 1].flatMap((k) => [
      Math.min(...all.map((p) => p[k])) - 40,
      Math.max(...all.map((p) => p[k])) + 40,
    ]) as Field['box'];
  }

  // ---------- pavement ----------
  private static KEY = 60;
  private cell(x: number, z: number) {
    return `${Math.floor(x / Field.KEY)}_${Math.floor(z / Field.KEY)}`;
  }
  /** Distance outside the edge of the nearest taxiway, m; negative on it. `but`: a strip that does not count. */
  offStrip(x: number, z: number, but = -1) {
    let m = 99;
    for (const [s, i] of this.cells.get(this.cell(x, z)) ?? []) {
      if (s === but) continue;
      const t = this.strips[s],
        [q] = near([x, z], t.p[i], t.p[i + 1]);
      m = Math.min(m, Math.hypot(q[0] - x, q[1] - z) - t.width / 2);
    }
    return m;
  }
  /** The same for runways. */
  offRunway(x: number, z: number) {
    let m = 99;
    for (const r of this.runways) {
      const [q, k] = near([x, z], r.a, r.b);
      if (k > 0 && k < 1) m = Math.min(m, Math.hypot(q[0] - x, q[1] - z) - r.width / 2);
    }
    const [u, v] = toRunway(this.rwy, x, z);
    return Math.min(m, Math.max(Math.abs(u) - this.rwy.width / 2, Math.abs(v) - this.rwy.len / 2));
  }
  /** Distance outside the edge of the runway in use, m; negative on it. */
  offMain(x: number, z: number) {
    const [u, v] = toRunway(this.rwy, x, z);
    return Math.max(Math.abs(u) - this.rwy.width / 2, Math.abs(v) - this.rwy.len / 2);
  }
  /** Points of a way where one waits for the tower: before every crossing of the runway, and before lining up on it. */
  holdsOn(p: Pt[]): number[] {
    const clear = this.rwy.width > 36 ? 52 : 26,
      off = p.map((q) => this.offMain(...q)),
      out: number[] = [];
    for (let i = 0; i < p.length - 1; i++) {
      if (off[i] < clear || off[i + 1] >= clear) continue;
      // only if it really goes there, not just along it
      let k = i + 1;
      while (k < p.length && off[k] < clear && off[k] > 2) k++;
      if (k < p.length && off[k] >= clear) continue;
      // the painted lines, if they are close to that
      let at = i,
        best = 30;
      for (const h of this.holds)
        if (h.runway)
          for (let q = Math.max(0, i - 20); q < Math.min(p.length, i + 12); q++)
            if (dist(h.p, p[q]) < 8 && Math.abs(q - i) < best) {
              best = Math.abs(q - i);
              at = q;
            }
      out.push(at);
    }
    return out;
  }
  paved(x: number, z: number) {
    if (x < this.box[0] || x > this.box[1] || z < this.box[2] || z > this.box[3]) return false;
    return (
      this.offStrip(x, z) < 1.5 ||
      this.offRunway(x, z) < 1.5 ||
      this.aprons.some((a) => inside([x, z], a.ring)) ||
      this.atStand(x, z)
    );
  }
  onApron(x: number, z: number) {
    return this.aprons.some((a) => inside([x, z], a.ring));
  }
  private atStand(x: number, z: number) {
    return this.stands.some((s) => Math.hypot(s.p[s.p.length - 1][0] - x, s.p[s.p.length - 1][1] - z) < 45);
  }

  // ---------- public and service roads ----------
  /** Width of a road, m. */
  static roadWidth(q: { kind: number; lanes: number; one: boolean }) {
    return (q.one ? q.lanes : Math.max(2, q.lanes)) * 3.5 + (q.kind === 2 ? 3.2 : q.kind === 1 ? 1 : 0);
  }
  private byRoad: Map<number, number[]> | null = null;
  /** Metres from a place to the edge of the nearest road; below 0 on it, 99 far away. */
  offRoad(x: number, z: number) {
    const key = (u: number, v: number) => u * 65536 + v,
      cell = (c: number) => Math.floor(c / 50);
    if (!this.byRoad) {
      // road and piece in one number, in the squares it passes through
      this.byRoad = new Map();
      this.roads.forEach((q, r) => {
        for (let i = 1; i < q.p.length; i++) {
          const a = q.p[i - 1],
            b = q.p[i],
            n = Math.ceil(dist(a, b) / 25) || 1;
          let last = NaN;
          for (let k = 0; k <= n; k++) {
            const [u, v] = lerp(a, b, k / n).map(cell),
              c = key(u, v);
            if (c === last) continue;
            last = c;
            const l = this.byRoad.get(c);
            if (l) l.push(r * 4096 + i);
            else this.byRoad.set(c, [r * 4096 + i]);
          }
        }
      });
    }
    let m = 99;
    const u = cell(x),
      v = cell(z);
    for (let e = -1; e < 2; e++)
      for (let g = -1; g < 2; g++)
        for (const c of this.byRoad.get(key(u + e, v + g)) ?? []) {
          const r = this.roads[Math.floor(c / 4096)],
            i = c % 4096,
            [q] = near([x, z], r.p[i - 1], r.p[i]);
          m = Math.min(m, Math.hypot(q[0] - x, q[1] - z) - Field.roadWidth(r) / 2);
        }
    return m;
  }

  // ---------- network ----------
  private network(d: FieldData) {
    const known = new Map<string, number>(),
      node = (key: string, p: Pt) => {
        let n = known.get(key);
        if (n === undefined) {
          known.set(key, (n = this.nodes.length));
          this.nodes.push(p);
          this.out.push([]);
        }
        return n;
      };
    d.taxi.forEach((t, s) => {
      const raw = t.slice(4),
        strip = this.strips[s];
      let last = -1;
      strip.p.forEach((p, i) => {
        const n = node(`${raw[i * 2]}_${raw[i * 2 + 1]}`, p);
        if (i && n !== last) this.link(last, n, strip.lane ? 1.25 : 1);
        last = n;
        const q = strip.p[i + 1];
        if (!q) return;
        // list the piece in every cell it may touch
        const r = strip.width / 2 + 12,
          K = Field.KEY;
        for (let x = Math.floor((Math.min(p[0], q[0]) - r) / K); x <= (Math.max(p[0], q[0]) + r) / K; x++)
          for (let z = Math.floor((Math.min(p[1], q[1]) - r) / K); z <= (Math.max(p[1], q[1]) + r) / K; z++) {
            const k = `${x}_${z}`;
            if (!this.cells.has(k)) this.cells.set(k, []);
            this.cells.get(k).push([s, i]);
          }
      });
    });
    // ways drawn separately but ending at each other
    const ends = this.nodes.map((_, i) => i).filter((i) => this.out[i].length === 1);
    for (const e of ends) {
      let best = -1,
        bd = 14;
      this.nodes.forEach((p, i) => {
        if (i === e || this.edges[this.out[e][0]].b === i) return;
        const l = dist(p, this.nodes[e]);
        if (l < bd) {
          bd = l;
          best = i;
        }
      });
      if (best >= 0) this.link(e, best, 1);
    }
    this.largest();
  }
  private link(a: number, b: number, k: number) {
    const len = dist(this.nodes[a], this.nodes[b]),
      m = lerp(this.nodes[a], this.nodes[b], 0.5),
      // runways are crossed when there is no other way, and never used as a taxiway
      cost = len * (this.offRunway(...m) < -4 ? 7 : k);
    for (const [p, q] of [
      [a, b],
      [b, a],
    ]) {
      this.out[p].push(this.edges.length);
      this.edges.push({ a: p, b: q, len, cost });
    }
  }
  /** nodes that can be reached from most of the airport */
  private main = new Set<number>();
  private largest() {
    const seen = new Set<number>();
    for (let s = 0; s < this.nodes.length; s++) {
      if (seen.has(s)) continue;
      const part = new Set([s]),
        todo = [s];
      while (todo.length)
        for (const e of this.out[todo.pop()]) {
          const b = this.edges[e].b;
          if (!part.has(b)) {
            part.add(b);
            todo.push(b);
          }
        }
      part.forEach((n) => seen.add(n));
      if (part.size > this.main.size) this.main = part;
    }
  }
  private buckets: Map<number, number[]> | null = null;
  nearest(p: Pt, ok: (n: number) => boolean = () => true) {
    const B = 120,
      key = (i: number, j: number) => i * 65536 + j,
      cx = Math.floor(p[0] / B),
      cz = Math.floor(p[1] / B);
    if (!this.buckets) {
      this.buckets = new Map();
      for (const i of this.main) {
        const k = key(Math.floor(this.nodes[i][0] / B), Math.floor(this.nodes[i][1] / B));
        if (!this.buckets.has(k)) this.buckets.set(k, []);
        this.buckets.get(k).push(i);
      }
    }
    let best = -1,
      bd = Infinity;
    // rings of squares around the place, until no closer one can follow
    for (let r = 0; r < 120 && bd > (r - 1) * B; r++)
      for (let i = -r; i <= r; i++)
        for (let j = -r; j <= r; j += Math.abs(i) === r || !r ? 1 : 2 * r)
          for (const n of this.buckets.get(key(cx + i, cz + j)) ?? []) {
            const l = dist(this.nodes[n], p);
            if (l < bd && ok(n)) {
              bd = l;
              best = n;
            }
          }
    return best;
  }

  // ---------- holding points ----------
  private signs(d: FieldData, at: (la: number, lo: number) => Pt) {
    for (const [runway, la, lo] of d.hold) {
      const p = at(la, lo);
      let best = 9,
        strip: Strip | null = null,
        way = 0;
      for (const [s, i] of this.cells.get(this.cell(...p)) ?? []) {
        const t = this.strips[s],
          [q] = near(p, t.p[i], t.p[i + 1]),
          l = dist(p, q);
        if (l < best) {
          best = l;
          strip = t;
          way = bearing(t.p[i], t.p[i + 1]);
        }
      }
      if (strip) this.hold(p, way, strip.width, !!runway);
    }
    // where nobody mapped them: before the main runway on every taxiway that leads to it
    if (this.holds.some((h) => h.runway && Math.abs(toRunway(this.rwy, ...h.p)[0]) < 140)) return;
    const clear = this.rwy.width / 2 + (this.rwy.width > 36 ? 60 : 30);
    for (const s of this.strips)
      for (let i = 0; i < s.p.length - 1; i++) {
        const [a, va] = toRunway(this.rwy, ...s.p[i]),
          [b, vb] = toRunway(this.rwy, ...s.p[i + 1]);
        if (Math.max(Math.abs(va), Math.abs(vb)) > this.rwy.len / 2 + 10) continue;
        for (const e of [-clear, clear])
          if ((a - e) * (b - e) < 0 && Math.abs(a - b) > 0.5 * Math.abs(va - vb))
            this.hold(lerp(s.p[i], s.p[i + 1], (e - a) / (b - a)), bearing(s.p[i], s.p[i + 1]), s.width, true);
      }
  }
  private hold(p: Pt, way: number, width: number, runway: boolean) {
    // which runway lies ahead
    let sign = '',
      bd = 220,
      to: Pt = null;
    const list: { id: string; back: string; a: Pt; b: Pt }[] = this.runways.length
      ? this.runways
      : [{ id: this.rwy.id, back: this.rwy.back, a: p, b: p }];
    for (const r of list) {
      const [q] = near(p, r.a, r.b),
        l = dist(p, q);
      if (l < bd) {
        bd = l;
        to = q;
        // the end to the left of the pilot comes first
        const left = turnTo(bearing(p, q), bearing(r.a, r.b)) < 0;
        sign = left ? `${r.back}-${r.id}` : `${r.id}-${r.back}`;
      }
    }
    if (runway && !to) return;
    if (to && Math.abs(turnTo(way, bearing(p, to))) > Math.PI / 2) way += Math.PI;
    if (this.holds.some((h) => dist(h.p, p) < 4)) return;
    this.holds.push({ p, way, width, runway, sign });
  }

  // ---------- stands ----------
  private park(list: [string, Pt[]][], bridges: Pt[][]) {
    const walls = this.terminals.length ? this.terminals : this.hangars,
      toWall = (p: Pt) => {
        let m = Infinity;
        for (const w of walls)
          w.ring.forEach((a, i) => (m = Math.min(m, dist(p, near(p, a, w.ring[(i + 1) % w.ring.length])[0]))));
        return m;
      },
      // the two ends of a bridge, the one at the building first
      spans = bridges.map((b) => {
        let best: [Pt, Pt] = [b[0], b[b.length - 1]],
          l = 0;
        for (const p of b) for (const q of b) if (dist(p, q) > l) [l, best] = [dist(p, q), [p, q]];
        return toWall(best[0]) < toWall(best[1]) ? best : ([best[1], best[0]] as [Pt, Pt]);
      });
    const add = (ref: string, p: Pt[], hdg: number) => {
      const stop = p[p.length - 1];
      if (this.offRunway(...stop) < 30 || this.terminals.some((t) => inside(stop, t.ring))) return;
      if (this.blocks(stop)) return;
      const node = this.nearest(p[0]);
      if (node < 0 || dist(this.nodes[node], p[0]) > 160) return;
      // door of an airliner: 5 m behind the nose, on the left
      const door = ahead(ahead(stop, hdg, -2), hdg - Math.PI / 2, 4);
      let bridge: Pt = null,
        bd = 24;
      for (const [root, end] of spans) {
        const l = dist(end, door);
        if (l < bd && dist(root, door) > 7) {
          bd = l;
          bridge = root;
        }
      }
      this.stands.push({ ref, p, hdg, bridge, node, room: 99 });
    };
    const off = (p: Pt) => dist(p, this.nodes[this.nearest(p)]);
    for (const [ref, raw] of list) {
      if (raw.length > 1) {
        // one end is on the taxiway, the other is the stopping place; if neither is, the one near the building
        const z = raw[raw.length - 1],
          [da, dz] = [off(raw[0]), off(z)],
          turn = Math.min(da, dz) < 6 && Math.abs(da - dz) > 4 ? dz < da : toWall(raw[0]) < toWall(z),
          q = turn ? [...raw].reverse() : raw,
          stop = q[q.length - 1];
        let from = q[q.length - 2];
        for (let i = q.length - 2; i >= 0 && dist(from, stop) < 6; i--) from = q[i];
        add(ref, q, bearing(from, stop));
      } else {
        let n = this.nearest(raw[0]);
        // the stand is the end of its own lane: come along that lane
        for (let k = 0, was = -1; n >= 0 && k < 12 && dist(this.nodes[n], raw[0]) < 12; k++) {
          const e = this.out[n].map((i) => this.edges[i].b).find((i) => i !== was);
          if (e === undefined) break;
          was = n;
          n = e;
        }
        if (n >= 0) add(ref, [this.nodes[n], raw[0]], bearing(this.nodes[n], raw[0]));
      }
    }
    // bridges without a mapped stand: the aircraft stands across their end
    for (const [root, end] of spans) {
      if (this.stands.some((s) => dist(s.p[s.p.length - 1], end) < 24)) continue;
      const n = this.nearest(end),
        from = this.nodes[n],
        hdg = bearing(from, root),
        stop = ahead(ahead(end, hdg + Math.PI / 2, 4), hdg, 3);
      if (dist(from, stop) > 12) add('', [from, ahead(stop, hdg, -Math.min(40, dist(from, stop) * 0.6)), stop], hdg);
    }
    // small fields: ends of the taxilanes, and places beside the apron
    if (this.stands.length < 6) this.smallStands();
    if (this.rwy.width > 36) for (const s of this.stands) this.giveRoom(s);
    for (const s of this.stands)
      for (const o of this.stands)
        if (o !== s) s.room = Math.min(s.room, dist(o.p[o.p.length - 1], s.p[s.p.length - 1]));
  }
  /** The maps do not agree to the metre: if the wall is too close for the tug in front of the nose, stop a little earlier. */
  private giveRoom(s: Stand) {
    const ROOM = 13,
      stop = s.p[s.p.length - 1],
      walls = [...this.terminals, ...this.hangars].filter((w) =>
        w.ring.some((q, i) => {
          const [n] = near(stop, q, w.ring[(i + 1) % w.ring.length]);
          return dist(n, stop) < ROOM + 3;
        }),
      );
    if (!walls.length) return;
    let free = 0;
    for (; free < ROOM; free += 0.5)
      if (
        [-2, 0, 2].some((u) =>
          walls.some((w) => inside(ahead(ahead(stop, s.hdg, free), s.hdg + Math.PI / 2, u), w.ring)),
        )
      )
        break;
    const back = Math.min(ROOM - free, 10, dist(stop, s.p[s.p.length - 2]) - 6);
    if (back > 0.4) s.p = [...s.p.slice(0, -1), ahead(stop, s.hdg, -back)];
  }
  /** In the middle of a taxiway that goes on past this place. */
  private blocks(p: Pt) {
    for (const [s, i] of this.cells.get(this.cell(...p)) ?? []) {
      const t = this.strips[s];
      if (t.lane) continue;
      const [q] = near(p, t.p[i], t.p[i + 1]);
      if (dist(q, p) < 10 && dist(q, t.p[0]) > 20 && dist(q, t.p[t.p.length - 1]) > 20) return true;
    }
    return false;
  }
  /** Distance to anything paved or built, m, on a coarse grid: for levelling the ground. */
  clearance(step = 32): (x: number, z: number) => number {
    const [x0, x1, z0, z1] = [this.box[0] - 480, this.box[1] + 480, this.box[2] - 480, this.box[3] + 480],
      w = Math.ceil((x1 - x0) / step) + 1,
      h = Math.ceil((z1 - z0) / step) + 1,
      d = new Float32Array(w * h).fill(1e4),
      mark = (p: Pt) => (d[Math.round((p[1] - z0) / step) * w + Math.round((p[0] - x0) / step)] = 0),
      r = this.rwy,
      on = (v: number): Pt => [r.x - v * Math.sin(r.rot), r.z + v * Math.cos(r.rot)];
    for (const s of this.strips) resample(s.p, step / 2).forEach(mark);
    for (const s of this.stands) s.p.forEach(mark);
    for (const q of [...this.runways.map((t) => [t.a, t.b]), [on(r.len / 2), on(-r.len / 2)]])
      resample(q as Pt[], step / 2).forEach(mark);
    for (const a of [...this.aprons, ...this.terminals, ...this.hangars]) {
      a.ring.forEach(mark);
      const xs = a.ring.map((p) => p[0]),
        zs = a.ring.map((p) => p[1]);
      for (let x = Math.min(...xs); x < Math.max(...xs); x += step)
        for (let z = Math.min(...zs); z < Math.max(...zs); z += step) if (inside([x, z], a.ring)) mark([x, z]);
    }
    const a = step,
      b = step * 1.414,
      relax = (i: number, j: number, di: number, dj: number, c: number) => {
        const p = i + di,
          q = j + dj;
        if (p >= 0 && q >= 0 && p < w && q < h) d[j * w + i] = Math.min(d[j * w + i], d[q * w + p] + c);
      };
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        relax(i, j, -1, 0, a);
        relax(i, j, 0, -1, a);
        relax(i, j, -1, -1, b);
        relax(i, j, 1, -1, b);
      }
    for (let j = h - 1; j >= 0; j--)
      for (let i = w - 1; i >= 0; i--) {
        relax(i, j, 1, 0, a);
        relax(i, j, 0, 1, a);
        relax(i, j, 1, 1, b);
        relax(i, j, -1, 1, b);
      }
    return (x, z) => {
      const i = Math.round((x - x0) / step),
        j = Math.round((z - z0) / step);
      return i < 0 || j < 0 || i >= w || j >= h ? 1e4 : d[j * w + i];
    };
  }
  private smallStands() {
    for (const n of this.main) {
      if (this.out[n].length !== 1) continue;
      const p = this.nodes[n],
        from = this.nodes[this.edges[this.out[n][0]].b];
      if (this.offRunway(...p) < 45 || dist(p, from) < 3) continue;
      if (this.stands.some((s) => dist(s.p[s.p.length - 1], p) < 24)) continue;
      if (this.hangars.some((h) => inside(p, h.ring))) continue;
      this.stands.push({
        ref: '',
        p: [from, p],
        hdg: bearing(from, p),
        bridge: null,
        node: this.edges[this.out[n][0]].b,
        room: 99,
      });
    }
    // last resort: beside the taxiway, in the middle of the field
    if (!this.stands.length) {
      const n = this.nearest([this.rwy.x, this.rwy.z], (i) => this.offRunway(...this.nodes[i]) > 50),
        from = this.nodes[n < 0 ? this.nearest([this.rwy.x, this.rwy.z]) : n],
        [u] = toRunway(this.rwy, ...from),
        hdg = this.rwy.rot + (Math.sign(u) * Math.PI) / 2;
      this.stands.push({ ref: '', p: [from, ahead(from, hdg, 40)], hdg, bridge: null, node: Math.max(0, n), room: 99 });
    }
  }

  // ---------- routes ----------
  /** Shortest way that an aircraft can turn along. `first`: direction at the start, if it matters. */
  private path(
    from: number,
    goal: (n: number, way: number) => number | null,
    first: number | null = null,
  ): number[] | null {
    const cost = new Float64Array(this.edges.length).fill(Infinity),
      prev = new Int32Array(this.edges.length).fill(-1),
      heap: [number, number][] = [],
      push = (c: number, e: number) => {
        let i = heap.push([c, e]) - 1;
        while (i && heap[(i - 1) >> 1][0] > heap[i][0]) {
          [heap[i], heap[(i - 1) >> 1]] = [heap[(i - 1) >> 1], heap[i]];
          i = (i - 1) >> 1;
        }
      },
      pop = () => {
        const top = heap[0],
          last = heap.pop();
        if (heap.length) {
          heap[0] = last;
          for (let i = 0; ;) {
            let k = 2 * i + 1;
            if (k >= heap.length) break;
            if (k + 1 < heap.length && heap[k + 1][0] < heap[k][0]) k++;
            if (heap[k][0] >= heap[i][0]) break;
            [heap[i], heap[k]] = [heap[k], heap[i]];
            i = k;
          }
        }
        return top;
      },
      way = (e: Edge) => bearing(this.nodes[e.a], this.nodes[e.b]),
      bendCost = (t: number, l: number) => (t > 2.3 ? 1200 : t > 1.75 ? 250 : t > 1.2 && l < 30 ? 15 : 0);
    for (const e of this.out[from]) {
      const c = this.edges[e].cost + (first === null ? 0 : bendCost(Math.abs(turnTo(first, way(this.edges[e]))), 30));
      cost[e] = c;
      push(c, e);
    }
    let end = -1,
      best = Infinity;
    while (heap.length) {
      const [c, k] = pop();
      if (c > cost[k]) continue;
      if (c >= best) break;
      const e = this.edges[k],
        extra = goal(e.b, way(e));
      if (extra !== null && c + extra < best) {
        best = c + extra;
        end = k;
      }
      const w = way(e);
      for (const o of this.out[e.b]) {
        const n = this.edges[o],
          t = Math.abs(turnTo(w, way(n))),
          m = c + n.cost + bendCost(t, n.len);
        if (m < cost[o]) {
          cost[o] = m;
          prev[o] = k;
          push(m, o);
        }
      }
    }
    if (end < 0) return null;
    const list = [this.edges[end].b];
    for (let k = end; k >= 0; k = prev[k]) list.unshift(this.edges[k].a);
    return list;
  }
  /** Name of the taxiway at a place. */
  nameAt(p: Pt) {
    for (const [s, k] of this.cells.get(this.cell(...p)) ?? []) {
      const t = this.strips[s];
      if (t.ref && !t.lane && dist(near(p, t.p[k], t.p[k + 1])[0], p) < 3) return t.ref;
    }
    return '';
  }
  private names(nodes: number[]) {
    const via: string[] = [];
    for (let i = 0; i < nodes.length - 1; i++) {
      const m = lerp(this.nodes[nodes[i]], this.nodes[nodes[i + 1]], 0.5);
      for (const [s, k] of this.cells.get(this.cell(...m)) ?? []) {
        const t = this.strips[s];
        if (t.ref && !t.lane && dist(near(m, t.p[k], t.p[k + 1])[0], m) < 0.5 && via[via.length - 1] !== t.ref) {
          via.push(t.ref);
          break;
        }
      }
    }
    // A short connector seen twice is one name
    return via.filter((v, i) => via.indexOf(v) === i).slice(0, 8);
  }
  private finish(p: Pt[], nodes: number[]): Route {
    const q = smoothLine(p);
    return { p: q, via: this.names(nodes), length: lengthOf(q) };
  }

  /** From a network node to the start of the main runway, lined up on it at the end. `first`: direction the aircraft points. */
  toRunway(from: number, need: number, first: number | null = null): Route | null {
    const r = this.rwy,
      top = r.len / 2,
      // on the runway, near its beginning; less runway costs more
      goal = (n: number) => {
        const [u, v] = toRunway(r, ...this.nodes[n]);
        if (Math.abs(u) > r.width / 2 + 2 || v > top + 20) return null;
        const left = v + top;
        return left < need ? null : (top - v) * 6;
      },
      nodes = this.path(from, goal, first);
    if (!nodes) return null;
    // leave the network where it reaches the runway, and swing onto the centre line
    while (nodes.length > 2 && this.offRunway(...this.nodes[nodes[nodes.length - 2]]) < -r.width * 0.2) nodes.pop();
    const p = nodes.map((n) => this.nodes[n]),
      [, v] = toRunway(r, ...p[p.length - 1]),
      on = (along: number): Pt => [r.x - along * Math.sin(r.rot), r.z + along * Math.cos(r.rot)];
    p[p.length - 1] = on(v);
    const turn = Math.min(v - 30, r.startZ - 10);
    p.push(on(turn), on(turn - 30), on(turn - 60));
    return this.finish(p, nodes);
  }
  /** From the runway (`along` its axis, rolling out) to a stand. */
  toStand(along: number, s: Stand): Route | null {
    const r = this.rwy,
      on = (v: number): Pt => [r.x - v * Math.sin(r.rot), r.z + v * Math.cos(r.rot)];
    // searched from the stand towards the runway, and walked the other way round: one search for all turn-offs
    const found = this.path(s.node, (n, way) => {
      const [u, v] = toRunway(r, ...this.nodes[n]);
      if (Math.abs(u) > r.width / 2 + 2 || v > along - 40 || v < -r.len / 2 - 10) return null;
      // sharp turn-offs are for slow aircraft
      const t = Math.abs(turnTo(r.rot, way + Math.PI));
      return (along - v) * 1.6 + (t > 1.75 ? 2500 : 0);
    });
    if (!found) return null;
    const best = found.reverse(),
      entry = toRunway(r, ...this.nodes[best[0]])[1];
    const p: Pt[] = [
      on(along),
      on(entry + Math.min(25, (along - entry) / 2)),
      ...best.slice(1).map((n) => this.nodes[n]),
    ];
    this.tail(p, s);
    return this.finish(p, best);
  }
  /** From anywhere on the network to a stand. */
  between(from: number, s: Stand, first: number | null = null): Route | null {
    const q = this.path(from, (k) => (k === s.node ? 0 : null), first);
    if (!q) return null;
    const p = q.map((n) => this.nodes[n]);
    this.tail(p, s);
    return this.finish(p, q);
  }
  private tail(p: Pt[], s: Stand) {
    const stop = s.p[s.p.length - 1];
    for (const q of s.p) if (dist(q, p[p.length - 1]) > 2) p.push(q);
    // the last metres are straight
    const back = Math.min(18, dist(stop, p[p.length - 2] ?? stop) * 0.9);
    p.splice(p.length - 1, 1, ahead(stop, s.hdg, -back), ahead(stop, s.hdg, -back * 0.5), stop);
  }

  /**
   * Pushed back from a stand: the path of the main wheels, moving tail first, and the taxi route that follows from there.
   * The tail is swung away from where the route goes. `fits`: whether there is room for it; other ways are tried until it does.
   */
  pushback(
    s: Stand,
    need: number,
    wheelbase: number,
    fits: (back: Pt[], out: Pt[]) => boolean = () => true,
  ): { back: Pt[]; out: Route } | null {
    const join = this.nodes[s.node],
      plan = this.toRunway(s.node, need);
    if (!plan) return null;
    const stop = s.p[s.p.length - 1],
      first = bearing(join, plan.p[Math.min(plan.p.length - 1, 5)]),
      gear = ahead(stop, s.hdg, -wheelbase);
    for (const way of [first, first + Math.PI]) {
      const inLine = Math.abs(turnTo(s.hdg, way)) < 0.35,
        out = this.toRunway(s.node, need, way) ?? (way === first ? plan : null);
      // the other way round only if the route can really begin there
      if (!out || (way !== first && Math.abs(turnTo(way, bearing(join, out.p[Math.min(out.p.length - 1, 5)]))) > 0.6))
        continue;
      for (const long of [2.4, 1.9, 3]) {
        // straight out, then tail away from the route: ends on the lane, nose towards the route
        const lane = ahead(join, way, -wheelbase * long),
          raw: Pt[] = inLine ? [gear, ahead(gear, s.hdg, -5 * long)] : [gear, join, lane],
          back = smoothLine(raw, Math.min(13, dist(gear, join) * 0.3), 1.5),
          end = back[back.length - 1],
          q = smoothLine([end, ...out.p.filter((p, i) => i > 3 || dist(p, end) > wheelbase * 2)]);
        if (fits(back, q)) return { back, out: { p: q, via: out.via, length: lengthOf(q) } };
      }
    }
    return null;
  }
  /** Straight out of a stand under own power, for aircraft that can turn on the spot. */
  leave(s: Stand, need: number): Route | null {
    const r = this.toRunway(s.node, need);
    if (!r) return null;
    const stop = s.p[s.p.length - 1],
      q = smoothLine([stop, ...[...s.p].reverse().slice(1), ...r.p], 5);
    return { ...r, p: q, length: lengthOf(q) };
  }

  /** Stand for an aircraft of this span, near the runway; `pick` 0..1 chooses among the good ones. */
  standFor(span: number, bridge: boolean, pick: number, taken?: (s: Stand) => boolean): Stand | null {
    return this.standsFor(span, bridge, pick, taken)[0] ?? null;
  }
  /** All of the good ones, the chosen one first. */
  standsFor(span: number, bridge: boolean, pick: number, taken: (s: Stand) => boolean = () => false): Stand[] {
    const way = (s: Stand) => dist(s.p[0], s.p[s.p.length - 1]),
      fit = this.stands.filter((s) => !taken(s) && s.room > span * 0.72 && (span < 20 || way(s) > span * 0.9)),
      like = fit.filter((s) => !!s.bridge === bridge),
      list = like.length ? like : fit.length ? fit : this.stands.filter((s) => !taken(s));
    if (!list.length) return [];
    const c: Pt = [this.rwy.x, this.rwy.z],
      order = [...list]
        .sort((a, b) => dist(a.p[0], c) - dist(b.p[0], c))
        .slice(0, Math.max(3, Math.ceil(list.length * 0.5)));
    const k = Math.min(order.length - 1, Math.floor(pick * order.length));
    return [...order.slice(k), ...order.slice(0, k)];
  }
}
