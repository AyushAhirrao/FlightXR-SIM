// A320 flight deck: six display units, autopilot panel, pedestal, side sticks, seats and the overhead panel. Layout and
// proportions follow photographs of the real cockpit; the metric positions are in layout.ts.
import * as THREE from 'three';
import { onlyLight, type Pane, pane } from '../xr/panes';
import { capsFor, keyCap } from './caps';
import { crisp, crispTexture } from './crisp';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Airliner } from '../sim/a320';
import { A320, CONF } from '../sim/a320';
import type { Telemetry } from '../sim/flight';
import { RWY } from '../sim/places';
import type { PokeTarget } from './cabin';
import type { Ctx, PanelState } from './instruments';
import { drawMap } from './instruments';
import { DECK, LINER } from './layout';
import type { CabinMaterials } from './materials';
import { boxUV, detail } from './materials';
import {
  art,
  base,
  button,
  centrePanel,
  contact,
  fcuPanel,
  mcduPanel,
  pedestalTop,
  plate,
  quadrantScale,
  scale,
  seatCloth,
  shieldEnd,
  sidePanel,
  wingPanel,
  word,
} from './deckart';
import { ceilingAt, hullSection, insideHull, noseAt } from './linerframe';
import { buildOverhead } from './overhead';

const D2R = Math.PI / 180,
  GREEN = '#3cf07a',
  CYAN = '#4fd8ff',
  WHITE = '#f2f5f7',
  AMBER = '#ffa92e',
  MAG = '#ff6cf5',
  RED = '#ff4a3a',
  DIM = '#7d8a92',
  YEL = '#ffe23c';
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

