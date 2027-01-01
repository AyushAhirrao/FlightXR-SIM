// Nothing stands in, drives through or flies through anything else. Everything solid is a few upright blocks: an outline on the
// ground with a bottom and a top, so that a cart may stand under a wing but not in an engine. One store per airport; placing,
// traffic and the player's own aircraft all ask the same one. No graphics in here.
import { ahead, inside, type Pt } from './field';

export interface Block {
  ring: Pt[];
  lo: number;
  hi: number;
}
export interface Solid {
  /** for the message after hitting it */
  what: string;
  parts: Block[];
}

/** Do two outlines touch? They may have any shape. */
export function overlap(a: Pt[], b: Pt[]): boolean {
  for (let i = 0; i < a.length; i++) {
    const p = a[i],
      q = a[(i + 1) % a.length];
    for (let j = 0; j < b.length; j++) {
      const r = b[j],
        s = b[(j + 1) % b.length],
        d1 = side(p, q, r),
        d2 = side(p, q, s),
        d3 = side(r, s, p),
        d4 = side(r, s, q);
      if (d1 > 0 !== d2 > 0 && d3 > 0 !== d4 > 0) return true;
    }
  }
  return inside(a[0], b) || inside(b[0], a);
}
const side = (a: Pt, b: Pt, c: Pt) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
/** Do two things touch anywhere? */
export const touch = (a: Block[], b: Block[]) =>
  a.some((p) => b.some((q) => p.lo < q.hi && q.lo < p.hi && overlap(p.ring, q.ring)));

/** An upright box: its middle, direction, width, length, bottom and top. */
export function box(p: Pt, hdg: number, w: number, l: number, lo: number, hi: number): Block {
  const c = Math.cos(hdg),
    s = Math.sin(hdg),
    at = (u: number, v: number): Pt => [p[0] + c * u + s * v, p[1] + s * u - c * v];
  return { ring: [at(-w / 2, -l / 2), at(w / 2, -l / 2), at(w / 2, l / 2), at(-w / 2, l / 2)], lo, hi };
}
/** A strip of ground along a line. */
export const along = (p: Pt[], w: number, lo: number, hi: number): Block[] =>
  p.slice(1).map((b, i) => {
    const a = p[i],
      l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return box([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], Math.atan2(b[0] - a[0], -(b[1] - a[1])), w, l + w * 0.3, lo, hi);
  });

/** Measures of an aircraft, as in `PLANES`. */
export interface Wings {
  len: number;
  dia: number;
  span: number;
  up: number;
  wing: [root: number, tip: number, chord: number, tipChord: number, y: number, rise: number];
  tail: [height: number, chord: number, tipChord: number, sweep: number, span: number, tHigh: boolean];
  eng: [number, number, number, number, number][];
  nose: number;
}
/** An aircraft whose nose wheel stands at `p`, `y` the ground under it. */
export function aircraft(a: Wings, p: Pt, y: number, hdg: number): Block[] {
  const c = Math.cos(hdg),
    s = Math.sin(hdg),
    /** u to the right, v metres behind the tip of the nose */
    at = (u: number, v: number): Pt => [p[0] + c * u + s * (a.nose - v), p[1] + s * u - c * (a.nose - v)],
    mid = y + a.up,
    r = a.dia / 2,
    [root, tip, chord, tipChord, wy, rise] = a.wing,
    [fin, finChord, , sweep, tailSpan] = a.tail,
    big = a.dia > 2,
    out: Block[] = [
      // the nose is pointed: its tip is narrow and higher
      { ring: [at(-r * 0.45, 0.1), at(r * 0.45, 0.1), at(r, r * 2), at(-r, r * 2)], lo: mid - r * 0.6, hi: mid + r },
      { ring: [at(-r, r * 2), at(r, r * 2), at(r, a.len * 0.72), at(-r, a.len * 0.72)], lo: mid - r, hi: mid + r },
      // the tail cone rises
      {
        ring: [at(-r, a.len * 0.72), at(r, a.len * 0.72), at(r * 0.3, a.len), at(-r * 0.3, a.len)],
        lo: mid - r * 0.5,
        hi: mid + r,
      },
      box(at(0, a.len - finChord * 0.6 - 0.2), hdg, 0.5, finChord + sweep * 0.4, mid, mid + r + fin),
      box(at(0, a.len - finChord * 0.5), hdg, tailSpan, finChord * 0.7, mid, mid + r + 0.6),
      box(at(0, a.nose), hdg, big ? 0.9 : 0.3, big ? 1.1 : 0.4, y, mid),
    ];
  for (const k of [-1, 1]) {
    const e = (a.span / 2) * k,
      // in two halves: the outer one is higher
      m = e * 0.5,
      lead = (u: number) => root + ((tip - root) * Math.abs(u)) / (a.span / 2),
      trail = (u: number) => lead(u) + chord + ((tipChord - chord) * Math.abs(u)) / (a.span / 2);
    for (const [u0, u1, k0, k1] of [
      [r * 0.5 * k, m, 0, 0.5],
      [m, e, 0.5, 1],
    ])
      out.push({
        ring: [at(u0, lead(u0)), at(u1, lead(u1)), at(u1, trail(u1)), at(u0, trail(u0))],
        lo: mid + wy + rise * k0 - (big ? 0.35 : 0.1),
        hi: mid + wy + rise * k1 + (k1 === 1 && big ? 2.3 : 0.35),
      });
    // main wheels
    const g = big ? a.dia * 0.95 : 1.2;
    out.push(
      box(at(g * k, root + (trail(g) - root) * 0.8), hdg, big ? 1.3 : 0.3, big ? 1.5 : 0.5, y, mid + Math.min(0, wy)),
    );
    for (const [x, ey, st, er, l] of a.eng)
      out.push(box(at(x * k, st + l / 2), hdg, er * 2, l, mid + ey - er, mid + ey + er));
  }
  return out;
}

