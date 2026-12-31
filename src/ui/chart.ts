// The route map, shared by the start menu and the tablet in the cockpit: shaded base map, airports with their runways,
// beacons, the planned route and the aircraft. North is up.
import { AIRPORTS, type AirportId, fromRunway, type RegionId, type Runway } from '../sim/places';
import { beaconsIn, NM, type Plan } from '../sim/route';
import { url } from '../world/assets';

interface Extent {
  e0: number;
  e1: number;
  n0: number;
  n1: number;
  hdg: number;
  /** size of the coarse height grid, 1 km squares */
  gw: number;
  gh: number;
}
type Ctx = CanvasRenderingContext2D;
export interface ChartView {
  /** centre, metres east and north of the region's origin, and metres per pixel */
  e: number;
  n: number;
  scale: number;
}
export interface Traffic {
  x: number;
  z: number;
  /** direction of flight in the region's frame, rad clockwise from -z */
  track: number;
}
const FONT = 'system-ui, "Helvetica Neue", Arial, sans-serif';

export class Chart {
  private img = new Image();
  private ext: Extent | null = null;
  private hills: Uint8Array | null = null;
  ready: Promise<void>;
  constructor(readonly region: RegionId) {
    this.ready = (async () => {
      const all = (await (await fetch(url('maps/maps.json'))).json()) as Record<string, Extent>;
      this.ext = all[region];
      this.img.src = url(`maps/${region}.webp`);
      const h = await fetch(url(`maps/${region}_h.bin`));
      if (h.ok) this.hills = new Uint8Array(await h.arrayBuffer());
      await this.img.decode();
    })().catch((e) => console.warn('map', e));
  }
  /** region frame to east and north */
  en(x: number, z: number): [e: number, n: number] {
    const h = this.ext?.hdg ?? 0;
    return [-z * Math.sin(h) + x * Math.cos(h), -z * Math.cos(h) - x * Math.sin(h)];
  }
  /** Highest ground in the square kilometre at x, z, m. */
  height(x: number, z: number) {
    const o = this.ext;
    if (!o || !this.hills) return 0;
    const [e, n] = this.en(x, z),
      i = Math.floor((e - o.e0) / 1000),
      j = Math.floor((o.n1 - n) / 1000);
    return i < 0 || j < 0 || i >= o.gw || j >= o.gh ? 0 : this.hills[j * o.gw + i] * 12;
  }
  /** View that shows a whole plan, or the area around one airport. */
  fit(plan: Plan | null, airport: AirportId, w: number, h: number, pad = 60): ChartView {
    const pts: { x: number; z: number }[] = plan?.fixes.length ? plan.fixes : [AIRPORTS[airport]],
      E = pts.map((p) => this.en(p.x, p.z));
    const e0 = Math.min(...E.map((p) => p[0])),
      e1 = Math.max(...E.map((p) => p[0])),
      n0 = Math.min(...E.map((p) => p[1])),
      n1 = Math.max(...E.map((p) => p[1]));
    return {
      e: (e0 + e1) / 2,
      n: (n0 + n1) / 2,
      scale: Math.max((e1 - e0) / Math.max(40, w - pad * 2), (n1 - n0) / Math.max(40, h - pad * 2), 22),
    };
  }