export function buildLinerpit(M: CabinMaterials) {
  const root = new THREE.Group(),
    pit = new THREE.Group(),
    targets: PokeTarget[] = [];
  pit.position.copy(DECK);
  root.add(pit);
  const toDeck = new THREE.Matrix4().makeTranslation(DECK.x, DECK.y, DECK.z);
  const mesh = (g: THREE.BufferGeometry, m: THREE.Material, p: THREE.Object3D = pit) => {
    const o = new THREE.Mesh(g, m);
    p.add(o);
    return o;
  };
  const box = (
    w: number,
    h: number,
    d: number,
    r: number,
    m: THREE.Material,
    x: number,
    y: number,
    z: number,
    p: THREE.Object3D = pit,
  ) => {
    const o = mesh(
      boxUV(new RoundedBoxGeometry(w, h, d, detail(w, h, d), Math.min(r, w / 2.01, h / 2.01, d / 2.01)), 9),
      m,
      p,
    );
    o.position.set(x, y, z);
    return o;
  };
  const cyl = (r0: number, r1: number, h: number, m: THREE.Material, p: THREE.Object3D = pit, n = 20) =>
    mesh(new THREE.CylinderGeometry(r0, r1, h, n), m, p);
  /** On the pedestal (`from` left out or `eng`) a hand comes from above, on the panels from the front. */
  const target = (id: string, label: string, p: THREE.Vector3, r: number, from: THREE.Object3D = pit, turn = false) => {
    from.updateMatrix();
    const pos = p.clone(),
      flat = from === pit || from === eng,
      n = flat ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1).transformDirection(from.matrix);
    if (from !== pit) pos.applyMatrix4(from.matrix);
    const t: PokeTarget = { id, label, pos: pos.add(DECK), n, r, hot: 0, turn };
    targets.push(t);
    return t;
  };
  const eng = new THREE.Group();
  const blue = M.plastic(0x4a5359, 0.5), // the Airbus blue-grey
    dark = M.plastic(0x232729, 0.6),
    trim = M.plastic(0x3d4549, 0.55);
  for (const m of [blue, dark, trim]) m.envMapIntensity = 1.35;
  const painted = (map: THREE.Texture, rough = 0.6) =>
    crisp(
      new THREE.MeshStandardMaterial({
        map,
        roughness: rough,
        envMapIntensity: 1.35,
        normalMap: M.grain,
        normalScale: new THREE.Vector2(0.05, 0.05),
      }),
      'print',
    );
  /** textured plate, millimetres */
  const face = (w: number, h: number, m: THREE.Material, p: THREE.Object3D, x = 0, y = 0, z = 0) => {
    const o = mesh(new THREE.PlaneGeometry(w / 1000, h / 1000), m, p);
    o.position.set(x, y, z);
    // what is painted as a button also stands out like one
    const caps = capsFor((m as THREE.MeshStandardMaterial).map);
    if (caps) mesh(caps, m, o);
    return o;
  };
  const lathe = (pts: [number, number][], m: THREE.Material, p: THREE.Object3D, n = 28) =>
    mesh(
      new THREE.LatheGeometry(
        pts.map(([r, y]) => new THREE.Vector2(r, y)),
        n,
      ),
      m,
      p,
    );
  const knobM = M.plastic(0x9aa3a7, 0.38),
    inkM = M.plastic(0x101315, 0.4);
  /** rotary knob facing +z, with skirt and pointer line */
  const rotary = (x: number, y: number, z: number, r: number, p: THREE.Object3D, col = knobM) => {
    const k = new THREE.Group();
    k.position.set(x, y, z);
    k.rotation.x = Math.PI / 2;
    p.add(k);
    lathe(
      [
        [r * 1.22, 0],
        [r * 1.22, r * 0.22],
        [r * 1.02, r * 0.42],
        [r * 0.94, r * 1.5],
        [r * 0.8, r * 1.72],
        [0, r * 1.74],
      ],
      col,
      k,
    );
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2,
        f = mesh(new THREE.CylinderGeometry(r * 0.075, r * 0.085, r * 1.05, 6), col, k);
      f.position.set(Math.cos(a) * r * 0.97, r * 0.95, Math.sin(a) * r * 0.97);
    }
    const l = mesh(new THREE.BoxGeometry(r * 0.14, r * 0.05, r * 0.7), inkM, k);
    l.position.set(0, r * 1.74, -r * 0.45);
    return k;
  };

  // ---------- floor, walls, consoles ----------
  box(2.7, 0.03, 2.4, 0.005, M.carpet, 0, -1.2, -0.35);
  const wallM = painted(
    art(290, 230, 3, (g) => {
      base(g, 290, 230, '#50585c', 0.35);
      plate(g, 104, 26, 82, 202, false);
      plate(g, 108, 30, 74, 90, true);
      plate(g, 108, 124, 74, 102, true);
      for (const x of [10, 198]) for (const y of [20, 92, 160]) plate(g, x, y, 82, 64, true);
      button(g, 176, 128, 6, 12);
      word(g, 'PUSH', 145, 118, 4);
    }),
    0.75,
  );
  {
    // rear wall, cut to the shape of the fuselage
    const z = 0.7,
      g = new THREE.ShapeGeometry(
        new THREE.Shape(hullSection(z + DECK.z).map((v) => new THREE.Vector2(-v.x, v.y - DECK.y))),
      ),
      q = g.attributes.position;
    for (let i = 0; i < q.count; i++) g.attributes.uv.setXY(i, q.getX(i) / 2.9 + 0.5, (q.getY(i) + 0.1) / 2.3 + 0.5);
    const w = mesh(g, wallM);
    w.position.z = z;
    w.rotation.y = Math.PI;
  }
  const consoleM = painted(
    art(360, 1500, 1.5, (g) => {
      base(g, 360, 1500, '#434a4f', 0.1);
      plate(g, 8, 8, 344, 330);
      plate(g, 8, 346, 344, 360);
      plate(g, 8, 714, 344, 380);
      plate(g, 8, 1102, 344, 390);
      contact(g, 180, 180, 150, 150, 75, 16);
      word(g, 'STEERING', 180, 290, 11);
      contact(g, 180, 580, 176, 196, 60, 18);
      plate(g, 60, 760, 240, 150, true, 'rgba(0,0,0,.22)');
      g.fillStyle = '#b3261d';
      g.fillRect(76, 790, 208, 40);
      word(g, 'OXYGEN MASK', 180, 811, 20, '#fff', 700);
      word(g, 'PRESS TO TEST AND RESET', 180, 856, 10);
      word(g, 'STOWAGE', 180, 1300, 13);
    }),
  );
  for (const s of [-1, 1]) {
    const P: [number, number][] = [
      [0.8, -1.18],
      [0.8, -0.575],
      [0.812, -0.545],
      [0.838, -0.53],
      [1.17, -0.53],
      [1.29, -0.44],
      [1.36, -0.44],
      [1.36, -1.18],
    ];
    const sh = new THREE.Shape(P.map(([x, y]) => new THREE.Vector2(s * x, y))),
      g = new THREE.ExtrudeGeometry(sh, { depth: 1.52, bevelEnabled: false });
    const c = mesh(boxUV(g, 7), trim);
    c.position.z = -0.95;
    const t = face(360, 1500, consoleM, pit, s * 1.0, -0.5285, -0.2);
    t.rotation.x = -Math.PI / 2;
    // steering hand wheel
    const w = new THREE.Group();
    w.position.set(s * 1.0, -0.5, -0.77);
    w.rotation.set(0.25, 0, s * -0.15);
    pit.add(w);
    const ringT = mesh(new THREE.TorusGeometry(0.052, 0.0085, 12, 36), M.blackMatt, w);
    ringT.rotation.x = Math.PI / 2;
    ringT.position.y = 0.045;
    for (let i = 0; i < 3; i++) {
      const b = box(0.05, 0.008, 0.014, 0.003, M.blackMatt, 0, 0.042, 0, w);
      b.rotation.y = (i * Math.PI * 2) / 3;
      b.position.set(Math.cos(b.rotation.y) * 0.026, 0.042, -Math.sin(b.rotation.y) * 0.026);
    }
    lathe(
      [
        [0.03, -0.03],
        [0.026, 0],
        [0.016, 0.02],
        [0.014, 0.05],
        [0, 0.052],
      ],
      M.steel,
      w,
    );
    // cup holder, arm rest on its hinge
    const cup = mesh(new THREE.TorusGeometry(0.041, 0.005, 10, 32), M.steel);
    cup.rotation.x = Math.PI / 2;
    cup.position.set(s * 0.93, -0.523, 0.06);
    box(0.095, 0.045, 0.3, 0.022, M.pad, s * 0.89, -0.455, 0.06);
    box(0.03, 0.08, 0.05, 0.01, M.steel, s * 0.89, -0.5, 0.16);
    // side wall lining under the windows: two stepped rails, grab rail, map light
    box(0.05, 0.075, 1.05, 0.02, trim, s * 1.255, -0.335, -0.42);
    box(0.07, 0.03, 1.0, 0.012, dark, s * 1.225, -0.285, -0.42);
    box(0.024, 0.024, 0.2, 0.01, M.steel, s * 1.2, -0.24, -0.38);
    for (const q of [-1, 1]) box(0.02, 0.04, 0.02, 0.006, M.steel, s * 1.205, -0.255, -0.38 + q * 0.085);
    // pedals with ribs
    for (const q of [-1, 1]) {
      const p = new THREE.Group();
      p.position.set(s * LINER.seatX + q * 0.1, -0.96, -1.0);
      p.rotation.x = -0.42;
      pit.add(p);
      box(0.092, 0.17, 0.014, 0.006, M.steel, 0, 0, 0, p);
      for (let i = 0; i < 6; i++) box(0.082, 0.007, 0.008, 0.002, M.blackMatt, 0, -0.06 + i * 0.024, 0.009, p);
      box(0.03, 0.3, 0.02, 0.005, dark, 0, 0.18, -0.03, p);
    }
    box(0.36, 0.05, 0.5, 0.02, dark, s * LINER.seatX, -1.17, -0.75);
  }
  box(2.2, 0.55, 0.04, 0.01, M.blackMatt, 0, -0.95, -1.1);

  // ---------- glareshield with the autopilot panel ----------
  {
    const P: number[] = [],
      I: number[] = [],
      N = 36;
    const rows: [number, number, number][] = [
      [-0.648, 0.99, -0.212],
      [-0.642, 1.0, -0.202],
      [-0.65, 1.01, -0.193],
      [-0.675, 1.02, -0.188],
      [-0.95, 1.0, -0.187],
      [-1.35, 0.72, -0.212],
      [-1.75, 0.4, -0.27],
    ];
    rows.forEach(([z, w, y], j) => {
      for (let i = 0; i <= N; i++) {
        const t = (i / N) * 2 - 1;
        P.push(t * w, y + (j < 2 ? 0.012 : 0.014) * Math.pow(Math.abs(t), 4), z + 0.15 * Math.pow(Math.abs(t), 2.4));
      }
    });
    for (let j = 0; j < rows.length - 1; j++)
      for (let i = 0; i < N; i++) {
        const a = j * (N + 1) + i;
        I.push(a, a + 1, a + N + 1, a + 1, a + N + 2, a + N + 1);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setIndex(I);
    g.computeVertexNormals();
    const pad = M.pad.clone();
    pad.side = THREE.DoubleSide;
    pad.color.setHex(0x181b1d);
    pad.envMapIntensity = 0.75;
    pad.roughnessMap = null;
    pad.roughness = 0.92;
    pad.normalScale.setScalar(0.5);
    mesh(boxUV(g, 5), pad);
  }
  const shield = new THREE.Group();
  shield.position.set(0, -0.246, -0.662);
  shield.rotation.x = -0.12;
  pit.add(shield);
  box(0.8, 0.09, 0.05, 0.006, blue, 0, 0, -0.0265, shield);
  face(800, 88, painted(fcuPanel()), shield, 0, 0, 0);
  box(1.9, 0.13, 0.012, 0.004, dark, 0, -0.01, -0.085, shield); // closes the joints from behind
  const endM = painted(shieldEnd());
  // master warning and master caution: light up with a failure, push to silence
  const lamps = [0x8c1b14, 0x9a6410].map((c) => {
    const l = M.plastic(c, 0.3);
    l.emissive.setHex(c === 0x8c1b14 ? 0xff2a18 : 0xffa020);
    return l;
  });
  for (const s of [-1, 1]) {
    const e = new THREE.Group();
    e.position.set(s * 0.655, 0, 0.036);
    e.rotation.y = s * -0.28;
    shield.add(e);
    box(0.52, 0.09, 0.05, 0.006, blue, 0, 0, -0.0265, e);
    face(520, 86, endM, e);
    e.updateMatrix();
    [-0.139, -0.095].forEach((x, i) => {
      mesh(keyCap(0.025, 0.018, 0.007), lamps[i], e).position.set(x, -0.004, 0);
      const at = new THREE.Vector3(x, -0.004, 0.01).applyMatrix4(e.matrix);
      target('master', i ? 'MASTER CAUTION' : 'MASTER WARNING', at, 0.018, shield);
    });
  }

  interface Screen {
    draw: (g: Ctx, t: Telemetry, s: PanelState) => void;
    g: Ctx;
    tex: THREE.CanvasTexture;
    every: number;
    acc: number;
  }
  const screens: Screen[] = [];
  const surface = (W: number, H: number, hz: number, draw: Screen['draw']) => {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    crispTexture(tex);
    screens.push({ draw, g: c.getContext('2d'), tex, every: 1 / hz, acc: 9 - screens.length });
    return crisp(new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, fog: false }), 'screen');
  };
  const text = (g: Ctx, s: string, x: number, y: number, px: number, col = WHITE, al: CanvasTextAlign = 'left') => {
    // small print grows most: 20 px here is half a degree in the headset
    g.font = `700 ${px < 30 ? Math.round(px * 0.8 + 7) : px}px "Helvetica Neue", Arial, sans-serif`;
    g.textAlign = al;
    g.textBaseline = 'middle';
    g.fillStyle = col;
    g.fillText(s, x, y);
  };
  const L = (s: PanelState) => s.flight as Airliner;
  const blank = (g: Ctx, W = 512, H = 512) => {
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.setLineDash([]);
    g.fillStyle = '#030506';
    g.fillRect(0, 0, W, H);
  };
  /** Displays go dark without generator, APU or ground power. */
  const powered =
    (draw: Screen['draw']): Screen['draw'] =>
    (g, t, s) => {
      blank(g);
      if (!L(s).sys.ac) return;
      // clear of the frame on all sides
      g.setTransform(0.965, 0, 0, 0.965, 9, 9);
      draw(g, t, s);
      g.setTransform(1, 0, 0, 1, 0, 0);
    };

  // ---------- autopilot panel (FCU) ----------
  let fcuMesh: THREE.Mesh;
  const fcuMat = surface(1024, 128, 8, (g, _t, s) => {
    blank(g, 1024, 128);
    const f = L(s),
      a = f.ap;
    if (!f.sys.ac) return;
    const put = (x: number, h: string, v: string) => {
      text(g, h, x, 26, 24, '#ffb060', 'center');
      g.font = 'bold 66px Menlo, "Courier New", monospace';
      g.fillStyle = '#ffb060';
      g.textAlign = 'center';
      g.fillText(v, x, 86);
    };
    put(120, 'SPD', String(Math.round(a.spd)));
    put(
      360,
      a.lat === 'LOC' ? 'LOC' : 'HDG',
      a.lat === 'LOC' ? '---' : String(((Math.round(a.hdg) % 360) + 360) % 360).padStart(3, '0'),
    );
    put(640, 'ALT', String(Math.round(a.alt)).padStart(5, '0'));
    put(
      900,
      'V/S',
      a.ver === 'VS' ? (a.vs >= 0 ? '+' : '-') + String(Math.abs(Math.round(a.vs))).padStart(4, '0') : '-----',
    );
  });
  {
    const m = (fcuMesh = mesh(new THREE.PlaneGeometry(0.4, 0.024), fcuMat, shield));
    m.position.set(0, 0.026, 0.0006);
    const knobs: [string, string, number][] = [
      ['spd', 'SPEED', -0.153],
      ['hdg', 'HEADING', -0.06],
      ['alt', 'ALTITUDE', 0.05],
      ['vs', 'UP / DOWN RATE', 0.152],
    ];
    for (const [id, name, x] of knobs) {
      const k = rotary(x, -0.016, 0, 0.0115, shield);
      k.userData.dyn = true;
      target('turn:' + id, name, new THREE.Vector3(x, -0.016, 0.021), 0.016, shield, true).spin = k;
    }
    const buttons: [string, string, string, number, number][] = [
      ['ap', 'AP 1', 'AUTOPILOT', -0.005, -0.006],
      ['athr', 'A/THR', 'AUTOTHRUST', -0.005, -0.03],
      ['appr', 'APPR', 'APPROACH (ILS)', 0.103, -0.018],
    ];
    for (const [id, , name, x, y] of buttons) {
      mesh(keyCap(0.022, 0.0155, 0.0078), M.black, shield).position.set(x, y, 0);
      target('ap:' + id, name, new THREE.Vector3(x, y, 0.009), 0.0125, shield);
    }
    // button legends and lamps
    const lamp = surface(1024, 246, 5, (g, _t, s) => {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, 1024, 246);
      const a = L(s).ap,
        dc = L(s).sys.dc;
      const b = (x: number, y: number, name: string, on: boolean) => {
        text(g, name, x, y - 12, 35, dc ? WHITE : '#6b7478', 'center');
        if (on && dc) {
          g.fillStyle = GREEN;
          for (let i = 0; i < 3; i++) g.fillRect(x - 32, y + 10 + i * 8, 64, 5);
        }
      };
      b(256, 63, 'AP 1', a.on);
      b(256, 183, 'A/THR', a.athr);
      b(798, 123, 'APPR', a.appr);
    });
    lamp.transparent = true;
    const o = mesh(new THREE.PlaneGeometry(0.0204 * 10, 0.049), lamp, shield);
    // canvas is 1024 px wide for 0.204 m; button columns fall on 256 and 798 px
    o.position.set(-0.005 + (512 - 256) * (0.204 / 1024), -0.018, 0.0086);
    for (const s of [-1, 1]) {
      for (let i = 0; i < 5; i++)
        mesh(keyCap(0.0145, 0.0105, 0.0045), M.black, shield).position.set(s * (0.235 + i * 0.026), 0.0225, 0);
      const [a, , c] = [0.262, 0.324, 0.372].map((x, i) =>
        rotary(s * x, i < 2 ? -0.014 : -0.012, 0, i < 2 ? 0.0088 : 0.0085, shield, i < 2 ? inkM : knobM),
      );
      a.userData.dyn = c.userData.dyn = true;
      target('turn:range', 'MAP RANGE', new THREE.Vector3(s * 0.262, -0.014, 0.017), 0.014, shield, true).spin = a;
      target(
        'turn:screens',
        'SCREEN BRIGHTNESS',
        new THREE.Vector3(s * 0.372, -0.012, 0.016),
        0.014,
        shield,
        true,
      ).spin = c;
    }
  }

  // ---------- main instrument panel ----------
  const panel = new THREE.Group();
  panel.position.set(0, -0.5, -0.745);
  panel.rotation.x = -0.19;
  pit.add(panel);
  box(1.6, 0.36, 0.02, 0.006, blue, 0, 0, -0.0105, panel);
  box(0.565, 0.425, 0.03, 0.006, blue, 0, -0.005, -0.004, panel);
  face(560, 420, painted(centrePanel()), panel, 0, -0.005, 0.0115);
  const sideM = painted(sidePanel()),
    wingM = painted(wingPanel());
  for (const s of [-1, 1]) {
    face(520, 340, sideM, panel, s * 0.531, 0.01, 0.0002);
    // outer panel, turned towards the pilot, lower corner cut away for the knees
    const w = new THREE.Group();
    w.position.set(s * 0.789, 0.01, 0);
    w.rotation.y = s * -0.62;
    panel.add(w);
    const P: [number, number][] = [
        [0, 0.17],
        [0.23, 0.17],
        [0.23, -0.04],
        [0.13, -0.17],
        [0, -0.17],
      ],
      sh = new THREE.Shape(P.map(([x, y]) => new THREE.Vector2(s * x, y))),
      g = new THREE.ShapeGeometry(sh),
      at = g.attributes.position,
      uv = g.attributes.uv;
    for (let i = 0; i < at.count; i++)
      uv.setXY(i, s > 0 ? at.getX(i) / 0.23 : 1 + at.getX(i) / 0.23, at.getY(i) / 0.34 + 0.5);
    mesh(g, wingM, w);
    const caps = capsFor(wingM.map);
    if (caps) mesh(caps, wingM, w).position.x = s * 0.115;
    const back = mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.02, bevelEnabled: false }), blue, w);
    back.position.z = -0.0205;
  }
  const DU = 0.163;
  // display frame: one extruded ring with rounded corners, slightly bevelled
  const frameG = (() => {
    const rr = (sh: THREE.Shape | THREE.Path, h: number, r: number) => {
      sh.moveTo(-h + r, -h);
      sh.lineTo(h - r, -h);
      sh.quadraticCurveTo(h, -h, h, -h + r);
      sh.lineTo(h, h - r);
      sh.quadraticCurveTo(h, h, h - r, h);
      sh.lineTo(-h + r, h);
      sh.quadraticCurveTo(-h, h, -h, h - r);
      sh.lineTo(-h, -h + r);
      sh.quadraticCurveTo(-h, -h, -h + r, -h);
    };
    const o = new THREE.Shape();
    rr(o, DU / 2 + 0.012, 0.014);
    const hole = new THREE.Path();
    rr(hole, DU / 2 - 0.001, 0.011);
    o.holes.push(hole);
    return new THREE.ExtrudeGeometry(o, {
      depth: 0.008,
      bevelEnabled: true,
      bevelSize: 0.0018,
      bevelThickness: 0.002,
      bevelSegments: 2,
      curveSegments: 6,
    });
  })();
  const bezelM = new THREE.MeshStandardMaterial({ color: 0x17191b, roughness: 0.42, envMapIntensity: 1.2 });
  const glassM = new THREE.MeshStandardMaterial({
    color: 0x000000,
    roughness: 0.07,
    ...onlyLight,
    envMapIntensity: 0.38,
  });
  /** displays that can be handed to the headset; side: -1 captain, 1 first officer, 0 both */
  const panes: (Pane & { side: number })[] = [],
    show = (m: THREE.Mesh, mat: THREE.Material, side = 0) =>
      pane(panes, m, (mat as THREE.MeshBasicMaterial).map, { side } as Partial<Pane>);
  show(fcuMesh, fcuMat);
  const unit = (x: number, y: number, mat: THREE.Material, z = 0) => {
    const f = mesh(frameG, bezelM, panel);
    f.position.set(x, y, z);
    show(face(DU * 1000 + 1, DU * 1000 + 1, mat, panel, x, y, z + 0.0072), mat, Math.abs(x) > 0.3 ? Math.sign(x) : 0);
    face(DU * 1000, DU * 1000, glassM, panel, x, y, z + 0.0078).renderOrder = 4;
    for (const [a, b] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ]) {
      const s = cyl(0.003, 0.003, 0.002, M.steel, panel, 10);
      s.rotation.x = Math.PI / 2;
      s.position.set(x + a * (DU / 2 + 0.0065), y + b * (DU / 2 + 0.0065), z + 0.0105);
    }
  };
  const pfd = surface(512, 512, 18, powered(drawPfd)),
    nd = surface(512, 512, 5, powered(drawNd)),
    ewd = surface(512, 512, 8, powered(drawEwd)),
    sd = surface(512, 512, 3, powered(drawSd));
  for (const s of [-1, 1]) {
    unit(s * 0.632, 0.07, pfd);
    unit(s * 0.432, 0.07, nd);
    // chrome table rail and the padded flaps below it
    const rail = cyl(0.0065, 0.0065, 0.42, M.chrome, panel, 16);
    rail.rotation.z = Math.PI / 2;
    rail.position.set(s * 0.531, -0.064, 0.006);
    for (const q of [-1, 1]) box(0.014, 0.02, 0.014, 0.004, dark, s * 0.531 + q * 0.2, -0.064, 0.003, panel);
    for (let i = 0; i < 3; i++)
      box(0.142, 0.052, 0.045, 0.018, trim, s * 0.531 + (i - 1) * 0.151, -0.128, 0.008, panel);
  }
  unit(-0.02, 0.099, ewd, 0.012);
  unit(-0.02, -0.091, sd, 0.012);
  // standby instruments
  const stby = surface(256, 384, 5, (g, t, s) => {
    blank(g, 256, 384);
    if (!L(s).sys.dc) return;
    g.save();
    g.beginPath();
    g.rect(28, 90, 200, 200);
    g.clip();
    g.translate(128, 190);
    g.rotate(-t.bank * D2R);
    g.fillStyle = '#2f7fd0';
    g.fillRect(-250, -700, 500, 700 + t.pitch * 4);
    g.fillStyle = '#6d4a26';
    g.fillRect(-250, t.pitch * 4, 500, 700);
    g.fillStyle = WHITE;
    g.fillRect(-250, t.pitch * 4 - 1.5, 500, 3);
    g.restore();
    g.fillStyle = YEL;
    g.fillRect(70, 187, 34, 6);
    g.fillRect(152, 187, 34, 6);
    text(g, t.ias.toFixed(0), 36, 48, 46, WHITE);
    text(g, 'kt', 124, 52, 22, DIM);
    text(g, t.altFt.toFixed(0), 220, 336, 46, WHITE, 'right');
  });
  box(0.088, 0.128, 0.016, 0.008, M.black, -0.178, 0.085, 0.012, panel);
  show(mesh(new THREE.PlaneGeometry(0.076, 0.114), stby, panel), stby).position.set(-0.178, 0.085, 0.0204);
  for (const y of [-0.035, -0.125]) {
    const k = new THREE.Group();
    k.position.set(-0.178, y, 0.0115);
    k.rotation.x = Math.PI / 2;
    panel.add(k);
    lathe(
      [
        [0.036, 0],
        [0.036, 0.004],
        [0.033, 0.009],
        [0.0295, 0.0095],
        [0.0285, 0.004],
      ],
      M.black,
      k,
      36,
    );
  }
  const round = (m: THREE.MeshBasicMaterial) =>
    pane(panes, mesh(new THREE.CircleGeometry(0.029, 32), m, panel), m.map, {
      size: [0.058, 0.058],
      side: 0,
    } as Partial<Pane>);
  const clockM = surface(256, 256, 2, (g, t, s) => {
    blank(g, 256, 256);
    if (!L(s).sys.dc) return;
    const m = Math.floor(s.time / 60),
      q = Math.floor(s.time % 60);
    text(g, 'TIME', 128, 60, 26, DIM, 'center');
    text(g, `${String(m).padStart(2, '0')}:${String(q).padStart(2, '0')}`, 128, 130, 76, GREEN, 'center');
    text(g, `${(s.flight.fuel / 1000).toFixed(1)} t`, 128, 200, 34, WHITE, 'center');
    void t;
  });
  round(clockM).position.set(-0.178, -0.035, 0.0165);
  const brk = surface(256, 256, 4, (g, t, s) => {
    blank(g, 256, 256);
    const f = L(s);
    if (!f.sys.dc) return;
    text(g, 'BRAKES', 128, 50, 28, DIM, 'center');
    for (const [x, v] of [
      [84, f.ctl.brakeL],
      [172, f.ctl.brakeR],
    ]) {
      g.fillStyle = '#1b262c';
      g.fillRect(x - 16, 80, 32, 120);
      g.fillStyle = f.ctl.park ? AMBER : GREEN;
      const k = f.ctl.park ? 1 : v;
      g.fillRect(x - 16, 200 - 120 * k, 32, 120 * k);
    }
    void t;
  });
  round(brk).position.set(-0.178, -0.125, 0.0165);

  // right of the centre displays: gear lights, autobrake, gear lever
  const gearM = surface(256, 256, 4, (g, t, s) => {
    blank(g, 256, 256);
    g.fillStyle = '#50585d';
    g.fillRect(0, 0, 256, 256);
    const f = L(s),
      dc = f.sys.dc,
      b = f.sys.sw.autobrk;
    text(g, 'LDG GEAR', 128, 20, 24, WHITE, 'center');
    for (let i = 0; i < 3; i++) {
      const x = 48 + i * 80,
        up = i === 1 ? 0 : 0;
      g.fillStyle = '#0a0d0e';
      g.fillRect(x - 32, 38 + up, 64, 56);
      if (!dc) continue;
      if (t.gear > 0.98) {
        g.fillStyle = GREEN;
        g.beginPath();
        g.moveTo(x - 18, 48);
        g.lineTo(x + 18, 48);
        g.lineTo(x, 84);
        g.fill();
      } else if (t.gear > 0.02) text(g, 'UNLK', x, 66, 22, RED, 'center');
    }
    text(g, 'AUTO BRK', 128, 124, 24, WHITE, 'center');
    ['LO', 'MED', 'MAX'].forEach((n, i) => {
      const x = 48 + i * 80;
      g.fillStyle = '#0a0d0e';
      g.fillRect(x - 32, 144, 64, 60);
      if (dc) text(g, n, x, 160, 20, DIM, 'center');
      if (dc && b === i + 1) text(g, 'ON', x, 188, 24, '#58a8ff', 'center');
    });
    text(
      g,
      f.sys.sw.spoilArm ? 'GND SPLR ARMED' : 'GND SPLR OFF',
      128,
      232,
      20,
      f.sys.sw.spoilArm ? GREEN : DIM,
      'center',
    );
  });
  show(mesh(new THREE.PlaneGeometry(0.11, 0.11), gearM, panel), gearM).position.set(0.175, 0.121, 0.0122);
  target('sw:autobrk', 'AUTOBRAKE', new THREE.Vector3(0.175, 0.11, 0.016), 0.032, panel);

  // ---------- pedestal ----------
  const top = -0.548,
    PZ = (mm: number) => -0.415 + mm / 1000; // front edge of the top plate at 0 mm
  {
    // sides slope in towards the floor
    const sh = new THREE.Shape(
      [
        [-0.232, top],
        [0.232, top],
        [0.232, top - 0.05],
        [0.2, -1.18],
        [-0.2, -1.18],
        [-0.232, top - 0.05],
      ].map(([x, y]) => new THREE.Vector2(x, y)),
    );
    const g = mesh(boxUV(new THREE.ExtrudeGeometry(sh, { depth: 0.76, bevelEnabled: false }), 7), blue);
    g.position.z = -0.415;
    const f = face(460, 760, painted(pedestalTop()), pit, 0, top + 0.0006, PZ(380));
    f.rotation.x = -Math.PI / 2;
  }
  box(0.44, 0.5, 0.26, 0.012, blue, 0, -0.9, -0.55);
  {
    const f = new THREE.Group(); // sloping front with the two flight-management keyboards
    f.position.set(0, -0.605, -0.555);
    f.rotation.x = -1.24;
    pit.add(f);
    box(0.46, 0.245, 0.05, 0.01, blue, 0, 0, -0.026, f);
    face(
      158,
      240,
      painted(
        art(158, 240, 2.6, (g) => {
          base(g, 158, 240, '#50585d', 0.2);
          plate(g, 1, 1, 156, 238);
          word(g, 'SWITCHING', 79, 14, 4.6);
          ['ATT HDG', 'AIR DATA', 'EIS DMC', 'ECAM/ND'].forEach((t, i) => {
            scale(g, 22 + i * 38, 44, 10, ['CAPT', 'NORM', 'F/O'], -1, 1, 3);
            word(g, t, 22 + i * 38, 66, 3.6);
          });
          word(g, 'ECAM', 79, 92, 5);
          word(g, 'UPPER DISPLAY\nLOWER DISPLAY', 40, 104, 3.2);
          ['ENG', 'BLEED', 'PRESS', 'ELEC', 'HYD', 'FUEL', 'APU', 'COND', 'DOOR', 'WHEEL', 'F/CTL', 'ALL'].forEach(
            (t, i) =>
              button(g, 60 + (i % 4) * 26, 132 + Math.floor(i / 4) * 20, 22, 14, t, i === 9 ? '#3cf07a' : '#dfe5e7'),
          );
          ['CLR', 'STS', 'RCL', 'CLR'].forEach((t, i) => button(g, 24 + i * 36, 206, 26, 15, t));
          button(g, 24, 134, 22, 16, 'T.O\nCONFIG');
          button(g, 24, 164, 22, 18, 'EMER', '#ff7566');
        }),
      ),
      f,
      0,
      0,
      0.0004,
    );
    for (let i = 0; i < 4; i++) rotary(-0.057 + i * 0.038, 0.076, 0, 0.0068, f);
    const keysM = painted(mcduPanel());
    const mcdu = surface(320, 240, 1, (g, t, s) => {
      blank(g, 320, 240);
      if (!L(s).sys.ac) return;
      const v = L(s);
      text(g, 'A320  PERF APPR', 160, 18, 20, WHITE, 'center');
      const row = (y: number, a: string, b: string, c = GREEN) => {
        text(g, a, 10, y, 17, WHITE);
        text(g, b, 310, y, 20, c, 'right');
      };
      row(52, 'DEST', `${RWY.icao} / ${RWY.id}`, CYAN);
      row(82, 'ILS', `${RWY.ident} ${RWY.freq}`, CYAN);
      row(112, 'GW', `${(v.mass() / 1000).toFixed(1)} t`);
      row(142, 'VLS', `${v.vls.toFixed(0)} kt`);
      row(172, 'VAPP', `${(v.vls + 5).toFixed(0)} kt`, CYAN);
      row(202, 'DIST', `${t.dme.toFixed(1)} nm`);
    });
    for (const s of [-1, 1]) {
      face(150, 240, keysM, f, s * 0.155, 0, 0.0006);
      box(0.108, 0.084, 0.006, 0.004, M.black, s * 0.155, 0.068, 0.001, f);
      show(face(98, 73, mcdu, f, s * 0.155, 0.068, 0.0045), mcdu, s);
      face(98, 73, glassM, f, s * 0.155, 0.068, 0.0052).renderOrder = 4;
    }
  }
  // thrust lever quadrant
  const q = LINER.thrust;
  const drum = (r: number, w: number, m: THREE.Material, x: number, open = false) => {
    const d = mesh(new THREE.CylinderGeometry(r, r, w, 48, 1, open).rotateZ(Math.PI / 2), m);
    d.position.set(x, q.y - 0.01, q.z);
    return d;
  };
  drum(0.097, 0.13, dark, 0);
  const levers = new THREE.Group();
  levers.position.set(0, q.y, q.z);
  pit.add(levers);
  const scaleM = painted(quadrantScale(), 0.5);
  for (const s of [-1, 1]) {
    // printed scale wrapped over the drum
    const g = new THREE.CylinderGeometry(0.0978, 0.0978, 0.026, 30, 1, true, -1.25, 2.5),
      uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, s > 0 ? uv.getY(i) : 1 - uv.getY(i), 1 - uv.getX(i));
    // cylinder angle 0 is +z; turn it so the strip is centred on top with its start in front
    g.rotateY(Math.PI)
      .rotateZ(Math.PI / 2)
      .rotateX(Math.PI / 2);
    const st = mesh(g, scaleM);
    st.position.set(s * 0.0525, q.y - 0.01, q.z);
    // lever: arm, barrel grip with the red disconnect button, reverser latch
    const arm = new THREE.Shape(
      [
        [-0.011, 0.02],
        [0.013, 0.02],
        [0.011, 0.085],
        [0.016, 0.118],
        [-0.012, 0.118],
        [-0.014, 0.085],
      ].map(([z, y]) => new THREE.Vector2(z, y)),
    );
    const a = mesh(
      new THREE.ExtrudeGeometry(arm, {
        depth: 0.026,
        bevelEnabled: true,
        bevelSize: 0.002,
        bevelThickness: 0.002,
        bevelSegments: 2,
      }),
      M.blackMatt,
      levers,
    );
    a.rotation.y = -Math.PI / 2;
    a.position.x = s * 0.0215 + 0.013;
    const head = mesh(new THREE.CapsuleGeometry(0.0185, 0.022, 8, 22).rotateZ(Math.PI / 2), M.blackMatt, levers);
    head.position.set(s * 0.0215, q.len, 0);
    head.scale.set(1, 1, 1.18);
    for (const k of [-0.008, 0.008]) {
      const ringK = mesh(new THREE.TorusGeometry(0.0187, 0.0012, 6, 28).rotateY(Math.PI / 2), M.gloss, levers);
      ringK.position.set(s * 0.0215 + k, q.len, 0);
      ringK.scale.z = 1.18;
    }
    const red = cyl(0.0072, 0.0072, 0.005, M.red, levers);
    red.rotation.z = Math.PI / 2;
    red.position.set(s * 0.0505, q.len, 0);
    box(0.012, 0.05, 0.007, 0.003, M.steel, s * 0.0215, q.len - 0.032, -0.026, levers);
    // trim wheels with white index marks
    const w = new THREE.Group();
    w.position.set(s * 0.082, q.y - 0.02, q.z);
    pit.add(w);
    const tyre = mesh(
      new THREE.LatheGeometry(
        [
          [0.07, -0.011],
          [0.112, -0.0125],
          [0.118, -0.009],
          [0.1195, 0],
          [0.118, 0.009],
          [0.112, 0.0125],
          [0.07, 0.011],
        ].map(([r, y]) => new THREE.Vector2(r, y)),
        52,
      ).rotateZ(Math.PI / 2),
      M.blackMatt,
      w,
    );
    void tyre;
    for (let i = 0; i < 26; i++) {
      const t = (i / 26) * Math.PI * 2,
        rib = mesh(new THREE.BoxGeometry(0.019, 0.0012, 0.003), i % 13 ? M.gloss : M.white, w);
      rib.position.set(0, Math.cos(t) * 0.1191, Math.sin(t) * 0.1191);
      rib.rotation.x = t;
    }
  }
  // speed brake and flap levers
  const spoiler = new THREE.Group(),
    flaps = new THREE.Group();
  pit.add(spoiler, flaps);
  for (const [g, l, n] of [
    [spoiler, LINER.spoiler, 'SPEED BRAKE'],
    [flaps, LINER.flaps, 'FLAPS'],
  ] as const) {
    box(0.016, 0.012, 0.15, 0.004, dark, l.x, top + 0.003, l.z + 0.054);
    box(0.007, 0.006, 0.136, 0.002, M.blackMatt, l.x, top + 0.0075, l.z + 0.054);
    box(0.0075, 0.085, 0.012, 0.003, M.steel, 0, -0.045, 0, g);
    const h = mesh(
      new THREE.CapsuleGeometry(0.0095, n === 'FLAPS' ? 0.026 : 0.03, 6, 18).rotateZ(Math.PI / 2),
      n === 'FLAPS' ? M.white : M.blackMatt,
      g,
    );
    h.scale.z = 1.3;
    const marks = n === 'FLAPS' ? ['0', '1', '2', '3', 'FULL'] : ['RET', '', '1/2', '', 'FULL'];
    const m = face(
      26,
      150,
      painted(
        art(26, 150, 5, (c) => {
          c.fillStyle = '#54636e';
          c.fillRect(0, 0, 26, 150);
          marks.forEach((t, i) => word(c, t, 14, 21 + i * 27, t.length > 2 ? 7.5 : 12));
          c.fillStyle = '#e9eef0';
          for (let i = 0; i < 5; i++) c.fillRect(0, 20.4 + i * 27, 4, 1.2);
        }),
      ),
      pit,
      l.x + (n === 'FLAPS' ? -0.027 : 0.027),
      top + 0.0014,
      l.z + 0.054,
    );
    m.rotation.x = -Math.PI / 2;
  }
  // engine master switches and mode selector
  const masters: THREE.Object3D[] = [];
  eng.position.set(0, top - 0.002, PZ(402) - 0.006);
  pit.add(eng);
  for (const s of [-1, 1]) {
    const g = new THREE.Group();
    g.position.set(s * 0.055, 0.006, 0.006);
    eng.add(g);
    box(0.013, 0.036, 0.013, 0.004, M.steel, 0, 0.018, 0, g);
    box(0.021, 0.014, 0.021, 0.005, M.white, 0, 0.038, 0, g);
    g.userData.dyn = true;
    masters.push(g);
    target(
      s < 0 ? 'sw:eng1' : 'sw:eng2',
      s < 0 ? 'ENGINE 1 MASTER' : 'ENGINE 2 MASTER',
      new THREE.Vector3(s * 0.055, 0.036, 0.006),
      0.024,
      eng,
    );
  }
  const mode = rotary(0, 0.003, 0.006, 0.0115, eng);
  mode.rotation.x = 0;
  // parking brake
  const park = new THREE.Group();
  park.position.set(0.163, top + 0.004, PZ(560));
  park.userData.dyn = true;
  pit.add(park);
  cyl(0.013, 0.015, 0.014, M.steel, park).position.y = 0.005;
  box(0.05, 0.013, 0.014, 0.005, M.blackMatt, 0, 0.017, 0, park);
  target('sw:park', 'PARKING BRAKE', new THREE.Vector3(0.163, top + 0.02, PZ(560)), 0.03);
  box(0.03, 0.012, 0.03, 0.004, M.black, -0.163, top + 0.005, PZ(560));
  target('sw:spoilArm', 'GROUND SPOILERS', new THREE.Vector3(-0.163, top + 0.014, PZ(560)), 0.026);
  // ---------- side sticks ----------
  const rubber = M.plastic(0x24272a, 0.92);
  const sticks = [-1, 1].map((s) => {
    const g = new THREE.Group();
    g.position.set(s * LINER.stick.x, LINER.stick.y, LINER.stick.z);
    g.userData.dyn = true;
    pit.add(g);
    // a plate on the console and a soft boot with shallow folds
    box(0.15, 0.006, 0.17, 0.003, M.black, g.position.x, LINER.stick.y - 0.028, LINER.stick.z);
    const folds: THREE.Vector2[] = [];
    for (let i = 0; i <= 48; i++) {
      const k = i / 48;
      folds.push(
        new THREE.Vector2(0.06 - 0.043 * Math.pow(k, 0.75) + 0.0022 * Math.sin(k * 26) * (1 - k), -0.026 + 0.062 * k),
      );
    }
    const boot = mesh(new THREE.LatheGeometry(folds, 32), rubber);
    boot.scale.z = 1.15;
    boot.position.copy(g.position);
    mesh(sideStickGrip(s), M.blackMatt, g);
    // take-over button on top, where the thumb lies, and the radio trigger in front
    const cap = cyl(0.0095, 0.0105, 0.005, M.black, g);
    cap.position.set(s * -0.004, 0.1735, -0.012);
    cap.rotation.x = -0.35;
    const red = cyl(0.007, 0.007, 0.007, M.red, g);
    red.position.set(s * -0.004, 0.177, -0.0135);
    red.rotation.x = -0.35;
    box(0.013, 0.024, 0.009, 0.004, M.black, 0, 0.143, -0.0295, g).rotation.x = -0.15;
    return g;
  });

  // ---------- gear lever ----------
  const gear = new THREE.Group();
  gear.userData.dyn = true;
  pit.add(gear);
  {
    const l = LINER.gear;
    // slot plate flush with the panel, in the panel's own axes
    box(0.046, 0.128, 0.006, 0.003, M.black, l.x, -0.012, 0.0135, panel);
    box(0.009, 0.1, 0.002, 0.0008, M.blackMatt, l.x, -0.012, 0.0172, panel);
    gear.rotation.x = l.lean;
    box(0.007, 0.007, 0.04, 0.002, M.steel, 0, 0, 0.018, gear);
    const w = mesh(new THREE.CylinderGeometry(0.0185, 0.0185, 0.016, 28).rotateZ(Math.PI / 2), M.blackMatt, gear);
    w.position.z = 0.042;
    const r = mesh(new THREE.CylinderGeometry(0.0105, 0.0105, 0.0175, 20).rotateZ(Math.PI / 2), M.white, gear);
    r.position.z = 0.042;
  }

  // ---------- seats ----------
  const cloth = new THREE.MeshStandardMaterial({ map: seatCloth(), roughness: 0.95, envMapIntensity: 1.2 }),
    shellM = M.plastic(0x2a3136, 0.55);
  /** cushion with a crowned top and rolled edges */
  const cushion = (
    w: number,
    h: number,
    d: number,
    bulge: number,
    p: THREE.Object3D,
    x: number,
    y: number,
    z: number,
  ) => {
    const g = new RoundedBoxGeometry(w, h, d, 5, Math.min(w, h, d) * 0.42),
      a = g.attributes.position;
    for (let i = 0; i < a.count; i++) {
      const u = (a.getX(i) / w) * 2,
        v = (a.getZ(i) / d) * 2,
        q2 = (a.getY(i) / h) * 2;
      if (h < d && a.getY(i) > 0)
        a.setY(i, a.getY(i) + bulge * (1 - u * u) * (1 - v * v) - bulge * 0.8 * Math.max(0, 1 - Math.abs(u) * 2.2));
      if (h > d && a.getZ(i) < 0) a.setZ(i, a.getZ(i) - bulge * (1 - u * u) * (1 - q2 * q2));
    }
    g.computeVertexNormals();
    const o = mesh(boxUV(g, 6), cloth, p);
    o.position.set(x, y, z);
    return o;
  };
  for (const s of [-1, 1]) {
    const x = s * LINER.seatX;
    cushion(0.36, 0.13, 0.48, 0.02, pit, x, -0.775, 0.0);
    for (const k of [-1, 1]) cushion(0.09, 0.15, 0.46, 0.008, pit, x + k * 0.215, -0.765, 0.01);
    const b = new THREE.Group();
    b.position.set(x, -0.72, 0.27);
    b.rotation.x = 0.16;
    pit.add(b);
    cushion(0.36, 0.64, 0.11, 0.025, b, 0, 0.33, 0);
    for (const k of [-1, 1]) {
      const c = cushion(0.09, 0.56, 0.13, 0.01, b, k * 0.215, 0.31, -0.02);
      c.rotation.y = k * -0.25;
    }
    cushion(0.27, 0.19, 0.09, 0.012, b, 0, 0.79, -0.01);
    box(0.54, 0.74, 0.05, 0.03, shellM, 0, 0.36, 0.075, b);
    for (const k of [-1, 1]) {
      box(0.014, 0.12, 0.014, 0.004, M.steel, k * 0.07, 0.69, 0.02, b);
      box(0.038, 0.52, 0.007, 0.003, M.blackMatt, k * 0.095, 0.42, -0.09, b).rotation.z = k * -0.06;
      box(0.05, 0.03, 0.012, 0.004, M.steel, k * 0.1, 0.2, -0.095, b);
      if (k !== s) {
        const a = box(0.058, 0.05, 0.33, 0.024, M.pad, k * 0.285, 0.24, -0.2, b);
        a.rotation.x = -0.14;
        box(0.03, 0.06, 0.06, 0.012, shellM, k * 0.285, 0.235, -0.03, b);
      }
    }
    box(0.4, 0.06, 0.46, 0.02, shellM, x, -0.86, 0.02);
    box(0.3, 0.28, 0.34, 0.02, shellM, x, -1.02, 0.05);
    for (const k of [-1, 1]) box(0.03, 0.02, 0.8, 0.004, M.steel, x + k * 0.13, -1.175, 0.05);
  }

  // ---------- ceiling ----------
  const overhead = buildOverhead(M, targets, toDeck);
  pit.add(overhead.root);
  // panels closing the ceiling beside the overhead panel
  const ceilM = painted(
    art(420, 760, 1.4, (g) => {
      base(g, 420, 760, '#4a5155', 0.2);
      plate(g, 6, 6, 408, 240);
      plate(g, 6, 252, 408, 250);
      plate(g, 6, 508, 408, 246);
      contact(g, 200, 380, 150, 150, 75, 14);
      g.fillStyle = '#171c1f';
      for (let i = -14; i <= 14; i++)
        for (let k = -14; k <= 14; k++) if (i * i + k * k < 190) g.fillRect(199 + i * 4.8, 379 + k * 4.8, 2.4, 2.4);
      contact(g, 210, 120, 190, 70, 34, 12);
      word(g, 'READING LT', 210, 185, 10);
      word(g, 'LOUDSPEAKER', 200, 476, 10);
    }),
    0.75,
  );
  {
    // Fitted between the overhead panel and the lining, and kept above the window tops.
    const NZ = 12,
      NX = 4,
      z0 = -0.36,
      z1 = 0.69,
      slope = Math.tan(0.31);
    ceilM.side = THREE.DoubleSide;
    for (const s of [-1, 1]) {
      const P: number[] = [],
        U: number[] = [],
        I: number[] = [];
      const roof = (x: number, z: number) => ceilingAt(x, z + DECK.z, 0.07) - DECK.y;
      const surface = (u: number, z: number) => {
        const x = 0.425 + u * 0.255,
          inner = Math.min(0.485 + (z + 0.16) * slope, roof(0.425, z)),
          outer = roof(0.68, z);
        return new THREE.Vector3(s * x, Math.min(inner + (outer - inner) * u, roof(x, z)), z);
      };
      for (let j = 0; j <= NZ; j++)
        for (let i = 0; i <= NX; i++) {
          P.push(...surface(i / NX, z0 + ((z1 - z0) * j) / NZ).toArray());
          U.push(s > 0 ? i / NX : 1 - i / NX, j / NZ);
          if (i < NX && j < NZ) {
            const a = j * (NX + 1) + i;
            I.push(a, a + 1, a + NX + 1, a + 1, a + NX + 2, a + NX + 1);
          }
        }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
      g.setIndex(I);
      g.computeVertexNormals();
      mesh(g, ceilM);
      const lens = cyl(0.028, 0.028, 0.012, M.white, pit, 28);
      lens.position.copy(surface(0.5, 0.52));
      // grab handle above the side window
      const h = new THREE.Vector3(s * 0.735, roof(0.735, -0.18) - 0.035, -0.18);
      box(0.02, 0.018, 0.17, 0.008, M.blackMatt, h.x, h.y, h.z);
      for (const q of [-1, 1]) box(0.014, 0.05, 0.016, 0.004, M.blackMatt, h.x, h.y + 0.02, h.z + q * 0.07);
    }
  }
  // frame around the overhead panel
  {
    const f = new THREE.Group();
    f.position.copy(overhead.root.position);
    f.quaternion.copy(overhead.root.quaternion);
    pit.add(f);
    for (const k of [-1, 1]) {
      box(0.03, 0.76, 0.05, 0.012, trim, k * 0.42, 0, -0.012, f);
      box(0.87, 0.035, 0.055, 0.014, trim, 0, k * 0.37, -0.012, f);
    }
  }
  // standby compass hanging at the top of the centre post
  {
    const c = new THREE.Group();
    c.position
      .copy(noseAt(0.001, 1.12, 0.1))
      .setX(0)
      .sub(DECK);
    pit.add(c);
    box(0.07, 0.052, 0.055, 0.012, M.blackMatt, 0, 0, 0, c);
    box(0.02, 0.05, 0.02, 0.005, M.blackMatt, 0, 0.04, -0.02, c);
    face(
      56,
      36,
      painted(
        art(56, 36, 8, (g) => {
          base(g, 56, 36, '#0a0c0d', 0);
          g.fillStyle = '#16191b';
          g.fillRect(4, 5, 48, 26);
          for (let i = 0; i <= 16; i++) {
            g.fillStyle = '#e8ecee';
            g.fillRect(6 + i * 2.75, 17, 0.5, i % 4 ? 4 : 8);
          }
          word(g, '6', 17.5, 12, 7);
          word(g, 'E', 28.3, 12, 7);
          word(g, '12', 39.5, 12, 7);
          g.fillStyle = '#ff7a2a';
          g.fillRect(27.7, 6, 0.7, 24);
        }),
      ),
      c,
      0,
      0,
      0.0282,
    );
  }
  // Nothing may stick out through the skin: pull every vertex outside the hull back inside.
  {
    root.updateMatrixWorld(true);
    const v = new THREE.Vector3(),
      back = new THREE.Matrix4();
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || (m as THREE.InstancedMesh).isInstancedMesh || m.userData.onHull) return;
      const q = m.geometry.attributes.position;
      let moved: THREE.BufferAttribute = null;
      for (let i = 0; i < q.count; i++) {
        v.fromBufferAttribute(q, i).applyMatrix4(m.matrixWorld);
        const x = v.x,
          y = v.y;
        insideHull(v);
        if (Math.abs(v.x - x) + Math.abs(v.y - y) < 1e-6) continue;
        if (!moved) {
          m.geometry = m.geometry.clone();
          moved = m.geometry.attributes.position as THREE.BufferAttribute;
          back.copy(m.matrixWorld).invert();
        }
        v.applyMatrix4(back);
        moved.setXYZ(i, v.x, v.y, v.z);
      }
      if (moved) m.geometry.computeBoundingSphere();
    });
  }

  for (const o of [levers, spoiler, flaps]) o.userData.dyn = true;

  return {
    root,
    targets,
    levers,
    spoiler,
    flaps,
    sticks,
    gear,
    masters,
    park,
    /** displays, for the headset's own layers */
    panes: () => {
      // the pilot's own displays first, then the shared ones, then the other pilot's
      const rank = (x: { side: number }) => (x.side === LINER.side ? 0 : x.side ? 2 : 1);
      return [...panes].sort((a, b) => rank(a) - rank(b));
    },
    update(t: Telemetry, s: PanelState, dt: number) {
      const f = L(s);
      overhead.update(f.sys, s.time);
      masters.forEach((m, i) => (m.rotation.x = f.sys.sw[i ? 'eng2' : 'eng1'] ? -0.42 : 0.42));
      park.rotation.y = f.sys.sw.park ? -1.4 : 0;
      const blink = s.time % 0.8 < 0.5 ? 1.6 : 0.1;
      lamps[0].emissiveIntensity = f.sys.dc && s.alerts.warning ? blink : 0.05;
      lamps[1].emissiveIntensity = f.sys.dc && s.alerts.caution ? 1.3 : 0.05;
      for (const b of targets) b.hot = Math.max(0, b.hot - dt);
      let budget = 1;
      // the attitude display first, then whichever has waited longest
      for (const c of screens) c.acc += dt;
      for (const c of [...screens].sort((a, b) => b.acc / b.every - a.acc / a.every)) {
        if (budget <= 0 || c.acc < c.every) break;
        c.acc = 0;
        budget--;
        c.draw(c.g, t, s);
        c.tex.needsUpdate = true;
      }
    },
  };

  // ---------- display pages ----------
  function drawPfd(g: Ctx, t: Telemetry, s: PanelState) {
    const f = L(s),
      a = f.ap,
      cx = 236,
      cy = 268,
      k = 6.2;
    // modes
    const thr = f.floor
      ? 'A.FLOOR'
      : a.athr && f.ctl.thr < A320.clb + 0.03
        ? 'SPEED'
        : f.ctl.thr > 0.98
          ? 'TOGA'
          : f.ctl.thr > 0.8
            ? 'MCT'
            : 'MAN THR';
    const ver = !a.on ? '' : a.ver === 'GS' ? 'G/S' : a.ver === 'VS' ? 'V/S' : a.ver;
    text(g, thr, 57, 24, 17, f.floor ? '#ffb340' : GREEN, 'center');
    text(g, ver, 172, 24, 23, GREEN, 'center');
    text(g, a.on ? a.lat : '', 288, 24, 23, GREEN, 'center');
    text(g, a.appr ? 'LAND' : '', 390, 24, 23, a.lat === 'LOC' ? GREEN : CYAN, 'center');
    text(g, a.on ? 'AP1' : '', 474, 18, 21, WHITE, 'center');
    text(g, a.athr ? 'A/THR' : '', 474, 42, 21, f.ctl.thr < A320.clb + 0.03 ? WHITE : CYAN, 'center');
    g.strokeStyle = '#6d7a82';
    g.lineWidth = 2;
    for (const x of [112, 232, 344, 436]) {
      g.beginPath();
      g.moveTo(x, 8);
      g.lineTo(x, 52);
      g.stroke();
    }
    if (f.sys.align < 1) {
      text(g, 'ATT', cx, cy, 44, RED, 'center');
      text(g, `ALIGN ${Math.round(f.sys.align * 100)} %`, cx, cy + 44, 24, AMBER, 'center');
    } else {
      g.save();
      g.beginPath();
      g.roundRect(cx - 128, cy - 158, 256, 316, 60);
      g.clip();
      g.translate(cx, cy);
      g.rotate(-t.bank * D2R);
      const y0 = t.pitch * k;
      g.fillStyle = '#2f8fe0';
      g.fillRect(-300, -900, 600, 900 + y0);
      g.fillStyle = '#7a5025';
      g.fillRect(-300, y0, 600, 900);
      g.strokeStyle = WHITE;
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(-300, y0);
      g.lineTo(300, y0);
      for (let p = -30; p <= 40; p += 2.5) {
        if (!p) continue;
        const y = (t.pitch - p) * k;
        if (Math.abs(y) > 110) continue;
        const w = p % 10 === 0 ? 44 : p % 5 === 0 ? 24 : 12;
        g.moveTo(-w, y);
        g.lineTo(w, y);
        if (p % 10 === 0) {
          text(g, String(Math.abs(p)), -62, y, 20, WHITE, 'center');
          text(g, String(Math.abs(p)), 62, y, 20, WHITE, 'center');
        }
      }
      g.stroke();
      g.restore();
      // bank scale with the 67 degree protection marks
      g.save();
      g.translate(cx, cy);
      for (const b of [-67, -45, -30, -20, -10, 0, 10, 20, 30, 45, 67]) {
        g.save();
        g.rotate(b * D2R);
        g.strokeStyle = Math.abs(b) === 67 ? GREEN : WHITE;
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(0, -152);
        g.lineTo(0, b % 30 ? -160 : -168);
        g.stroke();
        g.restore();
      }
      g.rotate(-t.bank * D2R);
      g.strokeStyle = YEL;
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(0, -150);
      g.lineTo(-10, -133);
      g.lineTo(10, -133);
      g.closePath();
      g.stroke();
      g.restore();
      g.fillStyle = '#000';
      g.strokeStyle = YEL;
      g.lineWidth = 3;
      for (const q2 of [-1, 1]) {
        g.beginPath();
        g.moveTo(cx + q2 * 112, cy - 5);
        g.lineTo(cx + q2 * 58, cy - 5);
        g.lineTo(cx + q2 * 58, cy + 18);
        g.lineTo(cx + q2 * 68, cy + 18);
        g.lineTo(cx + q2 * 68, cy + 5);
        g.lineTo(cx + q2 * 112, cy + 5);
        g.closePath();
        g.fill();
        g.stroke();
      }
      g.strokeRect(cx - 5, cy - 5, 10, 10);
      if (t.agl < 760)
        text(g, String(Math.max(0, Math.round(t.agl * 3.281))), cx, cy + 142, 30, t.agl < 30 ? AMBER : GREEN, 'center');
    }
    // speed tape
    const tape = (x: number, w: number) => {
      g.fillStyle = '#3a454b';
      g.fillRect(x, cy - 158, w, 316);
    };
    tape(20, 62);
    g.save();
    g.beginPath();
    g.rect(0, cy - 158, 104, 316);
    g.clip();
    const ks = 3.7,
      sy = (v: number) => cy + (t.ias - v) * ks;
    g.strokeStyle = WHITE;
    g.lineWidth = 2.5;
    for (let v = Math.max(30, Math.floor((t.ias - 45) / 10) * 10); v < t.ias + 48; v += 10) {
      g.beginPath();
      g.moveTo(70, sy(v));
      g.lineTo(82, sy(v));
      g.stroke();
      if (v % 20 === 0) text(g, String(v).padStart(3, '0'), 64, sy(v), 23, WHITE, 'right');
    }
    const ci = Math.min(4, Math.round(f.conf)),
      vmax = f.conf > 0.1 ? CONF[ci].vfe : A320.vmo;
    g.fillStyle = RED;
    for (let y = sy(vmax) - 8; y > cy - 170; y -= 14) g.fillRect(83, y - 7, 9, 8);
    if (!f.onGround) {
      g.fillStyle = AMBER;
      g.fillRect(83, sy(f.vls), 5, 400);
      g.fillStyle = RED;
      g.fillRect(83, sy(f.vls * 0.86), 10, 400);
    }
    const target2 = clamp(sy(a.spd), cy - 150, cy + 150);
    g.strokeStyle = CYAN;
    g.beginPath();
    g.moveTo(84, target2);
    g.lineTo(100, target2 - 11);
    g.lineTo(100, target2 + 11);
    g.closePath();
    g.stroke();
    g.restore();
    g.fillStyle = YEL;
    g.fillRect(10, cy - 2, 24, 4);
    g.beginPath();
    g.moveTo(84, cy);
    g.lineTo(100, cy - 7);
    g.lineTo(100, cy + 7);
    g.fill();
    if (t.mach > 0.5)
      text(g, `.${String(Math.round(t.mach * 1000)).padStart(3, '0')}`, 52, cy + 182, 28, GREEN, 'center');
    // altitude tape
    tape(388, 58);
    g.save();
    g.beginPath();
    g.rect(376, cy - 158, 82, 316);
    g.clip();
    const ka = 0.27,
      ay = (v: number) => cy + (t.altFt - v) * ka;
    g.strokeStyle = WHITE;
    for (let v = Math.floor((t.altFt - 600) / 100) * 100; v < t.altFt + 600; v += 100) {
      g.beginPath();
      g.moveTo(436, ay(v));
      g.lineTo(446, ay(v));
      g.stroke();
      if (v % 500 === 0) text(g, String(Math.round(v / 100)).padStart(3, '0'), 392, ay(v), 22, WHITE);
    }
    g.strokeStyle = CYAN;
    g.lineWidth = 3;
    const sa = clamp(ay(a.alt), cy - 156, cy + 156);
    g.strokeRect(380, sa - 14, 12, 28);
    g.restore();
    g.fillStyle = '#000';
    g.fillRect(384, cy - 21, 84, 42);
    g.strokeStyle = YEL;
    g.lineWidth = 2.5;
    g.strokeRect(384, cy - 21, 84, 42);
    text(g, String(Math.round(t.altFt / 10) * 10), 463, cy, 29, GREEN, 'right');
    text(g, String(Math.round(a.alt)), 420, cy - 176, 25, a.ver === 'ALT' && a.on ? GREEN : CYAN, 'center');
    text(g, 'QNH 1013', 424, cy + 182, 21, CYAN, 'center');
    // vertical speed
    g.fillStyle = '#3a454b';
    g.beginPath();
    g.moveTo(474, cy - 120);
    g.lineTo(492, cy - 120);
    g.lineTo(508, cy - 50);
    g.lineTo(508, cy + 50);
    g.lineTo(492, cy + 120);
    g.lineTo(474, cy + 120);
    g.fill();
    const vy = cy - clamp(t.vsFpm / 1000, -2.2, 2.2) * 52;
    g.strokeStyle = GREEN;
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(476, vy);
    g.lineTo(508, cy + (vy - cy) * 0.4);
    g.stroke();
    if (Math.abs(t.vsFpm) > 200)
      text(
        g,
        String(Math.abs(Math.round(t.vsFpm / 100))).padStart(2, '0'),
        490,
        vy + (t.vsFpm > 0 ? -14 : 14),
        20,
        GREEN,
        'center',
      );
    // heading
    g.save();
    g.beginPath();
    g.rect(cx - 116, 456, 232, 48);
    g.clip();
    g.fillStyle = '#3a454b';
    g.fillRect(cx - 116, 462, 232, 42);
    g.strokeStyle = WHITE;
    g.lineWidth = 2.5;
    for (let i = -4; i <= 4; i++) {
      const h = Math.round(t.hdg / 5) * 5 + i * 5,
        x = cx + (h - t.hdg) * 6;
      g.beginPath();
      g.moveTo(x, 462);
      g.lineTo(x, h % 10 ? 470 : 476);
      g.stroke();
      if (h % 10 === 0) text(g, String((((h % 360) + 360) % 360) / 10), x, 490, h % 30 ? 20 : 25, WHITE, 'center');
    }
    g.restore();
    g.fillStyle = YEL;
    g.fillRect(cx - 2, 450, 4, 22);
    // localizer and glide slope
    if (t.ilsValid) {
      g.strokeStyle = WHITE;
      g.lineWidth = 2;
      for (const o of [-80, -40, 40, 80]) {
        g.beginPath();
        g.arc(cx + o, 441, 4, 0, 7);
        g.stroke();
        g.beginPath();
        g.arc(374, cy + o, 4, 0, 7);
        g.stroke();
      }
      g.fillStyle = MAG;
      const lx = cx + clamp(t.loc, -1.1, 1.1) * 80,
        gy = cy - clamp(t.gs_dev, -1.1, 1.1) * 80;
      for (const [x, y] of [
        [lx, 441],
        [374, gy],
      ]) {
        g.beginPath();
        g.moveTo(x, y - 9);
        g.lineTo(x + 9, y);
        g.lineTo(x, y + 9);
        g.lineTo(x - 9, y);
        g.fill();
      }
      text(g, RWY.ident, 8, 474, 20, MAG);
      text(g, `${t.dme.toFixed(1)} NM`, 8, 499, 20, MAG);
    }
  }

  function drawNd(g: Ctx, t: Telemetry, s: PanelState) {
    drawMap(g, t, s, 512, 512);
    g.fillStyle = 'rgba(0,0,0,.6)';
    g.fillRect(0, 34, 222, 34);
    if (t.ilsValid) g.fillRect(372, 34, 140, 64);
    text(g, `GS ${t.gs.toFixed(0)}`, 10, 52, 24, GREEN);
    text(g, `TAS ${(t.mach * 661).toFixed(0)}`, 104, 52, 24, GREEN);
    if (t.ilsValid) {
      text(g, `${RWY.icao} ${RWY.id}`, 502, 52, 24, MAG, 'right');
      text(g, `${t.dme.toFixed(1)} NM`, 502, 80, 24, GREEN, 'right');
    }
    const a = L(s).ap,
      d = ((((a.hdg - t.hdg + 540) % 360) + 360) % 360) - 180;
    if (Math.abs(d) < 60) {
      g.strokeStyle = CYAN;
      g.lineWidth = 3;
      const x = 256 + Math.sin(d * D2R) * 340,
        y = 379 - Math.cos(d * D2R) * 340;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x - 9, y - 16);
      g.lineTo(x + 9, y - 16);
      g.closePath();
      g.stroke();
    }
  }

  function drawEwd(g: Ctx, t: Telemetry, s: PanelState) {
    const f = L(s),
      sy = f.sys;
    const gauge = (cx: number, cy: number, v: number, max: number, red: number, dec: number) => {
      const a0 = Math.PI * 1.08,
        sw = Math.PI * 1.02,
        at = (q2: number) => a0 + (sw * clamp(q2, 0, max)) / max;
      g.lineWidth = 4;
      g.strokeStyle = WHITE;
      g.beginPath();
      g.arc(cx, cy, 58, a0, at(red));
      g.stroke();
      g.strokeStyle = RED;
      g.lineWidth = 7;
      g.beginPath();
      g.arc(cx, cy, 58, at(red), at(max));
      g.stroke();
      g.strokeStyle = GREEN;
      g.lineWidth = 5;
      g.beginPath();
      g.moveTo(cx + Math.cos(at(v)) * 20, cy + Math.sin(at(v)) * 20);
      g.lineTo(cx + Math.cos(at(v)) * 62, cy + Math.sin(at(v)) * 62);
      g.stroke();
      g.strokeStyle = '#65727a';
      g.lineWidth = 2;
      g.strokeRect(cx - 8, cy + 4, 82, 32);
      text(g, v.toFixed(dec), cx + 68, cy + 21, 27, GREEN, 'right');
    };
    [120, 330].forEach((x, i) => {
      const e = sy.eng[i];
      gauge(x, 78, e.n1, 110, 101, 1);
      gauge(x, 188, e.egt, 1000, 915, 0);
      text(g, e.n2.toFixed(1), x + 34, 258, 27, GREEN, 'center');
      text(g, e.run ? String(Math.round((t.fuelFlow * 1800) / 10) * 10) : '0', x + 34, 292, 27, GREEN, 'center');
      if (f.revPos > 0.05) text(g, 'REV', x + 32, 72, 24, f.revPos > 0.9 ? GREEN : AMBER, 'center');
    });
    [
      ['N1', '%', 70],
      ['EGT', '°C', 180],
      ['N2', '', 262],
      ['FF', 'KG/H', 294],
    ].forEach(([a, b, y]) => {
      text(g, a as string, 256, (y as number) - 6, 23, WHITE, 'center');
      text(g, b as string, 256, (y as number) + 13, 15, CYAN, 'center');
    });
    const lim = f.ctl.thr > 0.98 ? 'TOGA' : f.ctl.thr > 0.8 ? 'FLX/MCT' : 'CLB';
    text(g, lim, 500, 40, 24, CYAN, 'right');
    text(g, 'FOB', 14, 334, 24, WHITE);
    text(g, `${(Math.round(t.fuel / 20) * 20).toFixed(0)}`, 150, 334, 28, t.fuel < 1500 ? AMBER : GREEN, 'right');
    text(g, 'KG', 160, 335, 19, CYAN);
    // slats and flaps
    const c = f.conf,
      set = f.ctl.flaps;
    g.strokeStyle = WHITE;
    g.fillStyle = WHITE;
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(330, 334);
    g.lineTo(390, 334);
    g.stroke();
    const move = Math.abs(c - set) > 0.03;
    g.fillStyle = move ? CYAN : GREEN;
    g.beginPath();
    g.arc(322 - Math.min(c, 4) * 13, 336 + Math.min(c, 4) * 4, 7, 0, 7);
    g.arc(398 + c * 19, 336 + c * 6, 7, 0, 7);
    g.fill();
    if (set > 0) text(g, CONF[set].name, 360, 362, 26, move ? CYAN : GREEN, 'center');
    // messages
    g.strokeStyle = '#65727a';
    g.beginPath();
    g.moveTo(8, 384);
    g.lineTo(504, 384);
    g.stroke();
    const w: [string, string][] = [];
    for (const [m, level] of s.alerts.notices)
      w.push([m, level === 'warning' ? RED : level === 'caution' ? AMBER : CYAN]);
    if (f.onGround && sy.eng[0].run && sy.eng[1].run && !w.length) {
      const m = (ok: boolean, a: string, b: string) => w.push([ok ? `${a} ${b}` : `${a} .... ${b}`, ok ? GREEN : CYAN]);
      m(sy.sw.autobrk === 3, 'AUTO BRK', 'MAX');
      m(!!sy.sw.belts, 'SIGNS', 'ON');
      m(!!sy.sw.spoilArm, 'SPLRS', 'ARM');
      m(f.ctl.flaps >= 1 && f.ctl.flaps <= 3, 'FLAPS', 'T.O');
    }
    w.slice(0, 5).forEach(([q2, col], i) => text(g, q2, 14, 406 + i * 25, 22, col));
    const memo: [string, string][] = [];
    if (sy.sw.park) memo.push(['PARK BRK', GREEN]);
    if (sy.sw.belts) memo.push(['SEAT BELTS', GREEN]);
    if (sy.apu > 95) memo.push(['APU AVAIL', GREEN]);
    if (f.spoil > 0.05) memo.push(['SPEED BRK', f.onGround ? GREEN : AMBER]);
    if (sy.sw.landL || sy.sw.landR) memo.push(['LDG LT', GREEN]);
    if (sy.sw.ext) memo.push(['EXT PWR', GREEN]);
    memo.slice(0, 5).forEach(([q2, col], i) => text(g, q2, 344, 406 + i * 25, 21, col));
  }

  function drawSd(g: Ctx, t: Telemetry, s: PanelState) {
    const f = L(s),
      sy = f.sys;
    const head = (a: string) => {
      text(g, a, 256, 22, 27, WHITE, 'center');
      g.fillStyle = WHITE;
      g.fillRect(256 - a.length * 9, 38, a.length * 18, 2.5);
    };
    const starting = sy.eng.some((e) => !e.run) || sy.apu > 1;
    if (starting && f.onGround) {
      // electrical / APU / bleed overview for the start sequence
      head('ELEC  APU  BLEED');
      const b = (x: number, y: number, n: string, v: string, ok: boolean) => {
        g.strokeStyle = ok ? GREEN : AMBER;
        g.lineWidth = 2.5;
        g.strokeRect(x - 58, y - 30, 116, 60);
        text(g, n, x, y - 13, 21, WHITE, 'center');
        text(g, v, x, y + 13, 23, ok ? GREEN : AMBER, 'center');
      };
      b(90, 96, 'BAT 1', sy.sw.bat1 ? '28 V' : 'OFF', !!sy.sw.bat1);
      b(422, 96, 'BAT 2', sy.sw.bat2 ? '28 V' : 'OFF', !!sy.sw.bat2);
      b(256, 96, 'AC BUS', sy.ac ? '115 V' : '0 V', sy.ac);
      b(90, 190, 'GEN 1', sy.eng[0].n2 > 50 && sy.sw.gen1 ? 'ON' : 'OFF', sy.eng[0].n2 > 50 && !!sy.sw.gen1);
      b(422, 190, 'GEN 2', sy.eng[1].n2 > 50 && sy.sw.gen2 ? 'ON' : 'OFF', sy.eng[1].n2 > 50 && !!sy.sw.gen2);
      b(256, 190, 'APU', `${sy.apu.toFixed(0)} %`, sy.apu > 95);
      b(256, 284, 'BLEED AIR', sy.bleed ? 'AVAIL' : 'NO PRESS', sy.bleed);
      sy.eng.forEach((e, i) => b(i ? 422 : 90, 284, `ENG ${i + 1} N2`, `${e.n2.toFixed(0)} %`, e.run));
      const next = !sy.dc
        ? ''
        : !sy.ac
          ? 'APU: MASTER SW, then START'
          : !sy.bleed
            ? 'APU BLEED: ON'
            : !(sy.sw.pumpL1 || sy.sw.pumpL2)
              ? 'FUEL PUMPS: ON'
              : !sy.sw.eng1
                ? 'ENG 1 MASTER: ON'
                : !sy.eng[0].run
                  ? 'ENG 1 STARTING'
                  : !(sy.sw.pumpR1 || sy.sw.pumpR2)
                    ? 'R TK PUMPS: ON'
                    : !sy.sw.eng2
                      ? 'ENG 2 MASTER: ON'
                      : !sy.eng[1].run
                        ? 'ENG 2 STARTING'
                        : 'APU BLEED: OFF, APU MASTER: OFF';
      text(g, 'NEXT', 256, 356, 20, DIM, 'center');
      text(g, next, 256, 388, 27, CYAN, 'center');
    } else if (t.gear > 0.02) {
      head('WHEEL');
      for (const [x, n] of [
        [110, 'L'],
        [256, 'NOSE'],
        [402, 'R'],
      ] as const) {
        g.fillStyle = t.gear > 0.98 ? GREEN : RED;
        g.beginPath();
        g.moveTo(x - 24, 110);
        g.lineTo(x + 24, 110);
        g.lineTo(x, 152);
        g.fill();
        text(g, n, x, 88, 22, WHITE, 'center');
      }
      for (let i = 0; i < 5; i++)
        for (const q2 of [-1, 1]) {
          const x = 256 + q2 * (60 + i * 38);
          g.strokeStyle = f.spoil > 0.05 ? GREEN : '#51606a';
          g.lineWidth = 4;
          g.beginPath();
          g.moveTo(x - 12, 230);
          g.lineTo(x + 12, 230);
          if (f.spoil > 0.05) {
            g.moveTo(x, 228);
            g.lineTo(x, 200);
          }
          g.stroke();
        }
      text(g, 'SPOILERS', 256, 262, 20, DIM, 'center');
      text(
        g,
        `AUTO BRK ${['OFF', 'LO', 'MED', 'MAX'][sy.sw.autobrk]}`,
        256,
        320,
        27,
        sy.sw.autobrk ? GREEN : DIM,
        'center',
      );
      text(g, `BRAKES ${(Math.max(f.ctl.brakeL, f.ctl.brakeR) * 100).toFixed(0)} %`, 256, 362, 25, WHITE, 'center');
    } else {
      head('CRUISE');
      const r = (y: number, a: string, v: string) => {
        text(g, a, 60, y, 25, WHITE);
        text(g, v, 450, y, 29, GREEN, 'right');
      };
      r(90, 'FUEL FLOW  KG/H', (t.fuelFlow * 3600).toFixed(0));
      r(135, 'FUEL ON BOARD  KG', t.fuel.toFixed(0));
      r(180, 'CABIN ALTITUDE  FT', Math.max(0, Math.min(8000, t.altFt * 0.2)).toFixed(0));
      r(
        225,
        'HYD  G / B / Y  PSI',
        [sy.hyd.g, sy.hyd.b, sy.hyd.y].map((v) => String(Math.round(v * 30) * 100)).join(' '),
      );
      r(270, 'BANK', `${t.bank.toFixed(0)}°`);
      r(315, 'ANGLE OF ATTACK', `${t.alpha.toFixed(1)}°`);
    }
    g.strokeStyle = '#65727a';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(8, 436);
    g.lineTo(504, 436);
    g.stroke();
    text(g, `TAT ${(15 - t.altFt * 0.00198 + 25 * t.mach * t.mach).toFixed(0)}°C`, 14, 464, 23, GREEN);
    text(g, `G ${t.g.toFixed(1)}`, 256, 464, 23, Math.abs(t.g - 1) > 0.7 ? AMBER : GREEN, 'center');
    text(g, `GW ${(f.mass() / 1000).toFixed(1)} t`, 498, 464, 23, GREEN, 'right');
  }
}
export type Linerpit = ReturnType<typeof buildLinerpit>;

