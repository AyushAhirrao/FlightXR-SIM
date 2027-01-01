// Buttons and small knobs with a real shape. The panels are painted on canvases; every button or dial drawn there is noted,
// and gets a raised cap with soft edges whose top shows the same piece of the painting. So the letters stay where they
// are, but the key stands out, catches light and throws a small shadow. All caps of a panel are one mesh.
import * as THREE from 'three';

/** Millimetres on the panel, from its top left corner. */
export interface Cap {
  x: number;
  y: number;
  w: number;
  h: number;
  /** how far it stands out */
  up: number;
  round?: boolean;
}
const known = new WeakMap<THREE.Texture, { w: number; h: number; caps: Cap[] }>();
export const noteCaps = (t: THREE.Texture, w: number, h: number, caps: Cap[]) => void known.set(t, { w, h, caps });

/** Corner points of a rounded rectangle, `r` corner radius, `n` steps per corner. */
function ring(w: number, h: number, r: number, n: number) {
  const out: [number, number][] = [];
  for (let c = 0; c < 4; c++)
    for (let i = 0; i <= n; i++) {
      const a = (c + i / n) * (Math.PI / 2),
        sx = c === 0 || c === 3 ? 1 : -1,
        sy = c < 2 ? 1 : -1;
      out.push([sx * (w / 2 - r) + Math.cos(a) * r, sy * (h / 2 - r) + Math.sin(a) * r]);
    }
  return out;
}

class Builder {
  P: number[] = [];
  N: number[] = [];
  U: number[] = [];
  I: number[] = [];
  /** Rings of equal length, outermost first: points, height, and the slope of the side there (0 flat .. 1 upright). */
  shell(
    rings: { p: [number, number][]; z: number; up: number }[],
    cx: number,
    cy: number,
    uv: (x: number, y: number) => [number, number],
  ) {
    const n = rings[0].p.length,
      at = this.P.length / 3;
    for (const r of rings)
      r.p.forEach(([x, y], i) => {
        const [x0, y0] = r.p[(i + n - 1) % n],
          [x1, y1] = r.p[(i + 1) % n],
          l = Math.hypot(x1 - x0, y1 - y0) || 1;
        this.P.push(cx + x, cy + y, r.z);
        const s = Math.sqrt(1 - r.up * r.up);
        this.N.push(((y1 - y0) / l) * r.up, (-(x1 - x0) / l) * r.up, s);
        this.U.push(...uv(cx + x, cy + y));
      });
    for (let k = 0; k < rings.length - 1; k++)
      for (let i = 0; i < n; i++) {
        const a = at + k * n + i,
          b = at + k * n + ((i + 1) % n);
        this.I.push(a, b, a + n, b, b + n, a + n);
      }
    // lid
    const top = at + (rings.length - 1) * n,
      c = this.P.length / 3;
    this.P.push(cx, cy, rings[rings.length - 1].z);
    this.N.push(0, 0, 1);
    this.U.push(...uv(cx, cy));
    for (let i = 0; i < n; i++) this.I.push(top + i, top + ((i + 1) % n), c);
  }
  done() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.U, 2));
    g.setIndex(this.I);
    return g;
  }
}
/** Side profile of a key: a short upright skirt, a soft shoulder and a slightly smaller top. */
const key = (w: number, h: number, up: number, r: number) => {
  const e = Math.min(w, h) * 0.07;
  return [
    { p: ring(w, h, r, 2), z: 0, up: 0.98 },
    { p: ring(w - e * 0.3, h - e * 0.3, r, 2), z: up * 0.62, up: 0.9 },
    { p: ring(w - e, h - e, r, 2), z: up * 0.9, up: 0.6 },
    { p: ring(w - e * 2.2, h - e * 2.2, r * 0.8, 2), z: up, up: 0.08 },
  ];
};

/** Raised parts for a painted panel, in metres, centred like the plane that shows it. */
export function capsFor(t: THREE.Texture | null): THREE.BufferGeometry | null {
  const k = t && known.get(t);
  if (!k || !k.caps.length) return null;
  const b = new Builder(),
    uv = (x: number, y: number): [number, number] => [(x * 1000) / k.w + 0.5, (y * 1000) / k.h + 0.5];
  for (const c of k.caps) {
    const x = (c.x - k.w / 2) / 1000,
      y = (k.h / 2 - c.y) / 1000,
      w = c.w / 1000,
      h = c.h / 1000,
      up = c.up / 1000;
    if (c.round) {
      const n = (q: number) => ring(w * q, w * q, (w * q) / 2, 4);
      b.shell(
        [
          { p: n(1), z: 0, up: 0.99 },
          { p: n(0.96), z: up * 0.25, up: 0.95 },
          { p: n(0.9), z: up * 0.3, up: 0.97 },
          { p: n(0.86), z: up * 0.9, up: 0.85 },
          { p: n(0.76), z: up, up: 0.15 },
        ],
        x,
        y,
        uv,
      );
    } else b.shell(key(w, h, up, Math.min(w, h) * 0.16), x, y, uv);
  }
  return b.done();
}
/** One plain key for panels without a painting: width, height, how far it stands out, metres. */
export function keyCap(w: number, h: number, up: number) {
  const b = new Builder();
  b.shell(key(w, h, up, Math.min(w, h) * 0.2), 0, 0, (x, y) => [x / w + 0.5, y / h + 0.5]);
  return b.done();
}
