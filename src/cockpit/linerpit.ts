// A320 flight deck: six display units, autopilot panel, pedestal, side sticks, seats and the overhead panel. Layout and
// proportions follow photographs of the real cockpit; the metric positions are in layout.ts.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Airliner } from '../sim/a320';
import { A320, CONF } from '../sim/a320';
import type { Telemetry } from '../sim/flight';
import type { PokeTarget } from './cabin';
import type { Ctx, PanelState } from './instruments';
import { drawMap } from './instruments';
import { DECK, LINER } from './layout';
import type { CabinMaterials } from './materials';
import { boxUV, detail } from './materials';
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
  const target = (id: string, label: string, p: THREE.Vector3, r: number, from: THREE.Object3D = pit, turn = false) => {
    from.updateMatrix();
    const pos = p.clone();
    if (from !== pit) pos.applyMatrix4(from.matrix);
    targets.push({ id, label, pos: pos.add(DECK), r, hot: 0, turn });
  };
  const blue = M.plastic(0x5f6d74, 0.6), // the Airbus blue-grey
    dark = M.plastic(0x2c3235, 0.7),
    trim = M.plastic(0x4a5358, 0.65);
  for (const m of [blue, dark, trim]) m.envMapIntensity = 1.5;

  // ---------- floor, walls, consoles ----------
  box(2.7, 0.03, 2.4, 0.005, M.carpet, 0, -1.2, -0.35);
  box(2.9, 2.3, 0.05, 0.01, trim, 0, -0.1, 0.72);
  box(0.72, 1.75, 0.03, 0.02, dark, 0, -0.3, 0.69); // door
  for (const s of [-1, 1]) {
    box(0.42, 0.6, 1.5, 0.03, trim, s * 1.04, -0.83, -0.2);
    box(0.4, 0.012, 1.46, 0.005, M.blackMatt, s * 1.04, -0.527, -0.2);
    box(0.1, 0.05, 0.3, 0.022, M.pad, s * 0.9, -0.47, 0.02); // arm rest
    // sliding window handle and sill
    box(0.05, 0.03, 0.75, 0.012, dark, s * 1.17, -0.33, -0.48);
    box(0.03, 0.03, 0.14, 0.01, M.steel, s * 1.12, -0.28, -0.5);
    // pedals
    for (const q of [-1, 1])
      box(0.09, 0.15, 0.02, 0.008, M.steel, s * LINER.seatX + q * 0.1, -0.98, -1.02).rotation.x = -0.4;
  }
  // structure under the panel
  box(2.2, 0.55, 0.04, 0.01, M.blackMatt, 0, -0.95, -1.1);

  // ---------- glareshield with the autopilot panel ----------
  {
    const P: number[] = [],
      I: number[] = [],
      N = 28;
    for (const [z, w, y] of [
      [-0.655, 1.0, -0.2],
      [-0.67, 1.02, -0.192],
      [-0.95, 1.0, -0.19],
      [-1.35, 0.72, -0.215],
      [-1.75, 0.4, -0.27],
    ])
      for (let i = 0; i <= N; i++) {
        const t = (i / N) * 2 - 1;
        P.push(t * w, y - 0.03 * Math.pow(Math.abs(t), 4), z + 0.16 * Math.pow(Math.abs(t), 2.2));
      }
    for (let j = 0; j < 4; j++)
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
    pad.color.setHex(0x15181a);
    pad.envMapIntensity = 0.75;
    pad.roughnessMap = null;
    pad.roughness = 0.92;
    pad.normalScale.setScalar(0.5);
    mesh(boxUV(g, 5), pad);
  }
  const shield = new THREE.Group();
  shield.position.set(0, -0.242, -0.662);
  shield.rotation.x = -0.12;
  pit.add(shield);
  box(0.8, 0.088, 0.05, 0.006, blue, 0, 0, -0.026, shield);
  for (const s of [-1, 1]) {
    const w = box(0.52, 0.085, 0.05, 0.006, blue, s * 0.655, 0, 0.018, shield);
    w.rotation.y = s * -0.28;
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
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
    screens.push({ draw, g: c.getContext('2d'), tex, every: 1 / hz, acc: 9 - screens.length });
    return new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, fog: false });
  };
  const text = (g: Ctx, s: string, x: number, y: number, px: number, col = WHITE, al: CanvasTextAlign = 'left') => {
    g.font = `600 ${px}px "Helvetica Neue", Arial, sans-serif`;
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
      if (L(s).sys.ac) draw(g, t, s);
    };

  // ---------- autopilot panel (FCU) ----------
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
    const m = mesh(new THREE.PlaneGeometry(0.4, 0.024), fcuMat, shield);
    m.position.set(0, 0.026, 0.0006);
    const knobs: [string, string, number][] = [
      ['spd', 'SPEED knob', -0.153],
      ['hdg', 'HEADING knob', -0.06],
      ['alt', 'ALTITUDE knob', 0.05],
      ['vs', 'V/S knob', 0.152],
    ];
    for (const [id, name, x] of knobs) {
      const k = cyl(0.0115, 0.0135, 0.022, M.steel, shield, 28);
      k.rotation.x = Math.PI / 2;
      k.position.set(x, -0.016, 0.011);
      target('turn:' + id, name, new THREE.Vector3(x, -0.016, 0.026), 0.02, shield, true);
    }
    const buttons: [string, string, string, number, number][] = [
      ['ap', 'AP 1', 'AUTOPILOT', -0.005, -0.006],
      ['athr', 'A/THR', 'AUTOTHRUST', -0.005, -0.03],
      ['appr', 'APPR', 'APPROACH (ILS)', 0.103, -0.018],
    ];
    for (const [id, , name, x, y] of buttons) {
      box(0.022, 0.0155, 0.008, 0.002, M.black, x, y, 0.004, shield);
      target('ap:' + id, name, new THREE.Vector3(x, y, 0.012), 0.0155, shield);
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
    for (const s of [-1, 1])
      for (let i = 0; i < 5; i++) {
        box(0.014, 0.01, 0.006, 0.0015, M.black, s * (0.235 + i * 0.026), 0.022, 0.003, shield);
        if (i < 2) {
          const k = cyl(0.0105, 0.0125, 0.016, M.steel, shield);
          k.rotation.x = Math.PI / 2;
          k.position.set(s * (0.262 + i * 0.062), -0.014, 0.008);
        }
      }
    target('range', 'MAP RANGE', new THREE.Vector3(-0.324, -0.014, 0.02), 0.02, shield);
    for (const s of [-1, 1])
      for (const [i, c] of [
        [0, M.red],
        [1, M.black],
      ] as const)
        box(0.024, 0.017, 0.008, 0.002, c, s * (0.53 + i * 0.03), 0.005, 0.034 + i * 0.006, shield);
  }

  // ---------- main instrument panel ----------
  const panel = new THREE.Group();
  panel.position.set(0, -0.5, -0.745);
  panel.rotation.x = -0.19;
  pit.add(panel);
  box(2.02, 0.4, 0.02, 0.006, blue, 0, 0, -0.012, panel);
  const DU = 0.163;
  const unit = (x: number, y: number, mat: THREE.Material) => {
    box(DU + 0.026, DU + 0.026, 0.018, 0.008, M.black, x, y, 0.002, panel);
    mesh(new THREE.PlaneGeometry(DU, DU), mat, panel).position.set(x, y, 0.0115);
    for (const [a, b] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ]) {
      const s = cyl(0.0032, 0.0032, 0.003, M.steel, panel, 10);
      s.rotation.x = Math.PI / 2;
      s.position.set(x + a * (DU / 2 + 0.007), y + b * (DU / 2 + 0.007), 0.0115);
    }
  };
  const pfd = surface(512, 512, 18, powered(drawPfd)),
    nd = surface(512, 512, 5, powered(drawNd)),
    ewd = surface(512, 512, 8, powered(drawEwd)),
    sd = surface(512, 512, 3, powered(drawSd));
  for (const s of [-1, 1]) {
    unit(s * 0.632, 0.07, pfd);
    unit(s * 0.432, 0.07, nd);
    // sliding table and foot rests below
    box(0.42, 0.035, 0.03, 0.012, trim, s * 0.53, -0.1, 0.014, panel);
    box(0.36, 0.008, 0.012, 0.004, M.steel, s * 0.53, -0.068, 0.012, panel);
    for (let i = 0; i < 3; i++) box(0.13, 0.05, 0.05, 0.02, dark, s * 0.53 + (i - 1) * 0.14, -0.165, 0.01, panel);
    for (let i = 0; i < 4; i++) {
      const k = cyl(0.0085, 0.0095, 0.012, M.black, panel);
      k.rotation.x = Math.PI / 2;
      k.position.set(s * (0.79 + (i % 2) * 0.045), 0.1 - Math.floor(i / 2) * 0.05, 0.006);
    }
    cyl(0.032, 0.032, 0.004, M.blackMatt, panel, 28)
      .rotateX(Math.PI / 2)
      .position.set(s * 0.87, -0.05, 0.001); // speaker
  }
  unit(-0.02, 0.104, ewd);
  unit(-0.02, -0.086, sd);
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
  box(0.088, 0.128, 0.016, 0.006, M.black, -0.178, 0.09, 0.002, panel);
  mesh(new THREE.PlaneGeometry(0.076, 0.114), stby, panel).position.set(-0.178, 0.09, 0.0105);
  for (const y of [-0.03, -0.12]) {
    const k = cyl(0.034, 0.034, 0.012, M.black, panel, 32);
    k.rotation.x = Math.PI / 2;
    k.position.set(-0.178, y, 0.002);
  }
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
  mesh(new THREE.CircleGeometry(0.029, 32), clockM, panel).position.set(-0.178, -0.03, 0.0085);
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
  mesh(new THREE.CircleGeometry(0.029, 32), brk, panel).position.set(-0.178, -0.12, 0.0085);

  // right of the centre displays: gear lights, autobrake, gear lever
  const gearM = surface(256, 256, 4, (g, t, s) => {
    blank(g, 256, 256);
    g.fillStyle = '#55656e';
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
  mesh(new THREE.PlaneGeometry(0.11, 0.11), gearM, panel).position.set(0.175, 0.125, 0.0006);
  target('sw:autobrk', 'AUTOBRAKE', new THREE.Vector3(0.175, 0.112, 0.004), 0.032, panel);

  // ---------- pedestal ----------
  box(0.46, 0.62, 0.75, 0.012, blue, 0, -0.86, -0.055);
  box(0.46, 0.5, 0.26, 0.012, blue, 0, -0.9, -0.55);
  {
    const f = new THREE.Group(); // sloping front with the two flight-management keyboards
    f.position.set(0, -0.605, -0.555);
    f.rotation.x = -1.24;
    pit.add(f);
    box(0.46, 0.24, 0.05, 0.01, blue, 0, 0, -0.028, f);
    const mcdu = surface(320, 240, 1, (g, t, s) => {
      blank(g, 320, 240);
      if (!L(s).sys.ac) return;
      const v = L(s);
      text(g, 'A320  PERF APPR', 160, 18, 20, WHITE, 'center');
      const row = (y: number, a: string, b: string, c = GREEN) => {
        text(g, a, 10, y, 17, WHITE);
        text(g, b, 310, y, 20, c, 'right');
      };
      row(52, 'DEST', 'KSBA / 07', CYAN);
      row(82, 'ILS', 'ISBA 110.30', CYAN);
      row(112, 'GW', `${(v.mass() / 1000).toFixed(1)} t`);
      row(142, 'VLS', `${v.vls.toFixed(0)} kt`);
      row(172, 'VAPP', `${(v.vls + 5).toFixed(0)} kt`, CYAN);
      row(202, 'DIST', `${t.dme.toFixed(1)} nm`);
    });
    for (const s of [-1, 1]) {
      box(0.148, 0.2, 0.012, 0.004, dark, s * 0.135, 0, 0.002, f);
      mesh(new THREE.PlaneGeometry(0.1, 0.072), mcdu, f).position.set(s * 0.135, 0.056, 0.0086);
      const keys = new THREE.InstancedMesh(new THREE.BoxGeometry(0.0125, 0.0095, 0.005), M.black, 54),
        m = new THREE.Matrix4();
      for (let i = 0; i < 54; i++)
        keys.setMatrixAt(
          i,
          m.makeTranslation(s * 0.135 + ((i % 9) - 4) * 0.0152, 0.004 - Math.floor(i / 9) * 0.0165, 0.01),
        );
      keys.frustumCulled = false;
      f.add(keys);
    }
    // display brightness knobs between them
    for (let i = 0; i < 3; i++) {
      const k = cyl(0.009, 0.0105, 0.012, M.steel, f);
      k.rotation.x = Math.PI / 2;
      k.position.set(0, 0.07 - i * 0.05, 0.006);
    }
  }
  const top = -0.548;
  box(0.44, 0.008, 0.74, 0.003, dark, 0, top, -0.04);
  // thrust lever quadrant
  const q = LINER.thrust;
  const quad = cyl(0.098, 0.098, 0.12, blue, pit, 40);
  quad.rotation.z = Math.PI / 2;
  quad.position.set(0, q.y - 0.01, q.z);
  const levers = new THREE.Group();
  levers.position.set(0, q.y, q.z);
  pit.add(levers);
  for (const s of [-1, 1]) {
    box(0.014, 0.12, 0.024, 0.004, M.steel, s * 0.021, 0.062, 0, levers);
    box(0.036, 0.03, 0.046, 0.012, M.blackMatt, s * 0.021, q.len, 0, levers);
    box(0.008, 0.045, 0.02, 0.004, M.blackMatt, s * 0.021, q.len - 0.03, 0.03, levers); // reverser latch
    // trim wheels
    const w = cyl(0.115, 0.115, 0.022, M.blackMatt, pit, 44);
    w.rotation.z = Math.PI / 2;
    w.position.set(s * 0.082, q.y - 0.02, q.z);
    const ringG = cyl(0.1155, 0.1155, 0.007, M.white, pit, 44);
    ringG.rotation.z = Math.PI / 2;
    ringG.position.copy(w.position);
  }
  // detent labels beside the levers
  {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 512;
    const g = c.getContext('2d');
    g.fillStyle = '#55656e';
    g.fillRect(0, 0, 128, 512);
    for (const [y, t] of [
      [40, 'TO GA'],
      [140, 'FLX MCT'],
      [215, 'CL'],
      [400, 'IDLE'],
      [475, 'REV'],
    ] as const)
      text(g, t, 64, y, 26, WHITE, 'center');
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    const m = mesh(new THREE.PlaneGeometry(0.03, 0.17), new THREE.MeshStandardMaterial({ map: t, roughness: 0.6 }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(0.113, top + 0.0052, q.z);
  }
  // speed brake and flap levers
  const spoiler = new THREE.Group(),
    flaps = new THREE.Group();
  pit.add(spoiler, flaps);
  for (const [g, l, n] of [
    [spoiler, LINER.spoiler, 'SPEED BRAKE'],
    [flaps, LINER.flaps, 'FLAPS'],
  ] as const) {
    box(0.075, 0.012, 0.19, 0.004, blue, l.x, top + 0.006, l.z + 0.054);
    box(0.008, 0.006, 0.15, 0.002, M.blackMatt, l.x, top + 0.0125, l.z + 0.054);
    box(0.007, 0.075, 0.012, 0.003, M.steel, 0, -0.04, 0, g);
    box(0.044, 0.018, 0.026, 0.007, n === 'FLAPS' ? M.white : M.blackMatt, 0, 0, 0, g);
    const c = document.createElement('canvas');
    c.width = 96;
    c.height = 512;
    const k = c.getContext('2d');
    k.fillStyle = '#55656e';
    k.fillRect(0, 0, 96, 512);
    const marks = n === 'FLAPS' ? ['0', '1', '2', '3', 'FULL'] : ['RET', '', '1/2', '', 'FULL'];
    marks.forEach((t, i) => text(k, t, 48, 76 + i * 90, t.length > 2 ? 30 : 44, WHITE, 'center'));
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    const m = mesh(new THREE.PlaneGeometry(0.028, 0.154), new THREE.MeshStandardMaterial({ map: t, roughness: 0.6 }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(l.x + (n === 'FLAPS' ? 0.022 : -0.022), top + 0.0126, l.z + 0.054);
  }
  // engine master switches and mode selector
  const masters: THREE.Object3D[] = [];
  const eng = new THREE.Group();
  eng.position.set(0, top + 0.008, 0.06);
  pit.add(eng);
  box(0.2, 0.012, 0.1, 0.004, blue, 0, 0, 0, eng);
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
  const mode = cyl(0.014, 0.016, 0.016, M.steel, eng, 28);
  mode.position.set(0, 0.014, 0.006);
  box(0.008, 0.009, 0.03, 0.003, M.steel, 0, 0.025, 0.006, eng);
  // parking brake
  const park = new THREE.Group();
  park.position.set(0.11, top + 0.012, 0.2);
  park.userData.dyn = true;
  pit.add(park);
  box(0.085, 0.01, 0.085, 0.004, blue, 0.11, top + 0.005, 0.2);
  cyl(0.013, 0.015, 0.014, M.steel, park).position.y = 0.005;
  box(0.05, 0.013, 0.014, 0.005, M.blackMatt, 0, 0.017, 0, park);
  target('sw:park', 'PARKING BRAKE', new THREE.Vector3(0.11, top + 0.03, 0.2), 0.03);
  box(0.085, 0.01, 0.085, 0.004, blue, -0.11, top + 0.005, 0.2);
  box(0.03, 0.012, 0.03, 0.004, M.black, -0.11, top + 0.012, 0.2);
  target('sw:spoilArm', 'GROUND SPOILERS', new THREE.Vector3(-0.11, top + 0.02, 0.2), 0.026);
  // radio and audio panels filling the rest
  for (const s of [-1, 1])
    for (let j = 0; j < 2; j++) {
      const z = -0.4 + j * 0.14 + (j ? 0.62 : 0);
      if (j) continue;
      box(0.11, 0.01, 0.12, 0.003, blue, s * 0.165, top + 0.004, z);
      for (let i = 0; i < 8; i++)
        box(
          0.012,
          0.006,
          0.01,
          0.002,
          M.black,
          s * 0.165 + ((i % 4) - 1.5) * 0.022,
          top + 0.011,
          z - 0.02 + Math.floor(i / 4) * 0.032,
        );
    }

  // ---------- side sticks ----------
  const sticks = [-1, 1].map((s) => {
    const g = new THREE.Group();
    g.position.set(s * LINER.stick.x, LINER.stick.y, LINER.stick.z);
    g.userData.dyn = true;
    pit.add(g);
    for (let i = 0; i < 4; i++)
      box(
        0.1 - i * 0.016,
        0.012,
        0.12 - i * 0.02,
        0.006,
        M.blackMatt,
        g.position.x,
        LINER.stick.y - 0.022 + i * 0.0095,
        LINER.stick.z,
      );
    const prof: [number, number][] = [
      [0, 0.022],
      [0.012, 0.022],
      [0.013, 0.05],
      [0.018, 0.058],
      [0.0175, 0.08],
      [0.02, 0.1],
      [0.0185, 0.122],
      [0.0225, 0.142],
      [0.021, 0.158],
      [0.012, 0.167],
      [0, 0.168],
    ];
    const h = mesh(
      new THREE.LatheGeometry(
        prof.map(([r, y]) => new THREE.Vector2(r, y)),
        26,
      ),
      M.blackMatt,
      g,
    );
    h.scale.z = 1.25;
    h.rotation.x = -0.1;
    cyl(0.0065, 0.0065, 0.006, M.red, g).position.set(s * -0.009, 0.167, 0.0);
    return g;
  });

  // ---------- gear lever ----------
  const gear = new THREE.Group();
  gear.userData.dyn = true;
  pit.add(gear);
  {
    const l = LINER.gear;
    box(0.044, 0.15, 0.014, 0.004, M.black, l.x, (l.yUp + l.yDown) / 2, l.z - 0.006);
    box(0.007, 0.007, 0.04, 0.002, M.steel, 0, 0, 0.018, gear);
    const w = mesh(new THREE.CylinderGeometry(0.0185, 0.0185, 0.016, 28).rotateZ(Math.PI / 2), M.blackMatt, gear);
    w.position.z = 0.042;
    const r = mesh(new THREE.CylinderGeometry(0.0105, 0.0105, 0.0175, 20).rotateZ(Math.PI / 2), M.white, gear);
    r.position.z = 0.042;
  }

  // ---------- seats ----------
  const sheep = M.fabric.clone();
  sheep.color.set(0x39445a);
  for (const s of [-1, 1]) {
    const x = s * LINER.seatX;
    box(0.5, 0.13, 0.5, 0.05, sheep, x, -0.79, 0.02);
    const b = new THREE.Group();
    b.position.set(x, -0.72, 0.27);
    b.rotation.x = 0.16;
    pit.add(b);
    box(0.48, 0.66, 0.12, 0.05, sheep, 0, 0.33, 0, b);
    box(0.28, 0.2, 0.09, 0.04, sheep, 0, 0.78, 0, b);
    for (const k of [-1, 1]) {
      box(0.035, 0.5, 0.01, 0.004, M.seatDark, k * 0.1, 0.4, -0.063, b);
      if (k !== s) box(0.05, 0.05, 0.34, 0.02, M.pad, k * 0.27, 0.24, -0.2, b);
    }
    box(0.36, 0.3, 0.4, 0.02, dark, x, -1.02, 0.05);
  }

  // ---------- ceiling ----------
  const overhead = buildOverhead(M, targets, toDeck);
  pit.add(overhead.root);
  for (const s of [-1, 1]) {
    // map lights, grab handles and window posts trim
    box(0.18, 0.02, 0.5, 0.01, dark, s * 0.56, 0.62, -0.1);
    const h = mesh(new THREE.TorusGeometry(0.07, 0.009, 8, 24, Math.PI), M.blackMatt);
    h.position.set(s * 0.78, 0.36, -0.42);
    h.rotation.set(Math.PI, s * 0.5, 0);
  }
  // standby compass on the centre post
  box(0.05, 0.04, 0.04, 0.01, M.black, 0, 0.335, -0.78);

  // ---------- windscreen wipers follow the overhead knobs ----------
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
    update(t: Telemetry, s: PanelState, dt: number) {
      const f = L(s);
      overhead.update(f.sys, s.time);
      masters.forEach((m, i) => (m.rotation.x = f.sys.sw[i ? 'eng2' : 'eng1'] ? -0.42 : 0.42));
      park.rotation.y = f.sys.sw.park ? -1.4 : 0;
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
    const thr = a.athr
      ? f.onGround
        ? 'SPEED'
        : 'SPEED'
      : f.ctl.thr > 0.98
        ? 'TOGA'
        : f.ctl.thr > 0.8
          ? 'MCT'
          : 'MAN THR';
    const ver = !a.on ? '' : a.ver === 'GS' ? 'G/S' : a.ver === 'VS' ? 'V/S' : a.ver;
    text(g, thr, 54, 24, 23, GREEN, 'center');
    text(g, ver, 172, 24, 23, GREEN, 'center');
    text(g, a.on ? a.lat : '', 288, 24, 23, GREEN, 'center');
    text(g, a.appr ? 'LAND' : '', 390, 24, 23, a.lat === 'LOC' ? GREEN : CYAN, 'center');
    text(g, a.on ? 'AP1' : '', 474, 18, 21, WHITE, 'center');
    text(g, a.athr ? 'A/THR' : '', 474, 42, 21, WHITE, 'center');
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
      text(g, `ISBA ${t.dme.toFixed(1)} NM`, 8, 500, 20, MAG);
    }
  }

  function drawNd(g: Ctx, t: Telemetry, s: PanelState) {
    drawMap(g, t, s, 512, 512);
    text(g, `GS ${t.gs.toFixed(0)}`, 10, 52, 24, GREEN);
    text(g, `TAS ${(t.mach * 661).toFixed(0)}`, 104, 52, 24, GREEN);
    if (t.ilsValid) {
      text(g, 'ILS07', 502, 52, 24, MAG, 'right');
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
      ['N2', '%', 258],
      ['FF', 'KG/H', 292],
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
    if (sy.sw.fire1 || sy.sw.fire2) w.push(['ENG FIRE P/B PUSHED', RED]);
    sy.eng.forEach(
      (e, i) =>
        !e.run && w.push([`ENG ${i + 1} ${e.lit ? 'STARTING' : 'OFF'}`, e.lit ? CYAN : f.onGround ? AMBER : RED]),
    );
    if (sy.hyd.g < 0.5) w.push(['HYD G SYS LO PR', AMBER]);
    if (sy.hyd.b < 0.5) w.push(['HYD B SYS LO PR', AMBER]);
    if (sy.hyd.y < 0.5) w.push(['HYD Y SYS LO PR', AMBER]);
    if (sy.align < 1) w.push(['IR ALIGNING', AMBER]);
    if (t.gear < 0.5 && t.agl < 230 && t.vsFpm < 0) w.push(['L/G GEAR NOT DOWN', RED]);
    if (!sy.sw.pumpL1 && !sy.sw.pumpL2) w.push(['FUEL L TK PUMPS OFF', AMBER]);
    if (!sy.sw.pumpR1 && !sy.sw.pumpR2) w.push(['FUEL R TK PUMPS OFF', AMBER]);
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