/**
 * Side stick grip: outlines stacked along a curved middle line, moulded for the outer hand. Wide foot for the heel of the hand, waist
 * for the fingers, head leaning forward. `s`: which side it stands on.
 */
function sideStickGrip(s: number) {
  // height, middle to the outside and to the back, half width and half depth
  const rows = [
      [0.018, 0, 0, 0.011, 0.011],
      [0.04, 0, 0, 0.012, 0.012],
      [0.043, 0.002, 0.003, 0.024, 0.03],
      [0.05, 0.002, 0.003, 0.0255, 0.0315],
      [0.06, 0.001, 0.002, 0.021, 0.027],
      [0.078, 0, 0.0005, 0.0172, 0.0222],
      [0.096, 0, 0, 0.0185, 0.0232],
      [0.114, 0, -0.001, 0.0175, 0.022],
      [0.13, 0, -0.003, 0.0185, 0.0232],
      [0.146, -0.001, -0.0065, 0.0205, 0.0255],
      [0.16, -0.002, -0.01, 0.02, 0.024],
      [0.17, -0.003, -0.0125, 0.0155, 0.018],
      [0.1745, -0.003, -0.0135, 0.008, 0.0095],
      [0.1752, -0.003, -0.0135, 0, 0],
    ],
    curves = [0, 1, 2, 3, 4].map(
      (k) =>
        new THREE.CatmullRomCurve3(
          rows.map((r, i) => new THREE.Vector3(i, r[k], 0)),
          false,
          'centripetal',
        ),
    ),
    N = 60,
    M = 28,
    P: number[] = [],
    I: number[] = [];
  for (let i = 0; i <= N; i++) {
    const [y, x, z, a, b] = curves.map((c) => c.getPoint(i / N).y);
    for (let j = 0; j <= M; j++) {
      const t = (j / M) * Math.PI * 2,
        c = Math.cos(t),
        d = Math.sin(t),
        // a little squarer than an ellipse
        q = 1 / Math.pow(Math.abs(c) ** 2.5 + Math.abs(d) ** 2.5, 1 / 2.5);
      P.push(s * x + Math.max(0, a) * c * q, y, z + Math.max(0, b) * d * q);
      if (i && j) {
        const k = i * (M + 1) + j;
        I.push(k - M - 2, k - 1, k, k - M - 2, k, k - M - 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((P.length / 3) * 2).fill(0), 2));
  g.setIndex(I);
  g.computeVertexNormals();
  return g;
}
