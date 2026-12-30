// F-22 cockpit: four main displays (8 in centre, three 6.25 in), two 3 x 4 in up-front displays around the control
// panel, side stick, throttles, landing-gear handle, seat and a collimated head-up display.
// No photograph of the interior was available under an open licence; the arrangement follows published descriptions.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Telemetry } from '../sim/flight';
import { F22, F22_CG } from '../sim/f22';
import type { PokeTarget } from './cabin';
import type { Ctx, PanelState } from './instruments';
import { drawMap } from './instruments';
import { canopyHalf, deckY } from './jetframe';
import { JET, JET_EYE } from './layout';
import type { CabinMaterials } from './materials';
import { boxUV, detail } from './materials';

const D2R = Math.PI / 180;
const GREEN = '#46f08a',
  CYAN = '#5fd4ff',
  WHITE = '#eef3f6',
  DIM = '#7c8b96',
  AMBER = '#ffb340';

export function buildJetpit(M: CabinMaterials) {
  const root = new THREE.Group(), // aircraft frame
    pit = new THREE.Group(), // eye-relative
    targets: PokeTarget[] = [];
  pit.position.copy(JET_EYE);
  root.add(pit);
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
  const grey = M.plastic(0x5b6064, 0.62),
    tub = M.plastic(0x44484b, 0.8);

  // ---------- tub: floor, side walls, rear deck ----------
  box(0.94, 0.02, 1.9, 0.004, M.blackMatt, 0, -1.12, -0.1);
  for (const s of [-1, 1]) {
    // side wall and sill roll follow the edge of the canopy opening, so nothing crosses the skin
    const N = 28,
      z0 = -1.3,
      z1 = 0.76,
      P: number[] = [],
      U: number[] = [],
      I: number[] = [],
      line: THREE.Vector3[] = [];
    for (let i = 0; i <= N; i++) {
      const z = z0 + ((z1 - z0) * i) / N,
        st = z + JET_EYE.z + F22_CG,
        x = canopyHalf(st) - 0.03,
        y = deckY(st, x) - JET_EYE.y;
      line.push(new THREE.Vector3(s * (x - 0.012), y + 0.004, z));
      P.push(s * (x - 0.004), y, z, s * Math.min(x, 0.475), y - 0.12, z, s * 0.47, -1.13, z);
      for (const v of [y, y - 0.12, -1.13]) U.push(z * 5, v * 5);
      if (i)
        for (const k of [0, 1]) {
          const a = (i - 1) * 3 + k;
          I.push(a, a + 1, a + 3, a + 1, a + 4, a + 3);
        }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    g.setIndex(I);
    g.computeVertexNormals();
    tub.side = THREE.DoubleSide;
    mesh(g, tub);
    mesh(boxUV(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(line), 48, 0.022, 10), 9), M.pad);
    // consoles
    box(0.175, 0.34, 1.0, 0.012, grey, s * 0.365, -0.69, -0.12);
    box(0.165, 0.004, 0.96, 0.002, M.black, s * 0.365, -0.519, -0.12);
  }
  box(0.94, 0.78, 0.03, 0.01, tub, 0, -0.76, -0.98);
  box(0.94, 0.62, 0.05, 0.01, tub, 0, -0.62, 0.6);
  box(0.8, 0.05, 0.5, 0.02, M.blackMatt, 0, -0.27, 0.86);

  // ---------- glareshield and panel ----------
  {
    // hood: arched deck running forward under the windscreen
    const P: number[] = [],
      I: number[] = [],
      N = 24;
    for (const [z, w, y, arch] of [
      [-0.605, 0.37, -0.205, 0.052],
      [-0.625, 0.385, -0.192, 0.055],
      [-0.8, 0.36, -0.195, 0.052],
      [-1.05, 0.27, -0.225, 0.04],
      [-1.4, 0.12, -0.27, 0.02],
    ] as const)
      for (let i = 0; i <= N; i++) {
        const t = i / N - 0.5;
        P.push(t * 2 * w, y + arch * (1 - Math.pow(Math.abs(t * 2), 2.6)) - (Math.abs(t) > 0.46 ? 0.02 : 0), z);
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
    mesh(boxUV(g, 6), pad);
    // bulkhead behind the panel, up to the hood and out to the sills
    const top: THREE.Vector2[] = [];
    for (let i = 0; i <= N; i++) {
      const t = (i / N) * 2 - 1;
      top.push(new THREE.Vector2(t * 0.372, -0.2 + 0.052 * (1 - Math.pow(Math.abs(t), 2.6))));
    }
    const back = new THREE.Shape([
      new THREE.Vector2(-0.48, -1.1),
      new THREE.Vector2(-0.48, -0.255),
      new THREE.Vector2(-0.44, -0.212),
      ...top,
      new THREE.Vector2(0.44, -0.212),
      new THREE.Vector2(0.48, -0.255),
      new THREE.Vector2(0.48, -1.1),
    ]);
    const bm = M.blackMatt.clone();
    bm.side = THREE.DoubleSide;
    mesh(new THREE.ShapeGeometry(back), bm).position.z = -0.735;
  }
  const panel = new THREE.Group();
  panel.position.set(0, -0.435, -0.635);
  panel.rotation.x = -0.24;
  pit.add(panel);
  box(0.72, 0.42, 0.02, 0.012, grey, 0, 0, -0.012, panel);
  box(0.3, 0.3, 0.02, 0.012, grey, 0, -0.27, -0.004, panel);

  interface Screen {
    draw: (g: Ctx, t: Telemetry, s: PanelState) => void;
    g: Ctx;
    tex: THREE.CanvasTexture;
    every: number;
    acc: number;
  }
  const screens: Screen[] = [];
  const canvasTex = (W: number, H: number) => {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
    return { g: c.getContext('2d'), tex };
  };
  const text = (g: Ctx, s: string, x: number, y: number, px: number, col = WHITE, al: CanvasTextAlign = 'left') => {
    g.font = `600 ${px}px "Helvetica Neue", Arial, sans-serif`;
    g.textAlign = al;
    g.textBaseline = 'middle';
    g.fillStyle = col;
    g.fillText(s, x, y);
  };
  /** Display with bezel and a row of keys on each side. */
  const display = (
    x: number,
    y: number,
    size: number,
    px: number,
    hz: number,
    draw: Screen['draw'],
    h = size,
    keys = 5,
  ) => {
    const b = 0.016;
    box(size + b * 2, h + b * 2, 0.022, 0.006, M.black, x, y, 0.002, panel);
    const { g, tex } = canvasTex(px, Math.round((px * h) / size));
    const m = mesh(
      new THREE.PlaneGeometry(size, h),
      new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, fog: false }),
      panel,
    );
    m.position.set(x, y, 0.0135);
    for (let i = 0; i < keys; i++) {
      const o = ((i + 0.5) / keys - 0.5) * size * 0.86;
      for (const s of [-1, 1]) {
        box(0.007, 0.012, 0.005, 0.0015, M.gloss, x + s * (size / 2 + b * 0.55), y + o, 0.0145, panel);
        box(0.012, 0.007, 0.005, 0.0015, M.gloss, x + o, y + s * (h / 2 + b * 0.55), 0.0145, panel);
      }
    }
    screens.push({ draw, g, tex, every: 1 / hz, acc: 9 - screens.length });
    return m;
  };
  const clear = (g: Ctx, W: number, H: number, title = '') => {
    g.fillStyle = '#04070a';
    g.fillRect(0, 0, W, H);
    if (title) text(g, title, W / 2, 18, 22, DIM, 'center');
  };

  // centre: moving map
  const map = display(0, 0.0, 0.203, 512, 4, (g, t, s) => drawMap(g, t, s, 512, 512));
  panel.updateMatrix();
  pit.updateMatrix();
  targets.push({
    id: 'range',
    pos: map.position.clone().applyMatrix4(panel.matrix).add(JET_EYE),
    r: 0.07,
    hot: 0,
  });
  // left: engines and fuel
  display(-0.225, 0.012, 0.159, 384, 6, (g, t, s) => {
    clear(g, 384, 384, 'ENGINES');
    const f = s.flight;
    [104, 280].forEach((x, i) => {
      const n = t.rpm * (1 - 0.004 * i);
      g.lineWidth = 12;
      g.strokeStyle = '#1c2a33';
      const a0 = 0.75 * Math.PI,
        sweep = 1.5 * Math.PI;
      g.beginPath();
      g.arc(x, 112, 62, a0, a0 + sweep);
      g.stroke();
      g.strokeStyle = t.ab > 0.03 ? AMBER : GREEN;
      g.beginPath();
      g.arc(x, 112, 62, a0, a0 + (sweep * Math.min(105, n)) / 105);
      g.stroke();
      text(g, n.toFixed(0), x, 108, 40, WHITE, 'center');
      text(g, 'N2 %', x, 140, 17, DIM, 'center');
      text(
        g,
        t.ab > 0.03 ? `AB ${(t.ab * 100).toFixed(0)}` : f.running ? 'DRY' : 'OFF',
        x,
        194,
        24,
        t.ab > 0.03 ? AMBER : f.running ? GREEN : AMBER,
        'center',
      );
    });
    const row = (y: number, a: string, b: string, c = WHITE) => {
      text(g, a, 24, y, 23, DIM);
      text(g, b, 360, y, 28, c, 'right');
    };
    row(236, 'EGT °C', t.egt.toFixed(0));
    row(270, 'FUEL FLOW kg/min', (t.fuelFlow * 60).toFixed(0));
    row(304, 'FUEL kg', t.fuel.toFixed(0), t.fuel < 1000 ? AMBER : WHITE);
    g.fillStyle = '#1c2a33';
    g.fillRect(24, 336, 336, 22);
    g.fillStyle = t.fuel < 1000 ? AMBER : GREEN;
    g.fillRect(24, 336, (336 * t.fuel) / F22.fuelMax, 22);
  });
  // right: flight controls and gear
  display(0.225, 0.012, 0.159, 384, 6, (g, t, s) => {
    clear(g, 384, 384, 'FLIGHT CONTROLS');
    const e = (s.flight as any).eff ?? { pitch: 0, roll: 0, yaw: 0, nozzle: 0, brake: 0, flap: 0 };
    g.save();
    g.translate(192, 176);
    g.strokeStyle = '#51636f';
    g.lineWidth = 3;
    g.beginPath();
    for (const q of [1, -1]) {
      g.moveTo(0, -140);
      g.lineTo(q * 16, -84);
      g.lineTo(q * 34, -52);
      g.lineTo(q * 38, -28);
      g.lineTo(q * 118, 44);
      g.lineTo(q * 116, 66);
      g.lineTo(q * 48, 84);
      g.lineTo(q * 82, 112);
      g.lineTo(q * 80, 132);
      g.lineTo(q * 60, 142);
      g.lineTo(q * 34, 124);
      g.lineTo(q * 12, 116);
      g.lineTo(0, 124);
    }
    g.stroke();
    const bar = (x: number, y: number, v: number) => {
      g.fillStyle = '#1c2a33';
      g.fillRect(x - 5, y - 24, 10, 48);
      g.fillStyle = CYAN;
      g.fillRect(x - 5, y, 10, -v * 24);
    };
    bar(-92, 62, -e.roll);
    bar(92, 62, e.roll);
    bar(-60, 122, e.pitch * 0.7 - e.roll * 0.3);
    bar(60, 122, e.pitch * 0.7 + e.roll * 0.3);
    bar(-14, 98, e.nozzle);
    bar(14, 98, e.nozzle);
    g.restore();
    const put = (x: number, a: string, b: string, c = WHITE) => {
      text(g, a, x, 338, 17, DIM, 'center');
      text(g, b, x, 363, 26, c, 'center');
    };
    put(50, 'G', t.g.toFixed(1), Math.abs(t.g) > 8.3 ? AMBER : WHITE);
    put(144, 'AOA', t.alpha.toFixed(0) + '°', t.alpha > 26 ? AMBER : WHITE);
    put(238, 'MACH', t.mach.toFixed(2));
    put(
      332,
      'GEAR',
      t.gear > 0.98 ? 'DOWN' : t.gear < 0.02 ? 'UP' : '···',
      t.gear > 0.98 ? GREEN : t.gear < 0.02 ? DIM : AMBER,
    );
  });
  // lower centre: attitude and ILS
  display(0, -0.222, 0.159, 384, 12, (g, t) => {
    const W = 384,
      k = 5.2;
    g.save();
    g.beginPath();
    g.rect(0, 0, W, W);
    g.clip();
    g.translate(192, 192);
    g.rotate(-t.bank * D2R);
    g.fillStyle = '#2466b8';
    g.fillRect(-400, -1400, 800, 1400 + t.pitch * k);
    g.fillStyle = '#6b4423';
    g.fillRect(-400, t.pitch * k, 800, 1400);
    g.strokeStyle = '#fff';
    g.lineWidth = 3;
    g.beginPath();
    for (let p = -90; p <= 90; p += 10) {
      const y = (t.pitch - p) * k,
        w = p ? 46 : 300;
      if (Math.abs(y) > 230) continue;
      g.moveTo(-w, y);
      g.lineTo(w, y);
      if (p) text(g, String(Math.abs(p)), w + 24, y, 18, WHITE, 'center');
    }
    g.stroke();
    g.restore();
    g.strokeStyle = '#ffd23c';
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(110, 192);
    g.lineTo(162, 192);
    g.lineTo(162, 206);
    g.moveTo(274, 192);
    g.lineTo(222, 192);
    g.lineTo(222, 206);
    g.stroke();
    g.fillStyle = '#ffd23c';
    g.fillRect(188, 188, 8, 8);
    if (t.ilsValid) {
      g.fillStyle = '#ff5cf4';
      g.beginPath();
      g.arc(192 + t.loc * 90, 356, 8, 0, 7);
      g.arc(364, 192 - t.gs_dev * 90, 8, 0, 7);
      g.fill();
    }
    text(g, `${String(Math.round(t.hdg) % 360 || 360).padStart(3, '0')}°`, 192, 22, 28, WHITE, 'center');
    text(g, `RWY ${t.dme.toFixed(1)} nm`, 12, 364, 20, WHITE);
  });
  // up-front displays and keypad
  const upper = (x: number, draw: Screen['draw']) => display(x, 0.163, 0.1, 288, 5, draw, 0.072, 0);
  upper(-0.135, (g, t) => {
    clear(g, 288, 207);
    text(g, 'KT', 14, 34, 22, DIM);
    text(g, t.ias.toFixed(0), 274, 34, 46, GREEN, 'right');
    text(g, 'FT', 14, 90, 22, DIM);
    text(g, t.altFt.toFixed(0), 274, 90, 46, GREEN, 'right');
    text(g, 'FPM', 14, 146, 22, DIM);
    text(g, String(Math.round(t.vsFpm / 100) * 100 || 0), 274, 146, 40, GREEN, 'right');
  });
  upper(0.135, (g, t, s) => {
    clear(g, 288, 207);
    const f = s.flight,
      w: [string, string][] = [];
    if (!f.running) w.push(['ENGINES OFF', '#ff5a48']);
    if (t.agl < 400 && t.gear < 0.5 && t.ias < 210 && t.vsFpm < -200) w.push(['LANDING GEAR', '#ff5a48']);
    if (!t.onGround && t.agl < Math.max(150, -t.vsFpm * 0.04) && t.vsFpm < -2500) w.push(['PULL UP', '#ff5a48']);
    if (t.fuel < 1000) w.push(['FUEL LOW', AMBER]);
    if (s.park) w.push(['PARK BRAKE', AMBER]);
    if (t.ab > 0.03) w.push(['AFTERBURNER', CYAN]);
    if (!w.length) w.push(['NO WARNINGS', DIM]);
    w.slice(0, 4).forEach(([a, c], i) => text(g, a, 16, 34 + i * 46, 32, c));
  });
  box(0.135, 0.082, 0.02, 0.006, M.black, 0, 0.163, 0.004, panel);
  for (let i = 0; i < 12; i++)
    box(0.02, 0.013, 0.006, 0.002, M.gloss, ((i % 4) - 1.5) * 0.028, 0.188 - Math.floor(i / 4) * 0.02, 0.016, panel);
  // master arm style guards and rotary knobs
  for (const s of [-1, 1])
    for (let i = 0; i < 3; i++) {
      const k = cyl(0.0085, 0.0095, 0.014, M.black, panel);
      k.rotation.x = Math.PI / 2;
      k.position.set(s * (0.13 + i * 0.03), -0.12, 0.01);
    }

  // ---------- side stick and throttles: one group, mirrored when the pilot swaps sides ----------
  const sides = new THREE.Group();
  pit.add(sides);
  const stick = new THREE.Group();
  stick.position.copy(JET.stick);
  sides.add(stick);
  box(0.09, 0.03, 0.11, 0.012, M.black, JET.stick.x, JET.stick.y + 0.002, JET.stick.z, sides);
  {
    const boot = cyl(0.018, 0.034, 0.035, M.blackMatt, stick);
    boot.position.y = 0.022;
    // contoured grip with a palm shelf
    const prof: [number, number][] = [
      [0.0, 0.035],
      [0.024, 0.036],
      [0.0265, 0.045],
      [0.0185, 0.052],
      [0.0175, 0.075],
      [0.0205, 0.095],
      [0.0185, 0.115],
      [0.0225, 0.135],
      [0.0235, 0.152],
      [0.016, 0.164],
      [0, 0.166],
    ];
    const grip = mesh(
      new THREE.LatheGeometry(
        prof.map(([r, y]) => new THREE.Vector2(r, y)),
        28,
      ),
      M.blackMatt,
      stick,
    );
    grip.scale.z = 1.18;
    grip.rotation.x = -0.06;
    const hat = cyl(0.005, 0.006, 0.009, M.steel, stick);
    hat.position.set(-0.005, 0.166, 0.006);
    box(0.011, 0.006, 0.011, 0.002, M.red, 0.011, 0.162, 0.012, stick);
    box(0.009, 0.03, 0.012, 0.004, M.gloss, 0, 0.13, -0.026, stick); // trigger
  }
  box(0.085, 0.035, 0.24, 0.016, M.pad, 0.365, -0.485, -0.1, sides); // arm rest

  // ---------- throttles ----------
  const throttle = new THREE.Group();
  sides.add(throttle);
  {
    const x = JET.throttle.x,
      len = Math.abs(JET.throttle.zFull - JET.throttle.zIdle) + 0.05;
    box(
      0.075,
      0.03,
      len + 0.05,
      0.008,
      M.black,
      x,
      JET.throttle.y - 0.085,
      (JET.throttle.zIdle + JET.throttle.zFull) / 2,
      sides,
    );
    for (const s of [-1, 1]) {
      box(0.005, 0.07, 0.022, 0.002, M.steel, s * 0.017, -0.045, 0, throttle);
      box(0.031, 0.042, 0.058, 0.013, M.blackMatt, s * 0.017, 0, 0, throttle);
      box(0.006, 0.01, 0.01, 0.002, M.gloss, s * 0.034, 0.008, -0.012, throttle);
    }
    // painted marks: afterburner range
    const z = THREE.MathUtils.lerp(JET.throttle.zIdle, JET.throttle.zFull, F22.gate);
    box(0.006, 0.004, 0.003, 0.001, M.white, x + 0.041, JET.throttle.y - 0.07, z, sides);
    box(
      0.006,
      0.004,
      Math.abs(JET.throttle.zFull - z),
      0.001,
      M.red,
      x + 0.041,
      JET.throttle.y - 0.07,
      (z + JET.throttle.zFull) / 2,
      sides,
    );
  }

  // ---------- landing gear handle ----------
  const gear = new THREE.Group();
  pit.add(gear);
  box(0.05, 0.12, 0.012, 0.004, M.black, JET.gear.x, (JET.gear.yUp + JET.gear.yDown) / 2, JET.gear.z - 0.004);
  box(0.006, 0.006, 0.034, 0.002, M.steel, 0, 0, 0.016, gear);
  const knob = mesh(
    new THREE.CylinderGeometry(0.015, 0.015, 0.012, 24).rotateZ(Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0xe8ecec, roughness: 0.4, emissive: 0x000000 }),
    gear,
  );
  knob.position.z = 0.036;
  const lamp = new THREE.MeshBasicMaterial({ color: 0x103018, toneMapped: false });
  for (const [dx, dy] of [
    [0, 0.012],
    [-0.01, -0.004],
    [0.01, -0.004],
  ]) {
    const l = mesh(new THREE.CircleGeometry(0.0035, 14), lamp);
    l.position.set(JET.gear.x + 0.045 + dx, -0.35 + dy, JET.gear.z + 0.004);
  }
  box(0.04, 0.036, 0.008, 0.003, M.black, JET.gear.x + 0.045, -0.35, JET.gear.z - 0.002);

  // ---------- ejection seat ----------
  box(0.42, 0.12, 0.44, 0.05, M.fabric, 0, -0.86, 0.02);
  {
    const back = new THREE.Group();
    back.position.set(0, -0.82, 0.24);
    back.rotation.x = 0.26;
    pit.add(back);
    box(0.4, 0.72, 0.09, 0.04, M.fabric, 0, 0.36, 0, back);
    box(0.3, 0.2, 0.1, 0.04, M.blackMatt, 0, 0.82, -0.01, back);
    for (const s of [-1, 1]) {
      box(0.04, 0.6, 0.012, 0.004, M.seatDark, s * 0.1, 0.4, -0.05, back);
      box(0.03, 0.95, 0.1, 0.008, M.steel, s * 0.22, 0.42, 0.05, back);
    }
  }
  const pull = mesh(new THREE.TorusGeometry(0.035, 0.007, 10, 24, Math.PI), M.plastic(0xd9a800, 0.5));
  pull.position.set(0, -0.79, -0.2);
  for (const s of [-1, 1]) {
    const c = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.12, 0.015), M.steel);
    c.position.set(s * 0.15, -0.95, -0.85);
    c.rotation.x = -0.4;
    pit.add(c);
  }
  // canopy bow handles seen beside the pilot
  for (const s of [-1, 1]) {
    const h = mesh(new THREE.TorusGeometry(0.035, 0.005, 8, 20, Math.PI), M.blackMatt);
    h.position.set(s * 0.455, -0.27, -0.38);
    h.rotation.y = Math.PI / 2;
  }

  // ---------- head-up display ----------
  box(0.19, 0.04, 0.2, 0.012, M.black, 0, -0.152, -0.7);
  for (const s of [-1, 1]) box(0.006, 0.12, 0.03, 0.002, M.black, s * 0.117, -0.1, -0.55).rotation.x = -0.3;
  const hud = buildHud(pit);

  for (const o of [sides, stick, throttle, gear]) o.userData.dyn = true;
  return {
    root,
    targets,
    sides,
    stick,
    throttle,
    gear,
    hud,
    update(t: Telemetry, s: PanelState, dt: number) {
      const down = t.gear > 0.98,
        moving = !down && t.gear > 0.02;
      lamp.color.set(down ? 0x28ff60 : moving && Math.floor(s.time * 4) % 2 ? 0xffa020 : 0x103018);
      hud.update(t, s, dt);
      for (const b of targets) b.hot = Math.max(0, b.hot - dt);
      let budget = 1;
      for (const c of screens) {
        c.acc += dt;
        if (c.acc >= c.every && budget > 0) {
          c.acc = 0;
          budget--;
          c.draw(c.g, t, s);
          c.tex.needsUpdate = true;
        }
      }
    },
  };
}
export type Jetpit = ReturnType<typeof buildJetpit>;