const CELL = 48;
/** Everything solid at one place, sorted into squares. */
export class Solids {
  private cells = new Map<string, Set<Solid>>();
  readonly all = new Set<Solid>();
  private squares(parts: Block[], f: (k: string) => void) {
    const done = new Set<string>();
    for (const { ring } of parts) {
      let [x0, x1, z0, z1] = [1e9, -1e9, 1e9, -1e9];
      for (const [x, z] of ring) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        z0 = Math.min(z0, z);
        z1 = Math.max(z1, z);
      }
      for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++)
        for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
          const k = `${i}_${j}`;
          if (done.has(k)) continue;
          done.add(k);
          f(k);
        }
    }
  }
  add(what: string, parts: Block[]): Solid {
    const s = { what, parts };
    this.all.add(s);
    this.squares(parts, (k) => {
      if (!this.cells.has(k)) this.cells.set(k, new Set());
      this.cells.get(k).add(s);
    });
    return s;
  }
  remove(s: Solid | null | undefined) {
    if (!s || !this.all.delete(s)) return;
    this.squares(s.parts, (k) => this.cells.get(k)?.delete(s));
  }
  /** It has moved. */
  move(s: Solid, parts: Block[]) {
    this.remove(s);
    s.parts = parts;
    this.all.add(s);
    this.squares(parts, (k) => {
      if (!this.cells.has(k)) this.cells.set(k, new Set());
      this.cells.get(k).add(s);
    });
  }
  /** Everything that these blocks touch. */
  hits(parts: Block[], but?: (s: Solid) => boolean): Solid[] {
    const seen = new Set<Solid>(),
      out: Solid[] = [];
    this.squares(parts, (k) => {
      for (const s of this.cells.get(k) ?? []) {
        if (seen.has(s)) continue;
        seen.add(s);
        if (!but?.(s) && touch(parts, s.parts)) out.push(s);
      }
    });
    return out;
  }
  free(parts: Block[], but?: (s: Solid) => boolean) {
    return !this.hits(parts, but).length;
  }
}
/** The same blocks, a little larger all round. */
export const wider = (parts: Block[], d: number): Block[] =>
  parts.map(({ ring, lo, hi }) => {
    const x = ring.reduce((a, p) => a + p[0], 0) / ring.length,
      z = ring.reduce((a, p) => a + p[1], 0) / ring.length;
    return {
      ring: ring.map(([a, b]): Pt => {
        const l = Math.hypot(a - x, b - z) || 1;
        return [a + ((a - x) / l) * d * 1.4, b + ((b - z) / l) * d * 1.4];
      }),
      lo,
      hi,
    };
  });
/** Place of something `right` and `front` of another place. */
export const beside = (p: Pt, hdg: number, right: number, front = 0) =>
  ahead(ahead(p, hdg, front), hdg + Math.PI / 2, right);
