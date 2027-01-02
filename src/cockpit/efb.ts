// The electronic flight bag: a real tablet in a metal case, held by an arm that is
// clamped to the cockpit. It carries the flight plan, a moving map, checklists, lessons, the copilot and the simulator settings. It
// can be brought up close to read and goes back to its holder. Works by fingertip, pointing, or mouse.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Airliner } from '../sim/a320';
import type { AutoFlight } from '../sim/autoflight';
import type { Copilot, CrewMode } from '../sim/copilot';
import type { Flight } from '../sim/flight';
import type { GroundOps } from '../sim/ground';
import { clockIn } from '../sim/daytime';
import { type AirportId, AIRPORTS, airportsIn, frame } from '../sim/places';
import { NM, PERF } from '../sim/route';
import { Chart, type ChartView } from '../ui/chart';
import { drawFigure, LESSONS } from '../ui/lessons';
import { Checklists } from './guide';
import type { CraftId as Kind } from '../sim/route';
import { along, elbow, facing, JOINT, MOUNTS, TABLET } from './mount';
import { Panel } from './panel';

const W = 1280,
  H = 880,
  BAR = 52,
  SIDE = 178;
const COL = {
  bg: '#0c131b',
  card: '#15202c',
  line: '#26384a',
  text: '#eef4f9',
  dim: '#93a7ba',
  blue: '#2f81f7',
  green: '#3fcf7f',
  amber: '#ffc14d',
  red: '#ff6b5e',
  pink: '#ff5cf0',
};
export type EfbPage = 'flight' | 'map' | 'check' | 'learn' | 'crew' | 'plan' | 'sim';
const NAV: [EfbPage, string][] = [
  ['flight', 'Flight'],
  ['map', 'Map'],
  ['check', 'Checklist'],
  ['plan', 'New flight'],
  ['crew', 'Copilot'],
  ['learn', 'Learn'],
  ['sim', 'Settings'],
];
/** What the tablet shows; main.ts keeps it up to date. */
export interface EfbState {
  flight: Flight;
  nav: AutoFlight;
  crew: Copilot;
  ops: GroundOps;
  kind: Kind;
  look: 'f' | 'm' | 'none';
  /** simulation speed */
  rate: number;
  xr: boolean;
  swapped: boolean;
  muted: boolean;
  lights: boolean;
  weather: string;
  time: string;
  /** the light outside right now */
  hour: string;
  clouds: string;
  /** the right thumbstick works switches */
  pick: boolean;
  flood: number;
  sharp: boolean;
  start: 'gate' | 'runway';
  /** how the picture is doing, headset only */
  stats: string;
  /** flight being put together on the "New flight" page */
  draft: { from: AirportId; to: AirportId; kind: Kind; cruise: number };
}
interface Btn {
  x: number;
  y: number;
  w: number;
  h: number;
  id: string;
}
const NAMES: Record<Kind, string> = { c172: 'Cessna 172', f22: 'F-22 Raptor', a320: 'Airbus A320' };

export class Efb extends Panel {
  page: EfbPage = 'flight';
  readonly lists = new Checklists();
  /** close to the pilot */
  up = false;
  private btns: Btn[] = [];
  private charts = new Map<string, Chart>();
  private view: ChartView | null = null;
  private follow = true;
  private zoom = 1;
  private lesson = -1;
  private k = 0;
  private stow = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
  private read = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
  private base = new THREE.Vector3();
  private elbow = new THREE.Vector3();
  private link = 0.2;
  private arm: THREE.Mesh[] = [];
  private mount = new THREE.Group();
  private kind: Kind = 'c172';