/**
 * Collimated HUD. Every fragment of the combiner glass is turned into the direction the eye looks through it, so the
 * horizon, pitch ladder and flight-path marker sit on the real world, at infinity, for each eye separately.
 */
function buildHud(pit: THREE.Object3D) {
  const W = 640,
    H = 560,
    AZ = 13, // half width of the text area, degrees
    TOP = 8,
    BOT = -14.75;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d'),
    tex = new THREE.CanvasTexture(c);
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  // ladder numbers 5..90 in a strip
  const nc = document.createElement('canvas');
  nc.width = 128;
  nc.height = 18 * 64;
  const ng = nc.getContext('2d');
  ng.fillStyle = '#fff';
  ng.font = '600 46px Arial';
  ng.textAlign = 'center';
  ng.textBaseline = 'middle';
  for (let i = 0; i < 18; i++) ng.fillText(String((i + 1) * 5), 64, i * 64 + 34);
  const ntex = new THREE.CanvasTexture(nc);
  ntex.flipY = false;
  ntex.generateMipmaps = false;
  ntex.minFilter = THREE.LinearFilter;

  const sh = new THREE.Shape(),
    w = 0.112,
    h0 = -0.13,
    h1 = 0.075,
    r = 0.03;
  sh.moveTo(-w, h0);
  sh.lineTo(w, h0);
  sh.lineTo(w, h1 - r);
  sh.quadraticCurveTo(w, h1, w - r, h1);
  sh.lineTo(-w + r, h1);
  sh.quadraticCurveTo(-w, h1, -w, h1 - r);
  sh.lineTo(-w, h0);
  const geo = new THREE.ShapeGeometry(sh, 8);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    side: THREE.DoubleSide,
    uniforms: {
      map: { value: tex },
      nums: { value: ntex },
      fpv: { value: new THREE.Vector3(0, 0, -1) }, // velocity direction, world
      gear: { value: 1 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vP, vE; varying vec2 vQ;
      void main() { vQ = position.xy; vP = (modelMatrix * vec4(position, 1.0)).xyz; vE = cameraPosition;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D map, nums; uniform vec3 fpv; uniform float gear;
      uniform mat4 modelMatrix;
      varying vec3 vP, vE; varying vec2 vQ;
      const float DEG = 57.29578;
      float ln(float d, float w) { float a = fwidth(d) * 0.75; return 1.0 - smoothstep(w - a, w + a, abs(d)); }
      float seg(vec2 p, vec2 a, vec2 b, float w) { vec2 q = p - a, e = b - a; float h = clamp(dot(q, e) / dot(e, e), 0.0, 1.0); return ln(length(q - e * h), w); }
      void main() {
        vec3 d = normalize(vP - vE);
        // the glass itself hangs in the aircraft frame without rotation, so its axes are the body axes
        mat3 B = mat3(normalize(modelMatrix[0].xyz), normalize(modelMatrix[1].xyz), normalize(modelMatrix[2].xyz));
        vec3 b = transpose(B) * d, f = transpose(B) * fpv;
        vec2 p = vec2(atan(b.x, -b.z), atan(b.y, length(b.xz))) * DEG;
        vec2 v = vec2(atan(f.x, -f.z), atan(f.y, length(f.xz))) * DEG;
        vec2 vc = clamp(v, vec2(-8.5, -11.5), vec2(8.5, 4.5));
        float w = 0.05, a = 0.0;
        // flight-path marker
        vec2 q = p - vc;
        a = max(a, ln(length(q) - 0.42, w));
        a = max(a, seg(q, vec2(0.42, 0.0), vec2(1.15, 0.0), w)); a = max(a, seg(q, vec2(-0.42, 0.0), vec2(-1.15, 0.0), w));
        a = max(a, seg(q, vec2(0.0, 0.42), vec2(0.0, 0.85), w));
        // boresight
        a = max(a, seg(p, vec2(-0.9, 0.0), vec2(-0.45, 0.0), w)); a = max(a, seg(p, vec2(0.45, 0.0), vec2(0.9, 0.0), w));
        a = max(a, seg(p, vec2(-0.45, 0.0), vec2(-0.22, -0.4), w)); a = max(a, seg(p, vec2(-0.22, -0.4), vec2(0.0, 0.0), w));
        a = max(a, seg(p, vec2(0.45, 0.0), vec2(0.22, -0.4), w)); a = max(a, seg(p, vec2(0.22, -0.4), vec2(0.0, 0.0), w));
        // horizon and pitch ladder, true world elevation of this line of sight
        float el = asin(clamp(d.y, -1.0, 1.0)) * DEG;
        vec3 up = vec3(0.0, 1.0, 0.0), rt = cross(fpv, up);
        rt = length(rt) > 0.12 ? normalize(rt) : normalize(B[0] - fpv * dot(B[0], fpv));
        if (dot(rt, B[0]) < 0.0 && abs(fpv.y) > 0.99) rt = -rt;
        float x = asin(clamp(dot(d, rt), -1.0, 1.0)) * DEG;
        x = x - 0.0;
        float n = floor(el / 5.0 + 0.5), e = el - n * 5.0, ax = abs(x);
        float inside = step(abs(p.x), 8.6);
        if (n == 0.0) a = max(a, ln(e, w) * step(1.6, ax) * inside);
        else {
          float dash = n < 0.0 ? step(0.5, fract(ax * 1.6)) : 1.0;
          a = max(a, ln(e, w) * step(1.5, ax) * step(ax, 4.0) * dash * inside);
          a = max(a, ln(ax - 4.0, w) * step(0.0, n < 0.0 ? e : -e) * step(abs(e), 0.45) * inside);
          vec2 t = vec2((ax - 4.75) * sign(x) / 1.5 + 0.5, 0.5 - e / 0.8);
          if (t.x > 0.0 && t.x < 1.0 && t.y > 0.0 && t.y < 1.0) a = max(a, texture2D(nums, vec2(t.x, (abs(n) - 1.0 + t.y) / 18.0)).a * inside);
        }
        // approach reference: 3 degree dive line with the gear down
        if (gear > 0.5) a = max(a, ln(el + 3.0, w * 0.8) * step(1.4, ax) * step(ax, 2.6) * step(0.5, fract(ax * 4.0)));
        vec2 uv = vec2((p.x + ${AZ.toFixed(1)}) / ${(AZ * 2).toFixed(1)}, (p.y - (${BOT.toFixed(2)})) / ${(TOP - BOT).toFixed(2)});
        if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) a = max(a, texture2D(map, uv).a);
        // faint coating and edge of the glass
        float edge = smoothstep(${(w - 0.003).toFixed(4)}, ${w.toFixed(4)}, abs(vQ.x)) + smoothstep(${(h1 - 0.003).toFixed(4)}, ${h1.toFixed(4)}, vQ.y);
        vec3 col = vec3(0.10, 1.0, 0.28) * a + vec3(0.0, 0.004, 0.002) + vec3(0.03, 0.045, 0.04) * min(edge, 1.0);
        gl_FragColor = vec4(col, 0.05 + 0.8 * a + 0.2 * min(edge, 1.0));
        #include <colorspace_fragment>
      }`,
  });
  const m = new THREE.Mesh(geo, mat);
  m.position.set(0, 0, -0.53);
  m.renderOrder = 12;
  m.userData.dyn = true;
  pit.add(m);
  const X = (deg: number) => ((deg + AZ) / (2 * AZ)) * W,
    Y = (deg: number) => ((TOP - deg) / (TOP - BOT)) * H;
  let acc = 1;
  return {
    mesh: m,
    update(t: Telemetry, s: PanelState, dt: number) {
      const v = s.flight.vel;
      if (v.length() > 12) mat.uniforms.fpv.value.copy(v).normalize();
      else mat.uniforms.fpv.value.set(0, 0, -1).applyQuaternion(s.flight.q);
      mat.uniforms.gear.value = t.gear;
      if ((acc += dt) < 0.07) return;
      acc = 0;
      g.clearRect(0, 0, W, H);
      g.fillStyle = g.strokeStyle = '#fff';
      g.lineWidth = 2.6;
      g.textBaseline = 'middle';
      const put = (q: string, x: number, y: number, size: number, al: CanvasTextAlign) => {
        g.font = `600 ${size}px Arial, sans-serif`;
        g.textAlign = al;
        g.fillText(q, X(x), Y(y));
      };
      const frame = (x: number, y: number, bw: number) => g.strokeRect(X(x) - bw / 2, Y(y) - 20, bw, 40);
      put(t.ias.toFixed(0), -8.1, -1.5, 32, 'right');
      frame(-9.35, -1.5, 82);
      put(String(Math.round(t.altFt / 10) * 10), 11.6, -1.5, 30, 'right');
      frame(9.75, -1.5, 104);
      put(`M ${t.mach.toFixed(2)}`, -11.2, -9.2, 25, 'left');
      put(`G ${t.g.toFixed(1)}`, -11.2, -10.5, 25, 'left');
      put(`α ${t.alpha.toFixed(0)}`, -11.2, -11.8, 25, 'left');
      put(`${Math.round(t.vsFpm / 100) * 100 || 0}`, 11.6, -3.4, 22, 'right');
      put(t.ab > 0.03 ? `AB ${(t.ab * 100).toFixed(0)}` : `${t.rpm.toFixed(0)} %`, 11.6, -9.2, 25, 'right');
      if (t.agl < 1500) put(`R ${(t.agl * 3.281).toFixed(0)}`, 11.6, -10.5, 25, 'right');
      put(t.gear > 0.98 ? 'GEAR' : t.gear > 0.02 ? 'GEAR ···' : '', 11.6, -11.8, 25, 'right');
      // heading tape
      const y0 = 5.4;
      for (let k = -8; k <= 8; k++) {
        const hd = Math.round(t.hdg / 5) * 5 + k * 5,
          x = (hd - t.hdg) * 0.34;
        if (Math.abs(x) > 6.4) continue;
        g.beginPath();
        g.moveTo(X(x), Y(y0));
        g.lineTo(X(x), Y(y0 + (hd % 10 ? 0.3 : 0.55)));
        g.stroke();
        if (hd % 10 === 0) put(String((((hd % 360) + 360) % 360) / 10).padStart(2, '0'), x, y0 + 1.15, 23, 'center');
      }
      g.beginPath();
      g.moveTo(X(0), Y(y0 - 0.1));
      g.lineTo(X(-0.35), Y(y0 - 0.7));
      g.lineTo(X(0.35), Y(y0 - 0.7));
      g.closePath();
      g.stroke();
      if (t.ilsValid && t.gear > 0.5) {
        g.strokeRect(X(0) - 90, Y(-13.6) - 3, 180, 6);
        g.fillRect(X(0) + t.loc * 80 - 5, Y(-13.6) - 12, 10, 24);
        g.strokeRect(X(7.2) - 3, Y(-6) - 80, 6, 160);
        g.fillRect(X(7.2) - 12, Y(-6) - t.gs_dev * 72 - 5, 24, 10);
      }
      if (t.crashed) put('X', 0, 0, 160, 'center');
      tex.needsUpdate = true;
    },
  };
}