  draw(
    g: Ctx,
    X: number,
    Y: number,
    W: number,
    H: number,
    v: ChartView,
    o: { plan?: Plan | null; leg?: number; plane?: Traffic | null; big?: boolean; pick?: AirportId | null } = {},
  ) {
    const at = (e: number, n: number): [number, number] => [
        X + W / 2 + (e - v.e) / v.scale,
        Y + H / 2 - (n - v.n) / v.scale,
      ],
      P = (x: number, z: number) => at(...this.en(x, z)),
      k = o.big ? 1.35 : 1;
    g.save();
    g.beginPath();
    g.rect(X, Y, W, H);
    g.clip();
    g.fillStyle = '#132231';
    g.fillRect(X, Y, W, H);
    if (this.ext && this.img.complete && this.img.naturalWidth) {
      const [x0, y0] = at(this.ext.e0, this.ext.n1),
        [x1, y1] = at(this.ext.e1, this.ext.n0);
      g.drawImage(this.img, x0, y0, x1 - x0, y1 - y0);
    }
    g.lineJoin = g.lineCap = 'round';
    const text = (
      s: string,
      x: number,
      y: number,
      px: number,
      col: string,
      al: CanvasTextAlign = 'center',
      w = 600,
    ) => {
      g.font = `${w} ${px}px ${FONT}`;
      g.textAlign = al;
      g.textBaseline = 'middle';
      g.lineWidth = px * 0.28;
      g.strokeStyle = 'rgba(8,14,20,.85)';
      g.strokeText(s, x, y);
      g.fillStyle = col;
      g.fillText(s, x, y);
    };
    const inPlan = new Set(o.plan?.fixes.map((f) => f.id));
    for (const b of beaconsIn(this.region)) {
      if (inPlan.has(b.id) || v.scale > 210) continue;
      const [x, y] = P(b.x, b.z);
      g.strokeStyle = 'rgba(160,185,205,.75)';
      g.lineWidth = 1.5 * k;
      g.beginPath();
      for (let i = 0; i < 6; i++)
        g.lineTo(x + Math.cos((i * Math.PI) / 3) * 5 * k, y + Math.sin((i * Math.PI) / 3) * 5 * k);
      g.closePath();
      g.stroke();
      text(b.id, x, y + 14 * k, 10.5 * k, 'rgba(180,200,216,.9)');
    }
    // route: flown part, active leg, the rest
    const fx = o.plan?.fixes;
    if (fx) {
      const path = (a: number, b: number, col: string, w: number, dash: number[] = []) => {
        if (b <= a) return;
        g.beginPath();
        for (let i = a; i <= b; i++) g.lineTo(...P(fx[i].x, fx[i].z));
        g.setLineDash(dash);
        g.strokeStyle = 'rgba(6,12,18,.7)';
        g.lineWidth = (w + 3) * k;
        g.stroke();
        g.strokeStyle = col;
        g.lineWidth = w * k;
        g.stroke();
        g.setLineDash([]);
      };
      const leg = o.leg ?? 1;
      path(leg, fx.length - 1, '#4aa8ff', 3);
      path(0, leg - 1, 'rgba(150,165,180,.7)', 2.5);
      path(Math.max(0, leg - 1), leg, o.leg ? '#ff5cf0' : '#4aa8ff', 3.5);
      fx.forEach((f, i) => {
        if (!i || i === fx.length - 1) return;
        const [x, y] = P(f.x, f.z),
          r = 5 * k,
          on = i === o.leg;
        g.beginPath();
        if (f.kind === 'beacon') {
          for (let q = 0; q < 6; q++)
            g.lineTo(x + Math.cos((q * Math.PI) / 3) * r * 1.25, y + Math.sin((q * Math.PI) / 3) * r * 1.25);
        } else {
          g.moveTo(x, y - r * 1.3);
          g.lineTo(x + r * 1.2, y + r);
          g.lineTo(x - r * 1.2, y + r);
        }
        g.closePath();
        g.fillStyle = on ? '#ff5cf0' : '#0d1a27';
        g.strokeStyle = on ? '#ffd6fb' : '#9fd0ff';
        g.lineWidth = 2 * k;
        g.fill();
        g.stroke();
        text(f.id, x + 11 * k, y - 9 * k, 12.5 * k, on ? '#ffc2f8' : '#e4f0fb', 'left', 700);
      });
    }
    for (const r of Object.values(AIRPORTS)) {
      if (r.region !== this.region) continue;
      this.airport(
        g,
        r,
        P,
        v.scale,
        k,
        o.pick === r.airport || o.plan?.from === r.airport || o.plan?.to === r.airport,
        text,
      );
    }
    if (o.plane) {
      const [x, y] = P(o.plane.x, o.plane.z);
      g.save();
      g.translate(x, y);
      g.rotate(o.plane.track + (this.ext?.hdg ?? 0));
      g.scale(k * 1.15, k * 1.15);
      g.beginPath();
      // seen from above
      for (const [a, b] of [
        [0, -13],
        [2, -8],
        [2, -3],
        [13, 4],
        [13, 6.5],
        [2, 3.5],
        [1.6, 9],
        [5, 12],
        [5, 13.6],
        [0, 12.4],
        [-5, 13.6],
        [-5, 12],
        [-1.6, 9],
        [-2, 3.5],
        [-13, 6.5],
        [-13, 4],
        [-2, -3],
        [-2, -8],
      ])
        g.lineTo(a, b);
      g.closePath();
      g.fillStyle = '#ffd84a';
      g.strokeStyle = '#1a1405';
      g.lineWidth = 1.6;
      g.fill();
      g.stroke();
      g.restore();
    }
    // scale bar and north
    const nice = [1, 2, 5, 10, 20, 50].find((n) => (n * NM) / v.scale > 60 * k) ?? 50,
      L = (nice * NM) / v.scale,
      bx = X + 16 * k,
      by = Y + H - 18 * k;
    g.strokeStyle = '#dfe9f2';
    g.lineWidth = 2 * k;
    g.beginPath();
    g.moveTo(bx, by - 5 * k);
    g.lineTo(bx, by);
    g.lineTo(bx + L, by);
    g.lineTo(bx + L, by - 5 * k);
    g.stroke();
    text(`${nice} NM`, bx + L / 2, by - 11 * k, 11 * k, '#dfe9f2');
    text('N', X + W - 22 * k, Y + 34 * k, 13 * k, '#dfe9f2', 'center', 700);
    g.fillStyle = '#dfe9f2';
    g.beginPath();
    g.moveTo(X + W - 22 * k, Y + 10 * k);
    g.lineTo(X + W - 17 * k, Y + 24 * k);
    g.lineTo(X + W - 27 * k, Y + 24 * k);
    g.fill();
    g.restore();
  }
  private airport(
    g: Ctx,
    r: Runway,
    P: (x: number, z: number) => [number, number],
    scale: number,
    k: number,
    hot: boolean,
    text: (s: string, x: number, y: number, px: number, col: string, al?: CanvasTextAlign, w?: number) => void,
  ) {
    const [x, y] = P(r.x, r.z),
      a = P(...fromRunway(r, 0, r.len / 2)),
      b = P(...fromRunway(r, 0, -r.len / 2)),
      min = 9 * k,
      d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
      m = Math.max(1, (min * 2) / d);
    void scale;
    g.beginPath();
    g.arc(x, y, Math.max(11 * k, (d * m) / 2 + 3), 0, 7);
    g.fillStyle = hot ? 'rgba(42,120,220,.9)' : 'rgba(30,60,92,.85)';
    g.fill();
    g.strokeStyle = hot ? '#d9ebff' : '#8fb1cf';
    g.lineWidth = 1.5 * k;
    g.stroke();
    g.strokeStyle = '#fff';
    g.lineWidth = 3.4 * k;
    g.beginPath();
    g.moveTo(x + (a[0] - x) * m, y + (a[1] - y) * m);
    g.lineTo(x + (b[0] - x) * m, y + (b[1] - y) * m);
    g.stroke();
    const off = Math.max(11 * k, (d * m) / 2 + 3) + 12 * k;
    text(r.icao, x, y + off, 13 * k, '#fff', 'center', 700);
    text(r.name, x, y + off + 14 * k, 11 * k, '#c9d8e6');
  }
}