  constructor() {
    super(W, H, TABLET, true);
    const metal = new THREE.MeshStandardMaterial({ color: 0x3a3e43, metalness: 0.75, roughness: 0.42 }),
      rubber = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.8 }),
      glass = new THREE.MeshPhysicalMaterial({
        color: 0x000000,
        roughness: 0.12,
        transparent: true,
        opacity: 0.06,
        envMapIntensity: 1.2,
        depthWrite: false,
      });
    const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
      const o = new THREE.Mesh(g, m);
      o.position.set(x, y, z);
      o.castShadow = o.receiveShadow = !m.transparent;
      this.root.add(o);
      return o;
    };
    const w = this.PW + 0.017,
      h = this.PH + 0.017;
    add(new RoundedBoxGeometry(w + 0.01, h + 0.01, 0.0105, 3, 0.005), rubber, 0, 0, -0.0068);
    add(
      new RoundedBoxGeometry(w, h, 0.006, 3, 0.0029),
      new THREE.MeshStandardMaterial({ color: 0x050607, roughness: 0.25 }),
      0,
      0,
      -0.0033,
    );
    add(new THREE.PlaneGeometry(w - 0.002, h - 0.002), glass, 0, 0, 0.0004).renderOrder = 5;
    add(new THREE.CylinderGeometry(0.0016, 0.0016, 0.001, 12).rotateX(Math.PI / 2), rubber, 0, h / 2 - 0.0042, 0);
    // holder on the back
    add(new RoundedBoxGeometry(0.07, 0.05, 0.012, 2, 0.004), metal, 0, 0, -0.018);
    add(new THREE.SphereGeometry(0.0125, 16, 12), metal, 0, 0, -JOINT);
    // articulated arm: two links and three joints, always reaching from the clamp to the tablet
    const link = new THREE.CylinderGeometry(0.0075, 0.0075, 1, 14).rotateX(Math.PI / 2).translate(0, 0, 0.5);
    this.arm = [0, 1].map(() => new THREE.Mesh(link, metal));
    const knee = new THREE.Mesh(new THREE.SphereGeometry(0.0135, 16, 12), rubber),
      foot = new THREE.Mesh(new RoundedBoxGeometry(0.046, 0.03, 0.046, 2, 0.006), metal);
    this.mount.add(...this.arm, knee, foot);
    this.mount.userData.dyn = this.root.userData.dyn = true;
    this.mount.userData.guest = this.root.userData.guest = true;
    this.root.visible = true;
  }

  /** Reflections for the case, like the rest of the cabin. */
  lit(env: THREE.Texture) {
    for (const r of [this.root, this.mount])
      r.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial;
        if (m?.isMeshStandardMaterial) m.envMap = env;
      });
  }

  place(cabin: THREE.Object3D, eye: THREE.Vector3, kind: Kind, swapped: boolean, xr: boolean) {
    if (kind !== this.kind) this.lists.use(kind);
    this.kind = kind;
    // the pilot's free side, towards the nearer wall
    const s = swapped ? 1 : -1;
    const pose = (o: typeof this.stow, turn: number, [x, y, z]: [number, number, number]) => {
      o.p.set(s * x, y, z).add(eye);
      facing(o.p.clone().sub(eye), turn, o.q);
    };
    const m = MOUNTS[kind],
      read = xr ? m.read : m.readDesk;
    pose(this.stow, m.turn[0], m.stow);
    pose(this.read, m.turn[1], read);
    this.base.set(s * m.base[0], m.base[1], m.base[2]).add(eye);
    this.elbow.set(s * m.elbow[0], m.elbow[1], m.elbow[2]);
    this.link = m.link;
    cabin.add(this.root, this.mount);
    this.pose();
    this.acc = 1;
  }
  private pose() {
    const e = this.k * this.k * (3 - 2 * this.k);
    along(this.stow.p, this.read.p, e, MOUNTS[this.kind].swing, this.root.position);
    this.root.quaternion.slerpQuaternions(this.stow.q, this.read.q, e);
    this.root.updateMatrix();
    this.inv.copy(this.root.matrix).invert();
    const end = new THREE.Vector3(0, 0, -JOINT).applyMatrix4(this.root.matrix),
      a = this.base,
      knee = elbow(a, end, this.link, this.elbow);
    const put = (m: THREE.Mesh, p: THREE.Vector3, q: THREE.Vector3) => {
      m.position.copy(p);
      m.scale.set(1, 1, p.distanceTo(q));
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), q.clone().sub(p).normalize());
    };
    put(this.arm[0], a, knee);
    put(this.arm[1], knee, end);
    this.mount.children[2].position.copy(knee);
    this.mount.children[3].position.copy(a);
  }

  show(page?: EfbPage, up = true) {
    if (page) this.page = page;
    this.up = up;
    this.acc = 1;
  }
  protected hit(u: number, v: number) {
    return this.btns.findIndex((b) => u >= b.x && u < b.x + b.w && v >= b.y && v < b.y + b.h);
  }
  protected rects() {
    return this.btns;
  }
  protected idOf(i: number) {
    return this.btns[i]?.id ?? 'e:none';
  }
  /** Buttons that only change what is on the screen. */
  act(id: string) {
    const [, what, arg] = id.split(':');
    this.acc = 1;
    if (what === 'page') {
      this.page = arg as EfbPage;
      this.lesson = -1;
      if (!this.up) this.up = true;
    } else if (what === 'size') this.up = !this.up;
    else if (what === 'zoom') {
      this.follow = arg !== 'all';
      if (arg === 'in') this.zoom = Math.max(0.2, this.zoom * 0.62);
      if (arg === 'out') this.zoom = Math.min(6, this.zoom * 1.6);
      if (arg === 'all') this.zoom = 1;
    } else if (what === 'list') {
      if (arg === 'auto') this.lists.auto = !this.lists.auto;
      else this.lists.turn(arg === 'next' ? 1 : -1);
    } else if (what === 'lesson') this.lesson = +arg;
  }

  update(s: EfbState, dt: number) {
    const want = this.up ? 1 : 0;
    if (this.k !== want) {
      this.k = want > this.k ? Math.min(1, this.k + dt * 3.2) : Math.max(0, this.k - dt * 3.2);
      this.pose();
    }
    this.lists.update(s.flight);
    if (this.flashT > 0 && (this.flashT -= dt) <= 0) {
      this.flash = -1;
      this.acc = 1;
    }
    // redrawing costs a texture upload: seldom while it sits in its holder
    if ((this.acc += dt) < (this.up ? 0.3 : 1)) return;
    this.acc = 0;
    this.draw(s);
    this.tex.needsUpdate = true;
  }

  // ---------- drawing ----------
  private text(
    s: string,
    x: number,
    y: number,
    px: number,
    col = COL.text,
    al: CanvasTextAlign = 'left',
    w = 500,
    max = 9999,
  ) {
    const g = this.g;
    if (px < 25) px = Math.round(px * 1.12 + 1.5); // nothing on here may need leaning in
    g.font = `${w} ${px}px system-ui, "Helvetica Neue", Arial, sans-serif`;
    g.textAlign = al;
    g.textBaseline = 'middle';
    g.fillStyle = col;
    g.fillText(s, x, y, max);
  }
  private wrap(s: string, x: number, y: number, px: number, max: number, col = COL.dim, lh = 1.36) {
    const g = this.g;
    g.font = `450 ${px < 25 ? Math.round(px * 1.12 + 1.5) : px}px system-ui, "Helvetica Neue", Arial, sans-serif`;
    let l = '';
    for (const w of s.split(' ')) {
      if (l && g.measureText(l + ' ' + w).width > max) {
        this.text(l, x, y, px, col, 'left', 450);
        y += px * lh;
        l = w;
      } else l = l ? l + ' ' + w : w;
    }
    if (l) this.text(l, x, y, px, col, 'left', 450);
    return y + px * lh;
  }
  private box(x: number, y: number, w: number, h: number, col: string, r = 14, edge = '') {
    const g = this.g;
    g.beginPath();
    g.roundRect(x, y, w, h, r);
    g.fillStyle = col;
    g.fill();
    if (edge) {
      g.strokeStyle = edge;
      g.lineWidth = 2;
      g.stroke();
    }
  }
  private button(
    id: string,
    label: string,
    x: number,
    y: number,
    w: number,
    h: number,
    on = false,
    col: string = COL.blue,
    sub = '',
  ) {
    const i = this.btns.push({ x, y, w, h, id }) - 1,
      hot = Object.values(this.hover).includes(i),
      hit = this.flash === i;
    this.box(
      x,
      y,
      w,
      h,
      hit ? '#7db4ff' : on ? col : hot ? '#26394d' : '#1b2937',
      12,
      hot ? '#9cc7ff' : on ? '' : COL.line,
    );
    this.text(
      label,
      x + w / 2,
      y + h / 2 - (sub ? 11 : 0),
      Math.min(29, h * 0.39),
      on || hit ? '#fff' : COL.text,
      'center',
      600,
      w - 16,
    );
    if (sub) this.text(sub, x + w / 2, y + h / 2 + 17, 17, on ? '#e6f1ff' : COL.dim, 'center', 500, w - 16);
  }
  private stat(label: string, value: string, unit: string, x: number, y: number, w: number, col: string = COL.text) {
    this.text(label, x, y, 18, COL.dim);
    this.text(value, x, y + 36, 38, col, 'left', 650, w);
    if (unit) {
      const tw = this.g.measureText(value).width;
      this.text(unit, x + tw + 7, y + 41, 19, COL.dim);
    }
  }

  private draw(s: EfbState) {
    const g = this.g,
      { flight: f, nav } = s;
    this.btns = [];
    g.fillStyle = COL.bg;
    g.fillRect(0, 0, W, H);
    // status bar
    g.fillStyle = '#080d13';
    g.fillRect(0, 0, W, BAR);
    const p = nav.plan;
    // local time at the airport, not at the player's home
    this.text(clockIn(frame.region), 22, BAR / 2 + 1, 21, COL.text, 'left', 600);
    this.text(NAMES[s.kind], 110, BAR / 2 + 1, 20, COL.dim);
    if (p)
      this.text(`${AIRPORTS[p.from].icao}  →  ${AIRPORTS[p.to].icao}`, W / 2, BAR / 2 + 1, 22, COL.text, 'center', 650);
    if (s.rate > 1) this.text(`TIME x${s.rate}`, W - 300, BAR / 2 + 1, 19, COL.amber, 'right', 700);
    this.btns.push({ x: W - 236, y: 0, w: 236, h: BAR, id: 'e:size' });
    this.text(this.up ? 'Put back  ▾' : 'Bring closer  ▴', W - 24, BAR / 2 + 1, 20, '#9cc7ff', 'right', 600);
    // side bar
    g.fillStyle = '#0a1017';
    g.fillRect(0, BAR, SIDE, H - BAR);
    const bh = (H - BAR - 16) / NAV.length;
    NAV.forEach(([id, label], i) => {
      const y = BAR + 8 + i * bh,
        on = this.page === id,
        n = this.btns.push({ x: 0, y, w: SIDE, h: bh, id: `e:page:${id}` }) - 1;
      if (on || Object.values(this.hover).includes(n))
        this.box(8, y + 4, SIDE - 16, bh - 8, on ? '#1d3f6b' : '#142030', 12);
      this.icon(id, SIDE / 2, y + bh / 2 - 15, on ? '#fff' : COL.dim);
      this.text(label, SIDE / 2, y + bh / 2 + 25, 19, on ? '#fff' : COL.dim, 'center', 600);
    });
    const x = SIDE + 26,
      y = BAR + 24,
      w = W - SIDE - 52,
      h = H - BAR - 48;
    if (this.page === 'flight') this.drawFlight(s, x, y, w, h);
    else if (this.page === 'map') this.drawMap(s, SIDE, BAR, W - SIDE, H - BAR);
    else if (this.page === 'check') this.drawList(s, x, y, w, h);
    else if (this.page === 'plan') this.drawPlan(s, x, y, w, h);
    else if (this.page === 'crew') this.drawCrew(s, x, y, w, h);
    else if (this.page === 'learn') this.drawLearn(s, x, y, w, h);
    else this.drawSim(s, x, y, w);
    void f;
  }
  private icon(id: EfbPage, x: number, y: number, col: string) {
    const g = this.g;
    g.save();
    g.translate(x, y);
    g.strokeStyle = g.fillStyle = col;
    g.lineWidth = 3;
    g.lineCap = g.lineJoin = 'round';
    g.beginPath();
    if (id === 'flight') {
      for (const [a, b] of [
        [16, 0],
        [6, 3],
        [-2, 15],
        [-6, 15],
        [-3, 3],
        [-11, 3],
        [-14, 8],
        [-17, 8],
        [-15, 0],
        [-17, -8],
        [-14, -8],
        [-11, -3],
        [-3, -3],
        [-6, -15],
        [-2, -15],
        [6, -3],
      ])
        g.lineTo(a, b);
      g.closePath();
      g.fill();
    } else if (id === 'map') {
      for (const [a, b] of [
        [-15, -9],
        [-5, -13],
        [5, -9],
        [15, -13],
        [15, 9],
        [5, 13],
        [-5, 9],
        [-15, 13],
      ])
        g.lineTo(a, b);
      g.closePath();
      g.moveTo(-5, -13);
      g.lineTo(-5, 9);
      g.moveTo(5, -9);
      g.lineTo(5, 13);
      g.stroke();
    } else if (id === 'check') {
      for (const k of [-9, 0, 9]) {
        g.moveTo(-15, k);
        g.lineTo(-12, k + 3);
        g.lineTo(-7, k - 4);
        g.moveTo(0, k);
        g.lineTo(15, k);
      }
      g.stroke();
    } else if (id === 'plan') {
      g.arc(-10, 9, 4, 0, 7);
      g.moveTo(14, -10);
      g.arc(10, -10, 4, 0, 7);
      g.moveTo(-6, 7);
      g.bezierCurveTo(6, 6, -8, -8, 6, -9);
      g.stroke();
    } else if (id === 'crew') {
      g.arc(0, -6, 6.5, 0, 7);
      g.moveTo(-13, 14);
      g.bezierCurveTo(-12, 3, 12, 3, 13, 14);
      g.stroke();
    } else if (id === 'learn') {
      for (const q of [-1, 1]) {
        g.moveTo(0, -8);
        g.quadraticCurveTo(q * 7, -13, q * 16, -10);
        g.lineTo(q * 16, 9);
        g.quadraticCurveTo(q * 7, 6, 0, 12);
      }
      g.moveTo(0, -8);
      g.lineTo(0, 12);
      g.stroke();
    } else {
      for (const [k, d] of [
        [-9, 5],
        [0, -6],
        [9, 3],
      ]) {
        g.moveTo(-15, k);
        g.lineTo(15, k);
        g.moveTo(d + 3.5, k);
        g.arc(d, k, 3.5, 0, 7);
      }
      g.stroke();
    }
    g.restore();
  }

  private drawFlight(s: EfbState, x: number, y: number, w: number, h: number) {
    const { flight: f, nav } = s,
      p = nav.plan,
      t = f.tel;
    if (!p) return void this.text('No flight plan. Open "New flight".', x, y + 40, 28, COL.dim);
    if (s.ops.busy) return this.drawGround(s, x, y, w, h);
    const n = nav.next,
      min = nav.minutes(f),
      mm = (m: number) =>
        t.gs < 30
          ? '--'
          : m >= 60
            ? `${Math.floor(m / 60)}:${String(Math.round(m % 60)).padStart(2, '0')}`
            : m.toFixed(0);
    const stage = {
      parked: 'Ready for take-off',
      takeoff: 'Take-off',
      climb: 'Climbing',
      cruise: 'Cruise',
      descent: 'Going down',
      approach: 'Approach',
      landing: 'Landing',
      landed: 'Arrived',
    }[nav.stage];
    this.text(stage, x, y + 14, 34, COL.text, 'left', 700);
    this.text(`Runway ${AIRPORTS[p.from].id} to runway ${AIRPORTS[p.to].id}`, x + w, y + 14, 21, COL.dim, 'right');
    // progress along the route
    const g = this.g,
      py = y + 78,
      k = nav.along / p.length;
    this.box(x, py - 4, w, 8, '#223243', 4);
    this.box(x, py - 4, Math.max(8, w * k), 8, COL.blue, 4);
    p.fixes.forEach((q, i) => {
      const qx = x + (w * q.at) / p.length;
      g.beginPath();
      g.arc(qx, py, i === nav.leg ? 9 : 6, 0, 7);
      g.fillStyle = i === nav.leg ? COL.pink : i < nav.leg ? COL.blue : '#5b7186';
      g.fill();
    });
    // four cards
    const cw = (w - 36) / 4,
      cy = y + 112;
    const card = (i: number, a: string, b: string, u: string, col?: string) => {
      this.box(x + i * (cw + 12), cy, cw, 104, COL.card, 14, COL.line);
      this.stat(a, b, u, x + i * (cw + 12) + 18, cy + 26, cw - 30, col);
    };
    const dn = n ? Math.max(0, (n.at - nav.along) / NM) : 0;
    card(0, 'To the runway', (nav.toGo / NM).toFixed(1), 'NM');
    card(1, 'Time left', mm(min), 'min');
    const fuel = s.kind === 'c172' ? f.fuel : f.fuel,
      perf = PERF[s.kind];
    card(2, 'Fuel', fuel.toFixed(0), perf.unit, fuel < perf.reserve ? COL.red : COL.text);
    card(3, 'Wind', (f.wind.length() * 1.944).toFixed(0), 'kt');
    // next point with targets
    const ny = cy + 122;
    this.box(x, ny, w, 158, '#141d2c', 14, '#3d2a4a');
    this.text('NEXT POINT', x + 20, ny + 28, 17, COL.pink, 'left', 700);
    this.text(n?.id ?? '', x + 20, ny + 70, 42, COL.text, 'left', 700);
    this.text(n?.name ?? '', x + 20, ny + 118, 21, COL.dim, 'left', 500, 330);
    const tgt = (i: number, a: string, now: string, aim: string, ok: boolean) => {
      const tx = x + 370 + i * 178;
      this.text(a, tx, ny + 28, 18, COL.dim);
      this.text(aim, tx, ny + 72, 34, COL.text, 'left', 650);
      this.text(`now ${now}`, tx, ny + 118, 21, ok ? COL.green : COL.amber, 'left', 600);
    };
    const gd = nav.guide,
      hdg = (((gd.track + frame.hdgMag) % 360) + 360) % 360,
      dh = Math.abs(((t.hdg - hdg + 540) % 360) - 180);
    tgt(0, 'Distance', `${mm(dn / Math.max(0.3, t.gs / 60))} min`, `${dn.toFixed(1)} NM`, true);
    tgt(1, 'Heading', `${t.hdg.toFixed(0)}°`, `${hdg.toFixed(0)}°`, dh < 8);
    tgt(
      2,
      'Altitude ft',
      (Math.round(t.altFt / 10) * 10).toLocaleString('en'),
      (Math.round(gd.altFt / 100) * 100).toLocaleString('en'),
      Math.abs(t.altFt - gd.altFt) < 250,
    );
    tgt(3, 'Speed kt', t.ias.toFixed(0), gd.spd.toFixed(0), Math.abs(t.ias - gd.spd) < 12);
    // where I am: a small map with the way to the next point, and the buttons beside it
    const by = ny + 172,
      mw = Math.round(w * 0.53),
      mh = y + h - by,
      ap = s.kind === 'a320' ? (f as Airliner).ap.on : nav.on,
      air = !f.onGround;
    this.miniMap(s, x, by, mw, mh);
    const bx = x + mw + 14,
      bw = (w - mw - 14 - 10) / 2,
      bh = (mh - 20) / 3,
      b = (i: number, id: string, label: string, sub = '', on = false, col: string = COL.blue) =>
        this.button(id, label, bx + (i % 2) * (bw + 10), by + Math.floor(i / 2) * (bh + 10), bw, bh, on, col, sub);
    b(
      0,
      'auto',
      ap ? 'Autopilot ON' : 'Autopilot',
      ap ? 'follows the route' : air ? 'press to use' : 'after take-off',
      ap,
      '#1f7a4a',
    );
    b(1, 'time', s.rate > 1 ? `Time x${s.rate}` : 'Faster time', 'autopilot on', s.rate > 1, '#8a5a10');
    b(2, 'skip:next', 'Next point', 'skip ahead');
    b(3, 'skip:final', 'Approach', 'skip ahead');
    b(4, 'rwy', 'Start again');
    b(5, 'e:page:map', 'Full map');
  }
  /** At the gate, pushed back, taxiing or parked: what to do now, and where to go. */
  private drawGround(s: EfbState, x: number, y: number, w: number, h: number) {
    const o = s.ops,
      p = s.nav.plan,
      f = s.flight,
      bus = s.kind === 'a320',
      place = o.stand?.ref ? `${bus ? 'gate' : 'stand'} ${o.stand.ref}` : bus ? 'the gate' : 'the parking place',
      a = s.xr ? 'A' : 'P',
      [title, now] = {
        gate: [`At ${place}`, bus ? `Ready? Press ${a} for pushback.` : `Ready? Release the parking brake with ${a}.`],
        push: ['Pushback', 'The ground crew moves the aircraft. Engines start by themselves.'],
        taxi:
          o.short < 1e6
            ? [
                `Hold short of runway ${AIRPORTS[p.from].id}`,
                'Stop before the yellow lines. The tower calls when it is free.',
              ]
            : o.crossing
              ? [`Cross runway ${AIRPORTS[p.from].id}`, 'Keep moving, and follow the green lights.']
              : o.cleared
                ? [
                    `Runway ${AIRPORTS[p.from].id}: cleared for take-off`,
                    'Follow the green lights onto the centre line.',
                  ]
                : [`Taxi to runway ${AIRPORTS[p.from].id}`, 'Follow the green lights. 20 knots at most, 10 in turns.'],
        taxiIn: [`Taxi to ${place}`, 'Follow the green lights.'],
        dock: [`Parking at ${place}`, 'Very slowly. Stop at the line.'],
        parked: [`Arrived at ${place}`, 'Welcome. The flight is complete.'],
        ready: ['', ''],
        off: ['', ''],
      }[o.phase];
    this.text(title, x, y + 14, 34, COL.text, 'left', 700);
    this.text(`${AIRPORTS[p.from].name}  →  ${AIRPORTS[p.to].name}`, x + w, y + 14, 21, COL.dim, 'right');
    this.box(x, y + 50, w, 78, '#12281d', 14, '#245c3d');
    this.text(now, x + 24, y + 89, 27, '#bfe3cd', 'left', 600, w - 48);
    const cw = (w - 24) / 3,
      cy = y + 144,
      card = (i: number, a1: string, b: string, u: string, col?: string) => {
        this.box(x + i * (cw + 12), cy, cw, 104, COL.card, 14, COL.line);
        this.stat(a1, b, u, x + i * (cw + 12) + 18, cy + 26, cw - 30, col);
      };
    const rolling = /taxi|dock/.test(o.phase);
    if (o.phase === 'parked') {
      card(0, 'Touchdown', o.touch ? `${o.touch}` : '--', 'ft/min', o.touch && o.touch < 200 ? COL.green : COL.text);
      card(1, 'On the ground', `${Math.round(o.time / 60)}`, 'min');
    } else {
      card(0, 'Speed', f.tel.gs.toFixed(0), 'kt', f.tel.gs > 25 ? COL.amber : COL.text);
      card(
        1,
        o.phase === 'dock' ? 'To the stop line' : 'To go',
        rolling ? `${Math.max(0, Math.round(o.phase === 'dock' ? o.stop : o.left))}` : '--',
        'm',
      );
    }
    card(2, 'Taxiways', o.route && o.phase !== 'parked' ? o.route.via.slice(0, 5).join(' ') || 'direct' : '--', '');
    this.taxiMap(s, x, cy + 118, Math.round(w * 0.6), h - 118 - 144);
    const bx = x + Math.round(w * 0.6) + 14,
      bw = w - Math.round(w * 0.6) - 14,
      bh = (h - 118 - 144 - 30) / 4,
      b = (i: number, id: string, label: string, sub: string, on = false, col: string = COL.blue) =>
        this.button(id, label, bx, cy + 118 + i * (bh + 10), bw, bh, on, col, sub);
    if (o.phase === 'gate')
      b(0, 'ops:go', bus ? 'Push back' : 'Let’s go', bus ? 'bridge away, engines start' : 'brake off', true, '#1f7a4a');
    else if (o.phase === 'parked') b(0, 'e:page:plan', 'Next flight', 'choose where to', true);
    else
      b(
        0,
        'ops:auto',
        o.auto ? 'Copilot taxis ✓' : 'Copilot taxis',
        o.auto ? 'press to steer yourself' : 'sit back',
        o.auto,
        '#1f7a4a',
      );
    b(
      1,
      'rwy',
      o.phase === 'parked' ? 'Fly again' : 'To the runway',
      o.phase === 'parked' ? 'from the runway' : 'skip the taxiing',
    );
    b(2, 'ops:gate', 'Back to the gate', 'begin again');
    b(3, 'e:page:check', 'Checklist', 'what to set');
  }
  /** Airport map: taxiways, the way to go, and the aircraft; turned so that ahead is up. */
  private taxiMap(s: EfbState, x: number, y: number, w: number, h: number) {
    const g = this.g,
      o = s.ops,
      F = o.field,
      f = s.flight;
    this.box(x, y, w, h, '#1a2417', 14, COL.line);
    if (!F) return;
    const fwd = ((f.tel.hdg - frame.hdgMag) * Math.PI) / 180,
      R = 330,
      k = h / (R * 1.5);
    g.save();
    g.beginPath();
    g.roundRect(x, y, w, h, 14);
    g.clip();
    g.translate(x + w / 2, y + h * 0.68);
    g.rotate(-fwd);
    g.scale(k, k);
    g.translate(-f.pos.x, -f.pos.z);
    const close = (p: [number, number], r = R * 1.9) => Math.abs(p[0] - f.pos.x) < r && Math.abs(p[1] - f.pos.z) < r,
      line = (p: [number, number][], col: string, lw: number) => {
        g.beginPath();
        p.forEach((q, i) => (i ? g.lineTo(...q) : g.moveTo(...q)));
        g.strokeStyle = col;
        g.lineWidth = lw;
        g.stroke();
      },
      fill = (p: [number, number][], col: string) => {
        g.beginPath();
        p.forEach((q, i) => (i ? g.lineTo(...q) : g.moveTo(...q)));
        g.fillStyle = col;
        g.fill();
      };
    g.lineCap = g.lineJoin = 'round';
    for (const a of F.aprons) if (a.ring.some((q) => close(q))) fill(a.ring, '#3b4249');
    for (const t of F.strips) if (t.p.some((q) => close(q))) line(t.p, '#454d55', t.width);
    const r = F.rwy,
      rx = Math.sin(r.rot) * (r.len / 2),
      rz = -Math.cos(r.rot) * (r.len / 2);
    line(
      [
        [r.x - rx, r.z - rz],
        [r.x + rx, r.z + rz],
      ],
      '#20242a',
      r.width,
    );
    for (const a of F.terminals) if (a.ring.some((q) => close(q))) fill(a.ring, '#5f7fae');
    for (const a of F.hangars) if (a.ring.some((q) => close(q))) fill(a.ring, '#6b6257');
    for (const t of F.strips) if (!t.lane && t.p.some((q) => close(q))) line(t.p, '#8a7a20', 1.2);
    if (o.route && o.phase !== 'parked') line(o.route.p.slice(Math.max(0, o.at - 1)), '#2bff6a', 5);
    g.restore();
    // names of the taxiways stay upright
    const at = (q: [number, number]): [number, number] => {
      const dx = (q[0] - f.pos.x) * k,
        dz = (q[1] - f.pos.z) * k;
      return [
        x + w / 2 + dx * Math.cos(fwd) + dz * Math.sin(fwd),
        y + h * 0.68 - dx * Math.sin(fwd) + dz * Math.cos(fwd),
      ];
    };
    const seen = new Set<string>();
    for (const t of F.strips) {
      if (!t.ref || t.lane || seen.has(t.ref)) continue;
      const q = t.p.find((c) => close(c, R));
      if (!q) continue;
      const [tx, ty] = at(t.p[Math.floor(t.p.length / 2)]);
      if (tx < x + 24 || tx > x + w - 24 || ty < y + 20 || ty > y + h - 20) continue;
      seen.add(t.ref);
      this.box(tx - 17, ty - 13, 34, 26, '#0c0c0c', 5, '#f8c21c');
      this.text(t.ref, tx, ty + 1, 16, '#f8c21c', 'center', 700, 30);
    }
    // the aircraft
    g.save();
    g.translate(x + w / 2, y + h * 0.68);
    g.fillStyle = '#ffd84a';
    g.beginPath();
    const z = Math.max(0.55, (k * (s.kind === 'a320' ? 37 : 12)) / 34);
    for (const [a, b] of [
      [0, -17],
      [3, -8],
      [17, 3],
      [17, 6],
      [3, 2],
      [2, 11],
      [7, 15],
      [0, 14],
      [-7, 15],
      [-2, 11],
      [-3, 2],
      [-17, 6],
      [-17, 3],
      [-3, -8],
    ])
      g.lineTo(a * z, b * z);
    g.fill();
    g.restore();
  }
  /** The aircraft, the path flown to, and the target with its distance and course. */
  private miniMap(s: EfbState, x: number, y: number, w: number, h: number) {
    const { flight: f, nav } = s,
      c = this.chart(frame.region),
      n = nav.next,
      [e0, n0] = c.en(f.pos.x, f.pos.z),
      g = this.g;
    let view = { e: e0, n: n0, scale: 40 };
    if (n) {
      const [e1, n1] = c.en(n.x, n.z);
      // both in the picture, with some country around them
      view = {
        e: (e0 + e1) / 2,
        n: (n0 + n1) / 2,
        scale: Math.max(9, Math.abs(e1 - e0) / (w - 190), Math.abs(n1 - n0) / (h - 150)),
      };
    }
    g.save();
    g.beginPath();
    g.roundRect(x, y, w, h, 14);
    g.clip();
    c.draw(g, x, y, w, h, view, {
      plan: nav.plan,
      leg: nav.leg,
      big: true,
      plane: { x: f.pos.x, z: f.pos.z, track: this.track(f) },
    });
    if (n && !f.onGround) {
      // straight to the target
      const [e1, n1] = c.en(n.x, n.z),
        at = (e: number, q: number) => [x + w / 2 + (e - view.e) / view.scale, y + h / 2 - (q - view.n) / view.scale];
      g.beginPath();
      g.moveTo(...(at(e0, n0) as [number, number]));
      g.lineTo(...(at(e1, n1) as [number, number]));
      g.setLineDash([10, 9]);
      g.lineWidth = 3;
      g.strokeStyle = 'rgba(255,216,74,.9)';
      g.stroke();
      g.setLineDash([]);
    }
    if (n) {
      const dx = n.x - f.pos.x,
        dz = n.z - f.pos.z,
        dist = Math.hypot(dx, dz) / NM,
        course = ((((Math.atan2(dx, -dz) * 180) / Math.PI + frame.hdgMag) % 360) + 360) % 360,
        label = `${n.id}   ${dist.toFixed(1)} NM   ${String(Math.round(course) % 360 || 360).padStart(3, '0')}°`;
      g.fillStyle = 'rgba(8,13,19,.88)';
      g.fillRect(x, y + h - 46, w, 46);
      this.text(label, x + 18, y + h - 22, 25, COL.pink, 'left', 700, w - 190);
      this.text(
        `${(Math.round(f.tel.altFt / 10) * 10).toLocaleString('en')} ft`,
        x + w - 18,
        y + h - 22,
        25,
        COL.text,
        'right',
        650,
      );
    }
    g.restore();
    g.strokeStyle = COL.line;
    g.lineWidth = 2;
    g.beginPath();
    g.roundRect(x, y, w, h, 14);
    g.stroke();
  }
  private track(f: Flight) {
    return f.tel.gs > 5 ? Math.atan2(f.vel.x, -f.vel.z || 1e-6) : ((f.tel.hdg - frame.hdgMag) * Math.PI) / 180;
  }

  private chart(region: string) {
    let c = this.charts.get(region);
    if (!c) {
      c = new Chart(frame.region);
      this.charts.set(region, c);
      void c.ready.then(() => (this.acc = 1));
    }
    return c;
  }
  private drawMap(s: EfbState, x: number, y: number, w: number, h: number) {
    const { flight: f, nav } = s,
      c = this.chart(frame.region),
      fit = c.fit(nav.plan, s.draft.from, w, h, 90),
      [e, n] = c.en(f.pos.x, f.pos.z);
    this.view = this.follow ? { e, n, scale: Math.max(18, 95 * this.zoom) } : fit;
    c.draw(this.g, x, y, w, h, this.view, {
      plan: nav.plan,
      leg: nav.leg,
      big: true,
      plane: {
        x: f.pos.x,
        z: f.pos.z,
        track: this.track(f),
      },
    });
    const bx = x + w - 96;
    this.button('e:zoom:in', '+', bx, y + h - 290, 78, 78);
    this.button('e:zoom:out', '−', bx, y + h - 200, 78, 78);
    this.button('e:zoom:all', 'All', bx, y + h - 110, 78, 78, !this.follow);
    const t = f.tel;
    this.box(x + 16, y + 16, 520, 62, 'rgba(8,13,19,.86)', 12);
    this.text(`${t.ias.toFixed(0)} kt`, x + 36, y + 47, 25, COL.text, 'left', 650);
    this.text(`${(Math.round(t.altFt / 10) * 10).toLocaleString('en')} ft`, x + 150, y + 47, 25, COL.text, 'left', 650);
    this.text(
      nav.next ? `${nav.next.id}  ${Math.max(0, (nav.next.at - nav.along) / NM).toFixed(1)} NM` : '',
      x + 310,
      y + 47,
      25,
      COL.pink,
      'left',
      650,
    );
  }

  private drawList(s: EfbState, x: number, y: number, w: number, h: number) {
    const L = this.lists,
      p = L.list[L.page],
      f = s.flight;
    this.text(p.title, x, y + 14, 34, COL.text, 'left', 700);
    this.text(`${L.page + 1} of ${L.list.length}`, x + w, y + 14, 21, COL.dim, 'right');
    const rows = p.rows,
      rh = Math.min(74, (h - 190) / rows.length);
    rows.forEach(([what, target, key, vr, ok], i) => {
      const ry = y + 52 + i * rh,
        done = ok?.(f);
      this.box(x, ry, w, rh - 8, done ? '#12281d' : COL.card, 12, done ? '#245c3d' : COL.line);
      const g = this.g,
        m = ry + (rh - 8) / 2;
      if (ok) {
        g.beginPath();
        g.arc(x + 32, m, 14, 0, 7);
        g.strokeStyle = done ? COL.green : '#5b7186';
        g.lineWidth = 3;
        if (done) {
          g.fillStyle = '#1f7a4a';
          g.fill();
        }
        g.stroke();
        if (done) {
          g.beginPath();
          g.moveTo(x + 25, m);
          g.lineTo(x + 30, m + 6);
          g.lineTo(x + 40, m - 6);
          g.strokeStyle = '#fff';
          g.stroke();
        }
      }
      this.text(what, x + 64, m, 25, done ? '#bfe3cd' : COL.text, 'left', 600, 390);
      this.text(target, x + 480, m, 25, done ? COL.green : COL.amber, 'left', 600, 310);
      const how = s.xr ? vr : key;
      if (how) {
        this.box(x + w - 214, m - 20, 198, 40, '#22364d', 9);
        this.text(how, x + w - 115, m, 21, '#cfe2ff', 'center', 600, 186);
      }
    });
    if (p.note) this.text(p.note, x, y + h - 112, 23, COL.dim, 'left', 500, w);
    const bw = (w - 24) / 3;
    this.button('e:list:prev', '‹  Back', x, y + h - 78, bw, 74);
    this.button(
      'e:list:auto',
      L.auto ? 'Automatic ✓' : 'Automatic',
      x + bw + 12,
      y + h - 78,
      bw,
      74,
      L.auto,
      '#1f7a4a',
    );
    this.button('e:list:next', 'Next  ›', x + (bw + 12) * 2, y + h - 78, bw, 74);
  }

  private drawPlan(s: EfbState, x: number, y: number, w: number, h: number) {
    const d = s.draft,
      list = airportsIn(frame.region),
      perf = PERF[d.kind];
    this.text('New flight', x, y + 14, 34, COL.text, 'left', 700);
    this.text('Aircraft', x, y + 62, 19, COL.dim);
    const kinds: Kind[] = ['c172', 'f22', 'a320'],
      kw = (w - 24) / 3;
    kinds.forEach((k, i) => this.button(`draft:kind:${k}`, NAMES[k], x + i * (kw + 12), y + 80, kw, 66, d.kind === k));
    const pick = (label: string, id: 'from' | 'to', py: number) => {
      this.text(label, x, py, 19, COL.dim);
      // up to six beside each other, then a second row
      const cols = Math.min(6, list.length),
        rows = Math.ceil(list.length / cols),
        aw = (w - 10 * (cols - 1)) / cols,
        ah = rows > 1 ? 70 : 82;
      list.forEach((a, i) => {
        const short = a.len < perf.minRunway * (id === 'from' ? 0.9 : 1);
        this.button(
          `draft:${id}:${a.airport}`,
          a.name,
          x + (i % cols) * (aw + 10),
          py + 18 + Math.floor(i / cols) * (ah + 8),
          aw,
          ah,
          d[id] === a.airport,
          COL.blue,
          short ? 'too short' : rows > 1 ? a.icao : `${a.icao} · ${Math.round(a.len).toLocaleString('en')} m`,
        );
      });
    };
    pick('Take off from', 'from', y + 182);
    pick('Land at', 'to', y + (list.length > 6 ? 362 : 320));
    const low = list.length > 6 ? 82 : 0;
    this.text(
      d.from === d.to ? 'A circuit: around the airport and back.' : 'Cruise altitude',
      x,
      y + 460 + low,
      21,
      COL.dim,
    );
    if (d.from !== d.to) {
      this.button('draft:cruise:down', '−', x, y + 480 + low, 90, 74);
      this.box(x + 102, y + 480 + low, 260, 74, COL.card, 12, COL.line);
      this.text(`${d.cruise.toLocaleString('en')} ft`, x + 232, y + 517 + low, 30, COL.text, 'center', 650);
      this.button('draft:cruise:up', '+', x + 374, y + 480 + low, 90, 74);
    }
    this.button('draft:go', 'Start this flight', x, y + h - 96, w, 92, true);
    this.text(
      s.start === 'gate' ? 'You start at the gate.' : 'You start on the runway.',
      x + w,
      y + 517 + low,
      21,
      COL.dim,
      'right',
    );
  }

  private drawCrew(s: EfbState, x: number, y: number, w: number, h: number) {
    this.text('Copilot', x, y + 14, 34, COL.text, 'left', 700);
    if (s.kind === 'f22') {
      this.wrap(
        'The F-22 has one seat, so you are alone in here. The autopilot can still follow your route.',
        x,
        y + 74,
        25,
        w,
      );
      return;
    }
    const bw = (w - 24) / 3,
      m = s.crew.mode;
    const modes: [CrewMode, string, string][] = [
      ['off', 'Nobody', 'you do everything'],
      ['assist', 'Helps you', 'gear, flaps, calls'],
      ['fly', 'Flies for you', 'watch and learn'],
    ];
    modes.forEach(([id, a, b], i) =>
      this.button(`crew:${id}`, a, x + i * (bw + 12), y + 52, bw, 104, m === id, COL.blue, b),
    );
    this.text('Who sits next to you', x, y + 196, 19, COL.dim);
    (
      [
        ['f', 'Woman'],
        ['m', 'Man'],
        ['none', 'Voice only'],
      ] as const
    ).forEach(([id, a], i) => this.button(`look:${id}`, a, x + i * (bw + 12), y + 214, bw, 74, s.look === id));
    this.text('Said on this flight', x, y + 330, 19, COL.dim);
    this.box(x, y + 350, w, h - 354, COL.card, 14, COL.line);
    const rows = Math.floor((h - 380) / 40);
    s.crew.log
      .slice(0, rows)
      .forEach((l, i) => this.text(l, x + 22, y + 384 + i * 40, 24, i ? COL.dim : COL.text, 'left', 500, w - 40));
    if (!s.crew.log.length) this.text('Nothing yet.', x + 22, y + 384, 24, COL.dim);
  }

  private drawLearn(s: EfbState, x: number, y: number, w: number, h: number) {
    const list = LESSONS.filter((l) => !l.only || l.only.includes(s.kind));
    if (this.lesson < 0 || !list[this.lesson]) {
      this.text('Flight school', x, y + 14, 34, COL.text, 'left', 700);
      this.text(
        'Short lessons. The flight keeps going, so read them on the ground or with the autopilot on.',
        x,
        y + 56,
        21,
        COL.dim,
        'left',
        500,
        w,
      );
      const cw = (w - 12) / 2,
        rh = Math.min(108, (h - 90) / Math.ceil(list.length / 2));
      list.forEach((l, i) =>
        this.button(
          `e:lesson:${i}`,
          l.title,
          x + (i % 2) * (cw + 12),
          y + 84 + Math.floor(i / 2) * rh,
          cw,
          rh - 10,
          false,
          COL.blue,
          l.aim,
        ),
      );
      return;
    }
    const l = list[this.lesson],
      g = this.g,
      fh = l.figure === 'cockpit' ? 0 : 250;
    this.text(l.title, x, y + 14, 34, COL.text, 'left', 700);
    if (fh) {
      g.save();
      g.beginPath();
      g.roundRect(x, y + 44, w, fh, 14);
      g.clip();
      g.translate(x, y + 44);
      drawFigure(g, l.figure, w, fh);
      g.restore();
    }
    let by = y + 44 + fh + 34;
    for (const b of l.blocks) {
      this.text(b.h, x, by, 25, COL.text, 'left', 650);
      by += 34;
      if (b.p) by = this.wrap(b.p, x, by, 22, w) + 10;
      for (const r of b.t ?? []) {
        this.text(r[0], x, by, 21, '#9cc7ff', 'left', 600);
        this.text(r.slice(1).join('  ·  '), x + 230, by, 21, COL.dim, 'left', 500, w - 230);
        by += 33;
      }
    }
    const bw = (w - 24) / 3;
    this.button(`e:lesson:${Math.max(0, this.lesson - 1)}`, '‹  Back', x, y + h - 74, bw, 72);
    this.button('e:lesson:-1', 'All lessons', x + bw + 12, y + h - 74, bw, 72);
    this.button(
      `e:lesson:${Math.min(list.length - 1, this.lesson + 1)}`,
      'Next  ›',
      x + (bw + 12) * 2,
      y + h - 74,
      bw,
      72,
    );
  }

  private drawSim(s: EfbState, x: number, y: number, w: number) {
    const f = s.flight,
      bw = (w - 24) / 3,
      bh = 88;
    this.text('Settings', x, y + 14, 34, COL.text, 'left', 700);
    const b: [string, string, boolean?, string?][] = [
      ['rwy', 'Start on the runway', f.crashed],
      ['ops:gate', 'Start at the gate'],
      ['final', 'Practise a landing'],
      ['start', f.running ? 'Engine running' : 'Start the engine', !f.running, '#8a5a10'],
      ['park', 'Parking brake', f.ctl.park, '#8a5a10'],
      ['lights', 'Lights', s.lights, '#1f7a4a'],
      ['hour', s.time === 'live' ? `Time: real (${s.hour})` : `Time: ${s.time}`],
      ['clouds', `Clouds: ${{ random: 'surprise', clear: 'none', few: 'some', many: 'many' }[s.clouds]}`],
      ['weather', `Weather: ${s.weather === 'live' ? 'real' : s.weather}`],
      ['flood', `Cockpit light: ${Math.round(s.flood * 100)}%`],
      ...(s.xr
        ? ([
            ['stick', `Right stick: ${s.pick ? 'switches' : 'flying'}`, s.pick, '#1f7a4a'],
            ['sharp', `Sharp screens: ${s.sharp ? 'on' : 'off'}`, s.sharp, '#1f7a4a'],
          ] as [string, string, boolean, string][])
        : []),
      ['view', 'Outside view'],
      ['center', 'Re-centre view'],
      ['sound', s.muted ? 'Sound off' : 'Sound on', !s.muted, '#1f7a4a'],
      [
        'side',
        s.kind === 'f22'
          ? s.swapped
            ? 'Stick to the right'
            : 'Stick to the left'
          : s.swapped
            ? 'Sit on the left'
            : 'Sit on the right',
      ],
      ['range', 'Cockpit map range'],
      ...(s.kind === 'a320' ? ([['cold', 'Cold and dark']] as [string, string][]) : []),
      ...(s.kind === 'f22' ? ([['gear', 'Landing gear']] as [string, string][]) : []),
      ['airport', frame.region === 'ksba' ? 'Fly in Mumbai' : 'Fly in California'],
      ...(s.xr ? [] : ([['home', 'Main menu']] as [string, string][])),
    ];
    b.forEach(([id, a, on, col], i) =>
      this.button(
        id,
        a,
        x + (i % 3) * (bw + 12),
        y + 56 + Math.floor(i / 3) * (bh + 12),
        bw,
        bh,
        !!on,
        col ?? COL.blue,
      ),
    );
    if (s.stats) this.text(s.stats, x, H - 34, 20, COL.dim, 'left', 500, w);
  }
}
